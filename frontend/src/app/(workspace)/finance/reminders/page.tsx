import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { RemindersClient } from "@/components/custom/finance/reminders/reminders-client";
import type { FinanceRemindersResponse } from "@/lib/api/finance";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export const metadata: Metadata = {
  title: "到期提醒 · 间客权证",
};

export default async function FinanceRemindersPage() {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/finance/reminders");
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  const result = await serverGet<FinanceRemindersResponse>("/finance/reminders");
  if (!result.ok) {
    if (result.status === 401) {
      redirect("/login?returnTo=/finance/reminders&reason=expired");
    }
    if (result.status === 403) return <ForbiddenState />;
  }

  return (
    <RemindersClient
      initialData={result.ok ? result.data : null}
      failed={!result.ok}
    />
  );
}
