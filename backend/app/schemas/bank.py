"""合作银行与政策接口的 Pydantic 契约（spec 002 §6）。

基础字面量与校验/序列化辅助在 `bank_types.py`，请求体在 `bank_requests.py`，
响应体在 `bank_responses.py`；此处统一再导出，保证 `from app.schemas.bank import ...` 契约名不变。
"""

from app.schemas.bank_requests import (
    BankCreate,
    BankRosterFilter,
    BankUpdate,
    BranchCreate,
    BranchUpdate,
    PolicyPublishRequest,
    PolicyRateTierRequest,
)
from app.schemas.bank_responses import (
    BankBranchRef,
    BankOption,
    BankPolicyListResponse,
    BankRef,
    BankResponse,
    BankRosterItem,
    BankRosterResponse,
    BankRosterSummary,
    BranchDetailResponse,
    OfficerStats,
    PolicyRateTier,
    PolicyResolveResponse,
    PolicySummary,
    PolicyVersionResponse,
)
from app.schemas.bank_types import (
    SHANGHAI,
    BankStatus,
    BranchLevel,
    PolicyStatus,
    PolicyValueMode,
    ResolveReason,
    _optional_text,
    _serialize_datetime,
    _serialize_decimal,
    _trimmed,
)

__all__ = [
    "SHANGHAI",
    "BankBranchRef",
    "BankCreate",
    "BankOption",
    "BankPolicyListResponse",
    "BankRef",
    "BankResponse",
    "BankRosterFilter",
    "BankRosterItem",
    "BankRosterResponse",
    "BankRosterSummary",
    "BankStatus",
    "BankUpdate",
    "BranchCreate",
    "BranchDetailResponse",
    "BranchLevel",
    "BranchUpdate",
    "OfficerStats",
    "PolicyPublishRequest",
    "PolicyRateTier",
    "PolicyRateTierRequest",
    "PolicyResolveResponse",
    "PolicyStatus",
    "PolicySummary",
    "PolicyValueMode",
    "PolicyVersionResponse",
    "ResolveReason",
    "_optional_text",
    "_serialize_datetime",
    "_serialize_decimal",
    "_trimmed",
]
