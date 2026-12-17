"use client";

import Link from "next/link";
import { Phone } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, SearchInput, Select } from "@/components/custom/form-controls";
import {
  AddressField,
  MoneyField,
  SalesField,
} from "@/components/custom/orders/order-form-fields";
import { LoanMethodField } from "@/components/custom/orders/order-mortgage-fields";
import {
  OrderPanel,
  SectionTitle,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import { cn } from "@/lib/utils";
import { formatWan } from "@/lib/orders/presentation";
import type { LoanMethod, Order } from "@/lib/orders/types";
import type {
  AppointmentDraft,
  AssignDraft,
  DispatchBranch,
  DispatchUnassignedBank,
  FieldErrors,
  LoanDraft,
} from "@/components/custom/orders/dispatch-types";

export function DispatchFormPanels({
  order,
  errors,
  appointment,
  updateAppointment,
  salesChoices,
  identityError,
  loan,
  loanMethod,
  isCommercial,
  isFund,
  loanEditable,
  loanTotal,
  updateLoan,
  changeLoanMethod,
  orgQuery,
  onOrgQueryChange,
  filteredOrgs,
  org,
  selectOrg,
  officersError,
  unassignedBanks,
  officer,
  changeOfficer,
  assign,
  updateAssign,
  ownerOptions,
  receivers,
  submitting,
  submit,
}: {
  order: Order;
  errors: FieldErrors;
  appointment: AppointmentDraft;
  updateAppointment: (next: Partial<AppointmentDraft>, clear: (keyof FieldErrors)[]) => void;
  salesChoices: { id: number; name: string }[];
  identityError: boolean;
  loan: LoanDraft;
  loanMethod: LoanDraft["loanMethod"];
  isCommercial: boolean;
  isFund: boolean;
  loanEditable: boolean;
  loanTotal: number;
  updateLoan: (next: Partial<LoanDraft>, clear: (keyof FieldErrors)[]) => void;
  changeLoanMethod: (next: LoanMethod) => void;
  orgQuery: string;
  onOrgQueryChange: (next: string) => void;
  filteredOrgs: DispatchBranch[];
  org: DispatchBranch;
  selectOrg: (next: DispatchBranch) => void;
  officersError: boolean;
  unassignedBanks: DispatchUnassignedBank[];
  officer: DispatchBranch["officers"][number] | undefined;
  changeOfficer: (next: string) => void;
  assign: AssignDraft;
  updateAssign: (next: Partial<AssignDraft>, clear: (keyof FieldErrors)[]) => void;
  ownerOptions: { id: number; name: string }[];
  receivers: { id: number; name: string }[];
  submitting: boolean;
  submit: () => void | Promise<void>;
}) {
  return (
    <>
      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={2} title="预约信息" hint="与客户确认后必填" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="预约日期"
              htmlFor="dispatch-appointment-date"
              required
              error={errors.appointmentDate}
            >
              <Input
                id="dispatch-appointment-date"
                type="date"
                value={appointment.date}
                onChange={(event) => updateAppointment({ date: event.target.value }, ["appointmentDate"])}
                aria-invalid={Boolean(errors.appointmentDate)}
              />
            </Field>
            <Field
              label="预约时间"
              htmlFor="dispatch-appointment-time"
              required
              error={errors.appointmentTime}
            >
              <Input
                id="dispatch-appointment-time"
                type="time"
                value={appointment.time}
                onChange={(event) => updateAppointment({ time: event.target.value }, ["appointmentTime"])}
                aria-invalid={Boolean(errors.appointmentTime)}
              />
            </Field>
            <AddressField
              id="dispatch-address"
              value={appointment.address}
              onChange={(value) => updateAppointment({ address: value }, ["address"])}
              error={errors.address}
              required
              description="报单地址有误时可在此修正"
            />
            {salesChoices.length === 0 ? (
              <Field
                label="销售人"
                htmlFor="dispatch-sales"
                required
                error={errors.sales}
                description="销售名册加载失败，暂不能修改"
              >
                <Input id="dispatch-sales" value={order.sales} readOnly />
              </Field>
            ) : (
              <SalesField
                id="dispatch-sales"
                options={salesChoices}
                value={appointment.salesId || null}
                onChange={(salesId) => updateAppointment({ salesId: salesId ?? 0 }, ["sales"])}
                error={errors.sales}
                required
                description="默认带出报单销售，可更换"
              />
            )}
          </div>
          {identityError ? (
            <WarningBanner>
              销售人名册加载失败，当前仅展示报单销售且不能修改；请检查权限后刷新页面，仍未恢复请联系管理员。
            </WarningBanner>
          ) : null}
          <p className="text-[12px] leading-[1.5] text-muted-foreground">
            预约日期、时间与地址随派单写入订单，销售端同步可见；签单确认仍可调整。
          </p>
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={3} title="贷款金额" hint="商贷与公积金分别登记 · 万元" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <LoanMethodField
              idPrefix="dispatch"
              value={loan.loanMethod}
              onChange={changeLoanMethod}
              error={errors.loanMethod}
            />
            <MoneyField
              id="dispatch-commercial"
              label="商贷金额（万元）"
              value={loan.commercialAmount}
              onChange={(value) => updateLoan({ commercialAmount: value }, ["commercialAmount", "loanMethod"])}
              error={errors.commercialAmount}
              disabled={!loanEditable || !loanMethod || isFund}
            />
            <MoneyField
              id="dispatch-fund"
              label="公积金金额（万元）"
              value={loan.fundAmount}
              onChange={(value) => updateLoan({ fundAmount: value }, ["fundAmount", "loanMethod"])}
              error={errors.fundAmount}
              disabled={!loanEditable || !loanMethod || isCommercial}
            />
          </div>
          <p className="text-[12px] leading-[1.5] text-muted-foreground">
            贷款方式来自报单，可在派单页修正；未选择时也可在本页补选，不选仍可派单，签单确认会要求补齐。
          </p>
          <div className="rounded-[8px] bg-surface-raised px-3 py-2.5 text-[12px] leading-[1.6] text-muted-foreground">
            {loanMethod ? (
              <>
                <p className="font-semibold text-foreground">
                  贷款总额 {formatWan(loanTotal)} 万（自动汇总）
                </p>
                <p className="mt-1">
                  金额留空表示沿用报单金额；销售政策在签单确认时按商贷金额重算。
                </p>
              </>
            ) : (
              <>选择贷款方式后可分别填写商贷/公积金金额；未选择时金额输入暂不启用。</>
            )}
          </div>
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle index={4} title="签单机构" hint="直接选择机构" />
            <SearchInput
              label="搜索签单机构"
              value={orgQuery}
              onChange={(event) => onOrgQueryChange(event.target.value)}
              onClear={() => onOrgQueryChange("")}
              placeholder="搜索机构或支行"
              className="w-full sm:w-[220px]"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="签单机构">
            {filteredOrgs.map((item) => {
              const active = item.id === org.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => selectOrg(item)}
                  className={cn(
                    "flex items-start gap-2.5 rounded-[8px] border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary-focus",
                    active ? "border-primary bg-primary-soft/40" : "border-border bg-card hover:border-border-hover hover:bg-surface-hover",
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-border bg-card text-[12px] font-semibold text-primary-text">
                    {item.shortName.slice(0, 2)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold text-foreground">
                        {item.shortName} · {item.branch}
                      </span>
                      {active ? <span className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{item.fullName}</span>
                    <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-muted-foreground">
                      <span>在册 {item.officers.length} 人</span>
                      <span>{item.region}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {filteredOrgs.length === 0 ? (
            <p className="rounded-[8px] border border-dashed border-border py-6 text-center text-[12px] text-muted-foreground">
              没有匹配的签单机构，请调整搜索词。
            </p>
          ) : null}

          {officersError ? (
            <div className="rounded-[8px] border bg-pill-amber px-3.5 py-2.5 text-[12px] leading-[1.6] text-pill-amber-ink">
              信贷员名册加载失败或当前账号无查看权限，暂不能选择信贷员；请检查权限或稍后重试。
            </div>
          ) : null}

          {unassignedBanks.length > 0 ? (
            <div className="rounded-[8px] border bg-pill-amber px-3.5 py-2.5 text-[12px] leading-[1.6] text-pill-amber-ink">
              以下合作银行尚未配置机构，暂不能作为签单机构：{unassignedBanks.map((item) => item.name).join("、")}。
              <Link href="/banks" className="ml-1 font-semibold underline">
                去配置机构
              </Link>
            </div>
          ) : null}

          {errors.org ? <p className="text-[13px] text-destructive">{errors.org}</p> : null}

          <div className="rounded-[8px] border border-primary-border bg-danger-row px-3.5 py-2.5 text-[12px] text-muted-foreground">
            <p className="font-semibold text-foreground">
              已选：{org.shortName} · {org.branch}
            </p>
            <p className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <span>全称：{org.fullName}</span>
              <span>区域：{org.region}</span>
              <span>在册信贷员：{org.officers.length} 人</span>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px]">
            <Field label="信贷员" htmlFor="dispatch-officer" required error={errors.officer}>
              <Select
                id="dispatch-officer"
                controlSize="form"
                value={officer?.id ?? ""}
                onChange={(event) => changeOfficer(event.target.value)}
                aria-invalid={Boolean(errors.officer)}
                disabled={org.officers.length === 0}
              >
                {org.officers.length === 0 ? <option value="">暂未配置在册信贷员</option> : null}
                {org.officers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="信贷员电话" htmlFor="dispatch-officer-phone" description="档案带出 · 只读">
              <div className="relative">
                <Phone aria-hidden="true" className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input id="dispatch-officer-phone" value={officer?.phone ?? ""} readOnly placeholder="—" className="pl-8" />
              </div>
            </Field>
          </div>

          {org.officers.length === 0 && !officersError ? (
            <p className="text-[12px] leading-[1.5] text-pill-amber-ink">
              该机构暂无在册信贷员，请先到
              <Link href={`/officers?branch_id=${org.id}`} className="mx-1 font-semibold underline">
                信贷员名册
              </Link>
              新增后再派单。
            </p>
          ) : null}

          <SupervisionField
            idPrefix="dispatch"
            supervision={assign.supervision}
            agency={assign.agency}
            agencyName={assign.agencyName}
            error={{ supervision: errors.supervision, agency: errors.agency }}
            onChange={(patch) => {
              updateAssign(
                {
                  ...(patch.supervision !== undefined ? { supervision: patch.supervision } : {}),
                  ...(patch.agency !== undefined ? { agency: patch.agency } : {}),
                  ...(patch.agencyName !== undefined ? { agencyName: patch.agencyName } : {}),
                },
                ["agency", "supervision"],
              );
            }}
            hint="监管机构将写入合同与财务订单；带押过户需同时确认原贷款结清方式。"
            emptyHint="不监管或暂不确定时合同不写入监管机构。"
          />
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={5} title="内部交接" hint="只填跟单人与接待人" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="跟单人" htmlFor="dispatch-owner" required error={errors.owner}>
              <Select
                id="dispatch-owner"
                controlSize="form"
                value={assign.owner}
                onChange={(event) => updateAssign({ owner: event.target.value }, ["owner"])}
              >
                {ownerOptions.map((item) => (
                  <option key={item.id} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="接待人" htmlFor="dispatch-receiver" description="选填 · 来自用户列表">
              <Select
                id="dispatch-receiver"
                controlSize="form"
                value={assign.receiverId ?? ""}
                onChange={(event) =>
                  updateAssign(
                    {
                      receiverId: event.target.value ? Number(event.target.value) : null,
                    },
                    [],
                  )
                }
              >
                <option value="">不指定</option>
                {receivers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="text-[12px] leading-[1.5] text-muted-foreground">
            销售政策与内部绩效不在派单环节填写；签单确认时按机构、签单日期和商贷金额计算。
          </p>
        </div>
      </OrderPanel>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
        <p className="text-[12px] text-muted-foreground">
          确认后预约单进入<strong className="font-semibold text-foreground">待签单确认</strong>，销售端即时可见。
        </p>
        <div className="flex gap-2">
          <Link
            href="/orders"
            className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            取消
          </Link>
          <ActionButton onClick={() => void submit()} disabled={submitting}>
            {submitting ? "提交中…" : "确认分配"}
          </ActionButton>
        </div>
      </div>
    </>
  );
}
