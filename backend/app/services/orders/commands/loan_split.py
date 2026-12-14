"""贷款金额拆分：报单/派单/签单/审批/放款共用一套口径。"""

from decimal import Decimal

from app.core.errors import AppError


def resolve_loan_split(
    loan_method: str | None,
    loan_amount: Decimal | None,
    commercial_amount: Decimal | None,
    fund_amount: Decimal | None,
    *,
    require_combo_split: bool,
) -> tuple[Decimal | None, Decimal | None, Decimal | None]:
    """贷款拆分：返回（总额、商贷、公积金）。

    组合贷沿用原有必填校验；纯商贷/纯公积金未传拆分时按贷款方式用总额补全，
    保证报单/签单/审批/放款全链路拆分口径一致。金额为空时不生成 0/0 拆分。
    """
    if loan_method in ("商贷", "公积金"):
        # 030：纯贷金额选填，显式 0 与未传等价（前端清空金额时会提交 0.00），
        # 否则纯公积金留空会被下方 total<=0 误判为「贷款金额必须大于 0」。
        if commercial_amount == 0:
            commercial_amount = None
        if fund_amount == 0:
            fund_amount = None
        # 纯贷未填金额且未传拆分时保持“金额选填”的旧行为，不把空金额写成 0/0。
        if (
            commercial_amount is None
            and fund_amount is None
            and (loan_amount is None or loan_amount <= 0)
        ):
            return loan_amount, None, None
        is_commercial = loan_method == "商贷"
        if is_commercial and fund_amount is not None and fund_amount > 0:
            raise AppError(
                "纯商贷公积金金额必须为 0",
                code=42234,
                status_code=422,
                field_errors={"fund_loan_amount": "纯商贷公积金金额必须为 0"},
            )
        if not is_commercial and commercial_amount is not None and commercial_amount > 0:
            raise AppError(
                "纯公积金商贷金额必须为 0",
                code=42234,
                status_code=422,
                field_errors={"commercial_loan_amount": "纯公积金商贷金额必须为 0"},
            )
        if is_commercial:
            commercial = commercial_amount if commercial_amount is not None else loan_amount
            fund = Decimal("0")
            total = commercial
        else:
            commercial = Decimal("0")
            fund = fund_amount if fund_amount is not None else loan_amount
            total = fund
        if total is None:
            return loan_amount, None, None
        if total <= 0:
            raise AppError(
                "贷款金额必须大于 0",
                code=42234,
                status_code=422,
                field_errors={"loan_amount": "贷款金额必须大于 0"},
            )
        return total, commercial, fund

    if commercial_amount is None and fund_amount is None:
        if require_combo_split and loan_method == "组合贷":
            raise AppError(
                "组合贷需分别填写商贷和公积金金额",
                code=42234,
                status_code=422,
                field_errors={
                    "commercial_loan_amount": "组合贷需填写商贷金额",
                    "fund_loan_amount": "组合贷需填写公积金金额",
                },
            )
        return loan_amount, None, None
    if loan_method is None:
        raise AppError(
            "请选择贷款方式",
            code=42234,
            status_code=422,
            field_errors={"loan_method": "填写拆分金额前请选择贷款方式"},
        )
    commercial = commercial_amount or Decimal("0")
    fund = fund_amount or Decimal("0")
    if loan_method == "组合贷" and (commercial <= 0 or fund <= 0):
        raise AppError(
            "组合贷商贷和公积金金额均须大于 0",
            code=42234,
            status_code=422,
            field_errors={
                "commercial_loan_amount": "组合贷商贷金额须大于 0",
                "fund_loan_amount": "组合贷公积金金额须大于 0",
            },
        )
    total = commercial + fund
    if total <= 0:
        raise AppError(
            "贷款金额必须大于 0",
            code=42234,
            status_code=422,
            field_errors={"loan_amount": "贷款金额必须大于 0"},
        )
    return total, commercial, fund
