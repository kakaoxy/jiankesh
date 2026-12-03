import type { Metadata } from "next";

import { ToastProvider } from "@/components/custom/toast";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://jiankesh.com"),
  title: {
    default: "间客权证",
    template: "%s | 间客权证",
  },
  description: "间客权证（房屋交易按揭订单管理系统） - 销售报单、跟单配单、银行签约与财务结算",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
