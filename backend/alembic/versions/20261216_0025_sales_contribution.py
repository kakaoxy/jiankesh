"""销售人分配（046）：第二销售人、贡献比例与绩效锁定时间。

Revision ID: 20261216_0025
Revises: 20261214_0024
Create Date: 2026-12-16

幂等：ADD COLUMN IF NOT EXISTS / IF NOT EXISTS 约束与索引 / ON CONFLICT 权限回填。
既有订单不回填，视为仅报单人 100%；锁定时间由后续绩效月度锁定写入。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261216_0025"
down_revision: str | None = "20261214_0024"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE mortgage_orders
            ADD COLUMN IF NOT EXISTS secondary_sales_id INTEGER,
            ADD COLUMN IF NOT EXISTS secondary_sales_name VARCHAR(20),
            ADD COLUMN IF NOT EXISTS secondary_sales_contribution_percent NUMERIC(5, 2),
            ADD COLUMN IF NOT EXISTS sales_contribution_locked_at TIMESTAMP WITH TIME ZONE
        """
    )
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'secondary_sales_pair'
                  AND conrelid = 'mortgage_orders'::regclass
            ) THEN
                ALTER TABLE mortgage_orders ADD CONSTRAINT secondary_sales_pair CHECK (
                    (secondary_sales_id IS NULL
                     AND secondary_sales_name IS NULL
                     AND secondary_sales_contribution_percent IS NULL)
                    OR
                    (secondary_sales_id IS NOT NULL
                     AND secondary_sales_name IS NOT NULL
                     AND secondary_sales_contribution_percent IS NOT NULL)
                );
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'secondary_sales_contribution_percent'
                  AND conrelid = 'mortgage_orders'::regclass
            ) THEN
                ALTER TABLE mortgage_orders ADD CONSTRAINT
                    secondary_sales_contribution_percent CHECK (
                        secondary_sales_contribution_percent IS NULL
                        OR (secondary_sales_contribution_percent > 0
                            AND secondary_sales_contribution_percent < 100)
                    );
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'secondary_sales_not_primary'
                  AND conrelid = 'mortgage_orders'::regclass
            ) THEN
                ALTER TABLE mortgage_orders ADD CONSTRAINT secondary_sales_not_primary CHECK (
                    secondary_sales_id IS NULL
                    OR sales_id IS NULL
                    OR secondary_sales_id <> sales_id
                );
            END IF;
        END $$;
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_mortgage_orders_secondary_sales "
        "ON mortgage_orders (secondary_sales_id)"
    )
    # 已有财务与管理员内置角色补授权；角色管理页把管理员视为拥有全部可授予项，
    # 登录权限仍取 role_permissions，因此管理员也必须显式回填，其他角色不默认授予。
    op.execute(
        """
        INSERT INTO role_permissions (role_id, permission_key)
        SELECT id, 'order.sales_allocation.update'
        FROM roles
        WHERE code IN ('finance', 'admin')
        ON CONFLICT DO NOTHING
        """
    )


def downgrade() -> None:
    op.execute(
        "DELETE FROM role_permissions WHERE permission_key = 'order.sales_allocation.update'"
    )
    op.execute("DROP INDEX IF EXISTS ix_mortgage_orders_secondary_sales")
    op.execute("ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS secondary_sales_pair")
    op.execute(
        "ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS secondary_sales_contribution_percent"
    )
    op.execute("ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS secondary_sales_not_primary")
    op.execute(
        """
        ALTER TABLE mortgage_orders
            DROP COLUMN IF EXISTS secondary_sales_id,
            DROP COLUMN IF EXISTS secondary_sales_name,
            DROP COLUMN IF EXISTS secondary_sales_contribution_percent,
            DROP COLUMN IF EXISTS sales_contribution_locked_at
        """
    )
