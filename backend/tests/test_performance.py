# ruff: noqa: F811
"""绩效佣金：纯计算与真实接口闭环（测试数据全为假数据）。"""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    ORDERS,
    _grant,
    _next_table_id,
    add_order,
    finance_env,
)

from app.core.security import hash_password
from app.models import (
    FinanceImportBatch,
    FinanceReceipt,
    FinanceReceivableSettlement,
    PerformanceLedgerEntry,
    PerformanceOrderLock,
    PerformanceRuleVersion,
    User,
)
from app.services.performance.core import (
    allocate,
    from_cents,
    half_up_div,
    month_key,
    to_cents,
)

P = "/api/v1/performance"
PERF_RULE_PAYLOAD = {
    "expected_updated_at": None,
    "sales_tiers": [
        {"up_to_amount": "10000000.00", "rate": "2.00"},
        {"up_to_amount": None, "rate": "4.00"},
    ],
    "follower_threshold_amount": "2000000.00",
    "follower_fixed_amount": "50.00",
    "follower_over_rate": "0.50",
    "receptionist_amount": "20.00",
    "manager_rate": "0.50",
}


def _month_before(day: date, n: int) -> date:
    year, month = day.year, day.month
    month -= n
    while month <= 0:
        month += 12
        year -= 1
    return date(year, month, 1)


@pytest.fixture
def perf_env(finance_env: dict) -> dict:
    db: Session = finance_env["db"]
    _grant(
        db,
        1,
        ("finance.order.view", "order.appointment.update", "order.case.update", "order.case.view"),
    )
    for uid, name in [
        (101, "测试销售甲"),
        (102, "测试销售乙"),
        (103, "测试跟单甲"),
        (104, "测试接待甲"),
        (105, "测试跟单乙"),
    ]:
        if db.get(User, uid) is None:
            db.add(
                User(
                    id=uid,
                    name=name,
                    account=f"perf{uid}",
                    phone=f"1390000{uid:04d}",
                    password_hash=hash_password("{{SECRET_8u20i3dm}}"),
                    department_id=1,
                    status="active",
                    must_change_password=False,
                )
            )
    db.commit()
    finance_env["month0"] = _month_before(finance_env["today"], 2)
    finance_env["month1"] = _month_before(finance_env["today"], 1)
    return finance_env


def _order(
    env: dict,
    *,
    seq: int,
    sign_month: date,
    sign_commercial: str = "2800000.00",
    sales_id: int = 101,
    sales_name: str = "测试销售甲",
    follower_id: int | None = 103,
    receiver_id: int | None = None,
    secondary_name: str | None = None,
    secondary_percent: str | None = None,
    confirmed: bool = True,
):
    db: Session = env["db"]
    sign_date = sign_month.replace(day=10)
    order, finance = add_order(
        db,
        env,
        seq=seq,
        sign_offset=(env["today"] - sign_date).days,
        sign_commercial=sign_commercial,
        sales_id=sales_id,
        sales_name=sales_name,
        receiver_name="测试接待甲" if receiver_id else None,
        secondary_sales_name=secondary_name,
        secondary_sales_percent=secondary_percent,
    )
    order.sign_date = sign_date
    order.follow_up_id = follower_id
    order.follow_up_name = "测试跟单甲" if follower_id else None
    order.receiver_id = receiver_id
    order.receiver_name = "测试接待甲" if receiver_id else None
    if not confirmed:
        order.business_confirm = "pending"
        order.approval_result = "pending"
        order.stage = "sign"
        finance.commission_locked = True
        finance.status = "pending"
        finance.disbursed_at = None
    db.commit()
    return order, finance


def _public_receipt(
    db: Session,
    finance,
    *,
    received_on: date | None = None,
    import_batch_id: int | None = None,
    item_key: str = "company_pub",
    amount: str = "4950.00",
):
    received_on = received_on or date(2026, 12, 1)
    rid = _next_table_id(db, "finance_receipts")
    receipt = FinanceReceipt(
        id=rid,
        receipt_no=f"RC-{received_on:%Y%m%d}-{rid:04d}",
        finance_order_id=finance.id,
        amount=Decimal(amount),
        received_date=received_on,
        import_batch_id=import_batch_id,
        operator_id=1,
        operator_name="陈知行",
    )
    db.add(receipt)
    db.add(
        FinanceReceivableSettlement(
            finance_order_id=finance.id,
            item_key=item_key,
            item_name="对公积分" if item_key == "company_pub" else "对私积分",
            amount=Decimal(amount),
            receipt_id=rid,
            settled_at=datetime.now(UTC),
        )
    )
    db.commit()
    return receipt


def _save_rule(client: TestClient, env: dict, month: date, payload: dict | None = None):
    response = client.put(f"{P}/rules/{month_key(month)}", json=payload or PERF_RULE_PAYLOAD)
    assert response.status_code == 200, response.text
    return response.json()


def test_pure_money_rounding_and_allocation() -> None:
    assert half_up_div(5, 2) == 3
    assert half_up_div(1, 3) == 0
    assert half_up_div(-5, 2) == -3
    assert allocate(100, [1, 1, 1]) == [34, 33, 33]
    assert allocate(100, [0, 5]) == [0, 100]
    assert to_cents(Decimal("12.34")) == 1234
    assert from_cents(1234) == Decimal("12.34")


def test_rule_empty_then_first_save_defines_start(client: TestClient, perf_env: dict) -> None:
    db: Session = perf_env["db"]
    month = perf_env["month0"]
    _order(perf_env, seq=9001, sign_month=month)

    empty = client.get(f"{P}/rules")
    assert empty.status_code == 200, empty.text
    assert empty.json()["is_empty"] is True
    assert empty.json()["rule"] is None
    assert empty.json()["versions"] == []

    first = client.put(
        f"{P}/rules/{month_key(month)}",
        json={**PERF_RULE_PAYLOAD, "sales_tiers": []},
    )
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["start_month"] == month_key(month)
    assert body["rule"]["version_label"] == "v1"
    assert body["rule"]["sales_tiers"] == []
    assert body["rule"]["effective_month"] == month_key(month)

    # 不能创建早于首版生效月的版本
    earlier = _month_before(month, 1)
    _order(perf_env, seq=9002, sign_month=earlier)
    bad = client.put(
        f"{P}/rules/{month_key(earlier)}",
        json={**PERF_RULE_PAYLOAD, "expected_updated_at": None},
    )
    assert bad.status_code == 409, bad.text
    assert bad.json()["code"] == 40965

    # 首版为 0 档时销售没有佣金目标，但该版本仍可被读取；早于起点的单不进 scope。
    overview = client.get(f"{P}/overview").json()
    assert overview["scope"]["min_month"] == month_key(month)
    assert overview["rule_highlights"]["follower_fixed_amount"] == "50.00"
    assert db.get(PerformanceRuleVersion, 1) is not None

    # 同一生效月更新原版本，不新增版本；不递增上限被 service 校验
    invalid = client.put(
        f"{P}/rules/{month_key(month)}",
        json={
            **PERF_RULE_PAYLOAD,
            "expected_updated_at": body["rule"]["updated_at"],
            "sales_tiers": [
                {"up_to_amount": "100.00", "rate": "2.00"},
                {"up_to_amount": "100.00", "rate": "3.00"},
            ],
        },
    )
    assert invalid.status_code == 422
    assert "sales_tiers" in invalid.json()["fieldErrors"]

    updated = client.put(
        f"{P}/rules/{month_key(month)}",
        json={
            **PERF_RULE_PAYLOAD,
            "expected_updated_at": body["rule"]["updated_at"],
        },
    )
    assert updated.status_code == 200, updated.text
    versions = updated.json()["versions"]
    assert len(versions) == 1 and versions[0]["version_label"] == "v1"


def test_points_eligibility_and_settlement_flow(client: TestClient, perf_env: dict) -> None:
    db: Session = perf_env["db"]
    month = perf_env["month0"]
    order, finance = _order(perf_env, seq=9101, sign_month=month, receiver_id=104)
    _save_rule(client, perf_env, month)

    # 未对公结清：不计待结，但已计入签单月点数
    overview = client.get(f"{P}/overview").json()
    assert overview["kpis"]["pending_amount"] == "0.00"
    assert overview["kpis"]["unreceived_order_count"] == 1
    row = next(r for r in overview["rows"] if r["person_name"] == "测试销售甲")
    assert row["base_amount"] == "2800000.00"
    assert row["point_label"] == "万2"
    assert row["order_count"] == 1
    assert client.get(f"{P}/pending").json()["rows"] == []

    # 只完成对私：仍不进入待结（用户确认只认 company_pub）
    _public_receipt(db, finance, item_key="company_pri", amount="2200.00")
    assert client.get(f"{P}/pending").json()["rows"] == []
    # 再补对公积分结清：进入待结
    _public_receipt(db, finance, item_key="company_pub", amount="4950.00")

    # 未做业务确认（commission_locked=true）仍不可结
    finance.commission_locked = True
    db.commit()
    assert client.get(f"{P}/pending").json()["rows"] == []
    finance.commission_locked = False
    db.commit()

    pending = client.get(f"{P}/pending").json()
    rows = pending["rows"]
    assert pending["row_count"] == 3 and pending["order_count"] == 1
    by_role = {r["role"]: r for r in rows}
    assert by_role["sales"]["pending_amount"] == "560.00"
    assert by_role["follower"]["pending_amount"] == "120.00"
    assert by_role["receptionist"]["pending_amount"] == "20.00"
    assert by_role["sales"]["point_sub"].startswith("个人月签单 280.00 万")
    assert by_role["sales"]["batch_key"].startswith("rcpt:")
    assert by_role["sales"]["batch_date"] == "2026-12-01"
    keys = [r["key"] for r in rows]

    preview = client.post(f"{P}/settlements/preview", json={"selected_keys": keys})
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["totals"] == {
        "delta_amount": "700.00",
        "withheld_amount": "0.00",
        "paid_amount": "700.00",
    }
    assert len(body["groups"]) == 3
    assert len(body["people"]) == 3
    assert sum(Decimal(p["paid_amount"]) for p in body["people"]) == Decimal("700.00")
    token = body["preview_token"]

    # 无幂等键拒绝；确认后同一幂等键重试返回同一批
    no_key = client.post(f"{P}/settlements", json={"selected_keys": keys, "preview_token": token})
    assert no_key.status_code == 422, no_key.text
    headers = {"Idempotency-Key": "perf-settle-1"}
    confirmed = client.post(
        f"{P}/settlements",
        json={"selected_keys": keys, "preview_token": token},
        headers=headers,
    )
    assert confirmed.status_code == 201, confirmed.text
    batch = confirmed.json()["batch"]
    assert batch["batch_no"].startswith("JS-")
    assert batch["line_count"] == 3 and batch["paid_amount"] == "700.00"
    again = client.post(
        f"{P}/settlements",
        json={"selected_keys": keys, "preview_token": token},
        headers=headers,
    )
    assert again.status_code == 201 and again.json()["batch"]["batch_no"] == batch["batch_no"]
    assert db.scalar(select(func.count()).select_from(PerformanceLedgerEntry)) == 3
    assert db.scalar(select(func.count()).select_from(PerformanceOrderLock)) == 1

    after = client.get(f"{P}/overview").json()
    assert after["kpis"]["pending_amount"] == "0.00"
    assert after["kpis"]["paid_amount"] == "700.00"
    assert after["kpis"]["settle_count"] == 1
    assert after["kpis"]["debt_amount"] == "0.00"
    history = client.get(f"{P}/history").json()
    assert history["recap"] == {
        "entry_count": 3,
        "original_total": "700.00",
        "adjustment_total": "0.00",
        "net_total": "700.00",
    }
    assert len(history["settlement_records"]) == 1
    assert history["settlement_records"][0]["paid_amount"] == "700.00"
    stale = client.post(
        f"{P}/settlements",
        json={"selected_keys": keys, "preview_token": token},
        headers={"Idempotency-Key": "perf-settle-stale"},
    )
    assert stale.status_code == 409 and stale.json()["code"] == 40960

    # 归因到使对公积分结清的到账批：单笔补录一拍只列一次
    batches = client.get(f"{P}/receipt-batches").json()["batches"]
    assert len(batches) == 1
    assert batches[0]["order_count"] == 1
    assert batches[0]["batch_key"] == by_role["sales"]["batch_key"]
    assert batches[0]["rows"][0]["order_id"] == order.id
    assert batches[0]["rows"][0]["status_label"] == "已结算"


def test_cancel_callback_debt_and_offset(client: TestClient, perf_env: dict) -> None:
    db: Session = perf_env["db"]
    month = perf_env["month0"]
    next_month = perf_env["month1"]
    a, fa = _order(
        perf_env,
        seq=9201,
        sign_month=month,
        sign_commercial="10000000.00",
        follower_id=None,
    )
    b, fb = _order(
        perf_env,
        seq=9202,
        sign_month=month,
        sign_commercial="1000000.00",
        follower_id=None,
        confirmed=False,
    )
    _save_rule(client, perf_env, month)
    _public_receipt(db, fa)

    pending = client.get(f"{P}/pending").json()["rows"]
    assert {r["order_id"] for r in pending} == {a.id}
    assert len(pending) == 1 and pending[0]["role"] == "sales"
    assert pending[0]["pending_amount"] == "4000.00"  # 1100 万合计命中万4
    key = pending[0]["key"]
    preview = client.post(f"{P}/settlements/preview", json={"selected_keys": [key]}).json()
    assert preview["people"][0]["paid_amount"] == "4000.00"
    res = client.post(
        f"{P}/settlements",
        json={"selected_keys": [key], "preview_token": preview["preview_token"]},
        headers={"Idempotency-Key": "perf-callback-a"},
    )
    assert res.status_code == 201, res.text
    assert res.json()["batch"]["paid_amount"] == "4000.00"

    # 取消未确认尾单 B：签单月基数下降，A 的已结销售佣金整月降档回调
    cancelled = client.post(f"/api/v1/orders/{b.id}/cancel", json={"reason": "测试取消尾单"})
    assert cancelled.status_code == 200, cancelled.text
    assert db.get(PerformanceOrderLock, b.id) is None
    callback_rows = list(
        db.scalars(
            select(PerformanceLedgerEntry).where(
                PerformanceLedgerEntry.order_id == a.id,
                PerformanceLedgerEntry.kind == "adjust",
            )
        )
    )
    assert len(callback_rows) == 1
    assert callback_rows[0].delta_amount == Decimal("-2000.00")

    overview = client.get(f"{P}/overview").json()
    assert overview["kpis"]["debt_amount"] == "2000.00"
    row = next(r for r in overview["rows"] if r["person_name"] == "测试销售甲")
    assert row["point_label"] == "万2"
    assert row["original_rates"] == ["万4"]
    assert row["adjustment_amount"] == "-2000.00"
    assert "原万4 → 万2" in row["point_note"]

    history = client.get(f"{P}/history").json()
    sales_row = next(r for r in history["rows"] if r["role"] == "sales")
    assert sales_row["original_settled_amount"] == "4000.00"
    assert sales_row["adjustment_amount"] == "-2000.00"
    assert sales_row["net_amount"] == "2000.00"
    assert sales_row["status_label"] == "有调整"
    assert sales_row["point_display"] == "万4 → 万2"

    debt = client.get(f"{P}/adjustments/debts/101")
    assert debt.status_code == 200, debt.text
    debt_body = debt.json()
    assert debt_body["total_debt"] == "2000.00" and debt_body["count"] == 1
    assert b.order_no in debt_body["cause_text"]
    assert debt_body["rows"][0]["adjustment_amount"] == "-2000.00"

    # 下月新订单 C 20,000,000：万4 -> 8,000；先抵扣 2,000，实发 6,000
    c, fc = _order(
        perf_env,
        seq=9203,
        sign_month=next_month,
        sign_commercial="20000000.00",
        follower_id=None,
    )
    _public_receipt(db, fc, received_on=date(2026, 12, 5))
    next_pending = client.get(f"{P}/pending?month={month_key(next_month)}").json()["rows"]
    assert len(next_pending) == 1
    assert next_pending[0]["pending_amount"] == "8000.00"
    preview2 = client.post(
        f"{P}/settlements/preview", json={"selected_keys": [next_pending[0]["key"]]}
    ).json()
    person = preview2["people"][0]
    assert person["debt_before_amount"] == "2000.00"
    assert person["withheld_amount"] == "2000.00"
    assert person["paid_amount"] == "6000.00"
    res2 = client.post(
        f"{P}/settlements",
        json={
            "selected_keys": [next_pending[0]["key"]],
            "preview_token": preview2["preview_token"],
        },
        headers={"Idempotency-Key": "perf-callback-c"},
    )
    assert res2.status_code == 201, res2.text
    assert res2.json()["batch"]["withheld_amount"] == "2000.00"
    assert res2.json()["batch"]["paid_amount"] == "6000.00"
    final = client.get(f"{P}/overview").json()
    assert final["kpis"]["debt_amount"] == "0.00"
    assert final["kpis"]["paid_amount"] == "10000.00"


def test_company_pub_only_and_receipt_batches(client: TestClient, perf_env: dict) -> None:
    db: Session = perf_env["db"]
    month = perf_env["month0"]
    a, fa = _order(perf_env, seq=9301, sign_month=month, follower_id=None)
    b, fb = _order(perf_env, seq=9302, sign_month=month, follower_id=None)
    c, fc = _order(perf_env, seq=9303, sign_month=month, follower_id=None)
    _save_rule(client, perf_env, month)

    imp_id = _next_table_id(db, "finance_import_batches")
    batch = FinanceImportBatch(
        id=imp_id,
        batch_no=f"HR-20261201-{imp_id:03d}",
        caliber="company_pub",
        file_name="测试对公回款.xlsx",
        file_size=1024,
        file_sha256="a" * 64,
        original_storage="local",
        original_key=f"finance-imports/test-{imp_id}.xlsx",
        uploaded_by_id=1,
        uploaded_by_name="陈知行",
        parse_status="parsed",
    )
    db.add(batch)
    db.commit()
    _public_receipt(db, fa, received_on=date(2026, 12, 2), import_batch_id=imp_id)
    _public_receipt(db, fb, item_key="company_pri", amount="2200.00")
    _public_receipt(db, fc, received_on=date(2026, 12, 3))

    pending = client.get(f"{P}/pending").json()["rows"]
    assert {row["order_id"] for row in pending} == {a.id, c.id}
    assert all(row["order_id"] != b.id for row in pending)

    batches = client.get(f"{P}/receipt-batches").json()["batches"]
    assert len(batches) == 2
    by_key = {card["batch_key"]: card for card in batches}
    import_card = by_key[f"imp:{imp_id}"]
    assert import_card["batch_no"] == batch.batch_no
    assert [r["order_id"] for r in import_card["rows"]] == [a.id]
    assert import_card["batch_date_label"] == "2026-12-02"
    manual_card = next(card for key, card in by_key.items() if key.startswith("rcpt:"))
    assert manual_card["order_count"] == 1
    assert manual_card["rows"][0]["order_id"] == c.id
    assert f"imp:{imp_id}" in {o["value"] for o in client.get(f"{P}/pending").json()["batches"]}

    # 对公积分未结清的单即使对私到账也不出现在待结/回款批
    assert db.get(PerformanceOrderLock, a.id) is None


def test_permissions_and_rule_manager_locking(client: TestClient, perf_env: dict) -> None:
    db: Session = perf_env["db"]
    month = perf_env["month0"]
    _order(perf_env, seq=9401, sign_month=month)
    _save_rule(client, perf_env, month)

    rules = client.get(f"{P}/rules").json()
    # 全部可用跟单候选人只来自 active 的 follow_up_id 人员
    assert [o["value"] for o in rules["manager"]["options"]] == ["103"]
    manager = client.put(
        f"{P}/managers/{month_key(month)}",
        json={"manager_user_id": 103, "expected_updated_at": None},
    )
    assert manager.status_code == 200, manager.text
    assert manager.json()["manager"]["current_name"] == "测试跟单甲"

    # 无 finance.order.view 的用户：403；未登录 401
    from fastapi.testclient import TestClient as FreshClient

    assert FreshClient(client.app).get(f"{P}/overview").status_code == 401
    from test_finance import _login_viewer

    _login_viewer(client)
    assert client.get(f"{P}/overview").status_code == 403
    from test_finance import _login as login_admin

    login_admin(client)

    # 发生首次结算后：该签单月规则和管理人锁定，且不可在更早生效月新增
    order, finance = _order(perf_env, seq=9402, sign_month=month, follower_id=None)
    _public_receipt(db, finance)
    rows = client.get(f"{P}/pending").json()["rows"]
    selected = [row["key"] for row in rows if row["order_id"] == order.id]
    preview = client.post(f"{P}/settlements/preview", json={"selected_keys": selected}).json()
    res = client.post(
        f"{P}/settlements",
        json={"selected_keys": selected, "preview_token": preview["preview_token"]},
        headers={"Idempotency-Key": "perf-lock"},
    )
    assert res.status_code == 201, res.text
    locked = client.put(
        f"{P}/managers/{month_key(month)}",
        json={
            "manager_user_id": 103,
            "expected_updated_at": manager.json()["manager"]["updated_at"],
        },
    )
    assert locked.status_code == 409 and locked.json()["code"] == 40962
    rule_lock = client.put(
        f"{P}/rules/{month_key(month)}",
        json={
            **PERF_RULE_PAYLOAD,
            "expected_updated_at": client.get(f"{P}/rules?month={month_key(month)}").json()["rule"][
                "updated_at"
            ],
        },
    )
    assert rule_lock.status_code == 409 and rule_lock.json()["code"] == 40961


def test_secondary_share_manager_and_zero_tier_points(client: TestClient, perf_env: dict) -> None:
    db: Session = perf_env["db"]
    month = perf_env["month0"]
    # 0 档时该版本不计销售佣金，但点数行仍可见、标记未配置；跟单仍按规则计算
    zero_order, zero_finance = _order(perf_env, seq=9501, sign_month=month)
    first = client.put(
        f"{P}/rules/{month_key(month)}",
        json={**PERF_RULE_PAYLOAD, "sales_tiers": []},
    )
    assert first.status_code == 200, first.text
    overview = client.get(f"{P}/overview").json()
    zero_row = next(r for r in overview["rows"] if r["person_name"] == "测试销售甲")
    assert zero_row["tier_rate"] is None and zero_row["point_label"] == "—"
    # 改成完整规则，后续验证二级销售分摊与管理佣金
    update = client.put(
        f"{P}/rules/{month_key(month)}",
        json={
            **PERF_RULE_PAYLOAD,
            "expected_updated_at": first.json()["rule"]["updated_at"],
        },
    )
    assert update.status_code == 200, update.text

    order, finance = _order(
        perf_env,
        seq=9502,
        sign_month=month,
        sign_commercial="5000000.00",
        follower_id=103,
        secondary_name="测试销售乙",
        secondary_percent="30.00",
    )
    # 另一个 0 档月建立的订单只按新规则算目标；本单 500 万、30% 分摊。
    rules_before = client.get(f"{P}/rules?month={month_key(month)}").json()
    mgr = client.put(
        f"{P}/managers/{month_key(month)}",
        json={"manager_user_id": 103, "expected_updated_at": rules_before["manager"]["updated_at"]},
    )
    assert mgr.status_code == 200, mgr.text
    _public_receipt(db, finance)

    pending = client.get(f"{P}/pending").json()["rows"]
    by_key = {(r["person_id"], r["role"]): Decimal(r["pending_amount"]) for r in pending}
    # 500 万 × 70% = 350 万签单月分摊基数，万2；二级 500万×30%=150万，万2
    assert by_key[(101, "sales")] == Decimal("700.00")
    assert by_key[(102, "sales")] == Decimal("300.00")
    # 跟单：500 万 > 200 万，500 万 × 万0.5 = 250 元；无接待人不扣
    assert by_key[(103, "follower")] == Decimal("250.00")
    # 管理：全公司当月有效签单商贷 500+500? 只看当月全部（包括 0 档时建的单 280 万）
    # 其他测试 fixture 的订单只属于本用例，故按全公司 780 万 × 万0.5 = 390 元；
    # 本单分摊 = 390 × 500 / 780 = 250 元。
    assert by_key[(103, "manager")] == Decimal("250.00")

    # 二选一：本用例仅确认此规则结果，不实际结算管理佣金
    assert order.id != zero_order.id
