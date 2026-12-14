"use client";

import { Input } from "@/components/custom/form-controls";
import { PencilLine } from "lucide-react";

import { InfoGrid, WarningBanner } from "@/components/custom/orders/order-ui";
import {
  AddressField,
  AgentField,
  SalesField,
  StoreField,
} from "@/components/custom/orders/order-form-fields";
import { SignConfirmSection } from "@/components/custom/orders/sign-confirm-section";
import { todayISO } from "@/lib/orders/presentation";
import type { AgentOption, StoreOption } from "@/lib/orders/store-options";
import type { FieldErrors, SignFormState } from "@/lib/orders/sign-form";

export function SignConfirmBasicPanel({
  form,
  errors,
  editing,
  onEdit,
  onCancel,
  onSave,
  disabled,
  stores,
  agents,
  salesOptions,
  identityError,
  patch,
  clearError,
}: {
  form: SignFormState;
  errors: FieldErrors;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  disabled: boolean;
  stores: StoreOption[];
  agents: AgentOption[];
  salesOptions: { id: number; name: string }[];
  identityError: boolean;
  patch: (next: Partial<SignFormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
}) {
  const storeName = stores.find((store) => store.id === form.storeId)?.name ?? "—";
  const agent = agents.find((item) => item.id === form.agentId);
  const salesName = salesOptions.find((option) => option.id === form.salesId)?.name ?? "—";
  // 签单门店同样跟订单销售人走，避免选到他人维护的门店后提交才报错。
  const visibleStores = form.salesId
    ? stores.filter((store) => store.owner_id === form.salesId)
    : [];
  const storeAgents = form.storeId
    ? agents.filter((agent) => agent.store_id === form.storeId)
    : [];

  return (
    <SignConfirmSection
      block="basic"
      hint="带 * 为必填 · 签单日期不得晚于今天"
      editing={editing}
      disabled={disabled}
      onEdit={onEdit}
      onCancel={onCancel}
      onSave={onSave}
    >
      {editing ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-medium text-foreground">
                签单日期 <span className="text-destructive">*</span>
              </span>
              <Input
                id="sign-date"
                type="date"
                value={form.signDate}
                max={todayISO()}
                onChange={(event) => {
                  patch({ signDate: event.target.value });
                  clearError("date");
                }}
                aria-invalid={Boolean(errors.date)}
              />
              {errors.date ? (
                <span className="text-[12px] leading-[1.5] text-destructive">{errors.date}</span>
              ) : null}
            </label>
            <div>
              <StoreField
                id="sign-store"
                required
                clearable={false}
                stores={visibleStores}
                value={form.storeId || null}
                onChange={(storeId) => {
                  patch({ storeId: storeId ?? 0, agentId: 0 });
                  clearError("store");
                  clearError("agent");
                }}
                error={errors.store}
                emptyText={form.salesId ? "该销售人暂无启用门店" : "请先选择销售人"}
                description="默认带出报单门店，可更换；门店须由所选销售人本人维护"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <AgentField
              id="sign-agent"
              agents={storeAgents}
              value={form.agentId || null}
              onChange={(agentId) => {
                patch({ agentId: agentId ?? 0 });
                clearError("agent");
              }}
              placeholder={form.storeId ? "请选择对接经纪人（选填）" : "请先选择门店"}
              description="按所选门店筛选；选填，缺失由销售在业务确认补充"
              allowEmpty={false}
              error={errors.agent}
            />
            <SalesField
              id="sign-sales"
              required
              options={salesOptions}
              value={form.salesId || null}
              onChange={(salesId) => {
                const nextSalesId = salesId ?? 0;
                const currentStore = stores.find((store) => store.id === form.storeId);
                // 原门店不属于新销售人时一并清空，避免保留一个必然被后端拒绝的组合。
                const keepStore = currentStore?.owner_id === nextSalesId;
                patch({
                  salesId: nextSalesId,
                  ...(keepStore ? {} : { storeId: 0, agentId: 0 }),
                });
                clearError("sales");
                clearError("store");
                clearError("agent");
              }}
              placeholder="请选择销售人"
              description="默认报单销售；门店须由所选销售人本人维护，签单确认必填"
              error={errors.sales}
            />
          </div>
          {identityError ? (
            <WarningBanner>
              门店、经纪人或销售人列表加载失败，暂不能修改归属信息；门店与销售人为签单必填，请检查权限后刷新页面再提交。对接经纪人选填，可在业务确认补充。
            </WarningBanner>
          ) : null}
          <AddressField
            id="sign-property-address"
            label="物业地址"
            value={form.propertyAddress}
            onChange={(value) => {
              patch({ propertyAddress: value });
              clearError("propertyAddress");
            }}
            error={errors.propertyAddress}
            required
            placeholder="填写按揭房屋所在地址（如：XX区XX路XX弄X号X室）"
            description="按揭房屋（抵押物）所在地址，与签单地址不同"
          />
          <AddressField
            id="sign-address"
            value={form.address}
            onChange={(value) => {
              patch({ address: value });
              clearError("address");
            }}
            error={errors.address}
            required
            placeholder="填写本次签约的详细地址"
          />
          <div className="flex flex-col gap-1">
            <label htmlFor="sign-order-no" className="text-[13px] font-medium text-foreground">
              订单编号
            </label>
            <div className="relative">
              <Input
                id="sign-order-no"
                value={form.orderNo}
                maxLength={20}
                spellCheck={false}
                className="pr-9 font-mono"
                placeholder="如 JK202612001"
                onChange={(event) => {
                  patch({ orderNo: event.target.value.toUpperCase() });
                  clearError("orderNo");
                }}
                aria-invalid={Boolean(errors.orderNo)}
              />
              <PencilLine
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
            </div>
            <p className="text-[12px] text-muted-foreground">
              {form.signDate
                ? "系统建议值 · 可直接修改，提交后锁定"
                : "选择签单日期后自动带出建议值，也可直接输入"}
            </p>
            {errors.orderNo ? (
              <p className="text-[13px] text-destructive">{errors.orderNo}</p>
            ) : null}
          </div>
        </div>
      ) : (
        <InfoGrid
          columns={3}
          items={[
            { label: "签单日期", value: form.signDate || "—" },
            { label: "签单门店", value: storeName },
            { label: "经纪人", value: agent?.name ?? "—", hint: agent ? "选填 · 业务确认可补充" : "选填 · 待业务确认补充" },
            { label: "订单编号", value: form.orderNo || "提交时按最新编号生成" },
            { label: "物业地址", value: form.propertyAddress || "—", full: true },
            { label: "签单地址", value: form.address || "—", full: true },
            { label: "销售人", value: salesName },
          ]}
        />
      )}
    </SignConfirmSection>
  );
}
