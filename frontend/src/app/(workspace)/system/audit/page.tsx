import { ModulePlaceholder } from "@/components/custom/module-placeholder";

// 父级布局按会话鉴权阻塞渲染，本页随之为阻塞式路由。
export const instant = false;

export default function AuditPage() {
  return (
    <ModulePlaceholder
      eyebrow="SYSTEM / AUDIT LOG"
      title="操作日志"
      description="记录关键操作与敏感变更，满足审计与追溯要求。"
    />
  );
}
