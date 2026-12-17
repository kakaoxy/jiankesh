import { cache } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";

import type { FinanceReminderSummary } from "@/lib/api/finance";
import { serverGet } from "@/lib/server-api";

/** 提醒汇总超时：外壳不等待慢接口，超时按 0 降级（不显示数字角标）。 */
const REMINDER_SUMMARY_TIMEOUT_MS = 3000;

const REMINDER_BELL_CLASS =
  "relative flex size-[34px] items-center justify-center rounded-[8px] border border-white/14 bg-white/8 text-white/80 hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-focus-inverse";

/**
 * 顶栏铃铛与侧栏角标共用的服务端取数：React cache() 按请求去重，两处只请求一次 summary。
 * 失败/超时降级为 0；组件放进各自 Suspense，不阻塞工作台外壳输出。
 */
const getFinanceReminderCount = cache(async (): Promise<number> => {
  const result = await serverGet<FinanceReminderSummary>("/finance/reminders/summary", {
    timeoutMs: REMINDER_SUMMARY_TIMEOUT_MS,
  });
  return result.ok ? result.data.reminder_count : 0;
});

function ReminderBell({ count }: { count: number | null }) {
  return (
    <Link
      href="/finance/reminders"
      aria-label={count && count > 0 ? `到期提醒 ${count} 条` : "到期提醒"}
      className={REMINDER_BELL_CLASS}
    >
      <Bell aria-hidden="true" className="size-[15px]" strokeWidth={1.8} />
      {count && count > 0 ? (
        <span className="absolute top-[2px] right-[1px] inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[12px] leading-4 font-semibold text-white tabular-nums shadow-[0_0_0_2px_rgba(0,0,0,0.72)]">
          {count}
        </span>
      ) : null}
    </Link>
  );
}

/** 财务/管理员铃铛的流式占位：铃铛入口立即出现，角标待汇总返回后补上。 */
export function FinanceReminderBellFallback() {
  return <ReminderBell count={null} />;
}

export async function FinanceReminderBell() {
  const count = await getFinanceReminderCount();
  return <ReminderBell count={count} />;
}

export async function FinanceReminderBadge() {
  const count = await getFinanceReminderCount();
  if (count <= 0) return null;
  return (
    <span className="ml-auto rounded-full bg-white/22 px-[7px] py-[2px] text-[12px] font-semibold text-white">
      {count}
    </span>
  );
}
