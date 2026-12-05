"""合作银行模块演示数据（spec 002 §10）与幂等写入逻辑。

演示数据优先级：以 spec §10.1–10.3 为准；`banks.name` 用画板展示名，
机构全称放 `bank_branches.full_name`。CLI 与测试共用本模块。
"""

from datetime import datetime

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import Bank, BankBranch, BankPolicyVersion, LoanOfficer
from scripts.bank_demo_officers import OFFICERS
from scripts.bank_demo_policies import POLICIES
from scripts.bank_demo_types import SHANGHAI, BankSeed, BranchSeed, _dt

BANKS: tuple[BankSeed, ...] = (
    BankSeed(
        "兴业", "兴业银行", "active", "零售按揭重点合作行", _dt(2025, 1, 8), _dt(2026, 11, 20)
    ),
    BankSeed(
        "中信", "中信银行", "active", "总行级合作", _dt(2025, 1, 8), _dt(2026, 11, 27, 16, 40)
    ),
    BankSeed(
        "农商", "上海农商银行", "active", "本地网点覆盖广", _dt(2025, 1, 8), _dt(2026, 11, 18)
    ),
    BankSeed("邮储", "邮储银行", "active", "分行营业部合作", _dt(2025, 1, 8), _dt(2026, 11, 12)),
    BankSeed("中行", "中国银行", "active", "黄浦区按揭合作", _dt(2025, 1, 8), _dt(2026, 11, 8)),
    BankSeed("建行", "建设银行", "active", "杨浦区按揭合作", _dt(2025, 1, 8), _dt(2026, 10, 30)),
    BankSeed("农行", "农业银行", "active", "徐汇区按揭合作", _dt(2025, 1, 8), _dt(2026, 10, 22)),
    BankSeed("工行", "工商银行", "active", "黄浦区按揭合作", _dt(2025, 1, 8), _dt(2026, 10, 15)),
    BankSeed("光大", "光大银行", "active", "宝山区按揭合作", _dt(2025, 1, 8), _dt(2026, 10, 9)),
)


BRANCHES: tuple[BranchSeed, ...] = (
    BranchSeed(
        "兴业",
        "静安",
        "兴业银行股份有限公司上海静安支行",
        "branch",
        "上海",
        "静安区",
        "静安区南京西路1266号",
        "021-00000001",
        "零售信贷部",
        "沈律",
        "active",
        1,
        _dt(2025, 9, 1),
        "林晚晴",
        _dt(2026, 11, 20),
    ),
    BranchSeed(
        "中信",
        "总行",
        "中信银行股份有限公司",
        "headquarters",
        "上海",
        "黄浦区",
        "中山东一路 12 号 3 层",
        "021-00000002",
        "零售信贷部",
        "王敏",
        "active",
        2,
        _dt(2025, 3, 18),
        "林晚晴",
        _dt(2026, 11, 27, 16, 40),
    ),
    BranchSeed(
        "农商",
        "总营",
        "上海农村商业银行股份有限公司总行营业部",
        "headquarters",
        "上海",
        "浦东新区",
        "浦东新区世纪大道1500号",
        "021-00000003",
        "普惠金融部",
        "王珂",
        "active",
        3,
        _dt(2025, 6, 1),
        "林晚晴",
        _dt(2026, 11, 18),
    ),
    BranchSeed(
        "邮储",
        "分营",
        "中国邮政储蓄银行上海分行营业部",
        "branch",
        "上海",
        "浦东新区",
        "浦东新区陆家嘴环路1088号",
        "021-00000004",
        "零售信贷部",
        "韩笑",
        "active",
        4,
        _dt(2025, 6, 1),
        "林晚晴",
        _dt(2026, 11, 12),
    ),
    BranchSeed(
        "中行",
        "黄浦",
        "中国银行股份有限公司上海市黄浦支行",
        "branch",
        "上海",
        "黄浦区",
        "黄浦区南京东路300号",
        "021-00000005",
        "个人金融部",
        "徐蕾",
        "active",
        5,
        _dt(2025, 5, 1),
        "林晚晴",
        _dt(2026, 11, 8),
    ),
    BranchSeed(
        "建行",
        "杨浦",
        "中国建设银行股份有限公司上海杨浦支行",
        "branch",
        "上海",
        "杨浦区",
        "杨浦区四平路1398号",
        "021-00000006",
        "住房金融部",
        None,
        "active",
        6,
        _dt(2025, 5, 1),
        "林晚晴",
        _dt(2026, 10, 30),
    ),
    BranchSeed(
        "农行",
        "徐汇",
        "中国农业银行股份有限公司上海徐汇支行",
        "branch",
        "上海",
        "徐汇区",
        "徐汇区漕溪北路88号",
        "021-00000007",
        "个人信贷部",
        "郑凯",
        "active",
        7,
        _dt(2025, 5, 1),
        "林晚晴",
        _dt(2026, 10, 22),
    ),
    BranchSeed(
        "工行",
        "黄浦",
        "中国工商银行股份有限公司上海市黄浦支行",
        "branch",
        "上海",
        "黄浦区",
        "黄浦区中山东二路8号",
        "021-00000008",
        "个人信贷部",
        "汪琦",
        "active",
        8,
        _dt(2025, 5, 1),
        "林晚晴",
        _dt(2026, 10, 15),
    ),
    BranchSeed(
        "光大",
        "宝山",
        "中国光大银行股份有限公司上海宝山支行",
        "branch",
        "上海",
        "宝山区",
        "宝山区牡丹江路1288号",
        "021-00000009",
        "零售业务部",
        "陈晓",
        "active",
        9,
        _dt(2026, 9, 20),
        "林晚晴",
        _dt(2026, 10, 9),
    ),
)


def _field_values(seed: object) -> dict[str, object]:
    """转成模型字段；跳过自然键与审计时间字段。"""
    values = dict(seed.__dict__)  # frozen dataclass
    for key in ("bank_short_name", "branch_name", "created_at", "updated_at"):
        values.pop(key, None)
    return values


def _upsert(
    db: Session,
    model: type[object],
    key: dict[str, object],
    values: dict[str, object],
    created_at: datetime,
    updated_at: datetime,
) -> bool:
    obj = db.scalar(select(model).filter_by(**key))
    if obj is None:
        data = {**key, **values, "created_at": created_at, "updated_at": updated_at}
        db.add(model(**data))
        db.flush()
        return True
    changed = False
    for field, value in values.items():
        if getattr(obj, field) != value:
            setattr(obj, field, value)
            changed = True
    if changed:
        obj.updated_at = datetime.now(SHANGHAI)
    return False


def reset_demo(db: Session) -> None:
    """只清本模块 5 张表，并重置自增（PostgreSQL）。"""
    db.execute(
        text(
            "TRUNCATE TABLE bank_policy_rate_tiers, loan_officers, "
            "bank_policy_versions, bank_branches, banks RESTART IDENTITY"
        )
    )
    db.commit()


def seed_demo(db: Session) -> dict[str, int]:
    """按自然键幂等 upsert，返回每类新建行数。"""
    created = {"banks": 0, "branches": 0, "policies": 0, "officers": 0}

    for seed in BANKS:
        if _upsert(
            db,
            Bank,
            {"short_name": seed.short_name},
            _field_values(seed),
            seed.created_at,
            seed.updated_at,
        ):
            created["banks"] += 1

    bank_ids = {bank.short_name: bank.id for bank in db.scalars(select(Bank)).all()}
    branch_ids: dict[tuple[str, str], int] = {}
    for seed in BRANCHES:
        bank_id = bank_ids[seed.bank_short_name]
        if _upsert(
            db,
            BankBranch,
            {"bank_id": bank_id, "name": seed.name},
            {**_field_values(seed), "bank_id": bank_id, "created_by": 1},
            seed.created_at,
            seed.updated_at,
        ):
            created["branches"] += 1
    for branch in db.scalars(select(BankBranch)).all():
        bank_short = next(short for short, bank_id in bank_ids.items() if bank_id == branch.bank_id)
        branch_ids[(bank_short, branch.name)] = branch.id

    for seed in POLICIES:
        branch_id = branch_ids[(seed.bank_short_name, seed.branch_name)]
        if _upsert(
            db,
            BankPolicyVersion,
            {"branch_id": branch_id, "version_no": seed.version_no},
            {**_field_values(seed), "branch_id": branch_id, "published_by": 1},
            seed.published_at,
            seed.published_at,
        ):
            created["policies"] += 1

    for seed in OFFICERS:
        branch_id = branch_ids[(seed.bank_short_name, seed.branch_name)]
        if _upsert(
            db,
            LoanOfficer,
            {"branch_id": branch_id, "phone": seed.phone},
            {**_field_values(seed), "branch_id": branch_id, "created_by": 1},
            seed.created_at,
            seed.updated_at,
        ):
            created["officers"] += 1

    db.commit()
    return created


def seed_counts(db: Session) -> dict[str, int]:
    return {
        "banks": len(db.scalars(select(Bank.id)).all()),
        "branches": len(db.scalars(select(BankBranch.id)).all()),
        "policies": len(db.scalars(select(BankPolicyVersion.id)).all()),
        "officers": len(db.scalars(select(LoanOfficer.id)).all()),
    }


__all__ = [
    "BANKS",
    "BRANCHES",
    "OFFICERS",
    "POLICIES",
    "SHANGHAI",
    "reset_demo",
    "seed_counts",
    "seed_demo",
]
