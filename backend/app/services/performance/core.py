"""绩效佣金计算模块的兼容导出（纯函数/模型在 model，派生在 derive，视图辅助在 views）。"""

# ruff: noqa: F401, F403
from app.services.performance.derive import *
from app.services.performance.model import *
from app.services.performance.model import _applicable_rule, _parties, _rule_tiers, _sales_tier
from app.services.performance.views import *
