import { notFound } from "next/navigation";

import { DesignSystemDemo } from "@/components/custom/design-system-demo";

export const instant = false;

export default async function DesignSystemPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string }>;
}) {
  const { demo } = await searchParams;
  if (process.env.NODE_ENV === "production" && demo !== "1") notFound();
  return <DesignSystemDemo />;
}
