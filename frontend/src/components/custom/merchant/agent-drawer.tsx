"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { FormError, SectionTitle, StatusToggle } from "@/components/custom/banks/drawer-parts";
import { Field, Input, Textarea } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { ActionButton } from "@/components/custom/action-button";
import { createAgent, updateAgent } from "@/lib/api/merchant";
import type { MerchantAgentResponse, MerchantStoreOption } from "@/lib/api/merchant";
import { ApiError } from "@/lib/api-client";
import { agentFormSchema, type AgentFormValues } from "@/lib/validation/merchant";

type Props = {
  open: boolean;
  mode: "create" | "edit";
  agent: MerchantAgentResponse | null;
  stores: MerchantStoreOption[];
  defaultStoreId?: number | null;
  lockStore: boolean;
  onRequestDelete?: () => void;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const STATUS_OPTIONS = [
  { value: "active", label: "启用" },
  { value: "disabled", label: "停用" },
] as const;

function toFormValues(agent: MerchantAgentResponse | null, storeId: number | null): AgentFormValues {
  return {
    store_id: agent?.store_id ?? storeId ?? 0,
    name: agent?.name ?? "",
    phone: agent?.phone ?? "",
    status: agent?.status ?? "active",
    remark: agent?.remark ?? "",
  };
}

export function AgentDrawer({
  open,
  mode,
  agent,
  stores,
  defaultStoreId,
  lockStore,
  onRequestDelete,
  onClose,
  onSaved,
}: Props) {
  const [serverError, setServerError] = useState<string | null>(null);
  // 销售仅有一家门店时锁定；多家时下拉只含本人门店（后端 options 已按 owner 收窄）。
  const lockStoreSelection = lockStore && stores.length <= 1;
  const scopedStoreId =
    defaultStoreId ?? (lockStoreSelection ? (stores[0]?.id ?? null) : null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<AgentFormValues>({
    resolver: zodResolver(agentFormSchema),
    mode: "onBlur",
    defaultValues: toFormValues(agent, scopedStoreId),
  });

  useEffect(() => {
    if (!open) return;
    setServerError(null);
    reset(toFormValues(agent, scopedStoreId));
  }, [open, agent, scopedStoreId, lockStoreSelection, reset]);

  async function onSubmit(values: AgentFormValues) {
    setServerError(null);
    const payload = {
      ...values,
      phone: values.phone || null,
      remark: values.remark || null,
    };
    try {
      if (mode === "edit" && agent) {
        await updateAgent(agent.id, payload);
        onSaved(`经纪人「${values.name}」已更新`);
      } else {
        await createAgent(payload);
        onSaved(`经纪人「${values.name}」已添加`);
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setServerError(error.message);
        for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
          if (field in values) setError(field as keyof AgentFormValues, { message });
        }
      } else {
        setServerError("网络异常，请稍后重试");
      }
    }
  }

  const status = watch("status");
  const storeId = watch("store_id");
  const selectedStore = stores.find((store) => store.id === storeId) ?? null;

  return (
    <OverlayPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      variant="drawer"
      title={mode === "edit" ? "编辑经纪人" : "新增经纪人"}
      description="经纪人随门店归属销售；停用后仅停止新报单选择，历史报单保留名称快照。"
      widthClassName="!w-[640px]"
      dirty={isDirty}
      submitting={isSubmitting}
      footer={(requestClose) => (
        <div className="flex w-full items-center justify-between gap-3">
          <p className="text-[9.5px] text-text-faint">
            带 <span className="text-primary-text">*</span> 为必填项
          </p>
          <div className="flex items-center gap-2">
            <ActionButton variant="ghost" onClick={requestClose} disabled={isSubmitting}>
              取消
            </ActionButton>
            <ActionButton type="submit" form="merchant-agent-form" disabled={isSubmitting}>
              {isSubmitting ? "保存中…" : mode === "edit" ? "保存修改" : "添加经纪人"}
            </ActionButton>
          </div>
        </div>
      )}
    >
      <form id="merchant-agent-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {serverError ? (
          <p role="alert" className="rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2 text-[11px] text-primary-text">
            {serverError}
          </p>
        ) : null}

        <section>
          <SectionTitle index="01" title="归属门店" hint="决定数据范围" />
          <Field label="所属门店" htmlFor="agent-store" required error={errors.store_id?.message}>
            {lockStoreSelection ? (
              <>
                <Input id="agent-store" value={selectedStore?.name ?? "—"} readOnly aria-readonly="true" />
                <input type="hidden" {...register("store_id", { valueAsNumber: true })} />
                <p className="mt-1 text-[9.5px] text-text-faint">销售账号固定选择本人门店。</p>
              </>
            ) : (
              <select
                id="agent-store"
                aria-invalid={errors.store_id ? true : undefined}
                className="h-[38px] w-full rounded-[6px] border border-input bg-card px-2.5 text-[12px]"
                {...register("store_id", { valueAsNumber: true })}
              >
                <option value={0}>请选择门店</option>
                {stores.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.name}（{store.owner_name}）{store.status === "disabled" ? " · 已停用" : ""}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="mt-2 rounded-[6px] border border-divider-users bg-surface-raised px-3 py-2 text-[10px] text-muted-foreground">
            {selectedStore ? (
              <>
                归属销售 <span className="font-semibold text-foreground">{selectedStore.owner_name}</span>
                {selectedStore.status === "disabled" ? (
                  <span className="ml-2 text-primary-text">门店已停用，建议先启用门店</span>
                ) : null}
              </>
            ) : (
              "选择门店后自动带出归属销售。"
            )}
          </div>
        </section>

        <section>
          <SectionTitle index="02" title="经纪人信息" hint="手机号选填" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="姓名" htmlFor="agent-name" required error={errors.name?.message}>
              <Input
                id="agent-name"
                maxLength={20}
                placeholder="2–20 字"
                aria-invalid={errors.name ? true : undefined}
                {...register("name")}
              />
            </Field>
            <Field label="手机号" htmlFor="agent-phone" error={errors.phone?.message}>
              <Input
                id="agent-phone"
                type="tel"
                inputMode="numeric"
                maxLength={11}
                placeholder="11 位手机号，选填"
                aria-invalid={errors.phone ? true : undefined}
                {...register("phone")}
              />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle index="03" title="状态与备注" hint="停用保留历史" />
          <div className="grid grid-cols-2 items-start gap-3">
            <div className="flex flex-col gap-[6px]">
              <span className="text-xs font-semibold text-foreground">经纪人状态</span>
              <StatusToggle
                value={status}
                onChange={(value) => setValue("status", value, { shouldDirty: true })}
                options={STATUS_OPTIONS}
              />
              <FormError>{errors.status?.message}</FormError>
            </div>
            <p className="pt-6 text-[10px] leading-relaxed text-muted-foreground">
              停用只禁止新报单选择；已保存的报单名称与手机号快照不受影响。
            </p>
          </div>
          <div className="mt-3">
            <Field label="备注" htmlFor="agent-remark" error={errors.remark?.message}>
              <Textarea id="agent-remark" rows={2} maxLength={500} placeholder="内部备注，仅后台可见" {...register("remark")} />
            </Field>
          </div>
        </section>

        {mode === "edit" && agent && onRequestDelete ? (
          <section className="rounded-[8px] border border-primary-border bg-primary-soft/40 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-primary-text">删除经纪人</p>
                <p className="mt-1 max-w-[380px] text-[9.5px] leading-relaxed text-muted-foreground">
                  删除后不可恢复；历史报单中的姓名与手机号快照保留，不影响所属门店。
                </p>
              </div>
              <ActionButton type="button" variant="dangerText" onClick={onRequestDelete}>
                删除经纪人
              </ActionButton>
            </div>
          </section>
        ) : null}
      </form>
    </OverlayPanel>
  );
}
