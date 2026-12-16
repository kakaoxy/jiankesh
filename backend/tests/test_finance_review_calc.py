"""049 §4 财务计算口径审查回归（fin-be-calc）：签单预估舍入、悬空机构天数、D0 回退与提醒边界。

复用 test_finance.py 的虚构 fixture/helper；所有客户/机构/金额均为假数据。
"""
# ruff: noqa: F811

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    FINANCE,
    ORDERS,
    _audits,
    _snapshot,
    add_order,
    detail_of,
    finance_env,
    get_finance,
)

from app.models import BankBranch, FinancePayment, FinanceReceipt
from app.services.finance.calc import alert_entries, shanghai_date
from app.services.finance.common import load_one_computed
from app.services.orders.sales_policy import (
    compute_legacy_sales_policy_amount,
    compute_sales_policy_amount,
)


def _detail(client: TestClient, finance_id: int) -> dict:
    return detail_of(client, finance_id)


def test_sign_estimate_rounds_once_like_sign_time_locked_amount(
    client: TestClient, finance_env: dict
) -> None:
    """签单预估须与签单时落库的 sales_policy_amount 同口径（原始分项求和后一次 q2）。

    边界 1（049 §4.3 / 销售政策单一算法）：商贷 2,800,000.08，对公 2.5‰ + 阶段 ratio 30.0‰
    + 特别 ratio 30.0‰；原始值 7000.0002 + 84000.0024 + 84000.0024 = 175000.005 → 175000.01。
    逐项先舍入会得到 175000.00，放款未改变基数时重算差额应为 0.00（不得出现 +0.01）。
    """
    db: Session = finance_env["db"]
    rate = Decimal("2.500")
    stage_value = Decimal("30.0")
    special_value = Decimal("30.0")
    sign_base = Decimal("2800000.08")
    expected_sign = compute_sales_policy_amount(
        sign_base,
        rate,
        stage_mode="ratio",
        stage_value=stage_value,
        special_mode="ratio",
        special_value=special_value,
    )
    assert expected_sign == Decimal("175000.01")
    expected_disb = compute_sales_policy_amount(
        sign_base,
        rate,
        stage_mode="ratio",
        stage_value=stage_value,
        special_mode="ratio",
        special_value=special_value,
    )
    snapshot = _snapshot(
        stage_mode="ratio",
        stage_value="30.000",
        special_mode="ratio",
        special_value="30.000",
    )
    order_a, finance_a = add_order(
        db,
        finance_env,
        seq=101,
        loan_method="商贷",
        sign_commercial="2800000.08",
        disb_commercial="2800000.08",
        policy_snapshot=snapshot,
        sales_policy_amount=expected_disb,
        sales_stage_mode="ratio",
        sales_stage_value="30.0",
        sales_special_mode="ratio",
        sales_special_value="30.0",
        advance=False,
        d0_offset=10,
    )
    assert order_a.sales_policy_amount == expected_sign
    body_a = _detail(client, finance_a.id)
    assert body_a["payable"]["policy_total"] == "175000.01"
    assert body_a["payable"]["sign_estimate_total"] == "175000.01"
    assert body_a["payable"]["recalc_delta"] == "0.00"

    # 边界 2：签单基数 2,800,014.00，放款基数 2,700,000.00；
    # 签单原始值 7000.035 + 1400.007 + 280.0014 = 8680.0434 → 8680.04；
    # 放款原始值 6750 + 1350 + 270 = 8370.00；差额 -310.04。
    expected_sign_b = compute_sales_policy_amount(
        Decimal("2800014.00"),
        rate,
        stage_mode="ratio",
        stage_value=Decimal("0.5"),
        special_mode="ratio",
        special_value=Decimal("0.1"),
    )
    expected_disb_b = compute_sales_policy_amount(
        Decimal("2700000.00"),
        rate,
        stage_mode="ratio",
        stage_value=Decimal("0.5"),
        special_mode="ratio",
        special_value=Decimal("0.1"),
    )
    assert expected_sign_b == Decimal("8680.04")
    assert expected_disb_b == Decimal("8370.00")
    snapshot_b = _snapshot(
        stage_mode="ratio",
        stage_value="0.500",
        special_mode="ratio",
        special_value="0.100",
    )
    _order_b, finance_b = add_order(
        db,
        finance_env,
        seq=102,
        loan_method="商贷",
        sign_commercial="2800014.00",
        disb_commercial="2700000.00",
        policy_snapshot=snapshot_b,
        sales_policy_amount=expected_disb_b,
        sales_stage_mode="ratio",
        sales_stage_value="0.5",
        sales_special_mode="ratio",
        sales_special_value="0.1",
        advance=False,
        d0_offset=10,
    )
    body_b = _detail(client, finance_b.id)
    assert body_b["payable"]["policy_total"] == "8370.00"
    assert body_b["payable"]["sign_estimate_total"] == "8680.04"
    assert body_b["payable"]["recalc_delta"] == "-310.04"

    # 边界 3：旧单历史对公补贴 1.0‰ + 比例型阶段/特别同样按原始值一次舍入。
    expected_sign_c = compute_legacy_sales_policy_amount(
        Decimal("2800014.00"),
        rate,
        Decimal("1.000"),
        stage_mode="ratio",
        stage_value=Decimal("0.5"),
        special_mode="ratio",
        special_value=Decimal("0.1"),
    )
    expected_disb_c = compute_legacy_sales_policy_amount(
        Decimal("2700000.00"),
        rate,
        Decimal("1.000"),
        stage_mode="ratio",
        stage_value=Decimal("0.5"),
        special_mode="ratio",
        special_value=Decimal("0.1"),
    )
    assert expected_sign_c == Decimal("11480.06")
    assert expected_disb_c == Decimal("11070.00")
    _order_c, finance_c = add_order(
        db,
        finance_env,
        seq=103,
        loan_method="商贷",
        sign_commercial="2800014.00",
        disb_commercial="2700000.00",
        policy_snapshot=snapshot_b,
        sales_policy_amount=expected_disb_c,
        sales_stage_mode="ratio",
        sales_stage_value="0.5",
        sales_special_mode="ratio",
        sales_special_value="0.1",
        sales_pub_subsidy=True,
        sales_pub_subsidy_rate="1.000",
        advance=False,
        d0_offset=10,
    )
    body_c = _detail(client, finance_c.id)
    assert body_c["payable"]["policy_total"] == "11070.00"
    assert body_c["payable"]["sign_estimate_total"] == "11480.06"
    assert body_c["payable"]["recalc_delta"] == "-410.06"

    # 普通固定金额阶段/特别基准保持不变：8350.00 → 8225.00，-125.00。
    _order_d, finance_d = add_order(db, finance_env, seq=104, advance=False, d0_offset=10)
    body_d = _detail(client, finance_d.id)
    assert body_d["payable"]["sign_estimate_total"] == "8350.00"
    assert body_d["payable"]["policy_total"] == "8225.00"
    assert body_d["payable"]["recalc_delta"] == "-125.00"


def test_dangling_branch_uses_default_days_instead_of_orphan_setting(
    client: TestClient, finance_env: dict
) -> None:
    """悬空 branch_id 的历史订单按默认 90 天计（049 §10.2 #8），不读取不可见/不可改的孤立设置行。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    b1: int = finance_env["b1"]
    b3: int = finance_env["b3"]
    saved = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "branches": [{"branch_id": b1, "days": 10}, {"branch_id": b3, "days": 30}],
        },
    )
    assert saved.status_code == 200, saved.text
    _o_dangling, dangling = add_order(
        db, finance_env, seq=111, advance=False, d0_offset=88, branch_id=b1
    )
    _o_existing, existing = add_order(
        db, finance_env, seq=112, advance=False, d0_offset=70, branch_id=b3
    )
    db.execute(delete(BankBranch).where(BankBranch.id == b1))
    db.commit()

    body = client.get(f"{FINANCE}/reminders").json()
    assert [branch["branch_id"] for branch in body["settings"]["branches"]] == [b3]
    dangling_item = next(item for item in body["items"] if item["key"] == f"recv-{dangling.id}")
    # 悬空机构：默认 90 天 → d0(今天-88) + 90 = 今天+2；不得套用孤立行 10 天（今天-78，已逾期）。
    assert dangling_item["institution_name"] == "中信银行上海静安支行"
    assert dangling_item["due_date"] == (today + timedelta(days=2)).isoformat()
    assert dangling_item["days"] == 2
    assert dangling_item["state"] == "soon"
    # 仍存在机构的自定义天数照常生效：d0(今天-70) + 30 = 今天-40。
    existing_item = next(item for item in body["items"] if item["key"] == f"recv-{existing.id}")
    assert existing_item["due_date"] == (today - timedelta(days=40)).isoformat()
    assert existing_item["state"] == "over"

    # 结算汇总与列表在悬空机构下不报错，按展示名归组。
    bank = client.get(f"{FINANCE}/settlements/bank")
    assert bank.status_code == 200, bank.text
    group = next(
        group
        for group in bank.json()["groups"]
        if group["institution_name"] == "中信银行上海静安支行"
    )
    assert group["disbursed_order_count"] == 1
    assert group["receivable_out"] == "9800.00"


def test_shanghai_date_and_disbursed_at_fallback(client: TestClient, finance_env: dict) -> None:
    """D0 回退取 finance.disbursed_at 的上海业务日；naive 时间沿用仓库约定按 UTC 解释。"""
    assert shanghai_date(None) is None
    assert shanghai_date(datetime(2026, 12, 15, 15, 59, tzinfo=UTC)) == date(2026, 12, 15)
    assert shanghai_date(datetime(2026, 12, 15, 16, 30, tzinfo=UTC)) == date(2026, 12, 16)
    assert shanghai_date(datetime(2026, 12, 15, 16, 30)) == date(2026, 12, 16)

    db: Session = finance_env["db"]
    order, finance = add_order(db, finance_env, seq=121, advance=False, d0_offset=10)
    order.disbursement_date = None
    finance.disbursed_at = datetime(2026, 12, 15, 16, 30, tzinfo=UTC)
    db.commit()
    body = _detail(client, finance.id)
    assert body["disbursement_date"] == "2026-12-16"
    assert body["receivable_due_date"] == "2027-03-16"
    assert body["payable_due_date"] == "2027-02-14"
    assert body["bank"]["due_date"] == "2027-03-16"


def test_alert_entries_day_boundaries(finance_env: dict) -> None:
    """提醒队列边界：已放款未结且 days<=7 才进入；days=8 不进、7/0 为 soon、-1 为 over。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    cases: list[tuple[int, list[tuple[str, int, str, str]]]] = [
        (82, []),
        (
            83,
            [
                ("receivable", 7, "soon", "剩 7 天"),
                ("payable", 7, "soon", "剩 7 天"),
            ],
        ),
        (
            90,
            [
                ("receivable", 0, "soon", "今天到期"),
                ("payable", 0, "soon", "今天到期"),
            ],
        ),
        (
            91,
            [
                ("receivable", -1, "over", "逾期 1 天"),
                ("payable", -1, "over", "逾期 1 天"),
            ],
        ),
    ]
    for index, (offset, expected) in enumerate(cases):
        _order, finance = add_order(
            db, finance_env, seq=130 + index, advance=True, d0_offset=offset
        )
        _, calc = load_one_computed(db, finance.id)
        entries = alert_entries(calc)
        assert [(entry.kind, entry.days, entry.state, entry.note) for entry in entries] == expected
        for entry in entries:
            assert entry.due_date == today + timedelta(days=90 - offset)
            assert entry.outstanding > 0


def test_db_id_bounds_return_404_or_422_not_500(client: TestClient, finance_env: dict) -> None:
    """越界整数 id（超出 PostgreSQL INTEGER）按不存在/格式非法返回，不得 500。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=131, advance=False, d0_offset=10)
    int32_over = 2_147_483_648  # INTEGER 上限 + 1

    # 路径参数越界（int32 max+1 / 0 / 负数）：统一按「财务订单不存在」404 处理。
    for bad_id in (int32_over, 0, -1):
        for method, path in (
            ("GET", f"{ORDERS}/{bad_id}"),
            ("GET", f"{ORDERS}/{bad_id}/export"),
        ):
            resp = client.request(method, path)
            assert resp.status_code == 404, (method, path, resp.text)
            assert resp.json()["code"] == 40401
            assert resp.json()["message"] == "财务订单不存在"
        receipt = client.post(
            f"{ORDERS}/{bad_id}/receipts",
            data={"item_keys": ["company_pub"], "received_date": today},
        )
        assert receipt.status_code == 404, (bad_id, receipt.text)
        assert receipt.json()["code"] == 40401
        payment = client.post(
            f"{ORDERS}/{bad_id}/payments", data={"amount": "100.00", "paid_date": today}
        )
        assert payment.status_code == 404, (bad_id, payment.text)
        assert payment.json()["code"] == 40401

    # int32 上界本身合法（库中不存在）→ 仍是 404 而非 500。
    edge = client.get(f"{ORDERS}/2147483647")
    assert edge.status_code == 404, edge.text
    assert edge.json()["code"] == 40401

    # 批量垫付 ids：类型非 int/bool → 422 fieldErrors.ids；合法但不存在的正整数 id → 404。
    bad_type = client.post(
        f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [finance.id, "x"]}
    )
    assert bad_type.status_code == 422, bad_type.text
    assert bad_type.json()["fieldErrors"]["ids"] == "财务订单 ID 格式不正确"
    # 合法但不存在的正整数 / 越界（int32 max+1、超大、0、负数）id → 404，不得 500。
    for missing_id in (2_000_000_000, 2_147_483_648, 10**30, -(10**30), 0, -1):
        missing = client.post(
            f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [missing_id]}
        )
        assert missing.status_code == 404, (missing_id, missing.text)
        assert missing.json()["code"] == 40401
        assert missing.json()["message"] == "财务订单不存在"

    # 提醒设置的机构 id 越界 → 422 fieldErrors.branches，不落配置。
    for bad_branch in (int32_over, 10**30, -(10**30)):
        resp = client.put(
            f"{FINANCE}/reminders/settings",
            json={
                "employee_non_advance_days": 60,
                "employee_advance_days": 90,
                "branches": [{"branch_id": bad_branch, "days": 30}],
            },
        )
        assert resp.status_code == 422, (bad_branch, resp.text)
        assert resp.json()["code"] == 42201
        assert resp.json()["fieldErrors"]["branches"] == "机构不存在"

    db.expire_all()
    assert get_finance(db, finance.id).advance_subsidy is False
    assert _audits(db, "finance.advance_subsidy.update") == []


def test_remark_trims_before_max_200_check(client: TestClient, finance_env: dict) -> None:
    """049 §5.5/§5.6：remark 先 trim 再判 max 200；不得因原始尾随空格误拒，超长统一 422 中文。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=141, advance=False, d0_offset=10)
    padded = "a" * 199 + "  "  # 原始 201 字符，trim 后 199 ≤ 200 合法
    pay = client.post(
        f"{ORDERS}/{finance.id}/payments",
        data={"amount": "1.00", "paid_date": today, "remark": padded},
    )
    assert pay.status_code == 201, pay.text
    receive = client.post(
        f"{ORDERS}/{finance.id}/receipts",
        data={
            "item_keys": ["company_pub"],
            "received_date": today,
            "remark": padded,
        },
    )
    assert receive.status_code == 201, receive.text
    db.expire_all()
    payment = db.scalars(
        select(FinancePayment).where(FinancePayment.finance_order_id == finance.id)
    ).one()
    receipt = db.scalars(
        select(FinanceReceipt).where(FinanceReceipt.finance_order_id == finance.id)
    ).one()
    assert payment.remark == "a" * 199
    assert receipt.remark == "a" * 199

    too_long = "b" * 201
    for resp in (
        client.post(
            f"{ORDERS}/{finance.id}/payments",
            data={"amount": "1.00", "paid_date": today, "remark": too_long},
        ),
        client.post(
            f"{ORDERS}/{finance.id}/receipts",
            data={
                "item_keys": ["company_pub"],
                "received_date": today,
                "remark": too_long,
            },
        ),
    ):
        assert resp.status_code == 422, resp.text
        body = resp.json()
        assert body["code"] == 42253
        assert body["fieldErrors"]["remark"] == "备注不能超过 200 个字符"


def test_legacy_order_without_sales_policy_side_has_consistent_labels(
    client: TestClient, finance_env: dict
) -> None:
    """历史遗留单 side/rate/amount 为空：政策文案与应付构成基础项同侧（均按对公），不崩溃。"""
    db: Session = finance_env["db"]
    order, finance = add_order(db, finance_env, seq=151, advance=False, d0_offset=10)
    # 模拟开发库历史遗留行：side/rate/amount/version 全空（满足 sales_policy 成对约束），
    # policy_snapshot 非 NULL 但不含员工端/公司端政策字段。
    order.sales_policy_side = None
    order.sales_policy_rate = None
    order.sales_policy_amount = None
    order.sales_policy_version_no = None
    order.sales_stage_mode = None
    order.sales_stage_value = None
    order.sales_special_mode = None
    order.sales_special_value = None
    order.policy_snapshot = {"version_no": 4, "effective_from": "2026-09-01"}
    db.commit()

    body = _detail(client, finance.id)
    assert body["payable"]["policy_total"] == "0.00"
    assert body["payable"]["sign_estimate_total"] is None
    assert body["payable"]["recalc_delta"] is None
    assert body["payable"]["policy_text"].startswith("销售政策（对公 0‰）")
    payable_items = body["payable"]["items"]
    assert payable_items[0]["key"] == "base"
    assert payable_items[0]["name"] == "对公基础积分"
    assert payable_items[0]["amount"] == "0.00"
    assert payable_items[0]["formula"].endswith("（积分比例，销售政策二选一）")
    assert body["payable"]["payable_total"] == "0.00"
    assert body["payable"]["payable_out"] == "0.00"
    assert body["payable_state"] == "settled"
    assert body["payable"]["due_state"] == "settled"
    assert body["payable"]["recalc_note"] == (
        "签单预估不可计算，当前销售政策合计 0.00 积分。"
        "财务未标记垫付，不计垫付补贴；员工应付 0.00 积分，不计入绩效内佣。"
    )

    # 对照：明确 pri 的单仍为「对私基础积分 / 对私」。
    _o_pri, finance_pri = add_order(
        db,
        finance_env,
        seq=152,
        advance=False,
        d0_offset=10,
        sales_policy_side="pri",
        sales_stage_value=None,
        sales_special_value=None,
    )
    pri_body = _detail(client, finance_pri.id)
    assert pri_body["payable"]["policy_text"].startswith("销售政策（对私 2.5‰）")
    assert pri_body["payable"]["items"][0]["name"] == "对私基础积分"
