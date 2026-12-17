"""回款导入口径匹配与动态行状态（054 §3/§4.3/§4.2）。"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import BankBranch, FinanceOrder, FinanceReceipt, MortgageOrder
from app.models.finance_import import FinanceImportBatch, FinanceImportRow
from app.services.finance.calc import (
    ComputedOrder,
    ReceivableItemCalc,
    fmt_money,
)
from app.services.finance.common import (
    compute_pairs,
    load_all_computed,
    load_finance_data,
    load_pairs,
)
from app.services.finance.imports.common import DATA_ISSUE_LABELS, EXCEPTION_LABELS, caliber_label
from app.services.finance.imports.parsing import ParsedRow, normalize_text


@dataclass
class EvaluatedRow:
    row: FinanceImportRow
    calc: ComputedOrder | None
    item: ReceivableItemCalc | None
    status: str
    code: str | None = None
    label: str | None = None
    message: str | None = None
    can_manual_match: bool = False
    difference: Decimal | None = None
    receipt: FinanceReceipt | None = None


def load_active_calcs(
    db: Session, finance_ids: Iterable[int] | None = None
) -> dict[int, ComputedOrder]:
    """只读当前未取消财务订单的计算结果（含所有状态），复用 049 唯一计算真源。"""
    if finance_ids is None:
        _, calcs = load_all_computed(db, build_payable_items=False)
        return {calc.finance.id: calc for calc in calcs}
    ids = sorted(set(finance_ids))
    if not ids:
        return {}
    pairs = load_pairs(db, ids)
    if not pairs:
        return {}
    data = load_finance_data(
        db,
        [finance.id for finance, _ in pairs],
        orders=[order for _, order in pairs],
        include_receipts=True,
    )
    return {calc.finance.id: calc for calc in compute_pairs(pairs, data, build_payable_items=False)}


def calcs_for_locked_orders(
    db: Session,
    finance_by_id: dict[int, FinanceOrder],
    order_by_id: dict[int, MortgageOrder],
) -> dict[int, ComputedOrder]:
    """确认事务内按已加锁的 FinanceOrder/MortgageOrder 重算，使用同一计算真源。"""
    pairs = [
        (finance, order_by_id[finance.order_id])
        for finance in sorted(finance_by_id.values(), key=lambda item: item.id)
    ]
    if not pairs:
        return {}
    data = load_finance_data(
        db,
        [finance.id for finance, _ in pairs],
        orders=[order for _, order in pairs],
        include_receipts=True,
    )
    return {calc.finance.id: calc for calc in compute_pairs(pairs, data, build_payable_items=False)}


def assign_parsed_rows(db: Session, rows: list[ParsedRow]) -> None:
    """解析完成时的一次性匹配快照：唯一同机构同姓名订单自动绑定，多候选存候选 id。"""
    branches = list(db.scalars(select(BankBranch)))
    branches_by_name: dict[str, dict[int, BankBranch]] = defaultdict(dict)
    for branch in branches:
        for name in (branch.full_name, branch.name):
            normalized = normalize_text(name or "")
            if normalized:
                branches_by_name[normalized][branch.id] = branch
    candidate_map: dict[tuple[int, str], list[int]] = defaultdict(list)
    for calc in load_active_calcs(db).values():
        name = normalize_text(calc.order.customer_name or "")
        if calc.branch_id is not None and name:
            candidate_map[(calc.branch_id, name)].append(calc.finance.id)
    for ids in candidate_map.values():
        ids.sort()

    for row in rows:
        if row.data_issue_code is not None:
            continue
        if row.branch_name is None:
            row.match_issue_code = "branch_unresolved"
            continue
        normalized_branch = normalize_text(row.branch_name)
        matched_branches = branches_by_name.get(normalized_branch, {})
        if not matched_branches:
            row.match_issue_code = "branch_unresolved"
            continue
        if len(matched_branches) > 1:
            row.match_issue_code = "branch_ambiguous"
            continue
        branch_id = next(iter(matched_branches))
        candidates = candidate_map.get((branch_id, row.client_name or ""), [])
        if not candidates:
            row.match_issue_code = "no_candidate"
        elif len(candidates) > 1:
            row.match_issue_code = "multiple_candidates"
            row.candidate_order_ids = candidates
        else:
            row.finance_order_id = candidates[0]
            row.match_method = "auto"


def _exception(
    result: EvaluatedRow,
    code: str,
    message: str,
    *,
    editable: bool,
) -> EvaluatedRow:
    result.status = "exception"
    result.code = code
    result.label = EXCEPTION_LABELS.get(code, DATA_ISSUE_LABELS.get(code, code))
    result.message = message[:255]
    result.can_manual_match = editable and result.row.data_issue_code is None
    return result


def evaluate_rows(
    rows: list[FinanceImportRow],
    batch: FinanceImportBatch,
    calcs: dict[int, ComputedOrder],
    receipts_by_row: dict[int, FinanceReceipt],
    *,
    editable: bool,
) -> list[EvaluatedRow]:
    """按当前系统数据评估每行状态；不写库，查询/确认/汇总共用。"""
    evaluated: list[EvaluatedRow] = []
    caliber = batch.caliber
    caliber_name = caliber_label(caliber)
    for row in rows:
        receipt = receipts_by_row.get(row.id)
        calc = calcs.get(row.finance_order_id) if row.finance_order_id else None
        item = (
            next((candidate for candidate in calc.receivables if candidate.key == caliber), None)
            if calc is not None
            else None
        )
        result = EvaluatedRow(row=row, calc=calc, item=item, status="exception", receipt=receipt)
        if receipt is not None:
            result.status = "posted"
            result.label = None
            result.message = None
            evaluated.append(result)
            continue
        if batch.closed_at is not None:
            result.status = "voided"
            evaluated.append(result)
            continue
        if row.data_issue_code:
            _exception(
                result,
                row.data_issue_code,
                row.data_issue_message or "导入行数据格式不符合模板要求",
                editable=editable,
            )
            evaluated.append(result)
            continue
        if row.match_method != "manual" and row.duplicate_flag:
            _exception(
                result,
                "duplicate_in_batch",
                "本批存在五列完全相同的行，需人工匹配并填写原因。",
                editable=editable,
            )
            evaluated.append(result)
            continue
        if not row.finance_order_id:
            code = row.match_issue_code or "no_candidate"
            if code == "multiple_candidates":
                candidate_count = len(row.candidate_order_ids or [])
                message = (
                    f"同一“银行支行 + 主贷人名字”命中 {candidate_count} 张订单，系统不自动选择。"
                )
            elif code == "branch_ambiguous":
                message = "银行支行匹配到多个机构，系统不自动选择，请人工匹配并填写原因。"
            elif code == "branch_unresolved":
                message = "银行支行无法匹配到唯一机构，请人工匹配并填写原因。"
            else:
                message = "该支行下没有同名财务订单，需人工匹配或修正重传。"
            _exception(result, code, message, editable=editable)
            evaluated.append(result)
            continue
        if calc is None:
            _exception(
                result,
                "order_unavailable",
                "匹配的财务订单已失效，请刷新后重试或人工匹配其他订单。",
                editable=editable,
            )
        elif not calc.disbursed:
            _exception(
                result,
                "not_disbursed",
                "匹配订单尚未确认放款，暂不能核对入账，请人工匹配其他已放款订单或待放款后重试。",
                editable=editable,
            )
        elif item is None or item.outstanding <= 0:
            _exception(
                result,
                "no_outstanding",
                f"匹配订单在本批“{caliber_name}”口径下没有未结项。",
                editable=editable,
            )
        elif row.loan_amount != calc.base:
            _exception(
                result,
                "loan_amount_mismatch",
                f"模板商贷金额 {fmt_money(row.loan_amount or Decimal('0'))} 元与放款商贷额 "
                f"{fmt_money(calc.base)} 元不一致。",
                editable=editable,
            )
        elif row.settlement_amount != item.outstanding:
            difference = (row.settlement_amount or Decimal("0")) - item.outstanding
            result.difference = difference
            _exception(
                result,
                "settlement_amount_mismatch",
                f"本批{caliber_name}口径未结合计 {fmt_money(item.outstanding)} 积分，"
                f"导入结算金额 {fmt_money(row.settlement_amount or Decimal('0'))} 积分，"
                f"差额 {fmt_money(abs(difference))} 积分。",
                editable=editable,
            )
        else:
            result.status = "ready"
            result.difference = Decimal("0.00")
        evaluated.append(result)

    # 同一批内两行指向同一订单同一口径项：先标为异常，避免把必然失败的组合计入可确认。
    ready_groups: dict[tuple[int, str], list[EvaluatedRow]] = defaultdict(list)
    for result in evaluated:
        if result.status == "ready" and result.row.finance_order_id:
            ready_groups[(result.row.finance_order_id, batch.caliber)].append(result)
    for group in ready_groups.values():
        if len(group) > 1:
            for result in group:
                _exception(
                    result,
                    "same_item_conflict",
                    "同批存在另一行将结清同一订单的同一口径项，请人工匹配其他订单或修正后重新上传。",
                    editable=editable,
                )
    return evaluated
