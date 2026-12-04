"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { History, Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { AuditListDrawer } from "@/components/custom/audit/audit-list-drawer";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { ErrorState } from "@/components/custom/empty-state";
import { PageHeader } from "@/components/custom/page-header";
import { RoleDetailHeader, type RoleTabKey } from "@/components/custom/roles/role-detail";
import { RoleFormDialog } from "@/components/custom/roles/role-form-dialog";
import { RoleList } from "@/components/custom/roles/role-list";
import { MembersTab } from "@/components/custom/roles/members-tab";
import { PermissionMatrix, countGranted } from "@/components/custom/roles/permission-matrix";
import { ScopeTab } from "@/components/custom/roles/scope-tab";
import { useToast } from "@/components/custom/toast";
import { ApiError } from "@/lib/api-client";
import {
  deleteRole,
  type DataScope,
  saveRolePermissions,
  type PermissionCatalog,
  type RoleDetail,
  type RoleListResponse,
  type RoleMemberList,
  type RoleSummary,
} from "@/lib/api/roles";

export type RolesPageData = {
  roles: RoleListResponse;
  rolesError: boolean;
  catalog: PermissionCatalog | null;
  detail: RoleDetail | null;
  members: RoleMemberList | null;
  tab: RoleTabKey;
  demo: boolean;
  roleMissing: boolean;
  currentUserId: number;
  permissions: {
    create: boolean;
    update: boolean;
    delete: boolean;
    removeMember: boolean;
    viewAudit: boolean;
  };
};

const PAGE_SIZE = 9;

function sameKeys(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((key) => set.has(key));
}

export function RolesClient(props: RolesPageData) {
  const router = useRouter();
  const { toast } = useToast();
  const [auditOpen, setAuditOpen] = React.useState(false);
  const detail = props.detail;

  const savedKeys = React.useMemo(
    () => (detail ? detail.permissions.filter((item) => item.granted).map((item) => item.key) : []),
    [detail],
  );
  const savedScope: DataScope = detail?.data_scope ?? "self";

  // 草稿带上角色 id：切换角色时自动回到服务端值，无需在 effect 里重置状态。
  const [draft, setDraft] = React.useState<{
    roleId: number;
    keys: string[];
    scope: DataScope;
  } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [pendingNav, setPendingNav] = React.useState<(() => void) | null>(null);
  const [formMode, setFormMode] = React.useState<"create" | "edit" | null>(null);
  const [confirmBuiltinSave, setConfirmBuiltinSave] = React.useState(false);

  const granted = draft && draft.roleId === detail?.id ? draft.keys : savedKeys;
  const scope: DataScope = draft && draft.roleId === detail?.id ? draft.scope : savedScope;
  const setGranted = (keys: string[]) =>
    setDraft({ roleId: detail?.id ?? 0, keys, scope });
  const setScope = (next: DataScope) =>
    setDraft({ roleId: detail?.id ?? 0, keys: granted, scope: next });

  const isDirty = !sameKeys(granted, savedKeys) || scope !== savedScope;
  // 演示模式只读：示例数据绝不写入真实库（阶段 4 §6.3）。
  const readOnly = props.demo || !props.permissions.update || detail?.code === "admin";
  const grantedCount = props.catalog ? countGranted(props.catalog.groups, granted) : 0;

  // 离开页面（刷新/关闭标签）时提示未保存变更（§6.2）。
  React.useEffect(() => {
    if (!isDirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  // 非法 roleId 回退到第一个角色时提示一次，并把 URL 纠正为实际选中的角色。
  const roleMissing = props.roleMissing;
  const noticeShown = React.useRef(false);
  React.useEffect(() => {
    if (!roleMissing || noticeShown.current) return;
    noticeShown.current = true;
    toast({ title: "角色不存在，已切换到默认角色" });
    if (detail) {
      const params = new URLSearchParams({ roleId: String(detail.id) });
      if (props.tab !== "permissions") params.set("tab", props.tab);
      if (props.demo) params.set("demo", "1");
      router.replace(`/system/roles?${params.toString()}`);
    }
  }, [roleMissing, detail, props.demo, props.tab, router, toast]);

  function guard(action: () => void) {
    if (isDirty) setPendingNav(() => action);
    else action();
  }

  function goTo(next: { roleId?: number; tab?: RoleTabKey; page?: number }) {
    const params = new URLSearchParams();
    params.set("roleId", String(next.roleId ?? detail?.id ?? ""));
    const tab = next.tab ?? props.tab;
    if (tab !== "permissions") params.set("tab", tab);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    if (props.demo) params.set("demo", "1");
    router.push(`/system/roles?${params.toString()}`);
  }

  function selectRole(role: RoleSummary) {
    if (role.id === detail?.id) return;
    guard(() => goTo({ roleId: role.id, tab: props.tab }));
  }

  function changeTab(tab: RoleTabKey) {
    if (tab === props.tab) return;
    guard(() => goTo({ tab }));
  }

  function openForm(mode: "create" | "edit") {
    if (props.demo) {
      toast({ title: "演示模式只读，示例数据不会被修改。" });
      return;
    }
    setFormMode(mode);
  }

  // 内置角色的权限/数据范围保存前必须二次确认（阶段 4 §3.9）。
  function requestSave() {
    if (!detail || readOnly) return;
    if (detail.is_builtin) setConfirmBuiltinSave(true);
    else void save();
  }

  async function save() {
    if (!detail) return;
    if (props.demo) {
      toast({ title: "演示模式只读，示例数据不会被修改。" });
      return;
    }
    setSaving(true);
    try {
      await saveRolePermissions(detail.id, { granted_keys: granted, data_scope: scope });
      setDraft(null);
      toast({ title: props.tab === "scope" ? "数据范围已保存" : "权限已保存" });
      router.refresh();
    } catch (error) {
      const message =
        error instanceof ApiError && error.code === 40301
          ? "管理员角色的权限与数据范围不可修改"
          : "保存失败，请重试";
      toast({ title: message, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function removeRole() {
    if (!detail) return;
    if (props.demo) {
      toast({ title: "演示模式只读，示例数据不会被修改。" });
      return;
    }
    try {
      await deleteRole(detail.id);
      toast({ title: "角色已删除" });
      const next = props.roles.items.find((item) => item.id !== detail.id);
      const params = new URLSearchParams();
      if (next) params.set("roleId", String(next.id));
      if (props.demo) params.set("demo", "1");
      router.push(params.size > 0 ? `/system/roles?${params.toString()}` : "/system/roles");
    } catch (error) {
      const message =
        error instanceof ApiError && error.code === 40903
          ? "角色仍被成员使用，不能删除"
          : error instanceof ApiError && error.code === 40301
            ? "内置角色不可删除"
            : "删除失败，请重试";
      toast({ title: message, variant: "error" });
    }
  }

  if (props.rolesError) {
    return (
      <div className="rounded-[12px] border border-border bg-card shadow-subtle">
        <ErrorState
          title="角色列表加载失败"
          description="服务暂时不可用，请稍后重试。"
          onRetry={() => router.refresh()}
        />
      </div>
    );
  }

  if (props.roles.items.length === 0) {
    return (
      <div className="rounded-[12px] border border-border bg-card shadow-subtle">
        <ErrorState title="角色数据缺失，请联系管理员" description="系统至少应包含 4 个内置角色。" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="rounded-[12px] border border-border bg-card shadow-subtle">
        <ErrorState title="角色加载失败" description="服务暂时不可用，请稍后重试。" onRetry={() => router.refresh()} />
      </div>
    );
  }

  const saveLabel = props.tab === "scope" ? "保存数据范围" : "保存变更";

  return (
    <>
      {props.demo ? (
        <span className="fixed top-3 right-4 z-50 rounded-full bg-status-mock px-3 py-1 text-[10px] font-bold tracking-[0.08em] text-status-mock-foreground">
          MOCK
        </span>
      ) : null}

      <PageHeader
        eyebrow="SYSTEM / ROLE MATRIX"
        title="角色与权限"
        description="按角色配置功能权限与数据范围，成员通过角色继承；一人可多角色，权限取并集。"
        actions={
          <>
            {props.permissions.viewAudit ? (
              <ActionButton variant="secondary" onClick={() => setAuditOpen(true)}>
                <History aria-hidden="true" />
                变更记录
              </ActionButton>
            ) : null}
            {props.permissions.create && !props.demo ? (
              <ActionButton onClick={() => openForm("create")}>
                <Plus aria-hidden="true" />
                新建角色
              </ActionButton>
            ) : null}
          </>
        }
      />

      {/* 标题区下边距 20px（§3.1 / 画板 role-layout margin-top:20px）。 */}
      <div className="role-layout mt-5">
        <RoleList
          roles={props.roles.items}
          roleCount={props.roles.role_count}
          memberTotal={props.roles.member_total}
          selectedId={detail.id}
          canCreate={props.permissions.create && !props.demo}
          onSelect={selectRole}
          onCreate={() => openForm("create")}
          demo={props.demo}
        />

        <section className="min-w-0 overflow-hidden rounded-[12px] border border-border bg-card shadow-subtle">
          <RoleDetailHeader
            name={detail.name}
            description={detail.description}
            isBuiltin={detail.is_builtin}
            memberCount={detail.member_count}
            updatedAt={detail.updated_at}
            updatedByName={detail.updated_by_name ?? null}
            activeTab={props.tab}
            actions={{
              canUpdate: props.permissions.update && !props.demo,
              // 内置角色不可删除，菜单里直接隐藏该项（阶段 4 §3.5）。
              canDelete: props.permissions.delete && !detail.is_builtin && !props.demo,
              onEditInfo: () => openForm("edit"),
              onDelete: removeRole,
            }}
            onTabChange={changeTab}
          />

          {props.tab === "permissions" ? (
            props.catalog ? (
              <div className="pt-1">
                <PermissionMatrix
                  groups={props.catalog.groups}
                  grantedKeys={granted}
                  readOnly={readOnly}
                  disabled={saving}
                  onChange={setGranted}
                />
              </div>
            ) : (
              <ErrorState title="权限矩阵加载失败" description="服务暂时不可用，请稍后重试。" onRetry={() => router.refresh()} />
            )
          ) : null}

          {props.tab === "scope" ? (
            <ScopeTab value={scope} disabled={readOnly || saving} onChange={setScope} />
          ) : null}

          {props.tab === "members" ? (
            props.members ? (
              <MembersTab
                roleId={detail.id}
                roleName={detail.name}
                members={props.members.items}
                total={props.members.total}
                page={props.members.page}
                pageSize={PAGE_SIZE}
                canRemove={
                  !props.demo &&
                  props.permissions.removeMember &&
                  !(detail.is_builtin && detail.code === "admin")
                }
                currentUserId={props.currentUserId}
                onRemoved={() => {
                  toast({ title: "已移除成员" });
                  router.refresh();
                }}
                onFailed={(message) => toast({ title: message, variant: "error" })}
                onPageChange={(page) => goTo({ page })}
              />
            ) : (
              <ErrorState title="成员加载失败" description="服务暂时不可用，请稍后重试。" onRetry={() => router.refresh()} />
            )
          ) : null}

          {props.tab !== "members" ? (
            <div
              className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-divider-soft bg-card px-5 py-3"
            >
              {/* 计数与进度条在只读态也要显示：§3.6 要求 admin 固定显示 41/50（82%），不是隐藏。 */}
              <div className="flex items-center gap-3">
                <span className="text-[11.5px] text-muted-foreground">
                  已授予 <strong className="font-bold text-foreground">{grantedCount}</strong> / 50 项功能权限
                </span>
                <progress
                  aria-label="已授予权限占比"
                  value={grantedCount}
                  max={50}
                  className="h-1 w-24 appearance-none overflow-hidden rounded-full bg-divider-soft [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-divider-soft [&::-webkit-progress-value]:bg-primary"
                />
              </div>
              {readOnly ? (
                <span className="text-[11px] text-muted-foreground">
                  {props.demo
                    ? "演示模式只读：示例数据不会被修改。"
                    : detail.code === "admin"
                      ? "管理员角色的权限与数据范围固定，不可修改。"
                      : "当前账号无修改权限，仅可查看。"}
                </span>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving || !isDirty}
                      onClick={() => setDraft(null)}
                      className="h-[34px] rounded-[6px] border border-input bg-card px-[12px] text-[11.5px] font-semibold text-foreground hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      恢复默认
                    </button>
                    <button
                      type="button"
                      disabled={saving || !isDirty}
                      onClick={requestSave}
                      className="h-[34px] rounded-[6px] bg-primary px-[14px] text-[11.5px] font-semibold text-primary-foreground hover:bg-primary-strong disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {saving ? "保存中…" : saveLabel}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </section>
      </div>

      <ConfirmDialog
        open={pendingNav !== null}
        onOpenChange={(open) => {
          if (!open) setPendingNav(null);
        }}
        title="放弃未保存的变更？"
        description="有未保存的权限变更，切换后将丢失。"
        confirmText="放弃并切换"
        onConfirm={() => {
          // 放弃变更必须真正丢弃草稿：否则切回原角色时被丢弃的勾选会“复活”（§3.10）。
          const action = pendingNav;
          setPendingNav(null);
          setDraft(null);
          action?.();
        }}
      />

      <AuditListDrawer
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        module="角色权限"
        demo={props.demo}
      />

      <ConfirmDialog
        open={confirmBuiltinSave}
        onOpenChange={(open) => {
          if (!open) setConfirmBuiltinSave(false);
        }}
        title="内置角色变更"
        description="内置角色变更会影响所有成员，确认继续？"
        confirmText="确认保存"
        onConfirm={() => {
          setConfirmBuiltinSave(false);
          void save();
        }}
      />

      {formMode ? (
        <RoleFormDialog
          mode={formMode}
          role={formMode === "edit" ? detail : undefined}
          roles={props.roles.items}
          onClose={() => setFormMode(null)}
          onSaved={(roleId, message) => {
            setFormMode(null);
            toast({ title: message });
            const params = new URLSearchParams({ roleId: String(roleId) });
            if (props.demo) params.set("demo", "1");
            router.push(`/system/roles?${params.toString()}`);
          }}
        />
      ) : null}
    </>
  );
}
