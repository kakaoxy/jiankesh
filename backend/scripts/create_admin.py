"""初始管理员部署脚本（02-登录与认证.md §6.4）。

账号、密码、姓名、手机号只从环境变量或未入库的 backend/.env 读取，仓库不保存密码。
脚本幂等：账号已存在时只补 `admin` 角色绑定，不覆盖密码与姓名。

用法：
    ./.venv/bin/python scripts/create_admin.py
    ./.venv/bin/python scripts/create_admin.py --reset-password   # 仅 environment=local
"""

import argparse
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.security import hash_password, validate_password
from app.models import Department, Role, User, UserRole

ADMIN_ROLE_CODE = "admin"


def _load_department(db: Session) -> Department:
    department = db.scalar(select(Department).order_by(Department.sort_order, Department.id))
    if department is None:
        raise SystemExit("缺少部门种子数据，请先执行 alembic upgrade head")
    return department


def _load_admin_role(db: Session) -> Role:
    role = db.scalar(select(Role).where(Role.code == ADMIN_ROLE_CODE))
    if role is None:
        raise SystemExit("缺少 admin 角色种子数据，请先执行 alembic upgrade head")
    return role


def _bind_admin_role(db: Session, user: User, role: Role) -> None:
    exists = db.scalar(
        select(UserRole).where(UserRole.user_id == user.id, UserRole.role_id == role.id)
    )
    if exists is None:
        db.add(UserRole(user_id=user.id, role_id=role.id))


def create_admin(db: Session, *, reset_password: bool) -> str:
    account = settings.initial_admin_account.strip()
    password = settings.initial_admin_password
    name = settings.initial_admin_name.strip() or account
    phone = settings.initial_admin_phone.strip()

    if not account:
        raise SystemExit("INITIAL_ADMIN_ACCOUNT 为空，无法创建初始管理员")
    if not phone:
        raise SystemExit("INITIAL_ADMIN_PHONE 为空，users.phone 为必填")

    role = _load_admin_role(db)
    user = db.scalar(select(User).where(User.account == account))

    if user is not None:
        _bind_admin_role(db, user, role)
        if not reset_password:
            db.commit()
            return f"账号 {account} 已存在，跳过创建（未覆盖密码）"
        if settings.environment != "local":
            raise SystemExit("--reset-password 仅允许在 environment=local 下使用")
        if not password:
            raise SystemExit("INITIAL_ADMIN_PASSWORD 为空，无法重置密码")
        user.password_hash = hash_password(password)
        user.must_change_password = True
        db.commit()
        return f"已重置账号 {account} 的密码，并置 must_change_password=true"

    if not password:
        raise SystemExit("INITIAL_ADMIN_PASSWORD 为空，无法创建初始管理员")
    problem = validate_password(password, account)
    if problem is not None:
        raise SystemExit(f"INITIAL_ADMIN_PASSWORD 不符合密码规则：{problem}")

    department = _load_department(db)
    user = User(
        name=name,
        account=account,
        phone=phone,
        password_hash=hash_password(password),
        department_id=department.id,
        status="active",
        must_change_password=True,
    )
    db.add(user)
    db.flush()
    _bind_admin_role(db, user, role)
    db.commit()
    return f"已创建初始管理员 {account}（status=active，绑定 admin 角色，首次登录强制改密）"


def main() -> None:
    parser = argparse.ArgumentParser(description="创建初始管理员账号")
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="重置已存在账号的密码（仅 environment=local）",
    )
    args = parser.parse_args()
    with SessionLocal() as db:
        message = create_admin(db, reset_password=args.reset_password)
    print(message)


if __name__ == "__main__":
    sys.exit(main())
