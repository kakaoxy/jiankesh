import { LoginForm } from "@/app/(auth)/login/login-form";
import { normalizeReturnTo } from "@/lib/return-to";
import { firstParam } from "@/lib/route-params";

// 登录页读取 searchParams 做回跳与过期提示，属于阻塞式路由，不参与预渲染。
export const instant = false;

type SearchParams = Record<string, string | string[] | undefined>;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const reason = firstParam(params, "reason");
  return (
    <LoginForm
      returnTo={normalizeReturnTo(firstParam(params, "returnTo"))}
      expired={reason === "expired"}
      pendingPasswordChange={reason === "pending"}
    />
  );
}
