"""服务号开放接口与小程序登录的最小同步客户端（042/062）。

出网点只有 `_post_json` 与 `_get_json` 两个函数：单测 monkeypatch 它们即可在
「模板未审核 / 无真机」时验证整条链路（C4）。

官方约束（2026-12 文档）：
- `stable_token` 普通模式有效期内重复调用不换 token，提前 5 分钟过期；
  `force_refresh=true` 每天限 20 次且间隔 30 秒，只在 access_token 失效时使用。
- 模板消息 `POST /cgi-bin/message/template/send`，仅认证服务号可调；
  `client_msg_id` 对同一 openid 10 分钟内防重。
- 网页授权 `GET /sns/oauth2/access_token`，code 只能使用一次、5 分钟过期。
- `GET /cgi-bin/user/info` 返回 `subscribe`（1=已关注），用于校验能否下发。
"""

import logging
import time
from threading import Lock
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

REQUEST_TIMEOUT_SECONDS = 5.0
# 官方建议提前刷新；过期时间下限保护，避免拿到异常 expires_in 后频繁取 token。
TOKEN_REFRESH_MARGIN_SECONDS = 300
TOKEN_MIN_TTL_SECONDS = 60

_TOKEN_LOCK = Lock()
_token: str | None = None
_token_expires_at: float = 0.0


class WechatApiError(Exception):
    """微信返回非 0 errcode；调用方按 errcode 决定重试或终态。"""

    def __init__(self, errcode: int, errmsg: str) -> None:
        super().__init__(f"{errcode} {errmsg}".strip())
        self.errcode = errcode
        self.errmsg = errmsg


class WechatTransportError(Exception):
    """网络/协议层失败（超时、连接错误、非 JSON 响应、5xx）。"""


def reset_token_cache() -> None:
    """清空进程内 token（仅测试与配置变更后使用）。"""
    global _token, _token_expires_at
    with _TOKEN_LOCK:
        _token = None
        _token_expires_at = 0.0


def _request(
    method: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    url = f"{settings.wechat_api_base.rstrip('/')}{path}"
    try:
        # trust_env=False：不继承 ALL_PROXY/HTTP_PROXY 等环境变量。
        # 服务器到微信是固定出站直连，继承代理会导致 SOCKS 未安装或被代理拦截而整条链路失败。
        with httpx.Client(timeout=REQUEST_TIMEOUT_SECONDS, trust_env=False) as client:
            response = client.request(method, url, params=params, json=body)
    except httpx.HTTPError as exc:  # 连接/超时/DNS 等
        raise WechatTransportError(f"请求微信接口失败：{exc}") from exc
    if response.status_code >= 500:
        raise WechatTransportError(f"微信接口 {response.status_code}")
    try:
        payload = response.json()
    except ValueError as exc:
        raise WechatTransportError("微信接口返回非 JSON 内容") from exc
    if not isinstance(payload, dict):
        raise WechatTransportError("微信接口返回格式异常")
    errcode = int(payload.get("errcode") or 0)
    if errcode:
        raise WechatApiError(errcode, str(payload.get("errmsg") or ""))
    return payload


def _post_json(path: str, body: dict[str, Any]) -> dict[str, Any]:
    """POST 出网点（单测替换点）。"""
    return _request("POST", path, body=body)


def _get_json(path: str, params: dict[str, Any]) -> dict[str, Any]:
    """GET 出网点（单测替换点）。"""
    return _request("GET", path, params=params)


def get_access_token(*, force_refresh: bool = False) -> str:
    """取稳定版接口调用凭据；进程内缓存，多实例部署需改共享存储（当前单进程）。"""
    global _token, _token_expires_at
    with _TOKEN_LOCK:
        now = time.monotonic()
        if not force_refresh and _token and now < _token_expires_at:
            return _token
        payload = _post_json(
            "/cgi-bin/stable_token",
            {
                "grant_type": "client_credential",
                "appid": settings.wechat_oa_appid,
                "secret": settings.wechat_oa_appsecret,
                "force_refresh": force_refresh,
            },
        )
        token = str(payload.get("access_token") or "").strip()
        if not token:
            raise WechatApiError(-1, "stable_token 未返回 access_token")
        expires_in = int(payload.get("expires_in") or 7200)
        _token = token
        _token_expires_at = now + max(
            expires_in - TOKEN_REFRESH_MARGIN_SECONDS, TOKEN_MIN_TTL_SECONDS
        )
        return token


def _call_api(path: str, body: dict[str, Any]) -> dict[str, Any]:
    """带 access_token 调用；遇到 token 失效（40001/40014）强制刷新后重试一次。"""
    token = get_access_token()
    try:
        return _post_json(f"{path}?access_token={token}", body)
    except WechatApiError as exc:
        if exc.errcode not in (40001, 40014):
            raise
        logger.warning("微信 access_token 失效，强制刷新后重试：%s", exc.errcode)
        refreshed = get_access_token(force_refresh=True)
        return _post_json(f"{path}?access_token={refreshed}", body)


def send_template_message(body: dict[str, Any]) -> dict[str, Any]:
    """下发服务号模板消息。"""
    return _call_api("/cgi-bin/message/template/send", body)


def create_temp_qrcode(scene: str, expire_seconds: int = 300) -> str:
    """生成临时带参二维码（scene_str），返回二维码 ticket（图片用 showqrcode_url 拼）。"""
    payload = _call_api(
        "/cgi-bin/qrcode/create",
        {
            "expire_seconds": expire_seconds,
            "action_name": "QR_STR_SCENE",
            "action_info": {"scene": {"scene_str": scene}},
        },
    )
    qr_ticket = str(payload.get("ticket") or "").strip()
    if not qr_ticket:
        raise WechatApiError(-1, "qrcode/create 未返回 ticket")
    return qr_ticket


def showqrcode_url(qr_ticket: str) -> str:
    """ticket 换二维码图片（免登录，ticket 必须 URL 编码）。"""
    return f"https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket={quote(qr_ticket, safe='')}"


def exchange_code_for_openid(code: str) -> tuple[str, str | None]:
    """网页授权 code 换 openid（snsapi_base 即可），顺带取 unionid（如已绑开放平台）。"""
    payload = _get_json(
        "/sns/oauth2/access_token",
        {
            "appid": settings.wechat_oa_appid,
            "secret": settings.wechat_oa_appsecret,
            "code": code,
            "grant_type": "authorization_code",
        },
    )
    openid = str(payload.get("openid") or "").strip()
    if not openid:
        raise WechatApiError(-1, "网页授权未返回 openid")
    unionid = payload.get("unionid")
    return openid, (str(unionid) if unionid else None)


def exchange_miniapp_code(code: str) -> str:
    """小程序 wx.login code 换 openid；独立 appid/secret，不复用服务号凭据。"""
    payload = _get_json(
        "/sns/jscode2session",
        {
            "appid": settings.wechat_miniapp_appid,
            "secret": settings.wechat_miniapp_appsecret,
            "js_code": code,
            "grant_type": "authorization_code",
        },
    )
    openid = str(payload.get("openid") or "").strip()
    if not openid:
        raise WechatApiError(-1, "小程序登录未返回 openid")
    return openid


def is_subscribed(openid: str) -> bool:
    """查询该 openid 是否仍关注服务号（模板消息只能发给关注者）。"""
    token = get_access_token()
    payload = _get_json(
        "/cgi-bin/user/info",
        {"access_token": token, "openid": openid, "lang": "zh_CN"},
    )
    return int(payload.get("subscribe") or 0) == 1


def build_authorize_url(redirect_uri: str, state: str) -> str:
    """构造网页授权链接（参数顺序被微信强校验，勿调整）。"""
    return (
        "https://open.weixin.qq.com/connect/oauth2/authorize"
        f"?appid={quote(settings.wechat_oa_appid, safe='')}"
        f"&redirect_uri={quote(redirect_uri, safe='')}"
        "&response_type=code"
        "&scope=snsapi_base"
        f"&state={quote(state, safe='')}"
        "#wechat_redirect"
    )
