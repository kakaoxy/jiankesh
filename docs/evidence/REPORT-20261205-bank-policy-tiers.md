# 银行政策返点按揭金额跳点 验收报告

- 需求：`docs/To-do/002-合作银行模块.md` v0.3 返点档位迭代
- 代码基线：`3246238` + 本次工作区改动（未提交）
- 验收时间：2026-12-05 13:45–14:02
- 环境：本机开发栈（前端 `http://localhost:3000`、后端 `http://127.0.0.1:8000`、PostgreSQL `jiankesh-db-1` 5433），Playwright 1.65.2（用缓存 chromium-1223 可执行文件）
- 数据：演示库未重置；中信银行·总行保留验收发布的 V5（2026-12-05 起，两档），V4 于 2026-12-04 停止

## 结论

通过，无阻塞项。后端 207 passed（含新增 8 条档位用例）、ruff check/format 通过；前端 tsc 通过、`pnpm test` 14 passed、lint 0 error（5 条既有 warning）；迁移已到 head；真实 UI 完成分档发布并核对详情、矩阵、名册、历史与校验态。

## 覆盖矩阵

| 编号 | 结果 | 证据 / 说明 |
|------|------|-------------|
| B1 分档发布 | ✅ | UI 发布中信 V5，返回 201、`version_no=5`、`rate_tiers` 2 条；`tier-03/05/08` |
| B2 互斥与每档校验 | ✅ | 后端 42220 用例；UI 清空首档返点提交出现“每档至少填一项返点”（`tier-09`） |
| B3 金额边界解析 | ✅ | 999999→≥0 档 5/6/1；1000000→≥1000000 档 6/7/1；未传→`amount_required` |
| B4 金额非法值 | ✅ | `min_loan_amount=-1` → `{"code":42222,"message":"按揭金额不能为负，且最多 2 位小数"}` |
| B5 名册展示 | ✅ | 中信“分 2 档”徽标、三返点为各档最高；KPI 对公 4 家 6.5‰/对私 6 家 7.5‰（`tier-07`） |
| B6 详情与历史 | ✅ | hero 6.0/7.0/1.0 + “分 2 档最高”；V5 历史“分 2 档（≥0 万 / ≥100 万）”（`tier-04`） |
| B7 政策矩阵 | ✅ | 三返点行“按档位”，新增“返点档位 2 档 ≥0 万 / ≥100 万”，当前列“需填写按揭金额”（`tier-06`） |
| B8 平铺回归 | ✅ | 既有平铺用例全通过；抽屉平铺态截图 `tier-02` |
| B9 迁移 | ✅ | `alembic current` = `20261205_0009 (head)`，`upgrade head` 无待执行 |
| B10 审计/类型 | ✅ | 发布写 `bank.policy.update`，快照含 `rate_tiers`；生成类型含 `PolicyRateTier`/`PolicyRateTierRequest` |

## 命令与输出摘要

后端：

```text
cd backend && .venv/bin/pytest -q            → 207 passed
.venv/bin/ruff check .                        → All checks passed!
.venv/bin/ruff format --check .               → 118 files already formatted
.venv/bin/alembic current                     → 20261205_0009 (head)
```

前端：

```text
cd frontend && pnpm exec tsc --noEmit         → exit 0
pnpm test                                     → 14 passed
pnpm lint                                     → 0 errors, 5 warnings（既有 react-hooks/incompatible-library）
```

API 边界（带 `jk_session` 与 `Origin: http://localhost:3000`）：

```text
GET /api/v1/banks/branches/2/policies/resolve?sign_date=2026-12-05
→ reason=amount_required, matched.version_no=5
GET ...&min_loan_amount=999999
→ matched, matched_tier={min_amount:"0",pub_rate:"5",pri_rate:"6",sub_rate:"1"}
GET ...&min_loan_amount=1000000
→ matched, matched_tier={min_amount:"1000000",pub_rate:"6",pri_rate:"7",sub_rate:"1"}
GET ...&min_loan_amount=-1
→ HTTP 422, {"code":42222,"message":"按揭金额不能为负，且最多 2 位小数"}
```

## UI 证据

`docs/evidence/screenshots/`：`tier-01-detail-before.png`、`tier-02-drawer-flat.png`、`tier-03-drawer-filled.png`、`tier-04-detail-after.png`、`tier-05-drawer-history.png`、`tier-06-policy-matrix.png`、`tier-07-roster.png`、`tier-08-drawer-tier-section.png`、`tier-09-drawer-validation.png`。

## 未覆盖 / 说明

- ⚠️ 未覆盖：档位版本并发发布竞态（仅沿用行锁逻辑）、移动端（本次无小程序改动）、订单侧政策/金额快照（002 D3 明确暂不做）。
- 002 整体仍为 🚧 开发中，未归档到 `docs/Done/`；本次为其中返点档位迭代。
- 验收期间 admin 密码曾临时改为 `Jiankesh@2026`，已改回 `Admin@12345`。
