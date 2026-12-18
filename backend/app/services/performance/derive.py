"""绩效佣金：只读事实派生（目标、台账、资格、回款归属与批次）。

`load_derived` 在一个快照中串联目标、台账、资格和 order 结果，拆开会让大量临时
中间结构跨函数传递并增加口径漂移风险；纯计算/数据类型在 model.py，展示批卡在
views.py，本文件只保留派生的单事务快照实现。
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import (
    FinanceImportBatch,
    FinanceOrder,
    FinanceReceipt,
    FinanceReceivableSettlement,
    MortgageOrder,
    PerformanceAccount,
    PerformanceBatch,
    PerformanceLedgerEntry,
    PerformanceManagerAssignment,
    PerformanceOrderLock,
    PerformancePayout,
    PerformanceRuleVersion,
)
from app.services.finance.calc import ComputedOrder
from app.services.finance.common import load_all_computed
from app.services.performance.model import (
    NAME_FALLBACK,
    ROLE_ORDER,
    Derived,
    Entry,
    OrderResult,
    SalesMonthInfo,
    _applicable_rule,
    _parties,
    _rule_tiers,
    _sales_tier,
    allocate,
    fmt_pct_bp,
    fmt_wan,
    fmt_yuan,
    half_up_div,
    month_key,
    month_start,
    rate_micro,
    rate_text,
    to_cents,
)
from app.services.performance.views import _bank_label, batch_key_for_receipt


def load_derived(db: Session, *, snapshot: bool = True) -> Derived:
    """读取全部绩效事实并计算结果。无规则版本时返回空绩效域。

    只读入口默认取共享绩效锁：load_derived 由多条 SELECT 组成，而库为 READ COMMITTED；
    共享锁与写路径的排他锁互斥，可避免读到一笔结算提交前后的混合快照。写路径已持有
    排他锁或正在按“订单行→排他锁”的顺序加锁，传 snapshot=False 复用同一快照。
    """
    if snapshot:
        db.execute(text("SELECT pg_advisory_xact_lock_shared(20261218, 1)"))
    rules = list(
        db.scalars(
            select(PerformanceRuleVersion).order_by(
                PerformanceRuleVersion.effective_month, PerformanceRuleVersion.id
            )
        )
    )
    batches = list(db.scalars(select(PerformanceBatch).order_by(PerformanceBatch.id)))
    ledger = list(db.scalars(select(PerformanceLedgerEntry).order_by(PerformanceLedgerEntry.id)))
    ledger_by_key: dict[str, list[PerformanceLedgerEntry]] = {}
    for row in ledger:
        ledger_by_key.setdefault(row.entry_key, []).append(row)
    accounts = {
        a.person_id: to_cents(a.outstanding_debt_amount)
        for a in db.scalars(select(PerformanceAccount))
    }
    locks = {x.order_id: x for x in db.scalars(select(PerformanceOrderLock))}
    managers = {month_key(a.month): a for a in db.scalars(select(PerformanceManagerAssignment))}
    payouts = list(db.scalars(select(PerformancePayout).order_by(PerformancePayout.id)))
    public_rows = list(
        db.scalars(
            select(FinanceReceivableSettlement).where(
                FinanceReceivableSettlement.item_key == "company_pub"
            )
        )
    )
    public_by_finance = {row.finance_order_id: row for row in public_rows}
    receipt_ids = {row.receipt_id for row in public_rows}
    receipt_by_id = (
        {
            r.id: r
            for r in db.scalars(select(FinanceReceipt).where(FinanceReceipt.id.in_(receipt_ids)))
        }
        if receipt_ids
        else {}
    )
    import_ids = {
        r.import_batch_id for r in receipt_by_id.values() if r.import_batch_id is not None
    }
    import_batch_by_id = (
        {
            b.id: b
            for b in db.scalars(
                select(FinanceImportBatch).where(FinanceImportBatch.id.in_(import_ids))
            )
        }
        if import_ids
        else {}
    )

    start = rules[0].effective_month if rules else None
    if start is None:
        return Derived(
            rules=rules,
            start_month=None,
            orders=[],
            active_orders=[],
            months=[],
            computed={},
            ledger=ledger,
            ledger_by_key=ledger_by_key,
            entries=[],
            entries_by_key={},
            entries_by_order={},
            sales_infos=[],
            order_results=[],
            order_by_id={},
            order_results_by_id={},
            accounts=accounts,
            locks=locks,
            managers=managers,
            batches=batches,
            payouts=payouts,
            public_by_finance=public_by_finance,
            receipt_by_id=receipt_by_id,
            import_batch_by_id=import_batch_by_id,
        )

    orders = list(
        db.scalars(
            select(MortgageOrder)
            .where(
                MortgageOrder.order_no.is_not(None),
                MortgageOrder.sign_date.is_not(None),
                MortgageOrder.sign_date >= start,
            )
            .order_by(MortgageOrder.sign_date, MortgageOrder.id)
        )
    )
    order_by_id = {o.id: o for o in orders}
    # 财务计算统一排除已取消订单（load_pairs）；但绩效历史仍需把“曾由本批结清的已取消订单”
    # 归属到原回款批，故用逻辑外键单独映射，避免丢失历史批卡与核算抽屉的回款批信息。
    finance_id_by_order = (
        {
            row.order_id: row.id
            for row in db.scalars(
                select(FinanceOrder).where(FinanceOrder.order_id.in_([o.id for o in orders]))
            )
        }
        if orders
        else {}
    )
    months = sorted({month_key(o.sign_date) for o in orders if o.sign_date is not None})
    active_orders = [
        o
        for o in orders
        if o.stage != "cancelled"
        and o.commercial_loan_amount is not None
        and o.commercial_loan_amount >= 0
    ]
    _, computed_list = load_all_computed(db)
    computed = {c.order.id: c for c in computed_list}
    rule_by_month: dict[str, PerformanceRuleVersion | None] = {
        m: _applicable_rule(rules, month_start(m)) for m in months
    }
    tier_by_rule: dict[int, list[tuple[int | None, int]]] = {r.id: _rule_tiers(r) for r in rules}

    entries_by_key: dict[str, Entry] = {}
    sales_infos: list[SalesMonthInfo] = []
    sales_groups: dict[tuple[str, int], dict[str, Any]] = {}

    def add_entry(
        order: MortgageOrder,
        person_id: int,
        person_name: str | None,
        role: str,
        target: int,
        rate_label: str,
        note: str,
        base_alloc: int | None = None,
        base_company: int | None = None,
    ) -> None:
        assert order.sign_date is not None
        key = f"{order.id}:{person_id}:{role}"
        entry = Entry(
            key=key,
            order_id=order.id,
            month=month_key(order.sign_date),
            person_id=person_id,
            person_name=person_name or NAME_FALLBACK,
            role=role,
            target_cents=target,
            rate_label=rate_label,
            note=note,
            base_allocated_cents=base_alloc,
            base_company_cents=base_company,
        )
        entries_by_key[key] = entry

    company_base_by_month: dict[str, int] = {}
    for order in active_orders:
        assert order.sign_date is not None and order.commercial_loan_amount is not None
        month = month_key(order.sign_date)
        rule = rule_by_month.get(month)
        if rule is None:
            continue
        parties = _parties(order, locks.get(order.id))
        base = to_cents(order.commercial_loan_amount)
        company_base_by_month[month] = company_base_by_month.get(month, 0) + base
        if parties.primary_id is not None:
            sec_bp = parties.secondary_bp if parties.secondary_id else 0
            primary_bp = 10000 - sec_bp
            key = (month, parties.primary_id)
            group = sales_groups.setdefault(
                key,
                {
                    "month": month,
                    "person_id": parties.primary_id,
                    "person_name": parties.primary_name or NAME_FALLBACK,
                    "items": [],
                    "total_weight": 0,
                    "rule": rule,
                },
            )
            group["items"].append({"order": order, "bp": primary_bp, "weight": base * primary_bp})
            group["total_weight"] += base * primary_bp
            if parties.secondary_id is not None and sec_bp > 0:
                sec_key = (month, parties.secondary_id)
                sec_group = sales_groups.setdefault(
                    sec_key,
                    {
                        "month": month,
                        "person_id": parties.secondary_id,
                        "person_name": parties.secondary_name or NAME_FALLBACK,
                        "items": [],
                        "total_weight": 0,
                        "rule": rule,
                    },
                )
                sec_group["items"].append({"order": order, "bp": sec_bp, "weight": base * sec_bp})
                sec_group["total_weight"] += base * sec_bp

        # 跟单/接待/管理目标（与销售阶梯无关）
        if parties.follower_id is not None:
            threshold = to_cents(rule.follower_threshold_amount)
            fixed = to_cents(rule.follower_fixed_amount)
            if base <= threshold:
                gross = fixed
                base_note = f"{fmt_wan(base)} ≤ {fmt_wan(threshold)}，固定 {fmt_yuan(gross)}"
                follower_rate_label = f"固定 {fmt_yuan(fixed)} / 单"
            else:
                gross = half_up_div(base * rate_micro(rule.follower_over_rate), 10_000_000_000)
                base_note = (
                    f"{fmt_wan(base)} > {fmt_wan(threshold)}，"
                    f"{fmt_wan(base)} × 万{rate_text(rule.follower_over_rate)} = {fmt_yuan(gross)}"
                )
                follower_rate_label = f"万{rate_text(rule.follower_over_rate)}"
            cost = to_cents(rule.receptionist_amount) if parties.receiver_id is not None else 0
            net = max(0, gross - cost)
            note = base_note + (
                f"；登记了接待人，扣 {fmt_yuan(cost)}，净 {fmt_yuan(net)}"
                if parties.receiver_id is not None
                else "；未登记接待人，不扣接待人成本"
            )
            add_entry(
                order,
                parties.follower_id,
                parties.follower_name,
                "follower",
                net,
                follower_rate_label,
                note,
            )
        if parties.receiver_id is not None:
            cost = to_cents(rule.receptionist_amount)
            add_entry(
                order,
                parties.receiver_id,
                parties.receiver_name,
                "receptionist",
                cost,
                f"定额 {fmt_yuan(cost)} / 单",
                f"订单已登记接待人，每单定额 {fmt_yuan(cost)}，由跟单佣金中扣除并转入",
            )

    # 销售目标：按月合计权重确定档位，再按权重最大余数分摊到订单
    for _key, group in sales_groups.items():
        rule: PerformanceRuleVersion = group["rule"]
        total_weight = group["total_weight"]
        base_alloc = half_up_div(total_weight, 10000)
        tiers = tier_by_rule[rule.id]
        tier = _sales_tier(tiers, total_weight) if tiers else None
        tier_rate = None
        point_label = "—"
        if tier is not None:
            _, rate_m = tier
            tier_dec = (Decimal(rate_m) / Decimal("1000000")).quantize(Decimal("0.01"))
            tier_rate = tier_dec
            point_label = f"万{rate_text(tier_dec)}"
            target_total = half_up_div(total_weight * rate_m, 100_000_000_000_000)
            allocations = allocate(target_total, [it["weight"] for it in group["items"]])
            for it, alloc in zip(group["items"], allocations, strict=True):
                order = it["order"]
                note = (
                    f"签单月个人分摊签单金额 {fmt_wan(base_alloc)}，"
                    f"按全额跳档命中 {point_label}；本单贡献 {fmt_pct_bp(it['bp'])}，"
                    f"本单应结 {fmt_yuan(alloc)}"
                )
                add_entry(
                    order,
                    group["person_id"],
                    group["person_name"],
                    "sales",
                    alloc,
                    point_label,
                    note,
                    base_alloc,
                )
        sales_infos.append(
            SalesMonthInfo(
                month=group["month"],
                person_id=group["person_id"],
                person_name=group["person_name"],
                base_cents=base_alloc,
                tier_rate=tier_rate,
                point_label=point_label,
                point_note="签单月累计 · 全额跳档" if tier is not None else "未配置销售阶梯",
            )
        )

    for month in months:
        rule = rule_by_month.get(month)
        assignment = managers.get(month)
        if rule is None or assignment is None:
            continue
        company_base = company_base_by_month.get(month, 0)
        total = half_up_div(company_base * rate_micro(rule.manager_rate), 10_000_000_000)
        active = [
            o for o in active_orders if o.sign_date is not None and month_key(o.sign_date) == month
        ]
        weights = [to_cents(o.commercial_loan_amount) for o in active]
        allocs = allocate(total, weights)
        for order, alloc in zip(active, allocs, strict=True):
            add_entry(
                order,
                assignment.manager_user_id,
                assignment.manager_name,
                "manager",
                alloc,
                f"万{rate_text(rule.manager_rate)}（全公司）",
                (
                    f"全公司签单月总金额 {fmt_wan(company_base)} × "
                    f"万{rate_text(rule.manager_rate)} = "
                    f"{fmt_yuan(total)}；本单按签单金额占比分摊 {fmt_yuan(alloc)}"
                ),
                base_company=company_base,
            )

    # 回款（对公积分结清）事实
    def batch_for(
        calc: ComputedOrder | None, order: MortgageOrder
    ) -> tuple[FinanceReceivableSettlement | None, FinanceReceipt | None, str | None]:
        finance_id = calc.finance.id if calc is not None else finance_id_by_order.get(order.id)
        if finance_id is None:
            return None, None, None
        row = public_by_finance.get(finance_id)
        if row is None:
            return None, None, None
        receipt = receipt_by_id.get(row.receipt_id)
        if receipt is None:
            return row, None, None
        return row, receipt, batch_key_for_receipt(receipt)

    eligibility: dict[int, bool] = {}
    status_base: dict[int, tuple[str, str, str]] = {}
    public_settled_by_order: dict[int, bool] = {}
    has_public_by_order: dict[int, bool] = {}
    batchinfo: dict[int, tuple[str, str, date, str]] = {}
    # 批信息 per order (key,no,date,bank)
    for order in orders:
        assert order.sign_date is not None
        month = month_key(order.sign_date)
        rule = rule_by_month.get(month)
        calc = computed.get(order.id)
        has_pub = False
        pub_settled = False
        if calc is not None:
            pub_item = next(
                (i for i in calc.receivables if i.key == "company_pub" and i.total > 0), None
            )
            has_pub = pub_item is not None
            pub_settled = has_pub and pub_item is not None and pub_item.settled
        public_settled_by_order[order.id] = pub_settled
        has_public_by_order[order.id] = has_pub
        row, receipt, batch_key = batch_for(calc, order)
        if row is not None and receipt is not None and batch_key is not None:
            bank = _bank_label(calc, order)
            if receipt.import_batch_id is not None:
                imp = import_batch_by_id.get(receipt.import_batch_id)
                no = imp.batch_no if imp is not None else f"IMP-{receipt.import_batch_id}"
            else:
                no = receipt.receipt_no
            batchinfo[order.id] = (batch_key, no, receipt.received_date, bank)

        if order.stage == "cancelled":
            eligibility[order.id] = False
            status_base[order.id] = ("cancelled", "已取消", "grey")
            continue
        if rule is None:
            eligibility[order.id] = False
            status_base[order.id] = ("missing_rule", "缺少规则", "amber")
            continue
        if order.commercial_loan_amount is None or order.commercial_loan_amount < 0:
            eligibility[order.id] = False
            status_base[order.id] = ("no_amount", "无可结额", "grey")
            continue
        if calc is None:
            eligibility[order.id] = False
            status_base[order.id] = ("awaiting_confirm", "待业务确认", "amber")
            continue
        if not has_pub:
            eligibility[order.id] = False
            status_base[order.id] = ("missing_public_item", "无对公积分项", "grey")
            continue
        if calc.finance.commission_locked:
            eligibility[order.id] = False
            status_base[order.id] = ("awaiting_confirm", "待业务确认", "amber")
            continue
        if calc.finance.status != "disbursed":
            eligibility[order.id] = False
            status_base[order.id] = ("awaiting_receipt", "待对公结算", "amber")
            continue
        if not pub_settled:
            eligibility[order.id] = False
            status_base[order.id] = ("awaiting_receipt", "待对公结算", "amber")
            continue
        eligibility[order.id] = True
        status_base[order.id] = ("eligible", "", "")

    # 应用到目标，并补 ghost（已结算但目标已不存在）
    for key, entry in entries_by_key.items():
        rows = ledger_by_key.get(key, [])
        recognized = sum(to_cents(r.delta_amount) for r in rows)
        original = sum(to_cents(r.delta_amount) for r in rows if r.kind == "new")
        adjustment = sum(to_cents(r.delta_amount) for r in rows if r.kind == "adjust")
        first = next((r for r in rows if r.kind == "new"), rows[0] if rows else None)
        entry.touched = bool(rows)
        entry.recognized_cents = recognized
        entry.original_settled_cents = original
        entry.adjustment_cents = adjustment
        entry.original_rate_label = first.rate_label if first is not None else None
        order = order_by_id.get(entry.order_id)
        entry.eligible_cents = (
            entry.target_cents if order is not None and eligibility.get(entry.order_id) else 0
        )
        entry.pending_cents = entry.eligible_cents - recognized

    for key, rows in ledger_by_key.items():
        if key in entries_by_key:
            continue
        first = next((r for r in rows if r.kind == "new"), rows[0])
        order = order_by_id.get(first.order_id)
        if order is None:
            continue
        recognized = sum(to_cents(r.delta_amount) for r in rows)
        original = sum(to_cents(r.delta_amount) for r in rows if r.kind == "new")
        adjustment = sum(to_cents(r.delta_amount) for r in rows if r.kind == "adjust")
        rate_label = "—"
        entries_by_key[key] = Entry(
            key=key,
            order_id=first.order_id,
            month=month_key(first.sign_month),
            person_id=first.person_id,
            person_name=first.person_name,
            role=first.role,
            target_cents=0,
            eligible_cents=0,
            recognized_cents=recognized,
            pending_cents=-recognized,
            original_settled_cents=original,
            adjustment_cents=adjustment,
            original_rate_label=first.rate_label,
            rate_label=rate_label,
            note="订单已取消或资格撤回，原签单月点数重算；原结算保留，差额冲回",
            ghost=True,
            touched=True,
        )

    entries = sorted(
        entries_by_key.values(),
        key=lambda e: (e.month, ROLE_ORDER.get(e.role, 9), e.person_id, e.order_id, e.key),
    )
    entries_by_order: dict[int, list[Entry]] = {}
    for entry in entries:
        entries_by_order.setdefault(entry.order_id, []).append(entry)
        orig = entry.original_rate_label
        if entry.role == "sales" and orig and (entry.ghost or orig != entry.rate_label):
            entry.point_changed = True
        if entry.role == "sales" and entry.point_changed:
            entry.point_display = f"{orig} → {'已取消' if entry.ghost else entry.rate_label}"
        elif entry.ghost:
            entry.point_display = orig or "—"
        else:
            entry.point_display = entry.rate_label

    order_results: list[OrderResult] = []
    for order in orders:
        assert order.sign_date is not None
        month = month_key(order.sign_date)
        es = entries_by_order.get(order.id, [])
        target_sum = sum(e.target_cents for e in es)
        eligible_sum = sum(e.eligible_cents for e in es)
        recognized_sum = sum(e.recognized_cents for e in es)
        pending_sum = sum(e.pending_cents for e in es)
        adjustment_sum = sum(e.adjustment_cents for e in es)
        base = status_base[order.id]
        code, label, tone = base
        touched = any(e.touched for e in es)
        if eligibility.get(order.id):
            if pending_sum > 0:
                code, label, tone = (
                    "pending_supplement" if touched else "pending_settlement",
                    "待补结" if touched else "待结算",
                    "red",
                )
            elif pending_sum < 0:
                code, label, tone = "pending_clawback", "待扣回", "amber"
            elif recognized_sum != 0:
                if adjustment_sum != 0:
                    code, label, tone = "adjusted", "有调整", "amber"
                else:
                    code, label, tone = "settled", "已结算", "green"
            elif target_sum > 0:
                code, label, tone = "pending_settlement", "待结算", "red"
            else:
                code, label, tone = "no_amount", "无可结额", "grey"
        info = batchinfo.get(order.id)
        sign_cents = (
            to_cents(order.commercial_loan_amount)
            if order.commercial_loan_amount is not None
            else 0
        )
        order_results.append(
            OrderResult(
                order=order,
                month=month,
                sign_cents=sign_cents,
                eligible=bool(eligibility.get(order.id)),
                has_public_item=has_public_by_order.get(order.id, False),
                public_settled=public_settled_by_order.get(order.id, False),
                status_code=code,
                status_label=label,
                status_tone=tone,
                entries=es,
                target_cents=target_sum,
                eligible_cents=eligible_sum,
                recognized_cents=recognized_sum,
                pending_cents=pending_sum,
                adjustment_cents=adjustment_sum,
                locked=order.id in locks or touched,
                batch_key=info[0] if info else None,
                batch_no=info[1] if info else None,
                batch_date=info[2] if info else None,
                bank_label=info[3] if info else None,
            )
        )

    return Derived(
        rules=rules,
        start_month=start,
        orders=orders,
        active_orders=active_orders,
        months=months,
        computed=computed,
        ledger=ledger,
        ledger_by_key=ledger_by_key,
        entries=entries,
        entries_by_key=entries_by_key,
        entries_by_order=entries_by_order,
        sales_infos=sorted(sales_infos, key=lambda s: (s.month, s.person_id)),
        order_results=order_results,
        order_by_id=order_by_id,
        order_results_by_id={r.order.id: r for r in order_results},
        accounts=accounts,
        locks=locks,
        managers=managers,
        batches=batches,
        payouts=payouts,
        public_by_finance=public_by_finance,
        receipt_by_id=receipt_by_id,
        import_batch_by_id=import_batch_by_id,
    )
