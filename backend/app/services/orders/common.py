"""按揭订单服务公共件：读取、状态机、人员/机构解析、政策快照与审计。

权限/可见范围拆分在 `access.py`，响应序列化拆分在 `serialization.py`；此处统一再导出，
保证调用方继续从 `app.services.orders.common` 导入既有 helper。
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from fastapi import Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    Bank,
    BankBranch,
    LoanOfficer,
    MerchantAgent,
    MerchantStore,
    MortgageOrder,
    OrderEvent,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.schemas.bank import PolicyResolveResponse
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.banks import resolve_policy
from app.services.orders.access import (
    can_access_ops_scope,
    can_view_all_orders,
    can_view_follow_up_phone,
    can_view_full,
    ensure_order_visible,
    ensure_order_writable,
    ensure_transfer_write_permission,
    ensure_view_permission,
    is_admin,
    is_sales_only,
    is_sales_participant,
    sales_view_for_response,
)
from app.services.orders.serialization import (
    build_sales_allocations,
    serialize_attachment,
    serialize_order,
)

__all__ = [
    "MAX_DB_BIGINT",
    "MAX_DB_ID",
    "MSG_ATTACHMENT_NOT_FOUND",
    "MSG_ORDER_NOT_FOUND",
    "MSG_PENDING_REASSIGNMENT",
    "MSG_REASSIGNMENT_NOT_FOUND",
    "STAGE_APPROVAL",
    "STAGE_CANCELLED",
    "STAGE_DISBURSED",
    "STAGE_DISPATCH",
    "STAGE_DONE",
    "STAGE_SIGN",
    "add_event",
    "build_sales_allocations",
    "can_access_ops_scope",
    "can_view_all_orders",
    "can_view_follow_up_phone",
    "can_view_full",
    "ensure_order_visible",
    "ensure_order_writable",
    "ensure_transfer_write_permission",
    "ensure_view_permission",
    "is_admin",
    "is_sales_only",
    "is_sales_participant",
    "is_valid_db_id",
    "iso_or_none",
    "order_by_key",
    "order_or_404",
    "order_snapshot",
    "policy_snapshot_of",
    "record_order_audit",
    "resolve_agent",
    "resolve_branch_officer",
    "resolve_policy_snapshot",
    "resolve_sales",
    "resolve_store",
    "resolve_user_name",
    "sales_view_for_response",
    "serialize_attachment",
    "serialize_order",
]

STAGE_DISPATCH = "dispatch"
STAGE_SIGN = "sign"
STAGE_APPROVAL = "approval"
STAGE_DISBURSED = "disbursed"
STAGE_DONE = "done"
STAGE_CANCELLED = "cancelled"

MSG_ORDER_NOT_FOUND = "订单不存在"
MSG_ATTACHMENT_NOT_FOUND = "附件不存在"
MSG_REASSIGNMENT_NOT_FOUND = "改派申请不存在"
MSG_PENDING_REASSIGNMENT = "该订单已有待审批的改派申请"
MAX_DB_ID = 2_147_483_647
MAX_DB_BIGINT = 9_223_372_036_854_775_807


def is_valid_db_id(value: int | None) -> bool:
    """PostgreSQL INTEGER 逻辑外键范围守卫：越界值按不存在处理，避免 int4 绑定溢出 500。"""
    return isinstance(value, int) and 1 <= value <= MAX_DB_ID


def order_or_404(db: Session, order_id: int, *, for_update: bool = False) -> MortgageOrder:
    """读取订单；写操作传 for_update=True，串行化同一订单的状态迁移。"""
    if not is_valid_db_id(order_id):
        raise AppError(MSG_ORDER_NOT_FOUND, code=40420, status_code=404)
    order = db.get(MortgageOrder, order_id)
    if order is None:
        raise AppError(MSG_ORDER_NOT_FOUND, code=40420, status_code=404)
    if for_update:
        db.refresh(order, with_for_update=True)
    return order


def order_by_key(db: Session, key: str) -> MortgageOrder:
    """按订单编号 / 预约单号 / 数字 id 查单。"""
    key = key.strip()
    if not key:
        raise AppError(MSG_ORDER_NOT_FOUND, code=40420, status_code=404)
    conditions = [MortgageOrder.order_no == key, MortgageOrder.appointment_no == key]
    # 先按位数短路，避免超长数字串在 int() 触发 Python 3.12 位数上限异常。
    if key.isascii() and key.isdigit() and len(key) <= len(str(MAX_DB_ID)):
        numeric_id = int(key)
        if is_valid_db_id(numeric_id):
            conditions.append(MortgageOrder.id == numeric_id)
    order = db.scalars(select(MortgageOrder).where(or_(*conditions)).limit(1)).first()
    if order is None:
        raise AppError(MSG_ORDER_NOT_FOUND, code=40420, status_code=404)
    return order


def order_snapshot(order: MortgageOrder) -> dict[str, Any]:
    """审计用订单关键字段快照；Decimal/date 转字符串保证 JSONB 可写。"""
    return {
        "stage": order.stage,
        "business_confirm": order.business_confirm,
        "approval_result": order.approval_result,
        "order_no": order.order_no,
        "property_address": order.property_address,
        "loan_method": order.loan_method,
        "loan_amount": _decimal_text(order.loan_amount),
        "commercial_loan_amount": _decimal_text(order.commercial_loan_amount),
        "fund_loan_amount": _decimal_text(order.fund_loan_amount),
        "approval_amount": _decimal_text(order.approval_amount),
        "approval_commercial_amount": _decimal_text(order.approval_commercial_amount),
        "approval_fund_amount": _decimal_text(order.approval_fund_amount),
        "disbursement_date": (
            order.disbursement_date.isoformat() if order.disbursement_date else None
        ),
        "disbursement_commercial_amount": _decimal_text(order.disbursement_commercial_amount),
        "disbursement_fund_amount": _decimal_text(order.disbursement_fund_amount),
        "sales_policy_side": order.sales_policy_side,
        "sales_policy_rate": _decimal_text(order.sales_policy_rate),
        "sales_pub_subsidy": order.sales_pub_subsidy,
        "sales_pub_subsidy_rate": _decimal_text(order.sales_pub_subsidy_rate),
        "sales_stage_mode": order.sales_stage_mode,
        "sales_stage_value": _decimal_text(order.sales_stage_value),
        "sales_special_mode": order.sales_special_mode,
        "sales_special_value": _decimal_text(order.sales_special_value),
        "sales_policy_amount": _decimal_text(order.sales_policy_amount),
        "sales_policy_version_no": order.sales_policy_version_no,
    }


def add_event(
    db: Session,
    order: MortgageOrder,
    event_type: str,
    title: str,
    *,
    description: str | None = None,
    actor: CurrentUser | None = None,
) -> OrderEvent:
    """追加时间线；调用方负责提交。"""
    event = OrderEvent(
        order_id=order.id,
        event_type=event_type,
        title=title,
        description=description,
        actor_id=actor.id if actor else None,
        actor_name=actor.name if actor else None,
    )
    db.add(event)
    return event


def record_order_audit(
    db: Session,
    request: Request,
    current: CurrentUser,
    action_code: str,
    order: MortgageOrder,
    summary: str,
    *,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> None:
    record_audit(
        db,
        request,
        action_code=action_code,
        result="success",
        actor=current,
        object_type="mortgage_order",
        object_id=str(order.id),
        object_name=order.order_no or order.appointment_no,
        detail_summary=summary,
        before=before,
        after=after,
    )


def resolve_store(
    db: Session,
    store_id: int | None,
    fallback_name: str | None,
    *,
    sales_id: int | None = None,
) -> tuple[int | None, str]:
    if store_id is None:
        return None, fallback_name or "未分配门店"
    store = db.get(MerchantStore, store_id) if is_valid_db_id(store_id) else None
    if store is None:
        raise AppError(
            "门店不存在", code=40425, status_code=404, field_errors={"store_id": "门店不存在"}
        )
    if store.status != "active":
        raise AppError(
            "门店已停用", code=42230, status_code=422, field_errors={"store_id": "门店已停用"}
        )
    if sales_id is not None and store.owner_id != sales_id:
        raise AppError(
            "门店须为所选销售人本人维护",
            code=42243,
            status_code=422,
            field_errors={"store_id": "门店须为所选销售人本人维护"},
        )
    return store.id, store.name


def resolve_agent(db: Session, agent_id: int | None, store_id: int | None) -> MerchantAgent | None:
    if agent_id is None:
        return None
    agent = db.get(MerchantAgent, agent_id) if is_valid_db_id(agent_id) else None
    if agent is None:
        raise AppError(
            "经纪人不存在", code=40426, status_code=404, field_errors={"agent_id": "经纪人不存在"}
        )
    if agent.status != "active":
        raise AppError(
            "经纪人已停用", code=42230, status_code=422, field_errors={"agent_id": "经纪人已停用"}
        )
    if store_id is not None and agent.store_id != store_id:
        raise AppError(
            "经纪人不在所选门店",
            code=42231,
            status_code=422,
            field_errors={"agent_id": "经纪人不在所选门店"},
        )
    return agent


def resolve_user_name(
    db: Session, user_id: int | None, label: str, field: str | None = None
) -> tuple[int, str]:
    field_errors = {field: f"{label}必填"} if field else None
    if user_id is None:
        raise AppError(f"{label}必填", code=42230, status_code=422, field_errors=field_errors)
    user = db.get(User, user_id) if is_valid_db_id(user_id) else None
    if user is None or user.status != "active":
        raise AppError(
            f"{label}不存在或已停用",
            code=42230,
            status_code=422,
            field_errors={field: f"{label}不存在或已停用"} if field else None,
        )
    return user.id, user.name


def resolve_sales(db: Session, current: CurrentUser, sales_id: int | None) -> tuple[int, str]:
    """解析报单销售人：默认登录人；指定他人时必须是在职且有报单权限的员工。"""
    if sales_id is None or sales_id == current.id:
        return current.id, current.name
    can_report = (
        select(UserRole.user_id)
        .join(Role, Role.id == UserRole.role_id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .where(
            UserRole.user_id == User.id,
            RolePermission.permission_key == "order.appointment.create",
        )
        .exists()
        .label("can_report")
    )
    row = None
    if is_valid_db_id(sales_id):
        row = db.execute(
            select(User.id, User.name, User.status, can_report).where(User.id == sales_id)
        ).first()
    if row is None or row.status != "active":
        raise AppError(
            "销售人不存在或已停用",
            code=42230,
            status_code=422,
            field_errors={"sales_id": "销售人不存在或已停用"},
        )
    if not row.can_report:
        raise AppError(
            "所选销售人无报单权限",
            code=42231,
            status_code=422,
            field_errors={"sales_id": "所选销售人无报单权限"},
        )
    return row.id, row.name


def resolve_branch_officer(
    db: Session,
    branch_id: int | None,
    officer_id: int | None,
    *,
    branch_field: str = "bank_branch_id",
    officer_field: str = "officer_id",
) -> tuple[BankBranch, Bank, LoanOfficer]:
    """解析机构、所属银行与在册信贷员，并校验归属关系。

    `branch_field`/`officer_field` 用于把字段错误映射到调用方的请求契约
    （签单/派单用 `bank_branch_id`/`officer_id`，改派用 `to_branch_id`/`to_officer_id`）。
    """
    if branch_id is None:
        raise AppError(
            "签单机构必填",
            code=42230,
            status_code=422,
            field_errors={branch_field: "签单机构必填"},
        )
    branch = db.get(BankBranch, branch_id) if is_valid_db_id(branch_id) else None
    if branch is None:
        raise AppError(
            "银行机构不存在",
            code=40423,
            status_code=404,
            field_errors={branch_field: "银行机构不存在"},
        )
    bank = db.get(Bank, branch.bank_id)
    if bank is None:
        raise AppError(
            "合作银行不存在",
            code=40423,
            status_code=404,
            field_errors={branch_field: "合作银行不存在"},
        )
    if branch.status != "active" or bank.status != "active":
        raise AppError(
            "银行机构已停用",
            code=42234,
            status_code=422,
            field_errors={branch_field: "银行机构已停用"},
        )
    if officer_id is None:
        raise AppError(
            "信贷员必填", code=42230, status_code=422, field_errors={officer_field: "信贷员必填"}
        )
    officer = db.get(LoanOfficer, officer_id) if is_valid_db_id(officer_id) else None
    if officer is None or officer.branch_id != branch.id:
        raise AppError(
            "信贷员不属于该机构",
            code=40424,
            status_code=404,
            field_errors={officer_field: "信贷员不属于该机构"},
        )
    if officer.status != "active":
        raise AppError(
            "信贷员已离职",
            code=42235,
            status_code=422,
            field_errors={officer_field: "信贷员已离职"},
        )
    return branch, bank, officer


def resolve_policy_snapshot(
    db: Session, order: MortgageOrder, branch_id: int, sign_date: date, loan_amount: Decimal
) -> dict[str, Any]:
    """签单时解析政策并转成可落 JSONB 的快照；无匹配政策直接拦截。"""
    # 基数为 0（纯公积金）时不按档位金额匹配，取版本级摘要，避免分档最低档 >0 时误拒。
    result = resolve_policy(db, branch_id, sign_date, None if loan_amount <= 0 else loan_amount)
    if result.matched is None:
        raise AppError(
            f"未匹配到银行政策：{result.message}",
            code=42233,
            status_code=422,
            field_errors={"bank_branch_id": "未匹配到银行政策"},
        )
    return policy_snapshot_of(result)


def policy_snapshot_of(result: PolicyResolveResponse) -> dict[str, Any]:
    summary = result.matched
    if summary is None:  # pragma: no cover - 调用前已校验
        raise AppError(
            "未匹配到银行政策",
            code=42233,
            status_code=422,
            field_errors={"bank_branch_id": "未匹配到银行政策"},
        )
    snapshot: dict[str, Any] = {
        "version_no": summary.version_no,
        "pub_rate": _decimal_text(summary.pub_rate),
        "pri_rate": _decimal_text(summary.pri_rate),
        "company_pub_rate": _decimal_text(summary.company_pub_rate),
        "company_pri_rate": _decimal_text(summary.company_pri_rate),
        "company_sub_rate": _decimal_text(summary.company_sub_rate),
        "stage_mode": summary.stage_mode,
        "stage_value": _decimal_text(summary.stage_value),
        "stage_note": summary.stage_note,
        "special_mode": summary.special_mode,
        "special_value": _decimal_text(summary.special_value),
        "special_note": summary.special_note,
        "effective_from": summary.effective_from.isoformat(),
    }
    tier = result.matched_tier
    if tier is not None:
        snapshot["matched_tier"] = {
            "min_amount": str(tier.min_amount),
            "pub_rate": _decimal_text(tier.pub_rate),
            "pri_rate": _decimal_text(tier.pri_rate),
            "company_pub_rate": _decimal_text(tier.company_pub_rate),
            "company_pri_rate": _decimal_text(tier.company_pri_rate),
            "company_sub_rate": _decimal_text(tier.company_sub_rate),
        }
    return snapshot


def iso_or_none(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _decimal_text(value: Decimal | None) -> str | None:
    return str(value) if value is not None else None
