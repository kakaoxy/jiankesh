"""E2E 前置状态复位脚本（06-验收与发布.md §6.1）。

两类状态会被 E2E 反复改动，导致用例不可重复：

1. 「连续 5 次密码错误 → 锁定」每次产生 5 条 `auth_login_attempts`，累积到
   `AUTH_LOGIN_RATE_LIMIT`（默认 20）后，下一次登录先撞限流（42901）而不是锁定（42301）。
2. 「重置密码 → 一次性密码 → 强制改密」会改掉 `demo35` 的密码与 `must_change_password`。

另外 `main-flow.spec.ts` 每次运行都会新建一个 `e2e*` 账号（接口不提供删除用户，只能停用），
多次运行会污染演示数据（基线 36 人）。本脚本按账号前缀清理这些测试产物。

只允许在非 production 环境运行；只动上述两类账号与其登录尝试，不触碰其他业务数据。

用法：
    cd backend && ./.venv/bin/python scripts/reset_e2e_state.py
"""

import sys

from sqlalchemy import delete, select

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models import AuthLoginAttempt, AuthSession, User, UserRole

E2E_ACCOUNTS = ("demo35", "demo36")
DEMO_PASSWORD = "Demo@12345"
# main-flow.spec.ts 用 `e2e${Date.now().slice(-8)}` 生成账号，只可能命中此前缀。
E2E_CREATED_PREFIX = "e2e"


def main() -> int:
    if settings.environment == "production":
        print("拒绝执行：production 环境不允许复位 E2E 状态", file=sys.stderr)
        return 1

    with SessionLocal() as db:
        users = db.scalars(select(User).where(User.account.in_(E2E_ACCOUNTS))).all()
        found = {user.account for user in users}
        missing = set(E2E_ACCOUNTS) - found
        if missing:
            names = ", ".join(sorted(missing))
            print(f"缺少演示账号：{names}（先跑 scripts/seed_demo_users.py）", file=sys.stderr)
            return 1

        user_ids = [user.id for user in users]
        deleted = db.execute(
            delete(AuthLoginAttempt).where(AuthLoginAttempt.user_id.in_(user_ids))
        ).rowcount

        for user in users:
            user.locked_until = None
            user.must_change_password = False
            user.password_hash = hash_password(DEMO_PASSWORD)

        created_users = db.scalars(
            select(User).where(User.account.startswith(E2E_CREATED_PREFIX))
        ).all()
        created_ids = [user.id for user in created_users]
        if created_ids:
            db.execute(delete(UserRole).where(UserRole.user_id.in_(created_ids)))
            db.execute(delete(AuthSession).where(AuthSession.user_id.in_(created_ids)))
            db.execute(delete(AuthLoginAttempt).where(AuthLoginAttempt.user_id.in_(created_ids)))
            db.execute(delete(User).where(User.id.in_(created_ids)))
        db.commit()

    print(
        f"已复位 {len(user_ids)} 个账号（清除 {deleted} 条登录尝试），"
        f"清理 {len(created_ids)} 个 E2E 新建账号"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
