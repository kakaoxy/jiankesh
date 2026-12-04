"use client";

import type { FormEventHandler } from "react";
import type { UseFormReturn } from "react-hook-form";

import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { SectionTitle, StatusToggle } from "@/components/custom/banks/drawer-parts";
import { BRANCH_LEVELS, type BankFormValues, type BranchFormValues } from "@/lib/validation/bank";
import type { BranchDetailResponse } from "@/lib/api/banks";

export type BankOption = { id: number; name: string; short_name: string };

export function BankFormBody({
  form,
  onSubmit,
  active,
}: {
  form: UseFormReturn<BankFormValues>;
  onSubmit: FormEventHandler<HTMLFormElement>;
  active: boolean;
}) {
  return (
    <form
      id="bank-form"
      noValidate
      onSubmit={onSubmit}
      className={active ? "flex flex-col gap-5" : "hidden"}
    >
      <section>
        <SectionTitle index="01" title="银行档案" hint="与营业执照一致" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-[14px]">
          <Field
            label="银行全称"
            htmlFor="bank-name"
            required
            error={form.formState.errors.name?.message}
            className="col-span-2"
          >
            <Input
              id="bank-name"
              placeholder="如：中信银行股份有限公司"
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register("name")}
            />
          </Field>
          <Field
            label="银行简称"
            htmlFor="bank-short-name"
            required
            error={form.formState.errors.short_name?.message}
          >
            <Input
              id="bank-short-name"
              placeholder="如：中信银行"
              aria-invalid={Boolean(form.formState.errors.short_name)}
              {...form.register("short_name")}
            />
          </Field>
          <Field label="状态" htmlFor="bank-status" required>
            <div id="bank-status">
              <StatusToggle
                value={form.watch("status")}
                onChange={(value) => form.setValue("status", value, { shouldDirty: true })}
                options={[
                  { value: "active", label: "启用" },
                  { value: "disabled", label: "停用" },
                ]}
              />
            </div>
          </Field>
          <Field
            label="备注"
            htmlFor="bank-remark"
            error={form.formState.errors.remark?.message}
            className="col-span-2"
          >
            <Textarea id="bank-remark" rows={3} placeholder="选填，内部说明" {...form.register("remark")} />
          </Field>
        </div>
      </section>
      <section>
        <SectionTitle index="02" title="机构与结算" hint="保存后可继续" />
        <p className="rounded-[6px] border border-dashed border-border bg-surface-raised px-3 py-2.5 text-[10.5px] leading-relaxed text-muted-foreground">
          总行不参与结算，保存后请添加具体机构（支行 / 营业部）。机构才是政策与信贷员的挂载点。
        </p>
      </section>
    </form>
  );
}

export function BranchFormBody({
  form,
  editing,
  branch,
  options,
  selectedBank,
  onSubmit,
  active,
}: {
  form: UseFormReturn<BranchFormValues>;
  editing: boolean;
  branch?: BranchDetailResponse | null;
  options: BankOption[];
  selectedBank: BankOption | undefined;
  onSubmit: FormEventHandler<HTMLFormElement>;
  active: boolean;
}) {
  const selectedBankId = form.watch("bank_id");
  return (
    <form
      id="branch-form"
      noValidate
      onSubmit={onSubmit}
      className={active ? "flex flex-col gap-5" : "hidden"}
    >
      <section>
        <SectionTitle
          index="01"
          title="归属银行"
          hint={editing ? "建档后不可修改" : "决定名册归属"}
        />
        {editing ? (
          <div className="flex h-[38px] items-center gap-2 rounded-[6px] border border-border bg-surface-raised px-3 text-[11.5px]">
            <span className="font-semibold">{branch?.bank.name}</span>
            <span className="rounded-[3px] bg-secondary px-1 py-px text-[9px] text-muted-foreground">
              {branch?.bank.short_name}
            </span>
          </div>
        ) : (
          <Field
            label="归属银行"
            htmlFor="branch-bank"
            required
            error={form.formState.errors.bank_id?.message}
          >
            <Select
              id="branch-bank"
              controlSize="form"
              value={selectedBankId || ""}
              onChange={(event) =>
                form.setValue("bank_id", Number(event.target.value), { shouldDirty: true })
              }
              aria-invalid={Boolean(form.formState.errors.bank_id)}
            >
              <option value="" disabled>
                请选择银行
              </option>
              {options.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </section>

      <section>
        <SectionTitle index="02" title="机构档案" hint="销售端与合同口径" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-[14px]">
          <Field
            label="机构简称"
            htmlFor="branch-name"
            required
            error={form.formState.errors.name?.message}
          >
            <Input
              id="branch-name"
              placeholder="如：静安"
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register("name")}
            />
          </Field>
          <Field
            label="机构层级"
            htmlFor="branch-level"
            required
            error={form.formState.errors.level?.message}
          >
            <Select id="branch-level" controlSize="form" {...form.register("level")}>
              {BRANCH_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="机构全称"
            htmlFor="branch-full-name"
            required
            error={form.formState.errors.full_name?.message}
            className="col-span-2"
          >
            <Input
              id="branch-full-name"
              placeholder="如：中信银行上海静安支行"
              aria-invalid={Boolean(form.formState.errors.full_name)}
              {...form.register("full_name")}
            />
          </Field>
          <Field label="城市" htmlFor="branch-city" required error={form.formState.errors.city?.message}>
            <Input id="branch-city" {...form.register("city")} />
          </Field>
          <Field
            label="区域"
            htmlFor="branch-district"
            required
            error={form.formState.errors.district?.message}
          >
            <Input
              id="branch-district"
              placeholder="如：静安区"
              aria-invalid={Boolean(form.formState.errors.district)}
              {...form.register("district")}
            />
          </Field>
          <Field
            label="机构地址"
            htmlFor="branch-address"
            error={form.formState.errors.address?.message}
            className="col-span-2"
          >
            <Input
              id="branch-address"
              placeholder="选填，街道与门牌"
              {...form.register("address")}
            />
          </Field>
          <Field
            label="联系电话"
            htmlFor="branch-phone"
            required
            error={form.formState.errors.phone?.message}
          >
            <Input
              id="branch-phone"
              placeholder="021-0000 0001"
              aria-invalid={Boolean(form.formState.errors.phone)}
              {...form.register("phone")}
            />
          </Field>
          <Field label="状态" htmlFor="branch-status" required>
            <div id="branch-status">
              <StatusToggle
                value={form.watch("status")}
                onChange={(value) => form.setValue("status", value, { shouldDirty: true })}
                options={[
                  { value: "active", label: "启用" },
                  { value: "disabled", label: "停用" },
                ]}
              />
            </div>
          </Field>
          <Field
            label="对接部门"
            htmlFor="branch-contact-department"
            error={form.formState.errors.contact_department?.message}
          >
            <Input
              id="branch-contact-department"
              placeholder="如：零售信贷部"
              {...form.register("contact_department")}
            />
          </Field>
          <Field
            label="对接人"
            htmlFor="branch-contact-name"
            error={form.formState.errors.contact_name?.message}
          >
            <Input id="branch-contact-name" placeholder="如：王敏" {...form.register("contact_name")} />
          </Field>
          <Field
            label="备注"
            htmlFor="branch-remark"
            error={form.formState.errors.remark?.message}
            className="col-span-2"
          >
            <Textarea
              id="branch-remark"
              rows={3}
              placeholder="选填，例如结算周期、特殊约定"
              {...form.register("remark")}
            />
          </Field>
        </div>
        {selectedBank ? (
          <p className="mt-2 rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2 text-[10.5px] leading-relaxed text-primary-text">
            机构是结算主体：保存后可在右侧名册点「更新」发布该机构的返点与奖励口径。
          </p>
        ) : null}
      </section>
    </form>
  );
}
