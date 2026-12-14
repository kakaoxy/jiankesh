"use client";

import { InfoGrid } from "@/components/custom/orders/order-ui";
import { AddressField } from "@/components/custom/orders/order-form-fields";
import {
  CustomerFields,
  SIGN_CUSTOMER_IDS,
  SpecialNoteField,
} from "@/components/custom/orders/order-customer-fields";
import { SignConfirmSection } from "@/components/custom/orders/sign-confirm-section";
import {
  OrderAttachmentSlots,
} from "@/components/custom/orders/order-attachment-slots";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import type { Order } from "@/lib/orders/types";
import type { FieldErrors, SignFormState } from "@/lib/orders/sign-form";

const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));
const SIGN_SLOTS = ATTACHMENT_CATEGORIES.sign.map((category) => ({
  stage: "sign" as const,
  category,
}));

export function SignConfirmCustomerPanel({
  order,
  form,
  errors,
  editing,
  onEdit,
  onCancel,
  onSave,
  disabled,
  canUpload,
  onUploaded,
  patch,
  clearError,
}: {
  order: Order;
  form: SignFormState;
  errors: FieldErrors;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  disabled: boolean;
  canUpload: boolean;
  onUploaded: () => void;
  patch: (next: Partial<SignFormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
}) {
  const attachments = (
    <div className="border-t border-divider-users pt-4">
      <p className="mb-3 text-[12px] font-medium tracking-[0.06em] text-muted-foreground">客户资料</p>
      <OrderAttachmentSlots
        orderId={order.id}
        attachments={order.attachments}
        groups={[
          { title: "报单资料（可补充）", slots: REPORT_SLOTS },
          { title: "签单资料", slots: SIGN_SLOTS },
        ]}
        canUpload={canUpload}
        onUploaded={onUploaded}
        hint="支持 JPG/PNG/WebP/PDF，单文件不超过 50MB；报单阶段资料可在此补充。"
      />
    </div>
  );

  return (
    <SignConfirmSection
      block="customer"
      hint="报单未填时可在此补录 · 物业地址在此必填"
      editing={editing}
      disabled={disabled}
      onEdit={onEdit}
      onCancel={onCancel}
      onSave={onSave}
    >
      {editing ? (
        <div className="flex flex-col gap-3">
          <CustomerFields
            ids={SIGN_CUSTOMER_IDS}
            value={{
              clientName: form.clientName,
              clientPhone: form.clientPhone,
              clientIdCard: form.clientIdCard,
              marriage: form.marriage,
              work: form.work,
            }}
            errors={errors}
            onChange={(next) => {
              patch(next);
              for (const key of Object.keys(next)) {
                clearError(key as keyof FieldErrors);
              }
            }}
            requiredName
          />
          <SpecialNoteField
            id="sign-client-note"
            value={form.specialNote}
            onChange={(value) => patch({ specialNote: value })}
            maxLength={500}
            rows={2}
            placeholder="如共借人、特殊审批要求等，便于跟单与审批核对"
          />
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
          {attachments}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <InfoGrid
            columns={3}
            items={[
              { label: "主贷人姓名", value: form.clientName || "—" },
              { label: "手机号码", value: form.clientPhone || "—" },
              { label: "证件号码", value: form.clientIdCard || "—" },
              { label: "婚姻状况", value: form.marriage || "—" },
              { label: "工作情况", value: form.work || "—" },
              { label: "特殊情况备注", value: form.specialNote || "—", full: true },
              { label: "物业地址", value: form.propertyAddress || "—", full: true },
            ]}
          />
          {attachments}
        </div>
      )}
    </SignConfirmSection>
  );
}
