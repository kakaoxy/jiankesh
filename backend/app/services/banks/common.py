"""合作银行域公共规则：机构/银行存在性、电话规范化、政策状态与响应映射。"""

import re
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.bank import Bank, BankBranch, BankPolicyVersion
from app.models.user import User
from app.schemas.bank import PolicySummary, PolicyVersionResponse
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
ERR_POLICY_EMPTY = "请至少填写一项返点或奖励"
ERR_POLICY_RATE = "返点需在 0–30‰ 之间且最多 1 位小数"
ERR_PHONE_INVALID = "请输入有效的联系电话"
ERR_BRANCH_DISABLED = "该机构已停用，不能新增信贷员"
ERR_LEAVE_FUTURE = "离职日期不能晚于今天"

RATE_MAX = Decimal("30")
RATE_STEP = Decimal("0.1")

_MOBILE_RE = re.compile(r"^1[3-9]\d{9}$")
_AREA_RE = re.compile(r"^0\d{2,3}$")
_NUMBER_RE = re.compile(r"^\d{7,8}$")
_EXT_RE = re.compile(r"^\d{1,6}$")
_FULLWIDTH = str.maketrans("０１２３４５６７８９", "0123456789")


def today_shanghai() -> date:
    return datetime.now(SHANGHAI).date()


def bank_or_404(db: Session, bank_id: int) -> Bank:
    bank = db.get(Bank, bank_id)
    if bank is None:
        raise AppError(ERR_BANK_NOT_FOUND, code=40410, status_code=404)
    return bank


def branch_or_404(db: Session, branch_id: int) -> BankBranch:
    branch = db.get(BankBranch, branch_id)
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
        raise AppError(ERR_PHONE_INVALID, code=42215, status_code=422)

    area, number = parts[0], parts[1]
    extension = parts[2] if len(parts) == 3 else ""
    if not _AREA_RE.fullmatch(area) or not _NUMBER_RE.fullmatch(number):
        raise AppError(ERR_PHONE_INVALID, code=42215, status_code=422)
    if extension and not _EXT_RE.fullmatch(extension):
        raise AppError(ERR_PHONE_INVALID, code=42215, status_code=422)
    return f"{area}-{number}" + (f"-{extension}" if extension else "")


def validate_rates(*rates: Decimal | None) -> None:
    for rate in rates:
        if rate is None:
            continue
        if not rate.is_finite() or rate <= 0 or rate > RATE_MAX:
            raise AppError(ERR_POLICY_RATE, code=42214, status_code=422)
        exponent = rate.normalize().as_tuple().exponent
        if not isinstance(exponent, int) or exponent < -1:
            raise AppError(ERR_POLICY_RATE, code=42214, status_code=422)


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


def policy_response(version: BankPolicyVersion, today: date | None = None) -> PolicyVersionResponse:
    return PolicyVersionResponse(
        id=version.id,
        branch_id=version.branch_id,
        version_no=version.version_no,
        pub_rate=version.pub_rate,
        pri_rate=version.pri_rate,
        sub_rate=version.sub_rate,
        stage_reward=version.stage_reward,
        stage_reward_note=version.stage_reward_note,
        opening_reward=version.opening_reward,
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


def policy_summary(version: BankPolicyVersion, today: date | None = None) -> PolicySummary:
    return PolicySummary(
        id=version.id,
        version_no=version.version_no,
        pub_rate=version.pub_rate,
        pri_rate=version.pri_rate,
        sub_rate=version.sub_rate,
        effective_from=version.effective_from,
        effective_to=version.effective_to,
        is_current=version.is_current,
        status=policy_status(version, today),
    )


def current_policy(db: Session, branch_id: int) -> BankPolicyVersion | None:
    return db.scalar(
        select(BankPolicyVersion).where(
            BankPolicyVersion.branch_id == branch_id,
            BankPolicyVersion.is_current.is_(True),
        )
    )


def actor(db: Session, current: CurrentUser) -> User | None:
    return db.get(User, current.id)
