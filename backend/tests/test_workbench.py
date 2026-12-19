# ruff: noqa: F811
"""工作台模块接口测试（058 §7）：测试数据全部虚构，自建 ORM 造数。"""

from __future__ import annotations

import calendar
from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    _grant,
    _login,
    add_order,
    finance_env,
    seed_payment,
    seed_receipt,
)

from app.core.security import hash_password
from app.models import (
    AuditLog,
    Role,
    RolePermission,
    User,
    UserRole,
)

WB = "/api/v1/workbench"
SIGNING = f"{WB}/signing"
FINANCE = f"{WB}/finance"
GROUPS = f"{WB}/groups"
TEST_PASSWORD = "{{SECRET_wb_test_pw}}"
ADMIN_ID = 1

_ALL_ITEMS = [
    ("company_pub", "对公积分", "4950.00"),
    ("company_pri", "对私积分", "2200.00"),
    ("company_sub", "对公补贴", "1100.00"),
    ("stage", "阶段政策", "1050.00"),
    ("special", "特别政策", "500.00"),
]
_REST_ITEMS = _ALL_ITEMS[1:]


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _month_key(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def _month_last_day(year: int, month: int) -> date:
    return date(year, month, calendar.monthrange(year, month)[1])


@pytest.fixture
def wb_env(finance_env: dict) -> dict:
    """在 finance_env 基础上建销售 / 运营 / 财务用户与角色（均为假数据）。"""
    db: Session = finance_env["db"]
    _grant(db, 2, ("order.appointment.view", "order.appointment.create"))
    db.add_all(
        [
            Role(id=3, code="operations", name="工作台运营", data_scope="all_orders"),
            Role(id=4, code="finance", name="工作台财务", data_scope="all_orders"),
        ]
    )
    db.flush()
    db.add_all(
        [
            RolePermission(role_id=3, permission_key="order.dispatch.view"),
            RolePermission(role_id=3, permission_key="order.case.view"),
            RolePermission(role_id=4, permission_key="finance.order.view"),
        ]
    )
    users = [
        (101, "测试销售甲", "wbsales101", "active", 2),
        (102, "测试销售乙", "wbsales102", "active", 2),
        (103, "测试销售丙", "wbsales103", "active", 2),
        (104, "停用销售", "wbsales104", "inactive", 2),
        (105, "测试运营", "wbops", "active", 3),
        (106, "测试财务", "wbfin", "active", 4),
    ]
    for user_id, name, account, status, role_id in users:
        db.add(
            User(
                id=user_id,
                name=name,
                account=account,
                phone=f"1390001{user_id:04d}",
                password_hash=hash_password(TEST_PASSWORD),
                department_id=1,
                status=status,
                must_change_password=False,
            )
        )
        db.flush()
        db.add(UserRole(user_id=user_id, role_id=role_id))
    db.commit()
    return finance_env


def _login_wb(client: TestClient, account: str) -> None:
    _login(client, account, TEST_PASSWORD)


def _order(
    env: dict,
    *,
    seq: int,
    sign_date: date | None = None,
    amount: object = "100000.00",
    **kwargs: object,
):
    today: date = env["today"]
    target = sign_date or today
    return add_order(
        env["db"],
        env,
        seq=seq,
        sign_offset=(today - target).days,
        sign_commercial=amount,
        **kwargs,
    )


def _fmt(amount: Decimal | int | str) -> str:
    return f"{Decimal(amount):.2f}"


def _expected_totals(
    entries: list[tuple[date, str]], *, as_of: date, week_start: date, month_start: date
) -> dict[str, tuple[int, Decimal]]:
    buckets = {
        "day": [entry for entry in entries if entry[0] == as_of],
        "week": [entry for entry in entries if week_start <= entry[0] <= as_of],
        "month": [entry for entry in entries if month_start <= entry[0] <= as_of],
    }
    return {
        key: (len(rows), sum((Decimal(amount) for _, amount in rows), Decimal("0")))
        for key, rows in buckets.items()
    }


def _assert_period_stats(stats: dict, expected: tuple[int, Decimal]) -> None:
    count, amount = expected
    assert stats["count"] == count
    assert stats["amount"] == _fmt(amount)


# ---------- 1. 签单范围 / 期间 / 趋势 ----------


def test_signing_periods_valid_scope_and_trend(client: TestClient, wb_env: dict) -> None:
    db: Session = wb_env["db"]
    today: date = wb_env["today"]
    month_start = date(today.year, today.month, 1)
    week_start = today - timedelta(days=today.weekday())
    prev_y, prev_m = _shift_month(today.year, today.month, -1)
    prev_first = date(prev_y, prev_m, 1)
    prev_last = _month_last_day(prev_y, prev_m)
    first_y, first_m = _shift_month(today.year, today.month, -5)
    trend_first = date(first_y, first_m, 1)
    out_y, out_m = _shift_month(today.year, today.month, -6)
    out_trend = date(out_y, out_m, 15)

    entries: list[tuple[date, str]] = []

    def _add(seq: int, day: date, amount: str, **kwargs: object):
        _order(wb_env, seq=seq, sign_date=day, amount=amount, **kwargs)
        entries.append((day, amount))

    _add(1101, today, "100000.00")
    if week_start < today:
        _add(1102, week_start, "200000.00")
    if month_start < week_start:
        _add(1103, month_start, "300000.00")
    _add(1104, prev_first, "410000.00")
    _add(1105, prev_last, "400000.00")
    _add(1106, trend_first, "500000.00")
    _add(1107, out_trend, "600000.00")
    _add(1108, today, "150000.00", disbursed=False)
    sign_order, _ = _order(wb_env, seq=1115, sign_date=today, amount="120000.00")
    sign_order.stage = "sign"
    sign_order.business_confirm = "pending"
    db.commit()
    entries.append((today, "120000.00"))

    # 非有效签单：无签单日期 / 已取消 / 商贷额为空 / 商贷额为负。
    appointment, _ = _order(wb_env, seq=1109, sign_date=today, amount="700000.00")
    appointment.sign_date = None
    appointment.stage = "sign"
    cancelled, _ = _order(wb_env, seq=1110, sign_date=today, amount="800000.00")
    cancelled.stage = "cancelled"
    null_amount, _ = _order(wb_env, seq=1111, sign_date=today, amount=None)
    assert null_amount.commercial_loan_amount is None
    negative, _ = _order(wb_env, seq=1112, sign_date=today, amount="-1.00")
    assert negative.commercial_loan_amount == Decimal("-1.00")
    future_day, _ = _order(
        wb_env, seq=1113, sign_date=today + timedelta(days=1), amount="900000.00"
    )
    db.commit()

    response = client.get(SIGNING)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["month"] == _month_key(today.year, today.month)
    assert body["is_current_month"] is True
    assert body["scope"] == "full"
    assert body["as_of"] == today.isoformat()
    assert body["can_manage_groups"] is True
    assert body["periods"] == {
        "day": {"start": today.isoformat(), "end": today.isoformat()},
        "week": {"start": week_start.isoformat(), "end": today.isoformat()},
        "month": {"start": month_start.isoformat(), "end": today.isoformat()},
    }

    expected = _expected_totals(
        entries, as_of=today, week_start=week_start, month_start=month_start
    )
    for key in ("day", "week", "month"):
        _assert_period_stats(body["totals"][key], expected[key])
    assert expected["day"][0] == 3
    assert expected["day"][1] == Decimal("370000.00")

    # 趋势：6 个自然月（含所选月），无数据补 0，最后一项等于本月合计。
    expected_months = [
        _month_key(*_shift_month(today.year, today.month, delta)) for delta in range(-5, 1)
    ]
    assert [item["month"] for item in body["trend"]] == expected_months
    for item in body["trend"]:
        month_entries = [
            (day, amount)
            for day, amount in entries
            if _month_key(day.year, day.month) == item["month"] and day <= today
        ]
        assert item["count"] == len(month_entries)
        assert item["amount"] == _fmt(
            sum((Decimal(amount) for _, amount in month_entries), Decimal("0"))
        )
    assert body["trend"][-1]["count"] == expected["month"][0]
    assert body["trend"][-1]["amount"] == _fmt(expected["month"][1])
    prev_item = body["trend"][-2]
    assert prev_item == {"month": _month_key(prev_y, prev_m), "count": 2, "amount": "810000.00"}
    assert body["trend"][0] == {"month": expected_months[0], "count": 1, "amount": "500000.00"}

    # available_months：有效签单月份 + 当前月，降序，不含不可查询的未来月。
    current_key = _month_key(today.year, today.month)
    expected_available = sorted(
        {current_key}
        | {
            _month_key(day.year, day.month)
            for day, _ in entries
            if _month_key(day.year, day.month) <= current_key
        },
        reverse=True,
    )
    assert body["available_months"] == expected_available
    assert body["available_months"][0] == current_key

    # 银行：全部落在同一签单机构；只返回所选月有有效签单的机构。
    assert len(body["banks"]) == 1
    bank = body["banks"][0]
    assert bank["bank_branch_id"] == wb_env["b1"]
    assert bank["bank_name"] == "中信银行"
    assert bank["institution_name"] == "上海静安支行"
    for key in ("day", "week", "month"):
        _assert_period_stats(bank[key], expected[key])
    assert future_day.sign_date == today + timedelta(days=1)

    # 历史月：as_of = 月末，周从周一至月末；周只计月末周内订单，月计全月。
    hist = client.get(SIGNING, params={"month": _month_key(prev_y, prev_m)})
    assert hist.status_code == 200, hist.text
    hist_body = hist.json()
    assert hist_body["month"] == _month_key(prev_y, prev_m)
    assert hist_body["is_current_month"] is False
    assert hist_body["as_of"] == prev_last.isoformat()
    hist_week_start = prev_last - timedelta(days=prev_last.weekday())
    assert hist_body["periods"] == {
        "day": {"start": prev_last.isoformat(), "end": prev_last.isoformat()},
        "week": {"start": hist_week_start.isoformat(), "end": prev_last.isoformat()},
        "month": {"start": prev_first.isoformat(), "end": prev_last.isoformat()},
    }
    _assert_period_stats(hist_body["totals"]["day"], (1, Decimal("400000.00")))
    _assert_period_stats(hist_body["totals"]["week"], (1, Decimal("400000.00")))
    _assert_period_stats(hist_body["totals"]["month"], (2, Decimal("810000.00")))
    assert hist_body["trend"][-1] == {
        "month": _month_key(prev_y, prev_m),
        "count": 2,
        "amount": "810000.00",
    }
    assert hist_body["available_months"] == expected_available

    # 未来月 / 非法 month 统一 422 + fieldErrors.month。
    next_y, next_m = _shift_month(today.year, today.month, 1)
    future = client.get(SIGNING, params={"month": _month_key(next_y, next_m)})
    assert future.status_code == 422
    assert future.json()["fieldErrors"]["month"] == "不能查询未来月份"
    assert future.json()["code"] != 0
    for bad in ("2026-13", "2026-1", "abc", "", "2026-00", "0000-01"):
        invalid = client.get(SIGNING, params={"month": bad})
        assert invalid.status_code == 422, bad
        assert "month" in invalid.json()["fieldErrors"]


def test_signing_banks_include_week_only_order_from_previous_month(
    client: TestClient, wb_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """月初所在周跨上月：仅上月周一有单的机构仍须出现在 banks，week 计入而 month 为 0。"""
    fake_today = date(2026, 12, 1)  # 周二；本周周一 2026-11-30 属上月。
    week_monday = fake_today - timedelta(days=fake_today.weekday())
    assert week_monday == date(2026, 11, 30)
    monkeypatch.setattr("app.services.workbench.signing.today_shanghai", lambda: fake_today)
    _order(
        wb_env,
        seq=1151,
        sign_date=week_monday,
        amount="100000.00",
        sales_id=101,
        branch_id=wb_env["b2"],
    )
    response = client.get(SIGNING)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["month"] == "2026-12"
    assert body["is_current_month"] is True
    assert body["as_of"] == "2026-12-01"
    assert body["periods"]["week"] == {"start": "2026-11-30", "end": "2026-12-01"}
    assert body["totals"]["day"] == {"count": 0, "amount": "0.00"}
    assert body["totals"]["week"] == {"count": 1, "amount": "100000.00"}
    assert body["totals"]["month"] == {"count": 0, "amount": "0.00"}
    banks = body["banks"]
    assert len(banks) == 1
    assert banks[0]["bank_branch_id"] == wb_env["b2"]
    assert banks[0]["day"] == {"count": 0, "amount": "0.00"}
    assert banks[0]["week"] == {"count": 1, "amount": "100000.00"}
    assert banks[0]["month"] == {"count": 0, "amount": "0.00"}


# ---------- 2. 贡献分摊与合计闭环 ----------


def test_signing_allocation_and_missing_sales_closure(client: TestClient, wb_env: dict) -> None:
    db: Session = wb_env["db"]
    today: date = wb_env["today"]
    # 60 万 × 30.25% = 181500.00；报单人取 418500.00。
    order_a, _ = _order(
        wb_env,
        seq=1201,
        sign_date=today,
        amount="600000.00",
        sales_id=101,
        sales_name="测试销售甲",
        secondary_sales_name="测试销售乙",
        secondary_sales_percent="30.25",
    )
    # 第二销售人快照姓名为空时取 users.name。
    order_a.secondary_sales_name = ""
    # 100.05 × 33.33% = 33.346665 → 33.35；报单人 66.70；第二销售人为 101。
    order_b, _ = _order(
        wb_env,
        seq=1202,
        sign_date=today,
        amount="100.05",
        sales_id=103,
        sales_name="测试销售丙",
        secondary_sales_name="测试销售甲",
        secondary_sales_percent="33.33",
    )
    order_b.secondary_sales_id = 101
    _order(
        wb_env,
        seq=1203,
        sign_date=today,
        amount="200000.00",
        sales_id=102,
        sales_name="测试销售乙",
    )
    _order(
        wb_env,
        seq=1204,
        sign_date=today,
        amount="50000.00",
        sales_id=None,
        sales_name=None,
    )
    _order(
        wb_env,
        seq=1205,
        sign_date=today,
        amount="12345.00",
        sales_id=9999,
        sales_name=None,
    )
    cancelled, _ = _order(wb_env, seq=1206, sign_date=today, amount="999999.00")
    cancelled.stage = "cancelled"
    db.commit()

    body = client.get(SIGNING).json()
    assert body["totals"]["month"]["count"] == 5
    assert body["totals"]["month"]["amount"] == "862445.05"
    assert body["trend"][-1]["count"] == 5
    assert body["trend"][-1]["amount"] == "862445.05"
    assert body["banks"][0]["month"] == {"count": 5, "amount": "862445.05"}

    rows = {row["user_id"]: row for row in body["people"]["all"]}
    assert set(rows) == {2, 101, 102, 103, None, 9999}
    assert rows[101]["month"] == {"count": 1, "amount": "418533.35"}
    assert rows[101]["name"] == "测试销售甲"
    assert rows[102]["month"] == {"count": 1, "amount": "381500.00"}
    assert rows[102]["name"] == "测试销售乙"
    assert rows[103]["month"] == {"count": 1, "amount": "66.70"}
    assert rows[None]["name"] == "未归属"
    assert rows[None]["group_id"] is None
    assert rows[None]["group_name"] == "未分组"
    assert rows[None]["month"] == {"count": 1, "amount": "50000.00"}
    assert rows[9999]["name"] == "未分配"
    assert rows[9999]["month"] == {"count": 1, "amount": "12345.00"}

    # 个人 / 组 / 银行合计闭环。
    total_amount = sum(
        (Decimal(row["month"]["amount"]) for row in body["people"]["all"]), Decimal("0")
    )
    total_count = sum(row["month"]["count"] for row in body["people"]["all"])
    assert _fmt(total_amount) == body["totals"]["month"]["amount"]
    assert total_count == body["totals"]["month"]["count"]
    assert len(body["people"]["groups"]) == 1
    group = body["people"]["groups"][0]
    assert group["id"] is None and group["name"] == "未分组" and group["is_ungrouped"] is True
    assert group["totals"]["month"] == body["totals"]["month"]
    assert len(group["rows"]) == 6


def test_signing_people_and_bank_sorting(client: TestClient, wb_env: dict) -> None:
    today: date = wb_env["today"]
    _order(wb_env, seq=1301, sign_date=today, amount="200000.00", sales_id=101)
    _order(wb_env, seq=1302, sign_date=today, amount="100000.00", sales_id=102)
    _order(wb_env, seq=1303, sign_date=today, amount="100000.00", sales_id=102)
    _order(
        wb_env,
        seq=1304,
        sign_date=today,
        amount="300000.00",
        sales_id=103,
        branch_id=wb_env["b2"],
    )
    _order(wb_env, seq=1305, sign_date=today, amount="50000.00", sales_id=None, sales_name=None)
    body = client.get(SIGNING).json()

    rows = body["people"]["all"]
    expected_order = sorted(
        rows,
        key=lambda row: (
            -Decimal(row["month"]["amount"]),
            -row["month"]["count"],
            row["name"],
            row["user_id"] is None,
            row["user_id"] or 0,
        ),
    )
    assert rows == expected_order
    assert [row["user_id"] for row in rows[:4]] == [103, 102, 101, None]
    banks = body["banks"]
    assert banks == sorted(
        banks,
        key=lambda row: (
            -Decimal(row["month"]["amount"]),
            -row["month"]["count"],
            row["institution_name"],
            row["bank_branch_id"] is None,
            row["bank_branch_id"] or 0,
        ),
    )
    assert [bank["bank_branch_id"] for bank in banks] == [wb_env["b1"], wb_env["b2"]]
    assert banks[0]["month"] == {"count": 4, "amount": "450000.00"}
    assert banks[1]["month"] == {"count": 1, "amount": "300000.00"}


# ---------- 3. 分组 CRUD / 移组 / 未分组 / 审计 / 权限 ----------


def test_groups_crud_move_validation_and_audit(client: TestClient, wb_env: dict) -> None:
    db: Session = wb_env["db"]
    initial = client.get(GROUPS)
    assert initial.status_code == 200, initial.text
    body = initial.json()
    assert body["groups"] == []
    candidate_ids = {item["id"] for item in body["candidates"]}
    assert {2, 101, 102, 103} <= candidate_ids
    assert 104 not in candidate_ids  # 停用
    assert 105 not in candidate_ids and 106 not in candidate_ids  # 无报单权限
    assert all(
        item["group_id"] is None and item["group_name"] is None for item in body["candidates"]
    )

    created = client.post(GROUPS, json={"name": " 按揭一组 ", "member_ids": [101, 102]})
    assert created.status_code == 200, created.text
    body = created.json()
    assert len(body["groups"]) == 1
    group1 = body["groups"][0]
    assert group1["name"] == "按揭一组"
    assert group1["sort_order"] == 1
    assert [member["id"] for member in group1["members"]] == [102, 101]
    assert [member["name"] for member in group1["members"]] == ["测试销售乙", "测试销售甲"]
    candidates = {item["id"]: item for item in body["candidates"]}
    assert candidates[101]["group_id"] == group1["id"]
    assert candidates[101]["group_name"] == "按揭一组"
    assert candidates[103]["group_id"] is None

    second = client.post(GROUPS, json={"name": "按揭二组", "member_ids": [103]})
    assert second.status_code == 200, second.text
    group2 = second.json()["groups"][1]
    assert group2["sort_order"] == 2
    empty = client.post(GROUPS, json={"name": "空组"})
    assert empty.status_code == 200, empty.text
    assert empty.json()["groups"][2]["members"] == []
    assert empty.json()["groups"][2]["sort_order"] == 3

    updated = client.patch(
        f"{GROUPS}/{group1['id']}",
        json={"name": "按揭一组改", "member_ids": [102, 103]},
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    by_name = {group["name"]: group for group in body["groups"]}
    assert by_name["按揭一组改"]["sort_order"] == 1
    assert [member["id"] for member in by_name["按揭一组改"]["members"]] == [103, 102]
    assert by_name["按揭二组"]["members"] == []
    candidates = {item["id"]: item for item in body["candidates"]}
    assert candidates[101]["group_id"] is None
    assert candidates[103]["group_id"] == group1["id"]
    assert candidates[103]["group_name"] == "按揭一组改"

    # 个人签单分组视图：空组不出现；组顺序按 sort_order，未分组排最后。
    signing = client.get(SIGNING).json()
    people_groups = signing["people"]["groups"]
    assert [group["name"] for group in people_groups] == ["按揭一组改", "未分组"]
    assert people_groups[-1]["id"] is None and people_groups[-1]["is_ungrouped"] is True

    cleared = client.patch(
        f"{GROUPS}/{group1['id']}", json={"name": "按揭一组改", "member_ids": []}
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["groups"][0]["members"] == []
    assert all(item["group_id"] is None for item in cleared.json()["candidates"])

    # 重名 / 空名 / 超长 / 非法成员 / 重复成员 / extra 字段。
    dup = client.post(GROUPS, json={"name": "按揭二组", "member_ids": []})
    assert dup.status_code == 422
    assert dup.json()["fieldErrors"]["name"] == "分组名称已存在"
    patch_dup = client.patch(f"{GROUPS}/{group2['id']}", json={"name": "空组", "member_ids": []})
    assert patch_dup.status_code == 422
    assert patch_dup.json()["fieldErrors"]["name"] == "分组名称已存在"
    same_name = client.patch(
        f"{GROUPS}/{group2['id']}", json={"name": "按揭二组", "member_ids": []}
    )
    assert same_name.status_code == 200
    for name in ("", "   ", "一" * 21):
        bad_name = client.post(GROUPS, json={"name": name, "member_ids": []})
        assert bad_name.status_code == 422, name
        assert "name" in bad_name.json()["fieldErrors"]
    for member_ids in ([999999], [104], [106], [101, 101]):
        bad_members = client.post(
            GROUPS, json={"name": f"坏成员{member_ids[0]}", "member_ids": member_ids}
        )
        assert bad_members.status_code == 422, member_ids
        assert "member_ids" in bad_members.json()["fieldErrors"]
    extra = client.post(GROUPS, json={"name": "额外字段", "member_ids": [], "sort_order": 99})
    assert extra.status_code == 422
    assert "sort_order" in extra.json()["fieldErrors"]
    missing = client.patch(f"{GROUPS}/{group2['id']}", json={"name": "缺成员"})
    assert missing.status_code == 422
    assert missing.json()["fieldErrors"]["member_ids"] == "该字段为必填项"
    assert client.patch(f"{GROUPS}/999999", json={"name": "x", "member_ids": []}).status_code == 404
    assert client.delete(f"{GROUPS}/999999").status_code == 404

    # 20 字边界允许；删除后成员归未分组。
    boundary = client.post(GROUPS, json={"name": "一二三四五六七八九十一二三四五六七八九十"})
    assert boundary.status_code == 200, boundary.text
    boundary_id = boundary.json()["groups"][-1]["id"]
    assert boundary.json()["groups"][-1]["sort_order"] == 4
    assert client.delete(f"{GROUPS}/{boundary_id}").status_code == 200
    moved = client.patch(f"{GROUPS}/{group2['id']}", json={"name": "按揭二组", "member_ids": [101]})
    assert moved.status_code == 200
    deleted = client.delete(f"{GROUPS}/{group2['id']}")
    assert deleted.status_code == 200, deleted.text
    assert [group["name"] for group in deleted.json()["groups"]] == ["按揭一组改", "空组"]
    assert all(item["group_id"] is None for item in deleted.json()["candidates"])

    # 审计：三个动作都有记录，before/after 只含 name / member_ids。
    db.expire_all()
    logs = {
        code: list(
            db.scalars(select(AuditLog).where(AuditLog.action_code == code).order_by(AuditLog.id))
        )
        for code in (
            "workbench.group.create",
            "workbench.group.update",
            "workbench.group.delete",
        )
    }
    assert logs["workbench.group.create"]
    assert logs["workbench.group.update"]
    assert logs["workbench.group.delete"]
    create_log = logs["workbench.group.create"][0]
    assert create_log.actor_id == ADMIN_ID
    assert create_log.result == "success"
    assert create_log.before_json is None
    assert create_log.after_json == {"name": "按揭一组", "member_ids": [101, 102]}
    update_log = logs["workbench.group.update"][0]
    assert update_log.before_json == {"name": "按揭一组", "member_ids": [101, 102]}
    assert update_log.after_json == {"name": "按揭一组改", "member_ids": [102, 103]}
    delete_log = logs["workbench.group.delete"][-1]
    assert delete_log.before_json == {"name": "按揭二组", "member_ids": [101]}
    assert delete_log.after_json is None
    assert all(
        set(log.before_json or {}) <= {"name", "member_ids"}
        and set(log.after_json or {}) <= {"name", "member_ids"}
        for rows in logs.values()
        for log in rows
    )


def test_group_inactive_member_still_listed(client: TestClient, wb_env: dict) -> None:
    db: Session = wb_env["db"]
    created = client.post(GROUPS, json={"name": "历史组", "member_ids": [101]})
    assert created.status_code == 200, created.text
    db.execute(update(User).where(User.id == 101).values(status="inactive"))
    db.commit()
    body = client.get(GROUPS).json()
    assert body["groups"][0]["members"] == [{"id": 101, "name": "测试销售甲"}]
    assert 101 not in {item["id"] for item in body["candidates"]}
    signing = client.get(SIGNING).json()
    group = next(item for item in signing["people"]["groups"] if item["name"] == "历史组")
    assert [row["user_id"] for row in group["rows"]] == [101]
    assert group["rows"][0]["month"] == {"count": 0, "amount": "0.00"}


def test_signing_groups_totals_and_ungrouped(client: TestClient, wb_env: dict) -> None:
    today: date = wb_env["today"]
    group_a = client.post(GROUPS, json={"name": "组A", "member_ids": [101, 102]}).json()["groups"][
        0
    ]
    client.post(GROUPS, json={"name": "组B", "member_ids": [103]})
    _order(
        wb_env,
        seq=1401,
        sign_date=today,
        amount="300000.00",
        sales_id=101,
        secondary_sales_name="测试销售乙",
        secondary_sales_percent="10",
    )
    _order(wb_env, seq=1402, sign_date=today, amount="200000.00", sales_id=102)
    _order(wb_env, seq=1403, sign_date=today, amount="50000.00", sales_id=103)
    _order(wb_env, seq=1404, sign_date=today, amount="40000.00", sales_id=None, sales_name=None)
    body = client.get(SIGNING).json()
    groups = body["people"]["groups"]
    assert [group["name"] for group in groups] == ["组A", "组B", "未分组"]
    assert groups[0]["id"] == group_a["id"]
    assert groups[0]["is_ungrouped"] is False
    assert [row["user_id"] for row in groups[0]["rows"]] == [101, 102]
    assert groups[0]["rows"][0]["month"] == {"count": 1, "amount": "270000.00"}
    assert groups[0]["rows"][1]["month"] == {"count": 1, "amount": "230000.00"}
    assert groups[0]["totals"]["month"] == {"count": 2, "amount": "500000.00"}
    assert groups[1]["rows"][0]["user_id"] == 103
    assert groups[1]["totals"]["month"] == {"count": 1, "amount": "50000.00"}
    ungrouped = groups[2]
    assert ungrouped["id"] is None and ungrouped["is_ungrouped"] is True
    assert [row["user_id"] for row in ungrouped["rows"]] == [None, 2]
    assert ungrouped["rows"][0]["month"] == {"count": 1, "amount": "40000.00"}
    assert ungrouped["totals"]["month"] == {"count": 1, "amount": "40000.00"}
    assert body["totals"]["month"] == {"count": 4, "amount": "590000.00"}
    all_amount = sum(
        (Decimal(row["month"]["amount"]) for row in body["people"]["all"]), Decimal("0")
    )
    assert _fmt(all_amount) == "590000.00"


# ---------- 4. 权限视角 / 未登录 / 未改密 ----------


def test_permission_scopes_and_read_no_audit(client: TestClient, wb_env: dict) -> None:
    db: Session = wb_env["db"]
    today: date = wb_env["today"]
    _order(wb_env, seq=1501, sign_date=today, amount="100000.00", sales_id=101)
    _order(wb_env, seq=1502, sign_date=today, amount="200000.00", sales_id=102)
    _order(wb_env, seq=1503, sign_date=today, amount="50000.00", sales_id=None, sales_name=None)
    client.post(GROUPS, json={"name": "组一", "member_ids": [101]})

    # 管理员：full + finance 200 + 可维护；读接口不写审计。
    db.expire_all()
    before_audit = len(list(db.scalars(select(AuditLog))))
    admin_signing = client.get(SIGNING)
    admin_finance = client.get(FINANCE)
    admin_groups = client.get(GROUPS)
    assert admin_signing.status_code == 200
    assert admin_finance.status_code == 200
    assert admin_groups.status_code == 200
    assert admin_signing.json()["scope"] == "full"
    assert admin_signing.json()["can_manage_groups"] is True
    assert admin_signing.json()["people"]["show_groups"] is True
    db.expire_all()
    assert len(list(db.scalars(select(AuditLog)))) == before_audit

    # 运营：full + 分组可见，但不可维护、无财务；GET /groups 也要 403。
    _login_wb(client, "wbops")
    ops_signing = client.get(SIGNING)
    assert ops_signing.status_code == 200
    ops_body = ops_signing.json()
    assert ops_body["scope"] == "full"
    assert ops_body["can_manage_groups"] is False
    assert ops_body["people"]["show_groups"] is True
    assert any(group["name"] == "组一" for group in ops_body["people"]["groups"])
    assert ops_body["totals"]["month"]["amount"] == "350000.00"
    for response in (
        client.get(FINANCE),
        client.get(GROUPS),
        client.post(GROUPS, json={"name": "越权组", "member_ids": []}),
        client.patch(f"{GROUPS}/1", json={"name": "越权改", "member_ids": []}),
        client.delete(f"{GROUPS}/1"),
    ):
        assert response.status_code == 403, response.text
        assert response.json()["code"] == 40301
        assert response.json()["message"] == "无访问权限"

    # 销售：self，仅本人数据，看不到他人 / 分组 / 财务。
    _login_wb(client, "wbsales101")
    sales_signing = client.get(SIGNING)
    assert sales_signing.status_code == 200
    sales_body = sales_signing.json()
    assert sales_body["scope"] == "self"
    assert sales_body["can_manage_groups"] is False
    assert sales_body["people"] == {
        "show_groups": False,
        "groups": [],
        "all": [
            {
                "user_id": 101,
                "name": "测试销售甲",
                "group_id": None,
                "group_name": None,
                "day": {"count": 1, "amount": "100000.00"},
                "week": {"count": 1, "amount": "100000.00"},
                "month": {"count": 1, "amount": "100000.00"},
            }
        ],
    }
    assert sales_body["totals"]["month"] == {"count": 1, "amount": "100000.00"}
    assert sales_body["trend"][-1] == {
        "month": sales_body["month"],
        "count": 1,
        "amount": "100000.00",
    }
    assert "测试销售乙" not in sales_signing.text
    assert "测试销售丙" not in sales_signing.text
    for response in (
        client.get(FINANCE),
        client.get(GROUPS),
        client.post(GROUPS, json={"name": "越权组", "member_ids": []}),
        client.patch(f"{GROUPS}/1", json={"name": "越权改", "member_ids": []}),
        client.delete(f"{GROUPS}/1"),
    ):
        assert response.status_code == 403, response.text
        assert response.json()["code"] == 40301

    # 财务用户：full + finance 200 + 可维护 + 可创建分组。
    _login_wb(client, "wbfin")
    fin_signing = client.get(SIGNING).json()
    assert fin_signing["scope"] == "full"
    assert fin_signing["can_manage_groups"] is True
    assert client.get(FINANCE).status_code == 200
    created = client.post(GROUPS, json={"name": "财务建组", "member_ids": [103]})
    assert created.status_code == 200, created.text
    assert any(group["name"] == "财务建组" for group in created.json()["groups"])


def test_signing_self_secondary_share_and_banks(client: TestClient, wb_env: dict) -> None:
    today: date = wb_env["today"]
    _order(
        wb_env,
        seq=1601,
        sign_date=today,
        amount="600000.00",
        sales_id=101,
        secondary_sales_name="测试销售乙",
        secondary_sales_percent="30.25",
        branch_id=wb_env["b1"],
    )
    second, _ = _order(
        wb_env,
        seq=1602,
        sign_date=today,
        amount="300000.00",
        sales_id=103,
        sales_name="测试销售丙",
        secondary_sales_name="测试销售甲",
        secondary_sales_percent="20",
        branch_id=wb_env["b2"],
    )
    second.secondary_sales_id = 101
    wb_env["db"].commit()
    _order(
        wb_env,
        seq=1603,
        sign_date=today,
        amount="100000.00",
        sales_id=102,
        branch_id=wb_env["b3"],
    )
    _order(
        wb_env,
        seq=1604,
        sign_date=today,
        amount="200000.00",
        sales_id=101,
        branch_id=wb_env["b1"],
    )
    _login_wb(client, "wbsales101")
    body = client.get(SIGNING).json()
    # 101 报单：418500 + 200000；第二销售人分摊：300000×20%=60000；单量只算报单 2 单。
    assert body["totals"]["month"] == {"count": 2, "amount": "678500.00"}
    assert body["trend"][-1] == {"month": body["month"], "count": 2, "amount": "678500.00"}
    assert body["people"]["all"][0]["month"] == {"count": 2, "amount": "678500.00"}
    assert [bank["bank_branch_id"] for bank in body["banks"]] == [
        wb_env["b1"],
        wb_env["b2"],
    ]
    assert body["banks"][0]["month"] == {"count": 2, "amount": "618500.00"}
    assert body["banks"][1]["month"] == {"count": 0, "amount": "60000.00"}
    assert "测试销售乙" not in client.get(SIGNING).text
    assert "测试销售丙" not in client.get(SIGNING).text


def test_authentication_and_must_change_password(client: TestClient, wb_env: dict) -> None:
    db: Session = wb_env["db"]
    client.cookies.clear()
    for url in (SIGNING, FINANCE, GROUPS):
        response = client.get(url)
        assert response.status_code == 401, url
        assert response.json()["code"] == 40101
    _login(client)
    db.execute(update(User).where(User.id == ADMIN_ID).values(must_change_password=True))
    db.commit()
    for url in (SIGNING, FINANCE, GROUPS):
        response = client.get(url)
        assert response.status_code == 403, url
        assert response.json()["code"] == 40303
        assert response.json()["message"] == "请先修改初始密码"


# ---------- 5. 财务归月 / 应付含补贴 / 排序 ----------


def test_finance_month_scope_summary_and_employee_payables(
    client: TestClient, wb_env: dict
) -> None:
    db: Session = wb_env["db"]
    today: date = wb_env["today"]
    prev_y, prev_m = _shift_month(today.year, today.month, -1)
    prev_last = _month_last_day(prev_y, prev_m)
    group = client.post(GROUPS, json={"name": "组一", "member_ids": [102, 103]}).json()["groups"][0]

    order_a, finance_a = _order(
        wb_env, seq=2101, sign_date=today, amount="2800000.00", sales_id=101, advance=True
    )
    order_b, finance_b = _order(
        wb_env,
        seq=2102,
        sign_date=today,
        amount="2800000.00",
        sales_id=102,
        sales_name="测试销售乙",
        branch_id=wb_env["b2"],
    )
    order_c, finance_c = _order(
        wb_env,
        seq=2103,
        sign_date=today,
        amount="2800000.00",
        sales_id=103,
        sales_name="测试销售丙",
        advance=True,
    )
    _order(
        wb_env,
        seq=2104,
        sign_date=today,
        amount="2800000.00",
        sales_id=101,
        advance=True,
        disbursed=False,
    )
    order_e, finance_e = _order(
        wb_env, seq=2105, sign_date=prev_last, amount="2800000.00", sales_id=101, advance=True
    )
    seed_receipt(db, finance_a, items=[("company_pub", "对公积分", "4950.00")])
    seed_payment(db, finance_a, amount="4000.00")
    seed_receipt(db, finance_b, items=_ALL_ITEMS)
    seed_payment(db, finance_b, amount="2000.00")
    seed_payment(db, finance_c, amount="3000.00")
    seed_payment(db, finance_e, amount="1000.00")
    db.commit()
    assert order_a and order_b and order_c and order_e

    response = client.get(FINANCE)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["month"] == _month_key(today.year, today.month)
    assert body["is_current_month"] is True
    summary = body["summary"]
    assert summary["receivable"] == {
        "total": "29400.00",
        "paid": "14750.00",
        "outstanding": "14650.00",
        "paid_pct": "50.2",
    }
    assert summary["payable"] == {
        "total": "26325.00",
        "paid": "9000.00",
        "outstanding": "17325.00",
        "paid_pct": "34.2",
        "advance_subsidy_included": "1650.00",
    }
    assert summary["company_advance"] == {
        "amount": "7000.00",
        "order_count": 2,
        "people_count": 2,
    }
    # 应付合计已包含垫付补贴，不重复加。
    assert Decimal(summary["payable"]["total"]) == Decimal("26325.00")
    assert Decimal(summary["payable"]["total"]) - Decimal("1650.00") == Decimal("24675.00")

    assert len(body["monthly_advances"]) == 6
    assert body["monthly_advances"][-1] == {
        "month": body["month"],
        "order_count": 2,
        "amount": "7000.00",
    }
    assert body["monthly_advances"][-2] == {
        "month": _month_key(prev_y, prev_m),
        "order_count": 1,
        "amount": "1000.00",
    }
    assert all(
        item["order_count"] == 0 and item["amount"] == "0.00"
        for item in body["monthly_advances"][:-2]
    )

    company_advance = body["company_advance"]
    assert company_advance["amount"] == "7000.00"
    assert company_advance["order_count"] == 2
    assert company_advance["people_count"] == 2
    assert company_advance["groups"] == [
        {
            "group_id": group["id"],
            "group_name": "组一",
            "order_count": 1,
            "people_count": 1,
            "amount": "3000.00",
        },
        {
            "group_id": None,
            "group_name": "未分组",
            "order_count": 1,
            "people_count": 1,
            "amount": "4000.00",
        },
    ]

    banks = body["bank_receivables"]
    assert [bank["branch_id"] for bank in banks] == [wb_env["b1"], wb_env["b2"]]
    assert banks[0] == {
        "branch_id": wb_env["b1"],
        "bank_name": "中信银行",
        "institution_name": "中信银行上海静安支行",
        "total": "19600.00",
        "paid": "4950.00",
        "outstanding": "14650.00",
        "paid_pct": "25.3",
    }
    assert banks[1]["institution_name"] == "中信银行上海徐汇支行"
    assert banks[1]["outstanding"] == "0.00"
    assert banks[1]["paid_pct"] == "100.0"

    employees = body["employee_payables"]
    assert [item["employee_id"] for item in employees] == [103, 102, 101]
    assert employees[0] == {
        "employee_id": 103,
        "name": "测试销售丙",
        "group_id": group["id"],
        "group_name": "组一",
        "total": "9050.00",
        "paid": "3000.00",
        "outstanding": "6050.00",
        "advance_subsidy": "825.00",
        "advance_order_count": 1,
        "has_unpaid": True,
        "has_advance_subsidy": True,
    }
    assert employees[1]["employee_id"] == 102
    assert employees[1]["group_id"] == group["id"]
    assert employees[1]["total"] == "8225.00"
    assert employees[1]["paid"] == "2000.00"
    assert employees[1]["outstanding"] == "6225.00"
    assert employees[1]["advance_subsidy"] == "0.00"
    assert employees[1]["advance_order_count"] == 0
    assert employees[1]["has_unpaid"] is True
    assert employees[1]["has_advance_subsidy"] is False
    assert employees[2]["employee_id"] == 101
    assert employees[2]["group_id"] is None
    assert employees[2]["group_name"] == "未分组"
    assert employees[2]["total"] == "9050.00"
    assert employees[2]["paid"] == "4000.00"
    assert employees[2]["outstanding"] == "5050.00"
    assert employees[2]["advance_subsidy"] == "825.00"
    assert employees[2]["advance_order_count"] == 1

    # 历史月按签单月独立汇总：只含 prev_last 的已放款订单。
    hist = client.get(FINANCE, params={"month": _month_key(prev_y, prev_m)}).json()
    assert hist["is_current_month"] is False
    assert hist["summary"]["payable"]["total"] == "9050.00"
    assert hist["summary"]["payable"]["advance_subsidy_included"] == "825.00"
    assert hist["summary"]["company_advance"]["amount"] == "1000.00"
    assert hist["monthly_advances"][-1]["amount"] == "1000.00"


def test_finance_current_month_caps_future_sign_date_at_as_of(
    client: TestClient, wb_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """当前月统计日之后（同月）的签单日期不进入本月汇总 / 应付 / 公司垫款 / 月度趋势。"""
    fake_today = date(2026, 12, 10)
    monkeypatch.setattr("app.services.workbench.finance.today_shanghai", lambda: fake_today)
    _inside, finance_inside = _order(
        wb_env,
        seq=2301,
        sign_date=date(2026, 12, 5),
        amount="2800000.00",
        sales_id=101,
        advance=False,
    )
    _future, finance_future = _order(
        wb_env,
        seq=2302,
        sign_date=date(2026, 12, 20),
        amount="2800000.00",
        sales_id=102,
        sales_name="测试销售乙",
        advance=True,
    )
    db: Session = wb_env["db"]
    seed_payment(db, finance_inside, amount="2000.00")
    seed_payment(db, finance_future, amount="5000.00")

    response = client.get(FINANCE)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["month"] == "2026-12"
    assert body["is_current_month"] is True
    assert body["summary"]["receivable"] == {
        "total": "9800.00",
        "paid": "0.00",
        "outstanding": "9800.00",
        "paid_pct": "0.0",
    }
    assert body["summary"]["payable"] == {
        "total": "8225.00",
        "paid": "2000.00",
        "outstanding": "6225.00",
        "paid_pct": "24.3",
        "advance_subsidy_included": "0.00",
    }
    assert body["summary"]["company_advance"] == {
        "amount": "2000.00",
        "order_count": 1,
        "people_count": 1,
    }
    assert [item["employee_id"] for item in body["employee_payables"]] == [101]
    assert body["employee_payables"][0]["advance_subsidy"] == "0.00"
    assert body["monthly_advances"][-1] == {
        "month": "2026-12",
        "order_count": 1,
        "amount": "2000.00",
    }
    assert len(body["bank_receivables"]) == 1
    assert body["bank_receivables"][0]["total"] == "9800.00"


def test_finance_company_advance_rules_and_trend(client: TestClient, wb_env: dict) -> None:
    db: Session = wb_env["db"]
    today: date = wb_env["today"]
    client.post(GROUPS, json={"name": "组一", "member_ids": [102]})
    _x, finance_x = _order(
        wb_env, seq=2201, sign_date=today, amount="2800000.00", sales_id=101, advance=True
    )
    seed_payment(db, finance_x, amount="4000.00")

    first = client.get(FINANCE).json()
    assert first["summary"]["company_advance"] == {
        "amount": "4000.00",
        "order_count": 1,
        "people_count": 1,
    }
    assert first["summary"]["payable"]["total"] == "9050.00"
    assert first["summary"]["payable"]["advance_subsidy_included"] == "825.00"
    assert first["monthly_advances"][-1]["amount"] == "4000.00"
    assert first["company_advance"]["groups"] == [
        {
            "group_id": None,
            "group_name": "未分组",
            "order_count": 1,
            "people_count": 1,
            "amount": "4000.00",
        }
    ]

    # 银行部分回款：仍有未收，公司垫款保持全额 payable_paid。
    seed_receipt(db, finance_x, items=[("company_pub", "对公积分", "4950.00")])
    partial = client.get(FINANCE).json()
    assert partial["summary"]["receivable"]["outstanding"] == "4850.00"
    assert partial["summary"]["company_advance"]["amount"] == "4000.00"
    assert partial["monthly_advances"][-1]["amount"] == "4000.00"

    # 多笔付款累计为 payable_paid。
    seed_payment(db, finance_x, amount="1000.00")
    paid_more = client.get(FINANCE).json()
    assert paid_more["summary"]["company_advance"]["amount"] == "5000.00"
    assert paid_more["monthly_advances"][-1]["amount"] == "5000.00"

    # 银行应收全部结清后，该单整单移出公司垫款（员工付款仍保留在应付已付）。
    seed_receipt(db, finance_x, items=_REST_ITEMS)
    settled = client.get(FINANCE).json()
    assert settled["summary"]["company_advance"] == {
        "amount": "0.00",
        "order_count": 0,
        "people_count": 0,
    }
    assert settled["company_advance"]["groups"] == []
    assert settled["monthly_advances"][-1]["amount"] == "0.00"
    assert settled["summary"]["payable"]["paid"] == "5000.00"
    assert settled["summary"]["payable"]["advance_subsidy_included"] == "825.00"

    # 未付员工不计；已付员工但未标记补贴也计入；员工垫付补贴不进入公司垫款。
    _y, finance_y = _order(
        wb_env,
        seq=2202,
        sign_date=today,
        amount="2800000.00",
        sales_id=102,
        sales_name="测试销售乙",
        advance=True,
    )
    _z, finance_z = _order(
        wb_env,
        seq=2203,
        sign_date=today,
        amount="2800000.00",
        sales_id=102,
        sales_name="测试销售乙",
        advance=True,
    )
    _w, finance_w = _order(
        wb_env,
        seq=2204,
        sign_date=today,
        amount="2800000.00",
        sales_id=103,
        sales_name="测试销售丙",
        advance=False,
    )
    seed_payment(db, finance_z, amount="2500.00")
    seed_payment(db, finance_w, amount="1500.00")
    assert finance_y
    final = client.get(FINANCE).json()
    assert final["summary"]["company_advance"] == {
        "amount": "4000.00",
        "order_count": 2,
        "people_count": 2,
    }
    assert final["summary"]["payable"]["advance_subsidy_included"] == "2475.00"
    assert final["summary"]["payable"]["total"] == "35375.00"
    assert final["summary"]["payable"]["paid"] == "9000.00"
    assert final["summary"]["payable"]["outstanding"] == "26375.00"
    assert final["monthly_advances"][-1] == {
        "month": final["month"],
        "order_count": 2,
        "amount": "4000.00",
    }
    assert final["company_advance"]["groups"] == [
        {
            "group_id": final["company_advance"]["groups"][0]["group_id"],
            "group_name": "组一",
            "order_count": 1,
            "people_count": 1,
            "amount": "2500.00",
        },
        {
            "group_id": None,
            "group_name": "未分组",
            "order_count": 1,
            "people_count": 1,
            "amount": "1500.00",
        },
    ]
    assert final["company_advance"]["groups"][0]["group_id"] is not None


# ---------- 6. 空数据 / month 校验 ----------


def test_workbench_empty_and_month_validation(client: TestClient, finance_env: dict) -> None:
    today: date = finance_env["today"]
    current_key = _month_key(today.year, today.month)
    signing = client.get(SIGNING)
    assert signing.status_code == 200, signing.text
    body = signing.json()
    assert body["month"] == current_key
    assert body["scope"] == "full"
    assert body["can_manage_groups"] is True
    assert body["totals"] == {
        "day": {"count": 0, "amount": "0.00"},
        "week": {"count": 0, "amount": "0.00"},
        "month": {"count": 0, "amount": "0.00"},
    }
    assert len(body["trend"]) == 6
    assert all(item["count"] == 0 and item["amount"] == "0.00" for item in body["trend"])
    assert body["banks"] == []
    assert body["people"] == {"show_groups": True, "groups": [], "all": []}
    assert body["available_months"] == [current_key]

    finance = client.get(FINANCE)
    assert finance.status_code == 200, finance.text
    fbody = finance.json()
    assert fbody["month"] == current_key
    assert fbody["summary"] == {
        "receivable": {
            "total": "0.00",
            "paid": "0.00",
            "outstanding": "0.00",
            "paid_pct": "0.0",
        },
        "payable": {
            "total": "0.00",
            "paid": "0.00",
            "outstanding": "0.00",
            "paid_pct": "0.0",
            "advance_subsidy_included": "0.00",
        },
        "company_advance": {"amount": "0.00", "order_count": 0, "people_count": 0},
    }
    assert len(fbody["monthly_advances"]) == 6
    assert all(
        item["order_count"] == 0 and item["amount"] == "0.00" for item in fbody["monthly_advances"]
    )
    assert fbody["company_advance"] == {
        "amount": "0.00",
        "order_count": 0,
        "people_count": 0,
        "groups": [],
    }
    assert fbody["bank_receivables"] == []
    assert fbody["employee_payables"] == []

    past_y, past_m = _shift_month(today.year, today.month, -5)
    past_key = _month_key(past_y, past_m)
    past = client.get(FINANCE, params={"month": past_key})
    assert past.status_code == 200
    assert past.json()["month"] == past_key
    assert past.json()["is_current_month"] is False
    assert past.json()["monthly_advances"][-1]["month"] == past_key
    assert client.get(SIGNING, params={"month": past_key}).json()["as_of"] == (
        _month_last_day(past_y, past_m).isoformat()
    )

    for bad in ("2026-13", "2026-1", "abc", "", "2026-00"):
        for url in (SIGNING, FINANCE):
            invalid = client.get(url, params={"month": bad})
            assert invalid.status_code == 422, (url, bad)
            assert "month" in invalid.json()["fieldErrors"]
    next_y, next_m = _shift_month(today.year, today.month, 1)
    for url in (SIGNING, FINANCE):
        future = client.get(url, params={"month": _month_key(next_y, next_m)})
        assert future.status_code == 422
        assert future.json()["fieldErrors"]["month"] == "不能查询未来月份"
