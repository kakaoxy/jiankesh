"""绩效佣金写操作：规则/管理人保存、自动回调、预览一致的汇总结算。"""

from __future__ import annotations

import hashlib
import json
from decimal import Decimal
from typing import Any

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    PerformanceAccount,
    PerformanceBatch,
    PerformanceLedgerEntry,
    PerformanceOrderLock,
    PerformancePayout,
)
from app.schemas.performance import (
    PerformanceBatchSummary,
    PerformancePreviewPerson,
    PerformanceSettlementConfirmRequest,
    PerformanceSettlementResponse,
)
from app.services.audit import write_audit
from app.services.auth import CurrentUser
from app.services.performance.core import (
    CODE_INPUT_INVALID,
    CODE_PREVIEW_STALE,
    _parties,
    from_cents,
    load_derived,
    month_start,
    now_utc,
)
from app.services.performance.planning import build_plan
from app.services.performance.write_common import (
    _acquire_write_lock,
    _money_decimal,
    _next_id,
)

MSG_PREVIEW_STALE = "绩效数据已变化，请重新预览后再确认"
MSG_INPUT = "绩效参数不合法"
MSG_EXACT_INPUT = "请核对输入后再保存"
MSG_MANAGER_FORBIDDEN = "管理人必须是启用的跟单员工"


def reconcile_performance(
    db: Session,
    *,
    reason: str,
    current: CurrentUser | None = None,
    request: Request | None = None,
) -> PerformanceBatch | None:
    """把已结算条目当前应得低于已记金额的差额立即挂回调/待扣。"""
    db.flush()
    _acquire_write_lock(db)
    data = load_derived(db)
    negatives: list[tuple[Any, int]] = []
    for e in data.entries:
        if e.recognized_cents > e.eligible_cents:
            negatives.append((e, e.eligible_cents - e.recognized_cents))
    if not negatives:
        return None
    now = now_utc()
    batch_id = _next_id(db, "performance_batches")
    batch_no = f"ADJ-{batch_id:06d}"
    months = sorted({e.month for e, _ in negatives})
    batch = PerformanceBatch(
        id=batch_id,
        batch_no=batch_no,
        kind="auto",
        settled_at=now,
        operator_id=current.id if current is not None else None,
        operator_name=current.name if current is not None else "系统",
        months=months,
        reason=reason[:255],
    )
    db.add(batch)
    db.flush()
    for e, delta in negatives:
        db.add(
            PerformanceLedgerEntry(
                batch_id=batch_id,
                entry_key=e.key,
                order_id=e.order_id,
                sign_month=month_start(e.month),
                person_id=e.person_id,
                person_name=e.person_name,
                role=e.role,
                kind="adjust",
                delta_amount=from_cents(delta),
                rate_label=e.rate_label,
                original_rate_label=e.original_rate_label,
                note=reason[:255],
                created_at=now,
            )
        )
        account = db.get(PerformanceAccount, e.person_id)
        if account is None:
            account = PerformanceAccount(
                person_id=e.person_id, outstanding_debt_amount=Decimal("0.00")
            )
            db.add(account)
        account.outstanding_debt_amount = _money_decimal(
            account.outstanding_debt_amount + from_cents(-delta)
        )
        account.updated_at = now
    db.flush()
    write_audit(
        db,
        actor=current,  # type: ignore[arg-type]
        module="财务订单",
        action_code="performance.adjustment.create",
        result="success",
        request=request,
        object_type="performance_batch",
        object_id=str(batch_id),
        object_name=batch_no,
        detail_summary=f"自动回调 {len(negatives)} 条计佣行 · {reason}"[:255],
        after_json={
            "batch_no": batch_no,
            "entries": [
                {"entry_key": e.key, "delta": format(from_cents(delta), "f")}
                for e, delta in negatives
            ],
        },
    )
    db.flush()
    return batch


def is_order_ownership_locked(db: Session, order_id: int) -> bool:
    return db.get(PerformanceOrderLock, order_id) is not None


def _request_hash(payload: PerformanceSettlementConfirmRequest) -> str:
    material = payload.model_dump(mode="json")
    return hashlib.sha256(
        json.dumps(material, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode(
            "utf-8"
        )
    ).hexdigest()


def _existing_response(db: Session, batch: PerformanceBatch) -> PerformanceSettlementResponse:
    payouts = list(
        db.scalars(
            select(PerformancePayout)
            .where(PerformancePayout.batch_id == batch.id)
            .order_by(PerformancePayout.id)
        )
    )
    line_count = sum(
        1
        for row in db.scalars(
            select(PerformanceLedgerEntry).where(PerformanceLedgerEntry.batch_id == batch.id)
        )
    )
    return PerformanceSettlementResponse(
        batch=PerformanceBatchSummary(
            batch_no=batch.batch_no,
            settled_at=batch.settled_at,
            operator_name=batch.operator_name,
            months=[str(m) for m in (batch.months or [])],
            line_count=line_count,
            withheld_amount=sum((p.withheld_amount for p in payouts), Decimal("0.00")),
            paid_amount=sum((p.paid_amount for p in payouts), Decimal("0.00")),
        ),
        people=[
            PerformancePreviewPerson(
                person_id=p.person_id,
                person_name=p.person_name,
                delta_amount=p.delta_amount,
                debt_before_amount=p.debt_before_amount,
                withheld_amount=p.withheld_amount,
                paid_amount=p.paid_amount,
            )
            for p in payouts
        ],
    )


def confirm_settlement(
    db: Session,
    current: CurrentUser,
    request: Request,
    payload: PerformanceSettlementConfirmRequest,
    idempotency_key: str | None,
) -> PerformanceSettlementResponse:
    key = (idempotency_key or "").strip()
    if not key:
        raise AppError(
            "缺少 Idempotency-Key 请求头",
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"Idempotency-Key": "缺少 Idempotency-Key 请求头"},
        )
    if len(key) > 64:
        raise AppError(
            "Idempotency-Key 长度不能超过 64 个字符",
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"Idempotency-Key": "Idempotency-Key 长度不能超过 64 个字符"},
        )
    _acquire_write_lock(db)
    digest = _request_hash(payload)
    existing = db.scalar(select(PerformanceBatch).where(PerformanceBatch.request_key == key))
    if existing is not None:
        if existing.request_hash != digest or existing.kind != "settle":
            raise AppError(
                "幂等键已用于不同的请求内容，请更换新的幂等键后重试",
                code=40935,
                status_code=409,
            )
        return _existing_response(db, existing)

    data = load_derived(db)
    plan = build_plan(data, payload.selected_keys)
    if plan.token != payload.preview_token:
        raise AppError(MSG_PREVIEW_STALE, code=CODE_PREVIEW_STALE, status_code=409)
    now = now_utc()
    batch_id = _next_id(db, "performance_batches")
    batch_no = f"JS-{batch_id:06d}"
    months = sorted({line.month for line in plan.lines})
    batch = PerformanceBatch(
        id=batch_id,
        batch_no=batch_no,
        kind="settle",
        settled_at=now,
        operator_id=current.id,
        operator_name=current.name,
        months=months,
        reason="绩效汇总结算",
        request_key=key,
        request_hash=digest,
    )
    db.add(batch)
    # 对齐本次确定会写实发的账户行；全局绩效写锁已持有，此锁定保证与其它同库写者互斥。
    db.scalars(
        select(PerformanceAccount)
        .where(PerformanceAccount.person_id.in_([p.person_id for p in plan.people]))
        .with_for_update()
    ).all()
    for line in plan.lines:
        db.add(
            PerformanceLedgerEntry(
                batch_id=batch_id,
                entry_key=line.key,
                order_id=line.order_id,
                sign_month=month_start(line.month),
                person_id=line.person_id,
                person_name=line.person_name,
                role=line.role,
                kind=line.kind,
                delta_amount=from_cents(line.delta_cents),
                rate_label=line.rate_label,
                original_rate_label=line.original_rate_label,
                note=line.note,
                created_at=now,
            )
        )
    for p in plan.people:
        account = db.get(PerformanceAccount, p.person_id)
        if account is None:
            account = PerformanceAccount(
                person_id=p.person_id, outstanding_debt_amount=Decimal("0.00")
            )
            db.add(account)
        account.outstanding_debt_amount = from_cents(p.debt_before_cents - p.withheld_cents)
        account.updated_at = now
        db.add(
            PerformancePayout(
                batch_id=batch_id,
                person_id=p.person_id,
                person_name=p.person_name,
                delta_amount=from_cents(p.delta_cents),
                debt_before_amount=from_cents(p.debt_before_cents),
                withheld_amount=from_cents(p.withheld_cents),
                paid_amount=from_cents(p.paid_cents),
                created_at=now,
            )
        )
    # 首次发生结算的订单：写归属快照并同步既有 046 锁定时间。
    locked_order_ids = {line.order_id for line in plan.lines if line.kind == "new"}
    for order_id in sorted(locked_order_ids):
        if order_id in data.locks:
            continue
        order = data.order_by_id.get(order_id)
        if order is None:
            continue
        parties = _parties(order, None)
        db.add(
            PerformanceOrderLock(
                order_id=order_id,
                locked_at=now,
                primary_sales_id=parties.primary_id,
                primary_sales_name=parties.primary_name,
                secondary_sales_id=parties.secondary_id,
                secondary_sales_name=parties.secondary_name,
                secondary_share_bp=parties.secondary_bp,
                follower_id=parties.follower_id,
                follower_name=parties.follower_name,
                receiver_id=parties.receiver_id,
                receiver_name=parties.receiver_name,
            )
        )
        if order.sales_contribution_locked_at is None:
            order.sales_contribution_locked_at = now
    db.flush()
    summary = (
        f"确认绩效汇总结算 {batch_no} · {len(plan.lines)} 条 · "
        f"实发 ¥{from_cents(plan.total_paid_cents):,.2f}"
    )
    write_audit(
        db,
        actor=current,  # type: ignore[arg-type]
        module="财务订单",
        action_code="performance.settlement.confirm",
        result="success",
        request=request,
        object_type="performance_batch",
        object_id=str(batch_id),
        object_name=batch_no,
        detail_summary=summary,
        after_json={
            "batch_no": batch_no,
            "months": months,
            "line_count": len(plan.lines),
            "withheld_amount": format(from_cents(plan.total_withheld_cents), "f"),
            "paid_amount": format(from_cents(plan.total_paid_cents), "f"),
            "people": [
                {"person_id": p.person_id, "paid_amount": format(from_cents(p.paid_cents), "f")}
                for p in plan.people
            ],
        },
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise
    return PerformanceSettlementResponse(
        batch=PerformanceBatchSummary(
            batch_no=batch_no,
            settled_at=now,
            operator_name=current.name,
            months=months,
            line_count=len(plan.lines),
            withheld_amount=from_cents(plan.total_withheld_cents),
            paid_amount=from_cents(plan.total_paid_cents),
        ),
        people=[
            PerformancePreviewPerson(
                person_id=p.person_id,
                person_name=p.person_name,
                delta_amount=from_cents(p.delta_cents),
                debt_before_amount=from_cents(p.debt_before_cents),
                withheld_amount=from_cents(p.withheld_cents),
                paid_amount=from_cents(p.paid_cents),
            )
            for p in plan.people
        ],
    )
