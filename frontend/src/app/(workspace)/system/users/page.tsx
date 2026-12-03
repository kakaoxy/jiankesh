import { ModulePlaceholder } from "@/components/custom/module-placeholder";

export default function UsersPage() {
  return (
    <ModulePlaceholder
      eyebrow="SYSTEM / ACCESS CONTROL"
      title="用户管理"
      description="管理账号、角色与数据范围。一人可多角色，权限按“功能权限 + 数据范围”计算。"
    />
  );
}
