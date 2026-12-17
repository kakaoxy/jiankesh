"""PostgreSQL INTEGER（int4）逻辑 ID 共享守卫。

银行/机构/信贷员/商户域的逻辑外键都是 int4；越界值直接绑定 SQL 参数会触发
`NumericValueOutOfRange`（500）。这里集中 int4 上限判断与 422 字段错误构造，
各域按契约选择处理方式：

- 路径 ID：服务层 `*_or_404` 视为不存在，返回对应域 404；
- 查询过滤 ID：视作无命中（200 空结果 / 零统计），不绑定越界参数；
- 请求体引用 ID：422 中文 + `fieldErrors`，文案与 Pydantic `ge/le` 一致。

同时提供 BIGINT 上限，供分页 OFFSET 防溢出（与订单域既有做法一致）。
"""

from app.core.errors import AppError

DB_ID_MAX = 2_147_483_647
DB_BIGINT_MAX = 9_223_372_036_854_775_807
MSG_ID_TOO_SMALL = "不能小于 1"
MSG_ID_TOO_LARGE = f"不能大于 {DB_ID_MAX}"


def is_valid_db_id(value: object) -> bool:
    """是否为可安全绑定 PostgreSQL int4 的正整数 ID（布尔值不算 ID）。"""
    return isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= DB_ID_MAX


def db_id_field_message(value: int) -> str:
    """越界字段错误文案：与 Pydantic `Field(ge=1, le=DB_ID_MAX)` 的中文映射一致。"""
    return MSG_ID_TOO_LARGE if value > DB_ID_MAX else MSG_ID_TOO_SMALL


def ensure_db_id_field(value: int, field: str) -> None:
    """请求体引用 ID 越界时抛 422 + fieldErrors（服务层守卫，不改 OpenAPI）。"""
    if is_valid_db_id(value):
        return
    message = db_id_field_message(value)
    raise AppError(message, code=42201, status_code=422, field_errors={field: message})
