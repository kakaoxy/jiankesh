"use client";

import * as React from "react";
import { Plus, UsersRound } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { ApiError } from "@/lib/api-client";
import {
  createWorkbenchGroup,
  deleteWorkbenchGroup,
  fetchWorkbenchGroups,
  updateWorkbenchGroup,
  type WorkbenchGroupItem,
  type WorkbenchGroupsResponse,
} from "@/lib/api/workbench";
import { Skeleton } from "@/components/custom/workbench/workbench-skeletons";
import {
  CandidatePicker,
  GroupEditForm,
  GroupSummary,
  WB_GROUP_INPUT_CLASS,
  type GroupFieldErrors,
} from "@/components/custom/workbench/workbench-groups-parts";

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message || "操作失败，请稍后重试。";
  return "网络异常，请稍后重试。";
}

function mapFormError(error: unknown): GroupFieldErrors {
  if (error instanceof ApiError) {
    const fieldErrors = error.fieldErrors ?? {};
    const mapped: GroupFieldErrors = {};
    if (fieldErrors.name) mapped.name = fieldErrors.name;
    if (fieldErrors.member_ids) mapped.member_ids = fieldErrors.member_ids;
    if (!mapped.name && !mapped.member_ids) {
      mapped.form = error.message || "操作失败，请稍后重试。";
    }
    return mapped;
  }
  return { form: "网络异常，请稍后重试。" };
}

export function WorkbenchGroupsDialog({
  open,
  onOpenChange,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [result, setResult] = React.useState<{
    key: number;
    data: WorkbenchGroupsResponse;
  } | null>(null);
  const [errorState, setErrorState] = React.useState<{ key: number; message: string } | null>(
    null,
  );
  const [reloadKey, setReloadKey] = React.useState(0);
  const loadSeq = React.useRef(0);
  const data = result && result.key === reloadKey ? result.data : null;
  const loadError = errorState && errorState.key === reloadKey ? errorState.message : null;
  const loading = !loadError && !data;

  const [createName, setCreateName] = React.useState("");
  const [createIds, setCreateIds] = React.useState<number[]>([]);
  const [createErrors, setCreateErrors] = React.useState<GroupFieldErrors>({});
  const [creating, setCreating] = React.useState(false);

  const [editingId, setEditingId] = React.useState<number | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editIds, setEditIds] = React.useState<number[]>([]);
  const [editErrors, setEditErrors] = React.useState<GroupFieldErrors>({});
  const [saving, setSaving] = React.useState(false);

  const [deleteTarget, setDeleteTarget] = React.useState<WorkbenchGroupItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const busyRef = React.useRef(false);
  const busy = creating || saving || deleting;

  React.useEffect(() => {
    if (!open) return;
    const seq = ++loadSeq.current;
    const key = reloadKey;
    fetchWorkbenchGroups().then(
      (response) => {
        if (seq !== loadSeq.current) return;
        setResult({ key, data: response });
        setErrorState(null);
      },
      (error: unknown) => {
        if (seq !== loadSeq.current) return;
        setErrorState({ key, message: describeError(error) });
      },
    );
    return () => {
      loadSeq.current += 1;
    };
  }, [open, reloadKey]);

  function handleOpenChange(next: boolean) {
    if (!next && busyRef.current) return;
    if (!next) {
      setFeedback(null);
      setResult(null);
      setErrorState(null);
      setReloadKey(0);
      setCreateName("");
      setCreateIds([]);
      setCreateErrors({});
      setEditingId(null);
      setEditErrors({});
      setDeleteTarget(null);
    }
    onOpenChange(next);
  }

  function toggleCreate(id: number) {
    if (busyRef.current) return;
    setCreateIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function toggleEdit(id: number) {
    if (busyRef.current) return;
    setEditIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setCreating(true);
    setCreateErrors({});
    setFeedback(null);
    try {
      const response = await createWorkbenchGroup({ name: createName, member_ids: createIds });
      setResult({ key: reloadKey, data: response });
      setErrorState(null);
      setCreateName("");
      setCreateIds([]);
      setFeedback({ tone: "success", message: "已创建分组" });
      if (editingId !== null) syncEditingFromResponse(response, editingId);
      onChanged();
    } catch (error) {
      setCreateErrors(mapFormError(error));
    } finally {
      busyRef.current = false;
      setCreating(false);
    }
  }

  function startEdit(group: WorkbenchGroupItem) {
    if (busyRef.current) return;
    const candidateIds = new Set((data?.candidates ?? []).map((candidate) => candidate.id));
    setEditingId(group.id);
    setEditName(group.name);
    setEditIds(group.members.filter((member) => candidateIds.has(member.id)).map((member) => member.id));
    setEditErrors({});
  }

  function cancelEdit() {
    if (busyRef.current || saving) return;
    setEditingId(null);
    setEditErrors({});
  }

  function syncEditingFromResponse(response: WorkbenchGroupsResponse, groupId: number | null) {
    if (groupId === null) return;
    const nextGroup = response.groups.find((item) => item.id === groupId);
    if (!nextGroup) {
      setEditingId(null);
      setEditErrors({});
      return;
    }
    const candidateIds = new Set(response.candidates.map((candidate) => candidate.id));
    setEditName(nextGroup.name);
    setEditIds(
      nextGroup.members
        .filter((member) => candidateIds.has(member.id))
        .map((member) => member.id),
    );
    setEditErrors({});
  }

  async function handleSaveEdit(event: React.FormEvent<HTMLFormElement>, groupId: number) {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    setEditErrors({});
    setFeedback(null);
    try {
      const response = await updateWorkbenchGroup(groupId, {
        name: editName,
        member_ids: editIds,
      });
      setResult({ key: reloadKey, data: response });
      setErrorState(null);
      setEditingId(null);
      setFeedback({ tone: "success", message: "已保存分组" });
      onChanged();
    } catch (error) {
      setEditErrors(mapFormError(error));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || busyRef.current) return;
    busyRef.current = true;
    setDeleting(true);
    setFeedback(null);
    const target = deleteTarget;
    try {
      const response = await deleteWorkbenchGroup(target.id);
      setResult({ key: reloadKey, data: response });
      setErrorState(null);
      if (editingId === target.id) {
        setEditingId(null);
        setEditErrors({});
      } else {
        syncEditingFromResponse(response, editingId);
      }
      setFeedback({ tone: "success", message: "已删除分组" });
      onChanged();
    } catch (error) {
      setFeedback({ tone: "error", message: `删除分组失败：${describeError(error)}` });
    } finally {
      busyRef.current = false;
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  return (
    <>
      <OverlayPanel
        open={open}
        onOpenChange={handleOpenChange}
        variant="drawer"
        title="管理报单人分组"
        description="分组只用于工作台的展示与筛选，不改变订单归属、销售人分配与绩效佣金归属。一人只能加入一个分组。"
        icon={<UsersRound aria-hidden="true" className="size-[18px]" />}
        submitting={busy}
        footer={
          <p className="m-0 w-full text-left text-[12px] leading-[18px] text-muted-foreground">
            分组仅在工作台生效；「未分组」不是实际组，不能重命名 / 删除。
          </p>
        }
      >
        {feedback ? (
          <div
            role={feedback.tone === "error" ? "alert" : "status"}
            aria-live={feedback.tone === "error" ? "assertive" : "polite"}
            className={
              feedback.tone === "error"
                ? "mb-4 rounded-[8px] border border-primary-border bg-primary-soft px-3.5 py-2.5 text-[13px] leading-5 text-primary-text"
                : "mb-4 rounded-[8px] border border-pill-green-ink/20 bg-pill-green px-3.5 py-2.5 text-[13px] leading-5 text-pill-green-ink"
            }
          >
            {feedback.message}
          </div>
        ) : null}
        {loading ? (
          <div role="status" aria-live="polite" className="flex flex-col gap-4">
            <span className="sr-only">分组加载中</span>
            <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-surface-group p-4">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
            {[0, 1].map((item) => (
              <div key={item} className="flex flex-col gap-2 rounded-[12px] border border-border p-4">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-4 w-48" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-2 rounded-[12px] border border-border bg-card px-6 py-10 text-center"
          >
            <p className="m-0 text-[14px] font-semibold text-foreground">分组加载失败</p>
            <p className="m-0 text-[13px] leading-5 text-muted-foreground">{loadError}</p>
            <ActionButton
              variant="secondary"
              size="md"
              className="mt-2"
              onClick={() => {
                setErrorState(null);
                setReloadKey((current) => current + 1);
              }}
            >
              重试
            </ActionButton>
          </div>
        ) : data ? (
          <div className="flex flex-col gap-5">
            <section
              aria-labelledby="wb-create-group-title"
              className="rounded-[12px] border border-border bg-surface-group p-4"
            >
              <h3
                id="wb-create-group-title"
                className="m-0 text-[14px] leading-5 font-semibold text-foreground"
              >
                新建分组
              </h3>
              <p className="mt-1 mb-3 text-[12px] leading-[18px] text-muted-foreground">
                输入分组名称并选择成员；成员可不选，创建后可继续编辑。
              </p>
              <form onSubmit={handleCreate} noValidate className="flex flex-col gap-3">
                <div>
                  <label
                    htmlFor="wb-create-group-name"
                    className="mb-1 block text-[13px] leading-[18px] font-medium text-foreground"
                  >
                    分组名称
                  </label>
                  <input
                    id="wb-create-group-name"
                    value={createName}
                    onChange={(event) => setCreateName(event.target.value)}
                    maxLength={20}
                    disabled={busy}
                    autoComplete="off"
                    placeholder="例如：按揭一组"
                    aria-invalid={createErrors.name ? true : undefined}
                    aria-describedby={createErrors.name ? "wb-create-group-name-error" : undefined}
                    className={WB_GROUP_INPUT_CLASS}
                  />
                  {createErrors.name ? (
                    <p
                      id="wb-create-group-name-error"
                      role="alert"
                      className="mt-1 mb-0 text-[12px] leading-4 text-primary-text"
                    >
                      {createErrors.name}
                    </p>
                  ) : null}
                </div>
                <CandidatePicker
                  candidates={data.candidates}
                  selectedIds={createIds}
                  onToggle={toggleCreate}
                  editingGroupId={null}
                  disabled={busy}
                  idPrefix="wb-create"
                />
                {createErrors.member_ids ? (
                  <p role="alert" className="m-0 text-[12px] leading-4 text-primary-text">
                    {createErrors.member_ids}
                  </p>
                ) : null}
                {createErrors.form ? (
                  <p role="alert" className="m-0 text-[12px] leading-4 text-primary-text">
                    {createErrors.form}
                  </p>
                ) : null}
                <div className="flex justify-end">
                  <ActionButton type="submit" size="md" disabled={busy}>
                    <Plus aria-hidden="true" className="size-3.5" />
                    {creating ? "正在创建…" : "创建分组"}
                  </ActionButton>
                </div>
              </form>
            </section>

            <section aria-labelledby="wb-group-list-title" className="flex flex-col gap-2.5">
              <h3
                id="wb-group-list-title"
                className="m-0 text-[14px] leading-5 font-semibold text-foreground"
              >
                已有分组
                <span className="ml-1.5 font-mono text-[12px] font-normal text-muted-foreground">
                  {data.groups.length} 个
                </span>
              </h3>
              {data.groups.length === 0 ? (
                <p className="m-0 rounded-[8px] border border-dashed border-border px-4 py-6 text-center text-[13px] leading-5 text-muted-foreground">
                  还没有报单人分组，可在上方创建。
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {data.groups.map((group) => (
                    <li key={group.id} className="rounded-[12px] border border-border bg-card p-4">
                      {editingId === group.id ? (
                        <GroupEditForm
                          group={group}
                          candidates={data.candidates}
                          name={editName}
                          selectedIds={editIds}
                          errors={editErrors}
                          saving={saving}
                          disabled={busy}
                          onNameChange={setEditName}
                          onToggle={toggleEdit}
                          onCancel={cancelEdit}
                          onSubmit={(event) => handleSaveEdit(event, group.id)}
                        />
                      ) : (
                        <GroupSummary
                          group={group}
                          busy={busy}
                          onEdit={() => startEdit(group)}
                          onDelete={() => setDeleteTarget(group)}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </OverlayPanel>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title="删除分组"
        description="删除后，该组成员将变为未分组，不改变订单归属与绩效。是否删除？"
        confirmText="删除分组"
        cancelText="取消"
        destructive
        onConfirm={() => {
          void handleConfirmDelete();
        }}
      />
    </>
  );
}
