"use client";

import Link from "next/link";
import { Download, Upload } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { FinancePageHeader } from "@/components/custom/finance/finance-ui";
import type { FinanceImportBatchDetail } from "@/lib/api/finance";

const HEADER_SECONDARY_LINK =
  "inline-flex h-10 items-center justify-center gap-2 rounded-[6px] border border-input bg-card px-4 text-[14px] leading-5 font-semibold whitespace-nowrap text-foreground transition-colors hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

export function ImportPageHeader({
  detail,
  downloadingTemplate,
  uploadDisabled,
  onDownloadTemplate,
  onUpload,
}: {
  detail: FinanceImportBatchDetail | null;
  downloadingTemplate: boolean;
  uploadDisabled: boolean;
  onDownloadTemplate: () => void;
  onUpload: () => void;
}) {
  return (
    <FinancePageHeader
      eyebrow="财务与绩效 · 银行回款"
      title="回款导入"
      badge={detail ? `本批口径：${detail.caliber_label}` : "上传前确认口径"}
      description={
        <>
          上传前先确认本批回款口径：<strong>对公、对私、对公补贴、阶段政策或特别政策</strong>，一批仅用一种口径，导入后不逐行选择。系统按“签单机构 + 主贷人姓名”匹配内部订单，并在明细表中完整显示模板五列与匹配到的财务订单；未匹配、多候选、金额不符等逐行报异常。每行只按本批口径的未结项合计校验，整项结清、不拆项、不自动分配。
        </>
      }
      actions={
        <>
          <Link href="/finance/bank-settlements" className={HEADER_SECONDARY_LINK}>
            返回银行结算
          </Link>
          <ActionButton
            variant="secondary"
            onClick={onDownloadTemplate}
            disabled={downloadingTemplate}
          >
            <Download aria-hidden="true" />
            下载银行对账模板
          </ActionButton>
          <ActionButton onClick={onUpload} disabled={uploadDisabled}>
            <Upload aria-hidden="true" />
            上传银行对账单
          </ActionButton>
        </>
      }
    />
  );
}
