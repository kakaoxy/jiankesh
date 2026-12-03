import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "按揭订单管理系统",
    template: "%s | 按揭订单管理系统",
  },
  description: "房屋交易按揭订单管理系统 - 销售报单、跟单配单、银行签约与财务结算",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
