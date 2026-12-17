"""合作银行查询：名册聚合、银行详情、机构详情。"""

from collections import defaultdict
from datetime import datetime
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.db_ids import is_valid_db_id
from app.core.errors import AppError
from app.models.bank import Bank, BankBranch, BankPolicyRateTier, BankPolicyVersion
from app.models.loan_officer import LoanOfficer
from app.schemas.bank import (
    BankBranchRef,
    BankOption,
    BankRef,
    BankResponse,
    BankRosterFilter,
    BankRosterItem,
    BankRosterResponse,
    BankRosterSummary,
    BranchDetailResponse,
    OfficerStats,
)
from app.services.banks.common import (
    ERR_BANK_NOT_FOUND,
    bank_or_404,
    branch_or_404,
    current_policy,
    load_rate_tiers,
    policy_summary,
    today_shanghai,
)


def list_bank_options(db: Session) -> list[BankOption]:
    """启用中的合作银行下拉项，按创建顺序返回。"""
    banks = db.scalars(select(Bank).where(Bank.status == "active").order_by(Bank.id)).all()
    return [BankOption(id=bank.id, short_name=bank.short_name) for bank in banks]


def _top_rates(
    policy: BankPolicyVersion | None, tiers: list[BankPolicyRateTier] | None
) -> tuple[Decimal | None, ...]:
    """名册展示口径：档位版本取各档最大值，平铺版本取版本返点（员工端+公司端）。"""
    fields = (
        "pub_rate",
        "pri_rate",
        "company_pub_rate",
        "company_pri_rate",
        "company_sub_rate",
    )
    if policy is None:
        return (None,) * len(fields)
    if not tiers:
        return tuple(getattr(policy, field) for field in fields)

    def top(field: str) -> Decimal | None:
        values = [getattr(tier, field) for tier in tiers if getattr(tier, field) is not None]
        return max(values) if values else None

    return tuple(top(field) for field in fields)


def _officer_counts(db: Session, branch_ids: list[int]) -> dict[int, tuple[int, int]]:
    if not branch_ids:
        return {}
    rows = db.execute(
        select(LoanOfficer.branch_id, LoanOfficer.status, func.count(LoanOfficer.id))
        .where(LoanOfficer.branch_id.in_(branch_ids))
        .group_by(LoanOfficer.branch_id, LoanOfficer.status)
    ).all()
    counts: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for branch_id, status, count in rows:
        counts[branch_id][0 if status == "active" else 1] = count
    return {branch_id: (value[0], value[1]) for branch_id, value in counts.items()}


def _branch_response(
    branch: BankBranch,
    bank: Bank,
    policy: BankPolicyVersion | None,
    version_count: int,
    counts: tuple[int, int],
    tiers: list[BankPolicyRateTier] | None = None,
) -> BranchDetailResponse:
    return BranchDetailResponse(
        id=branch.id,
        bank=BankRef(
            id=bank.id,
            name=bank.name,
            short_name=bank.short_name,
            status=bank.status,
        ),
        name=branch.name,
        full_name=branch.full_name,
        level=branch.level,
        city=branch.city,
        district=branch.district,
        address=branch.address,
        phone=branch.phone,
        contact_department=branch.contact_department,
        contact_name=branch.contact_name,
        status=branch.status,
        remark=branch.remark,
        sort_order=branch.sort_order,
        created_at=branch.created_at,
        created_by_name=branch.created_by_name,
        updated_at=branch.updated_at,
        current_policy=policy_summary(policy, tiers=tiers) if policy else None,
        policy_version_count=version_count,
        officer_stats=OfficerStats(active=counts[0], left=counts[1], total=sum(counts)),
    )


def build_bank_response(db: Session, bank: Bank) -> BankResponse:
    branches = list(
        db.scalars(
            select(BankBranch)
            .where(BankBranch.bank_id == bank.id)
            .order_by(BankBranch.sort_order, BankBranch.id)
        )
    )
    counts = _officer_counts(db, [item.id for item in branches])
    return BankResponse(
        id=bank.id,
        name=bank.name,
        short_name=bank.short_name,
        status=bank.status,
        remark=bank.remark,
        branches=[
            BankBranchRef(
                id=branch.id,
                name=branch.name,
                full_name=branch.full_name,
                level=branch.level,
                district=branch.district,
                status=branch.status,
                officers_active=counts.get(branch.id, (0, 0))[0],
            )
            for branch in branches
        ],
        created_at=bank.created_at,
        updated_at=bank.updated_at,
    )


def get_bank(db: Session, bank_id: int) -> BankResponse:
    return build_bank_response(db, bank_or_404(db, bank_id))


def get_branch(db: Session, branch_id: int) -> BranchDetailResponse:
    branch = branch_or_404(db, branch_id)
    bank = db.get(Bank, branch.bank_id)
    if bank is None:
        raise AppError(ERR_BANK_NOT_FOUND, code=40410, status_code=404)
    policy = current_policy(db, branch.id)
    tiers = load_rate_tiers(db, [policy.id]).get(policy.id) if policy else None
    version_count = (
        db.scalar(
            select(func.count(BankPolicyVersion.id)).where(BankPolicyVersion.branch_id == branch.id)
        )
        or 0
    )
    counts = _officer_counts(db, [branch.id]).get(branch.id, (0, 0))
    return _branch_response(branch, bank, policy, version_count, counts, tiers)


def _matches_keyword(
    branch: BankBranch, bank: Bank, policy: BankPolicyVersion | None, needle: str
) -> bool:
    parts = [
        bank.name,
        bank.short_name,
        branch.name,
        branch.full_name,
        branch.district,
    ]
    if policy is not None:
        parts.extend(value for value in (policy.stage_note, policy.special_note) if value)
    return needle in "\n".join(parts).casefold()


def list_roster(db: Session, filters: BankRosterFilter) -> BankRosterResponse:
    rows = db.execute(
        select(BankBranch, Bank)
        .join(Bank, Bank.id == BankBranch.bank_id)
        .order_by(BankBranch.sort_order, BankBranch.id)
    ).all()
    branch_ids = [branch.id for branch, _ in rows]
    counts = _officer_counts(db, branch_ids)
    today = today_shanghai()
    policies = {
        version.branch_id: version
        for version in db.scalars(
            select(BankPolicyVersion)
            .where(
                BankPolicyVersion.effective_from <= today,
                or_(
                    BankPolicyVersion.effective_to.is_(None),
                    BankPolicyVersion.effective_to >= today,
                ),
            )
            .order_by(BankPolicyVersion.branch_id, BankPolicyVersion.effective_from)
        )
    }
    tiers_by_policy = load_rate_tiers(db, [policy.id for policy in policies.values()])

    # 名册的“合作银行”只统计已有机构的银行，避免新建银行后未建机构时 KPI 与表格行数不一致。
    bank_count = len({branch.bank_id for branch, _bank in rows})
    districts = {branch.district for branch, _ in rows}
    pub_bank_ids: set[int] = set()
    pri_bank_ids: set[int] = set()
    pub_rates: list[Decimal] = []
    pri_rates: list[Decimal] = []
    for branch, _ in rows:
        policy = policies.get(branch.id)
        if policy is None:
            continue
        pub_rate, pri_rate = _top_rates(policy, tiers_by_policy.get(policy.id))[:2]
        if pub_rate is not None:
            pub_bank_ids.add(branch.bank_id)
            pub_rates.append(pub_rate)
        if pri_rate is not None:
            pri_bank_ids.add(branch.bank_id)
            pri_rates.append(pri_rate)
    active_counts = {branch_id: value[0] for branch_id, value in counts.items()}
    updated_candidates: list[datetime] = []
    for branch, _bank in rows:
        policy = policies.get(branch.id)
        candidate = branch.updated_at
        if policy is not None and policy.published_at > candidate:
            candidate = policy.published_at
        updated_candidates.append(candidate)
    latest_officer = db.scalar(
        select(func.max(LoanOfficer.updated_at)).where(LoanOfficer.status == "active")
    )
    if latest_officer is not None:
        updated_candidates.append(latest_officer)

    summary = BankRosterSummary(
        bank_count=bank_count,
        district_count=len(districts),
        pub_bank_count=len(pub_bank_ids),
        max_pub_rate=max(pub_rates) if pub_rates else None,
        pri_bank_count=len(pri_bank_ids),
        max_pri_rate=max(pri_rates) if pri_rates else None,
        officer_active_total=sum(active_counts.values()),
        covered_branch_count=sum(1 for value in active_counts.values() if value > 0),
        branch_total=len(rows),
        updated_at=max(updated_candidates) if updated_candidates else None,
    )

    branch_bank_ids = {branch.bank_id for branch, _bank in rows}
    unassigned_banks = [
        BankRef(id=bank.id, name=bank.name, short_name=bank.short_name, status=bank.status)
        for bank in db.scalars(select(Bank).order_by(Bank.id))
        if bank.id not in branch_bank_ids
    ]

    needle = filters.q.casefold() if filters.q else None
    items: list[BankRosterItem] = []
    for branch, bank in rows:
        # 越界筛选值不可能命中任何银行；名册在内存过滤，不绑定 int4 参数。
        if filters.bank_id is not None and (
            not is_valid_db_id(filters.bank_id) or bank.id != filters.bank_id
        ):
            continue
        policy = policies.get(branch.id)
        if needle and not _matches_keyword(branch, bank, policy, needle):
            continue
        active, left = counts.get(branch.id, (0, 0))
        if filters.staff == "has" and active == 0:
            continue
        if filters.staff == "none" and active > 0:
            continue
        updated_at = branch.updated_at
        if policy is not None and policy.published_at > updated_at:
            updated_at = policy.published_at
        policy_tiers = tiers_by_policy.get(policy.id) if policy else None
        pub_rate, pri_rate, company_pub_rate, company_pri_rate, company_sub_rate = _top_rates(
            policy, policy_tiers
        )
        items.append(
            BankRosterItem(
                branch_id=branch.id,
                bank_id=bank.id,
                bank_name=bank.name,
                bank_short_name=bank.short_name,
                bank_status=bank.status,
                branch_name=branch.name,
                full_name=branch.full_name,
                level=branch.level,
                city=branch.city,
                district=branch.district,
                status=branch.status,
                pub_rate=pub_rate,
                pri_rate=pri_rate,
                company_pub_rate=company_pub_rate,
                company_pri_rate=company_pri_rate,
                company_sub_rate=company_sub_rate,
                stage_mode=policy.stage_mode if policy else None,
                stage_value=policy.stage_value if policy else None,
                stage_note=policy.stage_note if policy else None,
                special_mode=policy.special_mode if policy else None,
                special_value=policy.special_value if policy else None,
                special_note=policy.special_note if policy else None,
                effective_from=policy.effective_from if policy else None,
                rate_tier_count=len(policy_tiers) if policy_tiers else 0,
                officers_active=active,
                officers_left=left,
                updated_at=updated_at,
            )
        )
    return BankRosterResponse(
        items=items,
        summary=summary,
        unassigned_banks=unassigned_banks,
    )
