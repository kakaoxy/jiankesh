"""进程内指标计数器（06-验收与发布.md §8.3 ⑩ 的最小可核查实现）。

只统计发布关注的五类信号：5xx 响应、登录失败、审计写失败、导出失败、微信通知终态失败。进程重启归零，
多实例部署需要换成 Prometheus 等外部汇聚（见 06-验收与发布.md §10 已知限制）。
"""

from collections import Counter
from threading import Lock

HTTP_5XX = "http_5xx_total"
LOGIN_FAILED = "login_failed_total"
AUDIT_WRITE_FAILED = "audit_write_failed_total"
EXPORT_FAILED = "export_failed_total"
WECHAT_SEND_FAILED = "wechat_send_failed_total"

HELP: dict[str, str] = {
    HTTP_5XX: "HTTP 响应状态码 >= 500 的请求数",
    LOGIN_FAILED: "登录失败次数（含限流、锁定、密码错误、账号停用）",
    AUDIT_WRITE_FAILED: "审计日志写入失败次数",
    EXPORT_FAILED: "导出任务失败次数",
    WECHAT_SEND_FAILED: "服务号模板消息终态失败次数（超过重试上限或不可恢复错误）",
}

_LOCK = Lock()
_COUNTERS: Counter[str] = Counter()


def incr(name: str, amount: int = 1) -> None:
    """累加一个计数器（线程安全；未知名称直接忽略，避免拼错键悄悄建指标）。"""
    if name not in HELP:
        return
    with _LOCK:
        _COUNTERS[name] += amount


def snapshot() -> dict[str, int]:
    with _LOCK:
        return {name: _COUNTERS[name] for name in HELP}


def reset() -> None:
    """仅测试使用。"""
    with _LOCK:
        _COUNTERS.clear()


def render_prometheus() -> str:
    """Prometheus 文本格式（text/plain; version=0.0.4）。"""
    lines: list[str] = []
    for name, value in snapshot().items():
        lines.append(f"# HELP {name} {HELP[name]}")
        lines.append(f"# TYPE {name} counter")
        lines.append(f"{name} {value}")
    return "\n".join(lines) + "\n"
