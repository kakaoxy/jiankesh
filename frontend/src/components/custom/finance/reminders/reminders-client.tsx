"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ErrorState } from "@/components/custom/empty-state";
import {
  FINANCE_CARD_CLASS,
  FinanceFooterNote,
  FinancePageHeader,
} from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import {
  ApiError,
  fetchFinanceReminders,
  updateFinanceReminderSettings,
} from "@/lib/api/finance";
import type {
  FinanceRemindersResponse,
  FinanceReminderSettingsUpdate,
} from "@/lib/api/finance";
import { cn } from "@/lib/utils";

import { ReminderOverview } from "./reminders-overview";
import { RemindersQueue } from "./reminders-queue";
import {
  ReminderSettingsCard,
  type ReminderSaveResult,
} from "./reminder-settings-card";

const EXPORT_PENDING_MESSAGE = "导出列口径待确认，本期仅支持财务订单 21 列导出";

const HEADER_DESCRIPTION =
  "以订单确认放款的放款日为 D0，按自然日计算。员工付款按财务订单是否垫付取全局两档天数，银行回款按签单机构配置；未结积分到期即进入右上角提醒小铃铛与到期提醒页，结清后自动移出。";

// 按 048 §4.6 口径；回款导入本期不做，因此不保留「去回款导入」指引。
const FOOTER_NOTE =
  "未放款订单不起算、不进提醒；达到到期日或 7 天内到期的未结项进入队列。银行回款到期可在订单详情单笔登记；员工付款在订单详情登记。提醒展示在 PC 右上角小铃铛（站内），不自动向银行或员工发送外部消息。";

export function RemindersClient({
  initialData,
  failed,
}: {
  initialData: FinanceRemindersResponse | null;
  failed: boolean;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [data, setData] = React.useState<FinanceRemindersResponse | null>(initialData);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(
    failed && initialData === null ? "服务暂时不可用，请稍后重试。" : null,
  );
  const [reloading, setReloading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);

  const handleExport = React.useCallback(() => {
    // D5：仅提示列口径待确认，不生成、不下载任何文件。
    toast({ title: EXPORT_PENDING_MESSAGE });
  }, [toast]);

  const handleRetry = React.useCallback(async () => {
    setReloading(true);
    setErrorMessage(null);
    try {
      const next = await fetchFinanceReminders();
      setData(next);
      // 顶栏铃铛与侧栏「到期提醒」角标来自 (workspace)/layout.tsx 的 Server Component 取数，刷新路由同步。
      router.refresh();
    } catch (error) {
      const message =
        error instanceof ApiError && error.message
          ? error.message
          : "服务暂时不可用，请稍后重试。";
      setErrorMessage(message);
      toast({ title: message, variant: "error" });
    } finally {
      setReloading(false);
    }
  }, [router, toast]);

  const handleSave = React.useCallback(
    async (payload: FinanceReminderSettingsUpdate): Promise<ReminderSaveResult> => {
      if (savingRef.current) return { ok: true };
      savingRef.current = true;
      setSaving(true);
      try {
        const next = await updateFinanceReminderSettings(payload);
        // 用后端返回的完整响应整体替换状态：列表、概览、设置与最近保存同步重算。
        setData(next);
        // 顶栏铃铛与侧栏「到期提醒」角标来自 (workspace)/layout.tsx 的 Server Component 取数，刷新路由同步。
        router.refresh();
        toast({
          title: `提醒规则已保存：非垫付 ${payload.employee_non_advance_days} 天 / 垫付 ${payload.employee_advance_days} 天；已保存 ${payload.branches?.length ?? 0} 家签单机构的回款提醒天数`,
        });
        return { ok: true };
      } catch (error) {
        const message =
          error instanceof ApiError && error.message
            ? error.message
            : "保存失败，请稍后重试。";
        toast({ title: message, variant: "error" });
        return {
          ok: false,
          fieldErrors: error instanceof ApiError ? error.fieldErrors : undefined,
        };
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [router, toast],
  );

  return (
    <div className="flex flex-col gap-5">
      <FinancePageHeader
        eyebrow="财务与绩效 · 到期提醒"
        title="到期提醒"
        description={HEADER_DESCRIPTION}
        actions={
          <ActionButton
            variant="secondary"
            size="lg"
            onClick={handleExport}
            className="[&_svg]:size-4"
          >
            <Download aria-hidden="true" />
            导出提醒清单
          </ActionButton>
        }
      />

      {data ? (
        <div className="grid grid-cols-1 items-start gap-4 min-[1101px]:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-4">
            <ReminderOverview stats={data.stats} />
            <RemindersQueue items={data.items} stats={data.stats} />
            <FinanceFooterNote>{FOOTER_NOTE}</FinanceFooterNote>
          </div>
          <ReminderSettingsCard settings={data.settings} saving={saving} onSave={handleSave} />
        </div>
      ) : reloading ? (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            FINANCE_CARD_CLASS,
            "flex min-h-[320px] flex-col items-center justify-center gap-3 px-6 py-12",
          )}
        >
          <Loader2 aria-hidden="true" className="size-5 animate-spin text-primary-text" />
          <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
            正在加载到期提醒…
          </p>
        </div>
      ) : (
        <div className={cn(FINANCE_CARD_CLASS, "px-6")}>
          <ErrorState
            title="到期提醒加载失败"
            description={errorMessage ?? "服务暂时不可用，请稍后重试。"}
            onRetry={handleRetry}
          />
        </div>
      )}
    </div>
  );
}
