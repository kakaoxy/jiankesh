#!/usr/bin/env python3
"""把备份文件作为附件发送出去的极简 SMTP 客户端（需求 065）。

只用标准库（smtplib + email.message.EmailMessage），服务器上无需安装 msmtp 等 MTA。
授权码只从环境变量 SMTP_PASS 读取，绝不通过命令行参数传递（避免出现在 ps / bash history 里）。

用法：
    SMTP_PASS=... python3 backup/send-mail.py \
        --host smtp.qq.com --port 465 --user 52151972@qq.com \
        --from 52151972@qq.com --to 52151972@qq.com \
        --subject "[间客权证] 数据库备份 2026-12-22 72 KB" \
        --body-file /root/jiankesh/logs/.body_xxx \
        --attach /root/jiankesh/backups/daily/jiankesh_20261222_233001.sql.gz

    # 只生成 .eml 不发信（本地校验附件与正文）
    ... --dry-run --eml-out tmp/mail.eml

退出码：0 成功；1 发送失败；2 参数/凭据缺失；3 部分收件人被拒。
"""

import argparse
import hashlib
import os
import smtplib
import ssl
import sys
from email.message import EmailMessage
from pathlib import Path

DEFAULT_TIMEOUT = 30


def parse_args(argv):
    parser = argparse.ArgumentParser(description="发送备份邮件（SMTPS）")
    parser.add_argument("--host", required=True, help="SMTP 主机，如 smtp.qq.com")
    parser.add_argument("--port", type=int, default=465, help="SMTPS 端口，默认 465")
    parser.add_argument("--user", required=True, help="登录账号（通常等于发件地址）")
    parser.add_argument("--from", dest="mail_from", default="", help="发件地址，默认等于 --user")
    parser.add_argument("--to", required=True, action="append", help="收件地址，可重复")
    parser.add_argument("--subject", required=True, help="邮件主题")
    parser.add_argument("--body-file", help="邮件正文（UTF-8 纯文本）文件")
    parser.add_argument("--attach", action="append", default=[], help="附件路径，可重复")
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT, help="网络超时秒数")
    parser.add_argument("--dry-run", action="store_true", help="只生成 .eml，不连接 SMTP")
    parser.add_argument("--eml-out", help="--dry-run 时的输出文件路径")
    return parser.parse_args(argv)


def build_message(args):
    msg = EmailMessage()
    msg["From"] = args.mail_from or args.user
    msg["To"] = ", ".join(args.to)
    msg["Subject"] = args.subject
    msg["X-Jiankesh-Backup"] = "1"

    body = ""
    if args.body_file:
        body = Path(args.body_file).read_text(encoding="utf-8")
    msg.set_content(body, charset="utf-8")

    for path_str in args.attach:
        path = Path(path_str)
        if not path.is_file():
            print(f"附件不存在：{path}", file=sys.stderr)
            return None
        data = path.read_bytes()
        if not data:
            print(f"附件为空：{path}", file=sys.stderr)
            return None
        msg.add_attachment(
            data,
            maintype="application",
            subtype="gzip",
            filename=path.name,
        )
    return msg


def main(argv):
    args = parse_args(argv)
    if not args.to:
        print("至少需要一个 --to", file=sys.stderr)
        return 2

    msg = build_message(args)
    if msg is None:
        return 2

    attach_info = []
    for path_str in args.attach:
        data = Path(path_str).read_bytes()
        attach_info.append(
            "{}（{} 字节，sha256 {}）".format(
                Path(path_str).name, len(data), hashlib.sha256(data).hexdigest()
            )
        )

    if args.dry_run:
        out = Path(args.eml_out or "backup-mail.eml")
        raw = msg.as_bytes()
        out.write_bytes(raw)
        out.chmod(0o600)
        print(f"dry-run: 已写入 {out}（{len(raw)} 字节）")
        for info in attach_info:
            print(f"dry-run: 附件 {info}")
        return 0

    password = os.environ.get("SMTP_PASS", "")
    if not password:
        print("缺少环境变量 SMTP_PASS（QQ 邮箱授权码）", file=sys.stderr)
        return 2

    context = ssl.create_default_context()
    try:
        with smtplib.SMTP_SSL(
            args.host, args.port, context=context, timeout=args.timeout
        ) as smtp:
            smtp.login(args.user, password)
            refused = smtp.send_message(msg, from_addr=args.mail_from or args.user, to_addrs=args.to)
    except smtplib.SMTPAuthenticationError as exc:
        print(
            f"accepted: 否｜认证失败（SMTP {exc.smtp_code} {exc.smtp_error!r}）："
            "请在 QQ 邮箱重新开启 POP3/IMAP/SMTP 服务并生成新的授权码"
            "（https://help.mail.qq.com/detail/108/1023）",
            file=sys.stderr,
        )
        return 1
    except smtplib.SMTPServerDisconnected as exc:
        # QQ 在认证失败后常直接断链，smtplib 只会抛这个异常；真实原因通常是
        # 「服务未开启 / 授权码失效 / 登录频率受限」。
        print(
            f"accepted: 否｜服务器在认证阶段断开（{exc}）：QQ 邮箱通常表示 "
            "POP3/IMAP/SMTP 服务未开启或授权码已失效，请重新开启服务并生成授权码"
            "（https://help.mail.qq.com/detail/108/1023）",
            file=sys.stderr,
        )
        return 1
    except (smtplib.SMTPException, OSError, ssl.SSLError) as exc:
        print(f"accepted: 否｜{type(exc).__name__}: {exc}", file=sys.stderr)
        return 1

    if refused:
        print(f"部分收件人被拒绝：{refused}", file=sys.stderr)
        return 3

    print(
        "accepted: {}:{} → {}｜{} 字节｜主题：{}".format(
            args.host, args.port, ", ".join(args.to), len(msg.as_bytes()), args.subject
        )
    )
    for info in attach_info:
        print(f"accepted: 附件 {info}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
