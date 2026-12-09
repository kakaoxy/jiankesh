"""按揭订单服务包：Router 只调用这里的函数。"""

from app.services.orders.attachments import (
    create_attachment,
    delete_attachment,
    find_attachment,
    open_attachment,
    remove_attachment,
    summarize_attachments,
)
from app.services.orders.commands import (
    business_confirm_order,
    cancel_order,
    complete_order,
    create_order,
    dispatch_order,
    register_approval,
    register_disbursement,
    sign_confirm_order,
)
from app.services.orders.maintenance import save_group_date
from app.services.orders.order_no import peek_order_no
from app.services.orders.queries import (
    get_attachment_for_download,
    get_order_detail,
    list_orders,
    list_sales_options,
    order_stats,
)
from app.services.orders.reassignments import request_reassignment, review_reassignment

__all__ = [
    "business_confirm_order",
    "cancel_order",
    "complete_order",
    "create_attachment",
    "create_order",
    "delete_attachment",
    "dispatch_order",
    "find_attachment",
    "get_attachment_for_download",
    "get_order_detail",
    "list_orders",
    "list_sales_options",
    "open_attachment",
    "order_stats",
    "peek_order_no",
    "register_approval",
    "register_disbursement",
    "remove_attachment",
    "request_reassignment",
    "review_reassignment",
    "save_group_date",
    "sign_confirm_order",
    "summarize_attachments",
]
