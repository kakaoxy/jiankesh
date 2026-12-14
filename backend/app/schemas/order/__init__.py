"""按揭订单域 Pydantic 契约（spec 007 §12.3）。

请求 `extra="forbid"`；金额 Decimal、日期 Date、月份枚举用 Literal；
响应统一 snake_case，金额/日期/时间按前端现有格式序列化。

按用途拆分：common（枚举/基类/清洗）、requests（写请求）、responses（响应）、filters（列表筛选）；
本文件统一导出，调用方继续使用 `from app.schemas.order import ...`。
"""

from app.core.attachments import AttachmentCategory, AttachmentStage
from app.schemas.order.common import (
    ApprovalResult,
    BusinessConfirm,
    DisbursementCondition,
    LoanCount,
    LoanMethod,
    Marriage,
    OrderRequest,
    Phase,
    SalesPolicyMode,
    SalesPolicySide,
    Stage,
    Supervision,
    SupervisionAgency,
    WorkType,
)
from app.schemas.order.filters import TAB_STAGE, OrderFilter
from app.schemas.order.requests import (
    OrderApproval,
    OrderBusinessConfirm,
    OrderCancelRequest,
    OrderCreate,
    OrderDisbursement,
    OrderDispatch,
    OrderReassignmentCreate,
    OrderReassignmentReview,
    OrderSalesFieldsUpdate,
    OrderSignConfirm,
    TransferMaintenanceUpdate,
)
from app.schemas.order.responses import (
    AttachmentResponse,
    AttachmentStageSummary,
    AttachmentSummaryResponse,
    MaintenanceGroupKey,
    MaintenanceState,
    OrderEventResponse,
    OrderListResponse,
    OrderNumberPreview,
    OrderOption,
    OrderReassignmentResponse,
    OrderResponse,
    OrderStatsResponse,
    TransferMaintenanceGroup,
    TransferMaintenanceResponse,
)

__all__ = [
    "TAB_STAGE",
    "ApprovalResult",
    "AttachmentCategory",
    "AttachmentResponse",
    "AttachmentStage",
    "AttachmentStageSummary",
    "AttachmentSummaryResponse",
    "BusinessConfirm",
    "DisbursementCondition",
    "LoanCount",
    "LoanMethod",
    "MaintenanceGroupKey",
    "MaintenanceState",
    "Marriage",
    "OrderApproval",
    "OrderBusinessConfirm",
    "OrderCancelRequest",
    "OrderCreate",
    "OrderDisbursement",
    "OrderDispatch",
    "OrderEventResponse",
    "OrderFilter",
    "OrderListResponse",
    "OrderNumberPreview",
    "OrderOption",
    "OrderReassignmentCreate",
    "OrderReassignmentResponse",
    "OrderReassignmentReview",
    "OrderRequest",
    "OrderResponse",
    "OrderSalesFieldsUpdate",
    "OrderSignConfirm",
    "OrderStatsResponse",
    "Phase",
    "SalesPolicyMode",
    "SalesPolicySide",
    "Stage",
    "Supervision",
    "SupervisionAgency",
    "TransferMaintenanceGroup",
    "TransferMaintenanceResponse",
    "TransferMaintenanceUpdate",
    "WorkType",
]
