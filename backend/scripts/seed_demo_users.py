"""演示用户种子脚本（03-用户管理.md §8）。

幂等生成 36 个假用户：画板 `Users.dc.html` 的 9 行 + 27 条补充，部门/角色分布与统计口径一致。
仅 `environment=development` 可执行，避免演示数据进入生产库。

用法：
    ./.venv/bin/python scripts/seed_demo_users.py
"""

import sys
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models import Department, Role, User, UserRole

DEMO_PASSWORD = "Demo@12345"

# 画板 9 行（designs/user-permission/project/Users.dc.html）。
BOARD_USERS: list[tuple[str, str, str, list[str], str, str, int | None]] = [
    ("陈知行", "chenzx", "13800002046", ["admin"], "运营中心", "active", 0),
    ("林晚晴", "linwq", "13900007810", ["operations"], "运营中心", "active", 0),
    ("周予安", "zhouya", "13600005521", ["finance"], "财务部", "active", 0),
    ("沈嘉禾", "shenjh", "15800003307", ["sales"], "销售中心", "active", 1),
    ("许文澜", "xuwl", "13700009042", ["sales"], "销售中心", "disabled", 5),
    ("顾清和", "guqh", "13500006619", ["operations", "finance"], "运营中心", "active", 1),
    ("陆时雨", "lusy", "18600002275", ["sales"], "销售中心", "pending", None),
    ("宋知远", "songzy", "15000008430", ["operations"], "运营中心", "active", 3),
    ("韩沐阳", "hanmy", "13300007088", ["finance"], "财务部", "active", 4),
]

EXTRA_SEEDS: list[tuple[str, list[str], str, str, int | None]] = [
    ("苏念安", ["sales"], "销售中心", "active", 0),
    ("程亦舟", ["sales"], "销售中心", "active", 1),
    ("白清越", ["operations"], "运营中心", "active", 2),
    ("江晚舟", ["finance"], "财务部", "active", 0),
    ("叶知秋", ["sales"], "销售中心", "active", 12),
    ("温以宁", ["operations"], "运营中心", "active", 0),
    ("孟星野", ["finance"], "财务部", "active", 1),
    ("何书言", ["sales"], "销售中心", "active", 3),
    ("夏至清", ["sales"], "销售中心", "active", 2),
    ("秦望舒", ["operations"], "运营中心", "active", 0),
    ("方既明", ["finance"], "财务部", "active", 3),
    ("柳如是", ["sales"], "销售中心", "active", 0),
    ("裴云舟", ["operations"], "运营中心", "disabled", 20),
    ("文景和", ["finance"], "财务部", "active", 1),
    ("邵清川", ["sales"], "销售中心", "active", 0),
    ("简知微", ["sales"], "销售中心", "active", 2),
    ("涂山月", ["operations"], "运营中心", "active", 4),
    ("路明非", ["finance"], "财务部", "active", 0),
    ("岑寂川", ["sales"], "销售中心", "active", 1),
    ("顾南枝", ["operations"], "运营中心", "active", 0),
    ("谢云深", ["finance"], "财务部", "disabled", 9),
    ("俞朝雨", ["sales"], "销售中心", "active", 2),
    ("闻人镜", ["operations"], "运营中心", "active", 0),
    ("单于野", ["sales"], "销售中心", "active", 1),
    ("赫连澈", ["finance"], "财务部", "active", 2),
    ("南宫珏", ["sales"], "销售中心", "active", 0),
    ("晏清和", ["sales"], "销售中心", "active", 1),
]

PHONE_PREFIXES = ("133", "135", "136", "137", "138", "139", "150", "158", "186", "188")


def _build_rows() -> list[tuple[str, str, str, list[str], str, str, int | None]]:
    rows = list(BOARD_USERS)
    for index, (name, roles, department, status, days_ago) in enumerate(EXTRA_SEEDS, start=10):
        account = f"demo{index:02d}"
        phone = f"{PHONE_PREFIXES[index % len(PHONE_PREFIXES)]}0000{index:04d}"[:11]
        rows.append((name, account, phone, roles, department, status, days_ago))
    return rows


def _last_login(days_ago: int | None) -> datetime | None:
    if days_ago is None:
        return None
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    return now - timedelta(days=days_ago, hours=2)


def seed_demo_users(db: Session) -> str:
    # 目的是禁止演示数据进入生产；本地开发环境名为 local，同样放行。
    if settings.environment not in {"development", "local"}:
        raise SystemExit("seed_demo_users 仅允许在开发环境执行（environment=local/development）")

    departments = {row.name: row for row in db.scalars(select(Department)).all()}
    roles = {row.code: row for row in db.scalars(select(Role)).all()}
    missing = {"运营中心", "财务部", "销售中心"} - departments.keys()
    if missing:
        raise SystemExit(f"缺少部门种子数据 {sorted(missing)}，请先执行 alembic upgrade head")

    created = 0
    updated = 0
    password_hash = hash_password(DEMO_PASSWORD)
    for name, account, phone, role_codes, department, status, days_ago in _build_rows():
        user = db.scalar(select(User).where(User.account == account))
        if user is None:
            user = User(
                name=name,
                account=account,
                phone=phone,
                password_hash=password_hash,
                department_id=departments[department].id,
                status=status,
                must_change_password=False,
                last_login_at=_last_login(days_ago),
                remark=f"{department} · 演示账号",
            )
            db.add(user)
            db.flush()
            created += 1
        else:
            user.name = name
            user.phone = phone
            user.department_id = departments[department].id
            user.status = status
            user.last_login_at = _last_login(days_ago)
            user.must_change_password = False
            updated += 1

        existing = set(
            db.scalars(select(UserRole.role_id).where(UserRole.user_id == user.id)).all()
        )
        for code in role_codes:
            role = roles.get(code)
            if role is None:
                raise SystemExit(f"缺少角色种子数据 {code}")
            if role.id not in existing:
                db.add(UserRole(user_id=user.id, role_id=role.id))

    db.commit()
    total = db.scalar(select(func.count()).select_from(User)) or 0
    return f"演示用户就绪：新建 {created}，更新 {updated}，用户总数 {total}"


def main() -> None:
    with SessionLocal() as db:
        print(seed_demo_users(db))


if __name__ == "__main__":
    sys.exit(main())
