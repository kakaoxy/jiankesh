import { LoginForm } from "@/app/(auth)/login/login-form";
import { normalizeReturnTo } from "@/lib/return-to";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; reason?: string }>;
}) {
  const params = await searchParams;
  return (
    <LoginForm
      returnTo={normalizeReturnTo(params.returnTo)}
      expired={params.reason === "expired"}
      pendingPasswordChange={params.reason === "pending"}
    />
  );
}
