"""订单列表筛选契约。"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.order.common import BusinessConfirm, Phase, Stage


class OrderFilter(BaseModel):
    """列表筛选条件；`scope=sales` 仅本人脱敏，`scope=ops` 按跟单数据范围校验。"""

    model_config = ConfigDict(extra="forbid")

    stage: Stage | None = None
    phase: Phase | None = None
    tab: Literal["pending", "signed", "approval", "disbursed"] | None = None
    keyword: str | None = Field(None, max_length=64)
    bank_branch_id: int | None = Field(None, ge=1)
    follow_up_id: int | None = Field(None, ge=1)
    only_assigned: bool = False
    business_confirm: BusinessConfirm | None = None
    needs_confirm: bool = False
    todo: bool = False
    materials_missing: bool = False
    scope: Literal["all", "sales", "ops"] | None = None
    page: int = Field(1, ge=1)
    page_size: int = Field(8, ge=1, le=100)


TAB_STAGE: dict[str, str] = {
    "pending": "dispatch",
    "signed": "sign",
    "approval": "approval",
    "disbursed": "disbursed",
}
