"""财务域公共基础设施：错误码、批量数据加载、审计与行锁。"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from fastapi import Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, load_only

from app.core.errors import AppError
from app.models import (
    Bank,
    BankBranch,
    FinanceBranchReminderSetting,
    FinanceImportBatch,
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


def _load_institutions(
    db: Session, orders: list[MortgageOrder]
) -> tuple[dict[int, Bank], dict[int, BankBranch]]:
    """只读这批订单实际可能引用的机构/银行，结果与全量加载后解析完全等价。

    - 直接引用：`order.bank_branch_id` 指向的机构；对应银行取 `order.bank_id` 与机构 `bank_id`。
    - 悬空/缺失机构：`calc._resolve_institution` 会按 `bank_full_name` /
      `bank_branch_name` 全表回退匹配，这里按订单快照值补齐全部候选机构，
      保证候选去重结果与加载全表一致。
    """
    branch_ids = {order.bank_branch_id for order in orders if order.bank_branch_id is not None}
    branches: dict[int, BankBranch] = {}
    if branch_ids:
        branches = {
            row.id: row
            for row in db.scalars(select(BankBranch).where(BankBranch.id.in_(branch_ids)))
        }
    unresolved = [
        order
        for order in orders
        if order.bank_branch_id is None or order.bank_branch_id not in branches
    ]
    full_names = {order.bank_full_name for order in unresolved if order.bank_full_name}
    branch_names = {order.bank_branch_name for order in unresolved if order.bank_branch_name}
    if full_names or branch_names:
        clauses = []
        if full_names:
            clauses.append(BankBranch.full_name.in_(full_names))
        if branch_names:
            clauses.append(BankBranch.name.in_(branch_names))
        for row in db.scalars(select(BankBranch).where(or_(*clauses))):
            branches.setdefault(row.id, row)
    bank_ids = {order.bank_id for order in orders if order.bank_id is not None}
    bank_ids.update(branch.bank_id for branch in branches.values())
    banks = (
        {row.id: row for row in db.scalars(select(Bank).where(Bank.id.in_(bank_ids)))}
        if bank_ids
        else {}
    )
    return banks, branches


def load_finance_data(
    db: Session,
    finance_ids: Iterable[int] | None = None,
    *,
    orders: Iterable[MortgageOrder] | None = None,
    include_receipts: bool = True,
    today: date | None = None,
) -> FinanceData:
    """批量读取计算所需数据；finance_ids 为空列表时只读配置（不读订单明细）。

    - `finance_ids` 非 None 时：收付款/结算项只查这些财务单，避免全量明细加载。
    - `orders` 非 None 时：只读这些订单可能引用的银行/机构（None 保持全量读取兼容）。
    - `include_receipts=False`：跳过回款明细（列表/提醒/员工结算等不使用回款行的场景）。
    """
    ids: list[int] | None = None if finance_ids is None else list(finance_ids)
    order_list: list[MortgageOrder] | None = None if orders is None else list(orders)
    setting = db.get(FinanceSetting, 1)
    branch_settings = list(
        db.scalars(
            select(FinanceBranchReminderSetting).order_by(FinanceBranchReminderSetting.branch_id)
        )
    )
    if order_list is None:
        banks = {row.id: row for row in db.scalars(select(Bank))}
        branches = {row.id: row for row in db.scalars(select(BankBranch))}
    else:
        banks, branches = _load_institutions(db, order_list)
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
    payment_stmt = select(FinancePayment).order_by(FinancePayment.id)
    if ids is not None:
        settlement_stmt = settlement_stmt.where(
            FinanceReceivableSettlement.finance_order_id.in_(ids)
        )
        payment_stmt = payment_stmt.where(FinancePayment.finance_order_id.in_(ids))
    for row in db.scalars(settlement_stmt):
        data.settlements.setdefault(row.finance_order_id, []).append(row)
    if include_receipts:
        receipt_stmt = select(FinanceReceipt).order_by(FinanceReceipt.id)
        if ids is not None:
            receipt_stmt = receipt_stmt.where(FinanceReceipt.finance_order_id.in_(ids))
        for row in db.scalars(receipt_stmt):
            data.receipts.setdefault(row.finance_order_id, []).append(row)
        # 053/054：导入回款来源批次号用于既有到账记录的渠道展示；一次查询避免 N+1。
        import_batch_ids = {
            receipt.import_batch_id
            for receipt_rows in data.receipts.values()
            for receipt in receipt_rows
            if receipt.import_batch_id is not None
        }
        if import_batch_ids:
            batch_nos = dict(
                db.execute(
                    select(FinanceImportBatch.id, FinanceImportBatch.batch_no).where(
                        FinanceImportBatch.id.in_(import_batch_ids)
                    )
                ).all()
            )
            for receipt_rows in data.receipts.values():
                for receipt in receipt_rows:
                    batch_no = batch_nos.get(receipt.import_batch_id)
                    if batch_no is not None:
                        receipt.import_batch_no = batch_no  # type: ignore[attr-defined]
    for row in db.scalars(payment_stmt):
        data.payments.setdefault(row.finance_order_id, []).append(row)
    return data


# 财务只读路径真实使用的列（MortgageOrder 共 100+ 列，含审批/预约/客户证件等财务无关字段）。
# 漏列会在访问时触发按需 SELECT（正确但退化为 N+1），由
# tests/test_review5_finance_perf.py 的 SQL 计数回归拦截。
_FINANCE_PAIR_FIELDS: tuple[str, ...] = (
    "id",
    "order_id",
    "order_no",
    "status",
    "disbursed_at",
    "advance_subsidy",
)
_MORTGAGE_PAIR_FIELDS: tuple[str, ...] = (
    "id",
    "order_no",
    "customer_name",
    "sales_id",
    "sales_name",
    "secondary_sales_name",
    "secondary_sales_contribution_percent",
    "sales_contribution_locked_at",
    "contract_amount",
    "loan_method",
    "loan_amount",
    "commercial_loan_amount",
    "fund_loan_amount",
    "bank_branch_id",
    "bank_branch_name",
    "bank_full_name",
    "bank_id",
    "officer_name",
    "follow_up_name",
    "receiver_name",
    "sales_policy_side",
    "sales_policy_rate",
    "sales_pub_subsidy",
    "sales_pub_subsidy_rate",
    "sales_stage_mode",
    "sales_stage_value",
    "sales_special_mode",
    "sales_special_value",
    "sales_policy_amount",
    "policy_snapshot",
    "supervision",
    "supervision_agency",
    "supervision_agency_name",
    "has_cost",
    "cost_amount",
    "cost_note",
    "sign_date",
    "property_address",
    "disbursement_date",
    "disbursement_amount",
    "disbursement_commercial_amount",
    "disbursement_fund_amount",
    "stage",
)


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
        .options(
            load_only(*(getattr(FinanceOrder, name) for name in _FINANCE_PAIR_FIELDS)),
            load_only(*(getattr(MortgageOrder, name) for name in _MORTGAGE_PAIR_FIELDS)),
        )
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
    pairs: Iterable[tuple[FinanceOrder, MortgageOrder]],
    data: FinanceData,
    *,
    build_payable_items: bool = True,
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
    return [
        compute_order(finance, order, context, build_payable_items=build_payable_items)
        for finance, order in pairs
    ]


def load_all_computed(
    db: Session,
    *,
    today: date | None = None,
    include_receipts: bool = True,
    build_payable_items: bool = True,
) -> tuple[FinanceData, list[ComputedOrder]]:
    """批量读取并计算全部财务订单（列表/结算/提醒/筛选导出复用）。"""
    pairs = load_pairs(db)
    # 全量列表场景所有未取消订单都需要计算，明细不传 id 过滤：
    # 1200 个 id 的 IN 列表会让 PostgreSQL/SQLAlchemy 绑定多花约 12–15ms
    # （1200 单实测），反而比不传过滤更慢；取消单的明细仍按原口径读取，
    # 不参与计算。按 ids 过滤只在批量垫付/单笔详情等子集读取时生效。
    data = load_finance_data(
        db,
        [] if not pairs else None,
        orders=[order for _, order in pairs],
        include_receipts=include_receipts,
        today=today,
    )
    return data, compute_pairs(pairs, data, build_payable_items=build_payable_items)


def load_one_computed(
    db: Session, finance_order_id: int, *, today: date | None = None
) -> tuple[FinanceData, ComputedOrder]:
    _ensure_order_id_range(finance_order_id)
    pairs = load_pairs(db, [finance_order_id])
    if not pairs:
        raise AppError(MSG_ORDER_NOT_FOUND, code=CODE_ORDER_NOT_FOUND, status_code=404)
    finance, order = pairs[0]
    data = load_finance_data(db, [finance_order_id], orders=[order], today=today)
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
