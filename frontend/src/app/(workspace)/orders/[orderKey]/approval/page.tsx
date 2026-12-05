import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { ApprovalScreen } from "@/components/custom/orders/approval-screen";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `登记审批 ${orderKey} · 间客权证` };
}

export default async function ApprovalPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const session = await getCurrentUser();
  if (!session?.user.permissions.includes("order.case.update")) return <ForbiddenState />;
  const { orderKey } = await params;
  return <ApprovalScreen orderKey={orderKey} />;
}
