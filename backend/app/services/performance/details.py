"""绩效佣金只读接口视图：员工月度点数、订单结算、历史、待扣、核算与回款批。"""

from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.schemas.performance import (
    PerformanceCalculationBatch,
    PerformanceCalculationEntry,
    PerformanceCalculationResponse,
    PerformanceDebtDetailResponse,
    PerformanceDebtRow,
    PerformanceHistoryResponse,
    PerformanceHistoryRow,
    PerformanceRecap,
    PerformanceReceiptBatchCard,
    PerformanceReceiptBatchesResponse,
    PerformanceReceiptBatchRow,
    PerformanceSettlementRecord,
)
from app.services.performance.core import (
    CODE_NOT_FOUND,
    ROLE_LABELS,
    ROLE_ORDER,
    Entry,
    build_order_entries_text,
    current_batch_cards,
    fmt_wan,
    load_derived,
    month_key,
    month_label,
    to_cents,
)
from app.services.performance.queries import (
    _employee_options,
    _month_options,
    _validate_employee,
    _validate_month,
    money,
)


def get_history(
    db: Session,
    *,
    employee_id: int | None = None,
    month: str | None = None,
) -> PerformanceHistoryResponse:
    data = load_derived(db)
    employees = _employee_options(data)
    _validate_employee(employee_id, employees)
    _validate_month(month, data)
    rows: list[PerformanceHistoryRow] = []
    filtered_entries: list[Entry] = []
    for e in data.entries:
        if not (
            e.original_settled_cents != 0 or e.adjustment_cents != 0 or e.recognized_cents != 0
        ):
            continue
        if employee_id is not None and e.person_id != employee_id:
            continue
        if month is not None and e.month != month:
            continue
        filtered_entries.append(e)
    filtered_entries.sort(
        key=lambda e: (
            e.month,
            data.order_by_id[e.order_id].sign_date or date.min
            if e.order_id in data.order_by_id
            else date.min,
            e.order_id,
            e.person_id,
            ROLE_ORDER.get(e.role, 9),
        )
    )
    for e in filtered_entries:
        order = data.order_by_id.get(e.order_id)
        has_adj = e.adjustment_cents != 0
        if e.role == "sales":
            if e.point_changed:
                suffix = (
                    "因订单取消重算"
                    if order is not None and order.stage == "cancelled"
                    else "因当前重算变化"
                )
                point_note = f"原结算时点数为 {e.original_rate_label or '—'}，{suffix}"
            else:
                point_note = "签单月点数未变"
        else:
            point_note = "按单规则" if not e.ghost else "订单已取消或资格撤回，原结算保留"
        rows.append(
            PerformanceHistoryRow(
                key=e.key,
                order_id=e.order_id,
                order_no=order.order_no
                if order is not None and order.order_no
                else str(e.order_id),
                sign_date=order.sign_date if order is not None and order.sign_date else date.min,
                month=e.month,
                month_label=month_label(e.month),
                person_id=e.person_id,
                person_name=e.person_name,
                role=e.role,  # type: ignore[arg-type]
                role_label=ROLE_LABELS.get(e.role, e.role),
                point_display=e.point_display,
                point_note=point_note,
                point_changed=e.point_changed,
                original_settled_amount=money(e.original_settled_cents),
                adjustment_amount=money(e.adjustment_cents),
                net_amount=money(e.recognized_cents),
                status_label="有调整" if has_adj else "已结算",
                status_tone="amber" if has_adj else "green",
            )
        )
    original_total = sum(e.original_settled_cents for e in filtered_entries)
    adjust_total = sum(e.adjustment_cents for e in filtered_entries)
    net_total = sum(e.recognized_cents for e in filtered_entries)

    settle_records: list[PerformanceSettlementRecord] = []
    for batch in sorted(
        (b for b in data.batches if b.kind == "settle"), key=lambda b: b.id, reverse=True
    ):
        label_months = [str(x) for x in (batch.months or [])]
        if not label_months:
            label_months = sorted(
                {month_key(row.sign_month) for row in data.ledger if row.batch_id == batch.id}
            )
        line_count = sum(1 for row in data.ledger if row.batch_id == batch.id)
        batch_payouts = [p for p in data.payouts if p.batch_id == batch.id]
        settle_records.append(
            PerformanceSettlementRecord(
                batch_no=batch.batch_no,
                operator_name=batch.operator_name,
                settled_at=batch.settled_at,
                months=label_months,
                month_labels=[month_label(m) for m in label_months],
                line_count=line_count,
                withheld_amount=money(sum(to_cents(p.withheld_amount) for p in batch_payouts)),
                paid_amount=money(sum(to_cents(p.paid_amount) for p in batch_payouts)),
            )
        )
    return PerformanceHistoryResponse(
        rows=rows,
        recap=PerformanceRecap(
            entry_count=len(filtered_entries),
            original_total=money(original_total),
            adjustment_total=money(adjust_total),
            net_total=money(net_total),
        ),
        settlement_records=settle_records,
        employees=employees,
        months=_month_options(data),
    )


def get_debt_detail(db: Session, person_id: int) -> PerformanceDebtDetailResponse:
    data = load_derived(db)
    account_debt = data.accounts.get(person_id, 0)
    if account_debt <= 0:
        raise AppError("当前没有待扣明细", code=CODE_NOT_FOUND, status_code=404)
    entries = [e for e in data.entries if e.person_id == person_id and e.adjustment_cents < 0]
    if not entries:
        raise AppError("当前没有待扣明细", code=CODE_NOT_FOUND, status_code=404)
    entries.sort(key=lambda e: (e.month, e.order_id, ROLE_ORDER.get(e.role, 9)))
    batch_by_id = {b.id: b for b in data.batches}
    rows: list[PerformanceDebtRow] = []
    for e in entries:
        order = data.order_by_id.get(e.order_id)
        neg_rows = [
            row
            for row in data.ledger_by_key.get(e.key, [])
            if row.kind == "adjust" and to_cents(row.delta_amount) < 0
        ]
        latest = max(neg_rows, key=lambda row: row.id) if neg_rows else None
        batch_no = (
            batch_by_id[latest.batch_id].batch_no
            if latest is not None and latest.batch_id in batch_by_id
            else None
        )
        neg_sum = sum(to_cents(row.delta_amount) for row in neg_rows)
        rows.append(
            PerformanceDebtRow(
                order_id=e.order_id,
                order_no=order.order_no
                if order is not None and order.order_no
                else str(e.order_id),
                sign_date=order.sign_date if order is not None and order.sign_date else date.min,
                month=e.month,
                month_label=month_label(e.month),
                role=e.role,  # type: ignore[arg-type]
                role_label=ROLE_LABELS.get(e.role, e.role),
                point_display=e.point_display,
                original_settled_amount=money(e.original_settled_cents),
                adjustment_amount=money(neg_sum),
                net_amount=money(e.recognized_cents),
                created_at=latest.created_at,
                batch_no=batch_no,
            )
        )

    person_name = entries[0].person_name
    relevant_months = sorted({e.month for e in entries})
    canceled = [
        o
        for o in data.orders
        if o.stage == "cancelled"
        and o.sign_date is not None
        and month_key(o.sign_date) in relevant_months
    ]
    month_labels = "、".join(month_label(m) for m in relevant_months)
    if canceled:
        orders_text = "、".join(
            f"{o.order_no}（{fmt_wan(to_cents(o.commercial_loan_amount))}）" for o in canceled
        )
        changed = next((e for e in entries if e.role == "sales" and e.point_changed), None)
        if changed is not None:
            rate_part = f"{changed.original_rate_label} → {changed.rate_label}"
        else:
            rate_part = "相关角色按单规则重算"
        cause_text = (
            f"{orders_text} 已取消，{month_labels}有效签单金额减少，"
            f"{person_name}月度点数{rate_part}；"
            f"此前按原点数结算的这 {len(entries)} 笔订单按差额冲回。"
        )
    else:
        cause_text = (
            f"{month_labels}计佣基础或结算资格变化，{person_name}相关计佣行按当前规则重算；"
            f"此前按原结果结算的这 {len(entries)} 笔订单按差额冲回，计入本人待扣。"
        )
    return PerformanceDebtDetailResponse(
        person_id=person_id,
        person_name=person_name,
        total_debt=money(account_debt),
        count=len(rows),
        cause_text=cause_text,
        rows=rows,
    )


def get_calculation(db: Session, order_id: int) -> PerformanceCalculationResponse:
    data = load_derived(db)
    order = data.order_by_id.get(order_id)
    result = data.order_results_by_id.get(order_id)
    if order is None or result is None:
        raise AppError("订单不在绩效核算范围", code=CODE_NOT_FOUND, status_code=404)
    entries = []
    for e in result.entries:
        adjust = e.adjustment_cents
        label = "回调金额" if adjust < 0 else "补差金额" if adjust > 0 else "调整"
        entries.append(
            PerformanceCalculationEntry(
                person_id=e.person_id,
                person_name=e.person_name,
                role=e.role,  # type: ignore[arg-type]
                role_label=ROLE_LABELS.get(e.role, e.role),
                point_display=e.point_display,
                target_amount=money(e.target_cents),
                original_settled_amount=money(e.original_settled_cents),
                adjustment_amount=money(adjust),
                adjust_label=label,
                note=e.note,
            )
        )
    receipt = (
        PerformanceCalculationBatch(
            batch_no=result.batch_no or "—",
            batch_date=result.batch_date,
            bank_label=result.bank_label,
        )
        if result.batch_key
        else None
    )
    return PerformanceCalculationResponse(
        order_id=order.id,
        order_no=order.order_no or str(order.id),
        sign_date=order.sign_date or date.min,
        month=result.month,
        month_label=month_label(result.month),
        sign_amount=money(result.sign_cents),
        status_label=result.status_label,
        status_tone=result.status_tone,
        receipt_batch=receipt,
        point_note=f"点数是该员工在 {month_label(result.month)} 的签单月点数；同月所有订单共用",
        entries=entries,
    )


def get_receipt_batches(db: Session) -> PerformanceReceiptBatchesResponse:
    data = load_derived(db)
    cards: list[PerformanceReceiptBatchCard] = []
    for card in current_batch_cards(data):
        rows = []
        for result in card["rows"]:
            order = result.order
            rows.append(
                PerformanceReceiptBatchRow(
                    order_id=order.id,
                    order_no=order.order_no or str(order.id),
                    sign_date=order.sign_date or date.min,
                    month=result.month,
                    month_label=month_label(result.month),
                    sign_amount=money(result.sign_cents),
                    points_text=build_order_entries_text(result),
                    status_label=result.status_label,
                    status_tone=result.status_tone,
                )
            )
        cards.append(
            PerformanceReceiptBatchCard(
                batch_key=card["batch_key"],
                batch_no=card["batch_no"],
                batch_date=card["batch_date"],
                batch_date_label=card["batch_date_label"],
                bank_label=card["bank_label"],
                month_tag=card["month_tag"],
                is_cross_month=card["is_cross_month"],
                order_count=card["order_count"],
                rows=rows,
                pending_amount=money(card["pending_amount"]),
                settled_amount=money(card["settled_amount"]),
            )
        )
    return PerformanceReceiptBatchesResponse(batches=cards)
