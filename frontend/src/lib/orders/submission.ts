// 提交状态机：所有会写后端的按钮共用同一套 idle/submitting/success/error 语义，
// 防止重复点击、成功后继续提交、失败后按钮永久禁用这三类问题。
// 纯 reducer 与纯判定函数放在本文件，React 适配在 use-submission.ts。

export type SubmissionStatus = "idle" | "submitting" | "success" | "error";

export type SubmissionState = {
  status: SubmissionStatus;
  error: string | null;
};

export type SubmissionEvent =
  | { type: "submit" }
  | { type: "succeed" }
  | { type: "fail"; message: string }
  | { type: "reset" };

export const initialSubmissionState: SubmissionState = {
  status: "idle",
  error: null,
};

export function submissionReducer(
  state: SubmissionState,
  event: SubmissionEvent,
): SubmissionState {
  switch (event.type) {
    case "submit":
      // 提交中再次点击是空操作，保证一次流程只有一个 in-flight 请求。
      if (state.status === "submitting") return state;
      return { status: "submitting", error: null };
    case "succeed":
      if (state.status !== "submitting") return state;
      return { status: "success", error: null };
    case "fail":
      if (state.status !== "submitting") return state;
      return { status: "error", error: event.message || "提交失败，请稍后重试。" };
    case "reset":
      return initialSubmissionState;
    default:
      return state;
  }
}

export function isSubmitting(state: SubmissionState): boolean {
  return state.status === "submitting";
}

/** 成功后仍展示结果，必须允许回到可编辑态；失败后允许重试。 */
export function canStartSubmission(state: SubmissionState): boolean {
  return state.status === "idle" || state.status === "error" || state.status === "success";
}

export function submissionError(state: SubmissionState): string | null {
  return state.status === "error" ? state.error : null;
}

/** 统一错误文案：后端 message 已做安全处理；网络级失败固定中文，兜底不展示异常原文。 */
export function messageForError(cause: unknown): string {
  // fetch 在网络不可达/被中止时抛 TypeError("Failed to fetch")，不能当业务文案展示。
  if (cause instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(cause.message)) {
    return "网络异常，请稍后重试。";
  }
  if (cause instanceof Error && cause.message.trim()) return cause.message;
  return "提交失败，请稍后重试。";
}

/** 读取后端 422 的字段错误（apiFetch 会挂到 ApiError.fieldErrors）。 */
export function fieldErrorsFor(cause: unknown): Record<string, string> | undefined {
  if (cause === null || typeof cause !== "object") return undefined;
  const value = (cause as { fieldErrors?: unknown }).fieldErrors;
  if (value === null || typeof value !== "object") return undefined;
  const result: Record<string, string> = {};
  for (const [key, message] of Object.entries(value)) {
    if (typeof message === "string" && message) result[key] = message;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}
