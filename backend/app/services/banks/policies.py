"""银行政策版本：查询、发布、按签单日与金额解析（spec 002 §5.4/§5.4.1/§6.6–§6.11）。"""

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db_ids import is_valid_db_id
from app.core.errors import AppError
from app.core.money_display import format_wan
from app.models.bank import BankBranch, BankPolicyRateTier, BankPolicyVersion
from app.schemas.bank import (
    BankPolicyListResponse,
    PolicyPublishRequest,
    PolicyResolveResponse,
    PolicyVersionResponse,
)
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.banks.common import (
    ERR_BRANCH_NOT_FOUND,
    ERR_POLICY_BEFORE_BRANCH,
    ERR_POLICY_CONFLICT,
    ERR_POLICY_DATE_ORDER,
    SHANGHAI,
    actor,
    branch_or_404,
    load_rate_tiers,
    policy_response,
    policy_summary,
    rate_tier_response,
    trimmed_or_none,
    validate_min_amount,
    validate_policy_terms,
    validate_rate_tiers,
)


def _rate_snapshot(value: Decimal | None) -> str | None:
    return str(value) if value is not None else None


def _policy_snapshot(
    version: BankPolicyVersion | None, tiers: list[BankPolicyRateTier] | None = None
) -> dict[str, Any] | None:
    if version is None:
        return None
    return {
        "version_no": version.version_no,
        "pub_rate": _rate_snapshot(version.pub_rate),
        "pri_rate": _rate_snapshot(version.pri_rate),
        "company_pub_rate": _rate_snapshot(version.company_pub_rate),
        "company_pri_rate": _rate_snapshot(version.company_pri_rate),
        "company_sub_rate": _rate_snapshot(version.company_sub_rate),
        "rate_tiers": [
            {
                "min_amount": str(tier.min_amount),
                "pub_rate": _rate_snapshot(tier.pub_rate),
                "pri_rate": _rate_snapshot(tier.pri_rate),
                "company_pub_rate": _rate_snapshot(tier.company_pub_rate),
                "company_pri_rate": _rate_snapshot(tier.company_pri_rate),
                "company_sub_rate": _rate_snapshot(tier.company_sub_rate),
            }
            for tier in (tiers or [])
        ],
        "stage_mode": version.stage_mode,
        "stage_value": _rate_snapshot(version.stage_value),
        "stage_note": version.stage_note,
        "special_mode": version.special_mode,
        "special_value": _rate_snapshot(version.special_value),
        "special_note": version.special_note,
        "effective_from": version.effective_from.isoformat(),
        "effective_to": version.effective_to.isoformat() if version.effective_to else None,
        "is_current": version.is_current,
        "change_note": version.change_note,
    }


def _version_tiers(db: Session, version_id: int) -> list[BankPolicyRateTier]:
    return list(
        db.scalars(
            select(BankPolicyRateTier)
            .where(BankPolicyRateTier.policy_version_id == version_id)
            .order_by(BankPolicyRateTier.min_amount)
        )
    )


def list_policies(db: Session, branch_id: int) -> BankPolicyListResponse:
    branch_or_404(db, branch_id)
    versions = list(
        db.scalars(
            select(BankPolicyVersion)
            .where(BankPolicyVersion.branch_id == branch_id)
            .order_by(
                BankPolicyVersion.effective_from.desc(),
                BankPolicyVersion.version_no.desc(),
            )
        )
    )
    tiers_by_version = load_rate_tiers(db, [version.id for version in versions])
    return BankPolicyListResponse(
        items=[
            policy_response(version, tiers=tiers_by_version.get(version.id)) for version in versions
        ]
    )


def publish_policy(
    db: Session,
    current: CurrentUser,
    branch_id: int,
    payload: PolicyPublishRequest,
    request: Request | None = None,
) -> PolicyVersionResponse:
    if not is_valid_db_id(branch_id):
        # 路径 ID 越界先于请求体内容校验，统一按「机构不存在」404。
        raise AppError(ERR_BRANCH_NOT_FOUND, code=40411, status_code=404)
    flat_rates = (
        payload.pub_rate,
        payload.pri_rate,
        payload.company_pub_rate,
        payload.company_pri_rate,
        payload.company_sub_rate,
    )
    tier_payloads = validate_rate_tiers(payload.rate_tiers, flat_rates)
    validate_policy_terms(
        flat_rates,
        payload.stage_mode,
        payload.stage_value,
        payload.special_mode,
        payload.special_value,
        require_any=not tier_payloads,
    )

    branch = branch_or_404(db, branch_id)
    created_on = branch.created_at.astimezone(SHANGHAI).date()
    if payload.effective_from < created_on:
        raise AppError(
            ERR_POLICY_BEFORE_BRANCH,
            code=42212,
            status_code=422,
            field_errors={"effective_from": ERR_POLICY_BEFORE_BRANCH},
        )

    branch = db.scalar(select(BankBranch).where(BankBranch.id == branch_id).with_for_update())
    if branch is None:
        raise AppError("银行机构不存在", code=40411, status_code=404)
    previous = db.scalar(
        select(BankPolicyVersion)
        .where(
            BankPolicyVersion.branch_id == branch_id,
            BankPolicyVersion.is_current.is_(True),
        )
        .with_for_update()
    )
    previous_tiers = _version_tiers(db, previous.id) if previous is not None else []
    before = _policy_snapshot(previous, previous_tiers)
    if previous is not None and payload.effective_from <= previous.effective_from:
        raise AppError(
            ERR_POLICY_DATE_ORDER,
            code=42211,
            status_code=422,
            field_errors={"effective_from": ERR_POLICY_DATE_ORDER},
        )

    version_no = previous.version_no + 1 if previous else 1
    if previous is not None:
        previous.is_current = False
        previous.effective_to = payload.effective_from - timedelta(days=1)

    version = BankPolicyVersion(
        branch_id=branch_id,
        version_no=version_no,
        pub_rate=payload.pub_rate,
        pri_rate=payload.pri_rate,
        company_pub_rate=payload.company_pub_rate,
        company_pri_rate=payload.company_pri_rate,
        company_sub_rate=payload.company_sub_rate,
        stage_mode=payload.stage_mode,
        stage_value=payload.stage_value,
        stage_note=trimmed_or_none(payload.stage_note),
        special_mode=payload.special_mode,
        special_value=payload.special_value,
        special_note=trimmed_or_none(payload.special_note),
        effective_from=payload.effective_from,
        effective_to=None,
        is_current=True,
        change_note=trimmed_or_none(payload.change_note),
        published_by=current.id,
        published_by_name=current.name,
    )
    db.add(version)
    tier_rows: list[BankPolicyRateTier] = []
    try:
        db.flush()
        for tier in tier_payloads:
            row = BankPolicyRateTier(
                policy_version_id=version.id,
                min_amount=tier.min_amount,
                pub_rate=tier.pub_rate,
                pri_rate=tier.pri_rate,
                company_pub_rate=tier.company_pub_rate,
                company_pri_rate=tier.company_pri_rate,
                company_sub_rate=tier.company_sub_rate,
            )
            db.add(row)
            tier_rows.append(row)
        if tier_rows:
            db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(ERR_POLICY_CONFLICT, code=40922, status_code=409) from None
    record_audit(
        db,
        request,
        action_code="bank.policy.update",
        result="success",
        actor=actor(db, current),
        object_type="bank_policy_version",
        object_id=str(version.id),
        object_name=f"V{version_no}",
        detail_summary=f"发布政策 V{version_no}，{payload.effective_from.isoformat()} 生效",
        before=before,
        after=_policy_snapshot(version, tier_rows),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(ERR_POLICY_CONFLICT, code=40922, status_code=409) from None
    db.refresh(version)
    return policy_response(version, tiers=_version_tiers(db, version.id))


def resolve_policy(
    db: Session,
    branch_id: int,
    sign_date: date,
    min_loan_amount: Decimal | None = None,
) -> PolicyResolveResponse:
    branch_or_404(db, branch_id)
    if min_loan_amount is not None:
        validate_min_amount(min_loan_amount)
    versions = list(
        db.scalars(
            select(BankPolicyVersion)
            .where(BankPolicyVersion.branch_id == branch_id)
            .order_by(BankPolicyVersion.effective_from, BankPolicyVersion.version_no)
        )
    )
    if not versions:
        return PolicyResolveResponse(
            sign_date=sign_date,
            matched=None,
            reason="no_policy",
            message="该机构暂无政策版本",
            version_count=0,
            next_effective_from=None,
        )

    for version in versions:
        if version.effective_from <= sign_date and (
            version.effective_to is None or sign_date <= version.effective_to
        ):
            end = version.effective_to.isoformat() if version.effective_to else "至今"
            tiers = _version_tiers(db, version.id)
            summary = policy_summary(version, tiers=tiers)
            base = (
                f"该日期适用 V{version.version_no}（{version.effective_from.isoformat()} 至 {end}）"
            )
            if not tiers:
                return PolicyResolveResponse(
                    sign_date=sign_date,
                    matched=summary,
                    reason="matched",
                    message=base,
                    version_count=len(versions),
                    next_effective_from=None,
                )
            if min_loan_amount is None:
                return PolicyResolveResponse(
                    sign_date=sign_date,
                    matched=summary,
                    reason="amount_required",
                    message=f"{base}；该版本按按揭金额分档，请填写按揭金额",
                    version_count=len(versions),
                    next_effective_from=None,
                )
            first_tier = tiers[0]
            if min_loan_amount < first_tier.min_amount:
                return PolicyResolveResponse(
                    sign_date=sign_date,
                    matched=summary,
                    reason="below_min_amount",
                    message=(
                        f"{base}；最低档为 {format_wan(first_tier.min_amount, unit=True)}，"
                        f"当前金额 {format_wan(min_loan_amount, unit=True)} 不适用"
                    ),
                    version_count=len(versions),
                    next_effective_from=None,
                )
            selected = tiers[0]
            for tier in tiers:
                if tier.min_amount <= min_loan_amount:
                    selected = tier
            return PolicyResolveResponse(
                sign_date=sign_date,
                matched=summary,
                matched_tier=rate_tier_response(selected),
                reason="matched",
                message=(
                    f"{base}，按揭 {format_wan(min_loan_amount, unit=True)} "
                    f"命中 ≥{format_wan(selected.min_amount, unit=True)}档"
                ),
                version_count=len(versions),
                next_effective_from=None,
            )

    first = versions[0]
    if sign_date < first.effective_from:
        return PolicyResolveResponse(
            sign_date=sign_date,
            matched=None,
            reason="before_first",
            message=f"签单日早于首版生效日 {first.effective_from.isoformat()}",
            version_count=len(versions),
            next_effective_from=first.effective_from,
        )
    return PolicyResolveResponse(
        sign_date=sign_date,
        matched=None,
        reason="no_version",
        message="签单日不在任何版本有效期内",
        version_count=len(versions),
        next_effective_from=None,
    )
