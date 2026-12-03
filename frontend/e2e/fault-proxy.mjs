// 本地 E2E 故障注入代理（仅测试用，不参与生产）。
//
// 为什么需要它：`/system/users` 的四张统计卡与表格数据由 Next 服务端 `serverGet()` 取，
// Playwright 的 `page.route()` 只能拦浏览器发出的请求，拦不到 SSR 取数；因此用一层反向代理
// 让「上游 500」成为真实的服务端失败。
//
// 用法：
//   1. 代理监听 8002，转发到后端 8000：
//        node e2e/fault-proxy.mjs
//   2. 前端以 `BACKEND_API_URL=http://127.0.0.1:8002` 重启（rewrite 与 server-api 都读该变量）：
//        BACKEND_API_URL=http://127.0.0.1:8002 pnpm dev
//   3. 测试里 POST /__fault 打开/关闭故障：
//        {"fail": ["/api/v1/users/stats"]}
import http from "node:http";

const PORT = Number(process.env.FAULT_PROXY_PORT ?? 8002);
const UPSTREAM_HOST = process.env.FAULT_PROXY_UPSTREAM_HOST ?? "127.0.0.1";
const UPSTREAM_PORT = Number(process.env.FAULT_PROXY_UPSTREAM_PORT ?? 8000);

/** 前缀匹配的故障路径，例如 ["/api/v1/users/stats"]；空数组表示全部放行。 */
let failPatterns = [];

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/__fault") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const parsed = JSON.parse(body || "{}");
        failPatterns = Array.isArray(parsed.fail) ? parsed.fail.map(String) : [];
      } catch {
        failPatterns = [];
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ fail: failPatterns }));
    });
    return;
  }

  if (req.method === "GET" && req.url === "/__fault") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ fail: failPatterns }));
    return;
  }

  if (failPatterns.some((pattern) => (req.url ?? "").startsWith(pattern))) {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ code: 50000, message: "注入的服务器错误" }));
    return;
  }

  const upstream = http.request(
    {
      host: UPSTREAM_HOST,
      port: UPSTREAM_PORT,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: `${UPSTREAM_HOST}:${UPSTREAM_PORT}` },
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );
  upstream.on("error", () => {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ code: 50200, message: "上游不可用" }));
  });
  req.pipe(upstream);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`fault proxy on 127.0.0.1:${PORT} -> ${UPSTREAM_HOST}:${UPSTREAM_PORT}`);
});
