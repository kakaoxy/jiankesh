"""销售详情页「买房情况/客户与资料」保存（032 §5.4）。

字段均可选、按提交项局部更新；校验与 OrderCreate 同口径（监管机构条件必填、
合同价与贷款总额比较），仅本人订单且终态不可改。未签单合同价仍可选填/清空；
已签单（order_no 非空）合同价是审批金额上限（42241）的基准，不得清空/置 0
或改到低于现有贷款总额、已登记审批金额。
"""

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.schemas.order import OrderResponse, OrderSalesFieldsUpdate
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.orders.common import add_event, order_or_404, order_snapshot, serialize_order

MSG_FORBIDDEN = "无访问权限"
MSG_FINAL_STAGE = "订单已完结或已取消，不能修改"

_ALLOWED_FIELDS = (
    "contract_amount",
    "loan_count",
    "multi_child",
    "supervision",
    "supervision_agency",
    "supervision_agency_name",
    "customer_name",
    "customer_phone",
    "customer_id_card",
    "marriage",
    "work_type",
    "special_note",
)
# 审计快照排除客户 PII 与自由文本，只记录结构性字段变化（BE-08/C2）。
_AUDIT_FIELDS = (
    "contract_amount",
    "loan_count",
    "multi_child",
    "supervision",
    "supervision_agency",
    "supervision_agency_name",
    "marriage",
    "work_type",
)


def _is_masked(value: object) -> bool:
    """脱敏值不允许回写覆盖明文（销售端详情展示掩码，编辑需去 PC）。"""
    return isinstance(value, str) and "*" in value


def _validate_supervision(
    supervision: str | None, agency: str | None, agency_name: str | None
) -> None:
    requires_agency = supervision in ("纯监管", "带押过户")
    if requires_agency and agency is None:
        message = f"监管情况为{supervision}时必须选择监管机构"
        raise AppError(
            message, code=42234, status_code=422, field_errors={"supervision_agency": message}
        )
    if agency is not None and not requires_agency:
        message = "监管机构仅在监管情况为纯监管或带押过户时填写"
        raise AppError(
            message, code=42234, status_code=422, field_errors={"supervision_agency": message}
        )
    if agency == "其他" and not agency_name:
        message = "监管机构为其他时必须填写机构名称"
        raise AppError(
            message, code=42234, status_code=422, field_errors={"supervision_agency_name": message}
        )


def update_sales_fields(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderSalesFieldsUpdate,
    request: Request,
) -> OrderResponse:
    """局部保存买房/客户资料；仅本人订单，done/cancelled 拒绝。"""
    order = order_or_404(db, order_id, for_update=True)
    if order.sales_id != current.id:
        raise AppError(MSG_FORBIDDEN, code=40301, status_code=403)
    if order.stage in ("done", "cancelled"):
        raise AppError(MSG_FINAL_STAGE, code=40930, status_code=409)

    updates = payload.model_dump(exclude_unset=True)
    # 前端回传的脱敏展示值不落库，避免把掩码写成真实客户信息。
    for field in ("customer_name", "customer_phone", "customer_id_card"):
        if field in updates and _is_masked(updates[field]):
            updates.pop(field)
    supervision = updates.get("supervision", order.supervision)
    agency = updates.get("supervision_agency", order.supervision_agency)
    agency_name = updates.get("supervision_agency_name", order.supervision_agency_name)
    _validate_supervision(supervision, agency, agency_name)

    signed = bool(order.order_no)
    contract_updated = "contract_amount" in updates
    contract_amount = updates.get("contract_amount", order.contract_amount)
    if signed and contract_updated and (contract_amount is None or contract_amount <= 0):
        message = "合同价必须大于 0"
        raise AppError(
            message, code=42232, status_code=422, field_errors={"contract_amount": message}
        )
    if (
        contract_amount is not None
        and contract_amount > 0
        and order.loan_amount is not None
        and order.loan_amount > contract_amount
    ):
        message = "按揭金额不能大于合同价"
        field_errors = {"loan_amount": message}
        if signed and contract_updated:
            # 销售详情可改的是合同价：同时挂合同价字段，便于定位到合同价控件。
            field_errors["contract_amount"] = message
        raise AppError(message, code=42234, status_code=422, field_errors=field_errors)
    if (
        signed
        and contract_updated
        and contract_amount is not None
        and order.approval_result == "approved"
        and order.approval_amount is not None
        and order.approval_amount > contract_amount
    ):
        message = "审批金额不能大于合同价"
        raise AppError(
            message,
            code=42234,
            status_code=422,
            field_errors={"contract_amount": message, "approval_amount": message},
        )

    before = {field: getattr(order, field) for field in _ALLOWED_FIELDS}
    before.update(order_snapshot(order))
    for field, value in updates.items():
        setattr(order, field, value)
    order.updated_by = current.id
    order.updated_by_name = current.name
    after = {field: getattr(order, field) for field in _ALLOWED_FIELDS}
    add_event(
        db,
        order,
        "sales_fields_update",
        "补充客户与资料",
        description="销售详情页保存买房情况/客户与资料",
        actor=current,
    )
    record_audit(
        db,
        request,
        action_code="order.sales_fields.update",
        result="success",
        actor=current,
        object_type="mortgage_order",
        object_id=str(order.id),
        object_name=order.order_no or order.appointment_no,
        detail_summary="保存买房情况/客户与资料",
        before={
            field: str(before[field]) if before[field] is not None else None
            for field in _AUDIT_FIELDS
        },
        after={
            field: str(after[field]) if after[field] is not None else None
            for field in _AUDIT_FIELDS
        },
    )
    db.commit()
    db.refresh(order)
    return serialize_order(db, order, sales_view=True, current=current)
