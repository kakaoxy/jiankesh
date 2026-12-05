from functools import lru_cache

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """应用配置，优先级：环境变量 > backend/.env > 默认值。"""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "间客权证 API"
    app_version: str = "0.1.0"
    environment: str = "local"
    api_v1_prefix: str = "/api/v1"
    database_url: str = "postgresql+psycopg://jiankesh:jiankesh_dev@127.0.0.1:5432/jiankesh"
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    # 认证与会话（T#AUTH-01：阈值可由环境变量覆盖）
    app_origin: str = "http://localhost:3000"
    cookie_secure: bool = False
    session_cookie_name: str = "jk_session"
    session_hours: int = 12
    session_remember_days: int = 30
    auth_max_failed_attempts: int = 5
    auth_lock_minutes: int = 5
    auth_login_rate_limit: int = 20
    auth_login_rate_window_minutes: int = 15
    auth_change_password_rate_limit: int = 5
    auth_change_password_rate_window_minutes: int = 5
    auth_change_phone_rate_limit: int = Field(default=5, ge=1, le=60)
    auth_change_phone_rate_window_minutes: int = Field(default=5, ge=1, le=60)
    auth_hmac_secret: str = "jiankesh-local-auth-hmac"
    bcrypt_cost: int = 12

    # 用户管理（阶段 3）
    user_export_max_rows: int = 10_000
    user_reset_password_rate_limit: int = 20
    user_reset_password_rate_window_minutes: int = 15

    # 操作日志（阶段 5）
    audit_retention_days: int = 180
    audit_export_max_rows: int = 50_000
    audit_export_dir: str = "tmp/audit-exports"
    audit_export_concurrent_limit: int = 3
    audit_export_download_minutes: int = 10
    audit_export_task_retention_days: int = 7
    audit_export_poll_seconds: int = 2
    audit_stats_timezone: str = "Asia/Shanghai"

    # 按揭订单附件（T#OSS：开发环境本地存储，生产替换为对象存储）
    order_attachment_dir: str = "var/order-attachments"
    order_attachment_max_bytes: int = 10 * 1024 * 1024

    # 监控指标（阶段 6）：Token 为空时 /metrics 返回 404，不默认暴露内部计数。
    metrics_token: str = ""

    # 初始管理员：密码只从未入库的 backend/.env / 部署环境变量读取，仓库不提供默认密码。
    initial_admin_account: str = "admin"
    initial_admin_password: str = ""

    initial_admin_name: str = "陈知行"
    initial_admin_phone: str = "13800000000"

    @model_validator(mode="after")
    def _guard_production_secrets(self) -> "Settings":
        if self.environment != "production":
            return self
        if self.auth_hmac_secret == "jiankesh-local-auth-hmac" or len(self.auth_hmac_secret) < 32:
            raise ValueError("生产环境 AUTH_HMAC_SECRET 必须是至少 32 位的随机值")
        if not self.cookie_secure:
            raise ValueError("生产环境 COOKIE_SECURE 必须为 true")
        if "jiankesh_dev" in self.database_url:
            raise ValueError("生产环境 DATABASE_URL 仍在使用开发默认口令")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
