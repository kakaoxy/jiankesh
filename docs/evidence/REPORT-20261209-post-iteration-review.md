# 迭代后全维度代码审查报告（2026-12-09）

- 审查范围：过去 12 小时 `main` 上 2 个提交——`a8ed671 feat(order): 放款阶段新增过户资料维护`（功能）、`ac070ff docs: 新增 026 需求文档、验收报告并迁移验收材料至 docs/evidence`（文档/证据）；工作树审查前干净。
- 审查依据：`docs/To-do/026-放款过户资料维护.md`（契约）、`docs/Base/字段清单-*.md`（校验单一来源）、`AGENTS.md`、`DESIGN.md`。
- 方法：三维并行独立审查（前端状态/可访问性、跨端契约与三层校验、真实接口运行态）+ root 按七大维度复核；**每个问题先复现（读码 + 真实请求/Playwright 真点）再修**，不做表面模式匹配。
- 环境：后端 `127.0.0.1:8000`、前端 `127.0.0.1:3000`、PostgreSQL 5433（演示假数据，未使用真实客户信息）。

## 1. 结论

- 发现 **1 项高危（H1：前端日期草稿覆盖他人已保存值）、5 项中危（M1–M3、D1、P1）、8 项低危/合规**，全部已修复；无数据损坏入库、无崩溃、无越权、无密钥泄露。
- 另回写契约文档与实现偏差 8 处、补测试 10 条。
- 修复后基线全绿：后端 `316 passed, 1 skipped`、`ruff check/format` 通过；前端 `tsc --noEmit`、`eslint`（0 error）、`pnpm test` 67 passed；真实接口与 UI 复验 12/12。
- 七个维度逐项结论：类型规范 ✅、依赖与信息防护 ✅、输入校验与权限 ✅、数据库与性能 ✅（锁范围已收敛）、异常与日志 ✅（刷新失败已补提示）、契约一致性 ✅（生成类型零差异、迁移幂等、文档回写）、前后端校验一致性 ✅（见 §4 矩阵）。

## 2. 问题清单（按级别）

| 编号 | 级别 | 维度 | 位置 | 触发场景 | 影响 | 修复 |
|---|---|---|---|---|---|---|
| H1 | 高 | 前端状态/数据完整性 | `transfer-maintenance-card.tsx`（草稿初始化）、`lib/orders/transfer-maintenance.ts` | 卡片挂载期间他人/另一标签页保存了某组日期 → 本卡片任意 refresh（上传/移除/保存另一组）后输入仍是旧值且 meta 误报「有未保存修改」→ 再点保存发出 `PUT {"date":null}` 清掉对方刚存的值 | 数据覆盖/丢失 + 诱导性 dirty | 草稿改为只记录用户编辑过的组；未编辑组跟随服务端；改回同值即丢弃草稿 |
| M1 | 中 | 异常处理 | `card.tsx` 的 `refreshAfterChange`、`use-order-detail.ts:78-101` | 上传 201 后详情刷新 500/断网 | `refresh` 内部吞掉异常并返回 undefined，提示永不出现：toast 说已上传、tile 仍空、重试被 409 卡住且无移除入口 | 检查 `onRefresh` 返回值，失败显式提示「…但页面刷新失败，请手动刷新」 |
| M2 | 中 | 一致性 | `transfer-maintenance-entry.tsx:39,89` | 弹层内填未保存日期 | 组内 pill 变「已维护」，头部仍「0/3」，同屏矛盾 | 卡片上报编辑态计数，弹层头部「已维护 n/3」同口径 |
| M3 | 中 | 日期/时区 | `lib/orders/api.ts:84-95,129` | 浏览器时区非东八区 | 「最近维护」按浏览器本地渲染，与同卡「上传时间」差 8h/跨日，违反 AGENTS §8 | `savedAt` 改用固定 Asia/Shanghai 的 `formatSavedAt` |
| D1 | 中 | 数据保护 | `services/orders/attachments.py` `delete_attachment` | 订单已放款后删除附件 | 026 把 `DELETE_ATTACHMENT` 扩到 `disbursed` 后，**连带放开**了放款前报单/签单/审批资料删除（此前锁定） | 订单 `disbursed` 时只允许删 `attachment_stage='disbursed'` 资料，其余 409/`40930`「已放款订单只能移除放款阶段资料」 |
| P1 | 中 | 数据库/性能 | `services/orders/attachments.py:create_attachment` | 任意上传（含报单阶段） | 订单行锁跨越文件读取与存储写入（生产 OSS），10MB 上传期间阻塞同订单写操作 | 锁只覆盖五分类单资料位（唯一需要串行化的路径），其余回到既有不加锁行为 |
| L1 | 低 | 错误契约 | `lib/orders/api.ts:321-352` | 直连命中 42235/42236/42246 | 上传 helper 抛裸 `Error`，丢弃 `fieldErrors.file` | 改抛 `ApiError`（复用 `apiErrorFromResponse`） |
| L2 | 低 | 交互 | `card.tsx` | 保存中点击其它组保存 | 静默丢弃、按钮仍可点 | 保存中禁用其它组保存按钮 |
| L3 | 低 | 交互 | `card.tsx` | 保存请求在途时改日期 | 回包覆盖刚输入的新草稿 | 仅当草稿仍等于提交值时清除 |
| L4 | 低 | 可访问性 | `overlay-panel.tsx:108,153` | 维护弹层内再开附件预览 | 两个 Dialog 共用 `#overlay-panel-description`，`aria-describedby` 指错 | 标题/描述 id 改 `useId()` 生成（抽屉保留 `drawer-title` 以兼容既有 e2e 选择器） |
| L5 | 低 | 可维护性 | `lib/orders/transfer-maintenance.ts`、`api.ts`、`types.ts` | 静态 | 孤儿导出 `transferGroupName`/`groupDefinition`、未被消费的 `uploadedByName` 映射 | 删除 |
| L6 | 低 | 文案 | `card.tsx` 三处 catch、`submission.ts` | 断网 | toast 直接显示「Failed to fetch」 | 网络级失败固定中文「网络异常，请稍后重试」 |
| L7 | 低 | 测试缺口 | `lib/orders/transfer-maintenance.ts` | — | 新增纯函数模块与 `maintain_transfer` 无单测 | 新增 9 条单测（状态三档/草稿语义/日期边界/时区/空快照） |
| L8 | 低 | 文档一致性 | 026/017/字段清单 | — | 见 §3 文档回写 | 已回写 |

## 3. 契约与文档回写（审查确认的口径偏差）

| 项 | 原文档 | 实现/实测 | 处理 |
|---|---|---|---|
| 列表字段 | 026 §5.3.1/AC-20「列表不返回 `transfer_maintenance`」 | 列表项恒为 `null`（与 `attachments: []` 同模式） | 回写文档为「列表为 null，不携带维护数据」 |
| 日期格式非法 | §5.3.5「非法 → 42245」 | 格式不可解析由 Pydantic 返回 `42201`（中文 message + `fieldErrors.date`），范围越界才 `42245` | 拆表：格式非法 `42201`、越界 `42245`；补断言 |
| `path.group` | §6「Pydantic `Literal[...]`」 | 路由为 `str` + 服务层映射 → `42244`（若用 Literal 会变 `42201`，与 AC-21 冲突） | 回写为 `str` + 服务层 `42244` |
| 单资料位守卫 | §5.3.3「该订单 `stage=disbursed`」 | 实际按**上传阶段** `stage=disbursed` 判定（与 017「资料阶段≠订单阶段」一致） | 回写措辞 |
| 请求体缺省 | §5.3.2「字段可选、`null` 表示清空」 | `{}` 等同 `null`（覆盖式 PUT） | 明确写入契约并补测试 |
| 多文件口径 | 字段清单/017「同一阶段同一分类支持多文件」 | 五分类单资料位各一份（`42246`） | 标注为例外 |
| 删除口径 | 017 仍写「仅 dispatch/sign/approval 可删」、13 分类 | 已扩到 `disbursed`（限本阶段）、14 分类 | 回写 017 四处 + 字段清单 |
| 日期边界单一来源 | 仅在 026 正文 | AGENTS §8 要求以 Base 字段清单为准 | 新增 `字段清单-资料归档 §2.2`（三日期 + 边界 + 单资料位 + 状态派生），`字段清单-案件进度` 补链接 |

## 4. 前后端校验一致性矩阵（变更字段）

| 字段 | 规则 | 字段清单 | 前端 | Pydantic | Service | 结论 |
|---|---|---|---|---|---|---|
| `transfer_date`/`cert_date`/`release_date` | 选填、`2000-01-01 ≤ d ≤ today` | §2.2（本次新增） | `transferDateError`（Asia/Shanghai 今日） | `date \| None`（只做类型，格式非法 `42201` + `fieldErrors.date`） | 越界 `42245` + `fieldErrors.date` | 一致（边界同值；分层分工已写入文档） |
| `path.group` | `transfer｜certificate｜release` | 026 §5.3.2 | `TransferGroupKey` union，调用点固定 | `str` | 映射表 → `42244` | 一致 |
| `file` | ≤10MB、JPG/PNG/WebP/PDF | 字段清单-资料归档 §1/§3 | `validateAttachmentFile`（10MB/4 类型） | `UploadFile` | 扩展名/声明 MIME/魔术字/大小 → `42235`/`42236`/`42246`，均带 `fieldErrors.file` | 一致（文案已对齐） |
| `stage` | 固定 `disbursed` | 026 §5.3.3 | 常量 `"disbursed"` | `AttachmentStage` Form | 阶段×分类白名单 + 生命周期 | 一致 |
| `category` | 五分类 | 026 §5.2 + 字段清单 14 类 | 由服务端 `slots` 键驱动 | `AttachmentCategory`（14） | 矩阵 + 单资料位守卫 `42246`；DB CHECK 14 值 | 一致 |

## 5. 修复提交（按功能分批）

| commit | scope | 内容 | 复验 |
|---|---|---|---|
| `98be82c` | order（后端） | 放款后删除限定本阶段资料；上传锁收敛；42235 文案；补测（删除范围、42201 契约、`{}` 语义） | `pytest tests/ -q` → 316 passed；`pytest tests/test_transfer_maintenance.py -q` → 11 passed；ruff 通过 |
| `2c6acb6` | order（前端） | H1 草稿语义；M1 刷新失败提示；M2 弹层计数；M3 时区；L1–L7（ApiError/互斥/竞态/useId/死代码/中文文案/单测） | `tsc`、`eslint` 0 error、`pnpm test` 67 passed；Playwright 真点复验 12/12 |
| （本次） | docs | 026/017/字段清单回写 + 本报告与证据索引 | 文档链接与证据文件已入库 |

## 6. 复验证据

- 命令行基线：`docs/evidence/test-output/20261209-review-baseline.txt`（pytest/ruff/tsc/eslint/pnpm test 原样输出）。
- UI 复验（Mock 网络、不写库）：`docs/evidence/test-output/20261209-review-ui-fixes.json`（12/12：H1 日期跟随服务端且保存提交服务端值、M2 弹层计数 0→1、M3 UTC 浏览器仍显示 `12-09 08:54`、M1 刷新失败提示、L2 保存互斥、L4 无重复 id）。
- 只读 UI 巡检：`docs/evidence/test-output/20261209-review-ui-readonly.json`（18/18：详情入口/弹层三组/保存与上传 aria-label/Esc 焦点回入口/390 无横向溢出/放款页卡片文案与日期边界/客户信息仅「其他材料」/无控制台报错）。
- 真实接口运行态（修复前基线，86 条断言）：`tmp/review/runtime-report.md`（FAIL 仅列表字段与 42201 码值两项，已在 §3 回写）。
- 审查过程记录：`tmp/review/frontend-report.md`、`tmp/review/contract-report.md`（临时文件，按约定不入库）。

## 7. ⚠️ 未覆盖 / 不确定

- ⚠️ H1 的「双写者并发」用请求拦截复现同一前端代码路径，未在开发库制造真实双浏览器并发写；结论基于前端状态机行为与真实 API 契约。
- ⚠️ 迁移 `downgrade`/重复 `upgrade` 未实跑（避免破坏共享开发库）；幂等结论来自代码分析 + 当前库已 applied 状态。
- ⚠️ 非东八区真机浏览器只验证了时区渲染（Playwright `timezoneId=UTC`），未做完整业务回归。
- ⚠️ 小程序端本需求无页面/交互，只验证生成类型随 OpenAPI 更新（重新生成零差异），未做运行态验证（MP-01/G2）。
- ⚠️ 视觉 1:1（像素/暗色对比度）沿用 026 验收报告 F8 结论，本轮未重跑逐像素比对。
