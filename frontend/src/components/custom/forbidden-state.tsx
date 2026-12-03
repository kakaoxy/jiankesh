import { ShieldX } from "lucide-react";

export function ForbiddenState() {
  return (
    <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 rounded-[12px] border border-border bg-card px-6 text-center shadow-subtle">
      <span className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary-text">
        <ShieldX aria-hidden="true" className="size-5" strokeWidth={1.6} />
      </span>
      <h1 className="m-0 text-[15px] font-bold">无访问权限</h1>
      <p className="m-0 max-w-[360px] text-[12px] leading-[1.6] text-muted-foreground">
        当前账号无权访问该页面，请联系系统管理员调整角色与权限。
      </p>
    </div>
  );
}
