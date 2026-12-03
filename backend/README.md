# backend

房屋交易按揭订单管理系统后端（FastAPI + PostgreSQL）。

## 本地开发

```bash
# 1. 启动数据库（仓库根目录）
docker compose up -d db

# 2. 安装依赖
uv sync

# 3. 数据库迁移
uv run alembic upgrade head

# 4. 启动服务（http://127.0.0.1:8000，文档 /docs）
uv run uvicorn app.main:app --reload --port 8000
```

## 校验

```bash
uv run ruff check .
uv run ruff format --check .
uv run pytest
```

## OpenAPI

```bash
uv run python scripts/export_openapi.py
```

导出 `backend/openapi.json`；三端类型请在仓库根目录执行 `./scripts/gen-api.sh`。
