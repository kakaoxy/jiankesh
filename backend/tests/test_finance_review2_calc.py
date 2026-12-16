"""049 财务计算/查询/结算/提醒链路复核回归（fin-calc-reads）：悬空机构 id 与缺失机构归组。

覆盖 049 §4.5：列表/详情/银行结算只下发仍存在的 branch_id / bank_id；悬空历史机构保留
展示名快照并按默认 90 天计算（§10.2 #8），与提醒设置只列现存机构保持一致；机构缺失
（无 branch 行、无名称快照）的订单统一归入一个「未登记机构」组（branch_id/bank_id=None）。
测试数据全部为假数据。
"""

# ruff: noqa: F811

from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    FINANCE,
    ORDERS,
    add_order,
    finance_env,
)

from app.models import Bank, BankBranch, MortgageOrder


def test_dangling_branch_exposes_no_stale_id_but_keeps_history_display(
    client: TestClient, finance_env: dict
) -> None:
    """已删除签单机构：列表/详情/银行组 branch_id=None；展示名/银行/默认 90 天口径保持。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    b1: int = finance_env["b1"]
    b3: int = finance_env["b3"]
    bank1_id: int = finance_env["bank1"].id
    saved = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "branches": [{"branch_id": b1, "days": 10}, {"branch_id": b3, "days": 30}],
        },
    )
    assert saved.status_code == 200, saved.text
    _o1, dangling = add_order(db, finance_env, seq=411, advance=False, d0_offset=88, branch_id=b1)
    _o2, existing = add_order(db, finance_env, seq=412, advance=False, d0_offset=70, branch_id=b3)
    db.execute(delete(BankBranch).where(BankBranch.id == b1))
    db.commit()

    items = {item["id"]: item for item in client.get(ORDERS).json()["items"]}
    dangling_item = items[dangling.id]
    assert dangling_item["bank_branch_id"] is None
    assert dangling_item["institution_name"] == "中信银行上海静安支行"
    assert dangling_item["bank_id"] == bank1_id and dangling_item["bank_name"] == "中信银行"
    # 悬空机构回款不读取孤立设置行（10 天），按默认 90 天：D0=今天-88 → 今天+2；
    # 员工应付按全局非垫付 60 天 → 今天-28（逾期 28 天），与机构无关。
    assert dangling_item["receivable_due_date"] == (today + timedelta(days=2)).isoformat()
    assert dangling_item["payable_due_date"] == (today - timedelta(days=28)).isoformat()
    assert dangling_item["receivable_state"] == "soon" and dangling_item["payable_state"] == "over"

    detail = client.get(f"{ORDERS}/{dangling.id}").json()
    assert detail["bank_branch_id"] is None
    assert detail["institution_name"] == "中信银行上海静安支行"
    assert detail["bank"]["branch_name"] == "中信银行上海静安支行"
    assert detail["bank"]["bank_name"] == "中信银行"
    assert detail["bank"]["due_state"] == "soon"
    assert detail["payable_state"] == "over" and detail["payable_note"] == "逾期 28 天"

    # 银行仍存在：按 bank_id 筛选照常命中；悬空机构不进入银行选项之外的新 bank。
    filtered = client.get(ORDERS, params={"bank_id": bank1_id}).json()
    assert [item["id"] for item in filtered["items"]] == [dangling.id]

    bank = client.get(f"{FINANCE}/settlements/bank").json()
    groups = {group["institution_name"]: group for group in bank["groups"]}
    assert set(groups) == {"中信银行上海静安支行", "兴业银行上海浦东支行"}
    dangling_group = groups["中信银行上海静安支行"]
    assert dangling_group["branch_id"] is None
    assert dangling_group["bank_id"] == bank1_id and dangling_group["bank_name"] == "中信银行"
    assert dangling_group["disbursed_order_count"] == 1
    assert [row["finance_order_id"] for row in dangling_group["orders"]] == [dangling.id]
    assert [row["finance_order_id"] for row in dangling_group["receipts"]] == []
    # 仍存在的机构照常下发真实 branch_id 与自定义天数。
    existing_group = groups["兴业银行上海浦东支行"]
    assert existing_group["branch_id"] == b3
    assert existing_group["disbursed_order_count"] == 1
    assert existing_group["orders"][0]["due_date"] == (today - timedelta(days=40)).isoformat()
    assert existing_group["orders"][0]["state"] == "over"

    # 提醒设置只列现存机构；按现存机构保存成功；悬空机构仍不可单独设置。
    rem = client.get(f"{FINANCE}/reminders").json()
    assert [row["branch_id"] for row in rem["settings"]["branches"]] == [b3]
    rem_items = {item["key"]: item for item in rem["items"]}
    dangling_recv = rem_items[f"recv-{dangling.id}"]
    assert dangling_recv["institution_name"] == "中信银行上海静安支行"
    assert dangling_recv["due_date"] == (today + timedelta(days=2)).isoformat()
    assert dangling_recv["days"] == 2 and dangling_recv["state"] == "soon"
    existing_recv = rem_items[f"recv-{existing.id}"]
    assert existing_recv["due_date"] == (today - timedelta(days=40)).isoformat()
    assert existing_recv["days"] == -40 and existing_recv["state"] == "over"
    roundtrip = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": rem["settings"]["employee_non_advance_days"],
            "employee_advance_days": rem["settings"]["employee_advance_days"],
            "branches": [
                {"branch_id": row["branch_id"], "days": row["days"]}
                for row in rem["settings"]["branches"]
            ],
        },
    )
    assert roundtrip.status_code == 200, roundtrip.text
    assert [row["branch_id"] for row in roundtrip.json()["settings"]["branches"]] == [b3]
    rejected = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "branches": [{"branch_id": b1, "days": 10}],
        },
    )
    assert rejected.status_code == 422
    assert rejected.json()["code"] == 42255
    assert rejected.json()["fieldErrors"]["branches"] == "机构不存在"


def test_dangling_branch_and_bank_ids_drop_while_history_name_and_totals_hold(
    client: TestClient, finance_env: dict
) -> None:
    """开发库遗留演示单形态：branch、bank 行均不存在 → 列表/组/详情 id 全为 None，仍按名并组。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    b1: int = finance_env["b1"]
    bank1_id: int = finance_env["bank1"].id
    _o1, older = add_order(db, finance_env, seq=421, advance=False, d0_offset=88, branch_id=b1)
    _o2, newer = add_order(
        db, finance_env, seq=422, advance=False, d0_offset=60, branch_id=b1, cost_amount="80.00"
    )
    db.execute(delete(BankBranch).where(BankBranch.id == b1))
    db.execute(delete(Bank).where(Bank.id == bank1_id))
    db.commit()

    list_body = client.get(ORDERS).json()
    assert list_body["bank_options"] == []
    assert list_body["total"] == 2
    items = {item["id"]: item for item in list_body["items"]}
    for finance_id in (older.id, newer.id):
        item = items[finance_id]
        assert item["bank_branch_id"] is None
        assert item["bank_id"] is None and item["bank_name"] is None
        assert item["institution_name"] == "中信银行上海静安支行"
        assert item["disbursed"] is True

    detail = client.get(f"{ORDERS}/{newer.id}").json()
    assert detail["bank_branch_id"] is None
    assert detail["bank_id"] is None and detail["bank_name"] is None
    assert detail["bank"]["branch_name"] == "中信银行上海静安支行"
    assert detail["bank"]["bank_name"] is None
    assert detail["receivable_total"] == "9800.00" and detail["payable_total"] == "8225.00"

    # 悬空银行 id 不再作为筛选维度：按旧 bank_id 过滤无命中，也不出现在 bank_options。
    filtered = client.get(ORDERS, params={"bank_id": bank1_id}).json()
    assert filtered["total"] == 0 and filtered["items"] == []
    assert filtered["stats"] == list_body["stats"]

    bank = client.get(f"{FINANCE}/settlements/bank").json()
    assert bank["stats"]["institution_count"] == 1
    assert bank["stats"]["receivable_total"] == "19600.00"
    groups = bank["groups"]
    assert len(groups) == 1
    group = groups[0]
    assert group["branch_id"] is None
    assert group["bank_id"] is None and group["bank_name"] is None
    assert group["institution_name"] == "中信银行上海静安支行"
    assert group["disbursed_order_count"] == 2 and group["pending_order_count"] == 0
    assert group["receivable_total"] == "19600.00" and group["receivable_out"] == "19600.00"
    # 组内订单按应收状态 soon<later 再 due_date 升序（旧单今天+2，新单今天+30）。
    assert [row["finance_order_id"] for row in group["orders"]] == [older.id, newer.id]
    assert [row["due_date"] for row in group["orders"]] == [
        (today + timedelta(days=2)).isoformat(),
        (today + timedelta(days=30)).isoformat(),
    ]
    assert row_state(group, older.id) == "soon"
    assert row_state(group, newer.id) == "later"
    assert group["due_state"] == "soon" and group["due_main"] == "即将到期 1 笔"
    assert group["due_sub"] == f"最早到期 {(today + timedelta(days=2)):%m-%d}（剩 2 天）"

    rem = client.get(f"{FINANCE}/reminders").json()
    assert rem["settings"]["branches"] == []
    recv_keys = [item["key"] for item in rem["items"] if item["kind"] == "receivable"]
    assert recv_keys == [f"recv-{older.id}"]
    assert client.get(f"{FINANCE}/reminders/summary").json()["reminder_count"] == len(rem["items"])

    employees = client.get(f"{FINANCE}/settlements/employees").json()
    assert employees["stats"]["payable_total"] == "16450.00"
    assert len(employees["groups"]) == 1
    assert employees["groups"][0]["orders"][0]["institution_name"] == "中信银行上海静安支行"


def row_state(group: dict, finance_order_id: int) -> str:
    return next(
        row["state"] for row in group["orders"] if row["finance_order_id"] == finance_order_id
    )


def test_unregistered_institution_orders_merge_into_single_group(
    client: TestClient, finance_env: dict
) -> None:
    """无 branch 行且无名称快照的订单：机构展示「未登记机构」，多单合为一个组，id 均为 None。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    _o1, f1 = add_order(db, finance_env, seq=431, advance=False, d0_offset=88)
    _o2, f2 = add_order(db, finance_env, seq=432, advance=True, d0_offset=88)
    for finance in (f1, f2):
        order = db.get(MortgageOrder, finance.order_id)
        assert order is not None
        order.bank_branch_id = None
        order.bank_branch_name = None
        order.bank_full_name = None
        order.bank_short_name = None
        order.bank_id = None
    db.commit()

    list_body = client.get(ORDERS).json()
    assert list_body["bank_options"] == []
    items = list_body["items"]
    assert len(items) == 2
    for item in items:
        assert item["bank_branch_id"] is None
        assert item["bank_id"] is None and item["bank_name"] is None
        assert item["institution_name"] == "未登记机构"

    bank = client.get(f"{FINANCE}/settlements/bank").json()
    assert bank["stats"]["institution_count"] == 1
    assert bank["stats"]["receivable_total"] == "19600.00"
    assert bank["stats"]["pending_count"] == 0
    groups = bank["groups"]
    assert len(groups) == 1
    group = groups[0]
    assert group["branch_id"] is None
    assert group["bank_id"] is None and group["bank_name"] is None
    assert group["institution_name"] == "未登记机构"
    assert group["disbursed_order_count"] == 2
    assert group["receivable_total"] == "19600.00" and group["receivable_paid"] == "0.00"
    assert group["due_state"] == "soon"
    assert [row["finance_order_id"] for row in group["orders"]] == [f2.id, f1.id]
    for row in group["orders"]:
        assert row["due_date"] == (today + timedelta(days=2)).isoformat()
        assert row["note"] == "剩 2 天"
    assert group["due_main"] == "即将到期 2 笔"
    assert group["due_sub"] == f"最早到期 {(today + timedelta(days=2)):%m-%d}（剩 2 天）"

    rem = client.get(f"{FINANCE}/reminders").json()
    assert rem["settings"]["branches"] == []
    rem_by_key = {item["key"]: item for item in rem["items"]}
    assert rem_by_key[f"recv-{f1.id}"]["institution_name"] == "未登记机构"
    assert rem_by_key[f"recv-{f1.id}"]["party_name"] == "未登记机构"
    assert "recv-" + str(f1.id) in rem_by_key
    # 未登记机构同组订单的应收均按默认 90 天；非垫付应付 60 天（逾期 28 天）、垫付应付 90 天。
    assert rem["stats"]["total_count"] == 4
    assert rem_by_key[f"pay-{f1.id}"]["note"] == "逾期 28 天"
    assert rem_by_key[f"pay-{f2.id}"]["note"] == "剩 2 天"
    assert client.get(f"{FINANCE}/reminders/summary").json() == {
        "reminder_count": 4,
        "overdue_count": 1,
        "soon_count": 3,
    }

    employees = client.get(f"{FINANCE}/settlements/employees").json()
    assert employees["stats"]["employee_count"] == 1
    assert employees["stats"]["payable_total"] == "17275.00"
    assert employees["groups"][0]["disbursed_order_count"] == 2


def test_missing_or_stale_branch_id_falls_back_to_unique_name_match(
    client: TestClient, finance_env: dict
) -> None:
    """order.bank_branch_id 缺失或悬空时按机构名唯一匹配到现存 branch：仍下发真实 id 与机构天数。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    b1: int = finance_env["b1"]
    saved = client.put(
        f"{FINANCE}/reminders/settings",
        json={
            "employee_non_advance_days": 60,
            "employee_advance_days": 90,
            "branches": [{"branch_id": b1, "days": 10}],
        },
    )
    assert saved.status_code == 200, saved.text
    _o1, missing_id = add_order(db, finance_env, seq=441, advance=False, d0_offset=88)
    _o2, stale_id = add_order(db, finance_env, seq=442, advance=False, d0_offset=88)
    first = db.get(MortgageOrder, missing_id.order_id)
    second = db.get(MortgageOrder, stale_id.order_id)
    assert first is not None and second is not None
    first.bank_branch_id = None
    second.bank_branch_id = 987654  # 悬空 id，但名称快照唯一匹配现存 b1
    db.commit()

    list_body = client.get(ORDERS).json()
    items = {item["id"]: item for item in list_body["items"]}
    for finance in (missing_id, stale_id):
        item = items[finance.id]
        assert item["bank_branch_id"] == b1
        assert item["institution_name"] == "中信银行上海静安支行"
        assert item["receivable_due_date"] == (today - timedelta(days=78)).isoformat()
        assert item["payable_due_date"] == (today - timedelta(days=28)).isoformat()
        assert item["receivable_state"] == "over" and item["receivable_note"] == "逾期 78 天"

    detail = client.get(f"{ORDERS}/{stale_id.id}").json()
    assert detail["bank_branch_id"] == b1

    bank = client.get(f"{FINANCE}/settlements/bank").json()
    groups = bank["groups"]
    assert len(groups) == 1
    group = groups[0]
    assert group["branch_id"] == b1 and group["institution_name"] == "中信银行上海静安支行"
    assert group["disbursed_order_count"] == 2
    assert [row["finance_order_id"] for row in group["orders"]] == [stale_id.id, missing_id.id]
    assert group["due_state"] == "over" and group["due_main"] == "逾期 2 笔"
    assert group["due_sub"] == f"最早到期 {(today - timedelta(days=78)):%m-%d}"

    rem = client.get(f"{FINANCE}/reminders").json()
    assert rem["settings"]["branches"] == [
        {
            "branch_id": b1,
            "institution_name": "中信银行上海静安支行",
            "days": 10,
            "is_custom": True,
        }
    ]
    recv_items = [
        item
        for item in rem["items"]
        if item["key"] in (f"recv-{missing_id.id}", f"recv-{stale_id.id}")
    ]
    assert len(recv_items) == 2
    assert all(item["days"] == -78 and item["state"] == "over" for item in recv_items)
