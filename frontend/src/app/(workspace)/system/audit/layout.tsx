import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { getCurrentUser } from "@/lib/session";

export default async function SystemPageLayout({ children }: { children: ReactNode }) {
  const session = await getCurrentUser();
  if (!session) {
    redirect("/login");
  }
  if (!session.user.permissions.includes("system.audit.view")) {
    return <ForbiddenState />;
  }
  return children;
}
