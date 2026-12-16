"""财务订单模块请求体契约（049 §5.4/§5.11）：批量垫付与提醒规则设置。"""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.finance_types import REMINDER_DAYS_MESSAGE, FinanceAdvanceMode

# PostgreSQL INTEGER 上限：机构 id 越界按「机构不存在」422 处理，避免查询时 500。
_DB_ID_MAX = 2_147_483_647


class FinanceAdvanceSubsidyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: FinanceAdvanceMode
    ids: list[int]

    @field_validator("ids", mode="before")
    @classmethod
    def _clean_ids(cls, value: object) -> object:
        if not isinstance(value, list):
            raise ValueError("请选择要处理的财务订单")
        ordered: list[int] = []
        for item in value:
            # 越界 id 由 service 视作「不存在→404」（与负数/其它不存在 id 一致），此处只校验类型。
            if isinstance(item, bool) or not isinstance(item, int):
                raise ValueError("财务订单 ID 格式不正确")
            if item not in ordered:
                ordered.append(item)
        if not ordered:
            raise ValueError("请选择要处理的财务订单")
        if len(ordered) > 500:
            raise ValueError("单次最多处理 500 张财务订单")
        return ordered


class FinanceBranchReminderUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    branch_id: int
    days: int


def _clean_days(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 180:
        raise ValueError(REMINDER_DAYS_MESSAGE)
    return value


class FinanceReminderSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    employee_non_advance_days: int
    employee_advance_days: int
    branches: list[FinanceBranchReminderUpdate] = Field(default_factory=list)

    @field_validator("employee_non_advance_days", "employee_advance_days", mode="before")
    @classmethod
    def _check_days(cls, value: object) -> int:
        return _clean_days(value)

    @field_validator("branches", mode="before")
    @classmethod
    def _check_branches(cls, value: object) -> object:
        if value is None:
            return []
        if not isinstance(value, list):
            raise ValueError("机构提醒设置格式不正确")
        if len(value) > 200:
            raise ValueError("机构提醒设置不能超过 200 条")
        cleaned: list[dict[str, object]] = []
        for item in value:
            if not isinstance(item, dict):
                raise ValueError("机构提醒设置格式不正确")
            branch_id = item.get("branch_id")
            if (
                isinstance(branch_id, bool)
                or not isinstance(branch_id, int)
                or not 1 <= branch_id <= _DB_ID_MAX
            ):
                raise ValueError("机构不存在")
            cleaned.append({"branch_id": branch_id, "days": _clean_days(item.get("days"))})
        return cleaned
