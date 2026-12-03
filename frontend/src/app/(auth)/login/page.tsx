import { LoginForm } from "@/app/(auth)/login/login-form";
import { normalizeReturnTo } from "@/lib/return-to";

// 登录页读取 searchParams 做回跳与过期提示，属于阻塞式路由，不参与预渲染。
export const instant = false;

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
