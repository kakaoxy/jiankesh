"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { Check } from "lucide-react";
import { useForm } from "react-hook-form";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { DrawerEyebrow, FormError, SalesPreview } from "@/components/custom/banks/drawer-parts";
import { BankFormBody, BranchFormBody, type BankOption } from "@/components/custom/banks/bank-drawer-forms";
import {
  bankFormSchema,
  branchFormSchema,
  type BankFormValues,
  type BranchFormValues,
} from "@/lib/validation/bank";
import { ApiError } from "@/lib/api-client";
import { createBank, createBranch, updateBranch } from "@/lib/api/banks";
import type { BankRosterItem, BranchDetailResponse } from "@/lib/api/banks";

export type BankDrawerMode = "bank" | "branch" | "branch-edit";

function bankOptionsFromRoster(items: BankRosterItem[]): BankOption[] {
  const map = new Map<number, BankOption>();
  for (const item of items) {
    if (!map.has(item.bank_id)) {
      map.set(item.bank_id, {
        id: item.bank_id,
        name: item.bank_name,
        short_name: item.bank_short_name,
      });
    }
  }
  return [...map.values()];
}

function applyApiError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): string {
  if (error instanceof ApiError) {
    for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
      setError(field as Path<T>, { message });
    }
    return error.message;
  }
  return "网络异常，请稍后重试";
}

export function BankDrawer({
  open,
  mode,
  banks,
  extraBanks = [],
  defaultBankId,
  branch,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: BankDrawerMode;
  banks: BankRosterItem[];
  /** 尚未建机构的银行：不在名册里，但必须能在“新建机构”中被选到。 */
  extraBanks?: BankOption[];
  defaultBankId?: number | null;
  branch?: BranchDetailResponse | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { toast } = useToast();
  const [currentMode, setCurrentMode] = React.useState<BankDrawerMode>(mode);
  const [submitting, setSubmitting] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [createdBanks, setCreatedBanks] = React.useState<BankOption[]>([]);
  const continueToBranchRef = React.useRef(false);
  const editing = currentMode === "branch-edit";

  const options = React.useMemo(() => {
    const map = new Map<number, BankOption>();
    for (const item of [...extraBanks, ...bankOptionsFromRoster(banks), ...createdBanks]) {
      map.set(item.id, item);
    }
    return [...map.values()];
  }, [banks, createdBanks, extraBanks]);

  const bankForm = useForm<BankFormValues>({
    resolver: zodResolver(bankFormSchema),
    mode: "onBlur",
    defaultValues: { name: "", short_name: "", status: "active", remark: "" },
  });

  const branchForm = useForm<BranchFormValues>({
    resolver: zodResolver(branchFormSchema),
    mode: "onBlur",
    defaultValues: {
      bank_id: options[0]?.id ?? 0,
      name: "",
      full_name: "",
      level: "branch",
      city: "上海",
      district: "",
      address: "",
      phone: "",
      contact_department: "",
      contact_name: "",
      status: "active",
      remark: "",
    },
  });

  React.useEffect(() => {
    if (!open) return;
    setCurrentMode(mode);
    setServerError(null);
    setCreatedBanks([]);
    if (mode === "branch-edit" && branch) {
      branchForm.reset({
        bank_id: branch.bank.id,
        name: branch.name,
        full_name: branch.full_name,
        level: branch.level,
        city: branch.city,
        district: branch.district,
        address: branch.address ?? "",
        phone: branch.phone,
        contact_department: branch.contact_department ?? "",
        contact_name: branch.contact_name ?? "",
        status: branch.status,
        remark: branch.remark ?? "",
      });
    } else {
      const presetBankId =
        defaultBankId && options.some((bank) => bank.id === defaultBankId)
          ? defaultBankId
          : (options[0]?.id ?? 0);
      branchForm.reset({
        bank_id: presetBankId,
        name: "",
        full_name: "",
        level: "branch",
        city: "上海",
        district: "",
        address: "",
        phone: "",
        contact_department: "",
        contact_name: "",
        status: "active",
        remark: "",
      });
    }
    bankForm.reset({ name: "", short_name: "", status: "active", remark: "" });
    // options 变化会重置用户已填内容，这里只在抽屉打开/模式变化时执行。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, branch?.id, defaultBankId]);

  async function onSubmitBank(values: BankFormValues) {
    setServerError(null);
    setSubmitting(true);
    try {
      const created = await createBank({
        name: values.name,
        short_name: values.short_name,
        status: values.status,
        remark: values.remark?.trim() || null,
      });
      if (continueToBranchRef.current) {
        setCreatedBanks((prev) => [
          ...prev,
          { id: created.id, name: created.name, short_name: created.short_name },
        ]);
        setCurrentMode("branch");
        branchForm.setValue("bank_id", created.id);
        bankForm.reset({ name: "", short_name: "", status: "active", remark: "" });
        continueToBranchRef.current = false;
        toast({ title: "银行已保存，请继续添加机构" });
      } else {
        onSaved("合作银行已创建");
      }
    } catch (error) {
      setServerError(applyApiError(error, bankForm.setError));
    } finally {
      // 失败后复位“保存并新建机构”的意图，避免后续回车误触发。
      continueToBranchRef.current = false;
      setSubmitting(false);
    }
  }

  async function onSubmitBranch(values: BranchFormValues) {
    setServerError(null);
    if (editing && !branch) {
      // 编辑深链的机构详情可能加载失败；此时绝不能把表单当新建提交，否则会复制机构。
      setServerError("机构数据加载失败，请关闭抽屉后重试");
      return;
    }
    setSubmitting(true);
    try {
      if (editing && branch) {
        await updateBranch(branch.id, {
          name: values.name,
          full_name: values.full_name,
          level: values.level,
          city: values.city,
          district: values.district,
          address: values.address?.trim() || null,
          phone: values.phone,
          contact_department: values.contact_department?.trim() || null,
          contact_name: values.contact_name?.trim() || null,
          status: values.status,
          remark: values.remark?.trim() || null,
        });
        onSaved("机构信息已更新");
      } else {
        await createBranch({
          bank_id: values.bank_id,
          name: values.name,
          full_name: values.full_name,
          level: values.level,
          city: values.city,
          district: values.district,
          address: values.address?.trim() || null,
          phone: values.phone,
          contact_department: values.contact_department?.trim() || null,
          contact_name: values.contact_name?.trim() || null,
          status: values.status,
          remark: values.remark?.trim() || null,
        });
        onSaved("机构已添加");
      }
    } catch (error) {
      setServerError(applyApiError(error, branchForm.setError));
    } finally {
      setSubmitting(false);
    }
  }

  const branchName = editing ? branch?.name : branchForm.watch("name");
  const selectedBankId = branchForm.watch("bank_id");
  const selectedBank = options.find((item) => item.id === selectedBankId);

  return (
    <OverlayPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      variant="drawer"
      widthClassName="!w-[640px]"
      title={editing ? "编辑机构" : currentMode === "bank" ? "新建合作银行" : "新建机构"}
      description={
        editing
          ? "维护机构档案与对接信息，归属银行建档后不可修改。"
          : "银行是开户行主体，机构是结算主体；政策按「银行 · 机构」一行维护。"
      }
      submitting={submitting}
      dirty={bankForm.formState.isDirty || branchForm.formState.isDirty}
      footer={(requestClose) => (
        <>
          <p className="mr-auto text-[9.5px] text-text-faint">
            带 <span className="text-primary">*</span> 为必填；保存后可在名册继续维护政策。
          </p>
          <ActionButton variant="secondary" onClick={requestClose} disabled={submitting}>
            取消
          </ActionButton>
          {!editing && currentMode === "bank" ? (
            <>
              <ActionButton
                type="submit"
                form="bank-form"
                variant="secondary"
                disabled={submitting}
                onClick={() => {
                  continueToBranchRef.current = true;
                }}
              >
                保存并新建机构
              </ActionButton>
              <ActionButton
                type="submit"
                form="bank-form"
                disabled={submitting}
                onClick={() => {
                  continueToBranchRef.current = false;
                }}
              >
                <Check aria-hidden="true" />
                保存银行
              </ActionButton>
            </>
          ) : (
            <ActionButton
              type="submit"
              form="branch-form"
              disabled={submitting || (editing && !branch)}
            >
              <Check aria-hidden="true" />
              {submitting ? "保存中…" : editing ? "保存修改" : "保存机构"}
            </ActionButton>
          )}
        </>
      )}
    >
      <DrawerEyebrow text={editing ? "基础数据 · BRANCH" : "基础数据 · BANK / BRANCH"} />
      {!editing ? (
        <div className="mb-4 flex rounded-[6px] bg-secondary p-1" role="tablist" aria-label="建档对象">
          {[
            { value: "bank" as const, label: "合作银行（开户行）" },
            { value: "branch" as const, label: "机构（支行 / 营业部）" },
          ].map((tab) => {
            const active = currentMode === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setCurrentMode(tab.value);
                  setServerError(null);
                }}
                className={[
                  "h-8 flex-1 rounded-[4px] text-[11.5px] font-semibold transition-colors",
                  active ? "bg-card text-primary-text shadow-sm" : "text-muted-foreground",
                ].join(" ")}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="mb-4">
        <SalesPreview
          isBranch={currentMode !== "bank"}
          name={
            currentMode === "bank"
              ? bankForm.watch("short_name") || bankForm.watch("name")
              : branchName || ""
          }
          caption={
            currentMode === "bank"
              ? "银行简称会出现在名册与信贷员归属中；机构建档后才会进入销售端可选项。"
              : "机构全称用于合同与结算；销售端按「银行 · 机构」选择对接支行。"
          }
        />
      </div>

      {serverError ? (
        <div className="mb-4 rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2">
          <FormError>{serverError}</FormError>
        </div>
      ) : null}

      <BankFormBody
        form={bankForm}
        active={currentMode === "bank"}
        onSubmit={bankForm.handleSubmit(onSubmitBank)}
      />

      <BranchFormBody
        form={branchForm}
        editing={editing}
        branch={branch}
        options={options}
        selectedBank={editing ? undefined : selectedBank}
        active={currentMode !== "bank"}
        onSubmit={branchForm.handleSubmit(onSubmitBranch)}
      />
    </OverlayPanel>
  );
}
