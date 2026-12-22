"""报单模板消息内容（042）：语义值 → 模板 data 键的唯一映射。

模板（2026-12-17 选定，微信接口核实的 content）：
    客户预约成功通知 · 模板编号 47664 · 所属类目 办公 · 场景说明「报单申请通知」
    模板ID iwUWat9CrpePK9NAMeSMsC7xfm9QJaQ1WQOzK1m4xLw
    客户名称 {{thing1.DATA}} / 预约服务 {{thing3.DATA}}
    预约时间 {{time6.DATA}} / 预约对象 {{thing13.DATA}}

口径（2026-12-17 决策 A）：模板首字段虽叫「客户名称」，**不放真实客户姓名/手机号/证件号**（C2），
用预约单号占位；贷款方式填「预约服务」，门店·销售人填「预约对象」。换模板时只改本文件。

微信对字段值的硬限制：thing ≤20 字、time 为 24 小时制且支持带年月日（实例「2019年10月1日 15:01」），
超长或格式不符会整条 47003 失败，所以这里统一裁剪/格式化。
"""

from app.models import MortgageOrder

ORDER_CREATED_FIELDS: dict[str, str] = {
    # 模板字段「客户名称」：按 C2 口径不落客户姓名，用预约单号占位
    "appointment_no": "thing1",
    # 「预约服务」：贷款方式（商贷 / 组合贷 / 公积金）
    "loan_method": "thing3",
    # 「预约时间」：time 型，年月日 + 24 小时制时分
    "appointment_at": "time6",
    # 「预约对象」：门店·销售人
    "store_sales": "thing13",
}

THING_MAX_CHARS = 20
PLACEHOLDER = "未填写"
ORDER_DETAIL_PAGE = "pages/order/detail/index"


def order_created_pagepath(order_id: int) -> str:
    """报单提醒点击落点：该订单的跟单详情（跟单视角，返回键回跟单首页）。"""
    return f"{ORDER_DETAIL_PAGE}?id={order_id}&mode=ops"


def _thing(value: str) -> str:
    """`thing.DATA` 上限 20 字；超长会整条 47003 失败，这里截断保下发。"""
    text = " ".join((value or "").split())
    if len(text) <= THING_MAX_CHARS:
        return text
    return f"{text[: THING_MAX_CHARS - 1]}…"


def _appointment_at(order: MortgageOrder) -> str:
    """time 型字段：2026年12月20日 14:30；时间缺失时只给日期。"""
    day = order.appointment_date
    text = f"{day.year}年{day.month}月{day.day}日"
    if order.appointment_time is not None:
        text = f"{text} {order.appointment_time.strftime('%H:%M')}"
    return text


def _store_sales(order: MortgageOrder) -> str:
    """预约对象 = 门店·销售人；缺省只留存在的部分，两者都缺给兜底文案。"""
    parts = [order.store_name or "", order.sales_name or ""]
    joined = "·".join(part for part in parts if part)
    return _thing(joined or PLACEHOLDER)


def build_order_created_data(order: MortgageOrder) -> dict[str, dict[str, str]]:
    """渲染报单提醒的 `data`；字段缺失用兜底文案，不让一条脏数据阻断整批。"""
    values = {
        "appointment_no": _thing(f"预约单号 {order.appointment_no}"),
        "loan_method": _thing(order.loan_method or PLACEHOLDER),
        "appointment_at": _appointment_at(order),
        "store_sales": _store_sales(order),
    }
    return {ORDER_CREATED_FIELDS[name]: {"value": value} for name, value in values.items()}
