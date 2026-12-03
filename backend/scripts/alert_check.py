"""指标巡检与告警判定（06-验收与发布.md §8.3 ⑩）。

生产部署后用 cron / 定时任务每 5 分钟执行一次；任一阈值越界即以退出码 1 结束，
由外部调度器（cron + 邮件/企业微信 webhook）转成告警。这样「告警」不依赖是否接入
Prometheus：有采集端就抓 `/metrics`，没有采集端也能靠本脚本守住底线。

阈值来自规格 §6.3 与 §5.4：
- 5xx 增量 > 0：任何服务端错误都要人工确认（本地基线恒为 0）。
- 登录失败增量 ≥ 20：等于 `AUTH_LOGIN_RATE_LIMIT`，说明疑似撞库/暴力破解。
- 导出失败增量 > 0、审计写入失败增量 > 0：均为「静默丢数据」类故障。

用法（工作目录 backend/）：
    METRICS_TOKEN=... ./.venv/bin/python -m scripts.alert_check --base http://127.0.0.1:8000
    ./.venv/bin/python -m scripts.alert_check --state tmp/alert-state.json   # 记录上次采样
"""

import argparse
import json
import os
import sys
from pathlib import Path

import httpx

# 指标名 → 单次巡检允许的最大增量。
THRESHOLDS = {
    "http_5xx_total": 0,
    "login_failed_total": 20,
    "audit_write_failed_total": 0,
    "export_failed_total": 0,
}


def parse_metrics(text: str) -> dict[str, float]:
    values: dict[str, float] = {}
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        name, _, raw = line.partition(" ")
        try:
            values[name] = float(raw)
        except ValueError:
            continue
    return values


def load_state(path: Path) -> dict[str, float]:
    if not path.exists():
        return {}
    try:
        return {key: float(value) for key, value in json.loads(path.read_text()).items()}
    except (json.JSONDecodeError, TypeError, ValueError):
        return {}


def main() -> int:
    parser = argparse.ArgumentParser(description="指标巡检与告警判定")
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--state", default="tmp/alert-state.json")
    parser.add_argument("--timeout", type=float, default=5.0)
    args = parser.parse_args()

    token = os.environ.get("METRICS_TOKEN", "")
    if not token:
        print("缺少 METRICS_TOKEN 环境变量，无法读取 /metrics", file=sys.stderr)
        return 2

    try:
        response = httpx.get(
            f"{args.base}/metrics",
            headers={"Authorization": f"Bearer {token}"},
            timeout=args.timeout,
            trust_env=False,
        )
    except httpx.HTTPError as exc:
        print(f"指标采集失败：{exc}", file=sys.stderr)
        return 2
    if response.status_code != 200:
        print(f"指标接口返回 {response.status_code}：{response.text[:200]}", file=sys.stderr)
        return 2

    current = parse_metrics(response.text)
    state_path = Path(args.state)
    previous = load_state(state_path)

    breaches: list[str] = []
    for name, limit in THRESHOLDS.items():
        now_value = current.get(name, 0.0)
        delta = now_value - previous.get(name, now_value)
        if delta > limit:
            breaches.append(f"{name} 增量 {delta:g} 超过阈值 {limit:g}（当前 {now_value:g}）")

    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps(current, indent=2) + "\n", encoding="utf-8")

    if breaches:
        print("告警：")
        for item in breaches:
            print(f"- {item}")
        return 1
    print(f"巡检正常：{len(THRESHOLDS)} 项指标均未越界")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
