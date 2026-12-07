"use client";

import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { MARRIAGES, WORK_TYPES } from "@/lib/orders/options";
import type { Marriage, WorkType } from "@/lib/orders/types";

export type CustomerInfoValue = {
  clientName: string;
  clientIdCard: string;
  clientPhone: string;
  marriage: Marriage | "";
  work: WorkType | "";
};

export type CustomerFieldErrors = Partial<
  Record<"clientName" | "clientIdCard" | "clientPhone" | "marriage" | "work", string>
>;

export type CustomerFieldIds = {
  name: string;
  idCard: string;
  phone: string;
  marriage: string;
  work: string;
};

export const NEW_CUSTOMER_IDS: CustomerFieldIds = {
  name: "new-client",
  idCard: "new-idcard",
  phone: "new-phone",
  marriage: "new-marriage",
  work: "new-work",
};

export const SIGN_CUSTOMER_IDS: CustomerFieldIds = {
  name: "sign-client",
  idCard: "sign-client-idcard",
  phone: "sign-client-phone",
  marriage: "sign-client-marriage",
  work: "sign-client-work",
};

export function CustomerFields({
  ids,
  value,
  errors,
  onChange,
  nameLabel = "主贷人姓名",
  requiredName = false,
}: {
  ids: CustomerFieldIds;
  value: CustomerInfoValue;
  errors: CustomerFieldErrors;
  onChange: (patch: Partial<CustomerInfoValue>) => void;
  nameLabel?: string;
  requiredName?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label={nameLabel}
          htmlFor={ids.name}
          required={requiredName}
          error={errors.clientName}
        >
          <Input
            id={ids.name}
            value={value.clientName}
            onChange={(event) => onChange({ clientName: event.target.value })}
            maxLength={50}
            aria-invalid={Boolean(errors.clientName)}
          />
        </Field>
        <Field label="手机号" htmlFor={ids.phone} error={errors.clientPhone}>
          <Input
            id={ids.phone}
            value={value.clientPhone}
            onChange={(event) => onChange({ clientPhone: event.target.value })}
            maxLength={20}
            aria-invalid={Boolean(errors.clientPhone)}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="证件号" htmlFor={ids.idCard} error={errors.clientIdCard}>
          <Input
            id={ids.idCard}
            value={value.clientIdCard}
            onChange={(event) => onChange({ clientIdCard: event.target.value.toUpperCase() })}
            maxLength={18}
            placeholder="310***********0000"
            aria-invalid={Boolean(errors.clientIdCard)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="婚姻状况" htmlFor={ids.marriage} error={errors.marriage}>
            <Select
              id={ids.marriage}
              controlSize="form"
              value={value.marriage}
              onChange={(event) => onChange({ marriage: event.target.value as Marriage | "" })}
              aria-invalid={Boolean(errors.marriage)}
            >
              <option value="">请选择</option>
              {MARRIAGES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="工作类型" htmlFor={ids.work} error={errors.work}>
            <Select
              id={ids.work}
              controlSize="form"
              value={value.work}
              onChange={(event) => onChange({ work: event.target.value as WorkType | "" })}
              aria-invalid={Boolean(errors.work)}
            >
              <option value="">请选择</option>
              {WORK_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
    </div>
  );
}

export function SpecialNoteField({
  id,
  value,
  onChange,
  maxLength,
  label = "特殊情况备注",
  placeholder,
  rows = 3,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  label?: string;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <Field
      label={label}
      htmlFor={id}
      description={`选填 · ${value.length}/${maxLength}`}
    >
      <Textarea
        id={id}
        maxLength={maxLength}
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </Field>
  );
}
