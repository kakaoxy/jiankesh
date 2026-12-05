"""按揭订单域建表（spec 007 §12.1）。

Revision ID: 20261205_0010
Revises: 20261205_0009
Create Date: 2026-12-05

幂等：建表前 `has_table`，建索引前 `has_index`，重复执行不报错。
逻辑外键只存 int，不建 FK 约束；金额 Numeric，时间 DateTime(timezone=True)。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "20261205_0010"
down_revision: str | None = "20261205_0009"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def _inspector() -> sa.Inspector:
    return sa.inspect(op.get_bind())


def _create_index(name: str, table: str, columns: list[str], *, unique: bool = False) -> None:
    if name not in {index["name"] for index in _inspector().get_indexes(table)}:
        op.create_index(name, table, columns, unique=unique)


def upgrade() -> None:
    """创建按揭订单域 6 张表及索引。"""
    inspector = _inspector()

    if not inspector.has_table("mortgage_orders"):
        op.create_table(
            "mortgage_orders",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("appointment_no", sa.String(length=20), nullable=False),
            sa.Column("order_no", sa.String(length=20), nullable=True),
            sa.Column(
                "stage", sa.String(length=16), nullable=False, server_default=sa.text("'dispatch'")
            ),
            sa.Column(
                "business_confirm",
                sa.String(length=16),
                nullable=False,
                server_default=sa.text("'pending'"),
            ),
            sa.Column("appointment_date", sa.Date(), nullable=False),
            sa.Column("appointment_time", sa.Time(), nullable=True),
            sa.Column("appointment_address", sa.String(length=200), nullable=True),
            sa.Column("customer_name", sa.String(length=50), nullable=True),
            sa.Column("customer_phone", sa.String(length=20), nullable=True),
            sa.Column("customer_id_card", sa.String(length=32), nullable=True),
            sa.Column("marriage", sa.String(length=8), nullable=True),
            sa.Column("work_type", sa.String(length=8), nullable=True),
            sa.Column("special_note", sa.String(length=500), nullable=True),
            sa.Column("store_id", sa.Integer(), nullable=True),
            sa.Column("store_name", sa.String(length=30), nullable=True),
            sa.Column("agent_id", sa.Integer(), nullable=True),
            sa.Column("agent_name", sa.String(length=20), nullable=True),
            sa.Column("sales_id", sa.Integer(), nullable=True),
            sa.Column("sales_name", sa.String(length=20), nullable=True),
            sa.Column("follow_up_id", sa.Integer(), nullable=True),
            sa.Column("follow_up_name", sa.String(length=20), nullable=True),
            sa.Column("receiver_id", sa.Integer(), nullable=True),
            sa.Column("receiver_name", sa.String(length=20), nullable=True),
            sa.Column("contact_name", sa.String(length=20), nullable=True),
            sa.Column("contact_phone", sa.String(length=20), nullable=True),
            sa.Column("contract_amount", sa.Numeric(precision=14, scale=2), nullable=True),
            sa.Column("loan_method", sa.String(length=8), nullable=True),
            sa.Column("loan_amount", sa.Numeric(precision=14, scale=2), nullable=True),
            sa.Column("loan_count", sa.String(length=8), nullable=True),
            sa.Column("multi_child", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("intention_bank_id", sa.Integer(), nullable=True),
            sa.Column("intention_bank_name", sa.String(length=100), nullable=True),
            sa.Column("intention_bank_short", sa.String(length=20), nullable=True),
            sa.Column("merchant_policy", sa.String(length=200), nullable=True),
            sa.Column("bank_branch_id", sa.Integer(), nullable=True),
            sa.Column("bank_branch_name", sa.String(length=50), nullable=True),
            sa.Column("bank_full_name", sa.String(length=200), nullable=True),
            sa.Column("bank_short_name", sa.String(length=20), nullable=True),
            sa.Column("bank_id", sa.Integer(), nullable=True),
            sa.Column("officer_id", sa.Integer(), nullable=True),
            sa.Column("officer_name", sa.String(length=20), nullable=True),
            sa.Column("officer_phone", sa.String(length=30), nullable=True),
            sa.Column("sales_policy", sa.String(length=200), nullable=True),
            sa.Column("policy_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
            sa.Column("supervision", sa.String(length=8), nullable=True),
            sa.Column("supervision_agency", sa.String(length=8), nullable=True),
            sa.Column("supervision_agency_name", sa.String(length=50), nullable=True),
            sa.Column("has_cost", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column(
                "cost_amount", sa.Numeric(precision=12, scale=2), nullable=False, server_default="0"
            ),
            sa.Column("cost_note", sa.String(length=200), nullable=True),
            sa.Column("sign_date", sa.Date(), nullable=True),
            sa.Column("sign_time", sa.Time(), nullable=True),
            sa.Column("sign_address", sa.String(length=200), nullable=True),
            sa.Column("approval_date", sa.Date(), nullable=True),
            sa.Column(
                "approval_result",
                sa.String(length=16),
                nullable=False,
                server_default=sa.text("'pending'"),
            ),
            sa.Column("approval_bank_branch_id", sa.Integer(), nullable=True),
            sa.Column("approval_bank_name", sa.String(length=50), nullable=True),
            sa.Column("approval_bank_short", sa.String(length=20), nullable=True),
            sa.Column("approval_amount", sa.Numeric(precision=14, scale=2), nullable=True),
            sa.Column("disbursement_condition", sa.String(length=16), nullable=True),
            sa.Column("approval_note", sa.String(length=500), nullable=True),
            sa.Column("business_confirm_reason", sa.String(length=500), nullable=True),
            sa.Column("business_confirmed_by", sa.Integer(), nullable=True),
            sa.Column("business_confirmed_by_name", sa.String(length=20), nullable=True),
            sa.Column("business_confirmed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("disbursement_date", sa.Date(), nullable=True),
            sa.Column("disbursement_amount", sa.Numeric(precision=14, scale=2), nullable=True),
            sa.Column("disbursement_note", sa.String(length=500), nullable=True),
            sa.Column("disbursed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("finance_order_no", sa.String(length=32), nullable=True),
            sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("cancel_reason", sa.String(length=200), nullable=True),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("created_by_name", sa.String(length=20), nullable=True),
            sa.Column("updated_by", sa.Integer(), nullable=True),
            sa.Column("updated_by_name", sa.String(length=20), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
            sa.UniqueConstraint("appointment_no", name="uq_mortgage_orders_appointment_no"),
            sa.UniqueConstraint("order_no", name="uq_mortgage_orders_order_no"),
            sa.CheckConstraint(
                "stage IN ('dispatch', 'sign', 'approval', 'disbursed', 'done', 'cancelled')",
                name="stage",
            ),
            sa.CheckConstraint(
                "business_confirm IN ('pending', 'confirmed', 'rejected')",
                name="business_confirm",
            ),
            sa.CheckConstraint(
                "approval_result IN ('pending', 'approved', 'rejected')",
                name="approval_result",
            ),
            sa.CheckConstraint(
                "loan_method IS NULL OR loan_method IN ('组合贷', '商贷', '公积金')",
                name="loan_method",
            ),
            sa.CheckConstraint(
                "loan_count IS NULL OR loan_count IN ('首套', '二套')",
                name="loan_count",
            ),
            sa.CheckConstraint(
                "marriage IS NULL OR marriage IN ('已婚', '未婚', '离异')",
                name="marriage",
            ),
            sa.CheckConstraint(
                "work_type IS NULL OR work_type IN ('上班族', '企业主', '灵活就业', '其他')",
                name="work_type",
            ),
            sa.CheckConstraint(
                "supervision IS NULL "
                "OR supervision IN ('暂不确定', '不监管', '纯监管', '带押过户')",
                name="supervision",
            ),
            sa.CheckConstraint(
                "supervision_agency IS NULL OR supervision_agency IN ('置业担保', '同策', '其他')",
                name="supervision_agency",
            ),
            sa.CheckConstraint(
                "disbursement_condition IS NULL "
                "OR disbursement_condition IN ('收件收据放款', '新产证放款')",
                name="disbursement_condition",
            ),
            sa.CheckConstraint(
                "contract_amount IS NULL OR contract_amount >= 0",
                name="contract_amount",
            ),
            sa.CheckConstraint(
                "loan_amount IS NULL OR loan_amount >= 0",
                name="loan_amount",
            ),
            sa.CheckConstraint("cost_amount >= 0", name="cost_amount"),
            sa.CheckConstraint(
                "(has_cost AND cost_amount > 0) OR (NOT has_cost AND cost_amount = 0)",
                name="cost_rule",
            ),
            sa.CheckConstraint(
                "approval_amount IS NULL OR approval_amount >= 0",
                name="approval_amount",
            ),
            sa.CheckConstraint(
                "disbursement_amount IS NULL OR disbursement_amount > 0",
                name="disbursement_amount",
            ),
        )

    if not inspector.has_table("order_number_sequences"):
        op.create_table(
            "order_number_sequences",
            sa.Column("year_month", sa.String(length=6), primary_key=True),
            sa.Column("last_seq", sa.Integer(), nullable=False, server_default="0"),
            sa.CheckConstraint("last_seq >= 0", name="last_seq"),
        )

    if not inspector.has_table("order_events"):
        op.create_table(
            "order_events",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("order_id", sa.Integer(), nullable=False),
            sa.Column("event_type", sa.String(length=32), nullable=False),
            sa.Column("title", sa.String(length=100), nullable=False),
            sa.Column("description", sa.String(length=500), nullable=True),
            sa.Column("actor_id", sa.Integer(), nullable=True),
            sa.Column("actor_name", sa.String(length=20), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
        )

    if not inspector.has_table("order_attachments"):
        op.create_table(
            "order_attachments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("order_id", sa.Integer(), nullable=False),
            sa.Column(
                "category", sa.String(length=16), nullable=False, server_default=sa.text("'other'")
            ),
            sa.Column("original_name", sa.String(length=255), nullable=False),
            sa.Column("stored_path", sa.String(length=500), nullable=False),
            sa.Column("content_type", sa.String(length=100), nullable=False),
            sa.Column("size_bytes", sa.Integer(), nullable=False),
            sa.Column("uploaded_by", sa.Integer(), nullable=True),
            sa.Column("uploaded_by_name", sa.String(length=20), nullable=True),
            sa.Column(
                "uploaded_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
            sa.CheckConstraint(
                "category IN ('id_card', 'property', 'credit', 'other')",
                name="category",
            ),
            sa.CheckConstraint("size_bytes > 0", name="size_bytes"),
        )

    if not inspector.has_table("order_reassignment_requests"):
        op.create_table(
            "order_reassignment_requests",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("order_id", sa.Integer(), nullable=False),
            sa.Column("from_branch_id", sa.Integer(), nullable=True),
            sa.Column("from_branch_name", sa.String(length=50), nullable=True),
            sa.Column("from_officer_id", sa.Integer(), nullable=True),
            sa.Column("from_officer_name", sa.String(length=20), nullable=True),
            sa.Column("to_branch_id", sa.Integer(), nullable=False),
            sa.Column("to_branch_name", sa.String(length=50), nullable=False),
            sa.Column("to_officer_id", sa.Integer(), nullable=False),
            sa.Column("to_officer_name", sa.String(length=20), nullable=False),
            sa.Column("reason", sa.String(length=500), nullable=False),
            sa.Column(
                "status",
                sa.String(length=16),
                nullable=False,
                server_default=sa.text("'pending'"),
            ),
            sa.Column("requested_by", sa.Integer(), nullable=True),
            sa.Column("requested_by_name", sa.String(length=20), nullable=True),
            sa.Column(
                "requested_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
            sa.Column("reviewed_by", sa.Integer(), nullable=True),
            sa.Column("reviewed_by_name", sa.String(length=20), nullable=True),
            sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("review_note", sa.String(length=500), nullable=True),
            sa.CheckConstraint(
                "status IN ('pending', 'approved', 'rejected')",
                name="status",
            ),
        )

    if not inspector.has_table("finance_orders"):
        op.create_table(
            "finance_orders",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("order_id", sa.Integer(), nullable=False),
            sa.Column("order_no", sa.String(length=32), nullable=False),
            sa.Column(
                "status",
                sa.String(length=16),
                nullable=False,
                server_default=sa.text("'pending'"),
            ),
            sa.Column(
                "other_cost", sa.Numeric(precision=12, scale=2), nullable=False, server_default="0"
            ),
            sa.Column(
                "archive_ready", sa.Boolean(), nullable=False, server_default=sa.text("false")
            ),
            sa.Column(
                "commission_locked", sa.Boolean(), nullable=False, server_default=sa.text("true")
            ),
            sa.Column("disbursed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
            sa.UniqueConstraint("order_id", name="uq_finance_orders_order_id"),
            sa.UniqueConstraint("order_no", name="uq_finance_orders_order_no"),
            sa.CheckConstraint("status IN ('pending', 'disbursed')", name="status"),
            sa.CheckConstraint("other_cost >= 0", name="other_cost"),
        )

    _create_index("ix_mortgage_orders_stage", "mortgage_orders", ["stage"])
    _create_index("ix_mortgage_orders_business_confirm", "mortgage_orders", ["business_confirm"])
    _create_index("ix_mortgage_orders_sales", "mortgage_orders", ["sales_id"])
    _create_index("ix_mortgage_orders_follow_up", "mortgage_orders", ["follow_up_id"])
    _create_index("ix_mortgage_orders_bank_branch", "mortgage_orders", ["bank_branch_id"])
    _create_index("ix_mortgage_orders_sign_date", "mortgage_orders", ["sign_date"])
    _create_index("ix_mortgage_orders_appointment_date", "mortgage_orders", ["appointment_date"])
    _create_index(
        "ix_mortgage_orders_stage_appointment", "mortgage_orders", ["stage", "appointment_date"]
    )
    _create_index("ix_mortgage_orders_updated", "mortgage_orders", ["updated_at"])
    _create_index("ix_order_events_order_created", "order_events", ["order_id", "created_at"])
    _create_index("ix_order_attachments_order", "order_attachments", ["order_id"])
    _create_index(
        "ix_order_reassignment_requests_order", "order_reassignment_requests", ["order_id"]
    )
    _create_index(
        "ix_order_reassignment_requests_status", "order_reassignment_requests", ["status"]
    )
    _create_index("ix_finance_orders_status", "finance_orders", ["status"])


def downgrade() -> None:
    """按依赖反向删除索引与表。"""
    for table, indexes in (
        (
            "mortgage_orders",
            [
                "ix_mortgage_orders_stage",
                "ix_mortgage_orders_business_confirm",
                "ix_mortgage_orders_sales",
                "ix_mortgage_orders_follow_up",
                "ix_mortgage_orders_bank_branch",
                "ix_mortgage_orders_sign_date",
                "ix_mortgage_orders_appointment_date",
                "ix_mortgage_orders_stage_appointment",
                "ix_mortgage_orders_updated",
            ],
        ),
        ("order_events", ["ix_order_events_order_created"]),
        ("order_attachments", ["ix_order_attachments_order"]),
        (
            "order_reassignment_requests",
            ["ix_order_reassignment_requests_order", "ix_order_reassignment_requests_status"],
        ),
        ("finance_orders", ["ix_finance_orders_status"]),
    ):
        if not _inspector().has_table(table):
            continue
        existing = {index["name"] for index in _inspector().get_indexes(table)}
        for name in indexes:
            if name in existing:
                op.drop_index(name, table_name=table)

    for table in (
        "finance_orders",
        "order_reassignment_requests",
        "order_attachments",
        "order_events",
        "order_number_sequences",
        "mortgage_orders",
    ):
        if _inspector().has_table(table):
            op.drop_table(table)
