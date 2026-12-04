# 合作银行模块验收发现

验收文档：`docs/To-do/002-合作银行模块.md`；复现均基于演示数据（`seed_bank_demo.py --reset`）与管理员 `chenzx`。

## 一、已修复

### F1（高）离职后切回在职保存静默失败

- 复现：`/officers?q=唐雪` → 编辑 → 选「离职」→ 填离职日 → 保存 → 再编辑 → 选「在职」→ 保存。
- 现象：点保存无请求、无提示，抽屉不关闭。R3「恢复在职」无法完成。
- 根因：`StatusToggle` 只更新 `status`；`leave_date` 仍保留在 react-hook-form 中。zod `superRefine` 规则「在职时无需填写离职日」命中隐藏字段，但该字段在 `status=active` 时已卸载，错误无处显示，`handleSubmit` 被拦截。
- 修复：`frontend/src/components/custom/officers/officer-drawer.tsx:330-340`，状态切回 `active` 时 `form.setValue("leave_date", "", { shouldDirty: true, shouldValidate: false })`。
- 复验：`ui/mutations.spec.ts` R3 passed；唐雪行恢复「在职」。

### F2（高）切机构后立即改日期，政策矩阵显示 0 版

- 复现：打开 `/banks/policies` → 机构选「中信银行 · 总行」→ 立刻把签单日改为 `2026-11-18`。
- 现象：顶部结果已显示「V3 · 历史版本」，矩阵却是「该机构暂无政策版本 / 共 0 版 / 该日适用 只有图例」。用例 P1–P4 偶发失败。
- 根因：`handleBranchChange` 先 `setVersions([])` 再以 `withVersions=true` 拉列表；`handleDateChange` 以 `withVersions=false` 调用 `load`，`++requestRef.current` 会作废前一个请求，于是版本列表结果被丢弃，`versions` 永远停在 `[]`。
- 修复：`frontend/src/app/(workspace)/banks/policies/policies-client.tsx:131-136`，日期变更时若 `versions` 为空则补拉版本：
  ```ts
  void load(branchId, next, !versions || versions.length === 0);
  ```
- 复验：`ui/core.spec.ts` I7、P1–P4 通过；连续快速操作不再复现。

### F3（中）`?drawer=create` / `?drawer=edit&id=` 打不开抽屉

- 复现：访问 `/officers?drawer=create`；访问 `/officers?drawer=edit&id=5`。
- 现象：页面正常渲染但不弹抽屉，与 §7.4 路由表不符。
- 根因：实现只识别 `drawer=officer` / `drawer=officer-edit`。
- 修复：`frontend/src/app/(workspace)/officers/page.tsx:53-60` 增加 `create→create`、`edit→edit` 映射，`officer/officer-edit` 保留兼容；`officers-client.tsx` 写地址栏时使用 `create/edit`。
- 复验：I12 通过（新建、编辑两种 URL 刷新后均还原）。

### F4（中）座机被错误分组

- 复现：`/officers` 查看顾一帆。
- 现象：显示「0216-258 3012」，应为「021-6258 3012」。
- 根因：`formatPhone` 用 `^(0\d{2,3})` 匹配区号，`\d{2,3}` 贪婪吃掉 `0216`。
- 修复：`frontend/src/components/custom/banks/bank-utils.ts:29-36` 仅对 11 位手机做 3-4-4，其余原样返回（§7.5「座机原样展示」）。
- 复验：V5/I10 通过。

### F5（中）详情页信贷员 Tab 列出离职人员

- 复现：`/banks/2` → 信贷员 Tab。
- 现象：4 行（含许立群离职），与 V3「信贷员表 3 行 + 1 人离职」不符。
- 根因：Tab 直接渲染 `officers` 全量。
- 修复：`frontend/src/components/custom/banks/detail-tabs.tsx:147` 过滤 `status === "active"`，计数、空态、表格统一使用过滤结果。
- 复验：V3 通过（tbody 3 行）。

### F6（中）1024 宽未按断点收起机构栏

- 复现：1024×900 打开 `/banks`。
- 现象：仍是 296px 左栏 + 右表，表格「阶段」列被截断；§4.5 要求 1024–1279 收为顶部「机构」下拉。
- 修复：`frontend/src/app/(workspace)/banks/banks-client.tsx` 新增 `BranchFilter`（原生 `<select>` + `<optgroup>` 按银行分组、显示区/在职数、保留新建机构/银行入口），仅 `xl` 以下渲染；侧栏包在 `hidden xl:block`。
- 复验：`ui/responsive.spec.ts` 1024 用例通过；`banks-1024.png` 复核。

### F7（低）表格横滚不可键盘操作

- 现象：`roster-table` 外层 `overflow-x-auto` 无 `tabIndex`，违反 §4.4。
- 修复：`frontend/src/components/custom/banks/roster-table.tsx:56` 加 `tabIndex={0}`、`role="region"`、`aria-label="机构名册表格"`、`focus-visible` 焦点环。
- 复验：I5 通过。

### F8（低）硬编码十六进制色值

- 位置与替换：
  - `roster-table.tsx`：`#c4beb7`、`#d1d5dc` → `text-text-faint`
  - `policy-matrix.tsx`：`#fef9c2/#874b00/#fde68a` → `bg-status-mock/text-status-mock-foreground/border-status-mock-foreground/30`；`#8f0000` → `text-primary-text`；`#54606e` → `text-status-planned-foreground`
  - `branch-detail-client.tsx`、`policies-client.tsx`：同上 token 替换
  - `coverage-grid.tsx`：`#00c758` → `bg-success`
  - `officer-table.tsx`：`#9b948c` → `text-text-faint`
- 复验：`tsc`、截图复核；无新增任意值。

### F9（低）离职日空值文案

- 现象：提示「离职状态需填写离职日」，文档 I11 期望「请选择离职日期」。
- 修复：`frontend/src/lib/validation/loan-officer.ts:22`。
- 复验：I11 通过。

### F10（低）演示数据座机与展示口径不一致

- 现象：seed 写 `021-62583012`，页面按「原样展示」输出无空格版本，与 §10.3 表格「021-6258 3012」不一致。
- 修复：`backend/scripts/bank_demo_officers.py` 顾一帆电话改为 `021-6258 3012`，并执行 reset。
- 复验：V5 截图；D2 脚本按数字比对通过。

## 二、文档 vs 实现偏差（未改实现）

| # | 文档 | 实现 | 影响 | 建议 |
|---|------|------|------|------|
| D-1 | V3/§4.3：返点卡、信贷员卡、机构信息、版本记录同屏 | Tab：政策管理 / 信贷员 / 基础信息 + 右侧版本记录 | V3 字面不通过；信息需切 Tab 才可见 | 确认后改文档，或重构为并列卡片 |
| D-2 | V3 头部「3 名信贷员」 | 「在职 3 人 · 离职 1 人」 | 文案 | 改文档或统一文案 |
| D-3 | I7「该日期适用 V3（2026-01-01 至 2026-11-30）」 | 「V3 · 历史版本」+ 区间 | 文案 | 同上 |
| D-4 | I8「该机构在 2025-03-18 建档，之前无适用口径」 | 「建档前，无适用口径」 | 文案 | 同上 |
| D-5 | I4 放弃弹窗按钮「取消」 | 「继续编辑」 | 文案 | 同上 |
| D-6 | 政策页 `?branch=` | `?branch_id=` | 文档链接不可直接复用 | 改文档（实现与其余页面一致） |
| D-7 | §10.3 落库示例 `021-62583012` | 存 `021-6258 3012` | 文档自相矛盾（同表展示带空格） | 统一文档口径 |

## 三、环境/仓库问题（非本模块缺陷）

- **miniapp 类型漂移**：重新生成 `miniapp/types/api.d.ts` 会产生 3251 行新增（补全登录等基础接口），说明仓库内生成文件长期未更新。本次已回滚，避免把无关变更混入验收。
- **`gen-api.sh` 在沙箱内不可用**：`uv run` 需要写 `~/.cache/uv`，被文件沙箱拒绝（`Operation not permitted`）。手动执行三步等价命令：导出 OpenAPI、`frontend pnpm gen:api`（无 diff）、`miniapp pnpm gen:api`（漂移后回滚）。
- **前端 lint 3 条 warning**：`bank-drawer.tsx:223`、`policy-drawer.tsx:76`、`officer-drawer.tsx:69` 的 `react-hooks/incompatible-library`（React Compiler 跳过），非 error；是否处理另行决定。

## 四、未覆盖

- 暗色模式、768–1023 断点、<1024 抽屉满宽。
- 加载骨架、错误态、403 的故障注入。
- CI 实跑；真机/微信侧与本模块无关。
