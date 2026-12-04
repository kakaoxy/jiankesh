"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { FormError, SectionTitle, StatusToggle } from "@/components/custom/banks/drawer-parts";
import { Field, Input, Textarea } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { ActionButton } from "@/components/custom/action-button";
import { createStore, updateStore } from "@/lib/api/merchant";
import type { MerchantOwnerOption, MerchantStoreResponse } from "@/lib/api/merchant";
import { ApiError } from "@/lib/api-client";
import { storeFormSchema, type StoreFormValues } from "@/lib/validation/merchant";

type Props = {
  open: boolean;
  mode: "create" | "edit";
  store: MerchantStoreResponse | null;
  owners: MerchantOwnerOption[];
  lockOwner: boolean;
  currentUserId: number;
  currentUserName: string;
  defaultOwnerId?: number | null;
  onRequestDelete?: () => void;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const STATUS_OPTIONS = [
  { value: "active", label: "启用" },
  { value: "disabled", label: "停用" },
] as const;

function toFormValues(
  store: MerchantStoreResponse | null,
  ownerId: number,
): StoreFormValues {
  return {
    owner_id: store?.owner_id ?? ownerId,
    name: store?.name ?? "",
    company: store?.company ?? "",
    district: store?.district ?? "",
    area: store?.area ?? "",
    address: store?.address ?? "",
    invoice_title: store?.invoice_title ?? "",
    status: store?.status ?? "active",
    remark: store?.remark ?? "",
  };
}

export function StoreDrawer({
  open,
  mode,
  store,
  owners,
  lockOwner,
  currentUserId,
  currentUserName,
  defaultOwnerId,
  onRequestDelete,
  onClose,
  onSaved,
}: Props) {
  const [serverError, setServerError] = useState<string | null>(null);
  const resolvedDefaultOwnerId = lockOwner ? currentUserId : (defaultOwnerId ?? 0);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<StoreFormValues>({
    resolver: zodResolver(storeFormSchema),
    mode: "onBlur",
    defaultValues: toFormValues(store, resolvedDefaultOwnerId),
  });

  useEffect(() => {
    if (!open) return;
    setServerError(null);
    reset(toFormValues(store, resolvedDefaultOwnerId));
  }, [open, store, resolvedDefaultOwnerId, reset]);

  async function onSubmit(values: StoreFormValues) {
    setServerError(null);
    const payload = {
      ...values,
      company: values.company || null,
      district: values.district || null,
      area: values.area || null,
      address: values.address || null,
      invoice_title: values.invoice_title || null,
      remark: values.remark || null,
    };
    try {
      if (mode === "edit" && store) {
        await updateStore(store.id, payload);
        onSaved(`门店「${values.name}」已更新`);
      } else {
        await createStore(payload);
        onSaved(`门店「${values.name}」已创建`);
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setServerError(error.message);
        for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
          if (field in values) setError(field as keyof StoreFormValues, { message });
        }
      } else {
        setServerError("网络异常，请稍后重试");
      }
    }
  }

  const status = watch("status");

  return (
    <OverlayPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      variant="drawer"
      title={mode === "edit" ? "编辑门店" : "新建门店"}
      description="门店归属一名销售；名称全局不唯一，同一销售下建议唯一。"
      widthClassName="!w-[640px]"
      dirty={isDirty}
      submitting={isSubmitting}
      footer={(requestClose) => (
        <div className="flex w-full items-center justify-between gap-3">
          <p className="text-[9.5px] text-text-faint">
            带 <span className="text-primary-text">*</span> 为必填项
          </p>
          <div className="flex items-center gap-2">
            <ActionButton
              variant="secondary"
              onClick={requestClose}
              disabled={isSubmitting}
            >
              取消
            </ActionButton>
            <ActionButton type="submit" form="merchant-store-form" disabled={isSubmitting}>
              {isSubmitting ? "保存中…" : mode === "edit" ? "保存修改" : "创建门店"}
            </ActionButton>
          </div>
        </div>
      )}
    >
      <form id="merchant-store-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {serverError ? (
          <p role="alert" className="rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2 text-[11px] text-primary-text">
            {serverError}
          </p>
        ) : null}

        <section>
          <SectionTitle index="01" title="归属与名称" hint="销售决定数据范围" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="所属销售" htmlFor="store-owner" required error={errors.owner_id?.message}>
              {lockOwner ? (
                <>
                  <Input id="store-owner" value={currentUserName} readOnly aria-readonly="true" />
                  <input type="hidden" {...register("owner_id", { valueAsNumber: true })} />
                  <p className="mt-1 text-[9.5px] text-text-faint">销售账号固定归属本人，不可更改。</p>
                </>
              ) : (
                <select
                  id="store-owner"
                  aria-invalid={errors.owner_id ? true : undefined}
                  className="h-[38px] w-full rounded-[6px] border border-input bg-card px-2.5 text-[12px]"
                  {...register("owner_id", { valueAsNumber: true })}
                >
                  <option value="">请选择销售</option>
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name}
                      {owner.status === "disabled" ? "（停用）" : ""}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="门店名称" htmlFor="store-name" required error={errors.name?.message}>
              <Input
                id="store-name"
                maxLength={30}
                placeholder="如：静安寺门店"
                aria-invalid={errors.name ? true : undefined}
                {...register("name")}
              />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle index="02" title="门店位置" hint="选填" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="区域" htmlFor="store-district" error={errors.district?.message}>
              <Input id="store-district" maxLength={20} placeholder="如：上海市静安区" {...register("district")} />
            </Field>
            <Field label="商圈" htmlFor="store-area" error={errors.area?.message}>
              <Input id="store-area" maxLength={30} placeholder="如：南京西路商圈" {...register("area")} />
            </Field>
          </div>
          <div className="mt-3">
            <Field label="地址" htmlFor="store-address" error={errors.address?.message}>
              <Input id="store-address" maxLength={200} placeholder="门店详细地址" {...register("address")} />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle index="03" title="开票与备注" hint="选填" />
          <Field label="发票抬头" htmlFor="store-invoice" error={errors.invoice_title?.message}>
            <Input id="store-invoice" maxLength={100} placeholder="开票主体名称" {...register("invoice_title")} />
          </Field>
          <div className="mt-3">
            <Field label="备注" htmlFor="store-remark" error={errors.remark?.message}>
              <Textarea id="store-remark" rows={2} maxLength={500} placeholder="内部备注，仅后台可见" {...register("remark")} />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle index="04" title="状态" hint="停用是主生命周期" />
          <div className="grid grid-cols-2 items-start gap-3">
            <div className="flex flex-col gap-[6px]">
              <span className="text-xs font-semibold text-foreground">门店状态</span>
              <StatusToggle
                value={status}
                onChange={(value) => setValue("status", value, { shouldDirty: true })}
                options={STATUS_OPTIONS}
              />
              <FormError>{errors.status?.message}</FormError>
            </div>
            <p className="pt-6 text-[10px] leading-relaxed text-muted-foreground">
              停用后不可再被新报单选择，历史报单保留门店与经纪人名称快照。
            </p>
          </div>
        </section>

        {mode === "edit" && store && onRequestDelete ? (
          <section className="rounded-[8px] border border-primary-border bg-primary-soft/40 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-primary-text">删除门店</p>
                <p className="mt-1 max-w-[380px] text-[9.5px] leading-relaxed text-muted-foreground">
                  删除后不可恢复。门店下 {store.agent_total} 名经纪人将一并删除；历史报单中的门店与经纪人名称快照保留。
                </p>
              </div>
              <ActionButton type="button" variant="dangerText" onClick={onRequestDelete}>
                删除门店
              </ActionButton>
            </div>
          </section>
        ) : null}
      </form>
    </OverlayPanel>
  );
}
