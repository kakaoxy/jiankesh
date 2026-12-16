"""财务订单写入/凭证存储/导出审查回归测试（task-2；仅新增文件，不改既有测试）。

覆盖（每条对应修复前可复现缺陷）：
- 取消垫付补贴导致应付合计低于已付积分：跳过、不改字段、不写审计
- 导出 21 列文本单元格公式注入中和（openpyxl 默认把 "=" 开头写为公式）
- 导出文本含 XML 非法控制字符不再 500（清洗后正常导出）
- 导出已选 ids 超长数字串（>10 位）→ 422，不再触发 int() 位数限制 500
- 序列分配失败 / 写审计失败时凭证不落孤儿文件，业务失败清理已写凭证
- 本地凭证写入原子化：写失败/替换失败不留下部分文件并返回 503
- 超长合法凭证文件名保留扩展名（限长 120），不再误报类型不支持
- 批量垫付越界 id（> PostgreSQL INTEGER 上限）→ 404 且整批不生效
- 到期提醒规则首次保存并发：串行化后两个请求均成功、审计前后衔接
"""

# ruff: noqa: F811

import io
import threading
import time
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from test_finance import (  # noqa: F401
    ORDERS,
    _audits,
    _count,
    _post_payment,
    _post_receipt,
    add_order,
    detail_of,
    finance_env,
    seed_payment,
)

from app.models import (
    FinanceOrder,
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
    FinanceSetting,
)
from app.schemas.finance import FinanceReminderSettingsUpdate
from app.services.finance import reminders as finance_reminders
from app.services.finance import storage as finance_storage
from app.services.finance import writes as finance_writes

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
ADVANCE_OVERPAID_REASON = "取消后员工应付将低于已付积分，不可取消垫付补贴"


# ---------- 1. 批量垫付补贴：取消后已付超过应付合计必须跳过 ----------


def test_review_unmark_overpay_is_skipped_without_mutation(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"]
    _o, over = add_order(db, finance_env, seq=201, advance=True, d0_offset=88)
    seed_payment(db, over, amount="8500.00", paid_date=today)
    before = detail_of(client, over.id)
    assert before["advance_subsidy"] is True
    assert (before["payable_total"], before["payable_paid"], before["payable_out"]) == (
        "9050.00",
        "8500.00",
        "550.00",
    )
    assert before["advance_subsidy_amount"] == "825.00"

    resp = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "unmark", "ids": [over.id]})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["mode"] == "unmark"
    assert body["changed_count"] == 0 and body["skipped_count"] == 1
    assert body["changed"] == [] and body["delta_total"] == "0.00"
    assert body["skipped"] == [
        {
            "finance_order_id": over.id,
            "finance_no": over.order_no,
            "reason": ADVANCE_OVERPAID_REASON,
        }
    ]

    # 详情/数据库/审计均保持原状：不得出现已付 8,500 > 应付 8,225
    assert detail_of(client, over.id) == before
    db.expire_all()
    row = db.get(FinanceOrder, over.id)
    assert row is not None
    assert row.advance_subsidy is True
    assert row.advance_subsidy_updated_at is None
    assert row.advance_subsidy_updated_by is None
    assert row.advance_subsidy_updated_by_name is None
    assert _audits(db, "finance.advance_subsidy.update") == []


def test_review_unmark_boundary_and_normal_mark_unmark_still_work(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"]

    # 已标记、已付 8,225 = 取消后应付合计：允许取消，取消后未付归 0（不大于已付）
    _o1, exact = add_order(db, finance_env, seq=202, advance=True, d0_offset=88)
    seed_payment(db, exact, amount="8225.00", paid_date=today)
    exact_resp = client.post(
        f"{ORDERS}/advance-subsidy", json={"mode": "unmark", "ids": [exact.id]}
    )
    assert exact_resp.status_code == 200, exact_resp.text
    assert exact_resp.json()["changed_count"] == 1
    assert exact_resp.json()["delta_total"] == "-825.00"
    exact_changed = exact_resp.json()["changed"][0]
    assert exact_changed["advance_subsidy"] is False
    assert exact_changed["payable_total"] == "8225.00"
    assert exact_changed["payable_out"] == "0.00"
    assert exact_changed["subsidy_amount"] == "0.00"
    exact_after = detail_of(client, exact.id)
    assert exact_after["payable_paid"] == "8225.00"
    assert exact_after["payable_out"] == "0.00"
    assert exact_after["advance_subsidy"] is False
    assert exact_after["payable"]["subsidy_amount"] == "0.00"

    # 已标记、已付 1,000 < 政策合计 8,225：正常取消并重算未付 7,225
    _o2, normal = add_order(db, finance_env, seq=203, advance=True, d0_offset=87)
    seed_payment(db, normal, amount="1000.00", paid_date=today)
    normal_resp = client.post(
        f"{ORDERS}/advance-subsidy", json={"mode": "unmark", "ids": [normal.id]}
    )
    assert normal_resp.status_code == 200, normal_resp.text
    assert normal_resp.json()["changed_count"] == 1
    assert normal_resp.json()["delta_total"] == "-825.00"
    normal_changed = normal_resp.json()["changed"][0]
    assert normal_changed["advance_subsidy"] is False
    assert normal_changed["payable_total"] == "8225.00"
    assert normal_changed["payable_out"] == "7225.00"
    normal_after = detail_of(client, normal.id)
    assert normal_after["payable_total"] == "8225.00"
    assert normal_after["payable_paid"] == "1000.00"
    assert normal_after["payable_out"] == "7225.00"
    assert normal_after["advance_subsidy"] is False

    # 未标记且应付 9,050（政策合计 9,050）、已付 8,500：mark 只增加应付，不得被误拦
    _o3, marked = add_order(
        db, finance_env, seq=204, advance=False, d0_offset=88, sales_policy_amount="9050.00"
    )
    seed_payment(db, marked, amount="8500.00", paid_date=today)
    mark_before = detail_of(client, marked.id)
    assert (
        mark_before["payable_total"],
        mark_before["payable_paid"],
        mark_before["payable_out"],
    ) == ("9050.00", "8500.00", "550.00")
    mark_resp = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [marked.id]})
    assert mark_resp.status_code == 200, mark_resp.text
    assert mark_resp.json()["changed_count"] == 1
    assert mark_resp.json()["delta_total"] == "825.00"
    marked_changed = mark_resp.json()["changed"][0]
    assert marked_changed["advance_subsidy"] is True
    assert marked_changed["payable_total"] == "9875.00"
    assert marked_changed["payable_out"] == "1375.00"
    mark_after = detail_of(client, marked.id)
    assert mark_after["payable_total"] == "9875.00"
    assert mark_after["payable_paid"] == "8500.00"
    assert mark_after["payable_out"] == "1375.00"
    assert mark_after["advance_subsidy"] is True
    audits = _audits(db, "finance.advance_subsidy.update")
    assert [audit.object_id for audit in audits] == [
        str(exact.id),
        str(normal.id),
        str(marked.id),
    ]


# ---------- 2. 导出：公式注入与非法控制字符 ----------


def test_review_export_formula_like_text_stays_text(client: TestClient, finance_env: dict) -> None:
    db: Session = finance_env["db"]
    _o, order = add_order(
        db,
        finance_env,
        seq=211,
        customer_name="=1+1",
        sales_name="=2+2",
        cost_amount="-50.00",
        cost_note='=HYPERLINK("http://example.invalid","x")',
    )
    resp = client.get(f"{ORDERS}/{order.id}/export")
    assert resp.status_code == 200, resp.text
    sheet = load_workbook(io.BytesIO(resp.content), data_only=False)["财务订单"]
    customer = sheet["C3"]
    assert customer.value == "=1+1"
    assert customer.data_type == "s"
    sales = sheet["H3"]
    assert sales.value == "=2+2" and sales.data_type == "s"
    note = sheet["U3"]
    assert note.value == '=HYPERLINK("http://example.invalid","x")'
    assert note.data_type == "s"
    # 表头/其它文本列为文本，数值列仍为数值并保持金额格式
    assert sheet["A2"].value == "财务订单号" and sheet["A2"].data_type == "s"
    assert sheet["A3"].value == order.order_no and sheet["A3"].data_type == "s"
    assert sheet["Q3"].value == "否" and sheet["Q3"].data_type == "s"
    assert sheet["T3"].number_format == "#,##0.00"
    assert Decimal(str(sheet["T3"].value)) == Decimal("-50")
    assert sheet["J3"].number_format == "#,##0.00"
    assert Decimal(str(sheet["J3"].value)) == Decimal("9800")


def test_review_export_strips_xml_illegal_control_chars(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    _o, order = add_order(
        db,
        finance_env,
        seq=212,
        customer_name="测试\x0b客户",
        cost_note="异常\x0b备注\x07",
    )
    resp = client.get(f"{ORDERS}/{order.id}/export")
    assert resp.status_code == 200, resp.text
    sheet = load_workbook(io.BytesIO(resp.content))["财务订单"]
    assert sheet["C3"].value == "测试客户"
    assert sheet["U3"].value == "异常备注"
    assert len(_audits(db, "finance.order.export")) == 1


def test_review_export_selected_ids_rejects_overlong_tokens(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    _o, order = add_order(db, finance_env, seq=213, advance=False, d0_offset=88)

    # 5000 位数字串：不得进入 int()（Python 3.12 位数上限 → ValueError → 500）
    too_long = client.get(f"{ORDERS}/export", params={"scope": "selected", "ids": "9" * 5000})
    assert too_long.status_code == 422, too_long.text
    assert too_long.json()["code"] == 42254
    assert too_long.json()["fieldErrors"]["ids"] == "导出订单参数不正确"
    assert too_long.json()["message"] == "导出订单参数不正确"

    # 10 位且超 int32 的 id：仍按“包含不存在的财务订单”422
    for raw in ("2147483648", f"{order.id},2147483648", "9999999999"):
        resp = client.get(f"{ORDERS}/export", params={"scope": "selected", "ids": raw})
        assert resp.status_code == 422, (raw, resp.text)
        assert resp.json()["code"] == 42254
        assert resp.json()["fieldErrors"]["ids"] == "包含不存在的财务订单"
        assert resp.json()["message"] == "包含不存在的财务订单"

    # 11 位数字串按非法 ids；正常已选导出不受影响
    eleven = client.get(f"{ORDERS}/export", params={"scope": "selected", "ids": "1" * 11})
    assert eleven.status_code == 422
    assert eleven.json()["code"] == 42254
    assert eleven.json()["fieldErrors"]["ids"] == "导出订单参数不正确"
    assert _audits(db, "finance.order.export") == []
    ok = client.get(f"{ORDERS}/export", params={"scope": "selected", "ids": str(order.id)})
    assert ok.status_code == 200, ok.text
    assert len(_audits(db, "finance.order.export")) == 1


# ---------- 3. 凭证生命周期：序列失败不留孤儿、失败回滚清理 ----------


def test_review_voucher_not_orphaned_when_id_allocation_fails(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    db: Session = finance_env["db"]
    tmp_path = finance_env["tmp_path"]
    today = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=221, advance=False, d0_offset=88)

    def _fail_next_id(db_: Session, table: str) -> int:
        raise RuntimeError(f"sequence unavailable: {table}")

    monkeypatch.setattr(finance_writes, "_next_id", _fail_next_id)
    with pytest.raises(RuntimeError):
        _post_receipt(
            client,
            order.id,
            item_keys=["company_pub"],
            received_date=today.isoformat(),
            voucher=("到账凭证.png", PNG_BYTES, "image/png"),
        )
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 0
    assert _count(db, FinanceReceivableSettlement, finance_order_id=order.id) == 0

    with pytest.raises(RuntimeError):
        _post_payment(
            client,
            order.id,
            amount="100.00",
            paid_date=today.isoformat(),
            voucher=("付款回单.png", PNG_BYTES, "image/png"),
        )
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []
    assert _count(db, FinancePayment, finance_order_id=order.id) == 0
    assert _audits(db, "finance.receipt.create") == []
    assert _audits(db, "finance.payment.create") == []


def test_review_voucher_cleaned_when_write_fails_after_store(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    db: Session = finance_env["db"]
    tmp_path = finance_env["tmp_path"]
    today = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=222, advance=False, d0_offset=88)

    def _fail_audit(*args: object, **kwargs: object) -> None:
        raise RuntimeError("audit unavailable")

    monkeypatch.setattr(finance_writes, "record_finance_audit", _fail_audit)
    with pytest.raises(RuntimeError):
        _post_receipt(
            client,
            order.id,
            item_keys=["company_pub"],
            received_date=today.isoformat(),
            voucher=("到账凭证.png", PNG_BYTES, "image/png"),
        )
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 0
    assert _count(db, FinanceReceivableSettlement, finance_order_id=order.id) == 0
    assert _audits(db, "finance.receipt.create") == []

    with pytest.raises(RuntimeError):
        _post_payment(
            client,
            order.id,
            amount="100.00",
            paid_date=today.isoformat(),
            voucher=("付款回单.png", PNG_BYTES, "image/png"),
        )
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []
    assert _count(db, FinancePayment, finance_order_id=order.id) == 0
    assert _audits(db, "finance.payment.create") == []


# ---------- 4. 凭证存储：原子写、失败清理、超长文件名 ----------


def test_review_local_voucher_write_is_atomic_and_cleans_partial_file(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    db: Session = finance_env["db"]
    tmp_path = finance_env["tmp_path"]
    today = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=231, advance=False, d0_offset=88)
    original_write = Path.write_bytes
    original_replace = Path.replace

    def _partial_write(self: Path, data: bytes) -> int:
        original_write(self, data[:8])
        raise OSError("disk full")

    monkeypatch.setattr(Path, "write_bytes", _partial_write)
    failed = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=today.isoformat(),
        voucher=("到账凭证.png", PNG_BYTES, "image/png"),
    )
    assert failed.status_code == 503, failed.text
    assert failed.json()["code"] == 50301
    assert failed.json()["message"] == "附件存储暂时不可用"
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 0
    assert _audits(db, "finance.receipt.create") == []

    monkeypatch.setattr(Path, "write_bytes", original_write)

    def _fail_replace(self: Path, target: object) -> Path:
        raise OSError("rename failed")

    monkeypatch.setattr(Path, "replace", _fail_replace)
    failed_rename = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=today.isoformat(),
        voucher=("到账凭证.png", PNG_BYTES, "image/png"),
    )
    assert failed_rename.status_code == 503, failed_rename.text
    assert failed_rename.json()["code"] == 50301
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []
    assert _count(db, FinanceReceipt, finance_order_id=order.id) == 0
    assert _audits(db, "finance.receipt.create") == []

    monkeypatch.setattr(Path, "replace", original_replace)
    ok = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=today.isoformat(),
        voucher=("到账凭证.png", PNG_BYTES, "image/png"),
    )
    assert ok.status_code == 201, ok.text
    files = [path for path in tmp_path.rglob("*") if path.is_file()]
    assert len(files) == 1
    assert files[0].parent == tmp_path / "finance"
    assert files[0].read_bytes() == PNG_BYTES
    assert not list(tmp_path.rglob("*.tmp"))


def test_review_long_voucher_filename_keeps_extension(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    tmp_path = finance_env["tmp_path"]
    today = finance_env["today"]
    _o, order = add_order(db, finance_env, seq=241, advance=False, d0_offset=88)
    long_name = "凭" * 118 + ".pdf"
    assert len(long_name) == 122
    pdf = b"%PDF-1.4\n test voucher"
    resp = _post_receipt(
        client,
        order.id,
        item_keys=["company_pub"],
        received_date=today.isoformat(),
        voucher=(long_name, pdf, "application/pdf"),
    )
    assert resp.status_code == 201, resp.text
    db.expire_all()
    receipt = db.scalar(select(FinanceReceipt).where(FinanceReceipt.finance_order_id == order.id))
    assert receipt is not None
    assert receipt.voucher_name == "凭" * 116 + ".pdf"
    assert len(receipt.voucher_name) == 120
    assert receipt.voucher_key is not None and receipt.voucher_key.endswith(".pdf")
    assert (tmp_path / receipt.voucher_key).read_bytes() == pdf
    assert resp.json()["records"][0]["reference_text"] == (
        f"{receipt.voucher_name}（选填）· 单笔登记"
    )
    # 路径消毒不回退：Windows/Unix 路径片段与穿越均被去除
    assert finance_storage.sanitize_filename("..\\..\\evil.pdf") == "evil.pdf"
    assert finance_storage.sanitize_filename("../../etc/passwd.pdf") == "passwd.pdf"


# ---------- 5. 批量垫付：越界 id 视作不存在（404），不得绑定报错 500 ----------


def test_review_advance_subsidy_out_of_range_ids_return_404(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    _o, order = add_order(db, finance_env, seq=251, advance=False, d0_offset=88)
    for ids in ([2147483648], [order.id, 2147483648], [-1], [10**20]):
        resp = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": ids})
        assert resp.status_code == 404, (ids, resp.text)
        assert resp.json()["code"] == 40401
        assert resp.json()["message"] == "财务订单不存在"
    # 整批不生效：合法订单未被标记，也不写审计
    after = detail_of(client, order.id)
    assert after["advance_subsidy"] is False
    assert _audits(db, "finance.advance_subsidy.update") == []


# ---------- 6. 到期提醒规则：并发首次保存串行化 ----------


def test_review_reminder_settings_concurrent_first_save_is_serialized(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """finance_settings 尚无行时两个请求同时保存：均成功、单行、审计 before/after 衔接。"""
    db: Session = finance_env["db"]
    assert db.get(FinanceSetting, 1) is None
    db.rollback()
    session_factory = sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)
    original_audit = finance_reminders.record_finance_audit

    def _slow_audit(*args: object, **kwargs: object) -> None:
        # 放大“读取设置→提交”的窗口：修复前两个请求都会看到无设置行并各自 INSERT。
        time.sleep(0.6)
        original_audit(*args, **kwargs)

    monkeypatch.setattr(finance_reminders, "record_finance_audit", _slow_audit)
    start = threading.Barrier(2)
    outcomes: list[tuple[int, int]] = []
    errors: list[Exception] = []
    lock = threading.Lock()

    def _worker(non_advance: int, advance: int) -> None:
        session = session_factory()
        try:
            start.wait(timeout=5)
            finance_reminders.update_reminder_settings(
                session,
                SimpleNamespace(id=1, name="陈知行"),  # type: ignore[arg-type]
                None,  # type: ignore[arg-type]
                FinanceReminderSettingsUpdate(
                    employee_non_advance_days=non_advance,
                    employee_advance_days=advance,
                    branches=[],
                ),
            )
        except Exception as exc:  # noqa: BLE001
            with lock:
                errors.append(exc)
        else:
            with lock:
                outcomes.append((non_advance, advance))
        finally:
            session.close()

    threads = [
        threading.Thread(target=_worker, args=(30, 45)),
        threading.Thread(target=_worker, args=(31, 46)),
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=15)
    assert not any(thread.is_alive() for thread in threads)
    assert errors == []
    assert sorted(outcomes) == [(30, 45), (31, 46)]

    audits = _audits(db, "finance.reminder.settings.update")
    assert len(audits) == 2
    first, second = audits
    assert (first.before_json or {})["employee_non_advance_days"] == 60
    assert (first.before_json or {})["employee_advance_days"] == 90
    assert first.after_json == second.before_json
    second_after = second.after_json or {}
    db.expire_all()
    setting = db.get(FinanceSetting, 1)
    assert setting is not None
    assert setting.employee_non_advance_days == second_after["employee_non_advance_days"]
    assert setting.employee_advance_days == second_after["employee_advance_days"]
    assert (setting.employee_non_advance_days, setting.employee_advance_days) in {
        (30, 45),
        (31, 46),
    }
