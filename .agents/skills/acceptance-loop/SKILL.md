---
name: acceptance-loop
description: 在功能开发完成后，新开会话接收功能说明与设计文档（从 docs/Done 归档文档或用户指定的 docs/To-do 文档），用真实运行环境（Browser Use/Computer Use、微信开发者工具、./dev-start.sh 起的开发栈）逐项验收，采集截图/录屏/测试输出作为证据；发现缺陷直接修复并复验，直到全部通过或明确列出阻塞项；验收通过后把对应文档从 docs/To-do 移到 docs/Done。适用于 Next.js + shadcn、FastAPI、PostgreSQL、微信小程序原生、Docker 技术栈。
whenToUse: 用户说“验收一下这个功能”“按文档跑一遍给我看”“截图/录屏证明功能好了”“发现问题直接帮我修”，或功能开发告一段落后需要可审计的交付证据时。
---

# 验收闭环（Acceptance Loop）

## 硬性规则

1. **只验收，不审查代码。** 判断依据是“按文档跑出来的结果”，不是代码风格、命名或实现偏好。代码只作为修复手段，不作为验收对象。
2. **没有证据，不算通过。** 每一个验收项必须有至少一种可复核的输出：截图、录屏、pytest 输出、HTTP 响应、小程序截图/录屏。口头结论无效。
3. **验收项来自文档，不自行扩展范围。** 先列出验收清单并让用户确认，再开始执行；用户没确认前不要批量跑。
4. **发现问题就直接修。** 修复只允许触及验收失败直接相关的文件，不做顺手重构、不扩功能。每修一项，必须重新执行对应的验证命令或截图，用新证据覆盖旧证据。
5. **阻塞项必须显式列出。** 环境缺失、账号权限不足、依赖不可达等无法自行解决的问题，写入报告“阻塞项”，不要静默跳过。
6. **启动必须走 `./dev-start.sh`。** 不要自己拼 `docker compose up -d`、`uvicorn`、`next dev` 的组合；脚本已处理 PostgreSQL 端口读取、DATABASE_URL 构造、alembic 迁移、依赖检查、NO_PROXY。绕过脚本会让环境与开发同学的实际体验漂移。
7. **测试产物不入库。** 截图/录屏/Playwright trace 统一写到 `tmp/acceptance-screenshots/`、`tmp/acceptance-recordings/`（已被 `.gitignore` 忽略）；仓库只允许提交文本证据（命令输出、JSON、日志）。提交前用 `git status` 确认没有图片或压缩包。

## 文档来源约定

- **待验收的功能文档**：优先在 `docs/Done/` 下按文件名或关键词匹配本次功能。这是“已实现归档”的权威来源。
- 如果用户在描述里明确说“刚开发完、文档还在 `docs/To-do/`”，则从 `docs/To-do/` 取该文档作为验收依据；验收通过后**再**执行归档。
- 如果两份目录里都找不到对应文档，停下来向用户要路径，不要凭对话历史臆造验收项。
- 验收开始时，把命中的文档路径写进报告“验收范围”，后续所有验收项必须能追溯到该文档的章节或条目。

## 前置输入

开始前向用户索取或确认以下内容：

- 功能说明与设计文档路径（`docs/Done/<name>.md` 或 `docs/To-do/<name>.md`）。
- 本次改动范围：涉及哪些页面、API、数据库表、小程序页面（可从文档 + `git diff --stat` 交叉确认）。
- 验收环境：默认走 `./dev-start.sh up`；用户明确要求 Docker 全栈部署验证时例外，并在报告中注明环境模式不同。
- 测试数据与账号：至少一组可登录、可触发核心流程的种子数据；不要在验收中编辑用户真实数据。
- 可用工具确认：Browser Use / Playwright MCP 是否已就绪；微信开发者工具 CLI 是否已开启；`docker` / `uv` / `pnpm` 是否可用。

如果工具不可用，先尝试用 Shell 直接启动 Playwright 或对应 CLI 兜底；仍然不可用时，把该验收项标记为“阻塞”，继续跑其他可执行项。

## 阶段 1：启动可验收环境（走 dev-start.sh）

`./dev-start.sh up` 是前台阻塞脚本（末尾 `wait`），并且挂了 EXIT/INT/TERM trap 负责清理前后端进程。Agent 必须后台启动、轮询就绪、结束时按 PID 干净收尾。

### 1.1 后台启动

```bash
mkdir -p tmp docs/evidence
# 后台启动全部（db + backend + frontend），日志落到 tmp/acceptance-dev-start.log
nohup ./dev-start.sh up > tmp/acceptance-dev-start.log 2>&1 &
DEVPID=$!
echo "$DEVPID" > tmp/acceptance-dev-start.pid
echo "dev-start PID: $DEVPID"
```

端口默认 `BACKEND_PORT=8000`、`FRONTEND_PORT=3000`；如果项目 `.env` 或环境变量改过，以 `tmp/acceptance-dev-start.log` 里打印的 `启动后端: http://127.0.0.1:<port>` / `启动前端: http://127.0.0.1:<port>` 为准，别硬编码。

### 1.2 轮询就绪（最多 90s）

脚本内部已等待 PostgreSQL healthy 最多 30s 并跑 `alembic upgrade head`，前后端起来还要一些时间。用 curl 轮询，**加 `--noproxy '*'`**，因为脚本 export 的 `NO_PROXY` 只影响它自己的子进程，不影响 Agent 的 curl，而本机常见 Clash/V2Ray 会把 127.0.0.1 代理走。

```bash
BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"
ready=0
for i in $(seq 1 45); do
  if curl -fsS --noproxy '*' "http://127.0.0.1:${BACKEND_PORT}/docs" >/dev/null 2>&1 \
     && curl -fsS --noproxy '*' "http://127.0.0.1:${FRONTEND_PORT}" >/dev/null 2>&1; then
    echo "environment ready"; ready=1; break
  fi
  sleep 2
done
if [ "$ready" != "1" ]; then
  echo "❌ 环境 90s 内未就绪，查看 tmp/acceptance-dev-start.log 末尾："
  tail -60 tmp/acceptance-dev-start.log
  exit 1
fi
```

从 `tmp/acceptance-dev-start.log` 中提取 `✅ PostgreSQL 已就绪: postgresql+psycopg://...@127.0.0.1:<port>/...` 这一行，记录 `POSTGRES_PORT`，后面用 `psql` 校验落表时会用到。

### 1.3 启动失败时的排查顺序

1. `tail -80 tmp/acceptance-dev-start.log`：脚本对端口占用、Docker 未启动、pnpm/uv 缺失都打印了明确 `❌` 提示，先按提示处理。
2. `./dev-start.sh status`：确认容器和端口占用。
3. `./dev-start.sh logs`：数据库日志；如果只是容器在但迁移失败，日志里会有 alembic 报错。
4. **不要反复重试同一个命令**，也不要绕过脚本改成手动 `uvicorn` / `next dev`。如果脚本本身有 bug，记录到 findings，按“范围外问题”处理，不擅自改脚本。

### 1.4 收尾

验收结束后：

```bash
# 1) 杀掉 dev-start.sh 主进程，触发其 trap 清理前后端子进程
if [ -f tmp/acceptance-dev-start.pid ]; then
  kill "$(cat tmp/acceptance-dev-start.pid)" 2>/dev/null || true
  sleep 3
fi
# 2) 校验 8000/3000 端口确实释放
for p in "${BACKEND_PORT:-8000}" "${FRONTEND_PORT:-3000}"; do
  lsof -ti:"$p" >/dev/null 2>&1 && echo "⚠️ 端口 $p 仍被占用：$(lsof -ti:"$p" | tr '\n' ' ')"
done
# 3) 数据库容器默认保留（与脚本行为一致），验收确有需要再 ./dev-start.sh stop
```

如果 `kill` 后端口仍被占用，兜底 `kill $(lsof -ti:<port>)`，并在报告里注明“trap 未完全清理，已手动兜底”。

## 阶段 2：按栈逐项验收

### 2.1 FastAPI 后端

- 对照文档列出接口验收项：方法、路径、鉴权、请求体、状态码、响应关键字段。
- 先跑项目自带测试，再用 `curl` 或 `httpx` 对文档中的关键路径做**真实调用**（`curl` 同样加 `--noproxy '*'`）。
- 数据库相关功能必须验证写入和读取：从 `tmp/acceptance-dev-start.log` 里拿到 `POSTGRES_PORT`，用 `psql` 或测试接口确认数据落表，不要只看 HTTP 200。

```bash
# 本机直跑的后端（dev-start.sh 方式），在后端 venv 里跑
(cd backend && .venv/bin/python -m pytest -q)
```

如果测试需要真实服务已就绪，直接跑；如果报连接被拒，先确认 1.2 的就绪轮询已通过，再判定。

### 2.2 Next.js + shadcn 前端（Browser Use / Computer Use）

用 Playwright MCP 或 Computer Use 的浏览器能力执行，目标地址是 `http://127.0.0.1:${FRONTEND_PORT}`。**每一项都要截图，不能只凭 DOM 检查通过就判定通过**。

必须覆盖的维度：

- **文档列出的每个流程**：进入页面 → 操作 → 断言结果 → 截图。
- **多视口**：至少桌面 `1920×1080` 和移动 `390×844`。shadcn 组件在小屏上的溢出、换行、弹窗错位是高频问题。
- **空状态、加载状态、错误状态**：文档如果有这些状态，逐个触发并截图；没有明确要求时，至少确认默认页在无数据时不是白屏或未处理异常。
- **关键交互的后续状态**：提交表单后看成功/失败反馈，而不是只看点击动作是否执行。

截图前必须等待明确条件，不要拍加载中的画面：使用 `waitForLoadState('networkidle')` 或等待目标选择器出现。

建议的截图命名（便于报告引用）：

```
tmp/acceptance-screenshots/
  01-dashboard-desktop-1920.png
  02-dashboard-mobile-390.png
  03-create-form-success.png
  04-create-form-validation-error.png
  05-list-empty-state.png
```

如果某个流程跨越多个页面，优先录制一段短 MP4 作为补充证据；BrowserSkill 支持将授权标签页录制为无声 MP4。

### 2.3 微信小程序原生

使用微信开发者工具的 CLI / Skills 能力做自动化截图，不要在模拟器里手动点完只截一张图。官方开发者工具 Skills 支持 `screenshot` 动作并等待选择器；如果使用 `wechat-devtools-mcp` 或类似封装，优先用其 `screenshot`、`preview`、控制台日志能力。

```bash
# 示例：等待目标元素后截图
wechatide -c CodeBuddy -t automation_viewport_action \
  --project ./miniprogram \
  --action screenshot \
  --wait-for-selector .submit-btn \
  --path ./tmp/acceptance-screenshots/mp-submit-success.png
```

小程序验收至少覆盖：

- 文档中列出的页面路由和核心操作路径。
- 调用后端 API 的页面：确认请求成功、加载态、失败提示；小程序连的是 `http://127.0.0.1:${BACKEND_PORT}`，注意微信开发者工具是否勾选了“不校验合法域名”。
- 涉及登录态的页面：使用测试账号，不要用真实用户数据。
- 真机或模拟器差异如果会影响结论，在报告中注明“本次验证基于模拟器/开发者工具”。

如果小程序项目没有配置自动化端口或 AppID 无效，先标记为阻塞，不要反复重试。

## 阶段 3：修复闭环

1. 把阶段 2 的失败项写入 `docs/evidence/findings.md`，每项包含：验收项、预期、实际、证据路径、严重级别（阻塞/高/中/低）。
2. 按严重级别修复：先修阻塞和高，再修中。**低优先级如果属于原有问题而非本次改动引入，可以标注“已记录，不在本次验收范围”**，不要擅自扩大改动。
3. 修复后执行对应验证，**用新截图/新测试输出替换旧证据**，并在 findings 中把状态改为“已修复，已复验”。
4. 修复触及后端接口或数据库时，必须重跑该接口的测试和前端相关流程；修复涉及表结构或迁移时，重跑 `(cd backend && .venv/bin/alembic upgrade head)` 并确认脚本日志里没有迁移报错。**不要重启整套 dev-start.sh 来“碰运气”**；`--reload` 已经会热更，只有依赖变更或进程挂了才需要重启。
5. 如果修复过程中 dev-start.sh 的某个进程死了（`curl` 突然失败），先看 `tmp/acceptance-dev-start.log` 末尾，再决定是否重启脚本；重启后要重跑受影响的所有验收项，旧证据作废。

修复循环的退出条件：

- 所有验收项通过；或
- 剩余项全部属于“阻塞”（环境/权限/外部依赖）或“已记录的范围外问题”。

不得因为“看起来没问题”而跳过未执行的验收项。

## 阶段 4：输出报告 + 文档归档

### 4.1 报告

在 `docs/evidence/` 下生成 `REPORT-<日期>-<模块>.md`（同日多模块并存时必需；单模块可用 `REPORT.md`），必须包含：

- **验收范围**：输入文档路径（`docs/Done/<name>.md` 或 `docs/To-do/<name>.md`）、改动文件清单（`git diff --stat`）、环境模式（`dev-start.sh up`，附 `POSTGRES_PORT` / 前端端口）、工具版本（Playwright/微信开发者工具）。
- **验收清单与结果表**：每项一行，结果用 `通过 / 失败 / 已修复 / 阻塞 / 范围外`。
- **证据索引**：截图路径、录屏路径、pytest 输出路径、关键 curl 响应、`tmp/acceptance-dev-start.log` 关键片段（尤其 PostgreSQL 就绪那行）。
- **修复记录**：修了什么文件、原因、复验证据。
- **未通过项与阻塞项**：明确列出，不要埋没在正文里。
- **结论**：一句话说明“按文档是否可交付”，以及剩余风险。

目录结构示例：

```
docs/evidence/
  REPORT-<日期>-<模块>.md
  findings-<日期>-<模块>.md
  test-output/
```

截图/录屏放 `tmp/acceptance-screenshots/`、`tmp/acceptance-recordings/`，报告中按相对路径引用；禁止把图片、录屏、trace 提交到仓库。

### 4.2 文档归档

如果验收文档来自 `docs/To-do/<name>.md` 且**全部验收项通过（无失败、无阻塞）**：

1. 向用户确认后再执行 `git mv docs/To-do/<name>.md docs/Done/<name>.md`（或普通 `mv`，视仓库是否要求 `git mv`）。
2. 在报告“结论”下追加一行：`已归档：docs/To-do/<name>.md → docs/Done/<name>.md`。
3. 如果存在“已修复”的项但仍有阻塞项，**不要移动**，在报告中说明“存在阻塞项，未归档”，由用户决定。

如果验收文档本来就在 `docs/Done/`，跳过本步，报告里注明“文档已在 Done 目录”。

## 常见坑

- **`./dev-start.sh up` 前台阻塞**：不能在主对话里同步执行，必须 `nohup ... &` + PID 文件；否则会话卡死。
- **kill 主进程后端口仍占用**：正常情况 trap 会清理前后端子进程；如果 `exec` 替换后的进程没被回收，用 `lsof -ti:<port>` 兜底 kill，并记录到报告。
- **Agent 自己的 curl 走了代理**：脚本 export 的 `NO_PROXY` 不传递到 Agent 的 shell，所有 curl 显式加 `--noproxy '*'`。
- **POSTGRES_PORT 不是 5432**：脚本会优先从 `.env` 读，再读 `backend/.env` 的 `DATABASE_URL`，最后默认 5432。不要硬编码 5432 去做 `psql` 校验，从 `tmp/acceptance-dev-start.log` 的就绪行里取实际端口。
- **Playwright 截到 loading 画面**：截图前必须 `waitForLoadState` 或等待业务选择器；否则证据没有意义。
- **只截桌面不截移动**：shadcn 的响应式问题在窄视口才暴露，至少覆盖一个移动视口。
- **小程序只跑模拟器就下结论**：如果功能依赖真机能力（支付、扫码、定位），在报告中注明验证边界，不要伪装成完整通过。
- **修复时顺手重构**：这会让验收范围失控，也会让“复验证据”无法对应原验收项。修复只改直接相关文件。
- **擅自改 dev-start.sh**：脚本是开发同学的共享入口，验收过程中发现脚本 bug 只记录、不直接改；需要改时单独提交给用户确认。

## 调用示例

用户在新会话中说：

> 功能已经开发完了，文档在 `docs/To-do/checkout.md`。请按文档验收，用 `./dev-start.sh` 起环境，Browser Use 跑前端、pytest 跑后端、微信开发者工具跑小程序端，截图和报告给我。发现问题直接修。全部通过后把文档归档到 Done。

Agent 应加载本 Skill，先命中 `docs/To-do/checkout.md`、输出验收清单让用户确认，再按阶段 1（`nohup ./dev-start.sh up` + 轮询）→ 2 → 3 → 4 执行，最终交付 `docs/evidence/REPORT-<日期>-<模块>.md`、证据目录，并在用户确认后执行 `docs/To-do/checkout.md → docs/Done/checkout.md` 的归档。
