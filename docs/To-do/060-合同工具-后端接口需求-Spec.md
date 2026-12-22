# 060 合同工具后端接口需求 Spec

- 状态：🧪 验收中（2026-12-21 已实现并验证，待业务验收）
- 日期：2026-12-21
- 关联：[059 合同工具设计稿落地 Spec](059-合同工具-设计稿落地-Spec.md) · [合同工具移植规格](contract-tool/SPEC.md) §3.4 · 设计稿 `designs/contract-tool/project/Handoff.dc.html`
- 落地端：FastAPI `backend/`；只读接口 + 随应用发布的静态附件资源。

## 1. 目标与边界

为 PC 端「合同工具 → 协议等文件」提供真实的文件目录与受控下载：

1. 新增 `GET /api/v1/contract-tool/files`：返回 4 组 49 项的只读目录（48 项可下载、1 项禁用占位），目录由后端代码内配置维护。
2. 新增 `GET /api/v1/contract-tool/files/{file_id}/download`：校验登录后以附件流返回文件，下载名统一带扩展名（RFC 5987 UTF-8 中文名）。
3. 把 `docs/To-do/contract-tool/files/` 下 48 个附件复制到后端运行时资源目录随版本发布；B6「商用税费计算表」不提供文件。
4. **不新增权限键、不改角色矩阵 / 默认权限、不建表、不写迁移、不写审计、不改任何既有接口路径 / 入参 / 响应 / 计算逻辑**；不接入对象存储（模板为随版本发布的只读静态资源）。

## 2. 认证与权限（2026-12-22 修订：管理员 + 签约员角色）

> 原口径为「全体已登录用户」（2026-12-21）。用户 2026-12-22 要求合同工具仅对签约员角色开放，并确认**管理员始终可用**；详见 [063](063-新增签约员角色与合同工具授权.md)。本节取代原 §2。

- 两个接口都要求已登录且已改初始密码，并满足「角色代码为 `admin` 或 `contract_signer`」：路由以 `dependencies=[Depends(require_contract_tool_access)]` 声明（`require_password_changed` 在依赖内先执行），不调用 `require_permission(业务权限键)`。
- 未登录 / 会话失效 → 既有 `AppError("未登录或登录已过期", code=40101, status_code=401)`；未改初始密码 → 既有 `40303`（先于角色校验）；无角色 → `AppError("合同工具仅对签约员角色开放", code=40301, status_code=403)`；错误响应沿用全局 `{"code": ≠0, "message": "..."}` 契约。
- 角色授权既是 D1 口径也是唯一实现：**不新增权限键、不改角色矩阵**；签约员为内置角色（`is_builtin=true`、`data_scope=self`、默认无业务权限），由迁移 `20261222_0033` 幂等种入。
- 不写审计日志；无写操作、无幂等键。

## 3. 接口契约

统一前缀 `/api/v1`（由 `api_router` 统一挂载，路由 `prefix="/contract-tool"`，`tags=["contract-tool"]`），并加入 `backend/app/api/router.py` 的 include 列表。

### 3.1 `GET /api/v1/contract-tool/files`

- 响应 `200 application/json`，`response_model=ContractToolFileCatalogResponse`。
- Pydantic（`backend/app/schemas/contract_tool.py`，与 ORM 分离，全字段注解）：

```python
class ContractToolFileResponse(BaseModel):
    id: str                 # "A1" … "D6"，含禁用的 "B6"
    name: str               # 展示名称，如 "间客主条款"
    download_name: str      # 下载文件名（含扩展名），如 "间客签约条款2019版【定稿】.docx"；禁用项给 "商用税费计算表.xlsx"
    ext: str                # 大写扩展名：DOC / DOCX / XLSX / PDF / JPG
    enabled: bool           # B6=false，其余=true
    size_bytes: int | None  # 启用项为实际字节数；禁用项为 null
    download_url: str | None  # 启用项 "/api/v1/contract-tool/files/{id}/download"；禁用项 null

class ContractToolFileGroupResponse(BaseModel):
    id: str                 # clauses / forms / common / trading
    title: str
    description: str
    items: list[ContractToolFileResponse]

class ContractToolFileCatalogResponse(BaseModel):
    groups: list[ContractToolFileGroupResponse]
    total_count: int        # 49
    downloadable_count: int # 48
```

- 分组顺序固定：`clauses` → `forms` → `common` → `trading`；组内顺序与下表一致；`total_count` / `downloadable_count` 由目录计算得出（不写死常量），且与 `groups` 一致。
- 目录配置（`backend/app/services/contract_tool/catalog.py` 或等价模块，纯数据 + 只读函数）：每项含 `id`、`name`、`stored_name`（资源目录内文件名，如 `A1.docx`；B6 为 None）、`download_name`、`ext`、`enabled`；`size_bytes` 在请求时按资源文件 stat 计算（文件缺失时启动/测试暴露，不得静默伪造大小）。禁用项 B6：`name="商用税费计算表"`, `ext="XLSX"`, `enabled=false`, `size_bytes=null`, `download_url=null`, `download_name="商用税费计算表.xlsx"`。
- 示例（截取）：

```json
{
  "groups": [
    {
      "id": "clauses",
      "title": "签约条款及模板",
      "description": "主合同、补充协议与各门店签约模板",
      "items": [
        {
          "id": "A1", "name": "间客主条款",
          "download_name": "间客签约条款2019版【定稿】.docx",
          "ext": "DOCX", "enabled": true, "size_bytes": 24025,
          "download_url": "/api/v1/contract-tool/files/A1/download"
        }
      ]
    }
  ],
  "total_count": 49,
  "downloadable_count": 48
}
```

### 3.2 `GET /api/v1/contract-tool/files/{file_id}/download`

- 路径参数 `file_id` 仅匹配目录中的 id（白名单）；只允许 `enabled=true` 且资源文件存在的项。
- 成功 `200`：返回附件流（`FileResponse` 或等价 StreamingResponse，不把整个文件读入 Python 内存以外的额外副本；文件为静态只读）。
  - `Content-Type` 按扩展名：`.doc` → `application/msword`；`.docx` → `application/vnd.openxmlformats-officedocument.wordprocessingml.document`；`.xlsx` → `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`；`.pdf` → `application/pdf`；`.jpg` → `image/jpeg`。
  - `Content-Disposition: attachment; filename="<ASCII fallback>"; filename*=UTF-8''<percent-encoded download_name>`；`filename*` 必须是目录中的完整中文下载名（含扩展名），按 RFC 5987 用 UTF-8 百分号编码（空格编码为 `%20`，不要用 `+`）。ASCII fallback 可用 `{id}.{ext小写}` 或等价安全名。
  - `Content-Length` 为文件字节数；建议 `Cache-Control: private, no-store` 与 `X-Content-Type-Options: nosniff`。
  - 不得把服务器磁盘路径、绝对路径或目录列表暴露在响应头/响应体中。
- 失败：
  - 未登录 → 401（§2）。
  - 已登录但既非管理员、也无签约员角色 → `403`，`AppError("合同工具仅对签约员角色开放", code=40301, status_code=403)`（§2）。
  - `file_id` 不在目录（含路径穿越尝试如 `../`、大小写不符、带扩展名等）或为禁用项 B6 或资源缺失 → `404`，`AppError("文件不存在或暂未提供", code=40431, status_code=404)`（若 40431 已被占用，选一个未使用的 404xx 并在实现说明中记录；响应必须为 `{"code": ≠0, "message": "文件不存在或暂未提供"}`）。
  - 禁止 500 或返回 JSON 成功体伪装文件。

## 4. 目录与资源

### 4.1 运行时资源

- 资源目录：`backend/app/resources/contract_tool/files/`（随 `backend` 镜像 `COPY . .` 发布；测试与生产同一路径，用 `Path(__file__).resolve()` 定位，不依赖工作目录）。
- 从 `docs/To-do/contract-tool/files/` 原样复制 48 个文件（保持字节完全一致、文件名不变）：A1–A13、B1–B5、B7–B9、C1–C21、D1–D6；**不复制 B6（不存在）**。合计 48 个，约 9.4MB。
- 下载只读取资源目录内由目录配置指定的 `stored_name`；禁止用 `file_id` 直接拼路径或接受 `..` / 绝对路径。

### 4.2 目录清单（唯一来源，49 项）

说明：`B6` 的 `stored_name=None`、`enabled=false`、`download_url=null`、`size_bytes=null`、`download_name="商用税费计算表.xlsx"`；其余 48 项 `enabled=true`、`download_url="/api/v1/contract-tool/files/{id}/download"`。

| 分组 id | 分组名称 | 说明 |
|---|---|---|
| `clauses` | 签约条款及模板 | 主合同、补充协议与各门店签约模板 |
| `forms` | 签约工具表单 | 案件跟踪、卷宗封面、身份核验与税费公示 |
| `common` | 常用文书 | 收据、承诺书、交接书、委托与解约协议 |
| `trading` | 交易中心文书 | 拉产调、身份核验、住房情况与抵押借款 |

| 序号 | id | 展示名称 | 源文件（stored_name） | 下载名 download_name | ext | enabled |
|---|---|---|---|---|---|---|
| 1 | `A1` | 间客主条款 | A1.docx | 间客签约条款2019版【定稿】.docx | DOCX | true |
| 2 | `A2` | 做低协议 | A2.docx | 做低补充条款.docx | DOCX | true |
| 3 | `A3` | 做高协议 | A3.docx | 做高协议不动产买卖合同之补充协议.docx | DOCX | true |
| 4 | `A4` | 网签合同空白模板 | A4.doc | 网签合同空白版.doc | DOC | true |
| 5 | `A5` | 非居签约主条款 | A5.doc | 非居补充条款.doc | DOC | true |
| 6 | `A6` | 动迁线下合同 | A6.docx | 动迁房模板.docx | DOCX | true |
| 7 | `A7` | 车位合同 | A7.doc | 车位补充条款.doc | DOC | true |
| 8 | `A8` | 佳歆【谢守琴】签约款模板 | A8.doc | 光新路佳歆地产合同样张模板.doc | DOC | true |
| 9 | `A9` | 周浦印象生活广场签约所有版本 | A9.doc | 周浦印象生活广场签约所有版本.doc | DOC | true |
| 10 | `A10` | 麦横签约模板 | A10.docx | 麦横线下版合同.docx | DOCX | true |
| 11 | `A11` | 宸乙签约模板 | A11.doc | 宸乙违约+补充+付款协议.doc | DOC | true |
| 12 | `A12` | 房屋买卖合同条款【旭驰版】 | A12.doc | 房屋买卖合同条款【旭驰版】.doc | DOC | true |
| 13 | `A13` | 瑞阳【刘总店】第九、十条 违约责任 | A13.doc | 瑞阳【刘总店】第九、十条 违约责任.doc | DOC | true |
| 14 | `B1` | 案件跟踪卡 | B1.xlsx | 案件跟踪卡.xlsx | XLSX | true |
| 15 | `B2` | 卷宗封面电子版 | B2.xlsx | 卷宗封面电子版.xlsx | XLSX | true |
| 16 | `B3` | 身份核验材料（鉴恪全套） | B3.pdf | 身份核验材料（鉴恪全套）.pdf | PDF | true |
| 17 | `B4` | 网签确认书（手拉手） | B4.docx | 网签确认书（手拉手）.docx | DOCX | true |
| 18 | `B5` | 居间方及合同方不一致确认书 | B5.docx | 居间方及合同方不一致确认书.docx | DOCX | true |
| 19 | `B6` | 商用税费计算表 | — | — | XLSX | false（禁用） |
| 20 | `B7` | 住宅税费公示表 | B7.jpg | 住宅税费公示表.jpg | JPG | true |
| 21 | `B8` | 网签确认书【无居间】 | B8.docx | 网签确认书【无居间】.docx | DOCX | true |
| 22 | `B9` | 网签服务确认书【鉴恪】 | B9.doc | 网签服务确认书【鉴恪】.doc | DOC | true |
| 23 | `C1` | 收款收据 | C1.doc | 收款收据.doc | DOC | true |
| 24 | `C2` | 测试版承诺书 | C2.docx | 测试版承诺书.docx | DOCX | true |
| 25 | `C3` | 承诺书【出售方有代理人】 | C3.doc | 承诺书【出售方有代理人】.doc | DOC | true |
| 26 | `C4` | 承诺书【买售方有代理人】 | C4.doc | 承诺书【买售方有代理人】.doc | DOC | true |
| 27 | `C5` | 上海市居住房屋租赁合同 | C5.doc | 上海市居住房屋租赁合同.doc | DOC | true |
| 28 | `C6` | 承租人放弃优先购买切结书 | C6.doc | 承租人放弃优先购买切结书.doc | DOC | true |
| 29 | `C7` | 房屋家具清单 | C7.doc | 房屋家具清单.doc | DOC | true |
| 30 | `C8` | 房屋交接书 | C8.doc | 房屋交接书.doc | DOC | true |
| 31 | `C9` | 配偶同意出售承诺书（到场版） | C9.doc | 配偶同意出售承诺书（到场版）.doc | DOC | true |
| 32 | `C10` | 配偶同意出售承诺（未到场） | C10.doc | 配偶同意出售承诺（未到场）.doc | DOC | true |
| 33 | `C11` | 租约转让协议 | C11.doc | 租约转让协议.doc | DOC | true |
| 34 | `C12` | 产证等材料收据 | C12.doc | 产证等材料收据.doc | DOC | true |
| 35 | `C13` | 账号确认书 | C13.doc | 账号确认书.doc | DOC | true |
| 36 | `C14` | 公证委托【出售方】 | C14.docx | 公证委托【出售方】.docx | DOCX | true |
| 37 | `C15` | 公证委托【购买方】 | C15.doc | 公证委托【购买方】.doc | DOC | true |
| 38 | `C16` | 中介方承担事宜承诺函 | C16.doc | 中介方承担事宜承诺函.doc | DOC | true |
| 39 | `C17` | 解约协议（买卖合意解除） | C17.doc | 解约协议（买卖合意解除）.doc | DOC | true |
| 40 | `C18` | 解约协议（居间合意解除） | C18.docx | 解约协议（居间合意解除）.docx | DOCX | true |
| 41 | `C19` | 未到场确认(上家) | C19.doc | 未到场确认(上家).doc | DOC | true |
| 42 | `C20` | 未到场确认(下家) | C20.doc | 未到场确认(下家).doc | DOC | true |
| 43 | `C21` | 贷款承诺函 | C21.pdf | 贷款承诺函.pdf | PDF | true |
| 44 | `D1` | 委托书（拉产调） | D1.doc | 委托书（拉产调）.doc | DOC | true |
| 45 | `D2` | 委托书（身份核验） | D2.doc | 委托书（身份核验）.doc | DOC | true |
| 46 | `D3` | 家庭住房情况成员表 | D3.doc | 家庭住房情况成员表.doc | DOC | true |
| 47 | `D4` | 房地产抵押借款合同 | D4.doc | 房地产抵押借款合同.doc | DOC | true |
| 48 | `D5` | 领证声明 | D5.pdf | 领证声明.pdf | PDF | true |
| 49 | `D6` | 涉税表扫描件 | D6.pdf | 涉税表扫描件.pdf | PDF | true |

## 5. OpenAPI 与类型

- 运行 `./scripts/gen-api.sh` 重新导出 OpenAPI 并生成 `frontend/src/types/api.ts`、`miniapp/types/api.d.ts`；只提交这两个生成文件（`backend/openapi.json` 为本地中间产物，按仓库约定不入库）。
- 新接口的 operationId / 响应模型名称以生成结果为准；前端只能使用生成类型（C1）。

## 6. 测试（`backend/tests/test_contract_tool.py`）

使用现有测试 fixture / 登录 helper（参考 `tests/test_workbench.py` 等现有测试的建用户、登录方式；只用假数据）：

1. 目录接口未登录 → 401；未改初始密码账号 → 403/40303；销售等非签约员角色（即使有其它业务权限）→ 403/40301；授予内置签约员角色后 → 200；管理员未分配签约员 → 200（063 口径，证明按角色而非权限键判定）。
2. 目录结构：`total_count == 49`、`downloadable_count == 48`；4 个分组 id / title / description 与顺序正确；各分组条目数 13 / 9 / 21 / 6；首尾项与顺序抽查；所有启用项 `download_url == f"/api/v1/contract-tool/files/{id}/download"`、`size_bytes > 0` 且等于磁盘文件大小；B6 为禁用占位（enabled false、download_url null、size_bytes null、ext XLSX）。
3. 全部 48 个启用项下载：200；`Content-Disposition` 含 `attachment` 与 `filename*=UTF-8''` + 正确编码的 `download_name`（含扩展名，中文名可解码还原）；`Content-Type` 映射正确；响应字节与 `docs/To-do/contract-tool/files/<stored_name>` 源文件一致（sha256 或 bytes 比较）；`Content-Length` 正确。
4. 禁用项 B6 下载 → 404 且响应体 `code != 0`、`message == "文件不存在或暂未提供"`；未知 id、带扩展名 id（`A1.docx`）、路径穿越（`..%2F..%2Fetc%2Fpasswd` 等）→ 404 同契约，不泄露路径。
5. 未登录下载 → 401。
6. 不产生数据库写入 / 审计日志（可按现有测试方式确认无新增记录，或至少接口只读）。

## 7. 验收命令

```bash
cd backend
uv run pytest tests/test_contract_tool.py -q
uv run ruff check .
uv run ruff format --check .
# 回归（视耗时执行全量）
uv run pytest -q
cd ..
./scripts/gen-api.sh
```

- 通过标准：新测试全绿、ruff 无问题、全量 pytest 不回归、gen-api 成功且无生成漂移；`backend/app/api/routes/*` 既有文件除 `router.py` include 外无改动；无新增表 / 列 / 权限键；仅新增内置角色种子迁移 `20261222_0033`（063）。

## 8. 不在本期

- 文件库后台 CRUD / 数据库表 / 上传替换 / 排序管理界面；对象存储迁移；下载审计；文件在线预览；权限细分；任何写接口。


## 9. 实施记录（2026-12-21）

- 已新增 `backend/app/api/routes/contract_tool.py`、`backend/app/schemas/contract_tool.py`、`backend/app/services/contract_tool/{catalog,queries}.py`；`backend/app/api/router.py` 仅新增 include；`backend/app/resources/contract_tool/files/` 48 个附件逐字节同源；`backend/tests/test_contract_tool.py` 14 passed；全量 `uv run pytest -q` 630 passed / 1 skipped；`ruff check .` 与 `ruff format --check .` 通过；`./scripts/gen-api.sh` 成功。
- 实现偏差：40431 已被 `backend/app/services/workbench/groups.py` 的 `CODE_GROUP_NOT_FOUND` 占用，404 错误码用未占用的 **40432**（`AppError("文件不存在或暂未提供", code=40432, status_code=404)`）；下载路由用 `{file_id:path}/download` 转换器，使带斜杠的穿越尝试同样进入处理器并返回统一 404 契约，OpenAPI 路径文本与 §3.2 相同。

## 10. 实施记录（2026-12-22）：授权改为管理员 + 签约员角色

- `backend/app/api/routes/contract_tool.py` 新增 `require_contract_tool_access` 依赖并挂到两个 GET；移除路由体内重复的 `require_password_changed`；响应模型、路径、下载头均不变（OpenAPI 无变化，生成类型无漂移）。
- `backend/app/core/business_permissions.py` 新增 `CONTRACT_SIGNER_ROLE_CODE = "contract_signer"`；新增 `backend/alembic/versions/20261222_0033_contract_signer_role.py`（`ON CONFLICT (code) DO NOTHING`，downgrade 先清 `user_roles` / `role_permissions` 再按 `code + is_builtin` 删除）。
- 验证：`pytest tests/test_contract_tool.py -q` 14 passed；`alembic downgrade -1 && alembic upgrade head` 后角色仍唯一一行；接口证据见 063 §6。
