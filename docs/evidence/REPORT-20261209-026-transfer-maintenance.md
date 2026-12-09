# 026 放款过户资料维护 · 功能验收报告

- **验收依据**：`docs/To-do/026-放款过户资料维护.md`（📝 草稿，§4…§10；AC-01…AC-28）· 设计稿 `Disbursement.dc.html` / `TransferMaintenance.dc.html`（本地渲染 1440/1120 对照）
- **改动范围**：`git diff --stat` 26 文件（+1014/−147）+ 新增 `maintenance.py`、`transfer-maintenance*.tsx`、迁移 `20261208_0020`、`test_transfer_maintenance.py`（docs/designs 属文档改动，不在验收对象）
- **环境**：`./dev-start.sh up` 后台（前端 **3200**、后端 **8200**、PostgreSQL **5433**），登录 `chenzx`，未使用 3000/8000。**工具**：Playwright 1.65.2 + 系统 Chrome 158 真实点击/截图（本环境无独立 Computer Use MCP，以 Playwright 实现 computer use）、curl、`docker exec psql`、pytest（Node 26.5.0 / Python 3.12.13）
- **样例数据**：113(approval)、110(disbursed)、114(done)、15/29(审批→登记/完结)、112(cancelled)、100(dispatch)/96(sign)、zhouya(finance 无权限)

| AC | 结果 | 证据 | AC | 结果 | 证据 |
| --- | --- | --- | --- | --- | --- |
| AC-01 | 已修复 | `after-AC-01-04-empty-card.png`、`flow2-AC-01-rail.png` | AC-02 | 已修复 | `final-card-1440.png`、`compare-design-impl-1440.png`、`026-design-metrics.json` |
| AC-03 | 已修复 | `026-ui-flow-after.json`（结构/保存按钮） | AC-04 | 通过 | `after-AC-01-04-empty-card.png`（未维护/尚未维护/0-3） |
| AC-05 | 通过 | `compare-design-impl-1440.png`；三组日期框底边=上传区底边；组 2 三 tile 均 158.7px | AC-06 | 已修复 | `after-AC-06-receipt-uploaded.png`（`收件收据已上传`） |
| AC-07 | 已修复 | `after-AC-07-saved.png`（200；已维护；1/3；`过户信息已保存`） | AC-08 | 通过 | `026-ui-flow-after.json` AC-08 isolation（组 1/3 不变） |
| AC-09 | 通过 | `after-AC-09-dirty-saved.png`；AC-09/09b（清空→0/3+待补齐） | AC-10 | 通过 | `after-AC-10-refresh-persist.png` |
| AC-11 | 通过 | `after-AC-11-three-uploaded.png`、`after-AC-11-after-removes.png`（204×3；末件→待补齐） | AC-12 | 通过 | `026-api-checks.log`（409/`42246`+fieldErrors；入口隐藏） |
| AC-13 | 已修复 | `flow2-AC-13-oversize-toast.png`、`flow2-AC-13-type-toast.png`、`026-api-checks.log`（42236/42235 含 fieldErrors） | AC-14 | 已修复 | `after-AC-14-removed.png`（204；右栏 1→0；URL 不变） |
| AC-15 | 通过 | `flow2-AC-15-finance-forbidden.png`；PUT 403/40301 | AC-16 | 通过 | `flow2-AC-16-cancelled-page.png`；dispatch/sign PUT→409/40930 |
| AC-17 | 通过 | `flow2-AC-17-disbursed-empty-groups.png`（0/3 空组登记 200→disbursed） | AC-18 | 通过 | `flow2-AC-18-after-disbursed-maintain.png`（上传 201/保存 200；阶段仍 disbursed） |
| AC-19 | 已修复 | `flow2-AC-19-done-readonly.png`（只读、无保存/上传；维护后完结成功） | AC-20 | 通过 | `026-api-checks.log`（详情含 maintained_count/三组/slots；列表项 null） |
| AC-21 | 通过 | `026-api-checks.log`（42245/42245/42244/40420） | AC-22 | 通过 | `026-api-checks.log`（`transfer_maintenance_saved` 事件；审计 before/after） |
| AC-23 | 通过 | `026-api-checks.log`（同值 200×2；并发 200×2；维护行 1 行） | AC-24 | 通过 | `after-AC-24-responsive-375.png`、`after-AC-24-responsive-390.png`、`after-AC-24-responsive-768.png`；`scrollWidth==clientWidth`；<640 单列 |
| AC-25 | 已修复 | `after-AC-25-focus.png`、`after-AC-25-preview-dialog.png`（`保存过户信息`、回车保存 200、回车预览） | AC-26 | 通过 | `026-pytest-full.log`（315 passed,1 skipped）、`026-typecheck.log`、`026-lint.log`、`026-ruff.log`、`026-gen-api.log`（生成类型 md5 不变） |
| AC-27 | 通过 | `flow2-AC-27-amount-mismatch.png`、`flow2-AC-27-preview.png`（其他材料 201/预览；客户信息仅其他材料） | AC-28 | 通过 | `git diff --stat miniapp/` 仅 `miniapp/types/api.d.ts` |

**修复记录（8 项，均已复验；详见 `docs/evidence/findings-026-transfer-maintenance.md`）**：F1 只读态仍渲染保存/上传按钮（AC-19）→`transfer-maintenance-card.tsx`/`-slot.tsx`；F2 保存按钮缺 `aria-label` 且保存后变「保存 HH:mm」（AC-03/25）→同上；F3 上传/保存/移除 toast 文案不符（AC-06/07/14）→card；F4 已上传副文案多出上传人（AC-02）→slot；F5 已上传 tile 无预览/不可聚焦（§4.4/§4.5）→接入 `AttachmentPreviewDialog`；F6 右栏末条「：」≠「·」（AC-01）→`disbursement-screen.tsx`；F7 超限 42236 缺 fieldErrors 且文案不符（AC-13）→`backend/.../attachments.py`（pytest 315 passed）；F8 暗色：组头改 `bg-surface-group`、未保存文案对比度 1.93→5.15:1（FE-05）。

**未通过项 / 阻塞项**：无阻塞、无未通过。观察项（非本需求引入、未改）：列表字段以 null 返回（与 attachments 同模式）、设计字面色 1–2 位差与保存按钮圆角 1px（复用全局 `ActionButton`）、无权限账号整页 403 故看不到"卡片只读"、cancelled 被既有审批守卫拦截、390 步骤条与部分既有面板存量暗色/裁切。

**结论**：AC-01…AC-28 全部通过（8 项修复后复验通过），**按文档可交付**；剩余风险为既有页面存量暗色样式、>20MB 由全局中间件返回 413（10–20MB 走 42236）、列表字段 null 与文档字面轻微差异。演示库已复位（维护行 0 条，订单 15/29/113 回 approval；仅事件/审计留痕）。环境已收尾：dev-start 已 kill（trap 未清子进程，已 `lsof -ti:8200/3200` 兜底），8200/3200 释放；3000/8000（profo）与 8100 未动，PostgreSQL 容器保留。

- **task-4**：已完成（未执行文档归档；文档状态未改；归档需 root 与用户确认）
