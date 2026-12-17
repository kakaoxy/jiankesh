"""按揭订单服务公共件：读取、状态机、人员/机构解析、政策快照、序列化与审计。"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from fastapi import Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import ensure_permission
from app.core.business_permissions import FOLLOW_UP_PERMISSION_KEYS
from app.core.errors import AppError
from app.core.security import mask_id_card, mask_name, mask_phone
from app.models import (
    Bank,
    BankBranch,
    LoanOfficer,
    MerchantAgent,
    MerchantStore,
    MortgageOrder,
    OrderAttachment,
    OrderEvent,
    OrderReassignmentRequest,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.schemas.bank import PolicyResolveResponse
from app.schemas.order import (
    AttachmentResponse,
    OrderEventResponse,
    OrderReassignmentResponse,
    OrderResponse,
    OrderSalesAllocationResponse,
)
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.banks import resolve_policy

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


def is_sales_participant(order: MortgageOrder, current: CurrentUser | None) -> bool:
    """销售参与人：当前报单人或当前第二销售人；只用于只读可见性。"""
    if current is None:
        return False
    return order.sales_id == current.id or order.secondary_sales_id == current.id


def can_view_follow_up_phone(order: MortgageOrder, current: CurrentUser | None) -> bool:
    """D13：本人订单销售人（含第二销售人）、管理员、该单跟单人可见完整跟单人电话。"""
    if current is None or order.follow_up_id is None:
        return False
    if can_view_all_orders(current) or is_sales_participant(order, current):
        return True
    if order.follow_up_id == current.id:
        return bool(
            {"order.dispatch.view", "order.case.view", "order.case.update"} & current.permissions
        )
    return False


def serialize_order(
    db: Session,
    order: MortgageOrder,
    *,
    with_relations: bool = False,
    sales_view: bool = False,
    agents: dict[int, MerchantAgent] | None = None,
    current: CurrentUser | None = None,
    follow_up_phones: dict[int, str] | None = None,
) -> OrderResponse:
    response = OrderResponse.model_validate(order).model_copy(
        update={"sales_allocations": build_sales_allocations(order)}
    )
    if sales_view:
        # D16：销售视角不下发机构全称；D21：保留信贷员电话供前端脱敏展示与直拨。
        # 032 §4.5：客户姓名/电话/证件号仅以脱敏值下发销售端，前端原样展示、不做二次截断。
        # Base 业务规范第 2/21 条：公司端三项积分比例不下发销售端，仅保留员工端口径。
        snapshot = response.policy_snapshot
        if isinstance(snapshot, dict):
            snapshot = {
                key: value for key, value in snapshot.items() if not key.startswith("company_")
            }
            tier = snapshot.get("matched_tier")
            if isinstance(tier, dict):
                snapshot["matched_tier"] = {
                    key: value for key, value in tier.items() if not key.startswith("company_")
                }
        response = response.model_copy(
            update={
                "bank_full_name": None,
                "approval_bank_name": None,
                "intention_bank_name": None,
                "policy_snapshot": snapshot,
                "customer_name": mask_name(response.customer_name)
                if response.customer_name
                else None,
                "customer_phone": mask_phone(response.customer_phone)
                if response.customer_phone
                else None,
                "customer_id_card": (
                    mask_id_card(response.customer_id_card) if response.customer_id_card else None
                ),
            }
        )
    if can_view_follow_up_phone(order, current):
        assert order.follow_up_id is not None
        phone = (
            follow_up_phones.get(order.follow_up_id)
            if follow_up_phones is not None
            else getattr(db.get(User, order.follow_up_id), "phone", None)
        )
        response = response.model_copy(update={"follow_up_phone": phone})
    # 对接人姓名/电话不落订单快照，读时以经纪人档案为准，档案更新后订单自动跟随。
    if order.agent_id is not None:
        agent = (
            agents.get(order.agent_id)
            if agents is not None
            else db.get(MerchantAgent, order.agent_id)
        )
        if agent is not None:
            phone = agent.phone
            if sales_view and phone:
                phone = mask_phone(phone)
            response = response.model_copy(
                update={
                    "agent_name": agent.name,
                    "contact_name": agent.name,
                    "contact_phone": phone,
                }
            )
    if not with_relations:
        return response

    events = db.scalars(
        select(OrderEvent)
        .where(OrderEvent.order_id == order.id)
        .order_by(OrderEvent.created_at, OrderEvent.id)
    ).all()
    attachments = db.scalars(
        select(OrderAttachment)
        .where(OrderAttachment.order_id == order.id)
        .order_by(OrderAttachment.uploaded_at.desc(), OrderAttachment.id.desc())
    ).all()
    reassignments = db.scalars(
        select(OrderReassignmentRequest)
        .where(OrderReassignmentRequest.order_id == order.id)
        .order_by(OrderReassignmentRequest.requested_at, OrderReassignmentRequest.id)
    ).all()
    # 局部导入避免 common ↔ maintenance 循环依赖。
    from app.services.orders.maintenance import get_or_serialize_maintenance

    return response.model_copy(
        update={
            "events": [OrderEventResponse.model_validate(item) for item in events],
            "attachments": [serialize_attachment(item) for item in attachments],
            "reassignments": [
                OrderReassignmentResponse.model_validate(item) for item in reassignments
            ],
            # 026：与上面同一批附件构造，不再额外查询。
            "transfer_maintenance": get_or_serialize_maintenance(
                db, order, attachments=attachments
            ),
        }
    )


def build_sales_allocations(order: MortgageOrder) -> list[OrderSalesAllocationResponse]:
    """订单上唯一的分配读取模型：报单人取剩余，第二销售人取录入比例。"""
    if order.sales_id is None:
        return []
    second_percent = order.secondary_sales_contribution_percent
    primary_percent = Decimal("100.00") - (second_percent or Decimal("0"))
    items = [
        OrderSalesAllocationResponse(
            sales_id=order.sales_id,
            sales_name=order.sales_name or "",
            role="primary",
            contribution_percent=primary_percent.quantize(Decimal("0.01")),
        )
    ]
    if second_percent is not None and order.secondary_sales_id is not None:
        items.append(
            OrderSalesAllocationResponse(
                sales_id=order.secondary_sales_id,
                sales_name=order.secondary_sales_name or "",
                role="secondary",
                contribution_percent=second_percent.quantize(Decimal("0.01")),
            )
        )
    return items


def serialize_attachment(attachment: OrderAttachment) -> AttachmentResponse:
    response = AttachmentResponse.model_validate(attachment)
    return response.model_copy(
        update={
            "download_url": (f"/api/v1/orders/{attachment.order_id}/attachments/{attachment.id}")
        }
    )


# 销售叠加其他自定义角色时，只有并集权限新增了这些跟单办理类订单权限，才脱离 sales-only；
# 仅追加银行/商户等无关角色的销售仍按本人订单脱敏，避免多角色导致未分配单 PII 外泄。
_SALES_BREAKOUT_ORDER_KEYS = frozenset(
    {
        "order.dispatch.view",
        "order.dispatch.create",
        "order.dispatch.update",
        "order.case.update",
    }
)


def is_sales_only(current: CurrentUser) -> bool:
    """仅销售身份才自动收窄为本人订单并强制销售脱敏；叠加角色按合并后的订单权限判断。

    - 角色恰为 `sales`：永远 sales-only（即使该角色被额外授予 case.update 等权限）；
    - 无 `sales`，或叠加 admin/operations/finance：不是 sales-only；
    - `sales` + 其他自定义角色：并集权限新增跟单办理类订单权限才脱离 sales-only。
    """
    codes = {role.code for role in current.roles}
    if "sales" not in codes:
        return False
    if codes == {"sales"}:
        return True
    if codes & {"admin", "operations", "finance"}:
        return False
    return not bool(current.permissions & _SALES_BREAKOUT_ORDER_KEYS)


def is_admin(current: CurrentUser) -> bool:
    """管理员（内置 admin 角色或 all 数据范围）可见全部订单（D5）。"""
    return "admin" in {role.code for role in current.roles} or "all" in current.effective_scopes


def can_view_all_orders(current: CurrentUser) -> bool:
    """管理员与财务按 Base 角色表查看必要订单信息；跟单人只未分配 + 本人（D5）。"""
    if is_admin(current):
        return True
    return "finance" in {role.code for role in current.roles}


def _has_order_view_permission(current: CurrentUser) -> bool:
    """订单读取权限：仅 `case.view`（案件）或 `dispatch.view`（派单）可看全量明文字段。"""
    return bool({"order.case.view", "order.dispatch.view"} & current.permissions)


def can_access_ops_scope(current: CurrentUser) -> bool:
    """跟单工作台（scope=ops）准入（032 D5 / AC-18）。

    先排除 sales-only：角色恰为 sales 时即使被直接授予 dispatch.view/case.update，
    仍只走报单台；任何身份（含 admin/finance/all 数据范围）都先要求查看权限，
    避免仅持数据范围、无订单权限的角色绕过列表直读全量；其余须同时具备跟单身份
    （dispatch.view 或 case.update）与查看权限。仅持 case.view 不满足跟单身份。
    """
    if is_sales_only(current):
        return False
    if not _has_order_view_permission(current):
        return False
    if can_view_all_orders(current):
        return True
    has_follow_up_identity = bool(current.permissions.intersection(FOLLOW_UP_PERMISSION_KEYS))
    return has_follow_up_identity


def can_view_full(current: CurrentUser) -> bool:
    """全量查看必须同时具备订单查看权限且不是纯销售身份。"""
    return "order.case.view" in current.permissions and not is_sales_only(current)


def ensure_view_permission(current: CurrentUser, *, sales_view: bool) -> None:
    """销售视图用报单查看权限，跟单视图用案件/派单查看权限。"""
    if sales_view:
        ensure_permission(current, "order.appointment.view")
    else:
        ensure_permission(current, "order.case.view", "order.dispatch.view")


def ensure_transfer_write_permission(order: MortgageOrder, current: CurrentUser) -> None:
    """D20：过户文件写权限——跟单办理，或销售本人已批/已放款单。"""
    if "order.case.update" in current.permissions:
        return
    approved_approval = order.stage == "approval" and order.approval_result == "approved"
    if (
        "order.appointment.update" in current.permissions
        and order.sales_id == current.id
        and (order.stage == "disbursed" or approved_approval)
    ):
        return
    raise AppError("无访问权限", code=40301, status_code=403)


def ensure_order_visible(
    order: MortgageOrder,
    current: CurrentUser,
    *,
    scope: Literal["sales", "ops"] | None = None,
) -> bool:
    """返回是否按销售视图裁剪；`scope` 显式指定工作台数据范围（D5 / AC-18）。

    - scope="sales"：须有报单查看权限且为销售参与人，仅本人报单并脱敏；
    - scope="ops"：须通过跟单准入；admin/finance 全量，其余仅未分配 + 本人跟单，
      范围外一律 403，不得回落销售视图；
    - scope=None：沿用既有口径（PC 与既有调用方兼容）。
    """
    if scope == "sales" or (scope is None and is_sales_only(current)):
        if "order.appointment.view" in current.permissions and is_sales_participant(order, current):
            return True
        raise AppError("无访问权限", code=40301, status_code=403)
    if scope == "ops":
        if not can_access_ops_scope(current):
            raise AppError("无访问权限", code=40301, status_code=403)
        if can_view_all_orders(current):
            return False
        if order.follow_up_id is None or order.follow_up_id == current.id:
            return False
        raise AppError("无访问权限", code=40301, status_code=403)
    if can_view_all_orders(current) and _has_order_view_permission(current):
        return False
    if (order.follow_up_id is None or order.follow_up_id == current.id) and {
        "order.dispatch.view",
        "order.case.view",
    } & current.permissions:
        return False
    if "order.appointment.view" in current.permissions and is_sales_participant(order, current):
        return True
    raise AppError("无访问权限", code=40301, status_code=403)


def sales_view_for_response(order: MortgageOrder, current: CurrentUser) -> bool:
    """写接口响应脱敏口径：与 `ensure_order_visible` 同源、不抛错。

    仅 admin/finance，或具备跟单查看权限且订单未分配/本人跟单时可返回全量；
    其余（含仅持写权限的自定义角色、销售参与人）一律按销售脱敏视图返回。
    """
    if is_sales_only(current):
        return True
    if can_view_all_orders(current):
        return not _has_order_view_permission(current)
    full_view = (order.follow_up_id is None or order.follow_up_id == current.id) and bool(
        {"order.dispatch.view", "order.case.view"} & current.permissions
    )
    return not full_view


def ensure_order_writable(order: MortgageOrder, current: CurrentUser) -> None:
    """写操作数据范围守卫：admin/finance 放行；其余仅本人报单或未分配/本人跟单。

    纯销售即使被直接授予 case.update/dispatch.update 仍保持 sales-only 口径：
    只能写本人报单；审批/签单/放款/完结/派单/改派/附件/过户等写接口不再因权限被直接
    授予而放行他人订单。非销售角色限于未分配/本人跟单范围；越界统一 403 40301。
    """
    if can_view_all_orders(current):
        return
    if is_sales_only(current):
        if order.sales_id == current.id:
            return
        raise AppError("无访问权限", code=40301, status_code=403)
    if order.follow_up_id is None or order.follow_up_id == current.id:
        return
    raise AppError("无访问权限", code=40301, status_code=403)


def iso_or_none(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _decimal_text(value: Decimal | None) -> str | None:
    return str(value) if value is not None else None
