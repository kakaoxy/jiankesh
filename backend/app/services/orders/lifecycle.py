"""订单生命周期唯一真源：动作 → 允许阶段、终态与守卫。

所有订单状态迁移必须先在这里登记，再由服务层调用 `assert_action`；
禁止在 commands/reassignments/attachments 内联 stage 判断。
"""

from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import MortgageOrder, OrderReassignmentRequest
from app.services.orders.common import (
    STAGE_APPROVAL,
    STAGE_CANCELLED,
    STAGE_DISBURSED,
    STAGE_DISPATCH,
    STAGE_DONE,
    STAGE_SIGN,
)


class OrderAction(StrEnum):
    """订单写动作；值同时用于审计动作命名与契约文档。"""

    CREATE = "create"
    DISPATCH = "dispatch"
    SIGN_CONFIRM = "sign_confirm"
    REGISTER_APPROVAL = "register_approval"
    BUSINESS_CONFIRM = "business_confirm"
    DISBURSE = "disburse"
    REQUEST_REASSIGN = "request_reassign"
    REVIEW_REASSIGN = "review_reassign"
    CANCEL = "cancel"
    COMPLETE = "complete"
    UPLOAD_ATTACHMENT = "upload_attachment"
    DELETE_ATTACHMENT = "delete_attachment"
    MAINTAIN_TRANSFER = "maintain_transfer"


# 终态：不再允许任何改变业务字段的转换，只能查看。
TERMINAL_STAGES: frozenset[str] = frozenset({STAGE_DONE, STAGE_CANCELLED})

# 动作 → 允许执行的订单阶段。空集合表示该动作只发生在落库前（新建）。
STAGE_RULES: dict[OrderAction, frozenset[str]] = {
    OrderAction.CREATE: frozenset(),
    OrderAction.DISPATCH: frozenset({STAGE_DISPATCH}),
    OrderAction.SIGN_CONFIRM: frozenset({STAGE_SIGN}),
    OrderAction.REGISTER_APPROVAL: frozenset({STAGE_APPROVAL}),
    OrderAction.BUSINESS_CONFIRM: frozenset({STAGE_APPROVAL, STAGE_DISBURSED}),
    OrderAction.DISBURSE: frozenset({STAGE_APPROVAL}),
    OrderAction.REQUEST_REASSIGN: frozenset({STAGE_APPROVAL}),
    OrderAction.REVIEW_REASSIGN: frozenset({STAGE_APPROVAL}),
    OrderAction.CANCEL: frozenset({STAGE_DISPATCH, STAGE_SIGN}),
    OrderAction.COMPLETE: frozenset({STAGE_DISBURSED}),
    OrderAction.UPLOAD_ATTACHMENT: frozenset(
        {STAGE_DISPATCH, STAGE_SIGN, STAGE_APPROVAL, STAGE_DISBURSED}
    ),
    OrderAction.DELETE_ATTACHMENT: frozenset(
        {STAGE_DISPATCH, STAGE_SIGN, STAGE_APPROVAL, STAGE_DISBURSED}
    ),
    # 026：过户资料维护（选填），放款后仍可维护；完结/取消只读。
    OrderAction.MAINTAIN_TRANSFER: frozenset({STAGE_APPROVAL, STAGE_DISBURSED}),
}

_ACTION_MESSAGES: dict[OrderAction, str] = {
    OrderAction.CREATE: "当前状态不允许新建订单",
    OrderAction.DISPATCH: "当前状态不允许派单",
    OrderAction.SIGN_CONFIRM: "仅已派单订单可签单确认",
    OrderAction.REGISTER_APPROVAL: "当前状态不允许登记审批",
    OrderAction.BUSINESS_CONFIRM: "当前状态不允许业务确认",
    OrderAction.DISBURSE: "仅审批阶段订单可登记放款",
    OrderAction.REQUEST_REASSIGN: "仅审批阶段订单可申请改派",
    OrderAction.REVIEW_REASSIGN: "仅审批阶段订单可审批改派",
    OrderAction.CANCEL: "仅待签单或已派单订单可取消",
    OrderAction.COMPLETE: "仅已放款订单可完结",
    OrderAction.UPLOAD_ATTACHMENT: "已取消订单不能上传附件",
    OrderAction.DELETE_ATTACHMENT: "已完结/已取消订单不能删除附件",
    OrderAction.MAINTAIN_TRANSFER: "当前订单阶段不能维护过户资料",
}

MSG_PENDING_REASSIGNMENT = "该订单已有待审批的改派申请"
MSG_PENDING_REASSIGNMENT_DISBURSE = "存在待审批改派申请，不能登记放款"


def has_pending_reassignment(db: Session, order_id: int) -> bool:
    """是否已有待审批改派申请；放款前必须为空。"""
    found = db.scalar(
        select(OrderReassignmentRequest.id)
        .where(
            OrderReassignmentRequest.order_id == order_id,
            OrderReassignmentRequest.status == "pending",
        )
        .limit(1)
    )
    return found is not None


def assert_action(db: Session, order: MortgageOrder, action: OrderAction) -> None:
    """断言订单当前阶段允许该动作；不允许时按既有 409 风格抛出。"""
    allowed = STAGE_RULES.get(action)
    if allowed is None:  # pragma: no cover - 编程错误，调用方只能传已登记动作
        raise RuntimeError(f"未登记的生命周期动作: {action}")
    if order.stage not in allowed:
        raise AppError(_ACTION_MESSAGES[action], code=40930, status_code=409)
    if action == OrderAction.REQUEST_REASSIGN and not order.order_no:
        raise AppError("仅已签单订单可申请改派", code=40930, status_code=409)
    if action == OrderAction.DISBURSE and has_pending_reassignment(db, order.id):
        raise AppError(MSG_PENDING_REASSIGNMENT_DISBURSE, code=40932, status_code=409)
