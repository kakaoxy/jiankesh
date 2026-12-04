"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { AuditDetailDrawer } from "@/components/custom/audit/audit-detail-drawer";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { UserAvatar } from "@/components/custom/user-avatar";
import { cn } from "@/lib/utils";
import { formatAuditTime } from "@/lib/format";
import { fetchAuditLog, fetchAuditLogs, type AuditLogDetail, type AuditLogItem } from "@/lib/api/audit";
import { ApiError } from "@/lib/api-client";
import { MOCK_AUDIT_LIST, mockAuditDetail } from "@/mocks/audit";

const LIST_PAGE_SIZE = 20;

/**
 * 角色页「变更记录」入口（阶段 5 §3.10）：复用审计只读能力，
 * 只查 `模块=角色权限` 最近 20 条，不新起第二套日志 UI。
 * `demo` 时只读本地假数据，绝不请求真实审计接口。
 */
export function AuditListDrawer({
  open,
  onClose,
  module,
  demo = false,
}: {
  open: boolean;
  onClose: () => void;
  module: string;
  demo?: boolean;
}) {
  const [items, setItems] = React.useState<AuditLogItem[]>([]);
  // 用「已加载的模块」推导 loading，避免在 effect 体内同步 setState（react-hooks/set-state-in-effect）。
  const [loadedModule, setLoadedModule] = React.useState<string | null>(null);
  // 失败不记为已加载，保证重新打开/点击重试会真正重新请求。
  const [failedModule, setFailedModule] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const loading = open && !demo && loadedModule !== module && failedModule !== module;
  const [detailId, setDetailId] = React.useState<number | null>(null);
  const [detail, setDetail] = React.useState<AuditLogDetail | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);
  // 详情请求序号：快速点两条时只保留最后一次的结果。
  const detailSeq = React.useRef(0);

  React.useEffect(() => {
    if (!open || demo || loadedModule === module || failedModule === module) return;
    let cancelled = false;
    fetchAuditLogs({ module, page: 1, page_size: LIST_PAGE_SIZE })
      .then((data) => {
        if (cancelled) return;
        setItems(data.items);
        setError(null);
        setLoadedModule(module);
      })
      .catch(() => {
        if (cancelled) return;
        setError("变更记录加载失败，请稍后重试。");
        setFailedModule(module);
      });
    return () => {
      cancelled = true;
    };
  }, [open, module, demo, loadedModule, failedModule]);

  const visibleItems = demo ? MOCK_AUDIT_LIST.items.filter((item) => item.module === module) : items;

  const openDetail = async (id: number) => {
    const seq = ++detailSeq.current;
    setDetailId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(!demo);
    if (demo) {
      const mock = mockAuditDetail(id);
      if (seq !== detailSeq.current) return;
      if (mock) setDetail(mock);
      else setDetailError("日志不存在或已过保留期");
      return;
    }
    try {
      const data = await fetchAuditLog(id);
      if (seq !== detailSeq.current) return;
      setDetail(data);
    } catch (err) {
      if (seq !== detailSeq.current) return;
      if (err instanceof ApiError && err.status === 404) setDetailError("日志不存在或已过保留期");
      else if (err instanceof ApiError && err.status === 403) setDetailError("无权查看该日志");
      else setDetailError("加载失败，请稍后重试");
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

  return (
    <>
      <OverlayPanel
        open={open && detailId === null}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        variant="drawer"
        widthClassName="w-[480px]"
        title="变更记录"
        description={demo ? "演示数据：角色与权限的最近记录，只读。" : "角色与权限的最近 20 条操作，只读。"}
        footer={
          <ActionButton variant="secondary" onClick={onClose}>
            关闭
          </ActionButton>
        }
      >
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <span
                key={index}
                aria-hidden="true"
                className="block h-[52px] animate-pulse rounded-[8px] bg-surface-soft"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-[8px] bg-danger-soft px-3 py-2">
            <p role="alert" className="m-0 text-[11.5px] text-danger-deep">
              {error}
            </p>
            <ActionButton
              size="sm"
              variant="secondary"
              className="mt-2"
              onClick={() => {
                setError(null);
                setFailedModule(null);
              }}
            >
              重试
            </ActionButton>
          </div>
        ) : visibleItems.length === 0 ? (
          <p className="m-0 text-[11.5px] text-text-faint">暂无变更记录</p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            {visibleItems.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => openDetail(item.id)}
                  className="flex w-full items-start gap-2 rounded-[8px] border border-divider-users px-3 py-2 text-left transition-colors hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-focus"
                >
                  <UserAvatar name={item.actor?.name ?? "系"} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-[6px]">
                      <span className="text-[11.5px] font-semibold text-foreground">{item.action}</span>
                      {item.sensitive ? (
                        <span className="rounded-[3px] border border-primary-border px-[3px] text-[8px] leading-[14px] text-primary-text">
                          敏感
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          "rounded-full px-[6px] py-[1px] text-[9px] font-semibold",
                          item.result === "success"
                            ? "bg-status-production text-status-production-foreground"
                            : "bg-danger-soft text-danger-deep",
                        )}
                      >
                        {item.result === "success" ? "成功" : "失败"}
                      </span>
                    </span>
                    <span className="mt-[2px] block truncate text-[10.5px] text-muted-foreground">
                      {item.actor ? item.actor.name : "系统"} · {item.object_name ?? "—"}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-text-faint">
                    {formatAuditTime(item.occurred_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </OverlayPanel>

      <AuditDetailDrawer
        open={detailId !== null}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        onClose={closeDetail}
      />
    </>
  );
}
