"""合作银行域公共规则：机构/银行存在性、电话规范化、政策状态与响应映射。"""

import re
from collections.abc import Iterable
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.db_ids import is_valid_db_id
from app.core.errors import AppError
from app.models.bank import Bank, BankBranch, BankPolicyRateTier, BankPolicyVersion
from app.models.user import User
from app.schemas.bank import (
    PolicyRateTier,
    PolicyRateTierRequest,
    PolicySummary,
    PolicyVersionResponse,
)
from app.services.auth import CurrentUser

SHANGHAI = ZoneInfo("Asia/Shanghai")

ERR_BANK_NOT_FOUND = "合作银行不存在"
ERR_BRANCH_NOT_FOUND = "银行机构不存在"
ERR_OFFICER_NOT_FOUND = "信贷员不存在"
ERR_BRANCH_DUPLICATE = "该银行下已存在同名机构"
ERR_POLICY_CONFLICT = "政策已被他人更新，请刷新后重试"
ERR_PHONE_DUPLICATE = "该机构下已存在相同手机号"
ERR_POLICY_DATE_ORDER = "生效日期必须晚于现行版本起始日"
ERR_POLICY_BEFORE_BRANCH = "生效日期不能早于机构建档日"
ERR_POLICY_EMPTY = "请至少填写一项返点或政策"
ERR_POLICY_RATE = "返点需在 0–30‰ 之间且最多 1 位小数"
ERR_POLICY_TIER_MODE = "返点档位与版本返点不能同时填写，且每档至少一项返点"
ERR_POLICY_STAGE = "阶段政策需同时填写方式与数值"
ERR_POLICY_SPECIAL = "特别政策需同时填写方式与数值"
ERR_AMOUNT_INVALID = "按揭金额不能为负，且最多 2 位小数"
ERR_PHONE_INVALID = "请输入有效的联系电话"
ERR_BRANCH_DISABLED = "该机构已停用，不能新增信贷员"
ERR_LEAVE_FUTURE = "离职日期不能晚于今天"

RATE_MAX = Decimal("30")
RATE_STEP = Decimal("0.1")
MAX_RATE_TIERS = 20
AMOUNT_MAX = Decimal("999999999999.99")
POLICY_AMOUNT_MAX = Decimal("1000000000")

_MOBILE_RE = re.compile(r"^1[3-9]\d{9}$")
_AREA_RE = re.compile(r"^0\d{2,3}$")
_NUMBER_RE = re.compile(r"^\d{7,8}$")
_EXT_RE = re.compile(r"^\d{1,6}$")
_FULLWIDTH = str.maketrans("０１２３４５６７８９", "0123456789")


def today_shanghai() -> date:
    return datetime.now(SHANGHAI).date()


def bank_or_404(db: Session, bank_id: int) -> Bank:
    # 越界 int4 的路径/引用 ID 不可能命中，按不存在返回 404，避免绑定溢出 500。
    bank = db.get(Bank, bank_id) if is_valid_db_id(bank_id) else None
    if bank is None:
        raise AppError(ERR_BANK_NOT_FOUND, code=40410, status_code=404)
    return bank


def branch_or_404(db: Session, branch_id: int) -> BankBranch:
    branch = db.get(BankBranch, branch_id) if is_valid_db_id(branch_id) else None
    if branch is None:
        raise AppError(ERR_BRANCH_NOT_FOUND, code=40411, status_code=404)
    return branch


def normalize_phone(raw: str) -> str:
    """手机落库去空格并转半角；座机统一为 `区号-号码[-分机]`。"""
    compact = re.sub(r"\s+", "", raw.translate(_FULLWIDTH))
    if _MOBILE_RE.fullmatch(compact):
        return compact

    parts = compact.split("-")
    if len(parts) == 1:
        digits = parts[0]
        area_length = 3 if digits.startswith(("010", "02")) else 4
        parts = [digits[:area_length], digits[area_length:]]
    if len(parts) not in (2, 3):
        raise AppError(
            ERR_PHONE_INVALID,
            code=42215,
            status_code=422,
            field_errors={"phone": ERR_PHONE_INVALID},
        )

    area, number = parts[0], parts[1]
    extension = parts[2] if len(parts) == 3 else ""
    if not _AREA_RE.fullmatch(area) or not _NUMBER_RE.fullmatch(number):
        raise AppError(
            ERR_PHONE_INVALID,
            code=42215,
            status_code=422,
            field_errors={"phone": ERR_PHONE_INVALID},
        )
    if extension and not _EXT_RE.fullmatch(extension):
        raise AppError(
            ERR_PHONE_INVALID,
            code=42215,
            status_code=422,
            field_errors={"phone": ERR_PHONE_INVALID},
        )
    return f"{area}-{number}" + (f"-{extension}" if extension else "")


def validate_rates(*rates: Decimal | None) -> None:
    for rate in rates:
        if rate is None:
            continue
        if not rate.is_finite() or rate <= 0 or rate > RATE_MAX:
            raise AppError(
                ERR_POLICY_RATE,
                code=42214,
                status_code=422,
                field_errors={"rates": ERR_POLICY_RATE},
            )
        exponent = rate.normalize().as_tuple().exponent
        if not isinstance(exponent, int) or exponent < -1:
            raise AppError(
                ERR_POLICY_RATE,
                code=42214,
                status_code=422,
                field_errors={"rates": ERR_POLICY_RATE},
            )


def _validate_policy_value(label: str, mode: str | None, value: Decimal | None) -> None:
    """阶段/特别政策：方式与数值必须同进同退，按方式校验数值范围。"""
    field = "stage_value" if label.startswith("阶段") else "special_value"

    def fail(message: str) -> None:
        raise AppError(message, code=42213, status_code=422, field_errors={field: message})

    if mode is None and value is None:
        return
    if mode is None or value is None:
        fail(f"{label}需同时填写方式与数值")
    if not value.is_finite() or value <= 0:
        fail(f"{label}数值需大于 0")
    exponent = value.normalize().as_tuple().exponent
    decimals = 1 if mode == "ratio" else 2
    if not isinstance(exponent, int) or exponent < -decimals:
        fail(f"{label}最多 {decimals} 位小数")
    if mode == "ratio" and value > RATE_MAX:
        fail(f"{label}比例需在 0–30‰ 之间")
    if mode == "amount" and value > POLICY_AMOUNT_MAX:
        fail(f"{label}金额需在 0–10 亿元之间")


def validate_policy_terms(
    flat_rates: tuple[Decimal | None, ...],
    stage_mode: str | None,
    stage_value: Decimal | None,
    special_mode: str | None,
    special_value: Decimal | None,
    *,
    require_any: bool,
) -> None:
    """校验 5 个返点与阶段/特别政策；档位模式下 require_any=False（平铺返点已被拒）。"""
    _validate_policy_value("阶段政策", stage_mode, stage_value)
    _validate_policy_value("特别政策", special_mode, special_value)
    if (
        require_any
        and all(rate is None for rate in flat_rates)
        and stage_mode is None
        and special_mode is None
    ):
        raise AppError(
            ERR_POLICY_EMPTY, code=42213, status_code=422, field_errors={"rates": ERR_POLICY_EMPTY}
        )
    validate_rates(*flat_rates)


def validate_min_amount(amount: Decimal) -> None:
    if not amount.is_finite() or amount < 0 or amount > AMOUNT_MAX:
        raise AppError(
            ERR_AMOUNT_INVALID,
            code=42222,
            status_code=422,
            field_errors={"min_amount": ERR_AMOUNT_INVALID},
        )
    exponent = amount.normalize().as_tuple().exponent
    if not isinstance(exponent, int) or exponent < -2:
        raise AppError(
            ERR_AMOUNT_INVALID,
            code=42222,
            status_code=422,
            field_errors={"min_amount": ERR_AMOUNT_INVALID},
        )


def validate_rate_tiers(
    tiers: list[PolicyRateTierRequest] | None, flat_rates: tuple[Decimal | None, ...]
) -> list[PolicyRateTierRequest]:
    """档位模式下版本级返点必须为空；每档至少一项、金额严格递增；返回按金额升序的档位。"""
    if not tiers:
        return []
    if len(tiers) > MAX_RATE_TIERS or any(rate is not None for rate in flat_rates):
        raise AppError(
            ERR_POLICY_TIER_MODE,
            code=42220,
            status_code=422,
            field_errors={"tiers": ERR_POLICY_TIER_MODE},
        )
    ordered = sorted(tiers, key=lambda tier: tier.min_amount)
    previous: Decimal | None = None
    for tier in ordered:
        validate_min_amount(tier.min_amount)
        if (
            tier.pub_rate is None
            and tier.pri_rate is None
            and tier.company_pub_rate is None
            and tier.company_pri_rate is None
            and tier.company_sub_rate is None
        ):
            raise AppError(
                ERR_POLICY_TIER_MODE,
                code=42220,
                status_code=422,
                field_errors={"tiers": ERR_POLICY_TIER_MODE},
            )
        validate_rates(
            tier.pub_rate,
            tier.pri_rate,
            tier.company_pub_rate,
            tier.company_pri_rate,
            tier.company_sub_rate,
        )
        if previous is not None and tier.min_amount <= previous:
            raise AppError(
                ERR_POLICY_TIER_MODE,
                code=42220,
                status_code=422,
                field_errors={"tiers": ERR_POLICY_TIER_MODE},
            )
        previous = tier.min_amount
    return ordered


def rate_tier_response(tier: BankPolicyRateTier) -> PolicyRateTier:
    return PolicyRateTier(
        id=tier.id,
        min_amount=tier.min_amount,
        pub_rate=tier.pub_rate,
        pri_rate=tier.pri_rate,
        company_pub_rate=tier.company_pub_rate,
        company_pri_rate=tier.company_pri_rate,
        company_sub_rate=tier.company_sub_rate,
    )


def load_rate_tiers(db: Session, version_ids: Iterable[int]) -> dict[int, list[BankPolicyRateTier]]:
    """批量取档位，避免名册/版本列表 N+1；返回 {version_id: [tier, ...]}。"""
    ids = list(version_ids)
    if not ids:
        return {}
    rows = db.scalars(
        select(BankPolicyRateTier)
        .where(BankPolicyRateTier.policy_version_id.in_(ids))
        .order_by(BankPolicyRateTier.policy_version_id, BankPolicyRateTier.min_amount)
    ).all()
    grouped: dict[int, list[BankPolicyRateTier]] = {}
    for row in rows:
        grouped.setdefault(row.policy_version_id, []).append(row)
    return grouped


def trimmed_or_none(value: str | None) -> str | None:
    if value is None:
        return None
    trimmed = value.strip()
    return trimmed or None


def policy_status(version: BankPolicyVersion, today: date | None = None) -> str:
    current_day = today or today_shanghai()
    if version.effective_from > current_day:
        return "pending"
    if version.effective_to is not None and version.effective_to < current_day:
        return "stopped"
    return "effective"


def policy_response(
    version: BankPolicyVersion,
    today: date | None = None,
    tiers: list[BankPolicyRateTier] | None = None,
) -> PolicyVersionResponse:
    return PolicyVersionResponse(
        id=version.id,
        branch_id=version.branch_id,
        version_no=version.version_no,
        pub_rate=version.pub_rate,
        pri_rate=version.pri_rate,
        company_pub_rate=version.company_pub_rate,
        company_pri_rate=version.company_pri_rate,
        company_sub_rate=version.company_sub_rate,
        rate_tiers=[rate_tier_response(tier) for tier in tiers] if tiers else None,
        stage_mode=version.stage_mode,
        stage_value=version.stage_value,
        stage_note=version.stage_note,
        special_mode=version.special_mode,
        special_value=version.special_value,
        special_note=version.special_note,
        effective_from=version.effective_from,
        effective_to=version.effective_to,
        is_current=version.is_current,
        status=policy_status(version, today),
        order_signed_count=None,
        change_note=version.change_note,
        published_by=version.published_by,
        published_by_name=version.published_by_name,
        published_at=version.published_at,
    )


def policy_summary(
    version: BankPolicyVersion,
    today: date | None = None,
    tiers: list[BankPolicyRateTier] | None = None,
) -> PolicySummary:
    return PolicySummary(
        id=version.id,
        version_no=version.version_no,
        pub_rate=version.pub_rate,
        pri_rate=version.pri_rate,
        company_pub_rate=version.company_pub_rate,
        company_pri_rate=version.company_pri_rate,
        company_sub_rate=version.company_sub_rate,
        rate_tiers=[rate_tier_response(tier) for tier in tiers] if tiers else None,
        stage_mode=version.stage_mode,
        stage_value=version.stage_value,
        stage_note=version.stage_note,
        special_mode=version.special_mode,
        special_value=version.special_value,
        special_note=version.special_note,
        effective_from=version.effective_from,
        effective_to=version.effective_to,
        is_current=version.is_current,
        status=policy_status(version, today),
    )


def current_policy(
    db: Session, branch_id: int, on_date: date | None = None
) -> BankPolicyVersion | None:
    """取指定日期实际生效的版本；未来版本 is_current=True 但不算现行。"""
    day = on_date or today_shanghai()
    return db.scalar(
        select(BankPolicyVersion)
        .where(
            BankPolicyVersion.branch_id == branch_id,
            BankPolicyVersion.effective_from <= day,
            or_(
                BankPolicyVersion.effective_to.is_(None),
                BankPolicyVersion.effective_to >= day,
            ),
        )
        .order_by(BankPolicyVersion.effective_from.desc())
        .limit(1)
    )


def actor(db: Session, current: CurrentUser) -> User | None:
    return db.get(User, current.id)
