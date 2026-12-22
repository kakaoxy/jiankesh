"""生产附件存储的启动强校验：缺失或误配 OSS 时必须在启动期失败。"""

import pytest
from pydantic import ValidationError

from app.core.config import Settings

PRODUCTION = {
    "environment": "production",
    "auth_hmac_secret": "a" * 40,
    "cookie_secure": True,
    "database_url": "postgresql+psycopg://user:pass@db:5432/jiankesh",
}
OSS = {
    "order_attachment_backend": "oss",
    "oss_endpoint": "https://oss-cn-shanghai-internal.aliyuncs.com",
    "oss_bucket": "jiankesh-order",
    "oss_access_key_id": "test-ak",
    "oss_access_key_secret": "test-sk",
}


def _settings(**overrides) -> Settings:
    return Settings(_env_file=None, **{**PRODUCTION, **OSS, **overrides})


def test_production_rejects_local_storage():
    with pytest.raises(ValidationError, match="ORDER_ATTACHMENT_BACKEND=oss"):
        Settings(_env_file=None, **PRODUCTION)


def test_oss_backend_requires_access_key():
    with pytest.raises(ValidationError, match="OSS_ACCESS_KEY_ID"):
        _settings(oss_access_key_id="")


def test_oss_backend_requires_https_endpoint():
    with pytest.raises(ValidationError, match="必须以 https:// 开头"):
        _settings(oss_endpoint="http://oss-cn-shanghai-internal.aliyuncs.com")


def test_oss_endpoint_must_not_contain_bucket_host():
    with pytest.raises(ValidationError, match="只填地域域名"):
        _settings(oss_endpoint="https://jiankesh-order.oss-cn-shanghai-internal.aliyuncs.com")


def test_oss_prefix_must_not_escape_bucket_root():
    with pytest.raises(ValidationError, match="OSS_ATTACHMENT_PREFIX 不能包含"):
        _settings(oss_attachment_prefix="../orders")


def test_production_with_complete_oss_settings_is_accepted():
    settings = _settings()
    assert settings.order_attachment_backend == "oss"
    assert settings.oss_bucket == "jiankesh-order"


def test_local_development_allows_oss_without_production_fields():
    settings = Settings(
        _env_file=None,
        environment="local",
        order_attachment_backend="oss",
        oss_endpoint="https://oss-cn-shanghai-internal.aliyuncs.com",
        oss_bucket="jiankesh-order",
        oss_access_key_id="test-ak",
        oss_access_key_secret="test-sk",
    )
    assert settings.environment == "local"
    assert settings.order_attachment_backend == "oss"


def test_wechat_oa_enabled_requires_credentials():
    with pytest.raises(ValidationError, match="WECHAT_OA_APPID"):
        _settings(wechat_oa_enabled=True)


def test_wechat_oa_enabled_with_credentials_is_accepted():
    settings = _settings(
        wechat_oa_enabled=True,
        wechat_oa_appid="wx-test-appid",
        wechat_oa_appsecret="test-secret",
        wechat_oa_template_id="test-template",
        wechat_oa_push_token="push-token",
        wechat_oa_aes_key="a" * 43,
        wechat_oa_miniprogram_appid="wx-test-miniapp",
    )
    assert settings.wechat_oa_enabled is True
    assert settings.wechat_oa_miniprogram_appid == "wx-test-miniapp"
    assert settings.wechat_oa_miniprogram_page == "pages/ops/index/index"


def test_wechat_oa_enabled_requires_miniprogram_appid():
    with pytest.raises(ValidationError, match="WECHAT_OA_MINIPROGRAM_APPID"):
        _settings(
            wechat_oa_enabled=True,
            wechat_oa_appid="wx-test-appid",
            wechat_oa_appsecret="test-secret",
            wechat_oa_template_id="test-template",
            wechat_oa_push_token="push-token",
            wechat_oa_aes_key="a" * 43,
        )


def test_wechat_oa_enabled_accepts_miniapp_appid_fallback():
    settings = _settings(
        wechat_oa_enabled=True,
        wechat_oa_appid="wx-test-appid",
        wechat_oa_appsecret="test-secret",
        wechat_oa_template_id="test-template",
        wechat_oa_push_token="push-token",
        wechat_oa_aes_key="a" * 43,
        wechat_miniapp_appid="wx-test-miniapp",
    )
    assert settings.wechat_oa_miniprogram_appid == ""
    assert settings.wechat_miniapp_appid == "wx-test-miniapp"


def test_wechat_oa_enabled_requires_push_token_and_aes_key():
    with pytest.raises(ValidationError, match="WECHAT_OA_PUSH_TOKEN"):
        _settings(
            wechat_oa_enabled=True,
            wechat_oa_appid="wx-test-appid",
            wechat_oa_appsecret="test-secret",
            wechat_oa_template_id="test-template",
            wechat_oa_push_token="",
            wechat_oa_aes_key="",
        )


def test_wechat_oa_disabled_allows_empty_credentials():
    settings = _settings(wechat_oa_enabled=False)
    assert settings.wechat_oa_template_id == ""
