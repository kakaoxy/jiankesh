# 033 前后端字段校验一致性修复 · 问题核验与实施验证报告

- 日期：2026-12-12
- 需求：[033 前后端字段校验一致性修复（含测算基数统一）](../To-do/033-前后端字段校验一致性修复.md)
- 基准：HEAD a4085a1（改造前）
- 范围：按 033 §4.1–§4.6 核验报告问题存在性并修复；不包含小程序页面开发与历史已放款单回溯。
- 测试数据：自动化测试夹具全部为虚构数据；未使用真实客户信息。

## 1. 结论

除 F4 外，报告 §3 所列字段校验问题均完全属实；**F4 部分属实**（旧实现已有审批金额与合同价比较，但文案、`fieldErrors` 定位与「合同价 >0 才比较」守卫不符合 42241 口径；报告“无比较”的表述不准确，修复按目标口径执行）。§4.6 M1–M5 的测算基数现状均属实。所有本需求范围内的已知问题已按报告修复，自动化校验通过；浏览器 E2E / 业务验收待执行。

## 2. 问题存在性逐项核验（改造前）

| # | 报告项 | 改造前代码证据 | 核验结论 |
|---|---|---|---|
| B1 | 未通过单不能业务确认 | `backend/app/services/orders/commands.py` L787 `if order.approval_result != "approved"`；`queries.py` L75/L140 `approval_result == "approved"`；确认分支无条件解锁财务 | 存在 |
| B2 | 放款金额必须精确等于审批额 | `commands.py` L925 `if order.approval_amount is not None and disbursement_amount != order.approval_amount` → 42242；`OrderDisbursement` 金额描述为「与审批金额一致」 | 存在 |
| F1 | 报单特殊备注 200 | `new-order-screen.tsx` L673 `maxLength={200}`；签单页为 500 | 存在 |
| F2 | 放款 0.009 万容差 + 弹窗纯贷固定审批额 | `disbursement-screen.tsx` L172 `Math.abs(diff) > 0.009`；`disbursement-confirm-dialog.tsx` L52 同容差，纯贷 `amountValue = approved` 无输入框 | 存在 |
| F3 | 派单监管显示必填星 | `dispatch-screen.tsx` L965 `<SupervisionField ... required>`（仅渲染红星，校验不拦空） | 存在 |
| F4 | 审批屏审批额 vs 合同价未按 42241 同口径 | `approval-screen.tsx` L156–172 已有比较，但组合贷文案「商贷与公积金合计不得超过合同价」、纯贷「审批金额不得超过合同价」；未按 `approval_amount` 字段定位，也未守卫 `contractAmount > 0` | **部分存在**（有比较但不合口径） |
| F5 | 四屏首错定位缺失 | `new-order-screen.tsx` / `dispatch-screen.tsx` / `disbursement-screen.tsx` 无 `focus/scrollIntoView`；`approval-screen.tsx` 仅本地校验聚焦，服务端 422 路径未聚焦 | 存在 |
| F6 | 附件仅按 MIME 精确匹配 | `frontend/src/lib/orders/attachments.ts` L81 仅判断 `file.type` 是否在允许集，无扩展名兜底 | 存在 |
| F7 | 派单监管星号 + 业务确认页门控 | 派单同 F3；`sales-review-screen.tsx` L106 `approvalResult !== "approved"` 早退；`lifecycle.ts` L137–144 `business_confirm` 仅放行 `approved` | 存在（签单监管 `required` 为真实必填，保留） |
| D1 | Base 旧口径 | `docs/Base/业务规范.md` L23/24/25/27；`docs/Base/字段清单-案件进度.md` L22「审批未通过时不进入业务确认」、L51「弹窗不可改/直接阻断」 | 存在 |
| D2 | 婚姻/监管枚举旧字面 | `字段清单-报单.md` L33「单身」；`字段清单-配单.md` L30「单身」、L37 监管缺「暂不确定」 | 存在 |
| M1 | 放款未按商贷放款额重算返佣 | `register_disbursement` 无 `sales_policy_amount` 重算逻辑 | 存在 |
| M2/M3 | 应收/绩效基数旧措辞 | 业务规范第 4 条已为放款实际金额（应收无需改口径）；第 7 条仍为「累计商贷金额」 | 存在（M3 措辞） |
| M4 | 商户账本基数旧措辞 | 032 §6.1/§6.3「基数恒商贷金额」 | 存在 |
| M5 | PC 返佣文案旧口径 | `approval-rail.tsx`、`order-detail-screen.tsx`、`sales-policy-summary.tsx`、`sales-review-screen.tsx` 等写「签单确认锁定/不随审批金额重算」 | 存在 |

## 3. 修复内容

| 模块 | 文件 | 修复 |
|---|---|---|
| backend-rules B1 | `backend/app/services/orders/commands.py`、`queries.py` | 业务确认仅拦截 `approval_result == "pending"`；未通过单 confirmed 保持 `archive_ready=False`/`commission_locked=True`，通过单维持解锁；`needs_confirm` 与 `pending_confirm` 统计统一为 `approved/rejected`。 |
| backend-rules B2 | `commands.py`、`backend/app/schemas/order.py` | 删除放款金额精确等于审批额的 42242；保留 >0、拆分、日期边界、`amount_consistent=true`；描述改为「已核对（可不同）」。 |
| backend M1 | `commands.py` | 放款登记按放款商贷额调用既有 `compute_sales_policy_amount` 重算 `sales_policy_amount`（纯商贷=放款额、组合贷=商贷部分、纯公积金=0）；审计 before/after 记录基数来源。 |
| PC F1/F3/F5 | `new-order-screen.tsx`、`dispatch-screen.tsx`、`supervision-field.tsx` | 特殊备注 500；派单监管去星；报单/派单本地与服务端 422 首错滚动聚焦；签单监管必填星注释。 |
| PC F2/F5 | `disbursement-screen.tsx`、`disbursement-confirm-dialog.tsx` | 删 0.009 万容差（差额仅弱提示）；纯贷弹窗金额默认审批额可编辑；放款两处首错聚焦。 |
| PC F4/F5/F6/F7 | `approval-screen.tsx`、`attachments.ts`、`attachments.test.ts`、`sign-confirm-institution-panel.tsx` | 审批金额 > 合同价（合同价 >0）统一行内红字「审批金额不能大于合同价」并定位 `amount`；服务端 422 聚焦；附件大小→扩展名→声明 MIME 三重校验；签单监管星注释。 |
| PC F7 门控 | `sales-review-screen.tsx`、`sales-review-dialogs.tsx`、`lifecycle.ts`、`lifecycle.test.ts`、`order-detail-screen.tsx` | 放行审批未通过单业务确认；未通过单按金额 0 口径展示并加「审批未通过」pill；`canPerform(business_confirm)` 放开 rejected；新增「审批未通过 · 待确认/已确认/已驳回」阶段标签与内部详情财务锁定文案。 |
| Base/032 文档 | `docs/Base/业务规范.md`、`字段清单-案件进度/报单/配单/签单确认.md`、`项目基础信息.md`、`docs/To-do/032-...md` | 第 4/7/14/16/17/18/20 条与字段清单同步；婚姻「未婚」、监管补「暂不确定」；测算基数统一「商贷放款额」；032 §5.10-7/§6.3 与 D6/D11、§5.15/§5.16 Temporary 解除。 |
| 契约生成 | `frontend/src/types/api.ts`、`miniapp/types/api.d.ts` | 按 OpenAPI 重新生成，仅 `OrderDisbursement` 描述变化，无结构变更。 |

## 4. 自动化验证

| 命令 | 结果 |
|---|---|
| `cd backend && .venv/bin/python -m pytest tests/test_orders.py -q` | **101 passed**, 1 warning |
| `cd backend && .venv/bin/python -m pytest -q` | **347 passed, 1 skipped**, 1 warning |
| `cd backend && .venv/bin/python -m ruff check .` | All checks passed |
| `cd backend && .venv/bin/python -m ruff format --check .` | 152 files already formatted |
| `cd frontend && pnpm typecheck` | 通过（exit 0） |
| `cd frontend && pnpm lint` | 0 errors（6 个既有 warning） |
| `cd frontend && pnpm test` | **72 tests passed**, 0 failed |
| `cd frontend && pnpm build` | 成功 |
| OpenAPI 类型再生成 | `frontend/src/types/api.ts` / `miniapp/types/api.d.ts` 仅 2 处描述性 diff，无结构变更 |

补充：`./scripts/gen-api.sh` 在本机因 `uv` 缓存目录权限失败（`/Users/bugco/.cache/uv` Operation not permitted），改用等价命令 `.venv/bin/python scripts/export_openapi.py` + `pnpm gen:api` 完成，生成结果一致。

## 5. 覆盖范围与剩余

- **已覆盖**：后端规则/返佣重算的接口级测试、前端校验/附件/生命周期单元测试、前后端类型检查与构建。
- **未覆盖（⚠️）**：§6 AC-01…AC-08 的真实浏览器点击/截图与完整 E2E 尚未在本轮执行（需要本地开发栈、登录账号与业务测试数据）；建议按 033 §6 在验收阶段逐项补证。
- 历史已放款单不追溯（Q4 默认）；小程序页面开发不在本需求范围。
