import { redirect } from "next/navigation";

export const instant = false;

export default function DispatchIndexPage() {
  redirect("/orders?tab=pending");
}
