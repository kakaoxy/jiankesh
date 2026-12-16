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
from app.services.orders.ledger import add_payment, get_ledger, upsert_ledger
from app.services.orders.ledger_list import list_merchant_ledgers
from app.services.orders.maintenance import save_group_date
from app.services.orders.order_no import peek_order_no
from app.services.orders.queries import (
    get_attachment_for_download,
    get_order_detail,
    list_follow_up_options,
    list_orders,
    list_sales_options,
    order_stats,
)
from app.services.orders.reassignments import request_reassignment, review_reassignment
from app.services.orders.sales_allocation import update_sales_allocation
from app.services.orders.sales_fields import update_sales_fields
from app.services.orders.settlements import mark_personal_settled

__all__ = [
    "add_payment",
    "business_confirm_order",
    "cancel_order",
    "complete_order",
    "create_attachment",
    "create_order",
    "delete_attachment",
    "dispatch_order",
    "find_attachment",
    "get_attachment_for_download",
    "get_ledger",
    "get_order_detail",
    "list_follow_up_options",
    "list_merchant_ledgers",
    "list_orders",
    "list_sales_options",
    "mark_personal_settled",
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
    "update_sales_allocation",
    "update_sales_fields",
    "upsert_ledger",
]
