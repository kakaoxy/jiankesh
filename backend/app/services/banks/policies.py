"""银行政策版本：查询、发布、按签单日解析（spec 002 §5.4/§6.6–§6.9）。"""

from datetime import date, timedelta
from typing import Any

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.bank import BankBranch, BankPolicyVersion
from app.schemas.bank import (
    BankPolicyListResponse,
    PolicyPublishRequest,
    PolicyResolveResponse,
    PolicyVersionResponse,
)
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.banks.common import (
    ERR_POLICY_BEFORE_BRANCH,
    ERR_POLICY_CONFLICT,
    ERR_POLICY_DATE_ORDER,
    ERR_POLICY_EMPTY,
    SHANGHAI,
    actor,
    branch_or_404,
    policy_response,
    policy_summary,
    trimmed_or_none,
    validate_rates,
)


def _policy_snapshot(version: BankPolicyVersion | None) -> dict[str, Any] | None:
    if version is None:
        return None
    return {
        "version_no": version.version_no,
        "pub_rate": str(version.pub_rate) if version.pub_rate is not None else None,
        "pri_rate": str(version.pri_rate) if version.pri_rate is not None else None,
        "sub_rate": str(version.sub_rate) if version.sub_rate is not None else None,
        "stage_reward": version.stage_reward,
        "stage_reward_note": version.stage_reward_note,
        "opening_reward": version.opening_reward,
        "effective_from": version.effective_from.isoformat(),
        "effective_to": version.effective_to.isoformat() if version.effective_to else None,
        "is_current": version.is_current,
        "change_note": version.change_note,
    }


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
    return BankPolicyListResponse(items=[policy_response(version) for version in versions])


def publish_policy(
    db: Session,
    current: CurrentUser,
    branch_id: int,
    payload: PolicyPublishRequest,
    request: Request | None = None,
) -> PolicyVersionResponse:
    rates = (payload.pub_rate, payload.pri_rate, payload.sub_rate)
    rewards = (
        trimmed_or_none(payload.stage_reward),
        trimmed_or_none(payload.opening_reward),
    )
    if all(rate is None for rate in rates) and not any(rewards):
        raise AppError(ERR_POLICY_EMPTY, code=42213, status_code=422)
    validate_rates(*rates)

    branch = branch_or_404(db, branch_id)
    created_on = branch.created_at.astimezone(SHANGHAI).date()
    if payload.effective_from < created_on:
        raise AppError(ERR_POLICY_BEFORE_BRANCH, code=42212, status_code=422)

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
    before = _policy_snapshot(previous)
    if previous is not None and payload.effective_from <= previous.effective_from:
        raise AppError(ERR_POLICY_DATE_ORDER, code=42211, status_code=422)

    version_no = previous.version_no + 1 if previous else 1
    if previous is not None:
        previous.is_current = False
        previous.effective_to = payload.effective_from - timedelta(days=1)

    version = BankPolicyVersion(
        branch_id=branch_id,
        version_no=version_no,
        pub_rate=payload.pub_rate,
        pri_rate=payload.pri_rate,
        sub_rate=payload.sub_rate,
        stage_reward=trimmed_or_none(payload.stage_reward),
        stage_reward_note=trimmed_or_none(payload.stage_reward_note),
        opening_reward=trimmed_or_none(payload.opening_reward),
        effective_from=payload.effective_from,
        effective_to=None,
        is_current=True,
        change_note=trimmed_or_none(payload.change_note),
        published_by=current.id,
        published_by_name=current.name,
    )
    db.add(version)
    try:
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
        after=_policy_snapshot(version),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(ERR_POLICY_CONFLICT, code=40922, status_code=409) from None
    db.refresh(version)
    return policy_response(version)


def resolve_policy(db: Session, branch_id: int, sign_date: date) -> PolicyResolveResponse:
    branch_or_404(db, branch_id)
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
            return PolicyResolveResponse(
                sign_date=sign_date,
                matched=policy_summary(version),
                reason="matched",
                message=(
                    f"该日期适用 V{version.version_no}"
                    f"（{version.effective_from.isoformat()} 至 {end}）"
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
