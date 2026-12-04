"""冻结演示数据基线（06-验收与发布.md §3.1 / §6.1 前置步骤）。

视觉与性能验收都依赖一组确定的数字（36 用户 / 248 条审计 / 4 内置角色）。E2E 与手工
走查会不断写入真实操作日志、新建 `e2e*` 账号，导致「共 N 条记录」与画板对不上。
本脚本把开发库恢复到基线，供验收与截图前执行：

1. 删除 `account` 以 `e2e` 开头的测试账号（连带会话/角色/登录尝试）；
2. 删除所有非 `[DEMO]` 审计日志（本地调试产生的真实操作记录）；
3. 清空登录失败计数与锁定状态（手工测限流会把演示账号锁住，锁定状态无业务价值）；
4. 把 4 个内置角色恢复为工程基线的权限项数与数据范围（E2E/手工改权限会留下漂移）；
5. 重跑 `seed_demo_users` 与 `seed_demo_audit`（两者本身幂等）。

只允许在 local/development 执行；生产库禁止运行。

用法（工作目录 backend/）：
    ./.venv/bin/python -m scripts.freeze_demo_baseline
"""

import sys

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.business_permissions import (
    APPLICABLE_KEYS,
    FINANCE_DEFAULTS,
    OPERATIONS_DEFAULTS,
    SALES_DEFAULTS,
)
from app.core.config import settings
from app.core.db import SessionLocal
from app.models import (
    AuditLog,
    AuthLoginAttempt,
    AuthSession,
    Role,
    RolePermission,
    User,
    UserRole,
)
from scripts.seed_demo_audit import DEMO_MARK, seed_demo_audit
from scripts.seed_demo_users import _build_rows, seed_demo_users

E2E_PREFIX = "e2e"
BASELINE_USERS = 36
BASELINE_AUDIT = 248

# 内置角色基线：与 alembic 20261203_0001 的 data_scope、20261203_0003 的权限种子一致。
BUILTIN_ROLE_BASELINE: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("admin", "all", APPLICABLE_KEYS),
    ("operations", "all_orders", OPERATIONS_DEFAULTS),
    ("finance", "finance", FINANCE_DEFAULTS),
    ("sales", "self_store", SALES_DEFAULTS),
)


def reset_builtin_roles(db: Session) -> str:
    """删除内置角色的业务权限后按基线重灌，并复位 data_scope（system.* 权限不触碰）。"""
    for code, data_scope, keys in BUILTIN_ROLE_BASELINE:
        role = db.scalar(select(Role).where(Role.code == code, Role.is_builtin.is_(True)))
        if role is None:
            raise SystemExit(f"内置角色 {code} 不存在，拒绝冻结基线")
        db.execute(
            delete(RolePermission).where(
                RolePermission.role_id == role.id,
                RolePermission.permission_key.in_(APPLICABLE_KEYS),
            )
        )
        db.add_all([RolePermission(role_id=role.id, permission_key=key) for key in keys])
        role.data_scope = data_scope
    db.commit()

    counts: list[str] = []
    for code, _, keys in BUILTIN_ROLE_BASELINE:
        role = db.scalar(select(Role).where(Role.code == code, Role.is_builtin.is_(True)))
        granted = (
            db.scalar(
                select(func.count())
                .select_from(RolePermission)
                .where(
                    RolePermission.role_id == role.id,
                    RolePermission.permission_key.in_(APPLICABLE_KEYS),
                )
            )
            or 0
        )
        if granted != len(keys):
            raise SystemExit(f"内置角色 {code} 权限数 {granted}（期望 {len(keys)}），基线复位失败")
        counts.append(f"{code} {granted}")
    return "内置角色权限 " + "、".join(counts)


def freeze(db: Session) -> str:
    e2e_ids = list(db.scalars(select(User.id).where(User.account.startswith(E2E_PREFIX))).all())
    if e2e_ids:
        db.execute(delete(UserRole).where(UserRole.user_id.in_(e2e_ids)))
        db.execute(delete(AuthSession).where(AuthSession.user_id.in_(e2e_ids)))
        db.execute(delete(AuthLoginAttempt).where(AuthLoginAttempt.user_id.in_(e2e_ids)))
        db.execute(delete(User).where(User.id.in_(e2e_ids)))

    removed = db.execute(delete(AuditLog).where(~AuditLog.detail_summary.startswith(DEMO_MARK)))
    attempts = db.execute(delete(AuthLoginAttempt)).rowcount or 0
    db.execute(update(User).values(locked_until=None))
    db.commit()

    roles_msg = reset_builtin_roles(db)
    users_msg = seed_demo_users(db)
    audit_msg = seed_demo_audit(db)
    seeded_accounts = [row[1] for row in _build_rows()]

    users = db.scalar(select(func.count()).select_from(User)) or 0
    logs = db.scalar(select(func.count()).select_from(AuditLog)) or 0
    if users != BASELINE_USERS or logs != BASELINE_AUDIT:
        extras = sorted(
            db.scalars(select(User.account).where(User.account.notin_(seeded_accounts))).all()
        )
        raise SystemExit(
            f"基线不符：用户 {users}（期望 {BASELINE_USERS}）、"
            f"审计 {logs}（期望 {BASELINE_AUDIT}）；"
            f"存在非演示种子账号 {extras}，截图前请人工确认清理或调整基线"
        )
    return (
        f"删除 E2E 账号 {len(e2e_ids)} 个、非演示审计 {removed.rowcount or 0} 条、"
        f"登录尝试 {attempts} 条；{roles_msg}；"
        f"{users_msg}；{audit_msg}"
    )


def main() -> int:
    if settings.environment == "production":
        print("拒绝执行：production 环境不允许冻结演示基线", file=sys.stderr)
        return 1
    with SessionLocal() as db:
        print(freeze(db))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
