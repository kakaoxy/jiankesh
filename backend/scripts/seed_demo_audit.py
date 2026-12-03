"""演示操作日志种子脚本（05-操作日志.md §9）。

幂等生成 248 条假审计记录：覆盖 7 个模块 / 21 个动作 / 32 条敏感 / 12 条失败，
全部落在「近 7 天」（日志页默认筛选窗口），末页（第 28 页）恰好 5 条。姓名、账号、
IP 全为假数据，禁止换成真实客户信息（AGENTS.md C2）。

仅 `environment=local/development` 可执行，避免演示数据进入生产库。

用法（工作目录 backend/，两种写法等价）：
    ./.venv/bin/python scripts/seed_demo_audit.py
    ./.venv/bin/python -m scripts.seed_demo_audit
"""

import sys
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.audit_actions import AUDIT_ACTIONS
from app.core.config import settings
from app.core.db import SessionLocal
from app.models import AuditLog, User
from app.services.audit.common import SHANGHAI

DEMO_MARK = "[DEMO]"
TOTAL_ROWS = 248
TODAY_ROWS = 48
YESTERDAY_ROWS = 30
# 昨天再往前铺 5 天 → 合计「近 7 天」，与日志页默认筛选窗口一致。
PAST_DAYS = 5
SENSITIVE_TOTAL = 32
FAILED_TOTAL = 12

# 假人名（docs/Base 演示口径），禁止替换为真实客户。
DEMO_ACTORS: list[tuple[str, str]] = [
    ("陈知行", "chenzx"),
    ("林小满", "linxm"),
    ("周雅", "zhouya"),
    ("沈嘉禾", "shenjh"),
    ("顾清和", "guqh"),
    ("陆思远", "lusy"),
]

OBJECTS: dict[str, tuple[str, list[str]]] = {
    "用户管理": (
        "user",
        ["韩沐阳（hanmy）", "苏念安（suna）", "程亦舟（chengyz）", "白清越（baiqy）"],
    ),
    "角色权限": ("role", ["跟单人（运营）", "财务专员", "销售主管", "只读审计"]),
    "按揭订单": ("order", ["JK2026120006", "JK2026120018", "JK2026120031", "JK2026120044"]),
    "财务订单": (
        "payment_batch",
        ["回款批量导入（68 条）", "回款批量导入（31 条）", "对账单 2026-11"],
    ),
    "系统管理": ("account", ["admin", "auditor", "ops01", "finance02"]),
    "报单预约": ("appointment", ["城南支行合作门店 · 预约单", "高新支行 · 预约单"]),
    "基础数据": ("bank_policy", ["工商银行 2026 年 12 月政策", "建设银行首套利率政策"]),
}

DETAILS: dict[str, list[str]] = {
    "auth.login": ["登录成功", "登录成功（记住设备）"],
    "auth.login_failed": ["密码错误", "账号已锁定", "账号已停用"],
    "auth.change_password": ["修改密码并重新登录"],
    "user.create": ["创建用户并分配跟单人角色", "创建用户并分配财务角色"],
    "user.update": ["更新手机号与备注", "更新归属部门"],
    "user.role.update": ["调整角色为运营主管", "调整角色为财务专员"],
    "user.disable": ["停用账号", "停用账号（离职）"],
    "user.enable": ["启用账号", "启用账号（返聘）"],
    "user.reset_password": ["重置密码并要求首次登录改密"],
    "user.export": ["导出用户名单 36 行"],
    "role.create": ["创建角色并勾选 6 项功能权限"],
    "role.update": ["更新角色描述与数据范围"],
    "role.permission.update": ["新增导出权限", "移除删除权限"],
    "role.delete": ["删除自定义角色"],
    "role.member.remove": ["移除角色成员"],
    "audit.export": ["导出操作日志 248 行（近 7 天）"],
    "order.progress.update": ["进度更新至银行放款", "进度更新至面签"],
    "finance.payment.import": ["导入 68 条回款", "导入 31 条回款"],
    "finance.statement.export": ["导出对账单 2026-11"],
    "appointment.submit": ["提交报单", "提交报单（补充材料）"],
    "bank.policy.update": ["修改首套利率政策", "修改二套首付比例"],
}

FAILURE_REASONS = ["密码错误", "账号已锁定", "账号已停用", "数据校验失败", "对象不存在"]

SENSITIVE_CODES = [code for code, meta in AUDIT_ACTIONS.items() if meta.sensitive]
NON_SENSITIVE_CODES = [code for code, meta in AUDIT_ACTIONS.items() if not meta.sensitive]
ALL_CODES = list(AUDIT_ACTIONS)


def _spread(start: datetime, end: datetime, count: int) -> list[datetime]:
    """在 [start, end] 内均匀取 count 个时刻（含端点，count=1 时取 start）。"""
    if count <= 0:
        return []
    if count == 1:
        return [start]
    step = (end - start) / (count - 1)
    return [start + step * index for index in range(count)]


def _build_times(now: datetime) -> list[datetime]:
    """248 个时刻，按时间倒序（与列表排序一致）。

    全部落在「近 7 天」（今天 + 前 6 天）：日志页默认筛选就是近 7 天，248 条 = 28 页、
    末页 5 条是画板与规格（05-操作日志.md §3.1）的硬口径，铺到 30 天会让默认视图只剩
    一部分记录、页数与末页条数全部对不上。
    """
    today_start = now.astimezone(SHANGHAI).replace(hour=0, minute=0, second=0, microsecond=0)
    times: list[datetime] = []
    # 今天：00:00 到 now（刚过零点时退化为 +1 分钟），保证不出现未来时间。
    today_end = max(now, today_start + timedelta(minutes=1))
    times.extend(_spread(today_start, today_end, TODAY_ROWS))
    # 昨天：09:00-20:00。
    times.extend(
        _spread(
            today_start - timedelta(days=1) + timedelta(hours=9),
            today_start - timedelta(days=1) + timedelta(hours=20),
            YESTERDAY_ROWS,
        )
    )
    remaining = TOTAL_ROWS - TODAY_ROWS - YESTERDAY_ROWS
    per_day = remaining // PAST_DAYS
    extra = remaining % PAST_DAYS
    for offset in range(2, 2 + PAST_DAYS):
        day_start = today_start - timedelta(days=offset)
        count = per_day + (1 if offset - 2 < extra else 0)
        times.extend(
            _spread(
                day_start + timedelta(hours=9),
                day_start + timedelta(hours=20),
                count,
            )
        )
    return sorted(times, reverse=True)


def _flag_indices(block_sizes: list[int]) -> tuple[set[int], set[int]]:
    """精确分配 32 条敏感、12 条失败，全部落在近 7 天（默认筛选窗口内）。

    今天固定 2 条失败（统计卡 `failed_today=2`），其余 10 条失败与 32 条敏感分摊到
    7 个日块；敏感与失败互斥，冲突位让给失败后从空位补齐敏感。
    """
    offsets: list[int] = []
    cursor = 0
    for size in block_sizes:
        offsets.append(cursor)
        cursor += size

    failed: set[int] = {offsets[0] + 11, offsets[0] + 29}
    other_blocks = len(block_sizes) - 1
    per_block = (FAILED_TOTAL - 2) // other_blocks
    extra = (FAILED_TOTAL - 2) % other_blocks
    for block in range(1, len(block_sizes)):
        take = per_block + (1 if block - 1 < extra else 0)
        base, size = offsets[block], block_sizes[block]
        failed.update(base + (index * size) // take for index in range(take))

    sensitive: set[int] = set()
    for block, take in ((0, 6), (1, 8)):
        base, size = offsets[block], block_sizes[block]
        sensitive.update(base + (index * size) // take for index in range(take))
    remaining = SENSITIVE_TOTAL - len(sensitive)
    for block in range(2, len(block_sizes)):
        if remaining <= 0:
            break
        base, size = offsets[block], block_sizes[block]
        take = min(4, remaining)
        sensitive.update(base + (index * size) // take for index in range(take))
        remaining -= take

    # 敏感与失败互斥：冲突的位置让给失败，再从近 7 天空位补齐敏感。
    sensitive -= failed
    free = [
        index
        for block in range(len(block_sizes))
        for index in range(offsets[block], offsets[block] + block_sizes[block])
        if index not in sensitive and index not in failed
    ]
    sensitive.update(free[: SENSITIVE_TOTAL - len(sensitive)])
    return sensitive, failed


def _block_sizes() -> list[int]:
    remaining = TOTAL_ROWS - TODAY_ROWS - YESTERDAY_ROWS
    per_day = remaining // PAST_DAYS
    extra = remaining % PAST_DAYS
    return [TODAY_ROWS, YESTERDAY_ROWS] + [
        per_day + (1 if index < extra else 0) for index in range(PAST_DAYS)
    ]


def _build_rows(now: datetime, actor_ids: list[int]) -> list[dict[str, object]]:
    times = _build_times(now)
    sensitive_indices, failed_indices = _flag_indices(_block_sizes())
    rows: list[dict[str, object]] = []
    for index, occurred_at in enumerate(times):
        if index in sensitive_indices:
            code = SENSITIVE_CODES[index % len(SENSITIVE_CODES)]
        else:
            code = NON_SENSITIVE_CODES[index % len(NON_SENSITIVE_CODES)]
        meta = AUDIT_ACTIONS[code]
        module = meta.module
        object_type, names = OBJECTS[module]
        actor_index = index % (len(DEMO_ACTORS) + 1)
        if actor_index == len(DEMO_ACTORS):
            actor_name, actor_id = None, None  # 系统动作（登录失败等）
        else:
            actor_name = DEMO_ACTORS[actor_index][0]
            actor_id = actor_ids[actor_index]
        failed = index in failed_indices
        details = DETAILS[code]
        summary = details[index % len(details)]
        if failed:
            summary = f"{summary}（失败）"
        rows.append(
            {
                "occurred_at": occurred_at.astimezone(UTC),
                "actor_id": actor_id,
                "actor_name": actor_name,
                "module": module,
                "action": meta.label,
                "action_code": code,
                "sensitive": meta.sensitive,
                "object_type": object_type,
                "object_id": str(1000 + index),
                "object_name": names[index % len(names)],
                "ip": f"10.20.14.{index % 200 + 1}",
                "user_agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) DemoAgent/1.0",
                "result": "failure" if failed else "success",
                "failure_reason": FAILURE_REASONS[index % len(FAILURE_REASONS)] if failed else None,
                "detail_summary": f"{DEMO_MARK} {summary}",
                "request_id": f"req_demo_{uuid.uuid4().hex[:8]}",
                "before_json": None,
                "after_json": None,
            }
        )
    _ensure_action_coverage(rows, times, sensitive_indices, failed_indices)
    return rows


def _ensure_action_coverage(
    rows: list[dict[str, object]],
    times: list[datetime],
    sensitive_indices: set[int],
    failed_indices: set[int],
) -> None:
    """保证 21 个动作与 7 个模块都出现（敏感/失败覆盖优先，不覆盖它们的行）。"""
    present = {str(row["action_code"]) for row in rows}
    missing = [code for code in ALL_CODES if code not in present]
    if not missing:
        return
    free = [
        index
        for index in range(len(times))
        if index not in sensitive_indices and index not in failed_indices
    ]
    for code in missing:
        index = free.pop()
        meta = AUDIT_ACTIONS[code]
        row = rows[index]
        row.update(
            {
                "module": meta.module,
                "action": meta.label,
                "action_code": code,
                "sensitive": meta.sensitive,
                "object_type": OBJECTS[meta.module][0],
                "object_name": OBJECTS[meta.module][1][index % len(OBJECTS[meta.module][1])],
                "detail_summary": f"{DEMO_MARK} {DETAILS[code][0]}",
            }
        )


def seed_demo_audit(db: Session) -> str:
    if settings.environment not in {"development", "local"}:
        raise SystemExit("seed_demo_audit 仅允许在开发环境执行（environment=local/development）")

    actor_ids = [
        user_id
        for user_id in db.scalars(select(User.id).order_by(User.id).limit(len(DEMO_ACTORS))).all()
    ]
    if len(actor_ids) < len(DEMO_ACTORS):
        raise SystemExit("演示用户不足，请先执行 scripts/seed_demo_users.py")
    actor_ids += [actor_ids[-1]] * (len(DEMO_ACTORS) - len(actor_ids))

    deleted = db.execute(delete(AuditLog).where(AuditLog.detail_summary.startswith(DEMO_MARK)))
    rows = _build_rows(datetime.now(UTC), actor_ids)
    db.add_all([AuditLog(**row) for row in rows])
    db.commit()
    total = db.scalar(select(func.count()).select_from(AuditLog)) or 0
    return (
        f"演示操作日志就绪：删除旧数据 {deleted.rowcount or 0} 条，写入 {len(rows)} 条，"
        f"审计日志总数 {total}"
    )


def main() -> None:
    with SessionLocal() as db:
        print(seed_demo_audit(db))


if __name__ == "__main__":
    sys.exit(main())
