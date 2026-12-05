import type { Metadata } from "next";

import { SignConfirmScreen } from "@/components/custom/orders/sign-confirm-screen";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `签单确认 ${orderKey} · 间客权证` };
}

export default async function SignConfirmPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const { orderKey } = await params;
  return <SignConfirmScreen orderKey={orderKey} />;
}
