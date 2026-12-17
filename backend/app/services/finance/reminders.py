"""到期提醒列表、铃铛概览与提醒规则配置（049 §4.7、§5.11）。"""

from datetime import UTC, date, datetime

from fastapi import Request
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import BankBranch, FinanceBranchReminderSetting, FinanceSetting
from app.schemas.finance import (
    FinanceBranchReminderSetting as FinanceBranchReminderSettingResponse,
)
from app.schemas.finance import (
    FinanceReminderItem,
    FinanceReminderSettings,
    FinanceReminderSettingsUpdate,
    FinanceRemindersResponse,
    FinanceReminderStats,
    FinanceReminderSummary,
)
from app.services.auth import CurrentUser
from app.services.finance.calc import (
    DEFAULT_ADVANCE_DAYS,
    DEFAULT_BRANCH_DAYS,
    DEFAULT_NON_ADVANCE_DAYS,
    DEFAULT_SUBSIDY_RATE,
    ZERO,
    AlertEntry,
    ComputedOrder,
    alert_entries,
    alert_stats,
    alert_stats_for,
    q2,
)
from app.services.finance.common import (
    CODE_REMINDER_BRANCHES_INVALID,
    MSG_REMINDER_BRANCH_MISSING,
    MSG_REMINDER_DAYS,
    MSG_REMINDER_DUPLICATE_BRANCH,
    FinanceData,
    load_all_computed,
    record_finance_audit,
)

_ACTION_INVALID = "finance.reminder.settings.update"
# 事务级 advisory lock key（仅规则保存使用）：首保存时 finance_settings 行尚不存在，
# 仅靠 SELECT FOR UPDATE 无法互斥两个同时 INSERT 的请求，会触发唯一键 500。
_SETTINGS_LOCK_KEY = 2026121601


def _build_reminder_items(calcs: list[ComputedOrder]) -> list[tuple[AlertEntry, ComputedOrder]]:
    rows: list[tuple[AlertEntry, ComputedOrder]] = []
    for calc in calcs:
        for entry in alert_entries(calc):
            rows.append((entry, calc))
    rows.sort(
        key=lambda pair: (
            pair[0].due_date,
            0 if pair[0].kind == "payable" else 1,
            pair[1].finance.id,
        )
    )
    return rows


def _settings_response(data: FinanceData, calcs: list[ComputedOrder]) -> FinanceReminderSettings:
    setting = data.setting
    branch_rows = {row.branch_id: row.days for row in data.branch_settings}
    institutions: dict[int, str] = {}
    # 以最新财务订单的机构展示名为准；同一机构多单只出现一次。
    for calc in sorted(calcs, key=lambda item: item.finance.id):
        # 只列出 bank_branches 仍存在的机构：历史订单引用的悬空 branch_id 按默认 90 天计算，
        # 不提供单独覆盖，避免 GET 返回的 branches 保存时被 PUT 以「机构不存在」拒绝。
        if calc.branch_id is not None and calc.branch_id in data.branches:
            institutions[calc.branch_id] = calc.institution_name
    branches = [
        FinanceBranchReminderSettingResponse(
            branch_id=branch_id,
            institution_name=name,
            days=branch_rows.get(branch_id, DEFAULT_BRANCH_DAYS),
            is_custom=branch_id in branch_rows,
        )
        for branch_id, name in sorted(institutions.items(), key=lambda item: (item[1], item[0]))
    ]
    return FinanceReminderSettings(
        employee_non_advance_days=(
            setting.employee_non_advance_days if setting is not None else DEFAULT_NON_ADVANCE_DAYS
        ),
        employee_advance_days=(
            setting.employee_advance_days if setting is not None else DEFAULT_ADVANCE_DAYS
        ),
        advance_subsidy_rate=(
            setting.advance_subsidy_rate if setting is not None else DEFAULT_SUBSIDY_RATE
        ),
        updated_by_name=setting.updated_by_name if setting is not None else None,
        updated_at=setting.updated_at if setting is not None else None,
        branches=branches,
    )


def build_reminders(db: Session, *, today: date | None = None) -> FinanceRemindersResponse:
    # 提醒列表/汇总只用到到期状态与金额，不展示应付分项与回款明细。
    data, calcs = load_all_computed(
        db, today=today, include_receipts=False, build_payable_items=False
    )
    rows = _build_reminder_items(calcs)
    items: list[FinanceReminderItem] = []
    for entry, calc in rows:
        if entry.kind == "payable":
            kind_label = "员工应付"
            party_name = calc.order.sales_name or "—"
            key = f"pay-{calc.finance.id}"
        else:
            kind_label = "银行应收"
            party_name = calc.institution_name
            key = f"recv-{calc.finance.id}"
        items.append(
            FinanceReminderItem(
                key=key,
                kind=entry.kind,
                kind_label=kind_label,
                finance_order_id=calc.finance.id,
                finance_no=calc.finance.order_no,
                order_no=calc.order.order_no or "",
                client_name=calc.order.customer_name,
                party_name=party_name,
                institution_name=calc.institution_name,
                due_date=entry.due_date,
                due_short=f"{entry.due_date:%m-%d}",
                days=entry.days,
                state=entry.state,
                note=entry.note,
                outstanding=entry.outstanding,
                action_label="去订单登记",
                action_href=f"/finance/orders/{calc.finance.id}",
            )
        )
    stats_raw = alert_stats((entry for entry, _ in rows))
    overdue = [entry for entry, _ in rows if entry.state == "over"]
    soon = [entry for entry, _ in rows if entry.state == "soon"]
    earliest_overdue = (
        min(overdue, key=lambda entry: (entry.due_date, entry.kind)) if overdue else None
    )
    nearest_soon = min(soon, key=lambda entry: (entry.due_date, entry.kind)) if soon else None
    stats = FinanceReminderStats(
        total_count=len(items),
        payable_count=sum(1 for entry, _ in rows if entry.kind == "payable"),
        receivable_count=sum(1 for entry, _ in rows if entry.kind == "receivable"),
        overdue_count=stats_raw.overdue_count,
        soon_count=stats_raw.soon_count,
        overdue_amount=q2(sum((entry.outstanding for entry in overdue), ZERO)),
        soon_amount=q2(sum((entry.outstanding for entry in soon), ZERO)),
        overdue_earliest_due=earliest_overdue.due_date if earliest_overdue else None,
        soon_nearest_due=nearest_soon.due_date if nearest_soon else None,
        overdue_earliest_days=(-earliest_overdue.days) if earliest_overdue else None,
        soon_nearest_days=nearest_soon.days if nearest_soon else None,
    )
    return FinanceRemindersResponse(
        today=data.today,
        settings=_settings_response(data, calcs),
        stats=stats,
        items=items,
    )


def reminder_summary(db: Session, *, today: date | None = None) -> FinanceReminderSummary:
    _, calcs = load_all_computed(db, today=today, include_receipts=False, build_payable_items=False)
    stats = alert_stats_for(calcs)
    return FinanceReminderSummary(
        reminder_count=stats.reminder_count,
        overdue_count=stats.overdue_count,
        soon_count=stats.soon_count,
    )


def _snapshot(non_advance: int, advance: int, branches: dict[str, int]) -> dict[str, object]:
    return {
        "employee_non_advance_days": non_advance,
        "employee_advance_days": advance,
        "branches": dict(sorted(branches.items())),
    }


def update_reminder_settings(
    db: Session,
    current: CurrentUser,
    request: Request,
    payload: FinanceReminderSettingsUpdate,
) -> FinanceRemindersResponse:
    """保存全局两档天数与指定机构回款天数（仅 upsert 传入机构），返回重算后的提醒。"""
    branch_ids = [branch.branch_id for branch in payload.branches]
    if len(set(branch_ids)) != len(branch_ids):
        raise AppError(
            MSG_REMINDER_DUPLICATE_BRANCH,
            code=CODE_REMINDER_BRANCHES_INVALID,
            status_code=422,
            field_errors={"branches": MSG_REMINDER_DUPLICATE_BRANCH},
        )
    if branch_ids:
        existing_ids = set(db.scalars(select(BankBranch.id).where(BankBranch.id.in_(branch_ids))))
        if any(branch_id not in existing_ids for branch_id in branch_ids):
            raise AppError(
                MSG_REMINDER_BRANCH_MISSING,
                code=CODE_REMINDER_BRANCHES_INVALID,
                status_code=422,
                field_errors={"branches": MSG_REMINDER_BRANCH_MISSING},
            )

    db.execute(
        text("SELECT pg_advisory_xact_lock(CAST(:key AS bigint))"),
        {"key": _SETTINGS_LOCK_KEY},
    )
    setting = db.get(FinanceSetting, 1, with_for_update=True)
    all_branch_rows = list(db.scalars(select(FinanceBranchReminderSetting)))
    locked_rows = (
        list(
            db.scalars(
                select(FinanceBranchReminderSetting)
                .where(FinanceBranchReminderSetting.branch_id.in_(branch_ids))
                .order_by(FinanceBranchReminderSetting.branch_id)
                .with_for_update()
            )
        )
        if branch_ids
        else []
    )
    locked_map = {row.branch_id: row for row in locked_rows}

    before_non = (
        setting.employee_non_advance_days if setting is not None else DEFAULT_NON_ADVANCE_DAYS
    )
    before_adv = setting.employee_advance_days if setting is not None else DEFAULT_ADVANCE_DAYS
    before_branches = {str(row.branch_id): row.days for row in all_branch_rows}
    before = _snapshot(before_non, before_adv, before_branches)

    now = datetime.now(UTC)
    non_advance = payload.employee_non_advance_days
    advance = payload.employee_advance_days
    if setting is None:
        setting = FinanceSetting(
            id=1,
            employee_non_advance_days=non_advance,
            employee_advance_days=advance,
            advance_subsidy_rate=DEFAULT_SUBSIDY_RATE,
            updated_by_id=current.id,
            updated_by_name=current.name,
            updated_at=now,
        )
        db.add(setting)
    else:
        setting.employee_non_advance_days = non_advance
        setting.employee_advance_days = advance
        setting.updated_by_id = current.id
        setting.updated_by_name = current.name
        setting.updated_at = now
    for branch in payload.branches:
        row = locked_map.get(branch.branch_id)
        if row is None:
            db.add(
                FinanceBranchReminderSetting(
                    branch_id=branch.branch_id,
                    days=branch.days,
                    updated_by_id=current.id,
                    updated_by_name=current.name,
                    updated_at=now,
                )
            )
        else:
            row.days = branch.days
            row.updated_by_id = current.id
            row.updated_by_name = current.name
            row.updated_at = now
    after_branches = {
        **before_branches,
        **{str(branch.branch_id): branch.days for branch in payload.branches},
    }
    after = _snapshot(non_advance, advance, after_branches)
    record_finance_audit(
        db,
        request,
        current,
        action_code=_ACTION_INVALID,
        object_type="finance_settings",
        object_id="1",
        object_name="到期提醒规则",
        detail_summary=f"保存到期提醒规则：非垫付 {non_advance} 天 / 垫付 {advance} 天",
        before=before,
        after=after,
    )
    db.commit()
    return build_reminders(db)


__all__ = [
    "MSG_REMINDER_DAYS",
    "build_reminders",
    "reminder_summary",
    "update_reminder_settings",
]
