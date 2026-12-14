"""订单写服务：创建、派单、签单确认、审批、业务确认、放款、取消、完结。

状态机：dispatch → sign → approval → disbursed → done，旁路 cancelled；
转换合法性统一由 lifecycle.assert_action 判定。
每个写操作自行提交事务，并统一写时间线与审计。

按业务动作拆分子模块；本文件统一导出，`app.services.orders` 的导入路径不变。
"""

from app.services.orders.commands.approval import register_approval
from app.services.orders.commands.business_confirm import business_confirm_order
from app.services.orders.commands.close import cancel_order, complete_order
from app.services.orders.commands.create import create_order
from app.services.orders.commands.disbursement import register_disbursement
from app.services.orders.commands.dispatch import dispatch_order
from app.services.orders.commands.loan_split import resolve_loan_split
from app.services.orders.commands.sign_confirm import sign_confirm_order

__all__ = [
    "business_confirm_order",
    "cancel_order",
    "complete_order",
    "create_order",
    "dispatch_order",
    "register_approval",
    "register_disbursement",
    "resolve_loan_split",
    "sign_confirm_order",
]
