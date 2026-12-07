"""操作日志契约（阶段 5 §5.1）。"""

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

AuditResultLiteral = Literal["success", "failure"]
ExportTaskStatus = Literal["pending", "processing", "completed", "failed"]


class AuditActor(BaseModel):
    """操作人快照：`name` 来自写入时的 `actor_name`，`account` 关联用户实时读取。"""

    id: int
    name: str
    account: str | None = None


class AuditLogItem(BaseModel):
    id: int
    occurred_at: datetime
    actor: AuditActor | None
    module: str
    action: str
    action_code: str
    sensitive: bool
    object_type: str | None
    object_id: str | None
    object_name: str | None
    ip: str | None
    result: AuditResultLiteral
    detail_summary: str | None
    request_id: str | None


class AuditLogDetail(AuditLogItem):
    before_json: dict[str, Any] | None
    after_json: dict[str, Any] | None
    user_agent: str | None
    failure_reason: str | None
    # 详情 diff 字段中文名（§3.7）：before/after 顶层键并集，未知键回退原始 key。
    field_labels: dict[str, str] = Field(default_factory=dict)


class AuditLogList(BaseModel):
    items: list[AuditLogItem]
    total: int
    page: int
    page_size: int


class AuditStats(BaseModel):
    today_operations: int
    today_delta_percent: int | None
    sensitive_today: int
    sensitive_7d: int
    failed_today: int


class AuditActionOption(BaseModel):
    """筛选下拉的动作项；文案与敏感位一律来自后端字典（§4.2）。"""

    code: str
    label: str
    sensitive: bool
    module: str


class AuditOptions(BaseModel):
    modules: list[str]
    actions: list[AuditActionOption]


class AuditExportRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: date | None = Field(default=None, alias="from")
    to: date | None = None
    operator: str | None = Field(default=None, max_length=64)
    module: str | None = Field(default=None, max_length=32)
    action: str | None = Field(default=None, max_length=64)
    object: str | None = Field(default=None, max_length=64)


class ExportTask(BaseModel):
    task_id: uuid.UUID
    status: ExportTaskStatus
    download_url: str | None = None
    error: str | None = None
