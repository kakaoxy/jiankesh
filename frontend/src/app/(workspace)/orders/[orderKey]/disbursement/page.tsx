import type { Metadata } from "next";

import { DisbursementScreen } from "@/components/custom/orders/disbursement-screen";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `登记放款 ${orderKey} · 间客权证` };
}

export default async function DisbursementPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const { orderKey } = await params;
  return <DisbursementScreen orderKey={orderKey} />;
}
