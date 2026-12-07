import type { ReactNode } from "react";

import {
  formatDay,
  formatEffective,
  formatPolicyValue,
  formatRate,
  tierRangeLabel,
} from "@/components/custom/banks/bank-utils";
import type { PolicyVersionResponse } from "@/lib/api/banks";

function statusPill(version: PolicyVersionResponse) {
  const label =
    version.status === "effective" ? "生效中" : version.status === "pending" ? "待生效" : "已停止";
  const className =
    version.status === "effective"
      ? "border-status-production-foreground/30 bg-status-production text-status-production-foreground"
      : version.status === "pending"
        ? "border-status-mock-foreground/30 bg-status-mock text-status-mock-foreground"
        : "border-divider-users bg-secondary text-muted-foreground";
  return { label, className };
}

function Cell({
  children,
  matched,
  className = "",
}: {
  children: ReactNode;
  matched: boolean;
  className?: string;
}) {
  return (
    <div
      className={[
        "min-w-0 flex-1 border-r border-divider-users px-3 py-2.5 text-center last:border-r-0",
        matched ? "bg-primary-soft/60" : "",
        className,
      ].join(" ")}
    >
      {children}
    </div>
  );
}

export function PolicyMatrix({
  versions,
  matchedId,
  loading = false,
}: {
  versions: PolicyVersionResponse[];
  matchedId: number | null;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="flex min-h-[280px] items-center justify-center text-[11px] text-muted-foreground">
        正在加载版本…
      </div>
    );
  }
  if (versions.length === 0) {
    return (
      <div className="flex min-h-[280px] flex-col items-center justify-center gap-1 text-center">
        <p className="text-[13px] font-bold">该机构暂无政策版本</p>
        <p className="text-[11px] text-muted-foreground">点击右上角「更新政策」发布首版口径。</p>
      </div>
    );
  }

  const label = "w-[132px] shrink-0 border-r border-divider-users px-3 py-2.5 text-left";
  const cell = "min-w-0 flex-1 border-r border-divider-users px-3 py-2.5 text-center last:border-r-0";

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[720px]">
        <div className="flex border-b border-border bg-surface-raised">
          <div className={`${label} flex items-end text-[9px] text-text-faint`}>口径项</div>
          {versions.map((version) => {
            const matched = version.id === matchedId;
            const pill = statusPill(version);
            return (
              <div
                key={version.id}
                className={[
                  cell,
                  "flex flex-col items-center gap-1 py-3",
                  matched ? "border-t-2 border-t-primary bg-primary-soft/60" : "",
                ].join(" ")}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={[
                      "text-base font-bold tabular-nums",
                      matched ? "text-primary-text" : "text-foreground",
                    ].join(" ")}
                  >
                    V{version.version_no}
                  </span>
                  <span className={`rounded-[3px] border px-1.5 py-px text-[8.5px] ${pill.className}`}>
                    {pill.label}
                  </span>
                  {matched ? (
                    <span className="rounded-[3px] border border-primary-border bg-primary-soft px-1.5 py-px text-[8.5px] text-primary-text">
                      该日适用
                    </span>
                  ) : null}
                </div>
                <p className="text-[10.5px] tabular-nums text-foreground">
                  {formatEffective(version.effective_from, version.effective_to)}
                </p>
                <p className="text-[8.5px] text-text-faint">
                  {version.status === "effective"
                    ? `生效中 · ${formatDay(version.effective_from)} 起`
                    : version.status === "pending"
                      ? `待生效 · ${formatDay(version.effective_from)} 起`
                      : version.effective_to
                        ? `${formatDay(version.effective_to)} 停止`
                        : "停用"}
                </p>
                <p className="text-[8.5px] text-muted-foreground">
                  {version.published_by_name ?? "—"} · {formatDay(version.published_at)}
                </p>
              </div>
            );
          })}
        </div>

        {[
          {
            title: "员工 · 对公",
            render: (version: PolicyVersionResponse) =>
              version.rate_tiers && version.rate_tiers.length > 0 ? (
                <span className="text-[10px] text-text-faint">按档位</span>
              ) : (
                <span
                  className={
                    version.pub_rate
                      ? "text-[15px] font-bold tabular-nums text-primary-text dark:text-primary-warm"
                      : "text-[15px] text-text-faint"
                  }
                >
                  {formatRate(version.pub_rate)}
                </span>
              ),
          },
          {
            title: "员工 · 对私",
            render: (version: PolicyVersionResponse) =>
              version.rate_tiers && version.rate_tiers.length > 0 ? (
                <span className="text-[10px] text-text-faint">按档位</span>
              ) : (
                <span
                  className={
                    version.pri_rate
                      ? "text-[15px] font-bold tabular-nums text-primary-text dark:text-primary-warm"
                      : "text-[15px] text-text-faint"
                  }
                >
                  {formatRate(version.pri_rate)}
                </span>
              ),
          },
          {
            title: "员工 · 补贴",
            render: (version: PolicyVersionResponse) =>
              version.rate_tiers && version.rate_tiers.length > 0 ? (
                <span className="text-[10px] text-text-faint">按档位</span>
              ) : (
                <span
                  className={
                    version.sub_rate
                      ? "text-[15px] font-bold tabular-nums text-primary-text dark:text-primary-warm"
                      : "text-[15px] text-text-faint"
                  }
                >
                  {formatRate(version.sub_rate)}
                </span>
              ),
          },
          {
            title: "公司 · 对公",
            render: (version: PolicyVersionResponse) =>
              version.rate_tiers && version.rate_tiers.length > 0 ? (
                <span className="text-[10px] text-text-faint">按档位</span>
              ) : (
                <span
                  className={
                    version.company_pub_rate
                      ? "text-[13px] font-semibold tabular-nums text-status-production-foreground"
                      : "text-[13px] text-text-faint"
                  }
                >
                  {formatRate(version.company_pub_rate)}
                </span>
              ),
          },
          {
            title: "公司 · 对私",
            render: (version: PolicyVersionResponse) =>
              version.rate_tiers && version.rate_tiers.length > 0 ? (
                <span className="text-[10px] text-text-faint">按档位</span>
              ) : (
                <span
                  className={
                    version.company_pri_rate
                      ? "text-[13px] font-semibold tabular-nums text-status-production-foreground"
                      : "text-[13px] text-text-faint"
                  }
                >
                  {formatRate(version.company_pri_rate)}
                </span>
              ),
          },
          {
            title: "公司 · 补贴",
            render: (version: PolicyVersionResponse) =>
              version.rate_tiers && version.rate_tiers.length > 0 ? (
                <span className="text-[10px] text-text-faint">按档位</span>
              ) : (
                <span
                  className={
                    version.company_sub_rate
                      ? "text-[13px] font-semibold tabular-nums text-status-production-foreground"
                      : "text-[13px] text-text-faint"
                  }
                >
                  {formatRate(version.company_sub_rate)}
                </span>
              ),
          },
          {
            title: "返点档位",
            render: (version: PolicyVersionResponse) =>
              version.rate_tiers && version.rate_tiers.length > 0 ? (
                <>
                  <p className="text-[10.5px] font-semibold text-primary-text">
                    {version.rate_tiers.length} 档
                  </p>
                  <p className="mt-0.5 text-[8.5px] leading-[1.4] text-text-faint">
                    {tierRangeLabel(version.rate_tiers)}
                  </p>
                </>
              ) : (
                <p className="text-[10px] text-text-faint">平铺口径</p>
              ),
          },
          {
            title: "阶段性政策",
            render: (version: PolicyVersionResponse) => (
              <>
                <p
                  className={
                    version.stage_mode
                      ? "text-[10.5px] font-semibold"
                      : "text-[10.5px] text-text-faint"
                  }
                >
                  {formatPolicyValue(version.stage_mode, version.stage_value)}
                </p>
                {version.stage_note ? (
                  <p className="mt-0.5 text-[8.5px] leading-[1.4] text-text-faint">
                    {version.stage_note}
                  </p>
                ) : null}
              </>
            ),
          },
          {
            title: "特别政策",
            render: (version: PolicyVersionResponse) => (
              <>
                <p
                  className={
                    version.special_mode
                      ? "text-[10.5px] font-semibold"
                      : "text-[10.5px] text-text-faint"
                  }
                >
                  {formatPolicyValue(version.special_mode, version.special_value)}
                </p>
                {version.special_note ? (
                  <p className="mt-0.5 text-[8.5px] leading-[1.4] text-text-faint">
                    {version.special_note}
                  </p>
                ) : null}
              </>
            ),
          },
          {
            title: "执行时间",
            render: (version: PolicyVersionResponse) => (
              <>
                <p className="text-[10px] tabular-nums">{formatEffective(version.effective_from, version.effective_to)}</p>
                <p className="mt-0.5 text-[8.5px] text-text-faint">按签单确认日匹配</p>
              </>
            ),
          },
          {
            title: "本版状态",
            render: (version: PolicyVersionResponse) => (
              <>
                <p
                  className={`text-[10px] font-semibold ${
                    version.status === "effective"
                      ? "text-status-production-foreground"
                      : "text-status-planned-foreground dark:text-muted-foreground"
                  }`}
                >
                  {statusPill(version).label}
                </p>
                <p className="mt-0.5 text-[8.5px] text-text-faint">
                  {version.status === "pending"
                    ? "待生效"
                    : version.status === "effective"
                      ? "未设定停止日"
                      : version.effective_to
                        ? `${formatDay(version.effective_to)} 停止`
                        : "—"}
                </p>
              </>
            ),
          },
          {
            title: "签单笔数",
            render: () => (
              <>
                <p className="text-[13px] font-semibold tabular-nums text-text-faint">—</p>
                <p className="mt-0.5 text-[8.5px] text-text-faint">统计接入后回填</p>
              </>
            ),
          },
          {
            title: "发布",
            render: (version: PolicyVersionResponse) => (
              <>
                <p className="text-[10px]">{version.published_by_name ?? "—"}</p>
                <p className="mt-0.5 text-[8.5px] tabular-nums text-text-faint">
                  {formatDay(version.published_at)}
                </p>
              </>
            ),
          },
        ].map((row) => (
          <div key={row.title} className="flex border-b border-divider-users last:border-b-0">
            <div className={`${label} bg-surface-raised text-[9.5px] font-semibold text-muted-foreground`}>
              {row.title}
            </div>
            {versions.map((version) => (
              <Cell key={version.id} matched={version.id === matchedId}>
                {row.render(version)}
              </Cell>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
