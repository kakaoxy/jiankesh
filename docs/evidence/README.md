# 验收证据与报告（docs/evidence）

所有验收报告、问题清单、命令行证据统一存放于此；项目根目录不再保留 `acceptance/`。
截图/录屏属于运行时产物，仍放 `tmp/acceptance-screenshots/`、`tmp/acceptance-recordings/`（不入库）。

## 目录约定

- `REPORT-<日期>-<模块>.md`：验收报告（结论、AC 结果表、证据索引、修复记录、阻塞项）。
- `findings-<日期>-<模块>.md`：问题清单（缺陷、严重级、修复与复验记录）。
- `test-output/`：命令输出与结构化结果（pytest/ruff/tsc/lint、curl/psql、Playwright JSON 等）。
- `ui/`：本仓库历史验收用 Playwright 用例（只读归档）。
- `api_check.py`、`playwright.config.ts`：历史验收脚本/配置（只读归档）。

## 现有报告

- [REPORT.md](REPORT.md)：合作银行模块（2026-12-05 迭代，历史归档）
- [REPORT-20261205-bank-policy-tiers.md](REPORT-20261205-bank-policy-tiers.md)：银行返点档位
- [REPORT-20261205-mortgage-order-e2e.md](REPORT-20261205-mortgage-order-e2e.md)：按揭订单 E2E
- [REPORT-20261209-026-transfer-maintenance.md](REPORT-20261209-026-transfer-maintenance.md)：放款过户资料维护（026）
- [findings-026-transfer-maintenance.md](findings-026-transfer-maintenance.md)：026 问题清单
- [REPORT-20261209-post-iteration-review.md](REPORT-20261209-post-iteration-review.md)：迭代后全维度代码审查（2026-12-09，含修复提交与 UI/命令行复验证据）
- [REPORT-20261210-027-required-only-flow.md](REPORT-20261210-027-required-only-flow.md)：报单门店必填与商贷/公积金拆分展示（027，只填必填全流程验收，2026-12-10）
- [REPORT-20261210-029-property-address.md](REPORT-20261210-029-property-address.md)：签单确认新增物业地址（029，实施与验证，2026-12-10）
- [REPORT-20261210-030-commercial-amount-and-sales-access.md](REPORT-20261210-030-commercial-amount-and-sales-access.md)：商贷必填、报单人详情访问与金额展示口径（030，实施与验证，2026-12-10）
- [REPORT-20261210-031-policy-tags.md](REPORT-20261210-031-policy-tags.md)：销售政策全链路突出显示与签单弹窗补政策（031，实施与验证，2026-12-10）
- [REPORT-20261210-post-iteration-review-031.md](REPORT-20261210-post-iteration-review-031.md)：迭代后全维度代码审查（2026-12-10，覆盖 031 两个提交，含弹窗 E2E 恢复、合计口径对齐与「未知不当 0」修复）
- [REPORT-20261210-post-iteration-review.md](REPORT-20261210-post-iteration-review.md)：迭代后全维度代码审查（2026-12-10，覆盖 027/028 四个提交，含 H1 修复、校验矩阵与 UI/命令行证据）
- [REPORT-20261210-post-iteration-review-030.md](REPORT-20261210-post-iteration-review-030.md)：迭代后全维度代码审查（2026-12-10，覆盖 030 三个提交：纯公积金金额选填误拒、只读业务确认状态失真等 2 高 1 中低危修复，含校验矩阵与真实接口/浏览器证据）
- [REPORT-20261212-033-validation-fix.md](REPORT-20261212-033-validation-fix.md)：033 前后端字段校验一致性修复（问题存在性核验、修复内容与自动化验证，2026-12-12）
- [REPORT-20261216-048-finance-order.md](REPORT-20261216-048-finance-order.md)：财务订单模块设计稿落地（048/049：财务订单总览与详情、批量垫付补贴、单笔回款/付款、银行/员工结算、到期提醒、21 列导出；2026-12-16，含后端 426 passed、前端 build 与 E2E 证据及未覆盖项）
- [REPORT-20261216-post-iteration-review.md](REPORT-20261216-post-iteration-review.md)：迭代后全维度代码审查（2026-12-16，覆盖最近 12 小时 26 个提交：044 取消员工对公补贴、046 第二销售人、048/049 财务订单模块；5 高危 + 31 中低危修复、校验一致性矩阵、修复提交 `8f440de`/`b33d5a1`/`29443ea`/`1b67b49`/`f76ff9b`、后端 461 passed、前端 build 与浏览器复验证据）
- [REPORT-20261216-post-iteration-review-round2.md](REPORT-20261216-post-iteration-review-round2.md)：迭代后全维度代码审查第二轮（2026-12-16，覆盖最近 6 小时 23 个提交 `62fd62b..e78022d`：046 第二销售人、047 财务措辞、048/049 财务订单与上一轮修复复核；2 高危 + 12 中危/中低 + 5 低危残留缺陷修复、校验一致性矩阵、修复提交 `0baa5fa`/`69086c8`/`731c0a8`/`3b63f63`/`4f46242`、后端 477 passed、前端 100 passed/build、浏览器 89/89 与独立审查证据）
- [REPORT-20261216-post-iteration-review-round3.md](REPORT-20261216-post-iteration-review-round3.md)：迭代后全维度代码审查第三轮（2026-12-16，覆盖最近 5 小时 23 个提交 `171e1f0..0313b7b`：048/049 财务订单与 046/订单/API 修复复核；3 高危 + 2 中危 + 12 低危缺陷修复、校验一致性矩阵、修复提交 `29f9d5b`/`bbf7073`/`4b63272`/`4a213b0`、后端 498 passed、前端 100 passed/build、8 个真实浏览器 mock 回归脚本与独立审查证据）
- [REPORT-20261216-full-experience.md](REPORT-20261216-full-experience.md)：全角色全模块黑盒体验（2026-12-16，PC 报单人/跟单人/财务 + 微信开发者工具 CLI 双角色；完整走通报单→派单→签单→审批→放款→业务确认→完结→财务回款付款/结算/提醒/导出，含关键对账、权限疑点、UI/文案缺陷、数据保留清单与未覆盖项）
- [REPORT-20261216-full-experience-fix.md](REPORT-20261216-full-experience-fix.md)：全角色体验报告问题核实与修复（2026-12-16/17：P1-01 财务权限回收与迁移 0027、P1-02 小程序跟单工作台 `scope=ops` 数据范围与入口收紧、P2-01 成本文案、P2-02 搜索占位、P2-03 合同价必填标识/校验对齐；含观察项重复 phase、账本 `updated_at` 修复与前后端/实时接口/小程序运行时证据）
- [REPORT-20261217-post-iteration-review.md](REPORT-20261217-post-iteration-review.md)：迭代后全维度代码审查第四轮（2026-12-17，覆盖最近 24 小时 50 个提交 `f1e5197..61840c9`：046/044/048/049 与 scope=ops 修复复核；4 高危（财务 commit 后 5xx 重复付款、纯销售直授写越权、`data_scope=all` 无订单权限读全量 PII、小程序金额回填元级漂移）+ 关键中危修复、校验一致性矩阵、修复提交 `62184dc`/`e36d238`/`88b8f7d`/`594527b`/`cc00a9c`/`95d82c0`、后端 524 passed / 1 skipped、前端 100 passed、OpenAPI NO_DRIFT；含未修复/待产品确认与未覆盖项）
- [REPORT-20261217-residual-fix.md](REPORT-20261217-residual-fix.md)：第四轮审查残留问题复验与修复（2026-12-17：幂等 `request_hash`/40935/超长 key 422/迁移 0028、413 中文 JSON 与 404/405 契约、银行/商户/信贷员域越界 int4、已签单合同价不变量、PC 审批 `disbursement_condition` 映射、a11y/流式提醒/超长文件拆分；财务性能完成增量优化但 O(N) 全量计算仍为残留；后端 558 passed / 1 skipped、前端 100 passed、迁移与 OpenAPI 复验；含修复提交 `dd70bc1`/`d055944`/`5c3271f`/`e8c1dfc`/`f98e2fb`/`939307e` 及拆分提交）
- [REPORT-20261217-post-iteration-review-r7.md](REPORT-20261217-post-iteration-review-r7.md)：迭代后全维度代码审查 r7（2026-12-17 最近 2 小时 11 个提交 `c956caa..38aa1ad`：微信扫码绑定/40165、订单待办/缺资料、排序、小程序按钮；1 高危（缺资料 SQL 跨订单关联）+ 7 中低危修复（首页阶段计数/空列表/竞态、账本 >1000 截断、扫码审计、异常分类、非 ASCII 验签、按钮选择器）+ 修复提交 `f7cd124`/`4e1f9b4`/`1e65887`/`9f5cccf`/`63eeff4`；后端 590 passed / 1 skipped、前端 104 passed/build、小程序 typecheck/test、OpenAPI NO_DRIFT；含残留/未覆盖项）
- [REPORT-20261218-post-iteration-review-r8.md](REPORT-20261218-post-iteration-review-r8.md)：迭代后全维度代码审查 r8（2026-12-18 最近 2 小时 4 个提交 `839aa8d..2477908`：财务回款导入设计稿/后端/前端/文档；3 高危（已入账行重匹配、确认预览集合与锁内 ready 不一致、轮询一次失败永久停摆）+ 16 类中低危修复（closed failed 重试、NUL 500、branch_invalid/公式、额外列丢行、冲突刷新、切换栅栏、401/403/恢复、卡片列表、组件拆分、迁移约束漂移、ZIP/宽表边界等）+ 修复提交 `0748246`/`127d2f8`/docs；后端 595 passed / 1 skipped、前端 104 passed/build、小程序 typecheck/test、gen-api 成功；含校验矩阵与未覆盖项）
- [REPORT-20261218-performance.md](REPORT-20261218-performance.md)：绩效佣金设计稿落地（055/056，2026-12-18）：/performance 五视图、绩效规则/管理人/台账/回调/待扣/汇总、迁移 0030 与内部 hook；后端全量与前端检查、本地真实栈假数据全流程与响应式证据，含边界与未覆盖项。
- [REPORT-20261218-post-iteration-review-r9.md](REPORT-20261218-post-iteration-review-r9.md)：迭代后全维度代码审查 r9（2026-12-18 最近 4 小时 8 个提交 `0748246..9daf4dd`：绩效佣金设计稿/Spec/后端/前端/生成类型 + 回款导入 r8 修复；8 高危：补差误记 new、结算/hook 锁序死锁、万元前导零放大、规则切月误存、首屏重试卡死、空支行回归、不可信 dimension、确认快照仅绑行 ID；并修复 20+ 中低危/契约/迁移/并发/前端状态问题；修复提交 `4ebbf5a`/`817cbf9`/`9c5bd54` + docs；后端/前端/小程序全量基线与 19+3 项临时探针；含校验矩阵与残留/未覆盖项）
- [REPORT-20261219-post-iteration-review-workbench.md](REPORT-20261219-post-iteration-review-workbench.md)：迭代后全维度代码审查 workbench（2026-12-19 最近 2 小时 5 个提交 `fc1e952..4341a90`：工作台设计稿/057/058/后端/生成类型/前端；1 高危（分组写成功后旧月份闭包导致月份数据错位）+ 9 中低危修复（分组弹窗并发旧快照、month 下界 500、group name NUL 500、跨月周-only 银行污染月榜/空态、虚拟行排序、today 同源、self 读放大、aria-controls、姓名快照口径）；修复提交见报告；后端 14 passed + 全量、前端 108 passed/build、gen-api 无漂移；含校验矩阵与未覆盖项）
- [REPORT-20261222-post-iteration-review.md](REPORT-20261222-post-iteration-review.md)：迭代后全维度代码审查（2026-12-22 最近 2 小时 7 个提交 `d2a0a4e..f790a3c`：061 报单提醒直达订单/预约单号、062 小程序微信快捷登录；5 高危（非认领收件人 403 死路、退出与在途续期竞态、冷启动强制改密绕过与列表/统计未拦截、XFF 伪造绕过限流/桶无界、httpx URL 日志泄露微信凭据）+ 16 中低危修复、校验矩阵与 422 冒烟、修复提交见报告；含残留/未覆盖项）
- [REPORT-20261222-065-backup-mail.md](REPORT-20261222-065-backup-mail.md)：生产数据库每日邮件备份（065）与指标巡检邮件告警（066），2026-12-22：服务器实跑 dump 72 KB/47 表并附件发信成功（用户回执）、恢复演练导入比对、systemd timer 23:30 + 巡检每 5 分钟、双定时器幂等安装、535 授权码故障定位、采集失败告警与 30 分钟节流；含未覆盖项（当晚 23:30 自动投递）
