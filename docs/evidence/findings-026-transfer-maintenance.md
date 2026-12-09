# 026 放款过户资料维护 · 验收问题清单（findings）

- 文档：`docs/To-do/026-放款过户资料维护.md`（📝 草稿）· 设计稿：`designs/mortgage-order/project/Disbursement.dc.html`、`TransferMaintenance.dc.html`
- 环境：`./dev-start.sh up`（前端 3200 / 后端 8200 / PostgreSQL 5433），登录 `chenzx`
- 工具：Playwright 1.65.2（系统 Chrome 158）真实点击/截图/录屏式自动化（本环境无独立 Computer Use MCP，以 Playwright 实现 computer use）、curl、docker psql、pytest
- 复验约定：每个缺陷修复后重跑对应步骤，旧证据作废；截图/JSON 见 `docs/evidence/REPORT-20261209-026-transfer-maintenance.md` 证据索引，原始数据在 `docs/evidence/test-output/026-*.json`、`tmp/acceptance-screenshots/`

## 已修复缺陷（8 项，均已复验）

### F1（高）只读态仍渲染「保存 / 上传」按钮 —— AC-19、§4.5
- 预期：`done` 阶段卡片展示维护信息并隐藏上传/移除/保存按钮。
- 实际：`done`（订单 114/15）仍渲染 3 个「保存」（disabled）、3 个「上传收件收据/产证/产调/抵押证」（disabled），空 tile 文案「当前阶段只读」。
- 证据（修复前）：`026-ui-flow-after.json` 的 `state`（done/cancelled 探针）；`tmp/acceptance-screenshots/flow2-AC-19-done-readonly.png`（修复后）。
- 修复：`transfer-maintenance-card.tsx` 只读时不再渲染保存按钮；`transfer-maintenance-slot.tsx` 只读空位改为静态 tile（「未上传」，非 button），已上传位保留「预览」按钮。
- 复验：`flow2-AC-19-done-readonly.png` + `026-flow2.json` → `AC-19.state.groups[*].buttons` 仅剩预览（撤押信息）；无上传/移除/保存。

### F2（中）保存按钮无 `aria-label`、保存后文案变成「保存 HH:mm」 —— AC-03、AC-25、§3.2
- 预期：组头按钮文案恒为「保存」，`aria-label="保存过户信息"`（含组名）。
- 实际：`aria-label=null`；保存成功后按钮变「保存 00:51」。
- 证据（修复前）：`026-ui-flow-before.json` AC-03/AC-25。
- 修复：`transfer-maintenance-card.tsx` 固定文案「保存」并加 `aria-label={`保存${definition.name}`}`，删除 `savedLabel` 入参。
- 复验：`026-ui-flow-after.json` AC-25 `btns` 中「保存过户信息 / 保存新产证信息 / 保存撤押信息」，键盘 Enter 保存返回 200（AC-25b.keyboardSave）。

### F3（中）上传/保存/移除 toast 文案与需求不一致 —— AC-06、AC-07、AC-14、§3.2
- 预期：`收件收据已上传`、`过户信息已保存`、`{资料名}已移除`。
- 实际：`资料已上传 | receipt-1mb.jpg · 过户信息 · 收件收据`、`已保存 | 过户信息的日期已更新。`、`资料已移除 | receipt-1mb.jpg`。
- 修复：`transfer-maintenance-card.tsx` 三处 toast 改为 `{资料名}已上传 / {组名}已保存 / {资料名}已移除`；`removeFile` 增补 `slot` 入参。
- 复验：`after-AC-06-receipt-uploaded.png`、`after-AC-07-saved.png`、`after-AC-14-removed.png` + `026-ui-flow-after.json`（toast 字段逐一匹配）。

### F4（中）已上传 tile 副文案多出上传人 —— AC-02、AC-06
- 预期：`1.6 MB · 12-09 00:58 上传`（§3.2 `{大小} · MM-DD HH:mm 上传`）。
- 实际：`1.6 MB · 陈知行 · 12-09 00:58 上传`。
- 修复：`transfer-maintenance-slot.tsx` 文案只拼「大小 · 上传时间 上传」，姓名移到 `title`。
- 复验：`final-card-1440.png` / `026-ui-flow-after.json` AC-06 `tiles`。

### F5（中）已上传 tile 无预览、不可聚焦 —— §4.4、§4.5、AC-25
- 预期：点击已上传 tile 打开预览（复用 017 灯箱/PDF 弹层），可聚焦回车预览，× 不触发预览。
- 实际：已上传 tile 是无事件 `<div>`，键盘无法预览。
- 修复：`transfer-maintenance-slot.tsx` 把 tile 主体改为 `<button aria-label="预览{资料名}">` 并回调 `onPreview`；`transfer-maintenance-card.tsx` 新增 `AttachmentPreviewDialog` 状态；× 为独立按钮（不嵌套、stopPropagation）。
- 复验：`after-AC-25-preview-dialog.png` + `026-ui-flow-after.json` AC-25b `previewOpen.dialog=true`；焦点环截图 `after-AC-25-focus.png`。

### F6（低）右栏「提交后影响」末条分隔符 —— AC-01
- 预期：`过户资料 · 选填维护，独立保存，不参与放款校验`。
- 实际：`过户资料：选填维护，独立保存，不参与放款校验。`（中文冒号）。
- 修复：`disbursement-screen.tsx` 文案改为「·」分隔，与文档/AC 字面一致。
- 复验：`flow2-AC-01-rail.png` + `026-flow2.json` AC-01rail。

### F7（中）10MB 超限 42236 缺 `fieldErrors.file` 且文案不符 —— AC-13、§5.3.5、AGENTS §8
- 预期：`422 {"code":42236,"message":"附件不能超过 10MB","fieldErrors":{"file":"附件不能超过 10MB"}}`。
- 实际：`422 {"code":42236,"message":"附件大小不能超过 10MB"}`（无 fieldErrors）。
- 修复：`backend/app/services/orders/attachments.py` 超限分支补 `field_errors={"file": message}`，文案改为「附件不能超过 10MB」。
- 复验：`026-api-checks.log`（11MB 实测 422 含 fieldErrors）；`pytest -q` 315 passed；`ruff check/format` 通过。

### F8（低）暗色模式适配 —— FE-05、DESIGN.md（暗色存在）
- 组头使用字面色 `#fdfbf9`，`.dark` 下仍是浅色条：改为既有语义 token `bg-surface-group`（浅色 #fbfaf8≈设计 #fdfbf9，暗色 #453c35）。
- 「有未保存修改」`#a15c00` 在暗色卡片（#4a423a）对比度 1.93:1：补 `dark:text-[#e6b273]`，实测 5.15:1。
- 复验：`flow2-dark-card.png`、`after-dark-1440-card.png`、`after-dark-dirty-1440.png`；`026-flow2.json` dark 样式（组头 #453c35、卡片 #4a423a）。

## 备注 / 观察（非本次改动引入，未修改）

1. **列表接口保留字段**：`GET /api/v1/orders` 列表项含 `transfer_maintenance: null`（无数据），与既有 `attachments: []` 同模式；AC-20 字面「列表不返回该字段」按「不携带维护数据」判定通过。
2. **设计字面色 1–2 位差异**：`选填` tag 用 `surface-raised`（#faf9f7，设计 #faf8f6）、空 tile 用 `surface-raised`（设计 #fbf9f7）、保存按钮圆角 6px（设计 7px，复用全局 `ActionButton` 不单独拆）。视觉不可辨，按 AGENTS §6 以既有组件为准。
3. **无权限账号**：finance（zhouya）打开放款页即被既有页面守卫拦为「无访问权限」，无法观察到"卡片只读"形态；路由 PUT 已验 403/40301。属于既有页面权限设计（放款页仅 `order.case.update` 可见）。
4. **cancelled 订单**：放款页被既有「尚无审批通过记录」守卫拦截（取消订单必经 dispatch/sign，审批结果非 approved），卡片不渲染；「只读」在"无卡片可编辑"意义上满足。
5. **既有页面在窄屏/暗色的存量问题**：步骤条在 390 有横向裁切、部分既有面板暗色仍为浅底，均为本需求外存量，未改动。
6. **>20MB 请求体**由全局 `max_body_size`（2×10MB）中间件提前返回 413，属既有防护；10–20MB 走 42236。

## 阻塞项

- 无（环境、账号、依赖均可用）。小程序端按范围不涉及（G1/G2），仅生成类型更新。

## 验收环境复位

- 测试产生的维护行与附件已删除（`order_transfer_maintenance` 0 行；仅保留既有订单 73 的 1 条历史附件）。
- 订单 15/29/113 已复位到测试前阶段（approval；15 保持 business_confirm=confirmed、29/113 pending）。
- 仅追加的事件/审计日志留痕保留（append-only，不可撤回），已在本报告说明。
