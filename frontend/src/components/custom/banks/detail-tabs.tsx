"use client";

import Link from "next/link";
import { Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ErrorState } from "@/components/custom/empty-state";
import {
  formatCompanyRates,
  formatDay,
  formatEffective,
  formatPhone,
  formatPolicyValue,
  formatRate,
  levelLabel,
  tierRangeLabel,
} from "@/components/custom/banks/bank-utils";
import type { BranchDetailResponse, PolicyVersionResponse } from "@/lib/api/banks";
import type { LoanOfficerResponse } from "@/lib/api/loan-officers";

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={
        status === "active"
          ? "rounded-[4px] bg-status-production px-1.5 py-px text-[12px] font-semibold text-status-production-foreground"
          : "rounded-[4px] bg-secondary px-1.5 py-px text-[12px] font-semibold text-muted-foreground"
      }
    >
      {status === "active" ? "启用" : "停用"}
    </span>
  );
}

export function rateLine(version: PolicyVersionResponse): string {
  const hasTiers = Boolean(version.rate_tiers && version.rate_tiers.length > 0);
  const parts = hasTiers
    ? [`分 ${version.rate_tiers?.length ?? 0} 档（${tierRangeLabel(version.rate_tiers)}）`]
    : [
        `员工 对公 ${formatRate(version.pub_rate)} / 对私 ${formatRate(version.pri_rate)} / 补贴 ${formatRate(version.sub_rate)}`,
        `公司 ${formatCompanyRates(version.company_pub_rate, version.company_pri_rate, version.company_sub_rate)}`,
      ];
  if (version.stage_mode) {
    parts.push(`阶段 ${formatPolicyValue(version.stage_mode, version.stage_value)}`);
  }
  if (version.special_mode) {
    parts.push(`特别 ${formatPolicyValue(version.special_mode, version.special_value)}`);
  }
  return parts.filter(Boolean).join(" · ");
}

function PolicyRow({
  version,
  next,
}: {
  version: PolicyVersionResponse;
  next: PolicyVersionResponse | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-divider-users px-4 py-2.5 first:border-t-0">
      <span className="w-8 shrink-0 text-[13px] font-bold tabular-nums text-primary-text">
        V{version.version_no}
      </span>
      <span className="min-w-[180px] flex-1 text-[13px]">{rateLine(version)}</span>
      <span
        className={[
          "rounded-[4px] px-1.5 py-px text-[12px] font-semibold",
          version.status === "effective"
            ? "bg-status-production text-status-production-foreground"
            : version.status === "stopped"
              ? "bg-secondary text-muted-foreground"
              : "bg-status-mock text-status-mock-foreground",
        ].join(" ")}
      >
        {version.status === "effective" ? "生效中" : version.status === "stopped" ? "已停止" : "待生效"}
      </span>
      {next && version.status === "stopped" ? (
        <span className="text-[12px] text-text-faint">被 V{next.version_no} 替代，口径留档</span>
      ) : null}
      <span className="w-[186px] text-[12px] tabular-nums text-muted-foreground">
        {formatEffective(version.effective_from, version.effective_to)}
      </span>
      <span className="w-[92px] text-right text-[12px] text-text-faint">
        {version.published_by_name ?? "—"}
        <span className="ml-1 tabular-nums">{formatDay(version.published_at)}</span>
      </span>
      {version.change_note ? (
        <span className="w-full pl-11 text-[12px] text-text-faint">{version.change_note}</span>
      ) : null}
    </div>
  );
}

export function PolicyTab({
  policies,
  versions,
  branchId,
  onRetry,
}: {
  policies: PolicyVersionResponse[] | null;
  versions: PolicyVersionResponse[];
  branchId: number;
  onRetry: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-[12px] border border-border bg-card">
      <div className="flex items-center gap-2 px-4 py-3">
        <h2 className="text-[13px] font-bold">政策版本</h2>
        <span className="rounded-full bg-secondary px-1.5 py-px text-[12px] tabular-nums text-muted-foreground">
          {policies?.length ?? 0}
        </span>
        <span className="text-[12px] text-text-faint">一版含员工端/公司端与阶段/特别政策，旧版留档只读</span>
        <Link
          href={`/banks/policies?branch_id=${branchId}`}
          className="ml-auto text-[12px] font-semibold text-primary-text hover:underline"
        >
          版本记录 →
        </Link>
      </div>
      {policies === null ? (
        <ErrorState
          title="政策版本加载失败"
          description="名册与机构信息不受影响，可稍后刷新重试。"
          onRetry={onRetry}
        />
      ) : versions.length === 0 ? (
        <p className="border-t border-divider-users px-4 py-8 text-center text-[13px] text-muted-foreground">
          暂无政策版本。
        </p>
      ) : (
        <div className="border-t border-divider-users">
          {versions.map((version, index) => (
            <PolicyRow key={version.id} version={version} next={versions[index - 1] ?? null} />
          ))}
        </div>
      )}
    </section>
  );
}

export function OfficersTab({
  officers,
  leftTotal,
  canCreateOfficer,
  canUpdateOfficer,
  onOpenOfficer,
  onRetry,
}: {
  officers: LoanOfficerResponse[] | null;
  leftTotal: number;
  canCreateOfficer: boolean;
  canUpdateOfficer: boolean;
  onOpenOfficer: (id: number | null) => void;
  onRetry: () => void;
}) {
  // 卡片只列在职；离职人数由 leftTotal 提示，与 §9.1 V3「3 行 + 1 人离职」一致。
  const activeOfficers = officers?.filter((officer) => officer.status === "active") ?? null;
  return (
    <section className="overflow-hidden rounded-[12px] border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <h2 className="text-[13px] font-bold">信贷员</h2>
        <span className="rounded-full bg-secondary px-1.5 py-px text-[12px] tabular-nums text-muted-foreground">
          {activeOfficers?.length ?? 0}
        </span>
        <span className="text-[12px] text-text-faint">
          建档后可在报单时选择 · {leftTotal} 人离职
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/officers" className="text-[12px] text-primary-text hover:underline">
            全部信贷员
          </Link>
          {canCreateOfficer ? (
            <ActionButton size="xs" onClick={() => onOpenOfficer(null)}>
              <Plus aria-hidden="true" />
              新增信贷员
            </ActionButton>
          ) : null}
        </div>
      </div>
      {activeOfficers === null ? (
        <ErrorState
          title="信贷员加载失败"
          description="机构信息与政策仍可查看。"
          onRetry={onRetry}
        />
      ) : activeOfficers.length === 0 ? (
        <p className="border-t border-divider-users px-4 py-8 text-center text-[13px] text-muted-foreground">
          该机构暂无信贷员，新增后报单才可选中对接人。
        </p>
      ) : (
        <table className="w-full table-fixed border-collapse" aria-label="该机构信贷员">
          <colgroup>
            <col className="w-[26%]" />
            <col className="w-[24%]" />
            <col className="w-[26%]" />
            <col className="w-[14%]" />
            <col className="w-[10%]" />
          </colgroup>
          <thead>
            <tr className="border-t border-divider-users text-left text-[12px] text-text-faint">
              <th className="px-4 py-2 font-medium">姓名</th>
              <th className="px-2 py-2 font-medium">联系电话</th>
              <th className="px-2 py-2 font-medium">其他联系方式</th>
              <th className="px-2 py-2 font-medium">状态</th>
              <th className="px-4 py-2 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {activeOfficers.map((officer) => (
              <tr key={officer.id} className="border-t border-divider-users">
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="flex size-[22px] items-center justify-center rounded-full bg-primary-soft-strong text-[12px] font-bold text-primary-text"
                    >
                      {officer.name.slice(0, 1)}
                    </span>
                    <span className="truncate text-[13px] font-semibold">{officer.name}</span>
                  </div>
                </td>
                <td className="px-2 py-2.5 text-[12px] tabular-nums">{formatPhone(officer.phone)}</td>
                <td className="px-2 py-2.5">
                  <span className="line-clamp-1 text-[12px] text-muted-foreground">
                    {officer.other_contact || "—"}
                  </span>
                </td>
                <td className="px-2 py-2.5">
                  <span
                    className={[
                      "rounded-[4px] px-1.5 py-px text-[12px]",
                      officer.status === "active"
                        ? "bg-status-production text-status-production-foreground"
                        : "bg-secondary text-muted-foreground",
                    ].join(" ")}
                  >
                    {officer.status === "active" ? "在职" : "离职"}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  {canUpdateOfficer ? (
                    <button
                      type="button"
                      onClick={() => onOpenOfficer(officer.id)}
                      className="text-[12px] font-semibold text-primary-text hover:underline"
                    >
                      编辑
                    </button>
                  ) : (
                    <span className="text-[12px] text-text-faint">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="border-t border-divider-users px-4 py-2.5 text-[12px] text-text-faint">
        离职不影响历史订单，仅不可参与新配单
      </p>
    </section>
  );
}

export function InfoTab({ branch }: { branch: BranchDetailResponse }) {
  const rows = [
    { label: "中文全称", value: branch.full_name, wide: true },
    { label: "机构层级", value: levelLabel(branch.level) },
    { label: "所在区", value: `${branch.city} · ${branch.district}` },
    {
      label: "对接部门 · 人",
      value: `${branch.contact_department ?? "—"} · ${branch.contact_name ?? "—"}`,
      wide: true,
    },
    { label: "联系电话", value: branch.phone },
    { label: "状态", value: branch.status === "active" ? "启用" : "停用" },
    { label: "地址", value: branch.address || "—", wide: true },
    { label: "备注", value: branch.remark || "—", wide: true },
  ];
  return (
    <section className="rounded-[12px] border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-divider-users px-4 py-3">
        <h2 className="text-[13px] font-bold">机构信息</h2>
        <span className="ml-auto text-[12px] text-text-faint">
          建档 {formatDay(branch.created_at)} {branch.created_by_name ?? "系统"}
        </span>
      </div>
      <dl className="grid grid-cols-[108px_1fr] px-4 py-2 text-[12px] sm:grid-cols-[108px_1fr_100px_1fr]">
        {rows.map((row) => (
          <div
            key={row.label}
            className={[
              "contents [&>dt]:border-t [&>dt]:border-divider-users [&>dt]:py-2 [&>dt]:text-text-faint [&>dd]:border-t [&>dd]:border-divider-users [&>dd]:py-2",
              row.wide ? "sm:col-span-2 [&>dd]:sm:col-span-3" : "",
            ].join(" ")}
          >
            <dt>{row.label}</dt>
            <dd className="text-foreground">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
