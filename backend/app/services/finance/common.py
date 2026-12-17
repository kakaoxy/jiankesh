"""财务域公共基础设施：错误码、批量数据加载、审计与行锁。"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    Bank,
    BankBranch,
    FinanceBranchReminderSetting,
    FinanceOrder,
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
    FinanceSetting,
    MortgageOrder,
)
from app.services.audit import write_audit
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.finance.calc import (
    CalcConfig,
    CalcContext,
    ComputedOrder,
    build_config,
    compute_order,
)

# 业务错误码（049 约定 40401 / 40941~40945 / 42251；其余为本次连续编号）。
CODE_ORDER_NOT_FOUND = 40401
CODE_RECEIPT_NOT_DISBURSED = 40941
CODE_RECEIVABLE_SETTLED = 40942
CODE_RECEIPT_ITEMS_SETTLED = 40943
CODE_PAYMENT_NOT_DISBURSED = 40944
CODE_PAYABLE_SETTLED = 40945
# 并发超付兜底（行锁下先读最新余额，通常以 422 返回具体可付余额）。
CODE_PAYMENT_OVERPAY_CONFLICT = 40946
CODE_EXPORT_EMPTY = 42251
CODE_VOUCHER_INVALID = 42252
CODE_INPUT_INVALID = 42253
CODE_EXPORT_IDS_INVALID = 42254
CODE_REMINDER_BRANCHES_INVALID = 42255
CODE_STORAGE_UNAVAILABLE = 50301

MSG_ORDER_NOT_FOUND = "财务订单不存在"
MSG_RECEIPT_NOT_DISBURSED = "订单未放款，暂不能登记回款"
MSG_RECEIVABLE_SETTLED = "本单应收已结清"
MSG_RECEIPT_ITEMS_SETTLED = "部分结算项已结清，请刷新后重试"
MSG_PAYMENT_NOT_DISBURSED = "订单未放款，暂不能登记付款"
MSG_PAYABLE_SETTLED = "本单应付已结清"
MSG_PAYMENT_OVERPAY_CONFLICT = "付款金额超过未付积分，请刷新后重试"
MSG_EXPORT_EMPTY = "没有可导出的财务订单"
MSG_EXPORT_IDS_REQUIRED = "请选择要导出的财务订单"
MSG_EXPORT_IDS_INVALID = "导出订单参数不正确"
MSG_EXPORT_IDS_MISSING = "包含不存在的财务订单"
MSG_STORAGE_UNAVAILABLE = "附件存储暂时不可用"
MSG_REMINDER_DAYS = "请输入 1–180 的整数天数"
MSG_REMINDER_DUPLICATE_BRANCH = "同一机构不能重复设置"
MSG_REMINDER_BRANCH_MISSING = "机构不存在"

# PostgreSQL INTEGER 上限：超出范围的 id 视作不存在，避免查询参数越界触发 500。
DB_ID_MAX = 2_147_483_647


def _ensure_order_id_range(finance_order_id: int) -> None:
    if not 1 <= finance_order_id <= DB_ID_MAX:
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)


@dataclass
class FinanceData:
    """一次请求内的批量数据快照：避免逐单查询机构/银行/收付款（N+1）。"""

    today: date
    setting: FinanceSetting | None
    branch_settings: list[FinanceBranchReminderSetting]
    banks: dict[int, Bank]
    branches: dict[int, BankBranch]
    settlements: dict[int, list[FinanceReceivableSettlement]] = field(default_factory=dict)
    receipts: dict[int, list[FinanceReceipt]] = field(default_factory=dict)
    payments: dict[int, list[FinancePayment]] = field(default_factory=dict)

    def config(self) -> CalcConfig:
        return build_config(self.setting, self.branch_settings)


def load_finance_data(
    db: Session,
    finance_ids: Iterable[int] | None = None,
    *,
    today: date | None = None,
) -> FinanceData:
    """批量读取计算所需全部数据；finance_ids 为空列表时只读配置（不读订单）。"""
    ids: list[int] | None = None if finance_ids is None else list(finance_ids)
    setting = db.get(FinanceSetting, 1)
    branch_settings = list(
        db.scalars(
            select(FinanceBranchReminderSetting).order_by(FinanceBranchReminderSetting.branch_id)
        )
    )
    banks = {row.id: row for row in db.scalars(select(Bank))}
    branches = {row.id: row for row in db.scalars(select(BankBranch))}
    data = FinanceData(
        today=today or today_shanghai(),
        setting=setting,
        branch_settings=branch_settings,
        banks=banks,
        branches=branches,
    )
    if ids is not None and not ids:
        return data
    settlement_stmt = select(FinanceReceivableSettlement).order_by(FinanceReceivableSettlement.id)
    receipt_stmt = select(FinanceReceipt).order_by(FinanceReceipt.id)
    payment_stmt = select(FinancePayment).order_by(FinancePayment.id)
    if ids is not None:
        settlement_stmt = settlement_stmt.where(
            FinanceReceivableSettlement.finance_order_id.in_(ids)
        )
        receipt_stmt = receipt_stmt.where(FinanceReceipt.finance_order_id.in_(ids))
        payment_stmt = payment_stmt.where(FinancePayment.finance_order_id.in_(ids))
    for row in db.scalars(settlement_stmt):
        data.settlements.setdefault(row.finance_order_id, []).append(row)
    for row in db.scalars(receipt_stmt):
        data.receipts.setdefault(row.finance_order_id, []).append(row)
    for row in db.scalars(payment_stmt):
        data.payments.setdefault(row.finance_order_id, []).append(row)
    return data


def load_pairs(
    db: Session, finance_ids: Iterable[int] | None = None
) -> list[tuple[FinanceOrder, MortgageOrder]]:
    """按财务订单创建倒序读取 (FinanceOrder, MortgageOrder) 对。

    已取消订单不再属于财务履约范围：订单可在「改派通过 → 待重签」窗口被取消，
    此时 FinanceOrder 仍留在库中供审计追溯，但列表、结算、提醒、导出与写操作均须排除，
    避免已取消订单作为「待放款」进入 KPI、全选与垫付补贴。
    """
    stmt = (
        select(FinanceOrder, MortgageOrder)
        .join(MortgageOrder, MortgageOrder.id == FinanceOrder.order_id)
        .order_by(FinanceOrder.id.desc())
        .where(MortgageOrder.stage != "cancelled")
    )
    if finance_ids is not None:
        ids = list(finance_ids)
        if not ids:
            return []
        stmt = stmt.where(FinanceOrder.id.in_(ids))
    return [(row[0], row[1]) for row in db.execute(stmt).all()]


def compute_pairs(
    pairs: Iterable[tuple[FinanceOrder, MortgageOrder]], data: FinanceData
) -> list[ComputedOrder]:
    context = CalcContext(
        today=data.today,
        config=data.config(),
        banks=data.banks,
        branches=data.branches,
        settlements=data.settlements,
        receipts=data.receipts,
        payments=data.payments,
    )
    return [compute_order(finance, order, context) for finance, order in pairs]


def load_all_computed(
    db: Session, *, today: date | None = None
) -> tuple[FinanceData, list[ComputedOrder]]:
    """批量读取并计算全部财务订单（列表/结算/提醒/筛选导出复用）。"""
    data = load_finance_data(db, today=today)
    pairs = load_pairs(db)
    return data, compute_pairs(pairs, data)


def load_one_computed(
    db: Session, finance_order_id: int, *, today: date | None = None
) -> tuple[FinanceData, ComputedOrder]:
    _ensure_order_id_range(finance_order_id)
    data = load_finance_data(db, [finance_order_id], today=today)
    pairs = load_pairs(db, [finance_order_id])
    if not pairs:
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    return data, compute_pairs(pairs, data)[0]


def finance_order_or_404(
    db: Session, finance_order_id: int, *, for_update: bool = False
) -> FinanceOrder:
    _ensure_order_id_range(finance_order_id)
    stmt = select(FinanceOrder).where(FinanceOrder.id == finance_order_id)
    if for_update:
        stmt = stmt.with_for_update()
    finance = db.scalar(stmt)
    if finance is None:
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    parent = db.get(MortgageOrder, finance.order_id)
    if parent is None or parent.stage == "cancelled":
        # 与 load_pairs 同口径：已取消订单的财务单视作不存在，禁止登记/变更。
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    return finance


def lock_finance_order_for_write(
    db: Session, finance_order_id: int
) -> tuple[FinanceOrder, MortgageOrder]:
    """财务写路径统一锁顺序：先锁父订单，再锁财务单，最后复核已取消状态。

    取消订单只锁 `mortgage_orders` 行；若先锁 `finance_orders` 再读父订单，
    在 READ COMMITTED 下会读到取消前的旧状态并写入已取消订单（TOCTOU）。
    统一「订单 → 财务单」锁顺序还可与改派/签单/放款等订单侧流程保持一致。
    """
    _ensure_order_id_range(finance_order_id)
    row = db.execute(
        select(FinanceOrder.id, FinanceOrder.order_id).where(FinanceOrder.id == finance_order_id)
    ).first()
    if row is None:
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    order = db.scalar(
        select(MortgageOrder).where(MortgageOrder.id == row.order_id).with_for_update()
    )
    if order is None:
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    finance = db.scalar(
        select(FinanceOrder).where(FinanceOrder.id == finance_order_id).with_for_update()
    )
    if finance is None or order.stage == "cancelled":
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    return finance, order


def lock_finance_orders_for_write(
    db: Session, finance_order_ids: Iterable[int]
) -> tuple[dict[int, FinanceOrder], dict[int, MortgageOrder]]:
    """批量财务写路径：先按父订单 id 升序加锁，再按财务单 id 升序加锁。"""
    ids = sorted(set(finance_order_ids))
    rows = db.execute(
        select(FinanceOrder.id, FinanceOrder.order_id).where(FinanceOrder.id.in_(ids))
    ).all()
    if len(rows) != len(ids):
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    order_ids = sorted({row.order_id for row in rows})
    orders = {
        order.id: order
        for order in db.scalars(
            select(MortgageOrder)
            .where(MortgageOrder.id.in_(order_ids))
            .order_by(MortgageOrder.id)
            .with_for_update()
        )
    }
    if len(orders) != len(order_ids) or any(
        order.stage == "cancelled" for order in orders.values()
    ):
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    finance_orders = {
        finance.id: finance
        for finance in db.scalars(
            select(FinanceOrder)
            .where(FinanceOrder.id.in_(ids))
            .order_by(FinanceOrder.id)
            .with_for_update()
        )
    }
    if len(finance_orders) != len(ids):
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    return finance_orders, orders


def mortgage_order_for(db: Session, finance: FinanceOrder) -> MortgageOrder:
    order = db.get(MortgageOrder, finance.order_id)
    if order is None:  # pragma: no cover - 数据完整性异常兜底
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    return order


def record_finance_audit(
    db: Session,
    request: Request | None,
    current: CurrentUser,
    *,
    action_code: str,
    object_type: str,
    object_id: str | None,
    object_name: str | None,
    detail_summary: str,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    write_audit(
        db,
        actor=current,  # type: ignore[arg-type]
        module="财务订单",
        action_code=action_code,
        result="success",
        request=request,
        object_type=object_type,
        object_id=object_id,
        object_name=object_name,
        detail_summary=detail_summary,
        before_json=before,
        after_json=after,
    )
