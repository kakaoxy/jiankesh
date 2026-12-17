"""回款导入（053/054）：模板、解析、匹配、人工匹配、确认、关闭、凭证、权限与报告。"""
# ruff: noqa: F811

from datetime import timedelta
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    _audits,
    _login,
    _login_viewer,
    _snapshot,
    add_order,
    finance_env,
)

from app.models import BankBranch, FinanceReceipt, FinanceReceivableSettlement
from app.services.finance.imports.parsing import ImportFileError, parse_workbook

IMPORTS = "/api/v1/finance/imports"
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
HEADERS = ["主贷人名字", "商贷金额", "结算金额", "银行支行", "回款日期"]


def _xlsx(rows: list[list[object]], headers: list[object] | None = None) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "回款导入"
    for col, header in enumerate(HEADERS if headers is None else headers, start=1):
        sheet.cell(row=1, column=col, value=header)
    for row_index, row in enumerate(rows, start=2):
        for col_index, value in enumerate(row, start=1):
            sheet.cell(row=row_index, column=col_index, value=value)
    stream = BytesIO()
    workbook.save(stream)
    return stream.getvalue()


def _upload(
    client: TestClient,
    rows: list[list[object]],
    *,
    caliber: str = "company_pub",
    filename: str = "回款导入.xlsx",
    content: bytes | None = None,
):
    body = content if content is not None else _xlsx(rows)
    return client.post(
        IMPORTS,
        data={"caliber": caliber},
        files={"file": (filename, body, XLSX_TYPE)},
    )


def _detail(client: TestClient, batch_id: int) -> dict:
    response = client.get(f"{IMPORTS}/{batch_id}")
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def import_orders(db: Session, finance_env: dict) -> dict:
    env = finance_env
    branch1 = db.get(BankBranch, env["b1"])
    branch2 = db.get(BankBranch, env["b2"])
    assert branch1 is not None and branch2 is not None
    orders: dict[str, dict] = {}
    for name, seq in (
        ("张伟", 131),
        ("王芳", 132),
        ("李娜", 133),
        ("李娜", 134),
        ("周杰", 135),
        ("陈敏", 136),
        ("赵强", 137),
        ("吴磊", 138),
        ("孙丽", 139),
    ):
        db_order, finance = add_order(
            db,
            env,
            seq=seq,
            customer_name=name,
            branch_id=env["b1"],
            sales_id=201 if name in ("张伟", "王芳") else 202,
            sales_name="测试销售甲" if name in ("张伟", "王芳") else "测试销售乙",
        )
        orders.setdefault(name, {"order": db_order, "finance": finance})
        if name == "李娜":
            orders.setdefault("李娜_all", []).append({"order": db_order, "finance": finance})
    pending_order, pending_finance = add_order(
        db,
        env,
        seq=140,
        customer_name="待放款客户",
        branch_id=env["b1"],
        disbursed=False,
    )
    no_pub_order, no_pub_finance = add_order(
        db,
        env,
        seq=141,
        customer_name="无对公客户",
        branch_id=env["b1"],
        policy_snapshot=_snapshot(company_pub=None),
    )
    env.update(
        branch1=branch1,
        branch2=branch2,
        orders=orders,
        pending=pending_finance,
        no_pub=no_pub_finance,
        no_pub_order=no_pub_order,
        pending_order=pending_order,
    )
    return env


def test_template_is_real_five_column_workbook(client: TestClient, finance_env: dict) -> None:
    response = client.get(f"{IMPORTS}/template")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith(XLSX_TYPE)
    workbook = load_workbook(BytesIO(response.content), data_only=False)
    assert workbook.sheetnames == ["回款导入模板", "填写说明"]
    sheet = workbook["回款导入模板"]
    assert [cell.value for cell in next(sheet.iter_rows(min_row=1, max_row=1))] == HEADERS
    assert sheet.max_row == 1
    instructions = [row[0] for row in workbook["填写说明"].iter_rows(values_only=True)]
    assert any("口径" in line for line in instructions if isinstance(line, str))


def test_upload_parse_match_anomalies_confirm_and_existing_ledger(
    client: TestClient, import_orders: dict, db: Session
) -> None:
    env = import_orders
    b1, b2 = env["branch1"], env["branch2"]
    today = env["today"]
    rows = [
        ["张伟", 2750000, 4950, b1.full_name, today.isoformat()],
        ["王芳", 2750000, 4950, b1.name, today.isoformat()],
        ["李娜", 2750000, 4950, b1.full_name, today.isoformat()],
        ["周杰", 2750000, 4950, b2.full_name, today.isoformat()],
        ["陈敏", 2700000, 4950, b1.full_name, today.isoformat()],
        ["赵强", 2750000, 4000, b1.full_name, today.isoformat()],
        ["吴磊", 2750000, "=1,000", b1.full_name, today.isoformat()],
    ]
    upload = _upload(client, rows)
    assert upload.status_code == 202, upload.text
    batch_id = upload.json()["id"]
    detail = _detail(client, batch_id)
    assert detail["parse_status"] == "parsed"
    assert detail["caliber"] == "company_pub" and detail["caliber_label"] == "对公"
    assert detail["total_count"] == 7 and detail["ready_count"] == 2
    assert detail["exception_count"] == 5
    assert detail["confirm_count"] == 2 and detail["confirm_total"] == "9900.00"
    assert detail["read_only"] is False
    by_row = {row["row_no"]: row for row in detail["rows"]}
    assert by_row[1]["status"] == "ready"
    assert by_row[1]["matched_order"]["finance_no"] == env["orders"]["张伟"]["finance"].order_no
    assert by_row[1]["matched_order"]["item_name"] == "对公积分"
    assert by_row[1]["settlement_amount"] == "4950.00"
    assert by_row[2]["status"] == "ready"
    assert by_row[3]["status"] == "exception"
    assert by_row[3]["exception_code"] == "multiple_candidates"
    assert by_row[3]["candidate_count"] == 2
    assert len(by_row[3]["candidate_order_nos"]) == 2
    assert by_row[4]["exception_code"] == "no_candidate"
    assert by_row[5]["exception_code"] == "loan_amount_mismatch"
    assert by_row[6]["exception_code"] == "settlement_amount_mismatch"
    assert by_row[6]["matched_order"]["finance_order_id"] == env["orders"]["赵强"]["finance"].id
    assert by_row[7]["exception_code"] == "settlement_amount_invalid"
    assert by_row[7]["raw_settlement_amount"].startswith("=")
    assert all(by_row[i]["raw_branch_name"] for i in (1, 2, 3, 4, 5, 6, 7))

    errors = client.get(f"{IMPORTS}/{batch_id}/errors")
    assert errors.status_code == 200
    errors_wb = load_workbook(BytesIO(errors.content), data_only=False)
    errors_sheet = errors_wb["异常明细"]
    assert errors_sheet.max_row == 6
    formula_cell = next(
        cell for row in errors_sheet.iter_rows(min_row=2) for cell in row if cell.value == "=1,000"
    )
    assert formula_cell.data_type == "s"

    candidates = client.get(f"{IMPORTS}/{batch_id}/candidates")
    assert candidates.status_code == 200
    candidate_ids = {item["finance_order_id"] for item in candidates.json()["items"]}
    assert env["pending"].id not in candidate_ids
    assert env["no_pub"].id not in candidate_ids
    for entry in env["orders"]["李娜_all"]:
        assert entry["finance"].id in candidate_ids
    candidate_q = client.get(f"{IMPORTS}/{batch_id}/candidates", params={"q": "李娜"})
    assert {item["client_name"] for item in candidate_q.json()["items"]} == {"李娜"}

    # 人工匹配：原因必填；匹配到无对公未结的订单被拒；正常匹配后仍按本批对公口径复核。
    li_na_row = by_row[3]
    first_li_na = env["orders"]["李娜_all"][0]["finance"]
    bad_reason = client.post(
        f"{IMPORTS}/{batch_id}/rows/{li_na_row['id']}/match",
        json={"finance_order_id": first_li_na.id, "reason": "   "},
    )
    assert bad_reason.status_code == 422
    no_pub = client.post(
        f"{IMPORTS}/{batch_id}/rows/{li_na_row['id']}/match",
        json={"finance_order_id": env["no_pub"].id, "reason": "人工核对"},
    )
    assert no_pub.status_code == 422
    matched = client.post(
        f"{IMPORTS}/{batch_id}/rows/{li_na_row['id']}/match",
        json={"finance_order_id": first_li_na.id, "reason": "已核对银行回单与同名订单"},
    )
    assert matched.status_code == 200, matched.text
    matched_detail = matched.json()
    matched_row = next(row for row in matched_detail["rows"] if row["row_no"] == 3)
    assert matched_row["status"] == "ready" and matched_row["is_manual"] is True
    assert matched_row["matched_order"]["finance_order_id"] == first_li_na.id

    confirm = client.post(f"{IMPORTS}/{batch_id}/confirm")
    assert confirm.status_code == 200, confirm.text
    posted = confirm.json()
    assert posted["posted_count"] == 3 and posted["posted_total"] == "14850.00"
    assert posted["confirm_count"] == 0 and posted["status"] == "partial_posted"
    receipts = list(
        db.scalars(select(FinanceReceipt).where(FinanceReceipt.import_batch_id == batch_id))
    )
    assert len(receipts) == 3
    assert {receipt.amount for receipt in receipts} == {__import__("decimal").Decimal("4950.00")}
    assert {receipt.import_row_id for receipt in receipts} == {
        by_row[1]["id"],
        by_row[2]["id"],
        li_na_row["id"],
    }
    settled = list(
        db.scalars(
            select(FinanceReceivableSettlement).where(
                FinanceReceivableSettlement.receipt_id.in_([receipt.id for receipt in receipts])
            )
        )
    )
    assert len(settled) == 3 and {row.item_key for row in settled} == {"company_pub"}
    # 重复确认：无可确认行，200 返回当前状态且不重复生成回款。
    again = client.post(f"{IMPORTS}/{batch_id}/confirm")
    assert again.status_code == 200
    assert again.json()["posted_count"] == 3
    assert (
        len(
            db.scalars(
                select(FinanceReceipt).where(FinanceReceipt.import_batch_id == batch_id)
            ).all()
        )
        == 3
    )

    zhang = env["orders"]["张伟"]["finance"]
    order_detail = client.get(f"/api/v1/finance/orders/{zhang.id}").json()
    receipt_record = next(
        record for record in order_detail["records"] if record["kind"] == "receipt"
    )
    assert receipt_record["channel"] == f"回款导入 · {posted['batch_no']}"
    assert "批量导入" in receipt_record["reference_text"]
    assert receipt_record["allocation_text"] == "对公积分 4,950.00 积分"
    pub_item = next(item for item in order_detail["bank"]["items"] if item["key"] == "company_pub")
    assert pub_item["settled"] is True and pub_item["outstanding"] == "0.00"
    # 既有可直接回款的其他口径未受影响。
    pri_item = next(item for item in order_detail["bank"]["items"] if item["key"] == "company_pri")
    assert pri_item["settled"] is False and pri_item["outstanding"] == "2200.00"

    assert _audits(db, "finance.payment.import")
    assert len(_audits(db, "finance.receipt.create")) == 3


def test_other_calibers_map_to_their_own_outstanding_items(
    client: TestClient, import_orders: dict, db: Session
) -> None:
    env = import_orders
    b1 = env["branch1"]
    for index, (caliber, amount) in enumerate(
        (
            ("company_pub", "4950.00"),
            ("company_pri", "2200.00"),
            ("company_sub", "1100.00"),
            ("stage", "1050.00"),
            ("special", "500.00"),
        )
    ):
        upload = _upload(
            client,
            [
                [
                    "张伟",
                    2750000,
                    float(amount),
                    b1.full_name,
                    env["today"].isoformat(),
                ]
            ],
            caliber=caliber,
            filename=f"口径-{index}.xlsx",
        )
        assert upload.status_code == 202, upload.text
        detail = _detail(client, upload.json()["id"])
        row = detail["rows"][0]
        assert detail["caliber"] == caliber
        assert row["status"] == "ready"
        assert row["settlement_amount"] == amount
        assert row["matched_order"]["item_outstanding"] == amount
        assert detail["confirm_count"] == 1 and detail["confirm_total"] == amount
        # 每类口径各用不同张伟订单会相互影响，逐个确认后检查对应结算项。
        confirmed = client.post(f"{IMPORTS}/{detail['id']}/confirm")
        assert confirmed.status_code == 200
        assert confirmed.json()["posted_count"] == 1
        item_settled = db.scalars(
            select(FinanceReceivableSettlement.item_key).where(
                FinanceReceivableSettlement.finance_order_id == env["orders"]["张伟"]["finance"].id
            )
        ).all()
        assert caliber in item_settled


def test_retry_failure_close_voucher_and_readonly_history(
    client: TestClient, import_orders: dict, db: Session
) -> None:
    env = import_orders
    b1 = env["branch1"]
    # 无效 xlsx 内容：创建批次后解析失败，可重试；重试仍失败但不丢批次。
    broken = _upload(client, [], filename="损坏.xlsx", content=b"not-a-zip")
    assert broken.status_code == 202
    batch_id = broken.json()["id"]
    failed = _detail(client, batch_id)
    assert failed["parse_status"] == "failed" and failed["parse_error"]
    assert failed["status"] == "parse_failed" and failed["read_only"] is True
    retry = client.post(f"{IMPORTS}/{batch_id}/retry")
    assert retry.status_code == 202
    after_retry = _detail(client, batch_id)
    assert after_retry["parse_status"] == "failed" and after_retry["parse_attempt"] == 2

    # 新批次成为可写当前批次，旧批次保持只读；新批次解析成功后凭证、关闭可操作。
    valid = _upload(
        client,
        [["张伟", 2750000, 4950, b1.full_name, env["today"].isoformat()]],
        filename="正常.xlsx",
    )
    new_id = valid.json()["id"]
    parsed = _detail(client, new_id)
    assert parsed["parse_status"] == "parsed" and parsed["read_only"] is False
    old_detail = _detail(client, batch_id)
    assert old_detail["read_only"] is True
    old_retry = client.post(f"{IMPORTS}/{batch_id}/retry")
    assert old_retry.status_code == 409

    voucher = client.post(
        f"{IMPORTS}/{new_id}/voucher",
        files={"voucher": ("回单.pdf", b"%PDF-1.4 fake voucher", "application/pdf")},
    )
    assert voucher.status_code == 200, voucher.text
    assert voucher.json()["voucher_name"] == "回单.pdf"
    invalid_voucher = client.post(
        f"{IMPORTS}/{new_id}/voucher",
        files={"voucher": ("回单.txt", b"not allowed", "text/plain")},
    )
    assert invalid_voucher.status_code == 422
    closed = client.post(f"{IMPORTS}/{new_id}/close")
    assert closed.status_code == 200
    assert closed.json()["status"] == "cancelled"
    assert closed.json()["posted_count"] == 0
    assert closed.json()["read_only"] is True
    after_close = client.post(f"{IMPORTS}/{new_id}/confirm")
    assert after_close.status_code == 409
    voucher_closed = client.post(
        f"{IMPORTS}/{new_id}/voucher",
        files={"voucher": ("回单.pdf", b"%PDF-1.4 fake voucher", "application/pdf")},
    )
    assert voucher_closed.status_code == 409
    # 无异常可下载（该批唯一一行已被关闭且来源无回款，状态 voided）。
    errors = client.get(f"{IMPORTS}/{new_id}/errors")
    assert errors.status_code == 422


def test_upload_validation_permissions_and_parse_edge_cases(
    client: TestClient, import_orders: dict, db: Session
) -> None:
    env = import_orders
    not_xlsx = _upload(client, [], filename="回款.xls")
    assert not_xlsx.status_code == 422
    missing_file = client.post(IMPORTS, data={"caliber": "company_pub"})
    assert missing_file.status_code == 422
    bad_caliber = client.post(
        IMPORTS,
        data={"caliber": "not-a-caliber"},
        files={"file": ("x.xlsx", _xlsx([]), XLSX_TYPE)},
    )
    assert bad_caliber.status_code == 422

    _login_viewer(client)
    assert client.get(IMPORTS).status_code == 403
    assert client.get(f"{IMPORTS}/template").status_code == 403
    _login(client)

    # 解析器边界：空行忽略、额外列忽略、文本归一/全角数字/日期未来/千分位/空文件/缺列。
    wb = Workbook()
    ws = wb.active
    for col, header in enumerate([*HEADERS, "额外列"], start=1):
        ws.cell(row=1, column=col, value=header)
    ws.cell(row=2, column=1, value="  张　伟 ")
    ws.cell(row=2, column=2, value=2750000)
    ws.cell(row=2, column=3, value=4950)
    ws.cell(row=2, column=4, value="  中信银行股份有限公司上海静安支行  ")
    ws.cell(row=2, column=5, value=env["today"].isoformat())
    ws.cell(row=2, column=6, value="额外忽略")
    ws.cell(row=4, column=1, value="空行后")
    ws.cell(row=4, column=2, value=2750000)
    ws.cell(row=4, column=3, value=4950)
    ws.cell(row=4, column=4, value="  中信银行股份有限公司上海静安支行  ")
    ws.cell(row=4, column=5, value=(env["today"] + timedelta(days=1)).isoformat())
    stream = BytesIO()
    wb.save(stream)
    parsed = parse_workbook(stream.getvalue(), today=env["today"])
    assert len(parsed) == 2
    assert parsed[0].row_no == 1 and parsed[0].client_name == "张 伟"
    assert parsed[0].branch_name == "中信银行股份有限公司上海静安支行"
    assert parsed[1].row_no == 2 and parsed[1].data_issue_code == "date_future"

    for headers in (HEADERS[:-1], [*HEADERS, "主贷人名字"]):
        bad = _xlsx([["张伟", 1, 2, "支行", env["today"].isoformat()]], headers=headers)
        with pytest.raises(ImportFileError):
            parse_workbook(bad, today=env["today"])
    with pytest.raises(ImportFileError):
        parse_workbook(_xlsx([]), today=env["today"])
