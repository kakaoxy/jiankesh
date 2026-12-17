"""财务订单结算汇总与 21 列 xlsx 导出测试（049 §7.7、§7.9）。

复用 test_finance.py 的虚构 fixture 与 helper；所有客户/机构/金额均为假数据。
"""
# ruff: noqa: F811

import io
from datetime import date, timedelta
from decimal import Decimal
from urllib.parse import quote

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    FINANCE,
    ORDERS,
    _audits,
    _login,
    _login_viewer,
    add_order,
    finance_env,
    seed_list_dataset,
    seed_payment,
    seed_receipt,
    settle_order,
)

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
COLUMNS = [
    "财务订单号",
    "按揭订单号",
    "客户姓名",
    "签单机构",
    "签单日期",
    "放款日期",
    "放款商贷额（万元）",
    "销售人",
    "财务订单状态",
    "应收合计（积分）",
    "已收合计（积分）",
    "未收合计（积分）",
    "应收到期日",
    "应付合计（积分）",
    "已付合计（积分）",
    "未付合计（积分）",
    "是否垫付",
    "垫付补贴（积分）",
    "应付到期日",
    "成本金额（元）",
    "成本备注",
]


def _load_sheet(content: bytes):
    workbook = load_workbook(io.BytesIO(content))
    assert workbook.sheetnames == ["财务订单"]
    sheet = workbook["财务订单"]
    return workbook, sheet


def _rows_by_first_cell(sheet) -> dict[str, list]:
    rows: dict[str, list] = {}
    for row in sheet.iter_rows(min_row=3, max_row=sheet.max_row, values_only=True):
        rows[str(row[0])] = list(row)
    return rows


def _num(value: object) -> Decimal:
    assert isinstance(value, (int, float)) and not isinstance(value, bool), repr(value)
    return Decimal(str(value))


def _assert_money_cells(sheet, *, start_row: int = 3) -> None:
    money_columns = (10, 11, 12, 14, 15, 16, 18, 20)
    for row in range(start_row, sheet.max_row + 1):
        for column in money_columns:
            cell = sheet.cell(row=row, column=column)
            if cell.value is not None:
                assert cell.number_format == "#,##0.00", (row, column, cell.number_format)
        wan_cell = sheet.cell(row=row, column=7)
        if wan_cell.value is not None:
            assert wan_cell.number_format == "#,##0.##", (row, wan_cell.number_format)


def _expected_disposition(filename: str, ascii_name: str) -> str:
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename, safe='')}"


# ---------- 结算汇总 ----------


def test_settlements_empty_returns_zero_stats_and_no_groups(
    client: TestClient, finance_env: dict
) -> None:
    bank = client.get(f"{FINANCE}/settlements/bank")
    assert bank.status_code == 200
    assert bank.json() == {
        "stats": {
            "receivable_total": "0.00",
            "receivable_paid": "0.00",
            "receivable_out": "0.00",
            "institution_count": 0,
            "disbursed_order_count": 0,
            "paid_pct": 0,
            "receipt_count": 0,
            "pending_count": 0,
            "institutions_with_out": 0,
            "overdue_institution_count": 0,
            "pending_receivable_total": "0.00",
        },
        "groups": [],
    }
    employees = client.get(f"{FINANCE}/settlements/employees")
    assert employees.status_code == 200
    assert employees.json() == {
        "stats": {
            "payable_total": "0.00",
            "payable_paid": "0.00",
            "payable_out": "0.00",
            "overdue_amount": "0.00",
            "employee_count": 0,
            "disbursed_order_count": 0,
            "paid_pct": 0,
            "payment_count": 0,
            "employees_with_out": 0,
            "unpaid_order_count": 0,
            "overdue_employee_count": 0,
            "overdue_order_count": 0,
            "overdue_earliest_due": None,
        },
        "groups": [],
    }


def test_bank_and_employee_settlements_groups_stats_and_consistency(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    b1, b2, b3 = finance_env["b1"], finance_env["b2"], finance_env["b3"]

    _oa, a = add_order(
        db, finance_env, seq=121, advance=True, d0_offset=88, sales_id=101, sales_name="测试销售甲"
    )
    _ob, b = add_order(
        db,
        finance_env,
        seq=122,
        advance=True,
        d0_offset=100,
        sales_id=101,
        sales_name="测试销售甲",
    )
    seed_receipt(
        db,
        b,
        received_date=today - timedelta(days=5),
        items=[("company_pub", "对公积分", "4950.00")],
    )
    seed_payment(db, b, amount="1000.00", paid_date=today - timedelta(days=5))
    _of, f = add_order(
        db,
        finance_env,
        seq=123,
        advance=True,
        d0_offset=100,
        sales_id=101,
        sales_name="测试销售甲",
    )
    settle_order(
        db,
        f,
        payable_amount="9050.00",
        received_date=today - timedelta(days=1),
        paid_date=today - timedelta(days=1),
    )
    _oc, c = add_order(
        db,
        finance_env,
        seq=124,
        advance=False,
        d0_offset=55,
        branch_id=b2,
        sales_id=102,
        sales_name="测试销售乙",
    )
    _od, d = add_order(
        db,
        finance_env,
        seq=125,
        advance=False,
        d0_offset=100,
        branch_id=b3,
        sales_id=102,
        sales_name="测试销售乙",
    )
    _oe, e = add_order(
        db,
        finance_env,
        seq=126,
        disbursed=False,
        advance=False,
        branch_id=b3,
        sales_id=102,
        sales_name="测试销售乙",
    )

    bank = client.get(f"{FINANCE}/settlements/bank").json()
    assert bank["stats"] == {
        "receivable_total": "49000.00",
        "receivable_paid": "14750.00",
        "receivable_out": "34250.00",
        "institution_count": 3,
        "disbursed_order_count": 5,
        "paid_pct": 30,
        "receipt_count": 2,
        "pending_count": 1,
        "institutions_with_out": 3,
        "overdue_institution_count": 2,
        "pending_receivable_total": "9950.00",
    }
    groups = bank["groups"]
    assert [group["branch_id"] for group in groups] == [b1, b2, b3]
    assert [group["institution_name"] for group in groups] == [
        "中信银行上海静安支行",
        "中信银行上海徐汇支行",
        "兴业银行上海浦东支行",
    ]

    g1, g2, g3 = groups
    assert g1["bank_id"] == finance_env["bank1"].id and g1["bank_name"] == "中信银行"
    assert g1["disbursed_order_count"] == 3 and g1["pending_order_count"] == 0
    assert g1["receivable_total"] == "29400.00"
    assert g1["receivable_paid"] == "14750.00"
    assert g1["receivable_out"] == "14650.00"
    assert g1["receipt_count"] == 2
    assert g1["pending_receivable_total"] == "0.00"
    assert g1["overdue_count"] == 1 and g1["soon_count"] == 1
    assert g1["due_state"] == "over"
    assert g1["due_main"] == "逾期 1 笔"
    assert g1["due_sub"] == f"最早到期 {(today - timedelta(days=10)):%m-%d}"
    assert [row["finance_order_id"] for row in g1["orders"]] == [b.id, a.id, f.id]
    order_b, order_a, order_f = g1["orders"]
    assert order_b == {
        "finance_order_id": b.id,
        "finance_no": "FD-JK2026000122",
        "order_no": "JK2026000122",
        "client_name": "测试客户22",
        "sign_date": (today - timedelta(days=100)).isoformat(),
        "disbursement_date": (today - timedelta(days=100)).isoformat(),
        "receivable_total": "9800.00",
        "receivable_paid": "4950.00",
        "receivable_out": "4850.00",
        "state": "over",
        "note": "逾期 10 天",
        "due_date": (today - timedelta(days=10)).isoformat(),
    }
    assert order_a["state"] == "soon" and order_a["note"] == "剩 2 天"
    assert order_a["receivable_out"] == "9800.00"
    assert order_a["due_date"] == (today + timedelta(days=2)).isoformat()
    assert order_f["state"] == "settled" and order_f["note"] == ""
    assert order_f["receivable_out"] == "0.00"
    assert order_f["receivable_paid"] == "9800.00"

    receipts = g1["receipts"]
    assert [row["amount"] for row in receipts] == ["9800.00", "4950.00"]
    assert receipts[0]["date"] == (today - timedelta(days=1)).isoformat()
    assert receipts[0]["finance_order_id"] == f.id
    assert receipts[0]["finance_no"] == "FD-JK2026000123"
    assert receipts[0]["receipt_no"].startswith(f"RC-{(today - timedelta(days=1)):%Y%m%d}-")
    assert receipts[0]["client_name"] == "测试客户23"
    assert receipts[0]["channel"] == "订单详情 · 单笔登记"
    assert receipts[0]["operator_name"] == "测试财务"
    assert receipts[1]["date"] == (today - timedelta(days=5)).isoformat()
    assert receipts[1]["finance_order_id"] == b.id

    assert g2["bank_id"] == finance_env["bank1"].id and g2["bank_name"] == "中信银行"
    assert g2["disbursed_order_count"] == 1 and g2["pending_order_count"] == 0
    assert g2["receivable_total"] == "9800.00" and g2["receivable_out"] == "9800.00"
    assert g2["receipts"] == [] and g2["receipt_count"] == 0
    assert g2["overdue_count"] == 0 and g2["soon_count"] == 0
    assert g2["due_state"] == "none" and g2["due_main"] == "无逾期"
    assert g2["due_sub"] == f"最近到期 {(today + timedelta(days=35)):%m-%d}"
    assert [row["finance_order_id"] for row in g2["orders"]] == [c.id]
    assert g2["orders"][0]["state"] == "later" and g2["orders"][0]["note"] == "剩 35 天"

    assert g3["bank_id"] == finance_env["bank2"].id and g3["bank_name"] == "兴业银行"
    assert g3["disbursed_order_count"] == 1 and g3["pending_order_count"] == 1
    assert g3["receivable_total"] == "9800.00"
    assert g3["receivable_out"] == "9800.00"
    assert g3["pending_receivable_total"] == "9950.00"
    assert g3["overdue_count"] == 1 and g3["soon_count"] == 0
    assert g3["due_state"] == "over" and g3["due_main"] == "逾期 1 笔"
    assert g3["due_sub"] == f"最早到期 {(today - timedelta(days=10)):%m-%d}"
    assert [row["finance_order_id"] for row in g3["orders"]] == [d.id]
    assert g3["orders"][0]["state"] == "over" and g3["orders"][0]["note"] == "逾期 10 天"

    # 员工结算
    employees = client.get(f"{FINANCE}/settlements/employees").json()
    assert employees["stats"] == {
        "payable_total": "43600.00",
        "payable_paid": "10050.00",
        "payable_out": "33550.00",
        "overdue_amount": "16275.00",
        "employee_count": 2,
        "disbursed_order_count": 5,
        "paid_pct": 23,
        "payment_count": 2,
        "employees_with_out": 2,
        "unpaid_order_count": 4,
        "overdue_employee_count": 2,
        "overdue_order_count": 2,
        "overdue_earliest_due": (today - timedelta(days=40)).isoformat(),
    }
    egroups = employees["groups"]
    assert [group["employee_key"] for group in egroups] == ["u:101", "u:102"]
    e1, e2 = egroups
    assert e1["employee_id"] == 101 and e1["employee_name"] == "测试销售甲"
    assert e1["initial"] == "测"
    assert e1["disbursed_order_count"] == 3 and e1["pending_order_count"] == 0
    assert e1["payable_total"] == "27150.00"
    assert e1["payable_paid"] == "10050.00"
    assert e1["payable_out"] == "17100.00"
    assert e1["payment_count"] == 2
    assert e1["pending_payable_total"] == "0.00"
    assert e1["overdue_count"] == 1 and e1["soon_count"] == 1
    assert e1["due_state"] == "over" and e1["due_main"] == "逾期 1 笔"
    assert e1["due_sub"] == "另有 1 笔 · 剩 2 天"
    assert [row["finance_order_id"] for row in e1["orders"]] == [b.id, a.id, f.id]
    eorder_b, eorder_a, eorder_f = e1["orders"]
    assert eorder_b == {
        "finance_order_id": b.id,
        "finance_no": "FD-JK2026000122",
        "order_no": "JK2026000122",
        "client_name": "测试客户22",
        "institution_name": "中信银行上海静安支行",
        "sign_date": (today - timedelta(days=100)).isoformat(),
        "disbursement_date": (today - timedelta(days=100)).isoformat(),
        "payable_total": "9050.00",
        "payable_paid": "1000.00",
        "payable_out": "8050.00",
        "advance_subsidy": True,
        "advance_subsidy_amount": "825.00",
        "state": "over",
        "note": "逾期 10 天",
        "due_date": (today - timedelta(days=10)).isoformat(),
    }
    assert eorder_a["state"] == "soon" and eorder_a["note"] == "剩 2 天"
    assert eorder_a["payable_out"] == "9050.00"
    assert eorder_f["state"] == "settled" and eorder_f["payable_out"] == "0.00"
    assert eorder_f["payable_paid"] == "9050.00"
    assert eorder_f["advance_subsidy"] is True
    payments = e1["payments"]
    assert [row["amount"] for row in payments] == ["9050.00", "1000.00"]
    assert payments[0]["date"] == (today - timedelta(days=1)).isoformat()
    assert payments[0]["finance_order_id"] == f.id
    assert payments[0]["payment_no"].startswith(f"PAY-{(today - timedelta(days=1)):%Y%m%d}-")
    assert payments[0]["channel"] == "订单详情 · 单笔登记"
    assert payments[0]["operator_name"] == "测试财务"
    assert payments[1]["date"] == (today - timedelta(days=5)).isoformat()
    assert payments[1]["finance_order_id"] == b.id

    assert e2["employee_id"] == 102 and e2["employee_name"] == "测试销售乙"
    assert e2["initial"] == "测"
    assert e2["disbursed_order_count"] == 2 and e2["pending_order_count"] == 1
    assert e2["payable_total"] == "16450.00"
    assert e2["payable_paid"] == "0.00" and e2["payable_out"] == "16450.00"
    assert e2["payment_count"] == 0 and e2["payments"] == []
    assert e2["pending_payable_total"] == "8350.00"
    assert e2["overdue_count"] == 1 and e2["soon_count"] == 1
    assert e2["due_state"] == "over" and e2["due_main"] == "逾期 1 笔"
    assert e2["due_sub"] == "另有 1 笔 · 剩 5 天"
    assert [row["finance_order_id"] for row in e2["orders"]] == [d.id, c.id]
    assert [row["state"] for row in e2["orders"]] == ["over", "soon"]
    assert e2["orders"][0]["note"] == "逾期 40 天"
    assert e2["orders"][1]["note"] == "剩 5 天"
    assert all(row["finance_order_id"] != e.id for row in e2["orders"])

    # 与总览/详情同源对平（C3）
    list_body = client.get(ORDERS).json()
    list_stats = list_body["stats"]
    assert list_stats["bank_total"] == bank["stats"]["receivable_total"]
    assert list_stats["bank_paid"] == bank["stats"]["receivable_paid"]
    assert list_stats["bank_out"] == bank["stats"]["receivable_out"]
    assert list_stats["bank_paid_pct"] == bank["stats"]["paid_pct"]
    assert list_stats["pay_total"] == employees["stats"]["payable_total"]
    assert list_stats["pay_paid"] == employees["stats"]["payable_paid"]
    assert list_stats["pay_out"] == employees["stats"]["payable_out"]
    assert list_stats["pay_paid_pct"] == employees["stats"]["paid_pct"]
    # 银行/员工汇总合计与各订单明细对平
    assert sum(Decimal(g["receivable_total"]) for g in groups) == Decimal("49000.00")
    assert sum(Decimal(g["payable_out"]) for g in egroups) == Decimal("33550.00")
    # 单笔详情与结算明细一致（B 单）
    detail_b = client.get(f"{ORDERS}/{b.id}").json()
    assert detail_b["receivable_out"] == "4850.00"
    assert detail_b["payable_out"] == "8050.00"
    assert detail_b["institution_name"] == "中信银行上海静安支行"
    assert detail_b["sales_name"] == "测试销售甲"


# ---------- 导出 ----------


def test_export_filtered_workbook_headers_values_styles_and_audit(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    f = seed_list_dataset(db, finance_env)
    ordered_keys = sorted(f, key=lambda key: f[key].id, reverse=True)
    stamp = today.strftime("%Y%m%d")
    expected_filename = f"财务订单_{stamp}.xlsx"
    before_list = client.get(ORDERS).json()

    response = client.get(f"{ORDERS}/export")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == XLSX_TYPE
    assert response.headers["content-disposition"] == _expected_disposition(
        expected_filename, "finance_orders.xlsx"
    )
    assert response.content[:2] == b"PK"

    workbook, sheet = _load_sheet(response.content)
    assert sheet.max_column == 21
    assert sheet.max_row == 2 + len(f)
    assert sheet.freeze_panes == "A3"
    assert sorted(str(rng) for rng in sheet.merged_cells.ranges) == [
        "A1:I1",
        "J1:M1",
        "N1:S1",
        "T1:U1",
    ]
    assert sheet.cell(row=1, column=1).value == "订单信息"
    assert sheet.cell(row=1, column=10).value == "对银行应收（积分）"
    assert sheet.cell(row=1, column=14).value == "对员工应付（积分）"
    assert sheet.cell(row=1, column=20).value == "成本（不计入应收应付）"
    assert [sheet.cell(row=2, column=index).value for index in range(1, 22)] == COLUMNS
    for column in range(1, 22):
        header = sheet.cell(row=2, column=column)
        assert header.font.bold is True
        assert header.fill.fill_type == "solid"
        assert header.fill.fgColor.rgb in ("00F2F2F2", "FFF2F2F2")
    assert sheet.cell(row=1, column=1).font.bold is True
    assert sheet.column_dimensions["A"].width == 22
    assert sheet.column_dimensions["D"].width == 28
    assert sheet.column_dimensions["I"].width == 12
    assert sheet.column_dimensions["U"].width == 28

    rows = _rows_by_first_cell(sheet)
    assert list(rows) == [f[k].order_no for k in ordered_keys]
    assert sheet.cell(row=3, column=1).value == f[ordered_keys[0]].order_no
    _assert_money_cells(sheet)

    sign_date = (today - timedelta(days=100)).isoformat()
    # O7：已放款未标记、无成本、逾期 40/10 天
    o7 = rows["FD-JK2026000007"]
    assert o7[0:9] == [
        "FD-JK2026000007",
        "JK2026000007",
        "测试客户07",
        "中信银行上海静安支行",
        sign_date,
        (today - timedelta(days=100)).isoformat(),
        Decimal("275"),
        "测试销售甲",
        "待结算",
    ]
    assert [Decimal(str(o7[i])) for i in (9, 10, 11, 13, 14, 15, 17, 19)] == [
        Decimal("9800"),
        Decimal("0"),
        Decimal("9800"),
        Decimal("8225"),
        Decimal("0"),
        Decimal("8225"),
        Decimal("0"),
        Decimal("0"),
    ]
    assert o7[12] == (today - timedelta(days=10)).isoformat()
    assert o7[16] == "否"
    assert o7[18] == (today - timedelta(days=40)).isoformat()
    assert o7[20] is None

    # O6：已标记、负数成本、徐汇机构、later 到期
    o6 = rows["FD-JK2026000006"]
    assert o6[3] == "中信银行上海徐汇支行"
    assert o6[5] == (today - timedelta(days=10)).isoformat()
    assert o6[8] == "待结算"
    assert Decimal(str(o6[9])) == Decimal("9800")
    assert Decimal(str(o6[13])) == Decimal("9050")
    assert Decimal(str(o6[17])) == Decimal("825")
    assert o6[16] == "是"
    assert o6[12] == (today + timedelta(days=80)).isoformat()
    assert o6[18] == (today + timedelta(days=80)).isoformat()
    assert Decimal(str(o6[19])) == Decimal("-50")
    assert o6[20] == "测试负数成本"

    # O5：正成本、未标记
    o5 = rows["FD-JK2026000005"]
    assert o5[3] == "兴业银行上海浦东支行"
    assert o5[8] == "待结算"
    assert o5[16] == "否"
    assert Decimal(str(o5[17])) == Decimal("0")
    assert Decimal(str(o5[19])) == Decimal("200")
    assert o5[20] == "测试正成本"
    assert o5[12] == (today + timedelta(days=35)).isoformat()
    assert o5[18] == (today + timedelta(days=5)).isoformat()

    # O4：待放款已标记：放款日期/放款商贷额/到期日留空，应收应付为签单预估
    o4 = rows["FD-JK2026000004"]
    assert o4[3] == "兴业银行上海浦东支行"
    assert o4[5] in (None, "")
    assert o4[6] in (None, "")
    assert o4[8] == "待放款"
    assert Decimal(str(o4[9])) == Decimal("9950")
    assert Decimal(str(o4[10])) == Decimal("0")
    assert Decimal(str(o4[11])) == Decimal("9950")
    assert o4[12] in (None, "")
    assert Decimal(str(o4[13])) == Decimal("9190")
    assert Decimal(str(o4[14])) == Decimal("0")
    assert Decimal(str(o4[15])) == Decimal("9190")
    assert o4[16] == "是"
    assert Decimal(str(o4[17])) == Decimal("840")
    assert o4[18] in (None, "")
    assert Decimal(str(o4[19])) == Decimal("0")
    assert o4[20] in (None, "")

    # O3：已结清、无成本
    o3 = rows["FD-JK2026000003"]
    assert o3[8] == "已结清"
    assert Decimal(str(o3[9])) == Decimal("9800")
    assert Decimal(str(o3[10])) == Decimal("9800")
    assert Decimal(str(o3[11])) == Decimal("0")
    assert Decimal(str(o3[13])) == Decimal("8225")
    assert Decimal(str(o3[14])) == Decimal("8225")
    assert Decimal(str(o3[15])) == Decimal("0")
    assert o3[16] == "否"
    assert o3[20] in (None, "")

    # O2：部分结算、有收款/付款
    o2 = rows["FD-JK2026000002"]
    assert o2[8] == "部分结算"
    assert Decimal(str(o2[10])) == Decimal("1100")
    assert Decimal(str(o2[11])) == Decimal("8700")
    assert Decimal(str(o2[14])) == Decimal("1000")
    assert Decimal(str(o2[15])) == Decimal("8050")

    # O8：待放款未标记、%_ 客户名
    o8 = rows["FD-JK2026000008"]
    assert o8[2] == "测试客户%_08"
    assert o8[4] == sign_date
    assert o8[5] in (None, "") and o8[6] in (None, "")
    assert o8[8] == "待放款"
    assert o8[12] in (None, "") and o8[18] in (None, "")
    assert o8[16] == "否"
    assert Decimal(str(o8[17])) == Decimal("0")

    audits = _audits(db, "finance.order.export")
    assert len(audits) == 1
    audit = audits[0]
    assert audit.module == "财务订单" and audit.action == "导出财务订单"
    assert audit.object_type == "finance_order"
    assert audit.object_id is None
    assert audit.object_name == expected_filename
    assert audit.detail_summary == "导出财务订单 8 张（当前筛选）"
    after = audit.after_json or {}
    assert after["count"] == 8
    assert after["scope"] == "filtered"
    assert after["filename"] == expected_filename
    assert after["filters"] == {
        "tab": "all",
        "q": None,
        "bank_id": None,
        "risk": "all",
        "cost": "all",
        "advance": "all",
    }

    # 导出不改数据（列表与统计保持一致）
    assert client.get(ORDERS).json() == before_list

    # 按筛选导出：忽略 page/page_size，仅导出命中；写第二条审计
    pending_resp = client.get(
        f"{ORDERS}/export", params={"tab": "wait_disburse", "page": 2, "page_size": 1}
    )
    assert pending_resp.status_code == 200
    pending_sheet = _load_sheet(pending_resp.content)[1]
    assert [row[0] for row in pending_sheet.iter_rows(min_row=3, values_only=True)] == [
        "FD-JK2026000008",
        "FD-JK2026000004",
    ]
    audits = _audits(db, "finance.order.export")
    assert len(audits) == 2
    assert audits[1].detail_summary == "导出财务订单 2 张（当前筛选）"
    assert (audits[1].after_json or {})["filters"]["tab"] == "wait_disburse"
    assert "page" not in (audits[1].after_json or {})["filters"]
    assert "page_size" not in (audits[1].after_json or {})["filters"]
    q_resp = client.get(f"{ORDERS}/export", params={"q": "测试销售乙", "advance": "unmarked"})
    assert q_resp.status_code == 200
    q_sheet = _load_sheet(q_resp.content)[1]
    assert [row[0] for row in q_sheet.iter_rows(min_row=3, values_only=True)] == ["FD-JK2026000003"]


def test_export_selected_scope_and_ids_validation(client: TestClient, finance_env: dict) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    f = seed_list_dataset(db, finance_env)
    stamp = today.strftime("%Y%m%d")

    # 已选：忽略筛选，去重并按默认排序（id DESC）
    selected = client.get(
        f"{ORDERS}/export",
        params={
            "scope": "selected",
            "ids": f"{f['O1'].id},{f['O3'].id},{f['O1'].id}",
            "tab": "done",
            "q": "不存在",
        },
    )
    assert selected.status_code == 200, selected.text
    filename = f"财务订单_已选2单_{stamp}.xlsx"
    assert selected.headers["content-disposition"] == _expected_disposition(
        filename, "finance_orders_selected.xlsx"
    )
    sheet = _load_sheet(selected.content)[1]
    assert sheet.max_row == 4
    assert [row[0] for row in sheet.iter_rows(min_row=3, values_only=True)] == [
        "FD-JK2026000003",
        "FD-JK2026000001",
    ]
    audits = _audits(db, "finance.order.export")
    assert len(audits) == 1
    audit = audits[0]
    assert audit.object_name == filename
    assert audit.detail_summary == "导出财务订单 2 张（已选）"
    after = audit.after_json or {}
    assert after["scope"] == "selected"
    assert after["ids"] == [f["O3"].id, f["O1"].id]
    assert after["count"] == 2
    assert after["filters"]["tab"] == "done"

    # 非法空结果 / ids：422 中文错误体，不写审计
    empty = client.get(f"{ORDERS}/export", params={"q": "没有这个订单"})
    assert empty.status_code == 422
    assert empty.json()["code"] == 42251
    assert empty.json()["message"] == "没有可导出的财务订单"
    assert _audits(db, "finance.order.export") == audits

    invalid_cases = [
        ({"scope": "selected"}, 42254, "请选择要导出的财务订单"),
        ({"scope": "selected", "ids": ""}, 42254, "请选择要导出的财务订单"),
        ({"scope": "selected", "ids": "abc"}, 42254, "导出订单参数不正确"),
        ({"scope": "selected", "ids": "0"}, 42254, "导出订单参数不正确"),
        ({"scope": "selected", "ids": "-1"}, 42254, "导出订单参数不正确"),
        ({"scope": "selected", "ids": "1,,2"}, 42254, "导出订单参数不正确"),
        ({"scope": "selected", "ids": f"{f['O1'].id},99999999"}, 42254, "包含不存在的财务订单"),
        ({"scope": "selected", "ids": "99999999"}, 42254, "包含不存在的财务订单"),
    ]
    for params, code, message in invalid_cases:
        resp = client.get(f"{ORDERS}/export", params=params)
        assert resp.status_code == 422, (params, resp.text)
        row = resp.json()
        assert row["code"] == code, (params, row)
        assert row["fieldErrors"]["ids"] == message, (params, row)
        assert row["message"] == message
        assert _audits(db, "finance.order.export") == audits

    bad_scope = client.get(f"{ORDERS}/export", params={"scope": "all"})
    assert bad_scope.status_code == 422
    assert bad_scope.json()["code"] == 42201
    assert bad_scope.json()["fieldErrors"]["scope"] == "取值不合法"


def test_export_order_detail_workbook_filename_audit_and_404(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    f = seed_list_dataset(db, finance_env)
    o2 = f["O2"]
    stamp = today.strftime("%Y%m%d")
    filename = f"FD-JK2026000002_订单明细_{stamp}.xlsx"

    response = client.get(f"{ORDERS}/{o2.id}/export")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == XLSX_TYPE
    assert response.headers["content-disposition"] == _expected_disposition(
        filename, "finance_order_detail.xlsx"
    )
    sheet = _load_sheet(response.content)[1]
    assert sheet.max_row == 3 and sheet.max_column == 21
    assert sheet.freeze_panes == "A3"
    rows = list(sheet.iter_rows(min_row=3, values_only=True))
    assert len(rows) == 1
    row = list(rows[0])
    assert row[0] == "FD-JK2026000002"
    assert row[1] == "JK2026000002"
    assert row[2] == "测试客户02"
    assert row[3] == "中信银行上海静安支行"
    assert row[5] == (today - timedelta(days=100)).isoformat()
    assert row[8] == "部分结算"
    assert Decimal(str(row[9])) == Decimal("9800")
    assert Decimal(str(row[10])) == Decimal("1100")
    assert Decimal(str(row[11])) == Decimal("8700")
    assert row[12] == (today - timedelta(days=10)).isoformat()
    assert Decimal(str(row[13])) == Decimal("9050")
    assert Decimal(str(row[14])) == Decimal("1000")
    assert Decimal(str(row[15])) == Decimal("8050")
    assert row[16] == "是"
    assert Decimal(str(row[17])) == Decimal("825")
    assert row[18] == (today - timedelta(days=10)).isoformat()
    assert Decimal(str(row[19])) == Decimal("0")
    assert row[20] in (None, "")
    _assert_money_cells(sheet)

    audits = _audits(db, "finance.order.export")
    assert len(audits) == 1
    audit = audits[0]
    assert audit.object_type == "finance_order"
    assert audit.object_id == str(o2.id)
    assert audit.object_name == "FD-JK2026000002"
    assert audit.detail_summary == "导出订单明细 FD-JK2026000002"
    assert audit.after_json == {
        "finance_order_id": o2.id,
        "finance_no": "FD-JK2026000002",
        "filename": filename,
        "count": 1,
    }

    missing = client.get(f"{ORDERS}/99999999/export")
    assert missing.status_code == 404
    assert missing.json()["code"] == 40401
    assert missing.json()["message"] == "财务订单不存在"
    assert len(_audits(db, "finance.order.export")) == 1


def test_export_forbidden_for_non_finance_user(client: TestClient, finance_env: dict) -> None:
    db: Session = finance_env["db"]
    f = seed_list_dataset(db, finance_env)
    _login_viewer(client)
    for path in (f"{ORDERS}/export", f"{ORDERS}/{f['O1'].id}/export"):
        response = client.get(path)
        assert response.status_code == 403
        assert response.json()["code"] == 40301
        assert response.json()["message"] == "无访问权限"
    assert _audits(db, "finance.order.export") == []
    _login(client)
    assert client.get(f"{ORDERS}/export").status_code == 200
