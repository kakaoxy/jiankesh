from functools import lru_cache
from typing import Literal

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
    auth_wechat_login_rate_limit: int = Field(default=30, ge=1, le=300)
    auth_wechat_login_rate_window_minutes: int = Field(default=5, ge=1, le=60)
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

    # 按揭订单附件：开发默认本地磁盘；生产强制 OSS（见 storage_backend 校验）。
    order_attachment_backend: Literal["local", "oss"] = "local"
    order_attachment_dir: str = "var/order-attachments"
    # 038：单文件上限放宽到 50MB（三端与 docs/Base/字段清单-资料归档.md 同口径）。
    order_attachment_max_bytes: int = 50 * 1024 * 1024
    # 049：财务收付款凭证/附件上限 10MB（独立于订单附件 50MB 口径）。
    finance_voucher_max_bytes: int = 10 * 1024 * 1024
    # 阿里云 OSS：生产使用同地域内网 endpoint；AccessKey 只从环境变量读取。
    oss_endpoint: str = ""
    oss_bucket: str = ""
    oss_access_key_id: str = ""
    oss_access_key_secret: str = ""
    oss_attachment_prefix: str = "order-attachments"

    # 监控指标（阶段 6）：Token 为空时 /metrics 返回 404，不默认暴露内部计数。
    metrics_token: str = ""

    # 服务号微信通知（042）：报单后向具备跟单权限的员工推送模板消息。
    # T#WX-OA-1 ~ T#WX-OA-7：认证服务号资质、网页授权域名、IP 白名单、模板审核、小程序关联、
    # 小程序业务域名与真机联调未完成前保持 false，链路照常写库但不外发（C4）。
    wechat_oa_enabled: bool = False
    wechat_oa_appid: str = ""
    wechat_oa_appsecret: str = ""
    wechat_oa_template_id: str = ""
    # 公众号「设置与开发 → 基本配置 → 服务器配置（消息推送）」的令牌与消息加解密密钥：
    # 扫码关注事件靠它验签/解密（WX-OA-10）。Token 自定、EncodingAESKey 为 43 位。
    wechat_oa_push_token: str = ""
    wechat_oa_aes_key: str = ""
    # 小程序 AppID 不入库（2026-12-22）：留空时回退 WECHAT_MINIAPP_APPID（同一小程序），
    # 两者都为空且开关开启时启动失败，避免模板消息悄悄丢失订单跳转。
    wechat_oa_miniprogram_appid: str = ""
    # 仅旧记录/缺省兜底页；新报单通知按订单生成 pages/order/detail/index?id=…&mode=ops。
    wechat_oa_miniprogram_page: str = "pages/ops/index/index"
    wechat_oa_send_interval_seconds: int = Field(default=10, ge=1, le=300)
    wechat_oa_batch_size: int = Field(default=50, ge=1, le=500)
    wechat_api_base: str = "https://api.weixin.qq.com"

    # 小程序微信快捷登录：独立于服务号，缺省为空时只关闭快捷登录，不影响密码登录。
    # T#WX-MP-1：真实小程序凭据与真机 wx.login 联调待补，不能用本地 mock 代替真机结论。
    wechat_miniapp_appid: str = ""
    wechat_miniapp_appsecret: str = ""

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

    @model_validator(mode="after")
    def _guard_attachment_backend(self) -> "Settings":
        if self.order_attachment_backend == "local":
            if self.environment == "production":
                raise ValueError("生产环境必须设置 ORDER_ATTACHMENT_BACKEND=oss")
            return self

        missing = [
            name
            for name, value in (
                ("OSS_ENDPOINT", self.oss_endpoint),
                ("OSS_BUCKET", self.oss_bucket),
                ("OSS_ACCESS_KEY_ID", self.oss_access_key_id),
                ("OSS_ACCESS_KEY_SECRET", self.oss_access_key_secret),
            )
            if not value.strip()
        ]
        if missing:
            raise ValueError(f"OSS 存储缺少必填配置：{', '.join(missing)}")
        if not self.oss_endpoint.startswith("https://"):
            raise ValueError("OSS_ENDPOINT 必须以 https:// 开头")
        if ".." in self.oss_attachment_prefix:
            raise ValueError("OSS_ATTACHMENT_PREFIX 不能包含 ..")
        if f"//{self.oss_bucket}." in self.oss_endpoint:
            raise ValueError("OSS_ENDPOINT 只填地域域名，不要包含 bucket 名称")
        return self

    @model_validator(mode="after")
    def _guard_wechat_oa(self) -> "Settings":
        if not self.wechat_oa_enabled:
            return self
        missing = [
            name
            for name, value in (
                ("WECHAT_OA_APPID", self.wechat_oa_appid),
                ("WECHAT_OA_APPSECRET", self.wechat_oa_appsecret),
                ("WECHAT_OA_TEMPLATE_ID", self.wechat_oa_template_id),
                ("WECHAT_OA_PUSH_TOKEN", self.wechat_oa_push_token),
                ("WECHAT_OA_AES_KEY", self.wechat_oa_aes_key),
            )
            if not value.strip()
        ]
        if missing:
            raise ValueError(f"服务号通知已启用但缺少配置：{', '.join(missing)}")
        if not (self.wechat_oa_miniprogram_appid or self.wechat_miniapp_appid).strip():
            raise ValueError(
                "服务号通知已启用但缺少小程序 AppID："
                "请设置 WECHAT_OA_MINIPROGRAM_APPID 或 WECHAT_MINIAPP_APPID"
            )
        if not self.wechat_api_base.startswith("https://") and self.environment == "production":
            raise ValueError("WECHAT_API_BASE 必须以 https:// 开头")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
