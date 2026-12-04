import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 生产镜像只拷贝 .next/standalone，运行时不依赖完整 node_modules
  output: "standalone",
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  agentRules: false,
  allowedDevOrigins: ["127.0.0.1"],
  experimental: {
    // 不在仓库中生成 Next.js 自动升级提醒文件（AGENTS.md）。
    agentUpgrade: false,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  async rewrites() {
    const backend = process.env.BACKEND_API_URL ?? "http://127.0.0.1:8000";
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backend}/api/v1/:path*`,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
