"""财务订单写操作（049 §5.4–5.6）：批量垫付补贴、单笔银行回款、登记员工付款。

所有写操作先 `SELECT ... FOR UPDATE` 锁定 FinanceOrder 行，再读取结算项/收付款串行化并发；
写库失败回滚并清理已上传凭证，成功与审计同事务提交（导出审计见 export.py）。
"""

import re
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation

from fastapi import Request, UploadFile
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    FinanceOrder,
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
)
from app.schemas.finance import (
    FinanceAdvanceChangedItem,
    FinanceAdvanceSkippedItem,
    FinanceAdvanceSubsidyRequest,
    FinanceAdvanceSubsidyResponse,
    FinanceOrderDetailResponse,
)
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.finance import storage
from app.services.finance.calc import (
    ZERO,
    ComputedOrder,
    fmt_money,
    fmt_plain,
    q2,
)
from app.services.finance.common import (
    CODE_INPUT_INVALID,
    CODE_ORDER_NOT_FOUND,
    CODE_PAYABLE_SETTLED,
    CODE_PAYMENT_NOT_DISBURSED,
    CODE_RECEIPT_ITEMS_SETTLED,
    CODE_RECEIPT_NOT_DISBURSED,
    CODE_RECEIVABLE_SETTLED,
    MSG_ORDER_NOT_FOUND,
    MSG_PAYABLE_SETTLED,
    MSG_PAYMENT_NOT_DISBURSED,
    MSG_RECEIPT_ITEMS_SETTLED,
    MSG_RECEIPT_NOT_DISBURSED,
    MSG_RECEIVABLE_SETTLED,
    compute_pairs,
    finance_order_or_404,
    load_finance_data,
    mortgage_order_for,
    record_finance_audit,
)
from app.services.finance.orders import get_order_detail

MSG_RECEIPT_EMPTY_ITEMS = "请选择本次结清的应收结算项"
MSG_RECEIPT_UNKNOWN_ITEMS = "所选应收结算项不存在"
MSG_RECEIPT_DATE_FUTURE = "到账日期不能晚于今天"
MSG_PAYMENT_DATE_FUTURE = "付款日期不能晚于今天"
MSG_AMOUNT_FORMAT = "请输入正确的积分数值（最多两位小数）"
MSG_AMOUNT_ZERO = "本次付款积分需大于 0"
MSG_REMARK_TOO_LONG = "备注不能超过 200 个字符"
MSG_REMARK_INVALID = "备注包含不支持的字符"
MSG_ADVANCE_OVERPAID = "取消后员工应付将低于已付积分，不可取消垫付补贴"
MSG_AMOUNT_MAX = Decimal("999999999999.99")
# 仅接受普通小数或规范千分位（`,` 或单个空格分组，1–3 位 + 若干 3 位）；不得通过删除
# 逗号/空格把 "1,2,3"、"1 2 3" 静默改写成 123。与前端 checkAmount 一致：不收 `+`，负号
# 保留用于返回「本次付款积分需大于 0」。
_AMOUNT_RE = re.compile(
    r"-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,3}(?: [0-9]{3})+)(?:\.[0-9]{1,2})?"
)
_RECEIPT_AUDIT_ACTION = "finance.receipt.create"
_PAYMENT_AUDIT_ACTION = "finance.payment.create"
_ADVANCE_AUDIT_ACTION = "finance.advance_subsidy.update"
_DB_ID_MAX = 2_147_483_647  # PostgreSQL INTEGER 上限；越界 id 视作不存在，避免绑定报错 500。


def _next_id(db: Session, table: str) -> int:
    """先取序列值再插入，用于回填 `RC-/PAY-YYYYMMDD-{id:04d}` 单号（列 NOT NULL UNIQUE）。"""
    value = db.execute(
        text("SELECT nextval(pg_get_serial_sequence(:table_name, 'id'))"),
        {"table_name": table},
    ).scalar_one()
    return int(value)


def _is_unique_violation(exc: IntegrityError) -> bool:
    orig = exc.orig
    return getattr(orig, "sqlstate", None) == "23505" or getattr(orig, "pgcode", None) == "23505"


def _clean_remark(remark: str | None) -> str | None:
    if remark is None:
        return None
    trimmed = remark.strip()
    if len(trimmed) > 200:
        raise AppError(
            MSG_REMARK_TOO_LONG,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"remark": MSG_REMARK_TOO_LONG},
        )
    if "\x00" in trimmed:
        # PostgreSQL text 不接受 NUL：不拦截会在 flush 时抛 DataError → 500；显式拒绝，
        # 不静默删除/改写用户备注。
        raise AppError(
            MSG_REMARK_INVALID,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"remark": MSG_REMARK_INVALID},
        )
    return trimmed or None


def _check_not_future(value: date, message: str, field: str) -> None:
    if value > today_shanghai():
        raise AppError(
            message, code=CODE_INPUT_INVALID, status_code=422, field_errors={field: message}
        )


def _parse_amount(raw: str) -> Decimal:
    text_value = (raw or "").strip()
    if not _AMOUNT_RE.fullmatch(text_value):
        raise AppError(
            MSG_AMOUNT_FORMAT,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": MSG_AMOUNT_FORMAT},
        )
    try:
        value = Decimal(text_value.replace(",", "").replace(" ", ""))
    except InvalidOperation:
        raise AppError(
            MSG_AMOUNT_FORMAT,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": MSG_AMOUNT_FORMAT},
        ) from None
    if not value.is_finite() or abs(value) > MSG_AMOUNT_MAX:
        raise AppError(
            MSG_AMOUNT_FORMAT,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": MSG_AMOUNT_FORMAT},
        )
    return q2(value)


# ---------- 批量垫付补贴 ----------


def _advance_snapshot(calc: ComputedOrder, reason: str) -> dict[str, object]:
    return {
        "advance_subsidy": calc.finance.advance_subsidy,
        "subsidy_amount": fmt_plain(calc.advance_subsidy_amount),
        "payable_total": fmt_plain(calc.payable_total),
        "payable_out": fmt_plain(calc.payable_out),
        "payable_due_date": (
            calc.payable_due_date.isoformat() if calc.payable_due_date is not None else None
        ),
        "reason": reason,
    }


def update_advance_subsidy(
    db: Session,
    current: CurrentUser,
    request: Request,
    payload: FinanceAdvanceSubsidyRequest,
) -> FinanceAdvanceSubsidyResponse:
    """批量标记/取消垫付补贴：按 id 升序锁行，逐单重算应付与到期日并写审计。"""
    ids = payload.ids
    if any(order_id < 1 or order_id > _DB_ID_MAX for order_id in ids):
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    target = payload.mode == "mark"
    now = datetime.now(UTC)
    locked = list(
        db.scalars(
            select(FinanceOrder)
            .where(FinanceOrder.id.in_(ids))
            .order_by(FinanceOrder.id)
            .with_for_update()
        )
    )
    by_id = {row.id: row for row in locked}
    if any(order_id not in by_id for order_id in ids):
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    orders = {order_id: mortgage_order_for(db, by_id[order_id]) for order_id in ids}
    # 已取消订单的财务单不可再标记/取消垫付补贴（与列表/详情/导出同口径）。
    if any(orders[order_id].stage == "cancelled" for order_id in ids):
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    data = load_finance_data(db)
    before_map: dict[int, ComputedOrder] = {}
    for order_id in ids:
        before_map[order_id] = compute_pairs([(by_id[order_id], orders[order_id])], data)[0]

    reason_text = "财务标记垫付补贴" if target else "财务取消垫付补贴"
    changed: list[FinanceAdvanceChangedItem] = []
    skipped: list[FinanceAdvanceSkippedItem] = []
    delta_total = ZERO
    for order_id in ids:
        finance = by_id[order_id]
        before_calc = before_map[order_id]
        if finance.advance_subsidy is target:
            skipped.append(
                FinanceAdvanceSkippedItem(
                    finance_order_id=order_id,
                    finance_no=finance.order_no,
                    reason="已标记，无需重复处理" if target else "未标记，无需重复处理",
                )
            )
            continue
        if before_calc.disbursed and before_calc.payable_out <= 0:
            skipped.append(
                FinanceAdvanceSkippedItem(
                    finance_order_id=order_id,
                    finance_no=finance.order_no,
                    reason="员工应付已结清，不可变更垫付补贴",
                )
            )
            continue
        if not target and before_calc.payable_paid > (
            before_calc.payable_total - before_calc.advance_subsidy_amount
        ):
            # 取消垫付补贴后应付合计 = 当前应付合计 − 垫付补贴；已付高于该值时跳过不变更，
            # 避免 payable_paid > payable_total 破坏“付款不得超过未付余额”不变式。
            skipped.append(
                FinanceAdvanceSkippedItem(
                    finance_order_id=order_id,
                    finance_no=finance.order_no,
                    reason=MSG_ADVANCE_OVERPAID,
                )
            )
            continue
        before_snapshot = _advance_snapshot(before_calc, reason_text)
        finance.advance_subsidy = target
        finance.advance_subsidy_updated_at = now
        finance.advance_subsidy_updated_by = current.id
        finance.advance_subsidy_updated_by_name = current.name
        after_calc = compute_pairs([(finance, orders[order_id])], data)[0]
        after_snapshot = _advance_snapshot(after_calc, reason_text)
        delta_total += after_calc.advance_subsidy_amount - before_calc.advance_subsidy_amount
        changed.append(
            FinanceAdvanceChangedItem(
                finance_order_id=order_id,
                finance_no=finance.order_no,
                advance_subsidy=after_calc.finance.advance_subsidy,
                subsidy_amount=after_calc.advance_subsidy_amount,
                payable_total=after_calc.payable_total,
                payable_out=after_calc.payable_out,
                payable_due_date=after_calc.payable_due_date,
                is_estimate=not after_calc.disbursed,
                payable_state=after_calc.payable_state,
                payable_note=after_calc.payable_note,
            )
        )
        record_finance_audit(
            db,
            request,
            current,
            action_code=_ADVANCE_AUDIT_ACTION,
            object_type="finance_order",
            object_id=str(finance.id),
            object_name=finance.order_no,
            detail_summary=(
                f"{reason_text}：应付合计 {fmt_money(before_calc.payable_total)} → "
                f"{fmt_money(after_calc.payable_total)} 积分"
            ),
            before=before_snapshot,
            after=after_snapshot,
        )
    db.commit()
    return FinanceAdvanceSubsidyResponse(
        mode=payload.mode,
        changed_count=len(changed),
        skipped_count=len(skipped),
        delta_total=q2(delta_total),
        changed=changed,
        skipped=skipped,
    )


# ---------- 单笔登记银行回款 ----------


def _clean_item_keys(item_keys: list[str]) -> list[str]:
    # 保序去重；dict.fromkeys 为 O(n)，避免大量重复 item_keys 退化为 O(n²)。
    return list(dict.fromkeys(key for raw in item_keys if (key := (raw or "").strip())))


def create_receipt(
    db: Session,
    current: CurrentUser,
    request: Request,
    finance_order_id: int,
    *,
    item_keys: list[str],
    received_date: date,
    remark: str | None,
    voucher: UploadFile | None,
) -> FinanceOrderDetailResponse:
    """单笔登记银行回款：按所选未结应收结算项整项结清，生成回款与结算项记录。"""
    _check_not_future(received_date, MSG_RECEIPT_DATE_FUTURE, "received_date")
    clean_remark = _clean_remark(remark)
    keys = _clean_item_keys(item_keys)
    if not keys:
        raise AppError(
            MSG_RECEIPT_EMPTY_ITEMS,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"item_keys": MSG_RECEIPT_EMPTY_ITEMS},
        )
    voucher_file = storage.read_voucher(voucher)

    finance = finance_order_or_404(db, finance_order_id, for_update=True)
    order = mortgage_order_for(db, finance)
    data = load_finance_data(db, [finance.id])
    calc = compute_pairs([(finance, order)], data)[0]
    if not calc.disbursed:
        raise AppError(MSG_RECEIPT_NOT_DISBURSED, code=CODE_RECEIPT_NOT_DISBURSED, status_code=409)
    if calc.receivable_out <= 0:
        raise AppError(MSG_RECEIVABLE_SETTLED, code=CODE_RECEIVABLE_SETTLED, status_code=409)
    by_key = {item.key: item for item in calc.receivables}
    if any(key not in by_key for key in keys):
        raise AppError(
            MSG_RECEIPT_UNKNOWN_ITEMS,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"item_keys": MSG_RECEIPT_UNKNOWN_ITEMS},
        )
    if any(by_key[key].settled or by_key[key].outstanding <= 0 for key in keys):
        raise AppError(
            MSG_RECEIPT_ITEMS_SETTLED,
            code=CODE_RECEIPT_ITEMS_SETTLED,
            status_code=409,
        )
    selected = [by_key[key] for key in keys]
    amount = q2(sum((item.total for item in selected), ZERO))
    stored: storage.StoredVoucher | None = None
    try:
        receipt_id = _next_id(db, "finance_receipts")
        receipt_no = f"RC-{received_date:%Y%m%d}-{receipt_id:04d}"
        now = datetime.now(UTC)
        # 先取号再落凭证且整体在 try 内：任一步失败都会回滚并清理已写文件。
        stored = storage.store_voucher(voucher_file) if voucher_file is not None else None
        receipt = FinanceReceipt(
            id=receipt_id,
            receipt_no=receipt_no,
            finance_order_id=finance.id,
            amount=amount,
            received_date=received_date,
            remark=clean_remark,
            voucher_storage=stored.storage if stored is not None else None,
            voucher_key=stored.key if stored is not None else None,
            voucher_name=stored.name if stored is not None else None,
            operator_id=current.id,
            operator_name=current.name,
            created_at=now,
        )
        db.add(receipt)
        for item in selected:
            db.add(
                FinanceReceivableSettlement(
                    finance_order_id=finance.id,
                    item_key=item.key,
                    item_name=item.name,
                    amount=item.total,
                    receipt_id=receipt_id,
                    settled_at=now,
                )
            )
        db.flush()
        record_finance_audit(
            db,
            request,
            current,
            action_code=_RECEIPT_AUDIT_ACTION,
            object_type="finance_order",
            object_id=str(finance.id),
            object_name=finance.order_no,
            detail_summary=f"登记银行回款 {receipt_no} · {fmt_money(amount)} 积分",
            after={
                "receipt_no": receipt_no,
                "amount": fmt_plain(amount),
                "item_keys": keys,
                "items": [
                    {"key": item.key, "name": item.name, "amount": fmt_plain(item.total)}
                    for item in selected
                ],
                "received_date": received_date.isoformat(),
                "remark": clean_remark,
                "voucher_name": stored.name if stored is not None else None,
            },
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if stored is not None:
            storage.remove_voucher(stored.storage, stored.key)
        if _is_unique_violation(exc):
            raise AppError(
                MSG_RECEIPT_ITEMS_SETTLED,
                code=CODE_RECEIPT_ITEMS_SETTLED,
                status_code=409,
            ) from exc
        raise
    except Exception:
        db.rollback()
        if stored is not None:
            storage.remove_voucher(stored.storage, stored.key)
        raise
    return get_order_detail(db, finance.id)


# ---------- 登记员工付款 ----------


def create_payment(
    db: Session,
    current: CurrentUser,
    request: Request,
    finance_order_id: int,
    *,
    amount: str,
    paid_date: date,
    remark: str | None,
    voucher: UploadFile | None,
) -> FinanceOrderDetailResponse:
    """登记员工付款：只冲减应付总额；付款数不得超过当前未付余额。"""
    amount_value = _parse_amount(amount)
    if amount_value <= 0:
        raise AppError(
            MSG_AMOUNT_ZERO,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": MSG_AMOUNT_ZERO},
        )
    _check_not_future(paid_date, MSG_PAYMENT_DATE_FUTURE, "paid_date")
    clean_remark = _clean_remark(remark)
    voucher_file = storage.read_voucher(voucher)

    finance = finance_order_or_404(db, finance_order_id, for_update=True)
    order = mortgage_order_for(db, finance)
    data = load_finance_data(db, [finance.id])
    calc = compute_pairs([(finance, order)], data)[0]
    if not calc.disbursed:
        raise AppError(MSG_PAYMENT_NOT_DISBURSED, code=CODE_PAYMENT_NOT_DISBURSED, status_code=409)
    if calc.payable_out <= 0:
        raise AppError(MSG_PAYABLE_SETTLED, code=CODE_PAYABLE_SETTLED, status_code=409)
    if amount_value > calc.payable_out:
        message = f"本次付款不能超过未付积分 {fmt_money(calc.payable_out)} 积分"
        raise AppError(
            message,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": message},
        )
    stored: storage.StoredVoucher | None = None
    try:
        payment_id = _next_id(db, "finance_payments")
        payment_no = f"PAY-{paid_date:%Y%m%d}-{payment_id:04d}"
        now = datetime.now(UTC)
        remaining = calc.payable_out - amount_value
        # 先取号再落凭证且整体在 try 内：任一步失败都会回滚并清理已写文件。
        stored = storage.store_voucher(voucher_file) if voucher_file is not None else None
        payment = FinancePayment(
            id=payment_id,
            payment_no=payment_no,
            finance_order_id=finance.id,
            amount=amount_value,
            paid_date=paid_date,
            remark=clean_remark,
            voucher_storage=stored.storage if stored is not None else None,
            voucher_key=stored.key if stored is not None else None,
            voucher_name=stored.name if stored is not None else None,
            operator_id=current.id,
            operator_name=current.name,
            created_at=now,
        )
        db.add(payment)
        db.flush()
        record_finance_audit(
            db,
            request,
            current,
            action_code=_PAYMENT_AUDIT_ACTION,
            object_type="finance_order",
            object_id=str(finance.id),
            object_name=finance.order_no,
            detail_summary=f"登记员工付款 {payment_no} · {fmt_money(amount_value)} 积分",
            after={
                "payment_no": payment_no,
                "amount": fmt_plain(amount_value),
                "paid_date": paid_date.isoformat(),
                "remaining": fmt_plain(remaining),
                "remark": clean_remark,
                "voucher_name": stored.name if stored is not None else None,
            },
        )
        db.commit()
    except Exception:
        db.rollback()
        if stored is not None:
            storage.remove_voucher(stored.storage, stored.key)
        raise
    return get_order_detail(db, finance.id)
