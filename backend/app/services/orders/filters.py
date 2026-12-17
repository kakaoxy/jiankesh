"""按揭订单列表/统计共用的筛选条件构造：关键词、业务筛选、阶段与阶段键。"""

from typing import Any

from sqlalchemy import and_, exists, false, not_, or_, select

from app.core.errors import AppError
from app.models import (
    MerchantAgent,
    MortgageOrder,
    OrderAttachment,
    OrderTransferMaintenance,
)
from app.schemas.order import TAB_STAGE, OrderFilter, Phase
from app.services.auth import CurrentUser
from app.services.orders.common import can_view_all_orders, is_valid_db_id
from app.services.orders.maintenance import GROUP_SPECS

# 待业务确认的展示范围：审批通过或未通过后到放款后都算销售待确认窗口。
CONFIRM_STAGES = ("approval", "disbursed")
# 待确认口径的审批结果：通过单与未通过单都需销售业务确认（033 B1）。
CONFIRM_RESULTS = ("approved", "rejected")
# 待确认状态：待确认与已驳回都留在待办中，跟单重新处理后才重新开始确认。
NEEDS_CONFIRM_STATES = ("pending", "rejected")


def confirm_window_condition(current: CurrentUser, *, sales_view: bool) -> Any:
    """进入待确认窗口的订单；销售视图只认当前报单人，不把第二销售人算作待办。"""
    conditions: list[Any] = [
        MortgageOrder.stage.in_(CONFIRM_STAGES),
        MortgageOrder.approval_result.in_(CONFIRM_RESULTS),
    ]
    if sales_view:
        conditions.append(MortgageOrder.sales_id == current.id)
    return and_(*conditions)


def needs_confirm_condition(current: CurrentUser, *, sales_view: bool) -> Any:
    """待业务确认（含已驳回）；与列表 needs_confirm 和统计待确认共用。"""
    return and_(
        confirm_window_condition(current, sales_view=sales_view),
        MortgageOrder.business_confirm.in_(NEEDS_CONFIRM_STATES),
    )


def _maintenance_group_done(date_field: str, categories: tuple[str, ...]) -> Any:
    """单组维护完成：该组日期非空且同一订单在放款阶段至少有一份该组材料。"""
    return exists(
        select(OrderTransferMaintenance.id).where(
            OrderTransferMaintenance.order_id == MortgageOrder.id,
            getattr(OrderTransferMaintenance, date_field).is_not(None),
            exists(
                select(OrderAttachment.id).where(
                    # 必须关联外层维护行的订单；若继续引用 MortgageOrder，嵌套 EXISTS
                    # 会被编译成独立的本表交叉连接，导致“他单有材料=本单已维护”。
                    OrderAttachment.order_id == OrderTransferMaintenance.order_id,
                    OrderAttachment.attachment_stage == "disbursed",
                    OrderAttachment.category.in_(categories),
                )
            ).correlate(OrderTransferMaintenance),
        )
    )


def missing_materials_condition() -> Any:
    """已放款且三组过户资料未全部维护；组定义与 026 的 GROUP_SPECS 同源。"""
    missing_any_group = or_(
        *[
            not_(_maintenance_group_done(spec.date_field, spec.slot_categories))
            for spec in GROUP_SPECS.values()
        ]
    )
    return and_(MortgageOrder.stage == "disbursed", missing_any_group)


def todo_condition(current: CurrentUser, *, sales_view: bool) -> Any:
    """报单待办并集：待确认与缺资料；同一订单同时命中只算一单、只返回一次。"""
    return or_(
        needs_confirm_condition(current, sales_view=sales_view),
        missing_materials_condition(),
    )


def phase_conditions(phase: Phase) -> list[Any]:
    """阶段键 → SQL 条件；必须与 §4.7 阶段映射表一致。"""
    if phase == "dispatch":
        return [MortgageOrder.stage == "dispatch"]
    if phase == "sign":
        return [MortgageOrder.stage == "sign"]
    if phase == "approval_unapproved":
        return [
            MortgageOrder.stage == "approval",
            MortgageOrder.approval_result != "approved",
        ]
    if phase == "approval_approved":
        return [MortgageOrder.stage == "approval", MortgageOrder.approval_result == "approved"]
    if phase == "pending_disbursement":
        # 041：业务确认不阻塞放款（业务规范第 9 条），审批通过即可登记。
        return [
            MortgageOrder.stage == "approval",
            MortgageOrder.approval_result == "approved",
        ]
    return [MortgageOrder.stage == phase]


def scope_conditions(current: CurrentUser, filters: OrderFilter, *, sales_view: bool) -> list[Any]:
    """数据范围与业务筛选（不含阶段/阶段键）：列表与统计共用。"""
    conditions: list[Any] = []
    if filters.keyword:
        if any(ord(char) < 32 for char in filters.keyword):
            # PostgreSQL text 不接受 NUL；控制字符也不应进入 ILIKE，统一中文 422。
            raise AppError(
                "搜索关键词格式不正确",
                code=42201,
                status_code=422,
                field_errors={"keyword": "格式不正确"},
            )
        like = f"%{filters.keyword}%"
        non_pii_keyword = or_(
            MortgageOrder.order_no.ilike(like),
            MortgageOrder.appointment_no.ilike(like),
            MortgageOrder.contact_name.ilike(like),
            MortgageOrder.agent_id.in_(
                select(MerchantAgent.id).where(MerchantAgent.name.ilike(like))
            ),
        )
        customer_name_keyword = MortgageOrder.customer_name.ilike(like)
        if sales_view:
            # 销售端客户姓名已脱敏：第二销售人只读协作单不得用关键词反查被脱敏的姓名；
            # 报单人本人仍可按客户姓名搜索自己的订单。
            conditions.append(
                or_(
                    and_(
                        MortgageOrder.sales_id == current.id,
                        or_(non_pii_keyword, customer_name_keyword),
                    ),
                    and_(
                        MortgageOrder.secondary_sales_id == current.id,
                        non_pii_keyword,
                    ),
                )
            )
        else:
            conditions.append(or_(non_pii_keyword, customer_name_keyword))
    if filters.bank_branch_id:
        # 越界 int4 的筛选值不可能命中任何订单；直接按空结果过滤，避免绑定溢出 500。
        conditions.append(
            MortgageOrder.bank_branch_id == filters.bank_branch_id
            if is_valid_db_id(filters.bank_branch_id)
            else false()
        )
    if filters.follow_up_id:
        conditions.append(
            MortgageOrder.follow_up_id == filters.follow_up_id
            if is_valid_db_id(filters.follow_up_id)
            else false()
        )
    if filters.only_assigned:
        conditions.append(MortgageOrder.follow_up_id.is_not(None))
    if filters.business_confirm:
        conditions.append(MortgageOrder.business_confirm == filters.business_confirm)
    if filters.needs_confirm:
        # “待我确认”只统计当前报单人；第二销售人只读，不能确认。
        conditions.append(needs_confirm_condition(current, sales_view=sales_view))
    if filters.materials_missing:
        conditions.append(missing_materials_condition())
    if filters.todo:
        conditions.append(todo_condition(current, sales_view=sales_view))
    if sales_view:
        conditions.append(
            or_(
                MortgageOrder.sales_id == current.id,
                MortgageOrder.secondary_sales_id == current.id,
            )
        )
    elif not can_view_all_orders(current):
        # D5：非管理员跟单人只看「未分配 + 分配给本人」的订单。
        conditions.append(
            or_(MortgageOrder.follow_up_id.is_(None), MortgageOrder.follow_up_id == current.id)
        )
    return conditions


def order_conditions(current: CurrentUser, filters: OrderFilter, *, sales_view: bool) -> list[Any]:
    """列表与统计共用的完整筛选条件；`scope=sales` 时强制仅本人。"""
    conditions = scope_conditions(current, filters, sales_view=sales_view)
    stage = filters.stage or (TAB_STAGE.get(filters.tab) if filters.tab else None)
    if stage:
        conditions.append(MortgageOrder.stage == stage)
    if filters.phase:
        conditions.extend(phase_conditions(filters.phase))
    return conditions
