import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { getCurrentUser } from "@/lib/session";

export default async function SystemPageLayout({ children }: { children: ReactNode }) {
  const session = await getCurrentUser();
  if (!session) {
    const currentPath = (await headers()).get("x-current-path") ?? "/system/users";
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}`);
  }
  if (!session.user.permissions.includes("system.user.view")) {
    return <ForbiddenState />;
  }
  return children;
}
