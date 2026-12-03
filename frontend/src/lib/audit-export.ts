/**
 * 导出轮询状态机（阶段 5 §3.8）：与 UI 解耦，便于单测「完成/失败/超时」三分支。
 * 调用方负责真正发起请求与下载，本函数只决定下一次动作。
 */

export type ExportTaskLike = {
  status: "pending" | "processing" | "completed" | "failed";
  download_url?: string | null;
  error?: string | null;
};

export type PollDecision =
  | { action: "download"; url: string }
  | { action: "continue" }
  | { action: "failed"; message: string }
  | { action: "timeout" };

/**
 * @param task 最近一次轮询结果
 * @param now 当前时间戳
 * @param deadline 截止时间戳（开始时间 + 60s）
 */
export function decidePoll(task: ExportTaskLike, now: number, deadline: number): PollDecision {
  if (task.status === "completed") {
    if (task.download_url) return { action: "download", url: task.download_url };
    return { action: "failed", message: "导出完成但缺少下载地址" };
  }
  if (task.status === "failed") {
    return { action: "failed", message: task.error ?? "导出失败，请重试" };
  }
  if (now >= deadline) return { action: "timeout" };
  return { action: "continue" };
}
