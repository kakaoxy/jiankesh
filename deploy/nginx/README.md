# 生产 nginx

- `jiankesh.net.bootstrap.conf`：证书签发前的配置，80 端口保留 ACME webroot 并反代前端。
- `jiankesh.net.conf`：正式配置，80 跳转 HTTPS、443 终止 TLS、`www` 301 到裸域。

服务器安装（root）：

```bash
# 证书签发前
install -m 0644 deploy/nginx/jiankesh.net.bootstrap.conf /etc/nginx/sites-available/jiankesh.net
ln -sfn /etc/nginx/sites-available/jiankesh.net /etc/nginx/sites-enabled/jiankesh.net
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

# 证书签发后
install -m 0644 deploy/nginx/jiankesh.net.conf /etc/nginx/sites-available/jiankesh.net
nginx -t && systemctl reload nginx
```

续期钩子：`/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh`，内容为 `systemctl reload nginx`。

## 微信域名校验文件

`wx-verify/` 存放微信域名所有权校验文件：公众号「网页授权域名」是 `MP_verify_*.txt`，
小程序「业务域名」是随机文件名（如 `upjAvjeiCY.txt`）。nginx 用
`location ~ ^/[A-Za-z0-9_-]+\.txt$ { root /var/www/wx-verify; }` 直接静态返回，**不走 301**——
跟随跳转会被微信判定校验失败。

```bash
# 首次（或换服务器）需要建目录并同步全部校验文件
install -d -m 0755 /var/www/wx-verify
install -m 0644 deploy/nginx/wx-verify/MP_verify_*.txt /var/www/wx-verify/
nginx -t && systemctl reload nginx   # 仅在改了 nginx 配置时需要 reload

# 微信再发新文件（含小程序业务域名）：只传文件，不用改配置
install -m 0644 deploy/nginx/wx-verify/新文件.txt /var/www/wx-verify/
```

验收：`curl -s http://jiankesh.net/<文件名>.txt` 与 https 同地址都应返回文件原文。

完整步骤与验收记录见 [006 域名与 HTTPS](../../docs/Done/006-域名与HTTPS.md)。
