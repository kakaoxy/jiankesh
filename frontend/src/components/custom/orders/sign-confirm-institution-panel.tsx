"use client";

import { Field, Select } from "@/components/custom/form-controls";
import { BranchCombobox } from "@/components/custom/orders/branch-combobox";
import { InfoGrid, Pill, WarningBanner } from "@/components/custom/orders/order-ui";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import { SignConfirmSection } from "@/components/custom/orders/sign-confirm-section";
import type { DispatchBranch } from "@/components/custom/orders/dispatch-screen";
import { SIGN_SUPERVISIONS } from "@/lib/orders/options";
import { bankBranchLabel } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";
import type { FieldErrors, SignFormState } from "@/lib/orders/sign-form";

export function SignConfirmInstitutionPanel({
  order,
  form,
  errors,
  editing,
  onEdit,
  onCancel,
  onSave,
  disabled,
  branches,
  selectedBranchId,
  selectedOfficerId,
  onBranchChange,
  onOfficerChange,
  officersError,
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
  branches: DispatchBranch[];
  selectedBranchId: string | null;
  selectedOfficerId: string | null;
  onBranchChange: (branchId: string | null) => void;
  onOfficerChange: (officerId: string | null) => void;
  officersError: boolean;
  patch: (next: Partial<SignFormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
}) {
  const branchId = selectedBranchId ? Number(selectedBranchId) : null;
  const selectedBranch = branches.find((item) => item.id === String(branchId)) ?? null;
  const matchesBranch =
    selectedBranch && branchId !== null
      ? selectedBranch
      : branches.find((item) => item.id === String(order.bankBranchId ?? "")) ?? null;
  const branch = selectedBranch ?? matchesBranch;
  const officer = branch?.officers.find((item) => item.id === selectedOfficerId);
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const agencyLabel = needsAgency
    ? form.agency === "其他机构"
      ? form.otherAgency
      : form.agency
    : "—";

  return (
    <SignConfirmSection
      block="institution"
      hint={editing ? "换行后按新机构重新匹配政策" : "派单结果 · 可更换机构与信贷员"}
      editing={editing}
      disabled={disabled}
      onEdit={onEdit}
      onCancel={onCancel}
      onSave={onSave}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-border bg-card p-3">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-[8px] bg-primary-soft text-[12px] font-semibold text-primary-text">
            {branch?.shortName || order.bankShort || "—"}
          </span>
          <div>
            <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              {bankBranchLabel(branch?.shortName || order.bankShort, branch?.branch || order.branch)}
              <Pill tone={editing ? "amber" : "green"}>{editing ? "修改中" : "已分配"}</Pill>
            </p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              {branch?.fullName || order.bankFull || "机构信息待补充"}
            </p>
          </div>
        </div>
        {editing ? <p className="text-[12px] text-muted-foreground">换行后信贷员需重新选择</p> : null}
      </div>

      {editing ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="签单机构" htmlFor="sign-bank" required error={errors.bank} description="输入银行简称或支行名称筛选">
            <BranchCombobox
              id="sign-bank"
              branches={branches}
              value={branchId ? String(branchId) : null}
              onChange={(next) => {
                onBranchChange(next);
                clearError("bank");
                clearError("officer");
              }}
              invalid={Boolean(errors.bank)}
            />
          </Field>
          <Field label="信贷员" htmlFor="sign-officer" required error={errors.officer}>
            <Select
              id="sign-officer"
              controlSize="form"
              value={selectedOfficerId ?? ""}
              disabled={!branch}
              onChange={(event) => {
                onOfficerChange(event.target.value || null);
                clearError("officer");
              }}
              aria-invalid={Boolean(errors.officer)}
            >
              <option value="">{branch ? "请选择信贷员" : "请先选择支行"}</option>
              {(branch?.officers ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.phone ? ` · ${item.phone}` : ""}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}

      {officersError ? (
        <WarningBanner>
          机构或信贷员列表加载失败，暂时无法换行。可在银行配置页确认支行与信贷员状态后重试。
        </WarningBanner>
      ) : null}

      <p className="text-[12px] text-muted-foreground">
        跟单人/接待人由派单确定，签单确认不可修改。
      </p>

      <InfoGrid
        columns={3}
        items={[
          { label: "信贷员", value: officer?.name ?? order.officer ?? "未分配" },
          { label: "信贷员电话", value: officer?.phone ?? order.officerPhone ?? "—" },
          { label: "跟单人", value: order.owner || "未分配" },
          { label: "接待人", value: order.receiver || "不指定" },
          { label: "派单时间", value: order.updatedAt },
        ]}
      />

      <div className="border-t border-divider-users pt-4">
        {/*
          签单确认的监管情况必填（required 红星保留，后端签单校验真实存在）；
          派单阶段监管为选填（后端允许空，无红星）。两屏语义不同，勿为“统一”去掉此星。
        */}
        {editing ? (
          <SupervisionField
            idPrefix="sign"
            supervision={form.supervision}
            agency={form.agency}
            agencyName={form.otherAgency}
            options={SIGN_SUPERVISIONS}
            otherValue="其他机构"
            error={{ supervision: errors.supervision, agency: errors.agency }}
            required
            onChange={(next) => {
              patch({
                ...(next.supervision !== undefined ? { supervision: next.supervision } : {}),
                ...(next.agency !== undefined ? { agency: next.agency } : {}),
                ...(next.agencyName !== undefined ? { otherAgency: next.agencyName } : {}),
              });
              clearError("supervision");
              clearError("agency");
            }}
            hint="监管机构将写入合同与财务订单；带押过户需同时确认原贷款结清方式。"
            emptyHint="不监管时不写入监管机构；财务订单仍保留监管情况字段，归档前需复核。"
          />
        ) : (
          <InfoGrid
            columns={3}
            items={[
              { label: "监管情况", value: form.supervision || "待选择" },
              { label: "监管机构", value: agencyLabel || "—" },
            ]}
          />
        )}
      </div>
    </SignConfirmSection>
  );
}
