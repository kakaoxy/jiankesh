"""绩效佣金写操作：规则/管理人保存、自动回调、预览一致的汇总结算。"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    MortgageOrder,
    PerformanceManagerAssignment,
    PerformanceRuleVersion,
    User,
)
from app.schemas.performance import (
    PerformanceManagerUpdateRequest,
    PerformanceRulesResponse,
    PerformanceRuleUpdateRequest,
)
from app.services.audit import write_audit
from app.services.auth import CurrentUser
from app.services.performance.core import (
    CODE_BEFORE_START,
    CODE_INPUT_INVALID,
    CODE_MANAGER_LOCKED,
    CODE_RULE_LOCKED,
    CODE_VERSION_CONFLICT,
    month_key,
    month_start,
    now_utc,
)
from app.services.performance.rules import _ledger_months, _signed_months, get_rules
from app.services.performance.write_common import (
    _acquire_write_lock,
    _bad,
    _money_decimal,
    _same_version,
)

MSG_PREVIEW_STALE = "绩效数据已变化，请重新预览后再确认"
MSG_INPUT = "绩效参数不合法"
MSG_EXACT_INPUT = "请核对输入后再保存"
MSG_MANAGER_FORBIDDEN = "管理人必须是启用的跟单员工"


def _precision_ok(value: Decimal, places: int) -> bool:
    try:
        return value == value.quantize(Decimal(1).scaleb(-places))
    except InvalidOperation:
        return False


def _validate_rule_payload(
    payload: PerformanceRuleUpdateRequest,
) -> tuple[list[dict[str, str | None]], dict[str, Any]]:
    errors: dict[str, str] = {}
    tiers_out: list[dict[str, str | None]] = []

    def amount_ok(value: Decimal | None, places: int = 2, non_negative: bool = True) -> bool:
        if value is None or not value.is_finite():
            return False
        if not _precision_ok(value, places):
            return False
        if non_negative and value < 0:
            return False
        return abs(value) < Decimal("999999999999.99")

    def rate_ok(value: Decimal | None) -> bool:
        return (
            value is not None
            and value.is_finite()
            and _precision_ok(value, 2)
            and value >= 0
            and value <= Decimal("999.99")
        )

    if len(payload.sales_tiers) > 4:
        errors["sales_tiers"] = "销售阶梯最多 4 档"
    prev_up: Decimal | None = None
    for i, tier in enumerate(payload.sales_tiers[:4]):
        is_last = i == len(payload.sales_tiers) - 1
        if not rate_ok(tier.rate):
            errors["sales_tiers"] = f"第 {i + 1} 档的点数必须是非负数字，最多 2 位小数"
            break
        if is_last:
            if tier.up_to_amount is not None:
                errors["sales_tiers"] = "最后一档不设上限，上限请留空"
                break
        else:
            if (
                tier.up_to_amount is None
                or not amount_ok(tier.up_to_amount, non_negative=False)
                or tier.up_to_amount <= 0
            ):
                errors["sales_tiers"] = f"第 {i + 1} 档的上限必须是大于 0 的金额（万元）"
                break
            if prev_up is not None and tier.up_to_amount <= prev_up:
                errors["sales_tiers"] = "销售阶梯上限必须逐档递增"
                break
            prev_up = tier.up_to_amount
        tiers_out.append(
            {
                "up_to_amount": (
                    None
                    if tier.up_to_amount is None
                    else format(_money_decimal(tier.up_to_amount), "f")
                ),
                "rate": format(tier.rate.quantize(Decimal("0.01")), "f"),
            }
        )

    if not amount_ok(payload.follower_threshold_amount) or payload.follower_threshold_amount <= 0:
        errors["follower_threshold_amount"] = "跟单门槛必须是大于 0 的金额"
    for field in ("follower_fixed_amount", "receptionist_amount"):
        value = getattr(payload, field)
        if not amount_ok(value):
            errors[field] = "金额必须是非负数字，最多 2 位小数"
    for field in ("follower_over_rate", "manager_rate"):
        value = getattr(payload, field)
        if not rate_ok(value):
            errors[field] = "点数必须是非负数字，最多 2 位小数"
    if errors:
        raise AppError(
            next(iter(errors.values())),
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors=errors,
        )
    values = {
        "sales_tiers": tiers_out,
        "follower_threshold_amount": _money_decimal(payload.follower_threshold_amount),
        "follower_fixed_amount": _money_decimal(payload.follower_fixed_amount),
        "follower_over_rate": payload.follower_over_rate.quantize(Decimal("0.01")),
        "receptionist_amount": _money_decimal(payload.receptionist_amount),
        "manager_rate": payload.manager_rate.quantize(Decimal("0.01")),
    }
    return tiers_out, values


def _rule_snapshot(rule: PerformanceRuleVersion | None) -> dict[str, Any] | None:
    if rule is None:
        return None
    return {
        "version_label": rule.version_label,
        "effective_month": month_key(rule.effective_month),
        "sales_tiers": rule.sales_tiers,
        "follower_threshold_amount": format(rule.follower_threshold_amount, "f"),
        "follower_fixed_amount": format(rule.follower_fixed_amount, "f"),
        "follower_over_rate": format(rule.follower_over_rate, "f"),
        "receptionist_amount": format(rule.receptionist_amount, "f"),
        "manager_rate": format(rule.manager_rate, "f"),
    }


def _parse_month(value: str, *, field: str = "effective_month") -> date:
    if not re.fullmatch(r"\d{4}-\d{2}", value or ""):
        raise AppError(
            "签单月格式应为 YYYY-MM",
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={field: "签单月格式应为 YYYY-MM"},
        )
    try:
        return date(int(value[:4]), int(value[5:7]), 1)
    except ValueError as exc:
        raise AppError(
            "签单月不合法",
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={field: "签单月不合法"},
        ) from exc


def _version_number(label: str) -> int:
    match = re.fullmatch(r"v(\d+)", label or "")
    return int(match.group(1)) if match else 0


def save_rule_version(
    db: Session,
    current: CurrentUser,
    request: Request,
    effective_month: str,
    payload: PerformanceRuleUpdateRequest,
) -> PerformanceRulesResponse:
    eff = _parse_month(effective_month)
    tiers_out, values = _validate_rule_payload(payload)
    signed = _signed_months(db)
    if month_key(eff) not in signed:
        raise AppError(
            "请选择一个有签单订单的签单月作为生效月",
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"effective_month": "请选择一个有签单订单的签单月作为生效月"},
        )
    _acquire_write_lock(db)
    rules = list(
        db.scalars(select(PerformanceRuleVersion).order_by(PerformanceRuleVersion.effective_month))
    )
    existing = next((r for r in rules if r.effective_month == eff), None)
    if existing is not None and not _same_version(payload.expected_updated_at, existing.updated_at):
        raise AppError(
            "核算规则已被他人更新，请刷新后重试", code=CODE_VERSION_CONFLICT, status_code=409
        )
    if existing is None and payload.expected_updated_at is not None:
        raise AppError(
            "核算规则已被他人更新，请刷新后重试", code=CODE_VERSION_CONFLICT, status_code=409
        )
    if rules and existing is None and eff < rules[0].effective_month:
        raise AppError(
            f"不能早于已确定的起始签单月（{month_key(rules[0].effective_month)}）创建规则",
            code=CODE_BEFORE_START,
            status_code=409,
        )
    next_eff = min((r.effective_month for r in rules if r.effective_month > eff), default=None)
    ledger_months = {month_start(m) for m in _ledger_months(db)}
    offending = sorted(
        month_key(m) for m in ledger_months if m >= eff and (next_eff is None or m < next_eff)
    )
    if offending:
        raise AppError(
            f"该生效月会改动已发生结算的签单月（{'、'.join(offending)}），请改用更晚的生效月",
            code=CODE_RULE_LOCKED,
            status_code=409,
        )
    now = now_utc()
    before = _rule_snapshot(existing)
    if existing is None:
        max_no = max((_version_number(r.version_label) for r in rules), default=0)
        rule = PerformanceRuleVersion(
            version_label=f"v{max_no + 1}",
            effective_month=eff,
            created_by_id=current.id,
            created_by_name=current.name,
            created_at=now,
            updated_by_id=current.id,
            updated_by_name=current.name,
            updated_at=now,
            **values,
        )
        db.add(rule)
        target = rule
    else:
        target = existing
        for key, value in values.items():
            setattr(target, key, value)
        target.updated_by_id = current.id
        target.updated_by_name = current.name
        target.updated_at = now
    db.flush()
    write_audit(
        db,
        actor=current,  # type: ignore[arg-type]
        module="财务订单",
        action_code="performance.rule.save",
        result="success",
        request=request,
        object_type="performance_rule_version",
        object_id=str(target.id),
        object_name=target.version_label,
        detail_summary=f"保存绩效核算规则 {target.version_label}（生效自 {month_key(eff)}）",
        before_json=before,
        after_json=_rule_snapshot(target),
    )
    db.commit()
    return get_rules(db, month=month_key(eff))


def _manager_snapshot(assignment: PerformanceManagerAssignment | None) -> dict[str, Any] | None:
    if assignment is None:
        return None
    return {
        "month": month_key(assignment.month),
        "manager_user_id": assignment.manager_user_id,
        "manager_name": assignment.manager_name,
    }


def save_manager(
    db: Session,
    current: CurrentUser,
    request: Request,
    month: str,
    payload: PerformanceManagerUpdateRequest,
) -> PerformanceRulesResponse:
    month_date = _parse_month(month, field="month")
    if month_key(month_date) not in _signed_months(db):
        raise _bad("请选择一个有签单订单的签单月", "month")
    _acquire_write_lock(db)
    rules = list(
        db.scalars(select(PerformanceRuleVersion).order_by(PerformanceRuleVersion.effective_month))
    )
    if not rules:
        raise _bad("请先设置核算规则，再配置管理人", "month")
    if month_date < rules[0].effective_month:
        raise AppError(
            f"不能配置早于起始签单月（{month_key(rules[0].effective_month)}）的管理人",
            code=CODE_BEFORE_START,
            status_code=409,
        )
    if month_key(month_date) in _ledger_months(db):
        raise AppError(
            "该签单月已发生结算，管理人已固定；换人只影响之后尚未结算的签单月。",
            code=CODE_MANAGER_LOCKED,
            status_code=409,
        )
    existing = db.get(PerformanceManagerAssignment, month_date)
    if not _same_version(payload.expected_updated_at, existing.assigned_at if existing else None):
        raise AppError(
            "管理人配置已被他人更新，请刷新后重试", code=CODE_VERSION_CONFLICT, status_code=409
        )
    now = now_utc()
    before = _manager_snapshot(existing)
    if payload.manager_user_id is None:
        if existing is not None:
            db.delete(existing)
    else:
        uid = payload.manager_user_id
        user = db.get(User, uid)
        is_follower = db.scalar(
            select(MortgageOrder.id).where(MortgageOrder.follow_up_id == uid).limit(1)
        )
        if user is None or user.status != "active" or is_follower is None:
            raise _bad(MSG_MANAGER_FORBIDDEN, "manager_user_id")
        if existing is None:
            existing = PerformanceManagerAssignment(
                month=month_date,
                assigned_at=now,
                assigned_by_id=current.id,
                assigned_by_name=current.name,
                manager_user_id=uid,
                manager_name=user.name,
            )
            db.add(existing)
        else:
            existing.manager_user_id = uid
            existing.manager_name = user.name
            existing.assigned_by_id = current.id
            existing.assigned_by_name = current.name
            existing.assigned_at = now
    db.flush()
    write_audit(
        db,
        actor=current,  # type: ignore[arg-type]
        module="财务订单",
        action_code="performance.manager.save",
        result="success",
        request=request,
        object_type="performance_manager_assignment",
        object_id=month_key(month_date),
        object_name=month_key(month_date),
        detail_summary=(
            f"设置 {month_key(month_date)} 签单月绩效管理人"
            if payload.manager_user_id is not None
            else f"清除 {month_key(month_date)} 签单月绩效管理人"
        ),
        before_json=before,
        after_json=(
            {
                "manager_user_id": payload.manager_user_id,
                "manager_name": db.get(User, payload.manager_user_id).name,
            }
            if payload.manager_user_id is not None
            else None
        ),
    )
    db.commit()
    return get_rules(db, month=month_key(month_date))
