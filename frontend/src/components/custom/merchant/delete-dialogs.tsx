"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { deleteAgent, deleteStore } from "@/lib/api/merchant";
import type { MerchantAgentResponse, MerchantStoreResponse } from "@/lib/api/merchant";
import { ApiError } from "@/lib/api-client";

type DeleteStoreProps = {
  store: MerchantStoreResponse;
  onClose: () => void;
  onDeleted: (message: string) => void;
};

/** 由父组件按需挂载：每次打开都是新实例，输入确认状态天然重置。 */
export function DeleteStoreDialog({ store, onClose, onDeleted }: DeleteStoreProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const matched = typed.trim() === store.name;

  async function confirm() {
    if (!matched) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await deleteStore(store.id);
      const suffix = result.deleted_agents > 0 ? `，级联移除 ${result.deleted_agents} 名经纪人` : "";
      onDeleted(`门店「${store.name}」已删除${suffix}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "网络异常，请稍后重试");
      setSubmitting(false);
    }
  }

  return (
    <OverlayPanel
      open
      onOpenChange={(next) => {
        if (!next && !submitting) onClose();
      }}
      variant="modal"
      icon={<Trash2 aria-hidden="true" className="size-4" />}
      title="删除门店"
      description="删除后不可恢复，请在下方输入门店名称确认。"
      widthClassName="!w-[460px]"
      layer="top"
      submitting={submitting}
      footer={(requestClose) => (
        <div className="flex w-full items-center justify-end gap-2">
          <ActionButton variant="secondary" onClick={requestClose} disabled={submitting}>
            取消
          </ActionButton>
          <ActionButton variant="primary" onClick={confirm} disabled={!matched || submitting}>
            {submitting ? "删除中…" : "确认删除"}
          </ActionButton>
        </div>
      )}
    >
      <div className="space-y-3">
        <div className="rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2.5 text-[11px] leading-relaxed text-primary-text">
          <p className="font-semibold">{store.name}</p>
          <p className="mt-1">
            将同时删除该门店下 {store.agent_total} 名经纪人（含停用 {store.agent_disabled} 名）。
            历史报单中的门店与经纪人名称快照保留，不受影响。
          </p>
        </div>
        {error ? (
          <p role="alert" className="text-[11px] text-destructive">
            {error}
          </p>
        ) : null}
        <Field
          label={`输入门店名称「${store.name}」以确认`}
          htmlFor="delete-store-name"
        >
          <Input
            id="delete-store-name"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="门店名称"
          />
        </Field>
        {typed.length > 0 && !matched ? (
          <p className="text-[10px] text-muted-foreground">名称不一致，确认按钮仍不可用。</p>
        ) : null}
      </div>
    </OverlayPanel>
  );
}

type DeleteAgentProps = {
  agent: MerchantAgentResponse;
  onClose: () => void;
  onDeleted: (message: string) => void;
};

export function DeleteAgentDialog({ agent, onClose, onDeleted }: DeleteAgentProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const matched = typed.trim() === agent.name;

  async function confirm() {
    if (!matched) return;
    setSubmitting(true);
    setError(null);
    try {
      await deleteAgent(agent.id);
      onDeleted(`经纪人「${agent.name}」已删除`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "网络异常，请稍后重试");
      setSubmitting(false);
    }
  }

  return (
    <OverlayPanel
      open
      onOpenChange={(next) => {
        if (!next && !submitting) onClose();
      }}
      variant="modal"
      icon={<Trash2 aria-hidden="true" className="size-4" />}
      title="删除经纪人"
      description="删除后不可恢复，请在下方输入姓名确认。"
      widthClassName="!w-[460px]"
      layer="top"
      submitting={submitting}
      footer={(requestClose) => (
        <div className="flex w-full items-center justify-end gap-2">
          <ActionButton variant="secondary" onClick={requestClose} disabled={submitting}>
            取消
          </ActionButton>
          <ActionButton variant="primary" onClick={confirm} disabled={!matched || submitting}>
            {submitting ? "删除中…" : "确认删除"}
          </ActionButton>
        </div>
      )}
    >
      <div className="space-y-3">
        <div className="rounded-[6px] border border-border bg-surface-raised px-3 py-2.5 text-[11px]">
          <p className="font-semibold">{agent.name}</p>
          <p className="mt-1 text-muted-foreground">
            所属门店：{agent.store_name} · 销售：{agent.owner_name}
          </p>
          <p className="mt-1 text-muted-foreground">历史报单已保存姓名快照，删除不影响历史数据。</p>
        </div>
        {error ? (
          <p role="alert" className="text-[11px] text-destructive">
            {error}
          </p>
        ) : null}
        <Field
          label={`输入姓名「${agent.name}」以确认`}
          htmlFor="delete-agent-name"
        >
          <Input
            id="delete-agent-name"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="经纪人姓名"
          />
        </Field>
      </div>
    </OverlayPanel>
  );
}
