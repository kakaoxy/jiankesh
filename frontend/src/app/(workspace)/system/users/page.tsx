import { ModulePlaceholder } from "@/components/custom/module-placeholder";

// 父级布局按会话鉴权阻塞渲染，本页随之为阻塞式路由。
export const instant = false;

export default function UsersPage() {
  return (
    <ModulePlaceholder
      eyebrow="SYSTEM / ACCESS CONTROL"
      title="用户管理"
      description="管理账号、角色与数据范围。一人可多角色，权限按“功能权限 + 数据范围”计算。"
    />
  );
}
