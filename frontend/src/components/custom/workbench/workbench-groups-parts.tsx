"use client";

import type { FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import type {
  WorkbenchGroupCandidate,
  WorkbenchGroupItem,
} from "@/lib/api/workbench";

export type GroupFieldErrors = { name?: string; member_ids?: string; form?: string };

export const WB_GROUP_INPUT_CLASS =
  "h-9 w-full min-w-0 rounded-[6px] border border-input bg-surface-input px-3 text-[13px] leading-[18px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary-focus focus:ring-2 focus:ring-primary-focus/20 aria-invalid:border-primary-text disabled:cursor-not-allowed disabled:opacity-60";

export function CandidatePicker({
  candidates,
  selectedIds,
  onToggle,
  editingGroupId,
  disabled,
  idPrefix,
}: {
  candidates: WorkbenchGroupCandidate[];
  selectedIds: number[];
  onToggle: (id: number) => void;
  editingGroupId: number | null;
  disabled: boolean;
  idPrefix: string;
}) {
  if (candidates.length === 0) {
    return <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">暂无可加入的报单人</p>;
  }
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[13px] leading-[18px] font-medium text-foreground">
        成员
        <span className="ml-1.5 font-normal text-muted-foreground">已选 {selectedIds.length} 人</span>
      </legend>
      <div className="max-h-[224px] overflow-y-auto rounded-[8px] border border-border bg-card p-1">
        {candidates.map((candidate) => {
          const checked = selectedIds.includes(candidate.id);
          const hint =
            editingGroupId !== null
              ? candidate.group_id === editingGroupId
                ? "本组成员"
                : candidate.group_id !== null
                  ? `现属：${candidate.group_name}，保存后移入本组`
                  : "未分组"
              : candidate.group_id !== null
                ? `现属：${candidate.group_name}`
                : "未分组";
          return (
            <label
              key={candidate.id}
              htmlFor={`${idPrefix}-member-${candidate.id}`}
              className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-[6px] px-2 py-2 hover:bg-surface-hover"
            >
              <input
                id={`${idPrefix}-member-${candidate.id}`}
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => onToggle(candidate.id)}
                className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              />
              <span className="min-w-0">
                <span className="block text-[13px] leading-[18px] font-medium break-words text-foreground">
                  {candidate.name}
                </span>
                <span className="block text-[12px] leading-4 break-words text-muted-foreground">
                  {hint}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function GroupEditForm({
  group,
  candidates,
  name,
  selectedIds,
  errors,
  saving,
  disabled,
  onNameChange,
  onToggle,
  onCancel,
  onSubmit,
}: {
  group: WorkbenchGroupItem;
  candidates: WorkbenchGroupCandidate[];
  name: string;
  selectedIds: number[];
  errors: GroupFieldErrors;
  saving: boolean;
  disabled: boolean;
  onNameChange: (value: string) => void;
  onToggle: (id: number) => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const candidateIds = new Set(candidates.map((candidate) => candidate.id));
  const nonCandidates = group.members.filter((member) => !candidateIds.has(member.id));

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <h4 className="m-0 text-[14px] leading-5 font-semibold text-foreground">编辑分组</h4>
      <div>
        <label
          htmlFor={`wb-edit-group-name-${group.id}`}
          className="mb-1 block text-[13px] leading-[18px] font-medium text-foreground"
        >
          分组名称
        </label>
        <input
          id={`wb-edit-group-name-${group.id}`}
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          maxLength={20}
          disabled={disabled}
          autoComplete="off"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? `wb-edit-group-name-error-${group.id}` : undefined}
          className={WB_GROUP_INPUT_CLASS}
        />
        {errors.name ? (
          <p
            id={`wb-edit-group-name-error-${group.id}`}
            role="alert"
            className="mt-1 mb-0 text-[12px] leading-4 text-primary-text"
          >
            {errors.name}
          </p>
        ) : null}
      </div>
      <CandidatePicker
        candidates={candidates}
        selectedIds={selectedIds}
        onToggle={onToggle}
        editingGroupId={group.id}
        disabled={disabled}
        idPrefix={`wb-edit-${group.id}`}
      />
      {nonCandidates.length > 0 ? (
        <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">
          以下成员已不在报单人候选人中，保存后将移出：
          {nonCandidates.map((member) => member.name).join("、")}
        </p>
      ) : null}
      {errors.member_ids ? (
        <p role="alert" className="m-0 text-[12px] leading-4 text-primary-text">
          {errors.member_ids}
        </p>
      ) : null}
      {errors.form ? (
        <p role="alert" className="m-0 text-[12px] leading-4 text-primary-text">
          {errors.form}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <ActionButton variant="secondary" size="md" disabled={disabled} onClick={onCancel}>
          取消
        </ActionButton>
        <ActionButton type="submit" size="md" disabled={disabled}>
          {saving ? "正在保存…" : "保存分组"}
        </ActionButton>
      </div>
    </form>
  );
}

export function GroupSummary({
  group,
  busy,
  onEdit,
  onDelete,
}: {
  group: WorkbenchGroupItem;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="m-0 text-[14px] leading-5 font-semibold break-words text-foreground">
            {group.name}
          </h4>
          <p className="mt-0.5 mb-0 text-[12px] leading-4 text-muted-foreground">
            {group.members.length} 名成员
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <ActionButton variant="secondary" size="sm" disabled={busy} onClick={onEdit}>
            <Pencil aria-hidden="true" className="size-3.5" />
            编辑
          </ActionButton>
          <ActionButton variant="dangerText" size="sm" disabled={busy} onClick={onDelete}>
            <Trash2 aria-hidden="true" className="size-3.5" />
            删除
          </ActionButton>
        </div>
      </div>
      {group.members.length === 0 ? (
        <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">暂无成员</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {group.members.map((member) => (
            <span
              key={member.id}
              className="inline-flex min-h-6 items-center rounded-full bg-pill-grey px-2 text-[12px] leading-4 font-medium text-pill-grey-ink"
            >
              {member.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
