"""服务号「类目模板」查询与添加（042 T#WX-OA-3）。

公众平台后台只提供「选用模板」，找不到「添加类目模板」入口时，用本脚本走官方接口：
类目 → 类目下公共模板标题 → 关键词 → 添加为账号模板（拿到 template_id）。

凭据只从环境变量读取（WECHAT_OA_APPID / WECHAT_OA_APPSECRET），不写入仓库。
IP 白名单按服务器出口 IP 配置时，请在服务器上执行（容器内即可）：

    docker compose -f docker-compose.prod.yml run --rm --no-deps \\
      -e WECHAT_OA_APPID=wx... -e WECHAT_OA_APPSECRET=... \\
      backend python -m scripts.wechat_template categories

子命令：
    categories                        公众号/小程序所属类目（id + 名称）
    titles --ids 1,2 [--limit 30] [--all]   类目下的公共模板标题（tid 即 addTemplate 的 short id）
    keywords --tid 99                 某标题的关键词（kid / name / rule）
    add --tid 99 --keywords 事项,单号,时间,门店,方式   添加模板并打印 template_id
    list                              当前账号已有模板（含 content，用于校准 data 键）
"""

import argparse
import json
import sys
from typing import Any

from app.core.config import settings
from app.services.wechat.client import get_access_token, get_json, post_json

CATEGORY_PATH = "/wxaapi/newtmpl/getcategory"
TITLES_PATH = "/wxaapi/newtmpl/getpubtemplatetitles"
KEYWORDS_PATH = "/wxaapi/newtmpl/getpubtemplatekeywords"
PRIVATE_PATH = "/wxaapi/newtmpl/gettemplate"
ADD_PATH = "/cgi-bin/template/api_add_template"


def _require_credentials() -> None:
    if not settings.wechat_oa_appid.strip() or not settings.wechat_oa_appsecret.strip():
        raise SystemExit(
            "缺少 WECHAT_OA_APPID / WECHAT_OA_APPSECRET 环境变量（服务号后台-设置与开发-基本配置）"
        )


def _print(payload: Any) -> None:
    print(json.dumps(payload, ensure_ascii=False, indent=2))


def _token() -> str:
    return get_access_token()


def cmd_categories(_: argparse.Namespace) -> None:
    _print(get_json(CATEGORY_PATH, {"access_token": _token()}))


def cmd_titles(args: argparse.Namespace) -> None:
    if not 1 <= args.limit <= 30:
        raise SystemExit("--limit 必须在 1-30 之间（官方上限 30）")
    token = _token()
    start = 0
    collected: list[dict[str, Any]] = []
    while True:
        payload = get_json(
            TITLES_PATH,
            {
                "access_token": token,
                "ids": args.ids,
                "start": start,
                "limit": args.limit,
            },
        )
        rows = payload.get("data") or []
        collected.extend(rows)
        total = int(payload.get("count") or 0)
        start += args.limit
        if not args.all or start >= total or not rows:
            break
    _print({"count": len(collected), "data": collected})


def cmd_keywords(args: argparse.Namespace) -> None:
    _print(get_json(KEYWORDS_PATH, {"access_token": _token(), "tid": args.tid}))


def cmd_add(args: argparse.Namespace) -> None:
    keywords = [item.strip() for item in args.keywords.split(",") if item.strip()]
    if not keywords:
        raise SystemExit("--keywords 不能为空，按模板关键词顺序用英文逗号分隔")
    payload = post_json(
        f"{ADD_PATH}?access_token={_token()}",
        {"template_id_short": str(args.tid), "keyword_name_list": keywords},
    )
    template_id = payload.get("template_id")
    _print(payload)
    if template_id:
        print(f"\ntemplate_id={template_id}\n请写入服务器 .env 的 WECHAT_OA_TEMPLATE_ID")
        private = get_json(PRIVATE_PATH, {"access_token": _token()})
        for item in private.get("data") or []:
            if item.get("priTmplId") == template_id:
                print("模板内容（据此校准 payload.py 的 ORDER_CREATED_FIELDS）：")
                print(item.get("content"))


def cmd_list(_: argparse.Namespace) -> None:
    _print(get_json(PRIVATE_PATH, {"access_token": _token()}))


def main(argv: list[str] | None = None) -> int:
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

    args = parser.parse_args(argv)
    _require_credentials()
    args.func(args)
    return 0


if __name__ == "__main__":
    sys.exit(main())
