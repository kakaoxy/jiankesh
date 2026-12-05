import type { Metadata } from "next";

import { SalesReviewScreen } from "@/components/custom/orders/sales-review-screen";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `业务确认 ${orderKey} | 间客权证` };
}

export default async function SalesReviewPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const { orderKey } = await params;
  return <SalesReviewScreen orderKey={decodeURIComponent(orderKey)} />;
}
