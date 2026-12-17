"""第五轮审查回归（财务性能）：按引用范围装载、轻量计算、无 N+1 与 1200 单行数预算。

性能基准与改前/改后证据见 tmp/r6-finance-perf/（临时目录，不入库）；本文件做可重复的结构/口径回归：
- 批量垫付只读取请求 ids 的收付款/结算明细及被引用机构；
- 列表/全选/提醒/员工结算/导出不读取回款明细，且不因字段裁剪退化为 N+1；
- 悬空/缺失 branch（含快照回退、同名多候选）下机构解析与全量加载逐字段一致；
- 轻量计算（不组装应付分项/不读回款行）除展示字段外与完整计算逐字段一致；
- 1200 单场景的 SQL 行数预算与基本响应结构（防止重新引入全表明细读取）。
"""

# ruff: noqa: F811

import gc
import re
import time
from dataclasses import fields as dataclass_fields
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    FINANCE,
    ORDERS,
    add_order,
    finance_env,
    seed_payment,
    seed_receipt,
)

from app.models import (
    Bank,
    BankBranch,
)
from app.services.finance.calc import ComputedOrder
from app.services.finance.common import (
    compute_pairs,
    load_all_computed,
    load_finance_data,
    load_pairs,
)

# 财务只读路径的 SQL 行数预算（1200 单、600 回款/3000 结算项、300 付款、320 个机构行）。
_BENCH_N = 1200
_BENCH_RECEIPTS = 600
_BENCH_SETTLEMENTS = _BENCH_RECEIPTS * 5
_BENCH_PAYMENTS = 300


def _norm(sql: str) -> str:
    return " ".join(sql.lower().split())


class SqlRecorder:
    """记录请求内全部 SQL 的语句与返回行数（用于行数预算与 N+1 检查）。"""

    def __init__(self, db: Session) -> None:
        self.engine = db.get_bind()
        self.statements: list[tuple[str, int]] = []

    def _after(self, conn, cursor, statement, parameters, context, executemany) -> None:
        self.statements.append((statement, max(cursor.rowcount or 0, 0)))

    def __enter__(self) -> "SqlRecorder":
        event.listen(self.engine, "after_cursor_execute", self._after)
        return self

    def __exit__(self, *exc: object) -> None:
        event.remove(self.engine, "after_cursor_execute", self._after)

    def selects(self) -> list[tuple[str, int]]:
        return [(sql, rows) for sql, rows in self.statements if _norm(sql).startswith("select")]

    def select_count(self) -> int:
        return len(self.selects())

    def rows_on(self, table: str) -> int:
        pattern = re.compile(rf"\b(?:from|join)\s+{table}\b")
        return sum(rows for sql, rows in self.selects() if pattern.search(_norm(sql)))

    def statements_on(self, table: str) -> int:
        pattern = re.compile(rf"\b(?:from|join)\s+{table}\b")
        return sum(1 for sql, _ in self.selects() if pattern.search(_norm(sql)))


def _add_extra_institutions(db: Session, *, bank_count: int, branch_count: int) -> None:
    """插入与订单完全无关的银行/机构，验证只加载被引用机构。"""
    banks = []
    for i in range(bank_count):
        bank = Bank(name=f"性能假银行{i:03d}", short_name=f"性能{i:03d}", status="active")
        db.add(bank)
        banks.append(bank)
    db.flush()
    for i in range(branch_count):
        bank = banks[i % len(banks)]
        db.add(
            BankBranch(
                bank_id=bank.id,
                name=f"性能假支行{i:03d}",
                full_name=f"{bank.name}股份有限公司性能假支行{i:03d}",
                level="branch",
                city="上海",
                district="测试区",
                phone=f"021-9{i:07d}",
                status="active",
            )
        )
    db.commit()


def _assert_no_lazy_pair_loads(rec: SqlRecorder) -> None:
    """防止 load_only 漏列：不允许出现按主键补读 finance_orders/mortgage_orders 的 SELECT。"""
    for sql, _ in rec.selects():
        norm = _norm(sql)
        if " join " not in norm and re.search(r"\bfrom (?:finance_orders|mortgage_orders)\b", norm):
            raise AssertionError(f"疑似 load_only 漏列触发按需查询: {norm[:240]}")


def _normalized_field(value: object) -> object:
    if isinstance(value, list) and value and hasattr(value[0], "id"):
        return [row.id for row in value]
    return value


def _assert_calcs_equal(
    left: list[ComputedOrder], right: list[ComputedOrder], *, ignore: tuple[str, ...] = ()
) -> None:
    assert len(left) == len(right)
    for lcalc, rcalc in zip(left, right, strict=True):
        assert lcalc.finance.id == rcalc.finance.id
        for field in dataclass_fields(ComputedOrder):
            if field.name in ignore:
                continue
            lvalue = _normalized_field(getattr(lcalc, field.name))
            rvalue = _normalized_field(getattr(rcalc, field.name))
            assert lvalue == rvalue, (lcalc.finance.id, field.name)


def test_advance_subsidy_loads_only_requested_ids(client: TestClient, finance_env: dict) -> None:
    """批量垫付只加载 ids 对应的明细与引用机构，不触发全库收付款/结算读取。"""
    db: Session = finance_env["db"]
    _add_extra_institutions(db, bank_count=3, branch_count=12)
    seeded = [
        add_order(db, finance_env, seq=2100 + i, advance=False, d0_offset=10) for i in range(12)
    ]
    # 10 单已有回款、5 个结算项与员工付款；仅目标 order5 的明细应被读取。
    for idx in range(2, 12):
        _order, finance = seeded[idx]
        seed_receipt(db, finance)
        seed_payment(db, finance, amount="1000.00")
    target_ids = [seeded[0][1].id, seeded[5][1].id]

    rec = SqlRecorder(db)
    with rec:
        response = client.post(
            f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": target_ids}
        )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["mode"] == "mark"
    assert body["changed_count"] == 2 and body["skipped_count"] == 0
    assert body["delta_total"] == "1650.00"
    by_id = {row["finance_order_id"]: row for row in body["changed"]}
    today = finance_env["today"]
    assert by_id[target_ids[0]]["payable_total"] == "9050.00"
    assert by_id[target_ids[0]]["payable_out"] == "9050.00"
    assert by_id[target_ids[0]]["payable_due_date"] == (today + timedelta(days=80)).isoformat()
    assert by_id[target_ids[1]]["payable_total"] == "9050.00"
    assert by_id[target_ids[1]]["payable_out"] == "8050.00"
    assert by_id[target_ids[1]]["subsidy_amount"] == "825.00"
    assert by_id[target_ids[1]]["advance_subsidy"] is True

    # 全库共有 10 张回款、50 条结算项、10 笔付款；本次仅加载目标单的 5 条结算 + 1 笔付款。
    assert rec.rows_on("finance_receivable_settlements") == 5
    assert rec.rows_on("finance_receipts") == 0
    assert rec.rows_on("finance_payments") == 1
    # 全库有 4 家银行 / 15 个机构；本次只引用 1 家银行 / 1 个机构。
    assert rec.rows_on("banks") <= 1
    assert rec.rows_on("bank_branches") <= 1

    detail = client.get(f"{ORDERS}/{target_ids[1]}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["payable_out"] == "8050.00"
    assert detail.json()["advance_subsidy"] is True


def test_restricted_load_and_light_compute_match_full_computation(
    db: Session, finance_env: dict
) -> None:
    """机构范围/回款跳过/应付分项跳过均不改变口径：与全量加载逐字段比对。"""
    bank1 = finance_env["bank1"]
    bank2 = finance_env["bank2"]
    branch1 = db.get(BankBranch, finance_env["b1"])
    branch2 = db.get(BankBranch, finance_env["b2"])
    branch3 = db.get(BankBranch, finance_env["b3"])
    assert branch1 is not None and branch2 is not None and branch3 is not None
    _add_extra_institutions(db, bank_count=6, branch_count=18)
    # 同名不同行候选机构：bank_branch_id 缺失且名称快照歧义 → 应保持无法唯一解析。
    dup_name = "同名歧义测试支行"
    dup1 = BankBranch(
        bank_id=bank1.id,
        name=dup_name,
        full_name=f"{bank1.name}股份有限公司{dup_name}",
        level="branch",
        city="上海",
        district="测试区",
        phone="021-99990001",
        status="active",
    )
    dup2 = BankBranch(
        bank_id=bank2.id,
        name=dup_name,
        full_name=f"{bank2.name}股份有限公司{dup_name}",
        level="branch",
        city="上海",
        district="测试区",
        phone="021-99990002",
        status="active",
    )
    db.add_all([dup1, dup2])
    db.commit()

    seeded = [
        add_order(
            db,
            finance_env,
            seq=2300 + i,
            advance=(i == 0),
            disbursed=(i != 2),
            d0_offset=88 if i == 0 else 10,
        )
        for i in range(10)
    ]
    orders = [order for order, _ in seeded]
    finances = [finance for _, finance in seeded]

    # o3：有效 bank_id 但无 branch / 名称快照 → 未登记机构（不得下发真实银行）。
    orders[3].bank_branch_id = None
    orders[3].bank_branch_name = None
    orders[3].bank_full_name = None
    orders[3].bank_short_name = None
    # o4：悬空 branch_id，但 bank_full_name 快照可唯一命中 branch2。
    orders[4].bank_branch_id = 9_000_001
    orders[4].bank_branch_name = branch2.name
    orders[4].bank_full_name = branch2.full_name
    orders[4].bank_id = None
    # o5：悬空 branch_id 且无名称快照 → 未登记机构（即使 bank_id 仍有效）。
    orders[5].bank_branch_id = 9_000_002
    orders[5].bank_branch_name = None
    orders[5].bank_full_name = None
    orders[5].bank_short_name = None
    orders[5].bank_id = bank2.id
    # o6：无 branch_id，按 bank_branch_name + bank_id 唯一命中 branch3。
    orders[6].bank_branch_id = None
    orders[6].bank_branch_name = branch3.name
    orders[6].bank_full_name = None
    orders[6].bank_short_name = None
    orders[6].bank_id = bank2.id
    # o7：branch 属于 bank1，但订单 bank_id 指向 bank2 → 保留原口径的 bank2 归属。
    orders[7].bank_id = bank2.id
    # o8：名称快照命中两家同名机构（bank_id 缺失）→ 原口径无法唯一解析 → 未登记机构。
    orders[8].bank_branch_id = None
    orders[8].bank_branch_name = dup_name
    orders[8].bank_full_name = None
    orders[8].bank_short_name = None
    orders[8].bank_id = None
    # o9：有效 branch1，但订单 bank_id 悬空 → 回退 branch1.bank_id。
    orders[9].bank_id = 9_000_005
    db.commit()

    # 回款/付款明细覆盖多种已收/部分已付状态。
    seed_receipt(db, finances[0])
    seed_payment(db, finances[0], amount="500.00")
    seed_receipt(db, finances[1])
    seed_payment(db, finances[1], amount="1000.00")

    pairs = load_pairs(db)
    assert len(pairs) == 10
    full_data = load_finance_data(db)  # 旧口径：全量银行/机构 + 全量明细/回款/付款
    full_calcs = compute_pairs(pairs, full_data)
    ids = [finance.id for finance, _ in pairs]
    order_list = [order for _, order in pairs]
    scoped_data = load_finance_data(db, ids, orders=order_list, include_receipts=True)
    scoped_calcs = compute_pairs(pairs, scoped_data)

    # 范围加载确实少于全量机构，且逐字段计算结果与全量完全一致（含悬空/歧义机构）。
    assert len(scoped_data.branches) < len(full_data.branches)
    assert len(scoped_data.banks) < len(full_data.banks)
    _assert_calcs_equal(full_calcs, scoped_calcs)
    _, all_calcs = load_all_computed(db)
    _assert_calcs_equal(full_calcs, all_calcs)

    by_id = {calc.finance.id: calc for calc in scoped_calcs}
    calc3, calc4, calc5, calc6 = (by_id[finances[i].id] for i in (3, 4, 5, 6))
    assert (calc3.branch_id, calc3.bank_id, calc3.bank_name, calc3.institution_name) == (
        None,
        None,
        None,
        "未登记机构",
    )
    assert (calc4.branch_id, calc4.bank_id, calc4.bank_name) == (
        branch2.id,
        bank1.id,
        bank1.name,
    )
    assert calc4.institution_name != "未登记机构"
    assert (calc5.branch_id, calc5.bank_id, calc5.bank_name, calc5.institution_name) == (
        None,
        None,
        None,
        "未登记机构",
    )
    assert (calc6.branch_id, calc6.bank_id, calc6.bank_name) == (
        branch3.id,
        bank2.id,
        bank2.name,
    )
    calc7, calc8, calc9 = (by_id[finances[i].id] for i in (7, 8, 9))
    assert (calc7.branch_id, calc7.bank_id, calc7.bank_name) == (
        branch1.id,
        bank2.id,
        bank2.name,
    )
    assert (calc8.branch_id, calc8.bank_id, calc8.bank_name, calc8.institution_name) == (
        None,
        None,
        None,
        "未登记机构",
    )
    assert (calc9.branch_id, calc9.bank_id, calc9.bank_name) == (
        branch1.id,
        bank1.id,
        bank1.name,
    )

    # 轻量模式只跳过回款行与应付分项展示，不改变任何金额/状态/日期/排序/机构字段。
    light_data = load_finance_data(db, ids, orders=order_list, include_receipts=False)
    light_calcs = compute_pairs(pairs, light_data, build_payable_items=False)
    assert light_data.receipts == {}
    _assert_calcs_equal(full_calcs, light_calcs, ignore=("receipts", "payable_items"))
    for full_calc, light_calc in zip(full_calcs, light_calcs, strict=True):
        assert full_calc.payable_items and light_calc.payable_items == []
        assert light_calc.receipts == []
    calc0 = by_id[finances[0].id]
    assert len(calc0.payable_items) == 4  # 基础 + 阶段 + 特别 + 垫付（已标记）
    assert calc0.payable_items[-1].included is True
    assert calc0.receipts and by_id[finances[1].id].receipts
    _, light_all = load_all_computed(db, include_receipts=False, build_payable_items=False)
    _assert_calcs_equal(light_calcs, light_all)


def test_read_endpoints_have_no_n_plus_one_and_skip_unused_detail(
    client: TestClient, finance_env: dict
) -> None:
    """读接口：引用机构/明细范围正确；不读未使用回款行；不出现按主键补读。"""
    db: Session = finance_env["db"]
    _add_extra_institutions(db, bank_count=6, branch_count=18)
    seeded = [
        add_order(db, finance_env, seq=2500 + i, advance=(i % 5 == 0), d0_offset=88)
        for i in range(24)
    ]
    for idx, (_order, finance) in enumerate(seeded):
        if idx % 2 == 0:
            seed_receipt(db, finance)
        if idx % 3 == 0:
            seed_payment(db, finance, amount="1000.00")
    target_id = seeded[0][1].id  # 有回款(5 结算项) + 付款

    cases = [
        ("list_page1", f"{ORDERS}?page=1&page_size=8", False, 24, 60, 8),
        ("list_page2", f"{ORDERS}?page=2&page_size=8", False, 24, 60, 8),
        (
            "list_filtered",
            f"{ORDERS}?tab=todo&advance=unmarked&page=1&page_size=8",
            False,
            24,
            60,
            8,
        ),
        ("selectable_ids", f"{ORDERS}/selectable-ids", False, 24, 60, 8),
        ("reminder_summary", f"{FINANCE}/reminders/summary", False, 24, 60, 8),
        ("reminders_full", f"{FINANCE}/reminders", False, 24, 60, 8),
        ("bank_settlements", f"{FINANCE}/settlements/bank", True, 24, 60, 8),
        ("employee_settlements", f"{FINANCE}/settlements/employees", False, 24, 60, 8),
        ("export_filtered", f"{ORDERS}/export?scope=filtered", False, 24, 60, 8),
    ]
    for label, url, uses_receipts, expect_orders, expect_settlements, expect_payments in cases:
        rec = SqlRecorder(db)
        with rec:
            response = client.get(url)
        assert response.status_code == 200, (label, response.status_code, response.text[:300])
        assert rec.rows_on("finance_orders") == expect_orders, label
        assert rec.rows_on("mortgage_orders") == expect_orders, label
        assert rec.rows_on("finance_receivable_settlements") == expect_settlements, label
        assert rec.rows_on("finance_payments") == expect_payments, label
        assert rec.rows_on("finance_receipts") == (12 if uses_receipts else 0), label
        # 24 单一律引用 b1：即使库内有 21 个机构 / 8 家银行，也只应读取被引用 1/1。
        assert rec.rows_on("bank_branches") <= 1, label
        assert rec.rows_on("banks") <= 1, label
        assert rec.select_count() <= 20, (label, rec.select_count())
        _assert_no_lazy_pair_loads(rec)
        if "?page=" in url and "tab=" not in url:
            body = response.json()
            assert body["total"] == 24 and body["total_orders"] == 24
            assert len(body["items"]) == 8
        if label == "selectable_ids":
            assert response.json()["count"] == 24

    for label, url in (
        ("detail", f"{ORDERS}/{target_id}"),
        ("export_detail", f"{ORDERS}/{target_id}/export"),
    ):
        rec = SqlRecorder(db)
        with rec:
            response = client.get(url)
        assert response.status_code == 200, (label, response.status_code, response.text[:300])
        assert rec.rows_on("finance_receivable_settlements") == 5, label
        assert rec.rows_on("finance_payments") == 1, label
        assert rec.rows_on("finance_receipts") == 1, label
        assert rec.rows_on("bank_branches") <= 1, label
        assert rec.rows_on("banks") <= 1, label
        assert rec.select_count() <= 20, (label, rec.select_count())
        _assert_no_lazy_pair_loads(rec)
        if label == "detail":
            body = response.json()
            assert body["id"] == target_id
            assert body["payable"]["items"] and body["bank"]["items"]


def test_finance_large_scale_row_budget_and_latency_1200_orders(
    client: TestClient, finance_env: dict
) -> None:
    """1200 单基准：锁定 SQL 行数预算与基本结构；耗时仅作宽松防退化断言。"""
    db: Session = finance_env["db"]
    gc.collect()
    t0 = time.perf_counter()
    seeded = [
        add_order(db, finance_env, seq=5000 + i, advance=False, d0_offset=88)
        for i in range(_BENCH_N)
    ]
    _add_extra_institutions(db, bank_count=20, branch_count=300)
    for idx, (_order, finance) in enumerate(seeded):
        if idx % 2 == 0:
            seed_receipt(db, finance)
        if idx % 4 == 0:
            seed_payment(db, finance, amount="2000.00")
    seed_seconds = time.perf_counter() - t0
    print(f"BENCH seed n={_BENCH_N} details={_BENCH_SETTLEMENTS} in {seed_seconds:.2f}s")

    cases = [
        ("list_page1", f"{ORDERS}?page=1&page_size=8", False),
        ("list_page100", f"{ORDERS}?page=100&page_size=8", False),
        ("selectable_ids", f"{ORDERS}/selectable-ids", False),
        ("reminder_summary", f"{FINANCE}/reminders/summary", False),
        ("reminders_full", f"{FINANCE}/reminders", False),
        ("bank_settlements", f"{FINANCE}/settlements/bank", True),
        ("employee_settlements", f"{FINANCE}/settlements/employees", False),
    ]
    timings: dict[str, float] = {}
    for label, url, uses_receipts in cases:
        gc.collect()
        rec = SqlRecorder(db)
        with rec:
            started = time.perf_counter()
            response = client.get(url)
            elapsed_ms = (time.perf_counter() - started) * 1000
        timings[label] = elapsed_ms
        assert response.status_code == 200, (label, response.status_code, response.text[:300])
        assert rec.rows_on("finance_orders") == _BENCH_N, label
        assert rec.rows_on("mortgage_orders") == _BENCH_N, label
        assert rec.rows_on("finance_receivable_settlements") == _BENCH_SETTLEMENTS, label
        assert rec.rows_on("finance_payments") == _BENCH_PAYMENTS, label
        assert rec.rows_on("finance_receipts") == (_BENCH_RECEIPTS if uses_receipts else 0), label
        # 全库 22 家银行 / 303 个机构；只应读取被引用的 1 / 1。
        assert rec.rows_on("banks") <= 1, label
        assert rec.rows_on("bank_branches") <= 1, label
        assert rec.select_count() <= 20, (label, rec.select_count())
        assert elapsed_ms < 3000, (label, elapsed_ms)  # 宽松防退化（实测 60–130ms 量级）
        _assert_no_lazy_pair_loads(rec)
        if label in {"list_page1", "list_page100"}:
            body = response.json()
            assert body["total"] == _BENCH_N and body["total_orders"] == _BENCH_N
            assert len(body["items"]) == 8
        if label == "selectable_ids":
            assert response.json()["count"] == _BENCH_N

    target_ids = [seeded[i][1].id for i in range(0, 40, 2)]  # 20 单，其中 10 单有回款 10 单有付款
    gc.collect()
    rec = SqlRecorder(db)
    with rec:
        started = time.perf_counter()
        response = client.post(
            f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": target_ids}
        )
        advance_ms = (time.perf_counter() - started) * 1000
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["changed_count"] == 20 and body["skipped_count"] == 0
    assert body["delta_total"] == "16500.00"
    # 全库 3000 条结算项 / 600 张回款 / 300 笔付款：本次仅读目标 20 单的 100/0/10 行。
    assert rec.rows_on("finance_receivable_settlements") == 100
    assert rec.rows_on("finance_receipts") == 0
    assert rec.rows_on("finance_payments") == 10
    assert rec.rows_on("banks") <= 1
    assert rec.rows_on("bank_branches") <= 1
    assert advance_ms < 3000, advance_ms
    timings["advance_20_ids"] = advance_ms
    print("BENCH ms:", {key: round(value, 1) for key, value in timings.items()})
