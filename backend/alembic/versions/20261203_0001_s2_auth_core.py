"""S2 用户与权限管理：认证相关表、索引与种子数据。

Revision ID: 20261203_0001
Revises:
Create Date: 2026-12-03
"""

import sqlalchemy as sa

from alembic import op
from app.core.permissions import ALL_SYSTEM_PERMISSION_KEYS

revision = "20261203_0001"
down_revision = None
branch_labels = None
depends_on = None

DEPARTMENTS: tuple[tuple[str, int], ...] = (
    ("运营中心", 1),
    ("财务部", 2),
    ("销售中心", 3),
    ("总经办", 4),
)

ROLES: tuple[tuple[str, str, str, str], ...] = (
    ("admin", "管理员", "全部数据", "all"),
    ("operations", "运营", "全部订单", "all_orders"),
    ("finance", "财务", "财务数据 + 必要订单", "finance"),
    ("sales", "销售", "本人及本人维护门店", "self_store"),
)


def _execute(statement: str) -> None:
    op.execute(statement)


def _create_tables() -> None:
    _execute(
        """
        CREATE TABLE IF NOT EXISTS departments (
            id SERIAL PRIMARY KEY,
            name VARCHAR(50) NOT NULL,
            parent_id INTEGER NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            enabled BOOLEAN NOT NULL DEFAULT true,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    _execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_departments_name ON departments (name)")
    _execute("CREATE INDEX IF NOT EXISTS ix_departments_parent_id ON departments (parent_id)")

    _execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            name VARCHAR(20) NOT NULL,
            account VARCHAR(32) NOT NULL,
            phone VARCHAR(20) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            department_id INTEGER NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'active',
            must_change_password BOOLEAN NOT NULL DEFAULT true,
            locked_until TIMESTAMPTZ NULL,
            last_login_at TIMESTAMPTZ NULL,
            remark VARCHAR(200) NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    _execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_account ON users (account)")
    _execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_phone ON users (phone)")
    _execute("CREATE INDEX IF NOT EXISTS ix_users_department_id ON users (department_id)")
    _execute("CREATE INDEX IF NOT EXISTS ix_users_status ON users (status)")

    _execute(
        """
        CREATE TABLE IF NOT EXISTS roles (
            id SERIAL PRIMARY KEY,
            code VARCHAR(32) NOT NULL,
            name VARCHAR(20) NOT NULL,
            description VARCHAR(100) NULL,
            is_builtin BOOLEAN NOT NULL DEFAULT false,
            data_scope VARCHAR(24) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_by INTEGER NULL
        )
        """
    )
    _execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_code ON roles (code)")

    _execute(
        """
        CREATE TABLE IF NOT EXISTS user_roles (
            user_id INTEGER NOT NULL,
            role_id INTEGER NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (user_id, role_id)
        )
        """
    )
    _execute("CREATE INDEX IF NOT EXISTS ix_user_roles_user_id ON user_roles (user_id)")
    _execute("CREATE INDEX IF NOT EXISTS ix_user_roles_role_id ON user_roles (role_id)")

    _execute(
        """
        CREATE TABLE IF NOT EXISTS role_permissions (
            role_id INTEGER NOT NULL,
            permission_key VARCHAR(64) NOT NULL,
            PRIMARY KEY (role_id, permission_key)
        )
        """
    )
    _execute("CREATE INDEX IF NOT EXISTS ix_role_permissions_role_id ON role_permissions (role_id)")
    _execute(
        "CREATE INDEX IF NOT EXISTS ix_role_permissions_permission_key "
        "ON role_permissions (permission_key)"
    )

    _execute(
        """
        CREATE TABLE IF NOT EXISTS sessions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            token_hash VARCHAR(64) NOT NULL,
            user_id INTEGER NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            ip VARCHAR(45) NULL,
            user_agent VARCHAR(255) NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            revoked_at TIMESTAMPTZ NULL
        )
        """
    )
    _execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_sessions_token_hash ON sessions (token_hash)")
    _execute("CREATE INDEX IF NOT EXISTS ix_sessions_user_id ON sessions (user_id)")
    _execute("CREATE INDEX IF NOT EXISTS ix_sessions_expires_at ON sessions (expires_at)")

    _execute(
        """
        CREATE TABLE IF NOT EXISTS audit_logs (
            id BIGSERIAL PRIMARY KEY,
            occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            actor_id INTEGER NULL,
            actor_name VARCHAR(20) NULL,
            module VARCHAR(32) NOT NULL,
            action VARCHAR(32) NOT NULL,
            action_code VARCHAR(64) NOT NULL,
            sensitive BOOLEAN NOT NULL DEFAULT false,
            object_type VARCHAR(32) NULL,
            object_id VARCHAR(64) NULL,
            object_name VARCHAR(100) NULL,
            ip VARCHAR(45) NOT NULL,
            user_agent VARCHAR(255) NULL,
            result VARCHAR(8) NOT NULL,
            failure_reason VARCHAR(100) NULL,
            detail_summary VARCHAR(255) NULL,
            request_id VARCHAR(64) NOT NULL,
            before_json JSONB NULL,
            after_json JSONB NULL
        )
        """
    )
    _execute(
        "CREATE INDEX IF NOT EXISTS ix_audit_logs_occurred_at ON audit_logs (occurred_at DESC)"
    )
    _execute("CREATE INDEX IF NOT EXISTS ix_audit_logs_action_code ON audit_logs (action_code)")
    _execute("CREATE INDEX IF NOT EXISTS ix_audit_logs_module ON audit_logs (module)")
    _execute("CREATE INDEX IF NOT EXISTS ix_audit_logs_actor_id ON audit_logs (actor_id)")
    _execute("CREATE INDEX IF NOT EXISTS ix_audit_logs_result ON audit_logs (result)")
    _execute(
        "CREATE INDEX IF NOT EXISTS ix_audit_logs_occurred_at_id "
        "ON audit_logs (occurred_at DESC, id DESC)"
    )

    _execute(
        """
        CREATE TABLE IF NOT EXISTS auth_login_attempts (
            id BIGSERIAL PRIMARY KEY,
            user_id INTEGER NULL,
            login_key_hash VARCHAR(64) NOT NULL,
            ip VARCHAR(45) NOT NULL,
            attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            success BOOLEAN NOT NULL DEFAULT false
        )
        """
    )
    _execute(
        "CREATE INDEX IF NOT EXISTS ix_auth_login_attempts_user_id_attempted_at "
        "ON auth_login_attempts (user_id, attempted_at)"
    )
    _execute(
        "CREATE INDEX IF NOT EXISTS ix_auth_login_attempts_ip_login_key_hash_attempted_at "
        "ON auth_login_attempts (ip, login_key_hash, attempted_at)"
    )


def _seed() -> None:
    connection = op.get_bind()

    for name, sort_order in DEPARTMENTS:
        connection.execute(
            sa.text(
                "INSERT INTO departments (name, sort_order) VALUES (:name, :sort_order) "
                "ON CONFLICT (name) DO NOTHING"
            ),
            {"name": name, "sort_order": sort_order},
        )

    for code, name, description, data_scope in ROLES:
        connection.execute(
            sa.text(
                "INSERT INTO roles (code, name, description, is_builtin, data_scope) "
                "VALUES (:code, :name, :description, true, :data_scope) "
                "ON CONFLICT (code) DO NOTHING"
            ),
            {"code": code, "name": name, "description": description, "data_scope": data_scope},
        )

    admin_role_id = connection.execute(
        sa.text("SELECT id FROM roles WHERE code = 'admin'")
    ).scalar_one()
    for permission_key in ALL_SYSTEM_PERMISSION_KEYS:
        connection.execute(
            sa.text(
                "INSERT INTO role_permissions (role_id, permission_key) "
                "VALUES (:role_id, :permission_key) ON CONFLICT DO NOTHING"
            ),
            {"role_id": admin_role_id, "permission_key": permission_key},
        )

    # 迁移只种角色/部门/权限；初始管理员由部署脚本 scripts/create_admin.py 创建，
    # 避免把密码写进迁移与仓库（02-登录与认证.md §6.4）。


def upgrade() -> None:
    _create_tables()
    _seed()


def downgrade() -> None:
    _execute("DROP TABLE IF EXISTS auth_login_attempts")
    _execute("DROP TABLE IF EXISTS audit_logs")
    _execute("DROP TABLE IF EXISTS sessions")
    _execute("DROP TABLE IF EXISTS role_permissions")
    _execute("DROP TABLE IF EXISTS user_roles")
    _execute("DROP TABLE IF EXISTS roles")
    _execute("DROP TABLE IF EXISTS users")
    _execute("DROP TABLE IF EXISTS departments")
