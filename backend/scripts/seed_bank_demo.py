"""合作银行模块演示数据 seed（spec 002 §10）。

用法：
    uv run python scripts/seed_bank_demo.py
    uv run python scripts/seed_bank_demo.py --reset   # 仅清本模块 4 表
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.core.db import SessionLocal  # noqa: E402
from scripts.bank_demo_data import (  # noqa: E402
    reset_demo,
    seed_counts,
    seed_demo,
)

ALLOWED_ENVIRONMENTS = {"local", "development", "test"}


def main() -> int:
    if settings.environment not in ALLOWED_ENVIRONMENTS:
        print(f"拒绝执行：environment={settings.environment}，seed 只允许 local/development/test。")
        return 1

    parser = argparse.ArgumentParser(description="合作银行演示数据")
    parser.add_argument("--reset", action="store_true", help="先清空本模块 4 张表")
    args = parser.parse_args()

    with SessionLocal() as db:
        if args.reset:
            reset_demo(db)
            print("已清空 banks / bank_branches / bank_policy_versions / loan_officers")
        created = seed_demo(db)
        counts = seed_counts(db)
        print(
            "演示数据就绪："
            f"banks={counts['banks']} branches={counts['branches']} "
            f"policies={counts['policies']} officers={counts['officers']}；"
            f"本次新增 banks={created['banks']} branches={created['branches']} "
            f"policies={created['policies']} officers={created['officers']}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
