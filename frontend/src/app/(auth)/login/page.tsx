import { LoginForm } from "@/app/(auth)/login/login-form";
import { normalizeReturnTo } from "@/lib/return-to";

// 登录页读取 searchParams 做回跳与过期提示，属于阻塞式路由，不参与预渲染。
export const instant = false;

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const reason = first(params, "reason");
  return (
    <LoginForm
      returnTo={normalizeReturnTo(first(params, "returnTo"))}
      expired={reason === "expired"}
      pendingPasswordChange={reason === "pending"}
    />
  );
}
