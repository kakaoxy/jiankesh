"use client";

import * as React from "react";
import { Download, Plus, Trash2 } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { DataPagination } from "@/components/custom/data-pagination";
import { DataTable } from "@/components/custom/data-table";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import {
  Checkbox,
  Field,
  Input,
  Radio,
  SearchInput,
  Select,
  Switch,
  Textarea,
} from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { PageHeader } from "@/components/custom/page-header";
import { RoleBadge, RoleBadgeGroup } from "@/components/custom/role-badge";
import { StatCard } from "@/components/custom/stat-card";
import { StatusBadge } from "@/components/custom/status-badge";
import { useToast } from "@/components/custom/toast";
import { UserAvatar } from "@/components/custom/user-avatar";

type DemoRow = { id: number; name: string; role: string; status: "active" | "disabled" | "pending" };

const rows: DemoRow[] = [
  { id: 1, name: "演示用户甲", role: "admin", status: "active" },
  { id: 2, name: "演示用户乙", role: "operations", status: "pending" },
  { id: 3, name: "演示用户丙", role: "finance", status: "disabled" },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[12px] border border-border bg-card p-6 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      <h2 className="m-0 text-lg font-bold text-foreground">{title}</h2>
      <div className="mt-4 flex flex-wrap items-end gap-3">{children}</div>
    </section>
  );
}

export function DesignSystemDemo() {
  const { toast } = useToast();
  const [search, setSearch] = React.useState("演示");
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [checked, setChecked] = React.useState(true);
  const [radio, setRadio] = React.useState("all");
  const [switchOn, setSwitchOn] = React.useState(true);
  const [dirty, setDirty] = React.useState(false);
  const [name, setName] = React.useState("");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="SYSTEM / DESIGN SYSTEM"
        title="组件演示"
        description="用于视觉走查：逐项检查共享组件的默认、悬停、按下、聚焦与禁用状态。"
        actions={
          <>
            <ActionButton variant="secondary">
              <Download aria-hidden="true" /> 导出
            </ActionButton>
            <ActionButton>
              <Plus aria-hidden="true" /> 新建
            </ActionButton>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="用户总数" value={36} />
        <StatCard label="已启用" value={32} />
        <StatCard label="已停用" value={3} />
        <StatCard label="待激活" value={1} />
      </div>

      <Section title="按钮 Button">
        <ActionButton>主按钮</ActionButton>
        <ActionButton variant="secondary">次按钮</ActionButton>
        <ActionButton variant="dangerText">危险文字</ActionButton>
        <ActionButton disabled>禁用</ActionButton>
        <ActionButton disabled>
          <span className="size-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
          保存中
        </ActionButton>
        <span className="rounded-[8px] bg-foreground px-4 py-2">
          <ActionButton variant="ghost">深色 Ghost</ActionButton>
        </span>
      </Section>

      <Section title="表单控件 Form controls">
        <Field label="姓名" htmlFor="demo-name" required className="w-[220px]">
          <Input id="demo-name" placeholder="请输入姓名" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="报错示例" htmlFor="demo-error" required className="w-[220px]" error="请输入有效的手机号">
          <Input id="demo-error" aria-invalid aria-describedby="demo-error-error" placeholder="138 0000 0000" />
        </Field>
        <Field label="禁用" htmlFor="demo-disabled" className="w-[220px]">
          <Input id="demo-disabled" disabled placeholder="不可编辑" />
        </Field>
        <div className="w-[258px]">
          <SearchInput label="演示搜索" value={search} onChange={(event) => setSearch(event.target.value)} onClear={() => setSearch("")} placeholder="搜索姓名 / 手机号 / 工号" />
        </div>
        <Select aria-label="演示下拉" defaultValue="all">
          <option value="all">全部角色</option>
          <option value="admin">管理员</option>
          <option value="sales">销售/报单人</option>
        </Select>
        <div className="w-[260px]">
          <Textarea aria-label="备注" placeholder="请输入备注" />
        </div>
      </Section>

      <Section title="选择控件 Selection">
        <label className="flex items-center gap-2 text-xs text-foreground">
          <Checkbox checked={checked} onChange={(event) => setChecked(event.target.checked)} /> 已选中
        </label>
        <label className="flex items-center gap-2 text-xs text-foreground">
          <Checkbox /> 未选中
        </label>
        <label className="flex items-center gap-2 text-xs text-foreground opacity-30">
          <Checkbox disabled /> 已禁用
        </label>
        <label className="flex items-center gap-2 text-xs text-foreground">
          <Radio name="demo-radio" checked={radio === "all"} onChange={() => setRadio("all")} /> 全部数据
        </label>
        <label className="flex items-center gap-2 text-xs text-foreground">
          <Radio name="demo-radio" checked={radio === "self"} onChange={() => setRadio("self")} /> 本人
        </label>
        <Switch label="启用账号" checked={switchOn} onCheckedChange={setSwitchOn} />
      </Section>

      <Section title="标签 Badge">
        <RoleBadge roleCode="admin" />
        <RoleBadge roleCode="operations" />
        <RoleBadge roleCode="finance" />
        <RoleBadge roleCode="sales" />
        <RoleBadgeGroup roles={["admin", "operations", "finance", "sales"]} />
        <StatusBadge status="active" />
        <StatusBadge status="disabled" />
        <StatusBadge status="pending" />
        <StatusBadge status="success" />
        <StatusBadge status="failed" />
        <span className="inline-flex items-center rounded-full border border-primary-border bg-primary-soft px-[7px] py-[2px] text-[10px] font-semibold text-primary-text">
          敏感操作
        </span>
        <span className="inline-flex items-center rounded-full bg-status-development px-2 py-[3px] text-[10px] font-semibold text-status-development-foreground">
          8 名成员
        </span>
        <UserAvatar name="陈知行" />
        <UserAvatar name="演示用户" tone="blue" size={24} />
      </Section>

      <Section title="弹层 Overlay">
        <ActionButton onClick={() => setDrawerOpen(true)}>打开抽屉</ActionButton>
        <ActionButton variant="secondary" onClick={() => setModalOpen(true)}>
          打开弹窗
        </ActionButton>
        <ActionButton variant="dangerText" onClick={() => setConfirmOpen(true)}>
          二次确认
        </ActionButton>
        <ActionButton variant="secondary" onClick={() => toast({ title: "保存成功", description: "演示数据已更新。" })}>
          成功 Toast
        </ActionButton>
        <ActionButton variant="secondary" onClick={() => toast({ title: "保存失败", description: "请检查网络后重试。", variant: "error" })}>
          失败 Toast
        </ActionButton>
      </Section>

      <Section title="空态与错误态">
        <div className="w-full rounded-[10px] border border-border">
          <EmptyState title="暂无用户" description="调整筛选条件后重试。" />
        </div>
        <div className="w-full rounded-[10px] border border-border">
          <ErrorState />
        </div>
      </Section>

      <section className="overflow-hidden rounded-[12px] border border-border bg-card shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
        <DataTable
          ariaLabel="演示用户表格"
          rowKey={(row) => row.id}
          rows={rows}
          columns={[
            {
              key: "name",
              header: "姓名",
              width: "220px",
              render: (row) => (
                <span className="flex items-center gap-2">
                  <UserAvatar name={row.name} size={24} tone="auto" />
                  <span className="font-semibold">{row.name}</span>
                </span>
              ),
            },
            { key: "role", header: "角色", width: "160px", render: (row) => <RoleBadge roleCode={row.role} /> },
            { key: "status", header: "状态", width: "120px", render: (row) => <StatusBadge status={row.status} /> },
            {
              key: "actions",
              header: "操作",
              width: "120px",
              align: "right",
              render: () => (
                <ActionButton variant="dangerText" size="xs">
                  <Trash2 aria-hidden="true" /> 删除
                </ActionButton>
              ),
            },
          ]}
        />
        <DataPagination page={1} pageSize={9} total={36} />
      </section>

      <OverlayPanel
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title="新建用户"
        description="演示抽屉：固定头、滚动体与固定脚。"
        variant="drawer"
        dirty={dirty}
        footer={
          <>
            <ActionButton variant="secondary">取消</ActionButton>
            <ActionButton>保存</ActionButton>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="姓名" htmlFor="drawer-name" required>
            <Input id="drawer-name" placeholder="请输入姓名" onChange={(event) => setDirty(event.target.value !== "")} />
          </Field>
          <Field label="备注" htmlFor="drawer-note">
            <Textarea id="drawer-note" placeholder="请输入备注" />
          </Field>
        </div>
      </OverlayPanel>

      <OverlayPanel
        open={modalOpen}
        onOpenChange={setModalOpen}
        title="提示"
        variant="modal"
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </ActionButton>
            <ActionButton onClick={() => setModalOpen(false)}>确定</ActionButton>
          </>
        }
      >
        <p className="m-0 text-[12.5px] leading-[1.6] text-muted-foreground">
          这是一个标准弹窗，最大宽度 480px，用于确认与短表单场景。
        </p>
      </OverlayPanel>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="停用该账号？"
        description="停用后该用户将无法登录，历史数据不受影响。"
        confirmText="停用账号"
        destructive
        onConfirm={() => toast({ title: "已停用", description: "演示账号已停用。" })}
      />
    </div>
  );
}
