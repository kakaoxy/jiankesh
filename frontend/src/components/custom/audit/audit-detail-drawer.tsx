"use client";

import * as React from "react";
import { Copy } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { cn } from "@/lib/utils";
import { buildDiff, displayValue, hasSnapshot } from "@/lib/audit-diff";
import { formatAuditDateTime } from "@/lib/format";
import type { AuditLogDetail } from "@/lib/api/audit";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-divider-users px-6 py-4 last:border-b-0">
      <h3 className="m-0 mb-3 text-[10px] font-semibold tracking-[0.12em] text-text-faint uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_minmax(0,1fr)] items-start gap-2 py-[3px]">
      <span className="text-[11px] text-text-faint">{label}</span>
      <span className="min-w-0 text-[11.5px] break-words text-foreground">{children}</span>
    </div>
  );
}

/**
 * 日志详情抽屉（阶段 5 §3.7）：只读、无编辑按钮；diff 字段名走后端 `field_labels`，
 * 未知键回退原始 key；before/after 均为空时显示「无变更快照」。
 */
export function AuditDetailDrawer({
  open,
  detail,
  loading,
  error,
  onClose,
}: {
  open: boolean;
  detail: AuditLogDetail | null;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
}) {
  const { toast } = useToast();

  const diff = React.useMemo(() => (detail ? buildDiff(detail) : []), [detail]);
  const snapshotPresent = detail ? hasSnapshot(detail) : false;

  const copyRequestId = async () => {
    if (!detail?.request_id) return;
    try {
      await navigator.clipboard.writeText(detail.request_id);
      toast({ title: "请求 ID 已复制" });
    } catch {
      toast({ title: "复制失败，请手动选择", variant: "error" });
    }
  };

  return (
    <OverlayPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      variant="drawer"
      widthClassName="w-[480px]"
      title="日志详情"
      description="只读快照，包含变更前后与请求上下文。"
      footer={<ActionButton variant="secondary" onClick={onClose}>关闭</ActionButton>}
    >
      <div>
        {loading ? (
          <div className="space-y-3 px-6 py-4">
            {[0, 1, 2].map((index) => (
              <div key={index} className="rounded-[8px] border border-divider-users p-3">
                <span className="block h-[10px] w-24 animate-pulse rounded bg-surface-soft" />
                <span className="mt-3 block h-[11px] w-full animate-pulse rounded bg-surface-soft" />
                <span className="mt-2 block h-[11px] w-2/3 animate-pulse rounded bg-surface-soft" />
              </div>
            ))}
          </div>
        ) : error ? (
          <p role="alert" className="m-6 rounded-[8px] bg-danger-soft px-3 py-2 text-[11.5px] text-danger-deep">
            {error}
          </p>
        ) : detail ? (
          <>
            <div className="border-b border-divider-users px-6 pt-1 pb-4">
              <p className="m-0 font-mono text-[14px] font-bold text-foreground">
                {formatAuditDateTime(detail.occurred_at)}
              </p>
              <span className="mt-2 inline-flex rounded-full bg-secondary px-2 py-[2px] text-[9.5px] font-semibold text-muted-foreground">
                只读
              </span>
            </div>
            <Section title="基本信息">
              <Row label="日志 ID">
                <span className="font-mono">{detail.id}</span>
              </Row>
              <Row label="操作人">
                {detail.actor
                  ? detail.actor.account
                    ? `${detail.actor.name}（${detail.actor.account}）`
                    : detail.actor.name
                  : "系统"}
              </Row>
              <Row label="模块">{detail.module}</Row>
              <Row label="动作">
                {detail.action}
                {detail.sensitive ? (
                  <span className="ml-[5px] rounded-[3px] border border-primary-border px-[3px] text-[8px] leading-[14px] text-primary-text">
                    敏感
                  </span>
                ) : null}
              </Row>
              <Row label="对象">{detail.object_name ?? "—"}</Row>
              <Row label="IP">
                <span className="font-mono">{detail.ip ?? "—"}</span>
              </Row>
              <Row label="结果">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-[7px] py-[2px] text-[9.5px] font-semibold",
                    detail.result === "success"
                      ? "bg-status-production text-status-production-foreground"
                      : "bg-danger-soft text-danger-deep",
                  )}
                >
                  {detail.result === "success" ? "成功" : "失败"}
                </span>
              </Row>
            </Section>
            <Section title="变更内容">
              {!snapshotPresent ? (
                <p className="m-0 text-[11.5px] text-text-faint">无变更快照</p>
              ) : diff.length === 0 ? (
                <p className="m-0 text-[11.5px] text-text-faint">无字段级变更</p>
              ) : (
                <div className="overflow-hidden rounded-[8px] border border-divider-users">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="h-8 bg-surface-raised">
                        <th className="px-2 text-[9.5px] font-semibold text-muted-foreground">字段</th>
                        <th className="px-2 text-[9.5px] font-semibold text-muted-foreground">变更前</th>
                        <th className="px-2 text-[9.5px] font-semibold text-muted-foreground">变更后</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diff.map((row) => (
                        <tr key={row.key} className="border-t border-divider-soft align-top">
                          <td className="px-2 py-[6px] text-[10.5px] text-muted-foreground">{row.label}</td>
                          <td className="px-2 py-[6px] text-[10.5px] break-words text-text-faint">
                            {displayValue(row.before)}
                          </td>
                          <td
                            className={cn(
                              "px-2 py-[6px] text-[10.5px] break-words",
                              row.changed ? "font-semibold text-foreground" : "text-text-faint",
                            )}
                          >
                            {displayValue(row.after)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
            <Section title="请求信息">
              <Row label="请求 ID">
                <span className="inline-flex items-center gap-1">
                  <span className="font-mono break-all">{detail.request_id ?? "—"}</span>
                  {detail.request_id ? (
                    <button
                      type="button"
                      aria-label="复制请求 ID"
                      onClick={copyRequestId}
                      className="shrink-0 rounded text-text-faint hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
                    >
                      <Copy aria-hidden="true" className="size-3" />
                    </button>
                  ) : null}
                </span>
              </Row>
              <Row label="User-Agent">
                <span className="line-clamp-3 text-text-faint">{detail.user_agent ?? "—"}</span>
              </Row>
            </Section>
            {detail.result === "failure" ? (
              <Section title="失败原因">
                <p className="m-0 rounded-[8px] bg-danger-soft px-3 py-2 text-[11.5px] text-danger-deep">
                  {detail.failure_reason ?? "未记录"}
                </p>
              </Section>
            ) : null}
          </>
        ) : null}
      </div>
    </OverlayPanel>
  );
}
