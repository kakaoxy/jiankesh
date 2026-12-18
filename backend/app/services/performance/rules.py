"""绩效规则、管理人、版本与可编辑月查询/序列化。"""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    MortgageOrder,
    PerformanceLedgerEntry,
    PerformanceManagerAssignment,
    PerformanceRuleVersion,
    User,
)
from app.schemas.performance import (
    PerformanceFilterOption,
    PerformanceManagerBox,
    PerformanceRuleData,
    PerformanceRulesResponse,
    PerformanceRuleVersionRow,
    PerformanceSalesTierOut,
)
from app.services.banks.common import today_shanghai
from app.services.performance.core import (
    CODE_INPUT_INVALID,
    _applicable_rule,
    fmt_wan,
    fmt_yuan,
    month_key,
    month_label,
    month_start,
    rate_text,
    to_cents,
)


def _signed_months(db: Session) -> list[str]:
    dates = list(
        db.scalars(
            select(MortgageOrder.sign_date)
            .where(MortgageOrder.order_no.is_not(None), MortgageOrder.sign_date.is_not(None))
            .distinct()
        )
    )
    return sorted({month_key(d) for d in dates if d is not None})


def _ledger_months(db: Session) -> set[str]:
    dates = db.scalars(select(PerformanceLedgerEntry.sign_month).distinct())
    return {month_key(d) for d in dates}


def _tiers_for(rule: PerformanceRuleVersion) -> list[tuple[int | None, int]]:
    tiers: list[tuple[int | None, int]] = []
    for raw in rule.sales_tiers or []:
        up_to = raw.get("up_to_amount")
        up_cents = None if up_to in (None, "") else to_cents(Decimal(str(up_to)))
        rate = Decimal(str(raw.get("rate", "0")))
        tiers.append((up_cents, int(rate * 1_000_000)))
    return tiers


def _rate_text_from_micro(micro: int) -> str:
    return rate_text(Decimal(micro) / Decimal(1_000_000))


def _fmt_wan_compact(cents: int) -> str:
    """规则摘要用万元：保留真实小数（最多 6 位）并去掉尾随 0，避免 10.5 万被显示成 10 万。"""
    number = fmt_wan(cents, 6).removesuffix(" 万")
    if "." in number:
        number = number.rstrip("0").rstrip(".")
    return f"{number} 万"


def _scheme_summary(rule: PerformanceRuleVersion) -> str:
    tiers = _tiers_for(rule)
    if not tiers:
        tier_text = "未配置销售阶梯"
    else:
        parts: list[str] = []
        prev: int | None = None
        for i, (up_to, rate_m) in enumerate(tiers):
            if up_to is None:
                prefix = f">{_fmt_wan_compact(prev)}" if prev is not None else "全部金额"
            elif i == 0:
                prefix = f"≤{_fmt_wan_compact(up_to)}"
            else:
                prefix = f">{_fmt_wan_compact(prev)} 至 ≤{_fmt_wan_compact(up_to)}"
            parts.append(f"{prefix} 万{_rate_text_from_micro(rate_m)}")
            prev = up_to
        tier_text = "；".join(parts)
    return (
        f"{tier_text}；跟单 {_fmt_wan_compact(to_cents(rule.follower_threshold_amount))}以内 "
        f"{fmt_yuan(to_cents(rule.follower_fixed_amount))}，超过 "
        f"万{rate_text(rule.follower_over_rate)}；接待定额 "
        f"{fmt_yuan(to_cents(rule.receptionist_amount))}；管理 万{rate_text(rule.manager_rate)}"
    )


def _summary_rows(rule: PerformanceRuleVersion) -> list[PerformanceFilterOption]:
    return [
        PerformanceFilterOption(
            value="version",
            label=(
                f"{rule.version_label} · 自 "
                f"{month_key(rule.effective_month).replace('-', '.')} 签单月"
            ),
        ),
        PerformanceFilterOption(
            value="sales_tiers", label=_scheme_summary(rule).split("；跟单")[0]
        ),
        PerformanceFilterOption(
            value="follower",
            label=(
                f"{_fmt_wan_compact(to_cents(rule.follower_threshold_amount))}以内 "
                f"{fmt_yuan(to_cents(rule.follower_fixed_amount))} / 单；超过按 "
                f"万{rate_text(rule.follower_over_rate)}"
            ),
        ),
        PerformanceFilterOption(
            value="receptionist",
            label=f"{fmt_yuan(to_cents(rule.receptionist_amount))} / 单，仅登记接待人时发生",
        ),
        PerformanceFilterOption(
            value="manager", label=f"全公司当月签单金额合计 × 万{rate_text(rule.manager_rate)}"
        ),
        PerformanceFilterOption(value="base", label="同一签单月内该销售分摊的签单商贷累计"),
        PerformanceFilterOption(
            value="settle", label="对公积分已结清且业务确认已解锁的订单 → 待结算 → 汇总结算"
        ),
    ]


def _rule_data(rule: PerformanceRuleVersion) -> PerformanceRuleData:
    return PerformanceRuleData(
        version_label=rule.version_label,
        effective_month=month_key(rule.effective_month),
        effective_month_label=month_label(rule.effective_month),
        updated_at=rule.updated_at,
        sales_tiers=[
            PerformanceSalesTierOut(
                up_to_amount=(
                    None
                    if raw.get("up_to_amount") in (None, "")
                    else Decimal(str(raw["up_to_amount"]))
                ),
                rate=Decimal(str(raw.get("rate", "0"))),
            )
            for raw in (rule.sales_tiers or [])
        ],
        follower_threshold_amount=rule.follower_threshold_amount,
        follower_fixed_amount=rule.follower_fixed_amount,
        follower_over_rate=rule.follower_over_rate,
        receptionist_amount=rule.receptionist_amount,
        manager_rate=rule.manager_rate,
        summary_rows=_summary_rows(rule),
    )


def editable_months(db: Session) -> list[str]:
    months = _signed_months(db)
    rules = list(
        db.scalars(
            select(PerformanceRuleVersion).order_by(
                PerformanceRuleVersion.effective_month, PerformanceRuleVersion.id
            )
        )
    )
    if not rules:
        return months
    ledger_months = _ledger_months(db)
    start = month_key(rules[0].effective_month)
    candidates = [m for m in months if m >= start]
    editable: list[str] = []
    for m in candidates:
        m_date = month_start(m)
        later = [r.effective_month for r in rules if r.effective_month > m_date]
        next_eff = min(later) if later else None
        affected = [
            om
            for om in candidates
            if month_start(om) >= m_date and (next_eff is None or month_start(om) < next_eff)
        ]
        if not any(om in ledger_months for om in affected):
            editable.append(m)
    return editable


def _manager_options(db: Session) -> list[PerformanceFilterOption]:
    follower_ids = {row for row in db.scalars(select(MortgageOrder.follow_up_id).distinct()) if row}
    if not follower_ids:
        return []
    users = db.scalars(
        select(User)
        .where(User.id.in_(follower_ids), User.status == "active")
        .order_by(User.name, User.id)
    )
    return [PerformanceFilterOption(value=str(u.id), label=u.name) for u in users]


def get_rules(db: Session, month: str | None = None) -> PerformanceRulesResponse:
    # 与绩效写路径的排他锁互斥：规则/管理人/台账多个 SELECT 取同一已提交快照。
    db.execute(text("SELECT pg_advisory_xact_lock_shared(20261218, 1)"))
    rules = list(
        db.scalars(
            select(PerformanceRuleVersion).order_by(
                PerformanceRuleVersion.effective_month, PerformanceRuleVersion.id
            )
        )
    )
    months = _signed_months(db)
    month_options = [PerformanceFilterOption(value=m, label=month_label(m)) for m in months]
    default_month = months[-1] if months else month_key(today_shanghai())
    if month is not None:
        if month not in months:
            raise AppError(
                "签单月不在可选范围",
                code=CODE_INPUT_INVALID,
                status_code=422,
                field_errors={"month": "签单月不在可选范围"},
            )
        selected = month
    else:
        selected = default_month if month_options else None
    selected_date = month_start(selected) if selected else None
    applicable = _applicable_rule(rules, selected_date) if selected_date is not None else None
    all_ledger_months = _ledger_months(db)
    selected_has_ledger = bool(selected and selected in all_ledger_months)
    rule_locked = False
    if applicable is not None:
        next_effective = min(
            (
                rule.effective_month
                for rule in rules
                if rule.effective_month > applicable.effective_month
            ),
            default=None,
        )
        start_key = month_key(applicable.effective_month)
        next_key = month_key(next_effective) if next_effective is not None else None
        rule_locked = any(
            m >= start_key and (next_key is None or m < next_key) for m in all_ledger_months
        )

    versions: list[PerformanceRuleVersionRow] = []
    for rule in rules:
        if applicable is not None and rule.id == applicable.id:
            status_label, tone = "当前适用", "red"
        elif selected_date is not None and rule.effective_month > selected_date:
            status_label, tone = "后续版本", "grey"
        else:
            status_label, tone = "历史版本", "grey"
        versions.append(
            PerformanceRuleVersionRow(
                version_label=rule.version_label,
                effective_month=month_key(rule.effective_month),
                effective_month_label=month_label(rule.effective_month),
                status_label=status_label,
                status_tone=tone,
                summary=_scheme_summary(rule),
            )
        )

    assignment = data_assignment = None
    if selected is not None:
        data_assignment = db.get(PerformanceManagerAssignment, month_start(selected))
    assignment = data_assignment
    is_empty = not rules
    start_month_key = month_key(rules[0].effective_month) if rules else None
    if is_empty:
        locked = True
        status_label, tone = "未配置", "amber"
        hint = "请先设置核算规则，再配置管理人。"
        current_name = "未配置"
    elif selected is not None and start_month_key is not None and selected < start_month_key:
        locked = True
        status_label, tone = "尚未开始", "grey"
        hint = "所选签单月早于核算起始月，不参与绩效。"
        current_name = assignment.manager_name if assignment else "未配置"
    elif selected_has_ledger:
        locked = True
        status_label, tone = "已固定", "grey"
        hint = "该签单月已发生结算，管理人和点数规则已固定；换人只影响之后尚未结算的签单月。"
        current_name = assignment.manager_name if assignment is not None else "未配置"
    elif assignment is not None:
        locked = False
        status_label, tone = "在任", "green"
        hint = "只影响尚未发生结算的签单月。"
        current_name = assignment.manager_name
    else:
        locked = False
        status_label, tone = "未配置", "amber"
        hint = "只影响尚未发生结算的签单月。"
        current_name = "未配置"

    return PerformanceRulesResponse(
        selected_month=selected,
        default_month=months[-1] if months else None,
        month_options=month_options,
        rule=_rule_data(applicable) if applicable is not None else None,
        rule_summary=_scheme_summary(applicable) if applicable is not None else "未配置核算规则",
        versions=versions,
        editable_months=editable_months(db),
        manager=PerformanceManagerBox(
            current_id=assignment.manager_user_id if assignment else None,
            current_name=current_name,
            locked=locked,
            status_label=status_label,
            status_tone=tone,
            hint=hint,
            updated_at=assignment.assigned_at if assignment else None,
            options=_manager_options(db),
        ),
        rule_locked=rule_locked,
        can_edit_rule=bool(editable_months(db)),
        start_month=start_month_key,
        is_empty=is_empty,
    )
