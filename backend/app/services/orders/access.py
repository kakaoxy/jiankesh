"""按揭订单权限与可见范围：销售/跟单数据范围、脱敏视图判定与写操作守卫。

`app.services.orders.common` 统一再导出这些 helper，既有导入路径不变。
"""

from __future__ import annotations

from typing import Literal

from app.api.deps import ensure_permission
from app.core.business_permissions import FOLLOW_UP_PERMISSION_KEYS
from app.core.errors import AppError
from app.models import MortgageOrder
from app.services.auth import CurrentUser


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
