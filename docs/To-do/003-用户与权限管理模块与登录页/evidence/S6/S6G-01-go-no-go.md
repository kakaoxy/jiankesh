# S6 Go/No-Go 结论与签字表

- 需求：`docs/To-do/003-用户与权限管理模块与登录页/`
- 规格：`06-验收与发布.md` v2.2
- 结论日期：2026-12-04
- 环境：前端 http://127.0.0.1:3000（Next.js 16.5.0，dev）、后端 http://127.0.0.1:8000（FastAPI）、PostgreSQL 16.15（`jiankesh-db-1`，5433）、Chrome 158.0.8127.107
- 数据基线：**冻结基线**（`backend/scripts/freeze_demo_baseline.py` → 36 用户 / 248 条演示审计 / 4 页 / 28 页）
- 逐项验收过程见 `../../验收记录-S6.md`；独立验收原始报告 `tmp/s6-accept-report.md`（253 行，不随仓库提交）

## 1. 结论

**Go（有条件）**：研发侧 11 条门槛全部满足，无阻塞项。唯一未闭环的是 D-04 / D-08 / D-09 / D-13 四项「设计签字」——四项实现均按 `DESIGN.md` 与阶段文档执行并已实测正确，缺的是设计方书面确认（§3 签字栏）。

- 首轮独立验收：49 项 → 通过 40 / 不通过 5 / 未覆盖 4，结论「有条件 Go」。
- 修复后复验：不通过 5 项全部转绿（详见 `../../验收记录-S6.md` §4），未覆盖 4 项保持「待设计签字」，阻塞 0。

## 2. 十一条逐条结论

| # | 门槛 | 结论 | 证据 |
|---|---|---|---|
| ① | 5 画板视觉验收通过（V-01~V-13） | ✅ 通过 13/13；D-04/D-08/D-09/D-13 待设计签字 | `S6V-01-shots.json`、`S6V-02-390-shots.json`、`S6V-*.png`（24 张）、`S6D-01-dark.json` |
| ② | F-01~F-20、S-01~S-10 全绿，未覆盖列明 | ✅ 通过（S6-F01~F09 9/9、S6-S01~S08 8/8；未覆盖 9 条列于验收记录 §2） | `../../验收记录-S6.md` §2、§3 |
| ③ | 3 组 E2E 通过并留存 Trace/截图 | ✅ 17/17（main-flow 4 + security 8 + states 5），30.6s | `traces/S6T-*.zip`（17 个，28M）、`S6E-*.png`（17 张）、`S6Q-01-checks.txt` |
| ④ | 单元/组件/契约测试通过；覆盖率达标 | ✅ pytest 144 passed；整体 96%（2166/79）、核心 96%（1361/50）；前端单测 8 passed | `S6Q-01-checks.txt` |
| ⑤ | 迁移/种子幂等；空库与已有库各一次成功 | ✅ 空库 `jiankesh_mig_test` 0001→0006→回退→再升级；种子两次跑结果稳定（36/248） | `S6Q-01-checks.txt`、`S6R-05-rollback.txt` |
| ⑥ | 无真实 PII；扫描证据齐全 | ✅ XSS/密钥/身份证/明文密码 0 命中；`phone_masked` 断言通过 | `S6S-03-code-scan.txt`、`traces/S6T-security-08.zip` |
| ⑦ | 性能基线达标或已批准例外 | ✅ 8 项全达标，最大占比 login 188.3/500 = 37.7%，LCP 804/2500 = 32.2%，无 >2 倍项 | `S6P-01-perf.json`、`S6P-02-lcp.json` |
| ⑧ | 安全扫描无高危，中危有处置计划 | ✅ pip-audit 0（`pytest` 已升 9.2.0 消除 `PYSEC-2026-1845`）、pnpm audit 0（511 依赖） | `S6S-01-pip-audit.txt`、`S6S-02-pnpm-audit.json` |
| ⑨ | 发布包/回滚包/环境变量清单齐备 | ✅ 回滚演练通过（备份 643,114 B → 独立库 → downgrade/upgrade）；环境变量清单与 `config.py` 逐键对齐；⚠️ 仓库无 Dockerfile，镜像构建未覆盖 | `S6R-05-rollback.txt`、`../../06-验收与发布.md` §8.1 |
| ⑩ | 监控告警（5xx/登录失败/审计写失败/导出失败）已配置 | ✅ `GET /metrics`（Bearer 鉴权，Token 空则 404）+ `backend/scripts/alert_check.py` 增量阈值判定（正常 exit 0、越界 exit 1） | `S6S-04-observability.txt` |
| ⑪ | 文档状态更新 | ✅ `06` v2.2、`00` v2.2 均转 `✔️ 已完成`；`实施记录-S6.md`、`验收记录-S6.md` 就位 | `../../06-验收与发布.md` §11、`../../00-总览与阶段规划.md` §9 |

## 3. 设计签字栏（D-04 / D-08 / D-09 / D-13）

四项均为「实现已按 `DESIGN.md` 执行并实测正确，仅缺设计方书面确认」。签字前不得视为已闭环。

| ID | 差异 | 实现取值（实测） | 依据 | 设计确认 |
|---|---|---|---|---|
| D-04 | 表头高度：画板 Users 42px / Audit 38px，`DESIGN.md` 通用表头 48px | 48px（users/roles 矩阵/audit 三处 th 均 `h=48`） | `DESIGN.md` 数据表规格；视觉冲突以 `DESIGN.md` 为准 | ☐ 同意 48px　☐ 改回画板值（42/38）　签字：__________ 日期：______ |
| D-08 | 新建/编辑角色抽屉、审计详情抽屉、变更记录抽屉画板未设计 | 480px 宽（`role-form-dialog.tsx`、`audit-detail-drawer.tsx`、`audit-list-drawer.tsx`）；用户抽屉按画板 560px | S4 §3.9 / S5 §3.7 工程补齐 | ☐ 同意 480px　☐ 需调整　签字：__________ 日期：______ |
| D-09 | 移动端无画板（PC 后台） | ≤960px 侧栏收起为顶栏、统计卡 2×2、表格内部横向滚动；≤640px 单列；390×844 登录页隐藏左栏、卡片 350 宽；三业务页 390 宽 `scrollWidth == clientWidth` | 阶段 1 §6.8 响应式规则 | ☐ 同意现行响应式　☐ 需补移动画板　签字：__________ 日期：______ |
| D-13 | H1：画板 28px，`DESIGN.md` `headline-lg` 24px | 24px / 700（`/system/users` h1 实测） | `DESIGN.md` Typography | ☐ 同意 24px　☐ 改回 28px　签字：__________ 日期：______ |

> 签字方式：设计负责人在对应行勾选并签署，提交到本仓库后由研发在 `06-验收与发布.md` §8.3 与 `验收记录-S6.md` §2 更新为已闭环。

## 4. 未覆盖与遗留（Fail Loud）

| 项 | 状态 | 说明 |
|---|---|---|
| 真实 https 环境 | ⚠️未覆盖 | 全部验收在 `http://127.0.0.1`；`COOKIE_SECURE=true` 下的 Secure Cookie、TLS 未端到端验证 |
| Safari / Firefox | ⚠️未覆盖 | 仅 Chromium 158 |
| 真机 / HiDPI 走查 | ⚠️未覆盖 | 视口由浏览器设定，`deviceScaleFactor=1` |
| 多实例部署 | ⚠️未覆盖 | 保留期清理、导出并发、指标计数均为进程内实现；计数需按实例抓取 |
| 告警通道 | ⚠️未覆盖 | 阈值判定已实现并实测，但「谁定时跑、告警发给谁」属运维配置，未落地 |
| 镜像化发布 | ⚠️未覆盖 | 仓库无 Dockerfile（`docker-compose.yml` 只有 db），§8.2 第 4 步无交付物；回滚用「备份 + 迁移降级」替代镜像回滚 |
| CI 中的 E2E | ⚠️未覆盖 | `.github/workflows/ci.yml` 只有 backend/frontend/miniapp 三 job；E2E 依赖 3000+8000+数据库+系统 Chrome，目前仅本地可跑 |
| S6-F07 逐写操作实时比对 | ⚠️未覆盖 | 只读验收未逐条触发写操作，改为「21 个 action_code 全覆盖 + `request_id` 无 NULL 无重复 + `app_rw` 仅 SELECT/INSERT」三重取证 |
| Temporary 继承 | 进行中 | `T#OSS-01`（导出落本地）、`T#NOTIFY-01`（无通知中心）、`T#SMS-01`（短信未接）、`T#SEARCH-01`（模糊搜索）、`T#PII-01`、`T#AUTH-01`（锁定参数可配） |

## 5. 复现命令

```bash
# 1. 冻结基线（每次 E2E / 截图前后各跑一次）
cd backend && ./.venv/bin/python -m scripts.freeze_demo_baseline

# 2. 存会话（登录本身会写一条 auth.login 审计，必须与冻结拆开）
cd frontend && node e2e/baseline-state.mjs

# 3. 视觉 / 暗色 / 性能 / smoke
node e2e/visual-baseline.mjs --storage ../tmp/e2e-state.json
node e2e/dark-baseline.mjs
node e2e/perf-lcp.mjs
node e2e/smoke-prod.mjs --base http://127.0.0.1:3100

# 4. E2E（需 8000 后端 + 8002 故障代理 + 3000 前端指向 8002）
pnpm exec playwright test --trace on --output /tmp/s6-traces

# 5. 后端校验
cd backend && ./.venv/bin/ruff check . && ./.venv/bin/ruff format --check .
TEST_DATABASE_URL=postgresql+psycopg://jiankesh:jiankesh_dev@127.0.0.1:5433/jiankesh_test_main \
  ./.venv/bin/coverage run --source=app -m pytest -q && ./.venv/bin/coverage report

# 6. 前端校验
cd frontend && pnpm lint && pnpm typecheck && pnpm test && pnpm build

# 7. 安全扫描
UV_CACHE_DIR=../tmp/uv-cache UV_TOOL_DIR=../tmp/uv-tools UV_TOOL_BIN_DIR=../tmp/uv-bin \
  XDG_CACHE_HOME=../tmp/xdg-cache uvx pip-audit --path .venv/lib/python3.12/site-packages
cd frontend && pnpm audit --registry https://registry.npmjs.org --json

# 8. 监控
cd backend && METRICS_TOKEN=... ./.venv/bin/python scripts/alert_check.py
```
