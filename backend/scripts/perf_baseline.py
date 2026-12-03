"""性能基线测量（06-验收与发布.md §6.3）。

对本地运行的后端（默认 http://127.0.0.1:8000）做真实 HTTP 压测，输出 p50/p95/max 与
目标值对比，并可选地为审计列表/导出准备 10 万行合成数据（测量后清除）。

只允许在非 production 环境运行；合成数据用 `object_name` 前缀 `PERF-BENCH-` 标记，
结束时按前缀删除，不触碰真实业务行。

用法：
    cd backend && ./.venv/bin/python scripts/perf_baseline.py            # 现有数据
    cd backend && ./.venv/bin/python scripts/perf_baseline.py --seed-audit 100000
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import delete, insert

from app.core.config import settings
from app.core.db import SessionLocal
from app.models import AuditLog, User

BASE_URL = "http://127.0.0.1:8000/api/v1"
# 写请求要过 CSRF Origin 校验（backend/app/core/middleware.py），压测客户端手动带上站点 Origin。
ORIGIN = "http://localhost:3000"
ADMIN_ACCOUNT = "chenzx"
ADMIN_PASSWORD = "Demo@12345"
BENCH_PREFIX = "PERF-BENCH-"
BENCH_ACTOR_NAME = "性能基线"

TARGETS_MS = {
    "login": 500,
    "users_list": 300,
    "users_stats": 200,
    "role_detail": 300,
    "audit_list": 400,
    "audit_stats": 300,
}


def _percentile(values: list[float], ratio: float) -> float:
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round(ratio * (len(ordered) - 1))))
    return ordered[index]


def _summary(name: str, samples: list[float]) -> dict[str, Any]:
    p95 = _percentile(samples, 0.95)
    target = TARGETS_MS.get(name)
    return {
        "name": name,
        "count": len(samples),
        "p50_ms": round(_percentile(samples, 0.50), 1),
        "p95_ms": round(p95, 1),
        "max_ms": round(max(samples), 1),
        "target_ms": target,
        "ok": target is None or p95 <= target,
    }


def _measure(
    label: str, count: int, call: Callable[[], httpx.Response], warmup: int = 3
) -> dict[str, Any]:
    for _ in range(warmup):
        response = call()
        response.raise_for_status()
    samples: list[float] = []
    for _ in range(count):
        started = time.perf_counter()
        response = call()
        elapsed = (time.perf_counter() - started) * 1000
        response.raise_for_status()
        samples.append(elapsed)
    return _summary(label, samples)


def _login(client: httpx.Client, account: str, password: str) -> httpx.Response:
    return client.post(
        f"{BASE_URL}/auth/login",
        json={"account": account, "password": password, "remember": False},
    )


def seed_audit_rows(total: int) -> int:
    """写入 total 行合成审计（10 个 object 分桶，每桶 1/10），返回写入行数。"""
    if total <= 0:
        return 0
    now = datetime.now(UTC)
    per_bucket = max(1, total // 10)
    rows: list[dict[str, Any]] = []
    for index in range(total):
        bucket = index % 10
        rows.append(
            {
                "occurred_at": now - timedelta(minutes=index % (7 * 24 * 60)),
                "actor_id": None,
                "actor_name": BENCH_ACTOR_NAME,
                "module": "按揭订单",
                "action": "更新进度",
                "action_code": "order.progress.update",
                "sensitive": False,
                "object_type": "order",
                "object_id": f"{BENCH_PREFIX}{bucket}-{index}",
                "object_name": f"{BENCH_PREFIX}{bucket}",
                "ip": "127.0.0.1",
                "user_agent": "perf-baseline",
                "result": "success",
                "request_id": f"perf-{index}",
                "before_json": {"status": "pending"},
                "after_json": {"status": "approved"},
            }
        )
        if len(rows) >= 5000:
            _flush(rows)
            rows = []
    if rows:
        _flush(rows)
    return per_bucket


def _flush(rows: list[dict[str, Any]]) -> None:
    with SessionLocal() as db:
        db.execute(insert(AuditLog), rows)
        db.commit()


def clear_bench_rows() -> int:
    with SessionLocal() as db:
        result = db.execute(delete(AuditLog).where(AuditLog.object_name.like(f"{BENCH_PREFIX}%")))
        db.commit()
        return result.rowcount or 0


def _wait_export(client: httpx.Client, task_id: str, timeout: float = 60.0) -> tuple[str, float]:
    started = time.perf_counter()
    while time.perf_counter() - started < timeout:
        response = client.get(f"{BASE_URL}/audit-logs/export/{task_id}")
        response.raise_for_status()
        status = response.json()["status"]
        if status in {"completed", "failed"}:
            return status, (time.perf_counter() - started) * 1000
        time.sleep(0.2)
    return "timeout", (time.perf_counter() - started) * 1000


def main() -> int:
    parser = argparse.ArgumentParser(description="§6.3 性能基线")
    parser.add_argument(
        "--seed-audit", type=int, default=0, help="写入多少行合成审计（测量后清除）"
    )
    parser.add_argument("--count", type=int, default=30, help="非登录接口采样次数")
    parser.add_argument("--login-count", type=int, default=100, help="登录接口采样次数")
    parser.add_argument("--out", default="", help="结果 JSON 输出路径")
    args = parser.parse_args()

    if settings.environment == "production":
        print("拒绝执行：production 环境不允许压测", file=sys.stderr)
        return 1

    with SessionLocal() as db:
        admin = db.query(User).filter(User.account == ADMIN_ACCOUNT).one_or_none()
        if admin is None:
            print(
                f"缺少管理员账号 {ADMIN_ACCOUNT}（先跑 scripts/seed_demo_users.py）",
                file=sys.stderr,
            )
            return 1
        role_id = 2

    seeded = 0
    results: list[dict[str, Any]] = []
    export_result: dict[str, Any] | None = None
    try:
        if args.seed_audit:
            seeded = seed_audit_rows(args.seed_audit)
            print(f"已写入 {args.seed_audit} 行合成审计（每个 object 分桶约 {seeded} 行）")

        with httpx.Client(timeout=30.0, trust_env=False, headers={"Origin": ORIGIN}) as client:
            login = _login(client, ADMIN_ACCOUNT, ADMIN_PASSWORD)
            login.raise_for_status()
            token = login.cookies.get(settings.session_cookie_name)
            if not token:
                print("登录未返回会话 Cookie", file=sys.stderr)
                return 1
            client.cookies.set(settings.session_cookie_name, token)

            results.append(
                _measure(
                    "login",
                    args.login_count,
                    lambda: _login(
                        httpx.Client(timeout=30.0, trust_env=False), ADMIN_ACCOUNT, ADMIN_PASSWORD
                    ),
                )
            )
            results.append(
                _measure(
                    "users_list",
                    args.count,
                    lambda: client.get(f"{BASE_URL}/users", params={"page": 1, "page_size": 9}),
                )
            )
            results.append(
                _measure("users_stats", args.count, lambda: client.get(f"{BASE_URL}/users/stats"))
            )
            results.append(
                _measure(
                    "role_detail", args.count, lambda: client.get(f"{BASE_URL}/roles/{role_id}")
                )
            )
            results.append(
                _measure(
                    "audit_list",
                    args.count,
                    lambda: client.get(
                        f"{BASE_URL}/audit-logs", params={"page": 1, "page_size": 9}
                    ),
                )
            )
            results.append(
                _measure(
                    "audit_stats",
                    args.count,
                    lambda: client.get(f"{BASE_URL}/audit-logs/stats", params={"range": "today"}),
                )
            )

            if seeded:
                started = time.perf_counter()
                created = client.post(
                    f"{BASE_URL}/audit-logs/export", json={"object": f"{BENCH_PREFIX}3"}
                )
                created.raise_for_status()
                task_id = created.json()["task_id"]
                status, elapsed = _wait_export(client, task_id)
                detail = client.get(f"{BASE_URL}/audit-logs/export/{task_id}").json()
                export_result = {
                    "name": "audit_export_10k",
                    "status": status,
                    "elapsed_ms": round(elapsed, 1),
                    "target_ms": 30_000,
                    "rows": seeded,
                    "ok": status == "completed" and elapsed <= 30_000,
                    "wall_ms": round((time.perf_counter() - started) * 1000, 1),
                    "download_url": detail.get("download_url"),
                }
    finally:
        if seeded:
            removed = clear_bench_rows()
            print(f"已清除 {removed} 行合成审计")

    payload = {"environment": settings.environment, "results": results, "export": export_result}
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")

    failed = [item for item in results if not item["ok"]]
    if export_result is not None and not export_result["ok"]:
        failed.append(export_result)
    if failed:
        names = ", ".join(
            f"{item['name']}={item.get('p95_ms', item.get('elapsed_ms'))}ms" for item in failed
        )
        print(f"未达标：{names}", file=sys.stderr)
        return 1
    median = statistics.median([item["p95_ms"] for item in results])
    print(f"全部达标（p95 中位数 {median:.1f}ms）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
