"use client";

import * as React from "react";
import { Download, Loader2 } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { useToast } from "@/components/custom/toast";
import { ApiError } from "@/lib/api-client";
import { decidePoll } from "@/lib/audit-export";
import {
  createAuditExport,
  fetchAuditExportTask,
  type AuditListQuery,
} from "@/lib/api/audit";

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 60_000;

/**
 * 导出日志（阶段 5 §3.8）：异步任务 + 每 2 秒轮询，最多 60 秒；
 * 成功自动触发下载，超时/失败只给 Toast，不引入通知中心。
 */
export function AuditExportButton({
  query,
  disabled,
}: {
  query: AuditListQuery;
  disabled?: boolean;
}) {
  const { toast } = useToast();
  const [status, setStatus] = React.useState<"idle" | "running">("idle");
  const timerRef = React.useRef<number | null>(null);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    // StrictMode 下 effect 会先卸载再挂载，必须在挂载时复位，否则后续轮询被误判为已卸载而卡在「导出中…」。
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const stop = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (mountedRef.current) setStatus("idle");
  };

  const download = (url: string) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.rel = "noopener";
    anchor.download = "";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const poll = (taskId: string, deadline: number) => {
    timerRef.current = window.setTimeout(async () => {
      try {
        const task = await fetchAuditExportTask(taskId);
        if (!mountedRef.current) return;
        const decision = decidePoll(task, Date.now(), deadline);
        if (decision.action === "download") {
          download(decision.url);
          toast({ title: "日志已导出", description: "下载已开始，文件保留 10 分钟。" });
          stop();
          return;
        }
        if (decision.action === "failed") {
          toast({ title: "导出失败", description: decision.message, variant: "error" });
          stop();
          return;
        }
        if (decision.action === "timeout") {
          toast({ title: "导出处理中，请稍后重试", variant: "error" });
          stop();
          return;
        }
        poll(taskId, deadline);
      } catch {
        if (!mountedRef.current) return;
        if (Date.now() >= deadline) {
          toast({ title: "导出处理中，请稍后重试", variant: "error" });
          stop();
          return;
        }
        poll(taskId, deadline);
      }
    }, POLL_INTERVAL_MS);
  };

  const start = async () => {
    if (status === "running") return;
    setStatus("running");
    try {
      const task = await createAuditExport(query);
      if (!mountedRef.current) return;
      const decision = decidePoll(task, Date.now(), Date.now() + POLL_TIMEOUT_MS);
      if (decision.action === "download") {
        download(decision.url);
        toast({ title: "日志已导出", description: "下载已开始，文件保留 10 分钟。" });
        stop();
        return;
      }
      if (decision.action === "failed") {
        toast({ title: "导出失败", description: decision.message, variant: "error" });
        stop();
        return;
      }
      poll(task.task_id, Date.now() + POLL_TIMEOUT_MS);
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof ApiError && error.code === 42202) {
        toast({ title: "导出数据量过大，请缩小时间范围", variant: "error" });
      } else if (error instanceof ApiError && error.code === 42901) {
        toast({ title: "导出任务过多，请稍后再试", variant: "error" });
      } else {
        toast({ title: "导出失败，请重试", variant: "error" });
      }
      stop();
    }
  };

  return (
    <ActionButton
      variant="secondary"
      size="sm"
      onClick={start}
      disabled={disabled || status === "running"}
      aria-live="polite"
      className="h-9 gap-[6px] px-[13px] text-xs"
    >
      {status === "running" ? (
        <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
      ) : (
        <Download aria-hidden="true" className="size-3.5" />
      )}
      {status === "running" ? "导出中…" : "导出日志"}
    </ActionButton>
  );
}
