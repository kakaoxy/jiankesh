import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { ImportsPending } from "@/components/custom/finance/reminders/imports-pending";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export const metadata: Metadata = {
  title: "回款导入 · 间客权证",
};

export default async function FinanceImportsPage() {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/finance/imports");
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  return <ImportsPending />;
}
