# 按揭订单模块 E2E 验收（2026-12-05）

- 完整报告：[docs/验收报告-按揭订单E2E-2026-12-05.md](../docs/验收报告-按揭订单E2E-2026-12-05.md)
- 证据目录：[docs/To-do/evidence/007-按揭订单E2E-20261205](../docs/To-do/evidence/007-按揭订单E2E-20261205)
- 环境：`./dev-start.sh` 外部运行中的 3000/8000 + PostgreSQL `jiankesh-db-1`；真实 Chrome，Playwright 驱动，无 mock
- 代码：`57fd7d6` + 工作区前端修复（`dispatch-screen.tsx:371`、`sales-review-screen.tsx:295/398/411`、返佣统一计算，未提交）
- 测试数据：A-1025/JK202612004、A-1026/JK202612005 均完结并保留；A-1024 为调试期额外数据，未删除

## 结论

**通过**。两条链路完整跑到「已完结/已归档」，数据库 `stage=done`、`business_confirm=confirmed`、财务订单 `disbursed`、`archive_ready=true`、事件齐全；覆盖驳回→撤销→重新确认。无遗留阻塞项。

## 结果

| 环节 | 结果 | 关键证据 |
|------|------|----------|
| 报单 | ✅ | `02-02-sales-new-filled.png`、`03-03-sales-submitted.png` |
| 派单 | ✅（含同卡点击回归） | `06-09-dispatch-success.png`、`03-o2-03-dispatch-same-card-fixed.png` |
| 签单 | ✅ | `05-12-sign-success.png` |
| 审批 | ✅（0 金额拦截） | `07-14-approval-success.png`、`08-o2-08-approval-zero.png` |
| 放款 | ✅（金额不一致告警并锁第 3 项） | `09-16-disbursement-success.png`、`10-o2-10-disbursement-mismatch.png` |
| 确认 | ✅（驳回/撤销/确认、返佣按政策） | `12-19-sales-confirm-success.png`、`04-o2-15-rejected.png`、`06-o2-17-revoked.png`、`18-33-sales-rebate-policy-order1.png` |
| 完结 | ✅ | `15-22-detail-completed.png`、`10-o2-21-done-tab.png` |
| 列表/搜索/空态 | ✅ | `01-25-empty-search.png`、`02-26-search-e2e.png` |
| 权限/复制/响应式 | ✅ | `responsive/` 子目录 |

## 修复

1. `dispatch-screen.tsx:371`：重复点击当前机构不再把政策区永久置为 loading（原可阻塞派单）。
2. `sales-review-screen.tsx:295`：完结单徽标由「待放款」改为「已完结」。
3. `sales-review-screen.tsx:398`：完结单归档由「可归档」改为「已归档」。
4. `sales-review-screen.tsx:411`：销售动态由截取前 5 条改为完整时间线，驳回/撤销/确认/完结可见。
5. `presentation.ts` 新增 `calculateRebate()`：返佣按审批额 × 派单时选定的销售政策费率计算，签单/审批/销售确认三处统一，替换硬编码 0.1%。

验证：`pnpm exec tsc --noEmit`、`pnpm exec eslint`（改动文件）、`pnpm test`（33 项）均通过；修复后截图 `01-31-sales-completed-fixed.png`、`18-33-sales-rebate-policy-order1.png`、`18-34-sales-rebate-policy-order2.png`。

## 未覆盖

小程序、附件上传、监管字段、审批未通过、取消订单、改派审批、财务结算/绩效、真实银行接口、暗色/768–1023、并发与弱网未覆盖。详见完整报告。
