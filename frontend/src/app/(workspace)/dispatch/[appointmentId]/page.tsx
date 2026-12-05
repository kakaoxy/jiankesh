import type { Metadata } from "next";

import { DispatchScreen } from "@/components/custom/orders/dispatch-screen";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ appointmentId: string }> }): Promise<Metadata> {
  const { appointmentId } = await params;
  return { title: `派单 ${appointmentId} · 间客权证` };
}

export default async function DispatchDetailPage({ params }: { params: Promise<{ appointmentId: string }> }) {
  const { appointmentId } = await params;
  return <DispatchScreen appointmentId={appointmentId} />;
}
