"""本地演示数据：18 条按揭订单，覆盖派单/待签单/审批/已放款与三种业务确认。

销售人、门店与经纪人取自本地演示商户主数据中“启用且归属一致”的组合，避免订单出现
门店销售归属为空的演示数据。用法：`cd backend && .venv/bin/python -m app.services.orders.demo_seed`
仅 `ENVIRONMENT=local|dev|development` 可执行；以 `special_note="DEMO_SEED"` 做幂等标记，
重复执行会直接跳过。数据全部为虚构客户，禁止用于生产或真实业务演示。
"""

import sys
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.models import (
    Bank,
    BankBranch,
    BankPolicyVersion,
    FinanceOrder,
    LoanOfficer,
    MerchantAgent,
    MerchantStore,
    MortgageOrder,
    OrderEvent,
    User,
)
from app.services.banks import resolve_policy
from app.services.banks.common import today_shanghai
from app.services.orders.common import policy_snapshot_of
from app.services.orders.order_no import next_order_no

MARKER = "DEMO_SEED"
PLAN: tuple[tuple[str, int], ...] = (
    ("dispatch", 6),
    ("sign", 4),
    ("approval", 5),
    ("disbursed", 3),
)


def _ensure_bank(db: Session) -> tuple[Bank, BankBranch, LoanOfficer, BankPolicyVersion]:
    bank = db.scalar(select(Bank).where(Bank.short_name == "演示行"))
    if bank is None:
        bank = Bank(name="演示银行", short_name="演示行", status="active", remark=MARKER)
        db.add(bank)
        db.flush()
    branch = db.scalar(
        select(BankBranch).where(BankBranch.bank_id == bank.id, BankBranch.name == "演示支行")
    )
    if branch is None:
        branch = BankBranch(
            bank_id=bank.id,
            name="演示支行",
            full_name="演示银行演示支行",
            level="branch",
            city="上海",
            district="浦东新区",
            phone="021-00000000",
            status="active",
            remark=MARKER,
        )
        db.add(branch)
        db.flush()
    officer = db.scalar(
        select(LoanOfficer).where(
            LoanOfficer.branch_id == branch.id, LoanOfficer.name == "演示信贷员"
        )
    )
    if officer is None:
        officer = LoanOfficer(
            branch_id=branch.id, name="演示信贷员", phone="13800000000", status="active"
        )
        db.add(officer)
        db.flush()
    policy = db.scalar(
        select(BankPolicyVersion).where(
            BankPolicyVersion.branch_id == branch.id,
            BankPolicyVersion.version_no == 1,
        )
    )
    if policy is None:
        policy = BankPolicyVersion(
            branch_id=branch.id,
            version_no=1,
            pub_rate=Decimal("6.800"),
            pri_rate=Decimal("6.500"),
            sub_rate=Decimal("6.200"),
            effective_from=date(2025, 1, 1),
            is_current=True,
            change_note=MARKER,
        )
        db.add(policy)
        db.flush()
    return bank, branch, officer, policy


def _resolve_sales_identity(db: Session) -> tuple[int, str, int, str, int, str]:
    """取一套启用的销售人/门店/经纪人组合；没有则失败并提示先灌商户演示数据。"""
    row = db.execute(
        select(MerchantStore, User, MerchantAgent)
        .join(User, User.id == MerchantStore.owner_id)
        .join(MerchantAgent, MerchantAgent.store_id == MerchantStore.id)
        .where(
            MerchantStore.status == "active",
            User.status == "active",
            MerchantAgent.status == "active",
        )
        .order_by(MerchantStore.id, MerchantAgent.id)
    ).first()
    if row is None:
        raise RuntimeError(
            "演示订单缺少可用的销售人/启用门店/启用经纪人。请先在 backend 目录执行 "
            "`./.venv/bin/python scripts/seed_merchant_demo.py`，并确认门店归属销售人、"
            "经纪人均为启用状态后重试。"
        )
    store, sales, agent = row
    return sales.id, sales.name, store.id, store.name, agent.id, agent.name


def _build_order(
    index: int,
    stage: str,
    bank: Bank,
    branch: BankBranch,
    officer: LoanOfficer,
    sign_date: date | None,
    order_no: str | None,
    sales_identity: tuple[int, str, int, str, int, str],
) -> MortgageOrder:
    today = today_shanghai()
    confirmed = stage == "disbursed"
    if stage == "approval":
        confirmed = index % 5 == 0
    business_confirm = "confirmed" if confirmed else ("rejected" if index % 5 == 1 else "pending")
    loan_amount = Decimal("1000000") + Decimal(index) * Decimal("50000")
    sales_id, sales_name, store_id, store_name, agent_id, agent_name = sales_identity
    order = MortgageOrder(
        appointment_no=f"A-DEMO{index:02d}",
        stage=stage,
        business_confirm=business_confirm,
        business_confirm_reason="演示驳回：资料待补充" if business_confirm == "rejected" else None,
        appointment_date=today - timedelta(days=index),
        appointment_time=time(9 + index % 8, 30),
        customer_name=f"演示客户{index:02d}",
        customer_phone=f"1380000{index:04d}",
        customer_id_card=f"31010119900101{index:04d}",
        marriage="已婚" if index % 2 else "未婚",
        work_type="上班族" if index % 3 else "企业主",
        special_note=MARKER,
        store_id=store_id,
        store_name=store_name,
        agent_id=agent_id,
        agent_name=agent_name,
        sales_id=sales_id,
        sales_name=sales_name,
        follow_up_id=1,
        follow_up_name="演示跟单",
        contact_name="演示联系人",
        contact_phone="13900000000",
        contract_amount=loan_amount + Decimal("500000"),
        loan_method="商贷",
        loan_amount=loan_amount,
        loan_count="首套" if index % 2 else "二套",
        multi_child=index % 4 == 0,
        merchant_policy="演示给商户政策",
        supervision="不监管",
        created_by=sales_id,
        created_by_name=sales_name,
        updated_by=1,
        updated_by_name="演示跟单",
        created_at=datetime.now(UTC) - timedelta(days=index),
        updated_at=datetime.now(UTC) - timedelta(hours=index),
    )
    if stage != "dispatch":
        order.bank_id = bank.id
        order.bank_branch_id = branch.id
        order.bank_branch_name = branch.name
        order.bank_full_name = branch.full_name
        order.bank_short_name = bank.short_name
        order.officer_id = officer.id
        order.officer_name = officer.name
        order.officer_phone = officer.phone
        order.sales_policy = "演示销售政策"
        order.sign_date = sign_date
        order.sign_time = time(10, 0)
        order.sign_address = "演示路 1 号演示大厦"
        order.property_address = f"演示路 {index} 号演示小区 {index} 号楼 {index} 室"
        order.has_cost = True
        order.cost_amount = Decimal("5000") + Decimal(index) * Decimal("100")
        order.cost_note = "演示成本"
        order.order_no = order_no
        order.finance_order_no = f"FD-{order_no}" if order_no else None
        order.approval_date = sign_date
        order.approval_result = "approved"
        order.approval_bank_name = bank.short_name
        order.approval_amount = loan_amount
        order.disbursement_condition = "收件收据放款"
        order.policy_snapshot = None
    if stage == "approval":
        order.business_confirmed_at = datetime.now(UTC) - timedelta(days=1)
        order.business_confirmed_by_name = sales_name
    if stage == "disbursed":
        order.disbursed_at = datetime.now(UTC) - timedelta(days=1)
        order.disbursement_date = today - timedelta(days=1)
        order.disbursement_amount = loan_amount
        order.disbursement_note = "演示放款"
    return order


def seed(session: Session) -> int:
    existing = session.scalar(
        select(func.count()).select_from(MortgageOrder).where(MortgageOrder.special_note == MARKER)
    )
    if existing:
        print(f"演示订单已存在 {existing} 条，跳过。")
        return 0

    bank, branch, officer, _ = _ensure_bank(session)
    sales_identity = _resolve_sales_identity(session)
    sales_name = sales_identity[1]
    today = today_shanghai()
    created = 0
    index = 1
    for stage, count in PLAN:
        for _ in range(count):
            sign_date = today - timedelta(days=index % 20)
            order_no = None
            if stage != "dispatch":
                order_no = next_order_no(session, sign_date.strftime("%Y%m"))
            order = _build_order(
                index, stage, bank, branch, officer, sign_date, order_no, sales_identity
            )
            session.add(order)
            session.flush()
            if stage != "dispatch" and order.order_no is not None:
                result = resolve_policy(session, branch.id, sign_date, order.loan_amount)
                if result.matched is not None:
                    order.policy_snapshot = policy_snapshot_of(result)
                archive_ready = stage == "disbursed" or (
                    stage == "approval" and order.business_confirm == "confirmed"
                )
                session.add(
                    FinanceOrder(
                        order_id=order.id,
                        order_no=order.finance_order_no or f"FD-{order.order_no}",
                        status="disbursed" if stage == "disbursed" else "pending",
                        other_cost=order.cost_amount or Decimal("0"),
                        archive_ready=archive_ready,
                        commission_locked=not archive_ready,
                        disbursed_at=order.disbursed_at,
                    )
                )
            session.add(
                OrderEvent(
                    order_id=order.id,
                    event_type="created",
                    title="创建预约单",
                    description=f"演示数据 #{index}",
                    actor_name=sales_name,
                )
            )
            if stage != "dispatch":
                session.add(
                    OrderEvent(
                        order_id=order.id,
                        event_type="stage",
                        title="演示进度更新",
                        description=f"当前阶段 {stage}",
                        actor_name="演示跟单",
                    )
                )
            created += 1
            index += 1
    session.commit()
    print(f"已写入演示订单 {created} 条（机构：{branch.full_name}）。")
    return created


def main() -> int:
    if settings.environment not in {"local", "dev", "development"}:
        print(f"当前 ENVIRONMENT={settings.environment}，拒绝写入演示数据。", file=sys.stderr)
        return 2
    with SessionLocal() as session:
        seed(session)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
