"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Phone, UserRound } from "lucide-react";
import { useForm } from "react-hook-form";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { BranchCombobox, type BranchOption } from "@/components/custom/orders/branch-combobox";
import { formatPhone } from "@/components/custom/banks/bank-utils";
import { FormError, SectionTitle, StatusToggle } from "@/components/custom/banks/drawer-parts";
import type { BankRosterItem } from "@/lib/api/banks";
import type { LoanOfficerResponse as Officer } from "@/lib/api/loan-officers";
import {
  createLoanOfficer,
  fetchLoanOfficerStats,
  fetchLoanOfficers,
  updateLoanOfficer,
} from "@/lib/api/loan-officers";
import { ApiError } from "@/lib/api-client";
import { todayISO } from "@/lib/date";
import { officerFormSchema, type OfficerFormValues } from "@/lib/validation/loan-officer";

export type OfficerDrawerMode = "create" | "edit";

export function OfficerDrawer({
  open,
  mode,
  officer,
  branches,
  defaultBranchId,
  lockBranch = false,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: OfficerDrawerMode;
  officer?: Officer | null;
  branches: BankRosterItem[];
  defaultBranchId?: number | null;
  lockBranch?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [submitting, setSubmitting] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [team, setTeam] = React.useState<Officer[]>([]);
  const [teamStats, setTeamStats] = React.useState<{
    active_total: number;
    left_total: number;
  } | null>(null);
  const [teamLoading, setTeamLoading] = React.useState(false);
  const [teamError, setTeamError] = React.useState(false);
  const editing = mode === "edit";

  const form = useForm<OfficerFormValues>({
    resolver: zodResolver(officerFormSchema),
    mode: "onBlur",
    defaultValues: {
      branch_id: 0,
      name: "",
      phone: "",
      other_contact: "",
      status: "active",
      leave_date: "",
      remark: "",
    },
  });

  const branchId = form.watch("branch_id");
  const status = form.watch("status");
  const selectedBranch = branches.find((item) => item.branch_id === branchId) ?? null;

  React.useEffect(() => {
    if (!open) return;
    setServerError(null);
    const initialBranchId =
      officer?.branch_id ?? defaultBranchId ?? branches[0]?.branch_id ?? 0;
    form.reset({
      branch_id: initialBranchId,
      name: officer?.name ?? "",
      phone: officer?.phone ?? "",
      other_contact: officer?.other_contact ?? "",
      status: officer?.status ?? "active",
      leave_date: officer?.leave_date ?? "",
      remark: officer?.remark ?? "",
    });
    // 只在抽屉打开时重置，branches 更新不应覆盖正在编辑的内容。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, officer?.id, defaultBranchId]);

  React.useEffect(() => {
    if (!open || !branchId) {
      setTeam([]);
      return;
    }
    let cancelled = false;
    setTeamError(false);
    setTeamLoading(true);
    setTeamStats(null);
    // 列表与统计是两个数据源：统计失败只让统计块回退到本地计数，不能清空团队列表。
    Promise.allSettled([
      fetchLoanOfficers({ branch_id: branchId, page_size: 100, status: "all" }),
      fetchLoanOfficerStats({ branch_id: branchId }),
    ])
      .then(([listResult, statsResult]) => {
        if (cancelled) return;
        if (listResult.status === "fulfilled") {
          setTeam(listResult.value.items);
          setTeamError(false);
        } else {
          setTeam([]);
          setTeamError(true);
        }
        setTeamStats(
          statsResult.status === "fulfilled"
            ? { active_total: statsResult.value.active_total, left_total: statsResult.value.left_total }
            : null,
        );
      })
      .finally(() => {
        if (!cancelled) setTeamLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, branchId]);

  const banks = React.useMemo(() => {
    const map = new Map<number, string>();
    for (const item of branches) {
      if (!map.has(item.bank_id)) map.set(item.bank_id, item.bank_name);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [branches]);

  const bankBranches = branches.filter(
    (item) =>
      item.bank_id === selectedBranch?.bank_id &&
      (item.branch_id === branchId ||
        (item.status === "active" && item.bank_status === "active")),
  );
  // 归属机构可能较多，用输入筛选替代长下拉；选中后仍写回 branch_id。
  const branchOptions: BranchOption[] = bankBranches.map((item) => ({
    id: String(item.branch_id),
    shortName: item.bank_short_name || item.bank_name,
    branch: item.branch_name,
    fullName: item.full_name,
    region: [item.city, item.district].filter(Boolean).join(" · ") || "未填写",
  }));
  const teamActive =
    teamStats?.active_total ?? team.filter((item) => item.status === "active").length;
  const teamLeft = teamStats?.left_total ?? team.filter((item) => item.status === "left").length;

  async function onSubmit(values: OfficerFormValues) {
    if (
      selectedBranch &&
      (selectedBranch.status !== "active" || selectedBranch.bank_status !== "active") &&
      values.branch_id !== officer?.branch_id
    ) {
      setServerError("该机构已停用，不能新增或转入信贷员");
      return;
    }
    setServerError(null);
    setSubmitting(true);
    const payload = {
      branch_id: values.branch_id,
      name: values.name,
      phone: values.phone,
      other_contact: values.other_contact?.trim() || null,
      status: values.status,
      leave_date: values.status === "left" ? values.leave_date || null : null,
      remark: values.remark?.trim() || null,
    };
    try {
      if (editing && officer) {
        await updateLoanOfficer(officer.id, payload);
        onSaved("信贷员信息已更新");
      } else {
        await createLoanOfficer(payload);
        onSaved("信贷员已添加");
      }
    } catch (error) {
      if (error instanceof ApiError) {
        for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
          form.setError(field as keyof OfficerFormValues, { message });
        }
        setServerError(error.message);
      } else {
        setServerError("网络异常，请稍后重试");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const drawerTitle = editing ? "编辑信贷员" : "新增信贷员";

  return (
    <OverlayPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      variant="drawer"
      widthClassName="!w-[600px]"
      title={drawerTitle}
      description="信贷员按银行机构建档，报单时选择对接人；离职只停止新配单，历史订单保持原归属。"
      submitting={submitting}
      dirty={form.formState.isDirty}
      footer={(requestClose) => (
        <>
          <p className="mr-auto max-w-[250px] text-[9.5px] leading-relaxed text-text-faint">
            同一机构内手机号不可重复；离职日用于历史订单追溯，不改动既有归属。
          </p>
          <ActionButton variant="secondary" onClick={requestClose} disabled={submitting}>
            取消
          </ActionButton>
          <ActionButton type="submit" form="officer-form" disabled={submitting}>
            <Check aria-hidden="true" />
            {submitting ? "保存中…" : editing ? "保存修改" : "保存信贷员"}
          </ActionButton>
        </>
      )}
    >
      <p className="mb-1 text-[9px] font-semibold tracking-[0.16em] text-primary-text uppercase">
        {editing ? "LOAN OFFICER · EDIT" : "LOAN OFFICER · NEW"}
      </p>
      <div className="mb-4 flex items-center gap-2.5 rounded-[6px] border border-divider-users bg-surface-raised px-3 py-2">
        <span className="flex size-[34px] items-center justify-center rounded-full bg-primary-soft-strong text-[11px] font-bold text-primary-text">
          {form.watch("name").slice(0, 1) || <UserRound aria-hidden="true" className="size-4" />}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11.5px] font-semibold">
            {form.watch("name") || "信贷员姓名"}
          </p>
          <p className="truncate text-[9.5px] text-muted-foreground">
            {selectedBranch
              ? `${selectedBranch.bank_name} · ${selectedBranch.branch_name}`
              : "请选择归属机构"}
          </p>
        </div>
        <span className="ml-auto shrink-0 rounded-[3px] border border-divider-users bg-card px-1.5 py-px text-[9px] text-muted-foreground">
          {status === "active" ? "在职" : "离职"}
        </span>
      </div>

      {serverError ? (
        <div className="mb-4 rounded-[6px] border border-primary-border bg-card px-3 py-2">
          <FormError>{serverError}</FormError>
        </div>
      ) : null}

      <form id="officer-form" noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-5">
        <section>
          <SectionTitle
            index="01"
            title="归属机构"
            hint={lockBranch ? "由机构详情预填锁定" : "可调整"}
          />
          <div className="grid grid-cols-2 gap-3">
            {lockBranch ? (
              <div className="col-span-2 flex h-[38px] items-center gap-2 rounded-[6px] border border-border bg-surface-raised px-3 text-[11.5px]">
                <span className="font-semibold">{selectedBranch?.bank_name}</span>
                <span className="rounded-[3px] bg-secondary px-1 py-px text-[9px] text-muted-foreground">
                  {selectedBranch?.branch_name}
                </span>
                <span className="ml-auto text-[9.5px] text-text-faint">机构详情内建档，已锁定</span>
              </div>
            ) : (
              <>
                <Field label="归属银行" htmlFor="officer-bank" required>
                  <Select
                    id="officer-bank"
                    controlSize="form"
                    value={selectedBranch?.bank_id ?? ""}
                    onChange={(event) => {
                      const bankId = Number(event.target.value);
                      const next = branches.find((item) => item.bank_id === bankId);
                      if (next) {
                        form.setValue("branch_id", next.branch_id, { shouldDirty: true });
                      }
                    }}
                  >
                    {banks.map((bank) => (
                      <option key={bank.id} value={bank.id}>
                        {bank.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="归属机构"
                  htmlFor="officer-branch"
                  required
                  error={form.formState.errors.branch_id?.message}
                >
                  <BranchCombobox
                    id="officer-branch"
                    ariaLabel="归属机构"
                    branches={branchOptions}
                    value={branchId ? String(branchId) : null}
                    onChange={(next) => {
                      if (next) form.setValue("branch_id", Number(next), { shouldDirty: true });
                    }}
                    clearable={false}
                    invalid={Boolean(form.formState.errors.branch_id)}
                    placeholder="输入机构名称搜索"
                  />
                </Field>
              </>
            )}
          </div>
        </section>

        <section>
          <SectionTitle index="02" title="联系方式" hint="报单对接使用" />
          <div className="grid grid-cols-2 gap-x-3 gap-y-[14px]">
            <Field
              label="姓名"
              htmlFor="officer-name"
              required
              error={form.formState.errors.name?.message}
            >
              <Input
                id="officer-name"
                placeholder="如：唐雪"
                aria-invalid={Boolean(form.formState.errors.name)}
                {...form.register("name")}
              />
            </Field>
            <Field
              label="手机 / 座机"
              htmlFor="officer-phone"
              required
              error={form.formState.errors.phone?.message}
            >
              <Input
                id="officer-phone"
                placeholder="如：021-0000 0001"
                aria-invalid={Boolean(form.formState.errors.phone)}
                {...form.register("phone")}
              />
            </Field>
            <Field
              label="其他联系方式"
              htmlFor="officer-other"
              error={form.formState.errors.other_contact?.message}
              description="选填，如微信号、分机号"
              className="col-span-2"
            >
              <Input
                id="officer-other"
                placeholder="选填"
                {...form.register("other_contact")}
              />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle index="03" title="在职状态" hint="离职保留历史归属" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="状态" htmlFor="officer-status" required>
              <div id="officer-status">
                <StatusToggle
                  value={status}
                  onChange={(value) => {
                    form.setValue("status", value, { shouldDirty: true, shouldValidate: false });
                    // 切回在职时清空离职日，否则隐藏字段仍会触发「在职时无需填写离职日」。
                    if (value === "active") {
                      form.setValue("leave_date", "", { shouldDirty: true, shouldValidate: false });
                    }
                  }}
                  options={[
                    { value: "active", label: "在职" },
                    { value: "left", label: "离职" },
                  ]}
                />
              </div>
            </Field>
            {status === "left" ? (
              <Field
                label="离职日"
                htmlFor="officer-leave-date"
                required
                error={form.formState.errors.leave_date?.message}
              >
                <Input
                  id="officer-leave-date"
                  type="date"
                  max={todayISO()}
                  aria-invalid={Boolean(form.formState.errors.leave_date)}
                  {...form.register("leave_date")}
                />
              </Field>
            ) : (
              <div className="flex items-end pb-1 text-[9.5px] text-text-faint">
                在职期间无需离职日
              </div>
            )}
            <Field
              label="备注"
              htmlFor="officer-remark"
              error={form.formState.errors.remark?.message}
              className="col-span-2"
            >
              <Textarea
                id="officer-remark"
                rows={2}
                placeholder="选填，例如负责的业务范围"
                {...form.register("remark")}
              />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle
            index="04"
            title="所在机构团队"
            hint={`${teamActive} 在职 · ${teamLeft} 离职`}
          />
          {teamLoading ? (
            <p className="py-2 text-[10px] text-muted-foreground">正在加载团队…</p>
          ) : teamError ? (
            <p className="py-2 text-[10px] text-destructive">
              该机构信贷员加载失败，暂不能判断是否重名。
            </p>
          ) : team.length === 0 ? (
            <p className="py-2 text-[10px] text-muted-foreground">该机构暂无信贷员，保存后成为第一位。</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {team.slice(0, 8).map((member) => (
                <span
                  key={member.id}
                  className={[
                    "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9.5px]",
                    member.status === "active"
                      ? "border-divider-users bg-card text-foreground"
                      : "border-transparent bg-secondary text-text-faint",
                  ].join(" ")}
                  title={`${member.name} · ${formatPhone(member.phone)}`}
                >
                  <span
                    aria-hidden="true"
                    className={[
                      "flex size-4 items-center justify-center rounded-full text-[8px] font-bold",
                      member.status === "active"
                        ? "bg-primary-soft-strong text-primary-text"
                        : "bg-secondary text-muted-foreground",
                    ].join(" ")}
                  >
                    {member.name.slice(0, 1)}
                  </span>
                  {member.name}
                  {member.status === "left" ? "（离职）" : ""}
                </span>
              ))}
              {team.length > 8 ? (
                <span className="px-1 py-1 text-[9.5px] text-text-faint">+{team.length - 8}</span>
              ) : null}
            </div>
          )}
          <p className="mt-2 flex items-center gap-1 text-[9.5px] text-text-faint">
            <Phone aria-hidden="true" className="size-3" />
            报单时只展示在职信贷员；离职人员在历史订单中保留原归属。
          </p>
        </section>
      </form>
    </OverlayPanel>
  );
}
