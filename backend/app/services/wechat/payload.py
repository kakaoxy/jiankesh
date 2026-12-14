"""报单模板消息内容（042）：语义值 → 模板 data 键的唯一映射。

T#WX-OA-3：模板由公众平台「类目模板库」审核后确定，拿到真实模板时只改本文件的
`ORDER_CREATED_FIELDS`（键名 + 时间字段格式），其余代码不动。

C2：消息只带预约单号、门店、预约时间、贷款方式，**不含客户姓名/手机号/证件号**，
客户资料不外发到第三方通道。
"""

from app.models import MortgageOrder

# 语义名 → 模板关键词。默认按含 5 个关键词的类目模板（thing/character_string/date）编排。
ORDER_CREATED_FIELDS: dict[str, str] = {
    "title": "thing1",
    "appointment_no": "character_string2",
    "store_name": "thing3",
    "appointment_at": "date4",
    "loan_method": "thing5",
}

THING_MAX_CHARS = 20
CHARACTER_STRING_MAX_CHARS = 32
TITLE = "新报单待派单"


def _thing(value: str) -> str:
    """`thing.DATA` 上限 20 字；超长会整条 47003 失败，这里截断保下发。"""
    text = " ".join((value or "").split())
    if len(text) <= THING_MAX_CHARS:
        return text
    return f"{text[: THING_MAX_CHARS - 1]}…"


def build_order_created_data(order: MortgageOrder) -> dict[str, dict[str, str]]:
    """渲染报单提醒的 `data`；字段缺失用兜底文案，不让一条脏数据阻断整批。"""
    appointment_at = order.appointment_date.isoformat()
    if order.appointment_time is not None:
        appointment_at = f"{appointment_at} {order.appointment_time.strftime('%H:%M')}"
    values = {
        "title": TITLE,
        "appointment_no": order.appointment_no[:CHARACTER_STRING_MAX_CHARS],
        "store_name": _thing(order.store_name or "未分配门店"),
        "appointment_at": appointment_at,
        "loan_method": _thing(order.loan_method or "未填写"),
    }
    return {ORDER_CREATED_FIELDS[name]: {"value": value} for name, value in values.items()}
