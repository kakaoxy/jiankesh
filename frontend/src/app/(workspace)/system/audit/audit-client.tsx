"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Clock, Info } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { AuditDetailDrawer } from "@/components/custom/audit/audit-detail-drawer";
import { AuditExportButton } from "@/components/custom/audit/audit-export-button";
import { AuditFilters, type AuditFilterValues, type RangeKey } from "@/components/custom/audit/audit-filters";
import { AuditStats } from "@/components/custom/audit/audit-stats";
import { AuditTable } from "@/components/custom/audit/audit-table";
import { DataPagination } from "@/components/custom/data-pagination";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import { PageHeader } from "@/components/custom/page-header";
import {
  fetchAuditLog,
  type AuditLogDetail,
  type AuditLogList,
  type AuditOptions,
  type AuditStats as AuditStatsType,
} from "@/lib/api/audit";
import { buildAuditQuery } from "@/lib/audit-query";
import { ApiError } from "@/lib/api-client";

export type AuditPageData = {
  logs: AuditLogList | null;
  stats: AuditStatsType | null;
  options: AuditOptions | null;
  filters: AuditFilterValues;
  range: RangeKey;
  page: number;
  pageSize: number;
  canExport: boolean;
  filterNotice: string | null;
};

/**
 * 操作日志页（阶段 5）：只读列表 + 统计 + 筛选 + 详情抽屉 + 异步导出。
 * 统计与表格各自独立取数，任一失败不影响另一块（§3.9）。
 */
export function AuditClient(props: AuditPageData) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [detailId, setDetailId] = React.useState<number | null>(null);
  const [detail, setDetail] = React.useState<AuditLogDetail | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);
  // 详情请求序号：快速点两条时只保留最后一次的结果。
  const detailSeq = React.useRef(0);

  const total = props.logs?.total ?? 0;
  const items = props.logs?.items ?? [];

  const navigate = React.useCallback(
    (next: { filters: AuditFilterValues; page: number }) => {
      const params = new URLSearchParams(buildAuditQuery(next.filters, next.page, props.pageSize));
      const search = params.toString();
      startTransition(() => {
        router.push(search ? `/system/audit?${search}` : "/system/audit", { scroll: false });
      });
    },
    [props.pageSize, router],
  );

  const openDetail = async (id: number) => {
    const seq = ++detailSeq.current;
    setDetailId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const data = await fetchAuditLog(id);
      if (seq !== detailSeq.current) return;
      setDetail(data);
    } catch (error) {
      if (seq !== detailSeq.current) return;
      if (error instanceof ApiError && error.status === 404) {
        setDetailError("日志不存在或已过保留期");
      } else if (error instanceof ApiError && error.status === 403) {
        setDetailError("无权查看该日志");
      } else {
        setDetailError("加载失败，请稍后重试");
      }
    } finally {
      if (seq === detailSeq.current) setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    detailSeq.current += 1;
    setDetailId(null);
    setDetail(null);
    setDetailError(null);
  };

  React.useEffect(() => {
    if (!props.options) return;
    const moduleValid =
      !props.filters.module || props.options.modules.includes(props.filters.module);
    const actionValid =
      !props.filters.action || props.options.actions.some((item) => item.code === props.filters.action);
    if (moduleValid && actionValid) return;
    const next = {
      ...props.filters,
      module: moduleValid ? props.filters.module : "",
      action: actionValid ? props.filters.action : "",
    };
    const params = new URLSearchParams(buildAuditQuery(next, 1, props.pageSize));
    router.replace(params.toString() ? `/system/audit?${params}` : "/system/audit", { scroll: false });
  }, [props.filters, props.options, props.pageSize, router]);

  const tableFailed = props.logs === null;
  // from/to 恒有值（服务端已填默认范围），只有「非默认范围」或四个文本条件才算筛选生效（§3.9）。
  const filtersActive =
    props.range !== "7d" ||
    Boolean(props.filters.operator || props.filters.module || props.filters.action || props.filters.object);
  const statsFailed = props.stats === null;

  return (
    <div className="pb-8">
      <div className="flex items-start justify-between gap-4">
        <PageHeader
          eyebrow="SYSTEM / AUDIT TRAIL"
          title="操作日志"
          description="账号、权限与关键业务操作全程留痕；日志只读，保留 180 天。"
        />
        <div className="flex shrink-0 items-center gap-2 pt-1">
          {props.canExport ? (
            <AuditExportButton query={{ ...props.filters }} disabled={pending || tableFailed} />
          ) : null}
          <span className="inline-flex h-9 items-center gap-[8px] rounded-[6px] border border-border bg-surface-raised px-[11px] text-[10.5px] font-normal text-muted-foreground">
            <Clock aria-hidden="true" className="size-[13px]" strokeWidth={1.8} />
            保留 180 天
          </span>
        </div>
      </div>

      {statsFailed ? (
        <div className="mt-[18px]">
          <ErrorState
            title="统计加载失败"
            description="统计数据暂时不可用，下方日志列表不受影响。"
            onRetry={() => router.refresh()}
            className="min-h-[96px]"
          />
        </div>
      ) : (
        <AuditStats stats={props.stats} loading={pending} />
      )}

      {props.filterNotice ? (
        <div className="mt-[12px] flex items-center gap-2 rounded-[8px] border border-status-development bg-status-development/40 px-3 py-2 text-[11.5px] text-status-development-foreground">
          <Info aria-hidden="true" className="size-3.5 shrink-0" />
          {props.filterNotice}
        </div>
      ) : null}

      <section className="mt-[14px] overflow-hidden rounded-[12px] border border-border bg-card">
        <AuditFilters
          values={props.filters}
          range={props.range}
          options={props.options}
          disabled={pending}
          onSearch={(next) => navigate({ filters: next.values, page: 1 })}
          onReset={() => navigate({ filters: { from: "", to: "", operator: "", module: "", action: "", object: "" }, page: 1 })}
        />
        <AuditTable
          items={items}
          loading={pending}
          onView={(item) => openDetail(item.id)}
          error={
            tableFailed ? (
              <ErrorState
                title="加载失败，请稍后重试"
                description="日志服务暂时不可用，请稍后重试。"
                onRetry={() => router.refresh()}
                className="min-h-[240px]"
              />
            ) : undefined
          }
          empty={
            <EmptyState
              title="暂无操作日志"
              description={
                filtersActive ? "调整时间范围或筛选条件" : "近 7 天暂无操作日志"
              }
              variant="table"
              action={
                filtersActive ? (
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      navigate({
                        filters: { from: "", to: "", operator: "", module: "", action: "", object: "" },
                        page: 1,
                      })
                    }
                  >
                    清除筛选
                  </ActionButton>
                ) : undefined
              }
            />
          }
        />
        <DataPagination
          page={props.page}
          pageSize={props.pageSize}
          total={total}
          variant="audit"
          onNavigate={(page) => navigate({ filters: props.filters, page })}
        />
      </section>

      <p className="mt-3 mb-0 flex items-start gap-[6px] text-[10px] leading-[1.6] text-text-faint">
        <Info aria-hidden="true" className="mt-[2px] size-[13px] shrink-0" strokeWidth={1.8} />
        日志不可编辑或删除；导出日志的操作本身也会被记录。涉及客户手机号、身份证等字段按角色脱敏展示。
      </p>

      <AuditDetailDrawer
        open={detailId !== null}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        onClose={closeDetail}
      />
    </div>
  );
}
