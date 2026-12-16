"""财务订单模块接口测试（049 §7）：测试数据全部虚构，自建 ORM 造数。

覆盖：计算口径、列表/筛选/分页/权限、详情、垫付批量、回款登记、员工付款、到期提醒与设置。
结算汇总与导出见 test_finance_export.py（复用本文件 helper）。
"""

import re
from collections.abc import Iterable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.models import (
    AuditLog,
    Bank,
    BankBranch,
    FinanceBranchReminderSetting,
    FinanceOrder,
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
    FinanceSetting,
    MortgageOrder,
    RolePermission,
    User,
)
from app.services.banks.common import today_shanghai
from app.services.finance import storage as finance_storage
from app.services.finance.calc import (
    base_disbursed,
    base_sign,
    fmt_money,
    fmt_rate,
    normalize_institution,
    pct,
    q2,
)

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"
FINANCE = "/api/v1/finance"
ORDERS = f"{FINANCE}/orders"
ADMIN_ACCOUNT = "admin"
ADMIN_PASSWORD = "Admin@12345"
VIEWER_ACCOUNT = "viewer"
VIEWER_PASSWORD = "Viewer@12345"
FINANCE_PERMISSION = "finance.order.view"
ADMIN_NAME = "陈知行"

DEFAULT_ITEMS: tuple[tuple[str, str, str], ...] = (
    ("company_pub", "对公积分", "4950.00"),
    ("company_pri", "对私积分", "2200.00"),
    ("company_sub", "对公补贴", "1100.00"),
    ("stage", "阶段政策", "1050.00"),
    ("special", "特别政策", "500.00"),
)
_DEFAULT = object()


# ---------- 通用 helper ----------


def _ready(db: Session) -> None:
    db.execute(update(User).where(User.id.in_([1, 2])).values(must_change_password=False))
    db.commit()


def _grant(db: Session, role_id: int, keys: Iterable[str]) -> None:
    existing = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == role_id))
    )
    db.add_all(
        [RolePermission(role_id=role_id, permission_key=key) for key in keys if key not in existing]
    )
    db.commit()


def _login(
    client: TestClient, account: str = ADMIN_ACCOUNT, password: str = ADMIN_PASSWORD
) -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _login_viewer(client: TestClient) -> None:
    _login(client, VIEWER_ACCOUNT, VIEWER_PASSWORD)


def _audits(db: Session, action_code: str) -> list[AuditLog]:
    db.expire_all()
    return list(
        db.scalars(
            select(AuditLog).where(AuditLog.action_code == action_code).order_by(AuditLog.id)
        )
    )


def _snapshot(
    *,
    company_pub: str | None = "1.800",
    company_pri: str | None = "0.800",
    company_sub: str | None = "0.400",
    stage_mode: str | None = "amount",
    stage_value: str | None = "1050.00",
    special_mode: str | None = "amount",
    special_value: str | None = "500.00",
    version_no: int = 4,
    effective_from: str = "2026-09-01",
    matched_tier: dict | None = None,
) -> dict:
    snapshot: dict = {
        "version_no": version_no,
        "pub_rate": "6.800",
        "pri_rate": "6.500",
        "company_pub_rate": company_pub,
        "company_pri_rate": company_pri,
        "company_sub_rate": company_sub,
        "stage_mode": stage_mode,
        "stage_value": stage_value,
        "special_mode": special_mode,
        "special_value": special_value,
        "effective_from": effective_from,
    }
    if matched_tier is not None:
        snapshot["matched_tier"] = matched_tier
    return snapshot


@pytest.fixture
def finance_env(client: TestClient, db: Session, tmp_path, monkeypatch: pytest.MonkeyPatch) -> dict:
    """管理员具备 finance.order.view；预置两家假银行/三家机构；凭证落 tmp_path。"""
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path))
    monkeypatch.setattr(settings, "finance_voucher_max_bytes", 10 * 1024 * 1024)
    _ready(db)
    _grant(db, 1, (FINANCE_PERMISSION,))
    client.headers["origin"] = settings.app_origin
    # 银行/机构不在 conftest 清理列表中：本模块每次重建固定假机构，避免跨用例重名冲突。
    db.execute(delete(BankBranch))
    db.execute(delete(Bank))
    db.commit()
    bank1 = Bank(name="中信银行", short_name="中信", status="active")
    bank2 = Bank(name="兴业银行", short_name="兴业", status="active")
    db.add_all([bank1, bank2])
    db.flush()
    branch1 = BankBranch(
        bank_id=bank1.id,
        name="上海静安支行",
        full_name="中信银行股份有限公司上海静安支行",
        level="branch",
        city="上海",
        district="静安区",
        phone="021-00000001",
        status="active",
    )
    branch2 = BankBranch(
        bank_id=bank1.id,
        name="上海徐汇支行",
        full_name="中信银行股份有限公司上海徐汇支行",
        level="branch",
        city="上海",
        district="徐汇区",
        phone="021-00000002",
        status="active",
    )
    branch3 = BankBranch(
        bank_id=bank2.id,
        name="上海浦东支行",
        full_name="兴业银行股份有限公司上海浦东支行",
        level="branch",
        city="上海",
        district="浦东新区",
        phone="021-00000003",
        status="active",
    )
    db.add_all([branch1, branch2, branch3])
    db.commit()
    _login(client)
    return {
        "db": db,
        "client": client,
        "tmp_path": tmp_path,
        "bank1": bank1,
        "bank2": bank2,
        "b1": branch1.id,
        "b2": branch2.id,
        "b3": branch3.id,
        "today": today_shanghai(),
    }


def _loan_parts(
    loan_method: str,
    sign_commercial: object,
    disb_commercial: object,
    sign_fund: object,
    disb_fund: object,
) -> tuple[
    Decimal | None, Decimal | None, Decimal | None, Decimal | None, Decimal | None, Decimal | None
]:
    sign_com = None if sign_commercial is None else Decimal(str(sign_commercial))
    sign_fu = None if sign_fund is None else Decimal(str(sign_fund))
    disb_com = None if disb_commercial is None else Decimal(str(disb_commercial))
    disb_fu = None if disb_fund is None else Decimal(str(disb_fund))
    if loan_method == "公积金":
        sign_com = None
        disb_com = None
        loan_amount = sign_fu or Decimal("0")
        disb_amount = disb_fu or Decimal("0") if disb_fu is not None else None
    elif loan_method == "商贷":
        sign_fu = None
        disb_fu = None
        loan_amount = sign_com or Decimal("0")
        disb_amount = disb_com
    else:
        loan_amount = (sign_com or Decimal("0")) + (sign_fu or Decimal("0"))
        disb_amount = (
            (disb_com or Decimal("0")) + (disb_fu or Decimal("0"))
            if (disb_com is not None or disb_fu is not None)
            else None
        )
    if sign_com is not None:
        sign_com = sign_com.quantize(Decimal("0.01"))
    if sign_fu is not None:
        sign_fu = sign_fu.quantize(Decimal("0.01"))
    return sign_com, sign_fu, loan_amount, disb_com, disb_fu, disb_amount


def add_order(
    db: Session,
    env: dict,
    *,
    seq: int | None = None,
    disbursed: bool = True,
    advance: bool = False,
    branch_id: int | None = None,
    sales_id: int = 101,
    sales_name: str = "测试销售甲",
    customer_name: str | None = None,
    order_no: str | None = None,
    loan_method: str = "组合贷",
    sign_commercial: object = "2800000.00",
    disb_commercial: object = "2750000.00",
    sign_fund: object = "550000.00",
    disb_fund: object = "600000.00",
    policy_snapshot: object = _DEFAULT,
    sales_policy_side: str | None = "pub",
    sales_policy_rate: object = "2.500",
    sales_policy_amount: object = _DEFAULT,
    sales_stage_mode: str | None = "amount",
    sales_stage_value: object = "1000.00",
    sales_special_mode: str | None = "amount",
    sales_special_value: object = "350.00",
    sales_pub_subsidy: bool = False,
    sales_pub_subsidy_rate: object = None,
    d0_offset: int = 88,
    sign_offset: int = 100,
    cost_amount: object = "0.00",
    cost_note: str | None = None,
    secondary_sales_name: str | None = None,
    secondary_sales_percent: object = None,
    contribution_locked: bool = False,
    receiver_name: str | None = "测试接收人",
) -> tuple[MortgageOrder, FinanceOrder]:
    """自建按揭订单 + 财务订单；默认组合贷标准基准（签单商贷 280 万 / 放款商贷 275 万）。"""
    today = env["today"]
    seq = seq if seq is not None else int(uuid4().hex[:6], 16)
    order_no = order_no or f"JK2026{seq:06d}"
    branch_id = branch_id if branch_id is not None else env["b1"]
    branch = db.get(BankBranch, branch_id)
    bank = db.get(Bank, branch.bank_id)
    assert branch is not None and bank is not None
    sign_com, sign_fu, loan_amount, disb_com, disb_fu, disb_amount = _loan_parts(
        loan_method, sign_commercial, disb_commercial, sign_fund, disb_fund
    )
    snapshot = _snapshot() if policy_snapshot is _DEFAULT else policy_snapshot
    cost = Decimal(str(cost_amount))
    has_cost = cost != 0
    if sales_policy_amount is _DEFAULT:
        sales_policy_amount = "8225.00" if disbursed else "8350.00"
    stage_value = None if sales_stage_value is None else Decimal(str(sales_stage_value))
    special_value = None if sales_special_value is None else Decimal(str(sales_special_value))
    legacy_rate = None if sales_pub_subsidy_rate is None else Decimal(str(sales_pub_subsidy_rate))
    secondary_pct = (
        None if secondary_sales_percent is None else Decimal(str(secondary_sales_percent))
    )
    sign_date = today - timedelta(days=sign_offset)
    order = MortgageOrder(
        appointment_no=f"YY-{order_no}",
        order_no=order_no,
        stage="disbursed" if disbursed else "approval",
        business_confirm="confirmed",
        approval_result="approved",
        appointment_date=sign_date,
        customer_name=customer_name if customer_name is not None else f"测试客户{seq % 100:02d}",
        sales_id=sales_id,
        sales_name=sales_name,
        secondary_sales_id=102 if secondary_sales_name else None,
        secondary_sales_name=secondary_sales_name,
        secondary_sales_contribution_percent=secondary_pct,
        sales_contribution_locked_at=datetime.now(UTC) if contribution_locked else None,
        follow_up_name="测试跟单人",
        receiver_name=receiver_name,
        contract_amount=Decimal("3350000.00"),
        loan_method=loan_method,
        loan_amount=loan_amount,
        commercial_loan_amount=sign_com,
        fund_loan_amount=sign_fu,
        bank_branch_id=branch.id,
        bank_branch_name=branch.name,
        bank_full_name=branch.full_name,
        bank_short_name=bank.short_name,
        bank_id=bank.id,
        officer_name="测试信贷员",
        sales_policy="测试销售政策",
        sales_policy_side=sales_policy_side,
        sales_policy_rate=None if sales_policy_rate is None else Decimal(str(sales_policy_rate)),
        sales_policy_amount=Decimal(str(sales_policy_amount)),
        sales_policy_version_no=4,
        sales_pub_subsidy=sales_pub_subsidy,
        sales_pub_subsidy_rate=legacy_rate,
        sales_stage_mode=sales_stage_mode if sales_stage_value is not None else None,
        sales_stage_value=stage_value,
        sales_special_mode=sales_special_mode if sales_special_value is not None else None,
        sales_special_value=special_value,
        policy_snapshot=snapshot,
        property_address="上海市测试区测试路 1 号",
        has_cost=has_cost,
        cost_amount=cost,
        cost_note=cost_note,
        sign_date=sign_date,
        disbursement_date=(today - timedelta(days=d0_offset)) if disbursed else None,
        disbursement_amount=disb_amount if disbursed else None,
        disbursement_commercial_amount=disb_com if disbursed else None,
        disbursement_fund_amount=disb_fu if disbursed else None,
        disbursed_at=datetime.now(UTC) if disbursed else None,
        finance_order_no=f"FD-{order_no}",
    )
    db.add(order)
    db.flush()
    finance = FinanceOrder(
        order_id=order.id,
        order_no=f"FD-{order_no}",
        status="disbursed" if disbursed else "pending",
        other_cost=cost,
        archive_ready=True,
        commission_locked=False,
        disbursed_at=datetime.now(UTC) if disbursed else None,
        advance_subsidy=advance,
    )
    db.add(finance)
    db.flush()
    db.commit()
    return order, finance


def _next_table_id(db: Session, table: str) -> int:
    return int(
        db.execute(
            text("SELECT nextval(pg_get_serial_sequence(:table_name, 'id'))"),
            {"table_name": table},
        ).scalar_one()
    )


def seed_receipt(
    db: Session,
    finance: FinanceOrder,
    *,
    received_date: date | None = None,
    items: Iterable[tuple[str, str, object]] | None = None,
    voucher_name: str | None = None,
    operator_name: str = "测试财务",
) -> FinanceReceipt:
    received_date = received_date or today_shanghai()
    rows = [
        (key, name, Decimal(str(amount)))
        for key, name, amount in (DEFAULT_ITEMS if items is None else items)
    ]
    now = datetime.now(UTC)
    receipt_id = _next_table_id(db, "finance_receipts")
    receipt = FinanceReceipt(
        id=receipt_id,
        receipt_no=f"RC-{received_date:%Y%m%d}-{receipt_id:04d}",
        finance_order_id=finance.id,
        amount=sum((row[2] for row in rows), Decimal("0")),
        received_date=received_date,
        voucher_storage="local" if voucher_name else None,
        voucher_key=f"finance/test-{receipt_id}.pdf" if voucher_name else None,
        voucher_name=voucher_name,
        operator_id=1,
        operator_name=operator_name,
        created_at=now,
    )
    db.add(receipt)
    for key, name, amount in rows:
        db.add(
            FinanceReceivableSettlement(
                finance_order_id=finance.id,
                item_key=key,
                item_name=name,
                amount=amount,
                receipt_id=receipt_id,
                settled_at=now,
            )
        )
    db.commit()
    return receipt


def seed_payment(
    db: Session,
    finance: FinanceOrder,
    *,
    amount: object,
    paid_date: date | None = None,
    voucher_name: str | None = None,
    operator_name: str = "测试财务",
) -> FinancePayment:
    paid_date = paid_date or today_shanghai()
    now = datetime.now(UTC)
    payment_id = _next_table_id(db, "finance_payments")
    payment = FinancePayment(
        id=payment_id,
        payment_no=f"PAY-{paid_date:%Y%m%d}-{payment_id:04d}",
        finance_order_id=finance.id,
        amount=Decimal(str(amount)),
        paid_date=paid_date,
        voucher_storage="local" if voucher_name else None,
        voucher_key=f"finance/test-pay-{payment_id}.pdf" if voucher_name else None,
        voucher_name=voucher_name,
        operator_id=1,
        operator_name=operator_name,
        created_at=now,
    )
    db.add(payment)
    db.commit()
    return payment


def settle_order(
    db: Session,
    finance: FinanceOrder,
    *,
    payable_amount: object = "9050.00",
    received_date: date | None = None,
    paid_date: date | None = None,
) -> None:
    seed_receipt(db, finance, received_date=received_date)
    seed_payment(db, finance, amount=payable_amount, paid_date=paid_date)


def get_finance(db: Session, finance_id: int) -> FinanceOrder:
    db.expire_all()
    finance = db.get(FinanceOrder, finance_id)
    assert finance is not None
    return finance


def detail_of(client: TestClient, finance_id: int) -> dict:
    response = client.get(f"{ORDERS}/{finance_id}")
    assert response.status_code == 200, response.text
    return response.json()


# ---------- 1. 计算口径与详情 ----------


def test_calculation_baseline_and_detail(client: TestClient, finance_env: dict) -> None:
    """049 §4 示例：应收 9,800、应付 8,350→8,225、垫付 +825、实付 4,000、已收 6,000。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    _order, finance = add_order(db, finance_env, seq=13, advance=True)
    seed_receipt(
        db,
        finance,
        received_date=today - timedelta(days=17),
        items=[("company_pub", "对公积分", "4950.00"), ("stage", "阶段政策", "1050.00")],
    )
    seed_payment(db, finance, amount="4000.00", paid_date=today - timedelta(days=10))

    body = detail_of(client, finance.id)
    assert body["id"] == finance.id
    assert body["finance_no"] == "FD-JK2026000013"
    assert body["order_no"] == "JK2026000013"
    assert body["client_name"] == "测试客户13"
    assert body["bank_id"] == finance_env["bank1"].id
    assert body["bank_name"] == "中信银行"
    assert body["bank_branch_id"] == finance_env["b1"]
    assert body["institution_name"] == "中信银行上海静安支行"
    assert body["sales_name"] == "测试销售甲"
    assert body["status"] == "partial" and body["status_label"] == "部分结算"
    assert body["disbursed"] is True
    assert body["advance_subsidy"] is True
    assert body["has_cost"] is False and body["cost_amount"] == "0.00" and body["cost_note"] is None

    # 金额序列化为固定 2 位字符串
    assert body["receivable_total"] == "9800.00"
    assert body["receivable_paid"] == "6000.00"
    assert body["receivable_out"] == "3800.00"
    assert body["payable_total"] == "9050.00"
    assert body["payable_paid"] == "4000.00"
    assert body["payable_out"] == "5050.00"
    assert body["advance_subsidy_amount"] == "825.00"
    assert body["advance_subsidy_if_marked"] == "825.00"
    assert body["advance_subsidy_base"] == "2750000.00"
    assert body["advance_subsidy_base_label"] == "放款商贷"
    assert body["receivable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert body["payable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert body["receivable_state"] == "soon" and body["payable_state"] == "soon"
    assert body["receivable_note"] == "剩 2 天" and body["payable_note"] == "剩 2 天"
    assert body["receivable_paid_pct"] == 61
    assert body["payable_paid_pct"] == 44
    assert body["selectable"] is True and body["select_disabled_reason"] is None

    # 银行应收卡片
    bank = body["bank"]
    assert bank["branch_name"] == "中信银行上海静安支行"
    assert bank["bank_name"] == "中信银行"
    assert bank["policy_version_no"] == 4
    assert bank["policy_effective_from"] == "2026-09-01"
    assert bank["snapshot_missing"] is False
    assert bank["base_label"] == "放款商贷"
    assert bank["commercial_amount"] == "2750000.00"
    assert bank["fund_amount"] == "600000.00"
    assert bank["total_amount"] == "3350000.00"
    assert bank["receipt_count"] == 1
    assert bank["last_receipt_date"] == (today - timedelta(days=17)).isoformat()
    assert bank["last_receipt_channel"] == "订单详情 · 单笔登记"
    assert bank["last_receipt_amount"] == "6000.00"
    assert bank["receivable_total"] == "9800.00"
    assert bank["receivable_paid"] == "6000.00"
    assert bank["receivable_out"] == "3800.00"
    assert bank["paid_pct"] == 61
    assert bank["due_date"] == (today + timedelta(days=2)).isoformat()
    assert bank["due_state"] == "soon"
    assert bank["due_label"] == f"{today + timedelta(days=2):%m-%d} 到期 · 剩 2 天"

    items = {item["key"]: item for item in bank["items"]}
    assert [item["key"] for item in bank["items"]] == [
        "company_pub",
        "company_pri",
        "company_sub",
        "stage",
        "special",
    ]
    assert [item["total"] for item in bank["items"]] == [
        "4950.00",
        "2200.00",
        "1100.00",
        "1050.00",
        "500.00",
    ]
    assert items["company_pub"]["name"] == "对公积分"
    assert items["company_pub"]["tag"] == "公司端"
    assert items["company_pub"]["formula"] == "2,750,000.00 × 1.8‰（积分比例）"
    assert items["company_pri"]["formula"] == "2,750,000.00 × 0.8‰（积分比例）"
    assert items["company_sub"]["formula"] == "2,750,000.00 × 0.4‰"
    assert items["stage"]["formula"] == "按单一次性计入"
    assert items["special"]["formula"] == "按单一次性计入"
    assert items["company_pub"]["paid"] == "4950.00"
    assert items["company_pub"]["outstanding"] == "0.00"
    assert items["company_pub"]["settled"] is True
    assert items["company_pub"]["settled_at"].endswith("+08:00")
    assert items["stage"]["settled"] is True
    assert items["company_pri"]["paid"] == "0.00"
    assert items["company_pri"]["settled"] is False
    assert items["company_pri"]["settled_at"] is None
    assert items["company_pri"]["outstanding"] == "2200.00"

    # 员工应付卡片
    payable = body["payable"]
    assert payable["sale_name"] == "测试销售甲"
    assert payable["policy_text"] == (
        "销售政策（对公 2.5‰ + 阶段 + 特别）+ 垫付补贴 0.3‰（财务已标记垫付）"
    )
    assert payable["subsidy_rate"] == "0.3"
    assert payable["sign_base_label"] == "签单商贷"
    assert payable["sign_commercial_amount"] == "2800000.00"
    assert payable["current_base_label"] == "放款商贷"
    assert payable["current_commercial_amount"] == "2750000.00"
    assert payable["sign_estimate_total"] == "8350.00"
    assert payable["policy_total"] == "8225.00"
    assert payable["recalc_delta"] == "-125.00"
    assert payable["subsidy_amount"] == "825.00"
    assert payable["subsidy_estimate"] is False
    pay_items = {item["key"]: item for item in payable["items"]}
    assert [item["key"] for item in payable["items"]] == [
        "base",
        "stage",
        "special",
        "advance_subsidy",
    ]
    assert [item["amount"] for item in payable["items"]] == [
        "6875.00",
        "1000.00",
        "350.00",
        "825.00",
    ]
    assert pay_items["base"]["name"] == "对公基础积分"
    assert pay_items["base"]["formula"] == "2,750,000.00 × 2.5‰（积分比例，销售政策二选一）"
    assert pay_items["base"]["included"] is True and pay_items["base"]["tag"] is None
    assert pay_items["stage"]["included"] is True
    assert pay_items["stage"]["formula"] == "按单一次性计入"
    assert pay_items["special"]["amount"] == "350.00"
    assert pay_items["advance_subsidy"]["name"] == "垫付补贴"
    assert pay_items["advance_subsidy"]["included"] is True
    assert pay_items["advance_subsidy"]["tag"] == "垫付政策"
    assert pay_items["advance_subsidy"]["formula"] == (
        "2,750,000.00 × 0.3‰（财务已标记垫付，可配置）"
    )
    assert payable["payable_total"] == "9050.00"
    assert payable["payable_paid"] == "4000.00"
    assert payable["payable_out"] == "5050.00"
    assert payable["paid_pct"] == 44
    assert payable["due_state"] == "soon"
    assert payable["due_label"] == f"{today + timedelta(days=2):%m-%d} 到期 · 剩 2 天"
    assert payable["recalc_note"] == (
        "签单商贷 2,800,000.00 元 → 放款商贷 2,750,000.00 元；销售政策版本、所选对公/对私"
        "及阶段/特别沿用签单快照，重算减少 125.00 积分。财务标记垫付后，按放款商贷额 × "
        "0.3‰（配置项）加计 825.00 积分，合计应付 9,050.00 积分；不计入绩效内佣。"
    )

    # 摘录 / 记录 / 时间线
    assert body["excerpt"]["primary_contribution_percent"] == "100.00"
    assert body["excerpt"]["secondary_sales_contribution_percent"] is None
    assert body["excerpt"]["contribution_locked"] is False
    assert body["excerpt"]["property_address"] == "上海市测试区测试路 1 号"
    assert body["excerpt"]["supervision_agency_name"] is None
    records = body["records"]
    assert [row["kind"] for row in records] == ["payment", "receipt"]
    assert records[0]["key"].startswith("payment:")
    assert records[0]["type_label"] == "员工付款"
    assert records[0]["party"] == "测试销售甲 · 员工付款"
    assert records[0]["amount"] == "4000.00"
    assert records[0]["allocation_text"] == "冲减员工应付积分总额（不按政策项归集）"
    assert records[0]["reference_text"] == "未上传附件（选填）· 单笔登记"
    assert records[0]["created_at"].endswith("+08:00")
    receipt_record = records[1]
    assert receipt_record["key"].startswith("receipt:")
    assert receipt_record["type_label"] == "银行到账"
    assert receipt_record["party"] == "中信银行上海静安支行"
    assert receipt_record["amount"] == "6000.00"
    assert receipt_record["allocation_text"] == "对公积分 4,950.00 积分 · 阶段政策 1,050.00 积分"
    assert receipt_record["reference_text"] == "未上传凭证（选填）· 单笔登记"
    assert receipt_record["operator_name"] == "测试财务"

    timeline = body["timeline"]
    assert [item["title"] for item in timeline] == [
        "签单确认",
        "放款登记",
        "今天",
        "应付到期",
        "应收到期",
    ]
    assert [item["state"] for item in timeline] == ["done", "done", "today", "soon", "soon"]
    assert timeline[1]["note"] == "到期提醒起算 D0 · 按放款商贷 2,750,000.00 重算"
    assert timeline[2]["note"] == "距到期还有 2 天 · 未付 5,050.00 积分 · 未收 3,800.00 积分"
    assert timeline[3]["note"] == "已标记垫付 · 90 天 · 未付 5,050.00 积分"
    assert timeline[4]["note"] == "中信银行上海静安支行 90 天 · 未收 3,800.00 积分"
    assert body["today"] == today.isoformat()


def test_calculation_variants_and_pure_helpers(client: TestClient, finance_env: dict) -> None:
    """纯公积金 / 缺快照 / 历史对公补贴 / 比例型阶段特别 / 分档覆盖 / 归一化与舍入。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]

    # 纯函数：机构归一化、基数回退、舍入
    assert normalize_institution("中国工商银行股份有限公司上海市黄浦支行") == "工商银行上海黄浦支行"
    assert normalize_institution("兴业银行股份有限公司上海静安支行") == "兴业银行上海静安支行"
    assert normalize_institution("中信银行股份有限公司") == "中信银行"
    assert normalize_institution(None) == "未登记机构"
    assert q2(Decimal("1.005")) == Decimal("1.01")
    assert fmt_money(Decimal("9800")) == "9,800.00"
    assert fmt_rate(Decimal("0.300")) == "0.3"
    assert pct(Decimal("4000"), Decimal("9050")) == 44
    assert pct(Decimal("0"), Decimal("0")) == 0
    fallback_order = MortgageOrder(
        appointment_no="YY-FALLBACK",
        appointment_date=today,
        loan_method="商贷",
        loan_amount=Decimal("2000000.00"),
        commercial_loan_amount=None,
        disbursement_amount=Decimal("1900000.00"),
        disbursement_commercial_amount=None,
    )
    assert base_sign(fallback_order) == Decimal("2000000.00")
    assert base_disbursed(fallback_order) == Decimal("1900000.00")
    fallback_order.loan_method = "公积金"
    assert base_sign(fallback_order) == Decimal("0")
    assert base_disbursed(fallback_order) == Decimal("0")

    # 纯公积金：rate 类为 0，固定金额阶段/特别仍计入；垫付补贴基数 0 → 0
    _o1, f1 = add_order(
        db,
        finance_env,
        seq=21,
        loan_method="公积金",
        sign_commercial=None,
        disb_commercial=None,
        sign_fund="600000.00",
        disb_fund="650000.00",
        sales_policy_amount="1350.00",
        advance=True,
        d0_offset=10,
    )
    body = detail_of(client, f1.id)
    assert body["receivable_total"] == "1550.00"
    bank_items = {item["key"]: item for item in body["bank"]["items"]}
    assert list(bank_items) == ["stage", "special"]
    assert bank_items["stage"]["formula"] == "按单一次性计入"
    assert bank_items["stage"]["total"] == "1050.00"
    assert body["bank"]["commercial_amount"] == "0.00"
    assert body["bank"]["fund_amount"] == "650000.00"
    assert body["bank"]["total_amount"] == "650000.00"
    assert body["advance_subsidy_if_marked"] == "0.00"
    assert body["advance_subsidy_amount"] == "0.00"
    assert body["payable"]["sign_estimate_total"] == "1350.00"
    assert body["payable"]["policy_total"] == "1350.00"
    assert body["payable"]["recalc_delta"] == "0.00"
    assert body["payable"]["recalc_note"].startswith(
        "签单商贷 0.00 元 → 放款商贷 0.00 元；销售政策版本、所选对公/对私及阶段/特别沿用签单快照，"
        "重算无差额。"
    )
    assert "加计 0.00 积分，合计应付 1,350.00 积分" in body["payable"]["recalc_note"]

    # 缺 policy_snapshot：应收 0、无结算项、snapshot_missing
    _o2, f2 = add_order(db, finance_env, seq=22, policy_snapshot=None, advance=False, d0_offset=10)
    body2 = detail_of(client, f2.id)
    assert body2["receivable_total"] == "0.00"
    assert body2["receivable_paid"] == "0.00"
    assert body2["receivable_out"] == "0.00"
    assert body2["bank"]["snapshot_missing"] is True
    assert body2["bank"]["items"] == []
    assert body2["bank"]["policy_version_no"] is None
    assert body2["bank"]["policy_effective_from"] is None
    assert body2["receivable_state"] == "settled"
    assert body2["bank"]["due_label"] == "应收已结清"
    # 应收为 0、应付未结且尚无收付款 → 待结算（不是部分结算）
    assert body2["status"] == "todo"
    assert body2["payable_state"] == "later"

    # 历史对公补贴旧单：签单预估含 legacy，构成项带 tag，base 吸收分差
    _o3, f3 = add_order(
        db,
        finance_env,
        seq=23,
        sales_pub_subsidy=True,
        sales_pub_subsidy_rate="1.000",
        sales_policy_amount="10975.00",
        d0_offset=10,
    )
    body3 = detail_of(client, f3.id)
    payable3 = body3["payable"]
    assert payable3["sign_estimate_total"] == "11150.00"
    assert payable3["policy_total"] == "10975.00"
    assert payable3["recalc_delta"] == "-175.00"
    items3 = {item["key"]: item for item in payable3["items"]}
    assert list(items3) == ["base", "stage", "special", "legacy_pub_subsidy", "advance_subsidy"]
    assert items3["legacy_pub_subsidy"]["name"] == "历史对公补贴"
    assert items3["legacy_pub_subsidy"]["tag"] == "历史对公补贴"
    assert items3["legacy_pub_subsidy"]["amount"] == "2750.00"
    assert items3["legacy_pub_subsidy"]["formula"] == "2,750,000.00 × 1‰（历史）"
    assert items3["base"]["amount"] == "6875.00"
    assert items3["advance_subsidy"]["included"] is False
    assert items3["advance_subsidy"]["tag"] is None
    assert items3["advance_subsidy"]["formula"] == "财务未标记垫付"
    assert items3["advance_subsidy"]["amount"] == "0.00"
    assert payable3["payable_total"] == "10975.00"

    # 比例型阶段/特别：按当前基数/签单基数分别计算
    ratio_snapshot = _snapshot(
        stage_mode="ratio",
        stage_value="0.500",
        special_mode="ratio",
        special_value="0.200",
    )
    _o4, f4 = add_order(
        db,
        finance_env,
        seq=24,
        policy_snapshot=ratio_snapshot,
        sales_policy_amount="8250.00",
        sales_stage_mode="ratio",
        sales_stage_value="0.400",
        sales_special_mode="ratio",
        sales_special_value="0.100",
        d0_offset=10,
    )
    body4 = detail_of(client, f4.id)
    bank4 = {item["key"]: item for item in body4["bank"]["items"]}
    assert bank4["stage"]["total"] == "1375.00"
    assert bank4["stage"]["formula"] == "2,750,000.00 × 0.5‰"
    assert bank4["special"]["total"] == "550.00"
    assert bank4["special"]["formula"] == "2,750,000.00 × 0.2‰"
    assert body4["receivable_total"] == "10175.00"  # 4950+2200+1100+1375+550
    payable4 = {item["key"]: item for item in body4["payable"]["items"]}
    assert body4["payable"]["sign_estimate_total"] == "8400.00"
    assert body4["payable"]["recalc_delta"] == "-150.00"
    assert payable4["stage"]["formula"] == "2,750,000.00 × 0.4‰"
    assert payable4["stage"]["amount"] == "1100.00"
    assert payable4["special"]["amount"] == "275.00"
    assert payable4["base"]["amount"] == "6875.00"

    # 分档政策 matched_tier 覆盖版本级费率（仅非空时覆盖）
    tier_snapshot = _snapshot(
        matched_tier={"company_pub_rate": "2.000", "company_pri_rate": None, "company_sub_rate": ""}
    )
    _o5, f5 = add_order(
        db, finance_env, seq=25, policy_snapshot=tier_snapshot, advance=False, d0_offset=10
    )
    body5 = detail_of(client, f5.id)
    bank5 = {item["key"]: item for item in body5["bank"]["items"]}
    assert bank5["company_pub"]["total"] == "5500.00"
    assert bank5["company_pub"]["formula"] == "2,750,000.00 × 2‰（积分比例）"
    assert bank5["company_pri"]["total"] == "2200.00"
    assert bank5["company_sub"]["total"] == "1100.00"
    assert body5["receivable_total"] == "10350.00"


# ---------- 2. 列表 / 筛选 / 分页 / selectable-ids ----------


def seed_list_dataset(db: Session, env: dict) -> dict[str, FinanceOrder]:
    """8 张财务订单：覆盖待放款/待结算/部分结算/已结清、逾期/临期/无临期、成本/垫付。"""
    today: date = env["today"]
    f: dict[str, FinanceOrder] = {}
    _o1, f["O1"] = add_order(
        db, env, seq=1, advance=True, d0_offset=88, cost_amount="100.00", cost_note="测试成本"
    )
    _o2, f["O2"] = add_order(
        db,
        env,
        seq=2,
        advance=True,
        d0_offset=100,
        sales_id=101,
        sales_name="测试销售甲",
    )
    seed_receipt(
        db,
        f["O2"],
        received_date=today - timedelta(days=3),
        items=[("company_sub", "对公补贴", "1100.00")],
    )
    seed_payment(db, f["O2"], amount="1000.00", paid_date=today - timedelta(days=2))
    _o3, f["O3"] = add_order(
        db,
        env,
        seq=3,
        advance=False,
        disbursed=True,
        sales_id=102,
        sales_name="测试销售乙",
        branch_id=env["b2"],
        d0_offset=100,
        cost_amount="0.00",
    )
    settle_order(db, f["O3"], payable_amount="8225.00", received_date=today - timedelta(days=1))
    _o4, f["O4"] = add_order(
        db,
        env,
        seq=4,
        disbursed=False,
        advance=True,
        sales_id=102,
        sales_name="测试销售乙",
        branch_id=env["b3"],
        cost_amount="0.00",
    )
    _o5, f["O5"] = add_order(
        db,
        env,
        seq=5,
        advance=False,
        d0_offset=55,
        sales_id=103,
        sales_name="测试销售丙",
        branch_id=env["b3"],
        cost_amount="200.00",
        cost_note="测试正成本",
    )
    _o6, f["O6"] = add_order(
        db,
        env,
        seq=6,
        advance=True,
        d0_offset=10,
        sales_id=103,
        sales_name="测试销售丙",
        branch_id=env["b2"],
        cost_amount="-50.00",
        cost_note="测试负数成本",
    )
    _o7, f["O7"] = add_order(
        db,
        env,
        seq=7,
        advance=False,
        d0_offset=100,
        sales_id=101,
        sales_name="测试销售甲",
    )
    _o8, f["O8"] = add_order(
        db,
        env,
        seq=8,
        disbursed=False,
        advance=False,
        sales_id=101,
        sales_name="测试销售甲",
        branch_id=env["b3"],
        customer_name="测试客户%_08",
        cost_amount="0.00",
    )
    return f


def test_list_filters_tabs_stats_search_and_pagination(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    f = seed_list_dataset(db, finance_env)
    ids = {key: value.id for key, value in f.items()}

    body = client.get(ORDERS).json()
    assert body["total"] == 8 and body["total_orders"] == 8
    assert body["page"] == 1 and body["page_size"] == 8
    assert [item["id"] for item in body["items"]] == [
        ids["O8"],
        ids["O7"],
        ids["O6"],
        ids["O5"],
        ids["O4"],
        ids["O3"],
        ids["O2"],
        ids["O1"],
    ]
    assert body["today"] == today.isoformat()
    assert body["advance_rate"] == "0.3"
    assert body["bank_options"] == [
        {"bank_id": finance_env["bank1"].id, "bank_name": "中信银行"},
        {"bank_id": finance_env["bank2"].id, "bank_name": "兴业银行"},
    ]
    assert body["tabs"] == [
        {"key": "all", "label": "全部", "count": 8},
        {"key": "wait_disburse", "label": "待放款", "count": 2},
        {"key": "todo", "label": "待结算", "count": 4},
        {"key": "partial", "label": "部分结算", "count": 1},
        {"key": "done", "label": "已结清", "count": 1},
    ]

    stats = body["stats"]
    assert stats == {
        "bank_total": "58800.00",
        "bank_paid": "10900.00",
        "bank_out": "47900.00",
        "bank_paid_pct": 19,
        "pay_total": "51825.00",
        "pay_paid": "9225.00",
        "pay_out": "42600.00",
        "pay_paid_pct": 18,
        "reminder_count": 7,
        "overdue_count": 4,
        "soon_count": 3,
        "oldest_overdue_days": 40,
        "pending_count": 2,
        "pending_receivable_total": "19900.00",
    }

    by_id = {item["id"]: item for item in body["items"]}
    o1 = by_id[ids["O1"]]
    assert o1["finance_no"] == "FD-JK2026000001" and o1["order_no"] == "JK2026000001"
    assert o1["client_name"] == "测试客户01"
    assert o1["bank_id"] == finance_env["bank1"].id and o1["bank_name"] == "中信银行"
    assert o1["bank_branch_id"] == finance_env["b1"]
    assert o1["institution_name"] == "中信银行上海静安支行"
    assert o1["sales_id"] == 101 and o1["sales_name"] == "测试销售甲"
    assert o1["disbursement_date"] == (today - timedelta(days=88)).isoformat()
    assert o1["status"] == "todo" and o1["status_label"] == "待结算"
    assert o1["advance_subsidy"] is True
    assert (
        o1["has_cost"] is True and o1["cost_amount"] == "100.00" and o1["cost_note"] == "测试成本"
    )
    assert o1["receivable_total"] == "9800.00" and o1["receivable_paid"] == "0.00"
    assert o1["receivable_out"] == "9800.00"
    assert o1["payable_total"] == "9050.00" and o1["payable_out"] == "9050.00"
    assert o1["receivable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert o1["payable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert o1["receivable_state"] == "soon" and o1["payable_state"] == "soon"
    assert o1["receivable_note"] == "剩 2 天" and o1["payable_note"] == "剩 2 天"
    assert o1["selectable"] is True and o1["select_disabled_reason"] is None
    assert o1["has_cost"] is True

    o2 = by_id[ids["O2"]]
    assert o2["status"] == "partial" and o2["status_label"] == "部分结算"
    assert o2["receivable_paid"] == "1100.00" and o2["receivable_out"] == "8700.00"
    assert o2["payable_paid"] == "1000.00" and o2["payable_out"] == "8050.00"
    assert o2["receivable_state"] == "over" and o2["payable_state"] == "over"
    assert o2["receivable_note"] == "逾期 10 天" and o2["payable_note"] == "逾期 10 天"
    assert o2["receivable_paid_pct"] == 11
    assert o2["selectable"] is True

    o3_item = by_id[ids["O3"]]
    assert o3_item["status"] == "done" and o3_item["status_label"] == "已结清"
    assert o3_item["advance_subsidy"] is False
    assert o3_item["receivable_out"] == "0.00" and o3_item["payable_out"] == "0.00"
    assert o3_item["receivable_state"] == "settled" and o3_item["payable_state"] == "settled"
    assert o3_item["receivable_note"] == "" and o3_item["payable_note"] == ""
    assert o3_item["selectable"] is False
    assert o3_item["select_disabled_reason"] == "员工应付已结清，垫付补贴标记变更规则待确认"

    o4 = by_id[ids["O4"]]
    assert o4["status"] == "wait_disburse" and o4["status_label"] == "待放款"
    assert o4["disbursed"] is False
    assert o4["receivable_total"] == "9950.00" and o4["receivable_paid"] == "0.00"
    assert o4["receivable_out"] == "9950.00"
    assert o4["payable_total"] == "9190.00" and o4["payable_out"] == "9190.00"
    assert o4["advance_subsidy_amount"] == "840.00"
    assert o4["advance_subsidy_base"] == "2800000.00"
    assert o4["advance_subsidy_base_label"] == "签单商贷"
    assert o4["receivable_due_date"] is None and o4["payable_due_date"] is None
    assert o4["receivable_state"] == "pending" and o4["payable_state"] == "pending"
    assert o4["receivable_note"] == "待放款后起算" and o4["payable_note"] == "待放款后起算"
    assert o4["selectable"] is True

    o6 = by_id[ids["O6"]]
    assert o6["has_cost"] is True and o6["cost_amount"] == "-50.00"
    assert o6["cost_note"] == "测试负数成本"
    assert o6["receivable_state"] == "later" and o6["payable_state"] == "later"
    assert o6["receivable_note"] == "剩 80 天" and o6["payable_note"] == "剩 80 天"

    o5 = by_id[ids["O5"]]
    assert o5["receivable_state"] == "later" and o5["payable_state"] == "soon"
    assert o5["payable_note"] == "剩 5 天" and o5["receivable_note"] == "剩 35 天"

    # 过滤：tab / bank_id / risk / cost / advance / q
    def ids_of(**params: object) -> list[int]:
        resp = client.get(ORDERS, params=params)
        assert resp.status_code == 200, resp.text
        return [item["id"] for item in resp.json()["items"]]

    assert ids_of(tab="wait_disburse") == [ids["O8"], ids["O4"]]
    assert ids_of(tab="done") == [ids["O3"]]
    assert ids_of(tab="partial") == [ids["O2"]]
    assert ids_of(tab="todo") == [ids["O7"], ids["O6"], ids["O5"], ids["O1"]]
    assert ids_of(bank_id=finance_env["bank1"].id) == [
        ids["O7"],
        ids["O6"],
        ids["O3"],
        ids["O2"],
        ids["O1"],
    ]
    assert ids_of(bank_id=finance_env["bank2"].id) == [ids["O8"], ids["O5"], ids["O4"]]
    assert ids_of(risk="over") == [ids["O7"], ids["O2"]]
    assert ids_of(risk="soon") == [ids["O5"], ids["O1"]]
    assert ids_of(risk="clear") == [ids["O8"], ids["O6"], ids["O4"], ids["O3"]]
    assert ids_of(cost="has") == [ids["O6"], ids["O5"], ids["O1"]]
    assert ids_of(cost="none") == [ids["O8"], ids["O7"], ids["O4"], ids["O3"], ids["O2"]]
    assert ids_of(advance="marked") == [ids["O6"], ids["O4"], ids["O2"], ids["O1"]]
    assert ids_of(advance="unmarked") == [ids["O8"], ids["O7"], ids["O5"], ids["O3"]]
    assert ids_of(q="测试销售乙") == [ids["O4"], ids["O3"]]
    assert ids_of(q="测试客户05") == [ids["O5"]]
    assert ids_of(q="徐汇") == [ids["O6"], ids["O3"]]
    assert ids_of(q="jk2026000005") == [ids["O5"]]
    assert ids_of(q=" 测试销售丙 ") == [ids["O6"], ids["O5"]]
    assert ids_of(q="") == [
        ids["O8"],
        ids["O7"],
        ids["O6"],
        ids["O5"],
        ids["O4"],
        ids["O3"],
        ids["O2"],
        ids["O1"],
    ]
    # % / _ 按字面匹配，不能当通配符命中全部
    assert ids_of(q="%") == [ids["O8"]]
    assert ids_of(q="_") == [ids["O8"]]
    assert ids_of(q="测试客户%_08") == [ids["O8"]]
    # 组合筛选
    assert ids_of(tab="todo", risk="over", advance="unmarked", bank_id=finance_env["bank1"].id) == [
        ids["O7"]
    ]
    assert ids_of(q="不存在关键词") == []

    # 分页：默认排序 id DESC，页间不重不漏
    page1 = client.get(ORDERS, params={"page": 1, "page_size": 3}).json()
    assert [item["id"] for item in page1["items"]] == [ids["O8"], ids["O7"], ids["O6"]]
    assert page1["total"] == 8 and page1["total_orders"] == 8
    page2 = client.get(ORDERS, params={"page": 2, "page_size": 3}).json()
    assert [item["id"] for item in page2["items"]] == [ids["O5"], ids["O4"], ids["O3"]]
    page3 = client.get(ORDERS, params={"page": 3, "page_size": 3}).json()
    assert [item["id"] for item in page3["items"]] == [ids["O2"], ids["O1"]]
    page4 = client.get(ORDERS, params={"page": 4, "page_size": 3}).json()
    assert page4["items"] == [] and page4["total"] == 8
    assert page4["stats"] == stats
    empty = client.get(ORDERS, params={"q": "无结果"}).json()
    assert empty["items"] == [] and empty["total"] == 0
    assert empty["total_orders"] == 8 and empty["stats"] == stats
    assert empty["tabs"] == body["tabs"]

    # selectable-ids：默认排序，仅 selectable=true
    sel = client.get(f"{ORDERS}/selectable-ids").json()
    assert sel == {
        "ids": [ids["O8"], ids["O7"], ids["O6"], ids["O5"], ids["O4"], ids["O2"], ids["O1"]],
        "count": 7,
    }
    assert client.get(f"{ORDERS}/selectable-ids", params={"tab": "done"}).json() == {
        "ids": [],
        "count": 0,
    }
    assert client.get(f"{ORDERS}/selectable-ids", params={"advance": "marked"}).json() == {
        "ids": [ids["O6"], ids["O4"], ids["O2"], ids["O1"]],
        "count": 4,
    }
    assert client.get(
        f"{ORDERS}/selectable-ids", params={"bank_id": finance_env["bank2"].id}
    ).json() == {
        "ids": [ids["O8"], ids["O5"], ids["O4"]],
        "count": 3,
    }
    assert client.get(f"{ORDERS}/selectable-ids", params={"q": "%"}).json() == {
        "ids": [ids["O8"]],
        "count": 1,
    }

    # 非法枚举/分页 → 统一 422 错误体
    bad = client.get(ORDERS, params={"tab": "unknown"})
    assert bad.status_code == 422
    bad_body = bad.json()
    assert bad_body["code"] == 42201
    assert bad_body["message"] == "取值不合法"
    assert bad_body["fieldErrors"]["tab"] == "取值不合法"
    for params in ({"page": 0}, {"page_size": 0}, {"page_size": 101}, {"bank_id": 0}):
        resp = client.get(ORDERS, params=params)
        assert resp.status_code == 422
        assert resp.json()["code"] == 42201
        assert resp.json()["message"]
    too_long = client.get(ORDERS, params={"q": "x" * 65})
    assert too_long.status_code == 422
    assert too_long.json()["fieldErrors"]["q"] == "长度不能超过 64 个字符"


def test_list_stats_only_disbursed_and_detail_due_labels(
    client: TestClient, finance_env: dict
) -> None:
    """已放款才计 KPI；逾期/今天/临期/正常 note 与 due_label 统一。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    _o1, f1 = add_order(db, finance_env, seq=41, advance=False, d0_offset=100)
    _o2, f2 = add_order(db, finance_env, seq=42, advance=True, d0_offset=90)
    _o3, f3 = add_order(db, finance_env, seq=43, advance=False, d0_offset=50)
    _o4, f4 = add_order(db, finance_env, seq=44, advance=False, d0_offset=10)
    _o5, f5 = add_order(db, finance_env, seq=45, disbursed=False, advance=False)
    _o6, f6 = add_order(db, finance_env, seq=46, advance=False, d0_offset=101)

    body = client.get(ORDERS).json()
    stats = body["stats"]
    disbursed = [f1, f2, f3, f4, f6]
    assert stats["bank_total"] == f"{len(disbursed) * 9800:.2f}"
    assert stats["pay_total"] == "41950.00"  # 4 张未标记 8225 + 1 张已标记 9050
    assert stats["pending_count"] == 1
    assert stats["pending_receivable_total"] == "9950.00"
    # f1: 逾期 40/10 天；f2: 今天到期两项；f3: 剩 10 天（非提醒）；f4: 剩 50 天；f6: 逾期 41/11 天
    assert stats["overdue_count"] == 4
    assert stats["soon_count"] == 2
    assert stats["reminder_count"] == 6
    assert stats["oldest_overdue_days"] == 41

    d1 = detail_of(client, f1.id)
    assert d1["receivable_note"] == "逾期 10 天" and d1["payable_note"] == "逾期 40 天"
    assert d1["receivable_state"] == "over" and d1["payable_state"] == "over"
    assert d1["bank"]["due_label"] == f"{(today - timedelta(days=10)):%m-%d} 到期 · 逾期 10 天"
    # f1: D0=today-100, unmarked payable 60 天 → 应付已逾期 40 天；应收 branch 90 天 → 逾期 10 天
    assert d1["payable"]["due_label"] == f"{(today - timedelta(days=40)):%m-%d} 到期 · 逾期 40 天"
    assert d1["timeline"][2]["note"] == "已有逾期 40 天 · 未付 8,225.00 积分 · 未收 9,800.00 积分"
    assert d1["timeline"][3]["state"] == "over"
    assert d1["timeline"][3]["note"] == "未标记垫付 · 60 天 · 未付 8,225.00 积分"
    assert d1["timeline"][4]["state"] == "over"

    d2 = detail_of(client, f2.id)
    assert d2["receivable_state"] == "soon" and d2["receivable_note"] == "今天到期"
    assert d2["payable_state"] == "soon" and d2["payable_note"] == "今天到期"
    assert d2["bank"]["due_label"] == f"{today:%m-%d} 到期 · 今天到期"
    assert d2["payable"]["due_label"] == f"{today:%m-%d} 到期 · 今天到期"
    assert d2["timeline"][2]["note"] == "距到期还有 0 天 · 未付 9,050.00 积分 · 未收 9,800.00 积分"

    d3 = detail_of(client, f3.id)
    assert d3["receivable_state"] == "later" and d3["receivable_note"] == "剩 40 天"
    assert d3["payable_state"] == "later" and d3["payable_note"] == "剩 10 天"
    assert d3["bank"]["due_label"] == f"{(today + timedelta(days=40)):%m-%d} 到期 · 剩 40 天"
    assert d3["timeline"][2]["note"] == "距到期还有 10 天 · 未付 8,225.00 积分 · 未收 9,800.00 积分"

    d5 = detail_of(client, f5.id)
    assert d5["status"] == "wait_disburse"
    assert d5["timeline"][2]["note"] == "待放款登记后确认应收应付并起算提醒"


def test_all_finance_endpoints_require_permission(client: TestClient, finance_env: dict) -> None:
    db: Session = finance_env["db"]
    _order, finance = add_order(db, finance_env, seq=51, advance=False)
    _login_viewer(client)
    today = finance_env["today"].isoformat()
    requests = [
        ("GET", ORDERS, None),
        ("GET", f"{ORDERS}/selectable-ids", None),
        ("GET", f"{ORDERS}/export", None),
        ("GET", f"{ORDERS}/{finance.id}", None),
        ("GET", f"{ORDERS}/{finance.id}/export", None),
        ("POST", f"{ORDERS}/advance-subsidy", {"json": {"mode": "mark", "ids": [finance.id]}}),
        (
            "POST",
            f"{ORDERS}/{finance.id}/receipts",
            {"data": {"item_keys": ["company_pub"], "received_date": today}},
        ),
        (
            "POST",
            f"{ORDERS}/{finance.id}/payments",
            {"data": {"amount": "100.00", "paid_date": today}},
        ),
        ("GET", f"{FINANCE}/settlements/bank", None),
        ("GET", f"{FINANCE}/settlements/employees", None),
        ("GET", f"{FINANCE}/reminders", None),
        ("GET", f"{FINANCE}/reminders/summary", None),
        (
            "PUT",
            f"{FINANCE}/reminders/settings",
            {
                "json": {
                    "employee_non_advance_days": 60,
                    "employee_advance_days": 90,
                    "branches": [],
                }
            },
        ),
    ]
    for method, path, kwargs in requests:
        resp = client.request(method, path, **(kwargs or {}))
        assert resp.status_code == 403, (method, path, resp.text)
        assert resp.json()["code"] == 40301, (method, path, resp.json())
        assert resp.json()["message"] == "无访问权限"
    assert _audits(db, "finance.receipt.create") == []
    assert _audits(db, "finance.payment.create") == []
    assert _audits(db, "finance.advance_subsidy.update") == []
    assert _audits(db, "finance.order.export") == []
    assert _audits(db, "finance.reminder.settings.update") == []


# ---------- 3. 详情：摘录、记录、时间线、已结清/待放款 ----------


def test_detail_pending_secondary_sales_and_fully_settled_records(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]

    _p, pending = add_order(
        db,
        finance_env,
        seq=61,
        disbursed=False,
        advance=True,
        secondary_sales_name="测试销售乙",
        secondary_sales_percent="30.00",
        contribution_locked=True,
    )
    body = detail_of(client, pending.id)
    assert body["status"] == "wait_disburse" and body["selectable"] is True
    bank = body["bank"]
    assert bank["base_label"] == "签单商贷"
    assert bank["commercial_amount"] == "2800000.00"
    assert bank["fund_amount"] == "550000.00"
    assert bank["total_amount"] == "3350000.00"
    assert [item["total"] for item in bank["items"]] == [
        "5040.00",
        "2240.00",
        "1120.00",
        "1050.00",
        "500.00",
    ]
    assert bank["receivable_total"] == "9950.00"
    assert bank["receivable_paid"] == "0.00" and bank["receivable_out"] == "9950.00"
    assert bank["receipt_count"] == 0
    assert bank["last_receipt_date"] is None
    assert bank["last_receipt_channel"] is None and bank["last_receipt_amount"] is None
    assert bank["due_state"] == "pending" and bank["due_date"] is None
    assert bank["due_label"] == "待放款后起算"

    payable = body["payable"]
    assert payable["sign_estimate_total"] == "8350.00"
    assert payable["policy_total"] == "8350.00"
    assert payable["recalc_delta"] is None
    assert payable["recalc_note"] is None
    assert payable["subsidy_estimate"] is True
    assert payable["subsidy_amount"] == "840.00"
    assert payable["payable_total"] == "9190.00"
    assert payable["payable_paid"] == "0.00" and payable["payable_out"] == "9190.00"
    assert payable["due_state"] == "pending" and payable["due_date"] is None
    assert payable["due_label"] == "待放款后起算"
    items = {item["key"]: item for item in payable["items"]}
    assert items["base"]["amount"] == "7000.00"
    assert items["advance_subsidy"]["formula"] == (
        "2,800,000.00 × 0.3‰（财务已标记垫付，按签单商贷预估）"
    )
    assert items["advance_subsidy"]["amount"] == "840.00"
    assert items["advance_subsidy"]["tag"] == "垫付政策"

    excerpt = body["excerpt"]
    assert excerpt["secondary_sales_name"] == "测试销售乙"
    assert excerpt["secondary_sales_contribution_percent"] == "30.00"
    assert excerpt["primary_contribution_percent"] == "70.00"
    assert excerpt["contribution_locked"] is True
    assert excerpt["contract_amount"] == "3350000.00"
    assert excerpt["loan_method"] == "组合贷"
    assert excerpt["loan_amount"] == "3350000.00"
    assert excerpt["commercial_loan_amount"] == "2800000.00"
    assert excerpt["fund_loan_amount"] == "550000.00"
    assert excerpt["officer_name"] == "测试信贷员"
    assert excerpt["follow_up_name"] == "测试跟单人"
    assert excerpt["receiver_name"] == "测试接收人"
    assert excerpt["sales_name"] == "测试销售甲"
    assert excerpt["supervision_agency_name"] is None

    timeline = body["timeline"]
    assert [item["state"] for item in timeline] == [
        "done",
        "pending",
        "today",
        "pending",
        "pending",
    ]
    assert [item["date"] for item in timeline] == [
        (today - timedelta(days=100)).isoformat(),
        None,
        today.isoformat(),
        None,
        None,
    ]
    assert timeline[1]["note"] == "待放款登记后确定应收应付并起算提醒"
    assert timeline[2]["note"] == "待放款登记后确认应收应付并起算提醒"
    assert timeline[3]["title"] == "应付到期" and timeline[3]["note"] == "待放款后起算"
    assert timeline[4]["title"] == "应收到期" and timeline[4]["note"] == "待放款后起算"
    assert body["records"] == []

    # 已结清：带凭证的到账与付款记录合并排序；due_label / 时间线 / selectable
    _s, settled = add_order(db, finance_env, seq=62, advance=False, d0_offset=100)
    seed_receipt(
        db,
        settled,
        received_date=today - timedelta(days=5),
        voucher_name="到账回单.pdf",
        operator_name="测试财务甲",
    )
    seed_payment(
        db,
        settled,
        amount="8225.00",
        paid_date=today - timedelta(days=1),
        voucher_name="付款回单.pdf",
        operator_name="测试财务乙",
    )
    body2 = detail_of(client, settled.id)
    assert body2["status"] == "done" and body2["selectable"] is False
    assert body2["select_disabled_reason"] == "员工应付已结清，垫付补贴标记变更规则待确认"
    assert body2["receivable_state"] == "settled" and body2["payable_state"] == "settled"
    assert body2["bank"]["due_label"] == "应收已结清"
    assert body2["payable"]["due_label"] == "应付已结清"
    assert body2["receivable_paid_pct"] == 100 and body2["payable_paid_pct"] == 100
    records = body2["records"]
    assert [row["kind"] for row in records] == ["payment", "receipt"]
    assert records[0]["date"] == (today - timedelta(days=1)).isoformat()
    assert records[0]["amount"] == "8225.00"
    assert records[0]["type_label"] == "员工付款"
    assert records[0]["party"] == "测试销售甲 · 员工付款"
    assert records[0]["channel"] == "订单详情 · 单笔登记"
    assert records[0]["allocation_text"] == "冲减员工应付积分总额（不按政策项归集）"
    assert records[0]["reference_text"] == "付款回单.pdf（选填）· 单笔登记"
    assert records[0]["operator_name"] == "测试财务乙"
    assert records[1]["date"] == (today - timedelta(days=5)).isoformat()
    assert records[1]["amount"] == "9800.00"
    assert records[1]["type_label"] == "银行到账"
    assert records[1]["party"] == "中信银行上海静安支行"
    assert records[1]["reference_text"] == "到账回单.pdf（选填）· 单笔登记"
    assert records[1]["operator_name"] == "测试财务甲"
    assert records[1]["allocation_text"] == (
        "对公积分 4,950.00 积分 · 对私积分 2,200.00 积分 · 对公补贴 1,100.00 积分 · "
        "阶段政策 1,050.00 积分 · 特别政策 500.00 积分"
    )
    timeline2 = body2["timeline"]
    assert [item["state"] for item in timeline2] == ["done", "done", "today", "done", "done"]
    assert timeline2[2]["note"] == "应收与应付均已结清 · 已移出提醒队列"
    assert timeline2[3]["title"] == "应付到期 · 已结清"
    assert timeline2[3]["note"] == f"原到期 {(today - timedelta(days=40)):%m-%d} · 员工应付已付清"
    assert timeline2[4]["title"] == "应收到期 · 已结清"
    assert timeline2[4]["note"] == f"原到期 {(today - timedelta(days=10)):%m-%d} · 应收已结清"

    missing = client.get(f"{ORDERS}/99999999")
    assert missing.status_code == 404
    assert missing.json()["code"] == 40401
    assert missing.json()["message"] == "财务订单不存在"


# ---------- 写操作 helper ----------


def _post_receipt(
    client: TestClient,
    finance_id: int,
    *,
    item_keys: list[str] | None = None,
    received_date: str | None = None,
    remark: str | None = None,
    voucher: tuple[str, bytes, str] | None = None,
):
    data: dict[str, object] = {}
    if item_keys is not None:
        data["item_keys"] = item_keys
    if received_date is not None:
        data["received_date"] = received_date
    if remark is not None:
        data["remark"] = remark
    files = {"voucher": voucher} if voucher is not None else None
    return client.post(f"{ORDERS}/{finance_id}/receipts", data=data, files=files)


def _post_payment(
    client: TestClient,
    finance_id: int,
    *,
    amount: str | None = None,
    paid_date: str | None = None,
    remark: str | None = None,
    voucher: tuple[str, bytes, str] | None = None,
):
    data: dict[str, object] = {}
    if amount is not None:
        data["amount"] = amount
    if paid_date is not None:
        data["paid_date"] = paid_date
    if remark is not None:
        data["remark"] = remark
    files = {"voucher": voucher} if voucher is not None else None
    return client.post(f"{ORDERS}/{finance_id}/payments", data=data, files=files)


def _count(db: Session, model, **filters: object) -> int:
    db.expire_all()
    stmt = select(func.count()).select_from(model)
    for key, value in filters.items():
        stmt = stmt.where(getattr(model, key) == value)
    return int(db.scalar(stmt) or 0)


# ---------- 4. 批量垫付补贴 ----------


def test_advance_subsidy_batch_mark_unmark_skip_and_audit(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    _oa, a = add_order(db, finance_env, seq=71, advance=False, d0_offset=88)
    _ob, b = add_order(db, finance_env, seq=72, disbursed=False, advance=False)
    _oc, c = add_order(db, finance_env, seq=73, advance=False, d0_offset=88)  # 已付清未标记
    seed_payment(db, c, amount="8225.00", paid_date=today - timedelta(days=1))
    _od, d = add_order(db, finance_env, seq=74, advance=True, d0_offset=88)  # 已付清已标记
    seed_payment(db, d, amount="9050.00", paid_date=today - timedelta(days=1))

    before_a = detail_of(client, a.id)
    assert before_a["advance_subsidy"] is False
    assert before_a["payable_total"] == "8225.00" and before_a["payable_out"] == "8225.00"
    assert before_a["payable_due_date"] == (today - timedelta(days=28)).isoformat()
    assert before_a["payable_state"] == "over" and before_a["payable_note"] == "逾期 28 天"

    resp = client.post(
        f"{ORDERS}/advance-subsidy",
        json={"mode": "mark", "ids": [a.id, b.id, c.id, d.id, a.id]},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["mode"] == "mark"
    assert body["changed_count"] == 2 and body["skipped_count"] == 2
    assert body["delta_total"] == "1665.00"
    assert [row["finance_order_id"] for row in body["changed"]] == [a.id, b.id]
    assert body["changed"][0] == {
        "finance_order_id": a.id,
        "finance_no": "FD-JK2026000071",
        "advance_subsidy": True,
        "subsidy_amount": "825.00",
        "payable_total": "9050.00",
        "payable_out": "9050.00",
        "payable_due_date": (today + timedelta(days=2)).isoformat(),
        "is_estimate": False,
        "payable_state": "soon",
        "payable_note": "剩 2 天",
    }
    assert body["changed"][1] == {
        "finance_order_id": b.id,
        "finance_no": "FD-JK2026000072",
        "advance_subsidy": True,
        "subsidy_amount": "840.00",
        "payable_total": "9190.00",
        "payable_out": "9190.00",
        "payable_due_date": None,
        "is_estimate": True,
        "payable_state": "pending",
        "payable_note": "待放款后起算",
    }
    assert body["skipped"] == [
        {
            "finance_order_id": c.id,
            "finance_no": "FD-JK2026000073",
            "reason": "员工应付已结清，不可变更垫付补贴",
        },
        {
            "finance_order_id": d.id,
            "finance_no": "FD-JK2026000074",
            "reason": "已标记，无需重复处理",
        },
    ]

    db.expire_all()
    fa = db.get(FinanceOrder, a.id)
    fb = db.get(FinanceOrder, b.id)
    fc = db.get(FinanceOrder, c.id)
    fd = db.get(FinanceOrder, d.id)
    assert fa is not None and fb is not None and fc is not None and fd is not None
    assert fa.advance_subsidy is True
    assert fa.advance_subsidy_updated_by == 1
    assert fa.advance_subsidy_updated_by_name == "陈知行"
    assert fa.advance_subsidy_updated_at is not None
    assert fb.advance_subsidy is True
    assert fc.advance_subsidy is False and fc.advance_subsidy_updated_at is None
    assert fd.advance_subsidy is True

    audits = _audits(db, "finance.advance_subsidy.update")
    assert len(audits) == 2
    first = audits[0]
    assert first.module == "财务订单"
    assert first.action == "变更垫付补贴"
    assert first.action_code == "finance.advance_subsidy.update"
    assert first.object_type == "finance_order"
    assert first.object_id == str(a.id)
    assert first.object_name == fa.order_no
    before_json, after_json = first.before_json or {}, first.after_json or {}
    for key in (
        "advance_subsidy",
        "subsidy_amount",
        "payable_total",
        "payable_out",
        "payable_due_date",
        "reason",
    ):
        assert key in before_json and key in after_json
    assert before_json["advance_subsidy"] is False
    assert before_json["subsidy_amount"] == "0.00"
    assert before_json["payable_total"] == "8225.00"
    assert before_json["payable_out"] == "8225.00"
    assert before_json["payable_due_date"] == (today - timedelta(days=28)).isoformat()
    assert after_json["advance_subsidy"] is True
    assert after_json["subsidy_amount"] == "825.00"
    assert after_json["payable_total"] == "9050.00"
    assert after_json["payable_out"] == "9050.00"
    assert after_json["payable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert after_json["reason"] == "财务标记垫付补贴"
    assert audits[1].object_id == str(b.id)

    # 银行应收不变；应付/到期日/时间线重算
    after_a = detail_of(client, a.id)
    assert after_a["advance_subsidy"] is True
    assert after_a["receivable_total"] == "9800.00" and after_a["receivable_paid"] == "0.00"
    assert after_a["receivable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert after_a["payable_total"] == "9050.00" and after_a["payable_out"] == "9050.00"
    assert after_a["advance_subsidy_amount"] == "825.00"
    assert after_a["payable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert after_a["payable_state"] == "soon" and after_a["payable_note"] == "剩 2 天"
    assert after_a["timeline"][3]["note"] == "已标记垫付 · 90 天 · 未付 9,050.00 积分"
    after_b = detail_of(client, b.id)
    assert after_b["payable_due_date"] is None and after_b["payable_state"] == "pending"
    assert after_b["payable_total"] == "9190.00"

    # 重复 mark：跳过、不重复写审计、delta 0.00
    repeat = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [a.id]})
    assert repeat.status_code == 200
    assert repeat.json()["changed"] == []
    assert repeat.json()["delta_total"] == "0.00"
    assert repeat.json()["skipped"] == [
        {
            "finance_order_id": a.id,
            "finance_no": "FD-JK2026000071",
            "reason": "已标记，无需重复处理",
        }
    ]
    assert len(_audits(db, "finance.advance_subsidy.update")) == 2

    # unmark：b 恢复待放款预估；c 未标记先跳过；d 已付清不可变更
    unmark = client.post(
        f"{ORDERS}/advance-subsidy",
        json={"mode": "unmark", "ids": [b.id, c.id, d.id]},
    )
    assert unmark.status_code == 200, unmark.text
    unmark_body = unmark.json()
    assert unmark_body["mode"] == "unmark"
    assert unmark_body["changed_count"] == 1 and unmark_body["skipped_count"] == 2
    assert unmark_body["delta_total"] == "-840.00"
    assert unmark_body["changed"][0] == {
        "finance_order_id": b.id,
        "finance_no": "FD-JK2026000072",
        "advance_subsidy": False,
        "subsidy_amount": "0.00",
        "payable_total": "8350.00",
        "payable_out": "8350.00",
        "payable_due_date": None,
        "is_estimate": True,
        "payable_state": "pending",
        "payable_note": "待放款后起算",
    }
    assert [row["reason"] for row in unmark_body["skipped"]] == [
        "未标记，无需重复处理",
        "员工应付已结清，不可变更垫付补贴",
    ]
    assert len(_audits(db, "finance.advance_subsidy.update")) == 3

    # unmark a → 恢复未标记状态与 60 天到期日
    unmark_a = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "unmark", "ids": [a.id]})
    assert unmark_a.status_code == 200
    assert unmark_a.json()["delta_total"] == "-825.00"
    assert (
        unmark_a.json()["changed"][0]["payable_due_date"]
        == (today - timedelta(days=28)).isoformat()
    )
    assert unmark_a.json()["changed"][0]["payable_state"] == "over"
    assert unmark_a.json()["changed"][0]["payable_note"] == "逾期 28 天"
    assert len(_audits(db, "finance.advance_subsidy.update")) == 4
    db.expire_all()
    fa = db.get(FinanceOrder, a.id)
    fd = db.get(FinanceOrder, d.id)
    assert fa is not None and fa.advance_subsidy is False
    assert fd is not None and fd.advance_subsidy is True

    # 校验失败：空 ids / 非法 mode / 超过 500 个
    empty = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": []})
    assert empty.status_code == 422
    assert empty.json()["code"] == 42201
    assert empty.json()["fieldErrors"]["ids"] == "请选择要处理的财务订单"
    bad_mode = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "toggle", "ids": [a.id]})
    assert bad_mode.status_code == 422
    assert bad_mode.json()["code"] == 42201
    assert bad_mode.json()["fieldErrors"]["mode"] == "取值不合法"
    too_many = client.post(
        f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": list(range(1, 503))}
    )
    assert too_many.status_code == 422
    assert too_many.json()["fieldErrors"]["ids"] == "单次最多处理 500 张财务订单"
    bad_ids = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [a.id, "x"]})
    assert bad_ids.status_code == 422
    assert bad_ids.json()["fieldErrors"]["ids"] == "财务订单 ID 格式不正确"

    # 不存在的 id → 404，整批不生效、不写审计
    missing = client.post(
        f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [a.id, 99999999]}
    )
    assert missing.status_code == 404
    assert missing.json()["code"] == 40401
    assert missing.json()["message"] == "财务订单不存在"
    assert len(_audits(db, "finance.advance_subsidy.update")) == 4
    db.expire_all()
    fa = db.get(FinanceOrder, a.id)
    assert fa is not None and fa.advance_subsidy is False


# ---------- 5. 单笔登记银行回款 ----------


def test_receipts_register_items_settle_errors_and_audit(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=81, advance=False, d0_offset=88)

    # 提醒初始包含应付（逾期 28 天）与应收（剩 2 天）
    initial_reminders = client.get(f"{FINANCE}/reminders").json()
    assert {item["key"] for item in initial_reminders["items"]} == {
        f"pay-{order.id}",
        f"recv-{order.id}",
    }
    recv_before = next(
        item for item in initial_reminders["items"] if item["key"] == f"recv-{order.id}"
    )
    assert recv_before["outstanding"] == "9800.00"
    assert recv_before["state"] == "soon" and recv_before["note"] == "剩 2 天"

    # 未知项 / 空项 / 未来日期 / 非法日期格式：422，且不落库不写审计
    unknown = _post_receipt(
        client, order.id, item_keys=["unknown"], received_date=today.isoformat()
    )
    assert unknown.status_code == 422
    assert unknown.json()["code"] == 42253
    assert unknown.json()["fieldErrors"]["item_keys"] == "所选应收结算项不存在"
    empty = _post_receipt(client, order.id, received_date=today.isoformat())
    assert empty.status_code == 422
    assert empty.json()["code"] == 42253
    assert empty.json()["fieldErrors"]["item_keys"] == "请选择本次结清的应收结算项"
    empty_value = _post_receipt(client, order.id, item_keys=[""], received_date=today.isoformat())
    assert empty_value.status_code == 422
    assert empty_value.json()["fieldErrors"]["item_keys"] == "请选择本次结清的应收结算项"
    future = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=(today + timedelta(days=1)).isoformat(),
    )
    assert future.status_code == 422
    assert future.json()["code"] == 42253
    assert future.json()["fieldErrors"]["received_date"] == "到账日期不能晚于今天"
    bad_date = _post_receipt(
        client, order.id, item_keys=["company_pub"], received_date="2026-13-40"
    )
    assert bad_date.status_code == 422
    assert bad_date.json()["code"] == 42201
    assert bad_date.json()["fieldErrors"]["received_date"] == "日期或时间格式不正确"
    assert _count(db, FinanceReceipt) == 0
    assert _count(db, FinanceReceivableSettlement) == 0
    assert _audits(db, "finance.receipt.create") == []

    # 第一笔：整项结清对公积分 4,950
    received1 = today - timedelta(days=1)
    first = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=received1.isoformat(),
        remark=" 测试到账 ",
    )
    assert first.status_code == 201, first.text
    body = first.json()
    items = {item["key"]: item for item in body["bank"]["items"]}
    assert items["company_pub"]["paid"] == "4950.00"
    assert items["company_pub"]["outstanding"] == "0.00"
    assert items["company_pub"]["settled"] is True
    assert items["company_pub"]["settled_at"].endswith("+08:00")
    assert items["company_pri"]["settled"] is False
    assert body["receivable_total"] == "9800.00"
    assert body["receivable_paid"] == "4950.00" and body["receivable_out"] == "4850.00"
    assert body["receivable_paid_pct"] == 51
    assert body["status"] == "partial"
    assert body["advance_subsidy"] is False
    assert body["bank"]["receipt_count"] == 1
    assert body["bank"]["last_receipt_date"] == received1.isoformat()
    assert body["bank"]["last_receipt_amount"] == "4950.00"
    assert body["bank"]["last_receipt_channel"] == "订单详情 · 单笔登记"
    records = body["records"]
    assert len(records) == 1
    assert records[0]["kind"] == "receipt"
    assert records[0]["date"] == received1.isoformat()
    assert records[0]["amount"] == "4950.00"
    assert records[0]["type_label"] == "银行到账"
    assert records[0]["party"] == "中信银行上海静安支行"
    assert records[0]["allocation_text"] == "对公积分 4,950.00 积分"
    assert records[0]["reference_text"] == "未上传凭证（选填）· 单笔登记"
    assert records[0]["operator_name"] == "陈知行"

    db.expire_all()
    receipts = list(
        db.scalars(select(FinanceReceipt).where(FinanceReceipt.finance_order_id == order.id))
    )
    assert len(receipts) == 1
    receipt = receipts[0]
    assert receipt.receipt_no == f"RC-{received1:%Y%m%d}-{receipt.id:04d}"
    assert re.fullmatch(rf"RC-{received1:%Y%m%d}-\d{{4}}", receipt.receipt_no)
    assert receipt.amount == Decimal("4950.00")
    assert receipt.received_date == received1
    assert receipt.remark == "测试到账"
    assert receipt.voucher_storage is None and receipt.voucher_key is None
    assert receipt.voucher_name is None
    assert receipt.operator_id == 1 and receipt.operator_name == "陈知行"
    assert receipt.created_at is not None
    settlements = list(
        db.scalars(
            select(FinanceReceivableSettlement).where(
                FinanceReceivableSettlement.finance_order_id == order.id
            )
        )
    )
    assert len(settlements) == 1
    assert settlements[0].item_key == "company_pub"
    assert settlements[0].item_name == "对公积分"
    assert settlements[0].amount == Decimal("4950.00")
    assert settlements[0].receipt_id == receipt.id
    assert settlements[0].settled_at is not None

    audits = _audits(db, "finance.receipt.create")
    assert len(audits) == 1
    audit = audits[0]
    assert audit.module == "财务订单" and audit.action == "登记银行回款"
    assert audit.object_type == "finance_order"
    assert audit.object_id == str(order.id)
    assert audit.object_name == order.order_no
    after = audit.after_json or {}
    assert after["receipt_no"] == receipt.receipt_no
    assert after["amount"] == "4950.00"
    assert after["item_keys"] == ["company_pub"]
    assert after["items"] == [{"key": "company_pub", "name": "对公积分", "amount": "4950.00"}]
    assert after["received_date"] == received1.isoformat()
    assert after["remark"] == "测试到账"
    assert after["voucher_name"] is None
    assert receipt.receipt_no in (audit.detail_summary or "")

    # 部分结清后提醒仍在，未收余额同步减少为 4,850.00
    after_first_reminders = client.get(f"{FINANCE}/reminders").json()
    recv_after_first = next(
        item for item in after_first_reminders["items"] if item["key"] == f"recv-{order.id}"
    )
    assert recv_after_first["outstanding"] == "4850.00"
    assert recv_after_first["state"] == "soon" and recv_after_first["note"] == "剩 2 天"

    # 重复结清同一项（部分已结清）→ 40943，不产生重复记录
    duplicate = _post_receipt(
        client, order.id, item_keys=["company_pub"], received_date=today.isoformat()
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == 40943
    assert duplicate.json()["message"] == "部分结算项已结清，请刷新后重试"
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 1
    assert _count(db, FinanceReceivableSettlement, finance_order_id=order.id) == 1
    assert len(_audits(db, "finance.receipt.create")) == 1

    # 第二笔：结清剩余四项，应收全部到账
    rest = ["company_pri", "company_sub", "stage", "special"]
    second = _post_receipt(client, order.id, item_keys=rest, received_date=today.isoformat())
    assert second.status_code == 201, second.text
    body2 = second.json()
    assert body2["receivable_paid"] == "9800.00" and body2["receivable_out"] == "0.00"
    assert body2["receivable_paid_pct"] == 100
    assert body2["receivable_state"] == "settled"
    assert body2["bank"]["due_label"] == "应收已结清"
    assert body2["bank"]["receipt_count"] == 2
    assert body2["bank"]["last_receipt_date"] == today.isoformat()
    assert body2["bank"]["last_receipt_amount"] == "4850.00"
    assert body2["status"] == "partial"  # 应付未结但应收已收
    assert body2["timeline"][4]["title"] == "应收到期 · 已结清"
    # 应收结清后提醒队列只剩员工应付一项
    after_second_reminders = client.get(f"{FINANCE}/reminders").json()
    assert [item["key"] for item in after_second_reminders["items"]] == [f"pay-{order.id}"]
    assert after_second_reminders["stats"]["receivable_count"] == 0
    assert after_second_reminders["stats"]["payable_count"] == 1
    records2 = body2["records"]
    assert [row["amount"] for row in records2] == ["4850.00", "4950.00"]
    assert records2[0]["date"] == today.isoformat()
    assert records2[0]["allocation_text"] == (
        "对私积分 2,200.00 积分 · 对公补贴 1,100.00 积分 · 阶段政策 1,050.00 积分 · "
        "特别政策 500.00 积分"
    )
    assert records2[1]["amount"] == "4950.00"
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 2
    assert _count(db, FinanceReceivableSettlement, finance_order_id=order.id) == 5
    assert len(_audits(db, "finance.receipt.create")) == 2

    # 已全部结清后再登记 → 40942
    after_settled = _post_receipt(
        client, order.id, item_keys=["company_pub"], received_date=today.isoformat()
    )
    assert after_settled.status_code == 409
    assert after_settled.json()["code"] == 40942
    assert after_settled.json()["message"] == "本单应收已结清"
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 2

    # 重复 item_keys 去重保序：只生成一条结算项/一笔回款
    _o2, order2 = add_order(db, finance_env, seq=82, advance=False, d0_offset=88)
    dup = _post_receipt(
        client, order2.id, item_keys=["stage", "stage", "special"], received_date=today.isoformat()
    )
    assert dup.status_code == 201, dup.text
    dup_body = dup.json()
    assert dup_body["receivable_paid"] == "1550.00" and dup_body["receivable_out"] == "8250.00"
    assert dup_body["bank"]["last_receipt_amount"] == "1550.00"
    assert dup_body["records"][0]["allocation_text"] == (
        "阶段政策 1,050.00 积分 · 特别政策 500.00 积分"
    )
    db.expire_all()
    dup_receipt = db.scalar(
        select(FinanceReceipt).where(FinanceReceipt.finance_order_id == order2.id)
    )
    assert dup_receipt is not None and dup_receipt.amount == Decimal("1550.00")
    dup_rows = list(
        db.scalars(
            select(FinanceReceivableSettlement).where(
                FinanceReceivableSettlement.finance_order_id == order2.id
            )
        )
    )
    assert sorted(row.item_key for row in dup_rows) == ["special", "stage"]

    # 未放款订单 → 40941
    _o3, pending = add_order(db, finance_env, seq=83, disbursed=False, advance=False)
    not_disbursed = _post_receipt(
        client, pending.id, item_keys=["company_pub"], received_date=today.isoformat()
    )
    assert not_disbursed.status_code == 409
    assert not_disbursed.json()["code"] == 40941
    assert not_disbursed.json()["message"] == "订单未放款，暂不能登记回款"

    # 不存在的财务订单 → 404
    missing = _post_receipt(
        client, 99999999, item_keys=["company_pub"], received_date=today.isoformat()
    )
    assert missing.status_code == 404
    assert missing.json()["code"] == 40401
    assert missing.json()["message"] == "财务订单不存在"


def test_receipt_voucher_validation_storage_and_cleanup(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    tmp_path = finance_env["tmp_path"]
    today: date = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=84, advance=False, d0_offset=88)
    received = today.isoformat()

    def assert_voucher_error(response, message: str) -> None:
        assert response.status_code == 422, response.text
        assert response.json()["code"] == 42252
        assert response.json()["fieldErrors"]["voucher"] == message
        assert response.json()["message"] == message

    # 错误类型 / 伪造内容 / 空文件 / 超限：422 fieldErrors.voucher
    assert_voucher_error(
        _post_receipt(
            client,
            order.id,
            item_keys=["company_pub"],
            received_date=received,
            voucher=("凭证.txt", b"hello", "text/plain"),
        ),
        "仅支持 PDF/JPG/PNG/WebP",
    )
    assert_voucher_error(
        _post_receipt(
            client,
            order.id,
            item_keys=["company_pub"],
            received_date=received,
            voucher=("伪造.png", b"not a png", "image/png"),
        ),
        "凭证内容与扩展名不匹配",
    )
    assert_voucher_error(
        _post_receipt(
            client,
            order.id,
            item_keys=["company_pub"],
            received_date=received,
            voucher=("空白.pdf", b"", "application/pdf"),
        ),
        "凭证不能为空",
    )
    assert_voucher_error(
        _post_receipt(
            client,
            order.id,
            item_keys=["company_pub"],
            received_date=received,
            voucher=("大文件.pdf", b"%PDF-1.4\n" + b"0" * (10 * 1024 * 1024), "application/pdf"),
        ),
        "凭证不能超过 10MB",
    )
    assert_voucher_error(
        _post_receipt(
            client,
            order.id,
            item_keys=["company_pub"],
            received_date=received,
            voucher=("凭证.pdf", b"%PDF-1.4\n fake", "text/plain"),
        ),
        "凭证类型不受支持",
    )
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 0
    assert _audits(db, "finance.receipt.create") == []
    assert list(tmp_path.rglob("*")) == []

    # 合法 PNG：落本地 finance/ 下，保存 storage/key/name，审计带 voucher_name
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    ok = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=received,
        voucher=("到账凭证.png", png_bytes, "image/png"),
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["records"][0]["reference_text"] == "到账凭证.png（选填）· 单笔登记"
    db.expire_all()
    receipt = db.scalar(select(FinanceReceipt).where(FinanceReceipt.finance_order_id == order.id))
    assert receipt is not None
    assert receipt.voucher_storage == "local"
    assert receipt.voucher_key is not None
    assert receipt.voucher_key.startswith("finance/") and receipt.voucher_key.endswith(".png")
    assert receipt.voucher_name == "到账凭证.png"
    saved = tmp_path / receipt.voucher_key
    assert saved.is_file() and saved.read_bytes() == png_bytes
    audit = _audits(db, "finance.receipt.create")[-1]
    assert (audit.after_json or {})["voucher_name"] == "到账凭证.png"

    # 业务失败（选中已结清项）不得新增文件或 DB 记录
    files_before = sorted(str(path) for path in tmp_path.rglob("*"))
    failed = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=received,
        voucher=("不应保存.png", png_bytes, "image/png"),
    )
    assert failed.status_code == 409
    assert failed.json()["code"] == 40943
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 1
    assert sorted(str(path) for path in tmp_path.rglob("*")) == files_before
    assert len(_audits(db, "finance.receipt.create")) == 1


# ---------- 6. 登记员工付款 ----------


def test_payments_register_partial_full_errors_voucher_and_audit(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    tmp_path = finance_env["tmp_path"]
    today: date = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=91, advance=False, d0_offset=58)
    # 未标记：D0 = today-58 → 应付 60 天到期 = today+2（剩 2 天）；应收 90 天 = today+32
    pdf_bytes = b"%PDF-1.4\n" + b"test voucher"
    first = _post_payment(
        client,
        order.id,
        amount="4000.00",
        paid_date=(today - timedelta(days=1)).isoformat(),
        remark=" 测试付款 ",
        voucher=("付款回单.pdf", pdf_bytes, "application/pdf"),
    )
    assert first.status_code == 201, first.text
    body = first.json()
    assert body["payable_total"] == "8225.00"
    assert body["payable_paid"] == "4000.00" and body["payable_out"] == "4225.00"
    assert body["payable_paid_pct"] == 49
    assert body["status"] == "partial"
    assert body["payable_state"] == "soon" and body["payable_note"] == "剩 2 天"
    assert body["payable_due_date"] == (today + timedelta(days=2)).isoformat()
    records = body["records"]
    assert len(records) == 1
    assert records[0]["kind"] == "payment"
    assert records[0]["type_label"] == "员工付款"
    assert records[0]["date"] == (today - timedelta(days=1)).isoformat()
    assert records[0]["amount"] == "4000.00"
    assert records[0]["party"] == "测试销售甲 · 员工付款"
    assert records[0]["channel"] == "订单详情 · 单笔登记"
    assert records[0]["allocation_text"] == "冲减员工应付积分总额（不按政策项归集）"
    assert records[0]["reference_text"] == "付款回单.pdf（选填）· 单笔登记"
    assert records[0]["operator_name"] == "陈知行"

    db.expire_all()
    payment = db.scalar(select(FinancePayment).where(FinancePayment.finance_order_id == order.id))
    assert payment is not None
    assert re.fullmatch(rf"PAY-{(today - timedelta(days=1)):%Y%m%d}-\d{{4}}", payment.payment_no)
    assert payment.amount == Decimal("4000.00")
    assert payment.paid_date == today - timedelta(days=1)
    assert payment.remark == "测试付款"
    assert payment.voucher_storage == "local"
    assert payment.voucher_key is not None and payment.voucher_key.startswith("finance/")
    assert payment.voucher_name == "付款回单.pdf"
    assert (tmp_path / payment.voucher_key).is_file()
    assert payment.operator_id == 1 and payment.operator_name == "陈知行"

    audits = _audits(db, "finance.payment.create")
    assert len(audits) == 1
    audit = audits[0]
    assert audit.module == "财务订单" and audit.action == "登记员工付款"
    assert audit.object_type == "finance_order"
    assert audit.object_id == str(order.id)
    assert audit.object_name == order.order_no
    after = audit.after_json or {}
    assert after["payment_no"] == payment.payment_no
    assert after["amount"] == "4000.00"
    assert after["paid_date"] == (today - timedelta(days=1)).isoformat()
    assert after["remaining"] == "4225.00"
    assert after["voucher_name"] == "付款回单.pdf"
    assert payment.payment_no in (audit.detail_summary or "")

    # 到期提醒同步：该单应付项仍在提醒队列，余额为 4,225.00
    reminders = client.get(f"{FINANCE}/reminders").json()
    assert [item["key"] for item in reminders["items"]] == [f"pay-{order.id}"]
    assert reminders["items"][0]["outstanding"] == "4225.00"
    assert reminders["items"][0]["state"] == "soon"
    assert reminders["items"][0]["note"] == "剩 2 天"

    # 员工结算同步：付款记录与未付余额实时归集
    employees = client.get(f"{FINANCE}/settlements/employees").json()
    assert employees["stats"]["payment_count"] == 1
    assert employees["stats"]["payable_paid"] == "4000.00"
    assert employees["stats"]["payable_out"] == "4225.00"
    assert employees["stats"]["employees_with_out"] == 1
    emp_group = employees["groups"][0]
    assert emp_group["employee_key"] == "u:101"
    assert emp_group["payable_total"] == "8225.00"
    assert emp_group["payable_paid"] == "4000.00"
    assert emp_group["payable_out"] == "4225.00"
    assert emp_group["payment_count"] == 1
    assert emp_group["payments"][0]["payment_no"] == payment.payment_no
    assert emp_group["payments"][0]["amount"] == "4000.00"
    assert emp_group["orders"][0]["payable_out"] == "4225.00"

    # 超付 → 422（中文文案含千分位未付余额）
    over = _post_payment(client, order.id, amount="5000.00", paid_date=today.isoformat())
    assert over.status_code == 422
    assert over.json()["code"] == 42253
    assert over.json()["fieldErrors"]["amount"] == "本次付款不能超过未付积分 4,225.00 积分"

    # 0 / 负数 / 三位小数 / 非数字 / 空值 → 422
    for raw, message in (
        ("0", "本次付款积分需大于 0"),
        ("-10", "本次付款积分需大于 0"),
        ("-0.01", "本次付款积分需大于 0"),
        ("10.123", "请输入正确的积分数值（最多两位小数）"),
        ("abc", "请输入正确的积分数值（最多两位小数）"),
        ("1e3", "请输入正确的积分数值（最多两位小数）"),
    ):
        resp = _post_payment(client, order.id, amount=raw, paid_date=today.isoformat())
        assert resp.status_code == 422, (raw, resp.text)
        assert resp.json()["code"] == 42253, (raw, resp.text)
        assert resp.json()["fieldErrors"]["amount"] == message, raw
    empty_amount = _post_payment(client, order.id, amount="", paid_date=today.isoformat())
    assert empty_amount.status_code == 422
    assert empty_amount.json()["code"] == 42201
    assert empty_amount.json()["fieldErrors"]["amount"] == "该字段为必填项"

    # 未来日期 / 非法日期格式
    future = _post_payment(
        client,
        order.id,
        amount="100.00",
        paid_date=(today + timedelta(days=1)).isoformat(),
    )
    assert future.status_code == 422
    assert future.json()["code"] == 42253
    assert future.json()["fieldErrors"]["paid_date"] == "付款日期不能晚于今天"
    bad_date = _post_payment(client, order.id, amount="100.00", paid_date="2026-02-30")
    assert bad_date.status_code == 422
    assert bad_date.json()["code"] == 42201
    assert bad_date.json()["fieldErrors"]["paid_date"] == "日期或时间格式不正确"
    missing_amount = _post_payment(client, order.id, paid_date=today.isoformat())
    assert missing_amount.status_code == 422
    assert missing_amount.json()["code"] == 42201
    assert missing_amount.json()["fieldErrors"]["amount"] == "该字段为必填项"
    assert _count(db, FinancePayment, finance_order_id=order.id) == 1
    assert len(_audits(db, "finance.payment.create")) == 1

    # 第二笔结清剩余 4,225.00
    second = _post_payment(client, order.id, amount="4225.00", paid_date=today.isoformat())
    assert second.status_code == 201, second.text
    body2 = second.json()
    assert body2["payable_paid"] == "8225.00" and body2["payable_out"] == "0.00"
    assert body2["payable_paid_pct"] == 100
    assert body2["payable_state"] == "settled"
    assert body2["payable"]["due_label"] == "应付已结清"
    assert body2["status"] == "partial"  # 应收未结，但已发生付款
    assert [row["date"] for row in body2["records"]] == [
        today.isoformat(),
        (today - timedelta(days=1)).isoformat(),
    ]
    assert body2["records"][0]["reference_text"] == "未上传附件（选填）· 单笔登记"
    assert body2["records"][0]["amount"] == "4225.00"
    assert body2["records"][1]["amount"] == "4000.00"
    assert _count(db, FinancePayment, finance_order_id=order.id) == 2
    assert len(_audits(db, "finance.payment.create")) == 2

    # 提醒项随之关闭
    reminders2 = client.get(f"{FINANCE}/reminders").json()
    assert reminders2["items"] == [] and reminders2["stats"]["total_count"] == 0

    # 员工结算同步：已付清，付款记录按日期倒序
    employees2 = client.get(f"{FINANCE}/settlements/employees").json()
    assert employees2["stats"]["payment_count"] == 2
    assert employees2["stats"]["payable_paid"] == "8225.00"
    assert employees2["stats"]["payable_out"] == "0.00"
    assert employees2["stats"]["unpaid_order_count"] == 0
    assert employees2["stats"]["employees_with_out"] == 0
    emp_group2 = employees2["groups"][0]
    assert emp_group2["payable_out"] == "0.00"
    assert emp_group2["due_state"] == "none" and emp_group2["due_main"] == "无逾期"
    assert [row["amount"] for row in emp_group2["payments"]] == ["4225.00", "4000.00"]

    # 再次付款（含顺序重试）→ 40945，不产生重复记录
    for attempt in ("1.00", "4225.00"):
        again = _post_payment(client, order.id, amount=attempt, paid_date=today.isoformat())
        assert again.status_code == 409
        assert again.json()["code"] == 40945
        assert again.json()["message"] == "本单应付已结清"
    assert _count(db, FinancePayment, finance_order_id=order.id) == 2
    assert len(_audits(db, "finance.payment.create")) == 2

    # 未放款 → 40944
    _o2, pending = add_order(db, finance_env, seq=92, disbursed=False, advance=False)
    not_disbursed = _post_payment(client, pending.id, amount="100.00", paid_date=today.isoformat())
    assert not_disbursed.status_code == 409
    assert not_disbursed.json()["code"] == 40944
    assert not_disbursed.json()["message"] == "订单未放款，暂不能登记付款"
    assert _count(db, FinancePayment, finance_order_id=pending.id) == 0

    # 不存在的订单 → 404
    missing = _post_payment(client, 99999999, amount="100.00", paid_date=today.isoformat())
    assert missing.status_code == 404
    assert missing.json()["code"] == 40401
    assert missing.json()["message"] == "财务订单不存在"


# ---------- 8. 到期提醒与规则设置 ----------


def test_reminders_defaults_settings_recalc_audit_and_validation(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    b1 = finance_env["b1"]
    b3 = finance_env["b3"]

    empty = client.get(f"{FINANCE}/reminders")
    assert empty.status_code == 200
    assert empty.json() == {
        "today": today.isoformat(),
        "settings": {
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "advance_subsidy_rate": "0.3",
            "updated_by_name": None,
            "updated_at": None,
            "branches": [],
        },
        "stats": {
            "total_count": 0,
            "payable_count": 0,
            "receivable_count": 0,
            "overdue_count": 0,
            "soon_count": 0,
            "overdue_amount": "0.00",
            "soon_amount": "0.00",
            "overdue_earliest_due": None,
            "soon_nearest_due": None,
            "overdue_earliest_days": None,
            "soon_nearest_days": None,
        },
        "items": [],
    }
    assert client.get(f"{FINANCE}/reminders/summary").json() == {
        "reminder_count": 0,
        "overdue_count": 0,
        "soon_count": 0,
    }

    _o1, p1 = add_order(db, finance_env, seq=101, advance=False, d0_offset=58)
    _o2, p2 = add_order(db, finance_env, seq=102, advance=True, d0_offset=92)
    _o3, p3 = add_order(
        db,
        finance_env,
        seq=103,
        advance=False,
        d0_offset=65,
        sales_id=102,
        sales_name="测试销售乙",
        branch_id=b3,
    )
    _o4, p4 = add_order(db, finance_env, seq=104, advance=False, d0_offset=100, branch_id=b3)
    settle_order(db, p4, payable_amount="8225.00")
    _o5, p5 = add_order(db, finance_env, seq=105, disbursed=False, advance=False, branch_id=b3)
    _o6, p6 = add_order(db, finance_env, seq=106, advance=True, d0_offset=86, branch_id=b3)

    body = client.get(f"{FINANCE}/reminders").json()
    assert body["today"] == today.isoformat()
    settings = body["settings"]
    assert settings["employee_non_advance_days"] == 60
    assert settings["employee_advance_days"] == 90
    assert settings["advance_subsidy_rate"] == "0.3"
    assert settings["updated_by_name"] is None and settings["updated_at"] is None
    assert settings["branches"] == [
        {
            "branch_id": b1,
            "institution_name": "中信银行上海静安支行",
            "days": 90,
            "is_custom": False,
        },
        {
            "branch_id": b3,
            "institution_name": "兴业银行上海浦东支行",
            "days": 90,
            "is_custom": False,
        },
    ]
    items = body["items"]
    assert [item["key"] for item in items] == [
        f"pay-{p3.id}",
        f"pay-{p2.id}",
        f"recv-{p2.id}",
        f"pay-{p1.id}",
        f"pay-{p6.id}",
        f"recv-{p6.id}",
    ]
    p3_pay = items[0]
    assert p3_pay["kind"] == "payable" and p3_pay["kind_label"] == "员工应付"
    assert p3_pay["finance_order_id"] == p3.id
    assert p3_pay["finance_no"] == "FD-JK2026000103"
    assert p3_pay["order_no"] == "JK2026000103"
    assert p3_pay["client_name"] == "测试客户03"
    assert p3_pay["party_name"] == "测试销售乙"
    assert p3_pay["institution_name"] == "兴业银行上海浦东支行"
    assert p3_pay["due_date"] == (today - timedelta(days=5)).isoformat()
    assert p3_pay["due_short"] == f"{(today - timedelta(days=5)):%m-%d}"
    assert p3_pay["days"] == -5
    assert p3_pay["state"] == "over" and p3_pay["note"] == "逾期 5 天"
    assert p3_pay["outstanding"] == "8225.00"
    assert p3_pay["action_label"] == "去订单登记"
    assert p3_pay["action_href"] == f"/finance/orders/{p3.id}"
    p2_recv = items[2]
    assert p2_recv["kind"] == "receivable" and p2_recv["kind_label"] == "银行应收"
    assert p2_recv["party_name"] == "中信银行上海静安支行"
    assert p2_recv["outstanding"] == "9800.00"
    assert p2_recv["days"] == -2 and p2_recv["note"] == "逾期 2 天"
    assert p2_recv["state"] == "over"
    p1_pay = items[3]
    assert p1_pay["days"] == 2 and p1_pay["state"] == "soon"
    assert p1_pay["note"] == "剩 2 天" and p1_pay["outstanding"] == "8225.00"
    p6_recv = items[5]
    assert p6_recv["kind"] == "receivable"
    assert p6_recv["party_name"] == "兴业银行上海浦东支行"
    assert p6_recv["outstanding"] == "9800.00"
    assert p6_recv["days"] == 4 and p6_recv["note"] == "剩 4 天"
    assert body["stats"] == {
        "total_count": 6,
        "payable_count": 4,
        "receivable_count": 2,
        "overdue_count": 3,
        "soon_count": 3,
        "overdue_amount": "27075.00",
        "soon_amount": "27075.00",
        "overdue_earliest_due": (today - timedelta(days=5)).isoformat(),
        "soon_nearest_due": (today + timedelta(days=2)).isoformat(),
        "overdue_earliest_days": 5,
        "soon_nearest_days": 2,
    }
    assert client.get(f"{FINANCE}/reminders/summary").json() == {
        "reminder_count": 6,
        "overdue_count": 3,
        "soon_count": 3,
    }
    assert all(item["finance_order_id"] not in (p4.id, p5.id) for item in items)

    # 保存：非垫付 30 / 垫付 45；仅机构 b1 覆盖 10 天
    put = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 30,
            "employee_advance_days": 45,
            "branches": [{"branch_id": b1, "days": 10}],
        },
    )
    assert put.status_code == 200, put.text
    saved = put.json()
    assert saved["settings"]["employee_non_advance_days"] == 30
    assert saved["settings"]["employee_advance_days"] == 45
    assert saved["settings"]["advance_subsidy_rate"] == "0.3"
    assert saved["settings"]["updated_by_name"] == "陈知行"
    assert saved["settings"]["updated_at"].endswith("+08:00")
    assert saved["settings"]["branches"] == [
        {
            "branch_id": b1,
            "institution_name": "中信银行上海静安支行",
            "days": 10,
            "is_custom": True,
        },
        {
            "branch_id": b3,
            "institution_name": "兴业银行上海浦东支行",
            "days": 90,
            "is_custom": False,
        },
    ]
    assert [item["key"] for item in saved["items"]] == [
        f"recv-{p2.id}",
        f"recv-{p1.id}",
        f"pay-{p2.id}",
        f"pay-{p6.id}",
        f"pay-{p3.id}",
        f"pay-{p1.id}",
        f"recv-{p6.id}",
    ]
    assert saved["items"][0]["note"] == "逾期 82 天"
    assert saved["items"][1]["note"] == "逾期 48 天"
    assert saved["items"][5]["note"] == "逾期 28 天"
    assert saved["items"][6]["state"] == "soon" and saved["items"][6]["note"] == "剩 4 天"
    assert saved["stats"] == {
        "total_count": 7,
        "payable_count": 4,
        "receivable_count": 3,
        "overdue_count": 6,
        "soon_count": 1,
        "overdue_amount": "54150.00",
        "soon_amount": "9800.00",
        "overdue_earliest_due": (today - timedelta(days=82)).isoformat(),
        "soon_nearest_due": (today + timedelta(days=4)).isoformat(),
        "overdue_earliest_days": 82,
        "soon_nearest_days": 4,
    }
    assert client.get(f"{FINANCE}/reminders/summary").json() == {
        "reminder_count": 7,
        "overdue_count": 6,
        "soon_count": 1,
    }
    db.expire_all()
    setting_row = db.get(FinanceSetting, 1)
    assert setting_row is not None
    assert setting_row.employee_non_advance_days == 30
    assert setting_row.employee_advance_days == 45
    assert setting_row.advance_subsidy_rate == Decimal("0.300")
    assert setting_row.updated_by_id == 1
    assert setting_row.updated_by_name == "陈知行"
    assert setting_row.updated_at is not None
    branch_row = db.get(FinanceBranchReminderSetting, b1)
    assert branch_row is not None
    assert branch_row.days == 10
    assert branch_row.updated_by_id == 1 and branch_row.updated_by_name == "陈知行"

    # 只提交机构 b3：b1 原覆盖保留（upsert 不删除）
    second = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 30,
            "employee_advance_days": 45,
            "branches": [{"branch_id": b3, "days": 20}],
        },
    )
    assert second.status_code == 200, second.text
    saved2 = second.json()
    assert saved2["settings"]["branches"] == [
        {
            "branch_id": b1,
            "institution_name": "中信银行上海静安支行",
            "days": 10,
            "is_custom": True,
        },
        {
            "branch_id": b3,
            "institution_name": "兴业银行上海浦东支行",
            "days": 20,
            "is_custom": True,
        },
    ]
    assert [item["key"] for item in saved2["items"]] == [
        f"recv-{p2.id}",
        f"recv-{p6.id}",
        f"recv-{p1.id}",
        f"pay-{p2.id}",
        f"recv-{p3.id}",
        f"pay-{p6.id}",
        f"pay-{p3.id}",
        f"pay-{p1.id}",
    ]
    assert saved2["stats"] == {
        "total_count": 8,
        "payable_count": 4,
        "receivable_count": 4,
        "overdue_count": 8,
        "soon_count": 0,
        "overdue_amount": "73750.00",
        "soon_amount": "0.00",
        "overdue_earliest_due": (today - timedelta(days=82)).isoformat(),
        "soon_nearest_due": None,
        "overdue_earliest_days": 82,
        "soon_nearest_days": None,
    }
    assert client.get(f"{FINANCE}/reminders/summary").json() == {
        "reminder_count": 8,
        "overdue_count": 8,
        "soon_count": 0,
    }

    audits = _audits(db, "finance.reminder.settings.update")
    assert len(audits) == 2
    first_audit, second_audit = audits
    assert first_audit.module == "财务订单" and first_audit.action == "保存到期提醒规则"
    assert first_audit.object_type == "finance_settings"
    assert first_audit.object_id == "1"
    assert first_audit.object_name == "到期提醒规则"
    assert first_audit.before_json == {
        "employee_non_advance_days": 60,
        "employee_advance_days": 90,
        "branches": {},
    }
    assert first_audit.after_json == {
        "employee_non_advance_days": 30,
        "employee_advance_days": 45,
        "branches": {str(b1): 10},
    }
    assert second_audit.before_json == first_audit.after_json
    assert second_audit.after_json == {
        "employee_non_advance_days": 30,
        "employee_advance_days": 45,
        "branches": {str(b1): 10, str(b3): 20},
    }
    assert "保存到期提醒规则" in (first_audit.detail_summary or "")

    # 已结清/未放款订单不受设置影响
    d4 = detail_of(client, p4.id)
    assert d4["receivable_state"] == "settled" and d4["payable_state"] == "settled"
    assert d4["bank"]["due_label"] == "应收已结清"
    assert d4["payable"]["due_label"] == "应付已结清"
    d5 = detail_of(client, p5.id)
    assert d5["receivable_due_date"] is None and d5["payable_due_date"] is None
    assert d5["receivable_state"] == "pending" and d5["payable_state"] == "pending"
    assert all(item["finance_order_id"] not in (p4.id, p5.id) for item in saved2["items"])

    # 非法输入：422 中文 fieldErrors，不落库、不写审计
    invalid_cases: list[tuple[dict, int, str, str]] = [
        (
            {"employee_non_advance_days": 0, "employee_advance_days": 45},
            42201,
            "employee_non_advance_days",
            "请输入 1–180 的整数天数",
        ),
        (
            {"employee_non_advance_days": 181, "employee_advance_days": 45},
            42201,
            "employee_non_advance_days",
            "请输入 1–180 的整数天数",
        ),
        (
            {"employee_non_advance_days": 60.5, "employee_advance_days": 45},
            42201,
            "employee_non_advance_days",
            "请输入 1–180 的整数天数",
        ),
        (
            {"employee_non_advance_days": "abc", "employee_advance_days": 45},
            42201,
            "employee_non_advance_days",
            "请输入 1–180 的整数天数",
        ),
        (
            {"employee_non_advance_days": 30, "employee_advance_days": 0},
            42201,
            "employee_advance_days",
            "请输入 1–180 的整数天数",
        ),
        (
            {"employee_non_advance_days": 30, "employee_advance_days": 181},
            42201,
            "employee_advance_days",
            "请输入 1–180 的整数天数",
        ),
        (
            {
                "employee_non_advance_days": 30,
                "employee_advance_days": 45,
                "branches": [{"branch_id": b1, "days": 0}],
            },
            42201,
            "branches",
            "请输入 1–180 的整数天数",
        ),
        (
            {
                "employee_non_advance_days": 30,
                "employee_advance_days": 45,
                "branches": [{"branch_id": b1, "days": 181}],
            },
            42201,
            "branches",
            "请输入 1–180 的整数天数",
        ),
        (
            {
                "employee_non_advance_days": 30,
                "employee_advance_days": 45,
                "branches": [
                    {"branch_id": b1, "days": 10},
                    {"branch_id": b1, "days": 20},
                ],
            },
            42255,
            "branches",
            "同一机构不能重复设置",
        ),
        (
            {
                "employee_non_advance_days": 30,
                "employee_advance_days": 45,
                "branches": [{"branch_id": 99999999, "days": 10}],
            },
            42255,
            "branches",
            "机构不存在",
        ),
    ]
    for payload, code, field, message in invalid_cases:
        resp = client.put(f"{FINANCE}/reminders/settings", json=payload)
        assert resp.status_code == 422, (payload, resp.text)
        row = resp.json()
        assert row["code"] == code, (payload, row)
        assert row["fieldErrors"][field] == message, (payload, row)
        assert row["message"] == message
    missing = client.put(f"{FINANCE}/reminders/settings", json={"employee_non_advance_days": 30})
    assert missing.status_code == 422
    assert missing.json()["code"] == 42201
    assert missing.json()["fieldErrors"]["employee_advance_days"] == "该字段为必填项"
    assert len(_audits(db, "finance.reminder.settings.update")) == 2
    db.expire_all()
    still = db.get(FinanceSetting, 1)
    assert still is not None and still.employee_non_advance_days == 30


def test_reminders_excludes_dangling_branch_and_put_still_validates(
    client: TestClient, finance_env: dict
) -> None:
    """历史订单引用已不存在的 bank_branches.id：GET 不列出，PUT 仍校验机构存在。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    b1 = finance_env["b1"]
    b3 = finance_env["b3"]
    _oe, existing = add_order(db, finance_env, seq=111, advance=False, d0_offset=70, branch_id=b3)
    _od, dangling = add_order(db, finance_env, seq=112, advance=False, d0_offset=88)

    db.execute(delete(BankBranch).where(BankBranch.id == b1))
    db.commit()

    body = client.get(f"{FINANCE}/reminders").json()
    assert body["settings"]["branches"] == [
        {
            "branch_id": b3,
            "institution_name": "兴业银行上海浦东支行",
            "days": 90,
            "is_custom": False,
        }
    ]
    dangling_item = next(item for item in body["items"] if item["key"] == f"recv-{dangling.id}")
    assert dangling_item["institution_name"] == "中信银行上海静安支行"
    assert dangling_item["due_date"] == (today + timedelta(days=2)).isoformat()

    # 按 GET 返回的 branches 原样保存成功
    saved = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "branches": body["settings"]["branches"],
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["settings"]["branches"] == [
        {
            "branch_id": b3,
            "institution_name": "兴业银行上海浦东支行",
            "days": 90,
            "is_custom": True,
        }
    ]
    # 悬空 branch_id 仍不允许单独覆盖
    bad = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "branches": [{"branch_id": b1, "days": 10}],
        },
    )
    assert bad.status_code == 422
    assert bad.json()["code"] == 42255
    assert bad.json()["fieldErrors"]["branches"] == "机构不存在"
    # 存在的机构可保存并重算；悬空机构订单继续按默认 90 天计算
    ok = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "branches": [{"branch_id": b3, "days": 30}],
        },
    )
    assert ok.status_code == 200, ok.text
    ok_body = ok.json()
    assert ok_body["settings"]["branches"] == [
        {
            "branch_id": b3,
            "institution_name": "兴业银行上海浦东支行",
            "days": 30,
            "is_custom": True,
        }
    ]
    dangling_after = next(item for item in ok_body["items"] if item["key"] == f"recv-{dangling.id}")
    assert dangling_after["due_date"] == (today + timedelta(days=2)).isoformat()
    existing_recv = next(item for item in ok_body["items"] if item["key"] == f"recv-{existing.id}")
    assert existing_recv["due_date"] == (today - timedelta(days=40)).isoformat()
    assert existing_recv["state"] == "over"


def test_voucher_storage_unavailable_returns_503_and_leaves_no_records(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """存储故障：503 + code 50301，不落库、不写审计（回款与付款同一存储层）。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=85, advance=False, d0_offset=88)

    def _fail_store(voucher: object) -> object:
        raise AppError("附件存储暂时不可用", code=50301, status_code=503)

    monkeypatch.setattr(finance_storage, "store_voucher", _fail_store)
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16

    receipt_resp = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=today.isoformat(),
        voucher=("到账凭证.png", png_bytes, "image/png"),
    )
    assert receipt_resp.status_code == 503
    assert receipt_resp.json()["code"] == 50301
    assert receipt_resp.json()["message"] == "附件存储暂时不可用"
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 0
    assert _count(db, FinanceReceivableSettlement, finance_order_id=order.id) == 0
    assert _audits(db, "finance.receipt.create") == []

    payment_resp = _post_payment(
        client,
        order.id,
        amount="100.00",
        paid_date=today.isoformat(),
        voucher=("付款回单.png", png_bytes, "image/png"),
    )
    assert payment_resp.status_code == 503
    assert payment_resp.json()["code"] == 50301
    assert payment_resp.json()["message"] == "附件存储暂时不可用"
    assert _count(db, FinancePayment, finance_order_id=order.id) == 0
    assert _audits(db, "finance.payment.create") == []
