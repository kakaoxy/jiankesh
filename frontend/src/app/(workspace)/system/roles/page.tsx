import { ModulePlaceholder } from "@/components/custom/module-placeholder";

// 父级布局按会话鉴权阻塞渲染，本页随之为阻塞式路由。
export const instant = false;

export default function RolesPage() {
  return (
    <ModulePlaceholder
      eyebrow="SYSTEM / ROLES & PERMISSIONS"
      title="角色权限"
      description="配置角色的功能权限与数据范围，支撑全公司统一授权。"
    />
  );
}
