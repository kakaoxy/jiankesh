"""服务号「类目模板」查询与添加（042 T#WX-OA-3）。

公众平台后台只提供「选用模板」，没有「添加类目模板」入口，官方链路是：
类目 → 类目下公共模板标题(tid) → 关键词 → api_add_template → template_id。

设计约束：
- 纯标准库（urllib + json），不依赖 app 代码与 httpx —— 这样在服务器宿主机就能跑，
  不需要等后端镜像重新发版；公众号「IP 白名单」按服务器出口 IP 配置时也才生效。
- 凭据只从环境变量读取（WECHAT_OA_APPID / WECHAT_OA_APPSECRET），不写入仓库与日志。
- 显式禁用系统代理（HTTP(S)_PROXY / ALL_PROXY），否则服务器配了代理会连不上。

用法：
    WECHAT_OA_APPID=wx... WECHAT_OA_APPSECRET=... python3 wechat_template.py categories

子命令：
    categories                         所属类目（id + 名称）
    titles --ids 616 [--all]           类目下公共模板标题（tid = addTemplate 的 short id）
    keywords --tid 99                  某标题的关键词（kid / name / rule）
    add --tid 99 --keywords 事项,单号   添加模板并打印 template_id 与模板 content
    list                               当前账号已有模板（含 content，用于校准 data 键）
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

API_BASE = os.environ.get("WECHAT_API_BASE", "https://api.weixin.qq.com").rstrip("/")
TIMEOUT_SECONDS = 15

# 显式不用代理：微信接口是固定出站直连，继承系统代理会导致 SOCKS 依赖缺失或被拦。
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

CATEGORY_PATH = "/wxaapi/newtmpl/getcategory"
TITLES_PATH = "/wxaapi/newtmpl/getpubtemplatetitles"
KEYWORDS_PATH = "/wxaapi/newtmpl/getpubtemplatekeywords"
PRIVATE_PATH = "/wxaapi/newtmpl/gettemplate"
ADD_PATH = "/cgi-bin/template/api_add_template"
TOKEN_PATH = "/cgi-bin/stable_token"


def _credentials() -> tuple[str, str]:
    appid = os.environ.get("WECHAT_OA_APPID", "").strip()
    secret = os.environ.get("WECHAT_OA_APPSECRET", "").strip()
    if not appid or not secret:
        raise SystemExit(
            "缺少 WECHAT_OA_APPID / WECHAT_OA_APPSECRET 环境变量"
            "（服务号后台 - 设置与开发 - 基本配置，AppID 以 wx 开头）"
        )
    return appid, secret


def _call(
    method: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    url = f"{API_BASE}{path}"
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        request.add_header("Content-Type", "application/json")
    try:
        with _OPENER.open(request, timeout=TIMEOUT_SECONDS) as response:
            raw = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
    except urllib.error.URLError as exc:
        raise SystemExit(f"请求微信接口失败（检查网络与 IP 白名单）：{exc.reason}") from exc
    try:
        payload = json.loads(raw or "{}")
    except json.JSONDecodeError as exc:
        raise SystemExit(f"微信接口返回非 JSON：{raw[:200]}") from exc
    errcode = int(payload.get("errcode") or 0)
    if errcode:
        raise SystemExit(f"微信返回错误 {errcode}: {payload.get('errmsg')}")
    return payload


def _token() -> str:
    appid, secret = _credentials()
    payload = _call(
        "POST",
        TOKEN_PATH,
        body={
            "grant_type": "client_credential",
            "appid": appid,
            "secret": secret,
            "force_refresh": False,
        },
    )
    token = payload.get("access_token")
    if not token:
        raise SystemExit("未取到 access_token，请核对 AppID / AppSecret")
    return token


def _print(payload: Any) -> None:
    print(json.dumps(payload, ensure_ascii=False, indent=2))


def cmd_categories(_: argparse.Namespace) -> None:
    _print(_call("GET", CATEGORY_PATH, params={"access_token": _token()}))


def cmd_titles(args: argparse.Namespace) -> None:
    if not 1 <= args.limit <= 30:
        raise SystemExit("--limit 必须在 1-30 之间（官方上限 30）")
    token = _token()
    collected: list[dict[str, Any]] = []
    start = 0
    while True:
        payload = _call(
            "GET",
            TITLES_PATH,
            params={
                "access_token": token,
                "ids": args.ids,
                "start": start,
                "limit": args.limit,
            },
        )
        rows = payload.get("data") or []
        collected.extend(rows)
        start += args.limit
        if not args.all or start >= int(payload.get("count") or 0) or not rows:
            break
    _print({"count": len(collected), "data": collected})


def cmd_keywords(args: argparse.Namespace) -> None:
    _print(_call("GET", KEYWORDS_PATH, params={"access_token": _token(), "tid": str(args.tid)}))


def cmd_add(args: argparse.Namespace) -> None:
    keywords = [item.strip() for item in args.keywords.split(",") if item.strip()]
    if not keywords:
        raise SystemExit("--keywords 不能为空，按模板关键词顺序用英文逗号分隔")
    token = _token()
    payload = _call(
        "POST",
        ADD_PATH,
        params={"access_token": token},
        body={"template_id_short": str(args.tid), "keyword_name_list": keywords},
    )
    _print(payload)
    template_id = payload.get("template_id")
    if not template_id:
        return
    print(f"\ntemplate_id={template_id}")
    print("请写入服务器 .env 的 WECHAT_OA_TEMPLATE_ID")
    for item in _call("GET", PRIVATE_PATH, params={"access_token": token}).get("data") or []:
        if item.get("priTmplId") == template_id:
            print("模板 content（据此校准 payload.py 的 ORDER_CREATED_FIELDS）：")
            print(item.get("content"))


def cmd_list(_: argparse.Namespace) -> None:
    _print(_call("GET", PRIVATE_PATH, params={"access_token": _token()}))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="服务号类目模板查询与添加（042）")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("categories", help="查看所属类目").set_defaults(func=cmd_categories)

    titles = sub.add_parser("titles", help="类目下的公共模板标题")
    titles.add_argument("--ids", required=True, help="类目 id，多个用逗号分隔")
    titles.add_argument("--limit", type=int, default=30, help="每页条数（官方上限 30）")
    titles.add_argument("--all", action="store_true", help="翻页取全部")
    titles.set_defaults(func=cmd_titles)

    keywords = sub.add_parser("keywords", help="模板标题下的关键词")
    keywords.add_argument("--tid", required=True, type=int)
    keywords.set_defaults(func=cmd_keywords)

    add = sub.add_parser("add", help="添加模板并打印 template_id")
    add.add_argument("--tid", required=True, type=int)
    add.add_argument("--keywords", required=True, help="关键词名称，按模板顺序逗号分隔")
    add.set_defaults(func=cmd_add)

    sub.add_parser("list", help="账号已有模板").set_defaults(func=cmd_list)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    args.func(args)
    return 0


if __name__ == "__main__":
    sys.exit(main())
