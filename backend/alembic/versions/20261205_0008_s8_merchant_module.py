"""商户门店模块：merchant_stores / merchant_agents（spec 003 §5）。

Revision ID: 20261205_0008
Revises: 20261205_0007
Create Date: 2026-12-05
"""

from collections.abc import Iterator

import sqlalchemy as sa

from alembic import op

revision = "20261205_0008"
down_revision = "20261205_0007"
branch_labels = None
depends_on = None


# spec 003 §7 additive 默认权限：既有内置角色在 0003 已落库，新增键需回填一次。
# 这里只 INSERT 本模块新增的键，不删除/改动既有授权；downgrade 同步撤销这些键。
_ROLE_GRANTS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("operations", ("merchant.store.export", "merchant.agent.export")),
    (
        "finance",
        (
            "merchant.store.view",
            "merchant.store.export",
            "merchant.agent.view",
            "merchant.agent.export",
        ),
    ),
    (
        "sales",
        (
            "merchant.store.create",
            "merchant.store.update",
            "merchant.store.delete",
            "merchant.store.export",
            "merchant.agent.view",
            "merchant.agent.create",
            "merchant.agent.update",
            "merchant.agent.delete",
            "merchant.agent.export",
        ),
    ),
)


def _grant_role_permissions() -> None:
    connection = op.get_bind()
    if not sa.inspect(connection).has_table("role_permissions"):
        return
    for code, keys in _ROLE_GRANTS:
        role_id = connection.scalar(
            sa.text("SELECT id FROM roles WHERE code = :code"), {"code": code}
        )
        if role_id is None:
            continue
        for key in keys:
            connection.execute(
                sa.text(
                    "INSERT INTO role_permissions (role_id, permission_key) "
                    "VALUES (:role_id, :key) ON CONFLICT DO NOTHING"
                ),
                {"role_id": role_id, "key": key},
            )


def _index_names(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {index["name"] for index in inspector.get_indexes(table_name)}


def _create_indexes(table_name: str, statements: Iterator[tuple[str, list[str], bool]]) -> None:
    existing = _index_names(table_name)
    for name, columns, unique in statements:
        if name in existing:
            continue
        op.create_index(name, table_name, columns, unique=unique)


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    if not inspector.has_table("merchant_stores"):
        op.create_table(
            "merchant_stores",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("owner_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=30), nullable=False),
            sa.Column("company", sa.String(length=100), nullable=True),
            sa.Column("district", sa.String(length=20), nullable=True),
            sa.Column("area", sa.String(length=30), nullable=True),
            sa.Column("address", sa.String(length=200), nullable=True),
            sa.Column("invoice_title", sa.String(length=100), nullable=True),
            sa.Column(
                "status", sa.String(length=16), server_default=sa.text("'active'"), nullable=False
            ),
            sa.Column("remark", sa.String(length=500), nullable=True),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("updated_by", sa.Integer(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.CheckConstraint(
                "char_length(name) BETWEEN 1 AND 30", name="ck_merchant_stores_name_len"
            ),
            sa.CheckConstraint(
                "status IN ('active', 'disabled')", name="ck_merchant_stores_status"
            ),
            sa.PrimaryKeyConstraint("id", name="pk_merchant_stores"),
        )

    if not inspector.has_table("merchant_agents"):
        op.create_table(
            "merchant_agents",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("store_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=20), nullable=False),
            sa.Column("phone", sa.String(length=20), nullable=True),
            sa.Column(
                "status", sa.String(length=16), server_default=sa.text("'active'"), nullable=False
            ),
            sa.Column("remark", sa.String(length=500), nullable=True),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("updated_by", sa.Integer(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.CheckConstraint(
                "char_length(name) BETWEEN 2 AND 20", name="ck_merchant_agents_name_len"
            ),
            sa.CheckConstraint(
                "status IN ('active', 'disabled')", name="ck_merchant_agents_status"
            ),
            sa.CheckConstraint(
                "phone IS NULL OR phone ~ '^1[3-9][0-9]{9}$'",
                name="ck_merchant_agents_phone_format",
            ),
            sa.PrimaryKeyConstraint("id", name="pk_merchant_agents"),
        )

    if inspector.has_table("merchant_stores"):
        _create_indexes(
            "merchant_stores",
            iter(
                [
                    ("ix_merchant_stores_owner", ["owner_id"], False),
                    ("ix_merchant_stores_owner_status", ["owner_id", "status"], False),
                    ("ix_merchant_stores_district", ["district"], False),
                ]
            ),
        )

    if inspector.has_table("merchant_agents"):
        _create_indexes(
            "merchant_agents",
            iter(
                [
                    ("ix_merchant_agents_store", ["store_id"], False),
                    ("ix_merchant_agents_store_status", ["store_id", "status"], False),
                    ("ix_merchant_agents_phone", ["phone"], False),
                ]
            ),
        )

    _grant_role_permissions()


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    connection = op.get_bind()
    if sa.inspect(connection).has_table("role_permissions"):
        for code, keys in _ROLE_GRANTS:
            role_id = connection.scalar(
                sa.text("SELECT id FROM roles WHERE code = :code"), {"code": code}
            )
            if role_id is None:
                continue
            connection.execute(
                sa.text(
                    "DELETE FROM role_permissions WHERE role_id = :role_id "
                    "AND permission_key = ANY(:keys)"
                ),
                {"role_id": role_id, "keys": list(keys)},
            )

    for table_name in ("merchant_agents", "merchant_stores"):
        if inspector.has_table(table_name):
            op.drop_table(table_name)
