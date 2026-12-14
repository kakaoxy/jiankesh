"""银行政策员工端裁剪视图（032 D12/D16）：按机构逐卡，仅员工端字段。"""

from decimal import Decimal

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.bank import Bank, BankBranch, BankPolicyRateTier, BankPolicyVersion
from app.schemas.policy_view import BankPolicyViewItem, PolicyStageView
from app.services.banks.common import load_rate_tiers, today_shanghai


def _top_rate(
    field: str, policy: BankPolicyVersion, tiers: list[BankPolicyRateTier] | None
) -> Decimal | None:
    """档位版本取各档最高值，平铺版本取版本值（与名册展示口径一致）。"""
    if not tiers:
        return getattr(policy, field)
    values = [getattr(tier, field) for tier in tiers if getattr(tier, field) is not None]
    return max(values) if values else None


def list_policy_view(db: Session) -> list[BankPolicyViewItem]:
    """启用机构逐卡返回现行政策；无现行版本的机构不渲染（页面显示空态）。"""
    rows = db.execute(
        select(BankBranch, Bank)
        .join(Bank, Bank.id == BankBranch.bank_id)
        .where(Bank.status == "active", BankBranch.status == "active")
        .order_by(Bank.short_name, BankBranch.sort_order, BankBranch.id)
    ).all()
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
    items: list[BankPolicyViewItem] = []
    for branch, bank in rows:
        policy = policies.get(branch.id)
        if policy is None:
            continue
        tiers = tiers_by_policy.get(policy.id)
        items.append(
            BankPolicyViewItem(
                bank_short_name=bank.short_name,
                branch_label=branch.district,
                version_no=policy.version_no,
                effective_from=policy.effective_from,
                pub_rate=_top_rate("pub_rate", policy, tiers),
                pri_rate=_top_rate("pri_rate", policy, tiers),
                sub_rate=_top_rate("sub_rate", policy, tiers),
                stage=PolicyStageView(
                    mode=policy.stage_mode,
                    value=policy.stage_value,
                    note=policy.stage_note,
                ),
                special=PolicyStageView(
                    mode=policy.special_mode,
                    value=policy.special_value,
                    note=policy.special_note,
                ),
                rate_tier_count=len(tiers) if tiers else 0,
            )
        )
    return items
