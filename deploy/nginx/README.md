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

完整步骤与验收记录见 [006 域名与 HTTPS](../../docs/Done/006-域名与HTTPS.md)。
