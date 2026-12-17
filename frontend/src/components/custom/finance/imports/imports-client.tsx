"use client";

import * as React from "react";
import Link from "next/link";
import { Download, Upload } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ErrorState } from "@/components/custom/empty-state";
import {
  FINANCE_CARD_CLASS,
  FinancePageHeader,
} from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import { ApiError } from "@/lib/api-client";
import {
  fetchFinanceImportBatch,
  fetchFinanceImportErrors,
  fetchFinanceImportTemplate,
  fetchFinanceImports,
  retryFinanceImportBatch,
  saveBlob,
  uploadFinanceImport,
  uploadFinanceImportVoucher,
  type FinanceImportBatchDetail,
  type FinanceImportCaliber,
  type FinanceImportListResponse,
  type FinanceImportRow,
} from "@/lib/api/finance";

import {
  ImportBatchCard,
  ImportCheckoutBar,
  ImportDetailTable,
  ImportEmptyState,
  ImportFlowSteps,
  ImportFooterNote,
  ImportHistoryCard,
  ImportKpis,
  ImportParseFailedState,
  ImportParsingState,
  ImportStatusBanners,
} from "./imports-detail-panels";
import { ImportCloseDrawer, ImportConfirmDrawer } from "./imports-confirm-drawers";
import { ImportMatchDrawer } from "./imports-match-drawer";
import { ImportTemplateDrawer, ImportUploadDrawer } from "./imports-upload-drawers";
import type { ImportDrawerKind } from "./imports-shared";

const HEADER_SECONDARY_LINK =
  "inline-flex h-10 items-center justify-center gap-2 rounded-[6px] border border-input bg-card px-4 text-[14px] leading-5 font-semibold whitespace-nowrap text-foreground transition-colors hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

function messageOf(caught: unknown): string {
  if (caught instanceof ApiError) return caught.message;
  return "网络异常，请稍后重试。";
}

type Props = {
  initialList: FinanceImportListResponse | null;
  initialDetail: FinanceImportBatchDetail | null;
  initialFailed: boolean;
};

export function FinanceImportsClient({ initialList, initialDetail, initialFailed }: Props) {
  const { toast } = useToast();

  const [list, setList] = React.useState<FinanceImportListResponse | null>(initialList);
  const [detail, setDetail] = React.useState<FinanceImportBatchDetail | null>(initialDetail);
  const [failed, setFailed] = React.useState(initialFailed);
  const [initialRetrying, setInitialRetrying] = React.useState(false);
  const [drawer, setDrawer] = React.useState<ImportDrawerKind>(null);
  const [matchRowId, setMatchRowId] = React.useState<number | null>(null);
  const [loadingBatchId, setLoadingBatchId] = React.useState<number | null>(null);
  const [voucherBusy, setVoucherBusy] = React.useState(false);
  const [downloadingErrors, setDownloadingErrors] = React.useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = React.useState(false);
  const [retrying, setRetrying] = React.useState(false);
  const [pollError, setPollError] = React.useState<string | null>(null);

  const latestId = list?.latest_id ?? null;
  const parsing = detail?.parse_status === "pending" || detail?.parse_status === "parsing";
  const editable =
    detail?.parse_status === "parsed" && !detail.read_only && !detail.closed_at;
  const pollingId = parsing && detail ? detail.id : null;
  const pollingStatus = parsing && detail ? detail.parse_status : null;

  const refreshList = React.useCallback(async () => {
    try {
      const next = await fetchFinanceImports();
      setList(next);
    } catch {
      // 列表刷新失败不改变当前详情，下一次动作或手动刷新会再取。
    }
  }, []);

  const reloadAll = React.useCallback(async (batchId?: number | null) => {
    const nextList = await fetchFinanceImports();
    setList(nextList);
    const targetId = batchId ?? nextList.latest_id;
    if (targetId === null || targetId === undefined) {
      setDetail(null);
    } else {
      setDetail(await fetchFinanceImportBatch(targetId));
    }
    setFailed(false);
    setPollError(null);
  }, []);

  React.useEffect(() => {
    if (!pollingId || !pollingStatus) return;
    let cancelled = false;
    let timer = 0;
    const tick = async () => {
      try {
        const updated = await fetchFinanceImportBatch(pollingId);
        if (cancelled) return;
        setDetail(updated);
        if (updated.parse_status === "pending" || updated.parse_status === "parsing") {
          timer = window.setTimeout(tick, 800);
          return;
        }
        setPollError(null);
        void refreshList();
        if (updated.parse_status === "parsed") {
          toast({
            title: `已按「${updated.caliber_label}」口径解析 ${updated.total_count} 行`,
            description: `${updated.ready_count} 行金额相符，${updated.exception_count} 行异常`,
          });
        }
      } catch (caught) {
        if (!cancelled) setPollError(messageOf(caught));
      }
    };
    timer = window.setTimeout(tick, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pollingId, pollingStatus, refreshList, toast]);

  async function retryInitial() {
    if (initialRetrying) return;
    setInitialRetrying(true);
    try {
      await reloadAll();
    } catch (caught) {
      setFailed(true);
      toast({ title: "页面加载失败", description: messageOf(caught), variant: "error" });
    } finally {
      setInitialRetrying(false);
    }
  }

  async function refreshCurrent() {
    if (!detail) {
      await retryInitial();
      return;
    }
    setLoadingBatchId(detail.id);
    try {
      const updated = await fetchFinanceImportBatch(detail.id);
      setDetail(updated);
      setPollError(null);
      if (updated.id === latestId) void refreshList();
    } catch (caught) {
      setPollError(messageOf(caught));
      toast({ title: "刷新批次失败", description: messageOf(caught), variant: "error" });
    } finally {
      setLoadingBatchId(null);
    }
  }

  async function openBatch(batchId: number) {
    if (batchId === detail?.id || loadingBatchId !== null) return;
    setLoadingBatchId(batchId);
    try {
      const updated = await fetchFinanceImportBatch(batchId);
      setDetail(updated);
      setPollError(null);
      const url = new URL(window.location.href);
      url.searchParams.set("batch", String(batchId));
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    } catch (caught) {
      toast({ title: "批次加载失败", description: messageOf(caught), variant: "error" });
    } finally {
      setLoadingBatchId(null);
    }
  }

  async function downloadTemplate() {
    if (downloadingTemplate) return;
    setDownloadingTemplate(true);
    try {
      const { blob, filename } = await fetchFinanceImportTemplate();
      saveBlob(blob, filename);
      setDrawer(null);
      toast({ title: `已下载 ${filename}` });
    } catch (caught) {
      toast({ title: "模板下载失败", description: messageOf(caught), variant: "error" });
      throw caught;
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function submitUpload(caliber: FinanceImportCaliber, file: File) {
    const updated = await uploadFinanceImport(caliber, file);
    setDetail(updated);
    setDrawer(null);
    setPollError(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("batch");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    void refreshList();
  }

  async function retryParse() {
    if (!detail || retrying) return;
    setRetrying(true);
    try {
      const updated = await retryFinanceImportBatch(detail.id);
      setDetail(updated);
      setPollError(null);
      toast({ title: "已提交重新解析", description: "系统正在后台重新校验文件与匹配订单。" });
    } catch (caught) {
      toast({ title: "重新解析失败", description: messageOf(caught), variant: "error" });
    } finally {
      setRetrying(false);
    }
  }

  function openMatch(row: FinanceImportRow) {
    setMatchRowId(row.id);
    setDrawer("match");
  }

  async function submitVoucher(file: File) {
    if (!detail || voucherBusy) return;
    setVoucherBusy(true);
    try {
      const updated = await uploadFinanceImportVoucher(detail.id, file);
      setDetail(updated);
      void refreshList();
      toast({
        title: "批次凭证已保存",
        description: `已${detail.voucher_name ? "替换" : "上传"}凭证：${updated.voucher_name ?? file.name}`,
      });
    } catch (caught) {
      toast({ title: "凭证上传失败", description: messageOf(caught), variant: "error" });
    } finally {
      setVoucherBusy(false);
    }
  }

  async function downloadErrors() {
    if (!detail || downloadingErrors) return;
    setDownloadingErrors(true);
    try {
      const { blob, filename } = await fetchFinanceImportErrors(detail.id, detail.batch_no);
      saveBlob(blob, filename);
      toast({ title: `已下载 ${filename}` });
    } catch (caught) {
      toast({ title: "异常明细下载失败", description: messageOf(caught), variant: "error" });
    } finally {
      setDownloadingErrors(false);
    }
  }

  function handleConfirmed(updated: FinanceImportBatchDetail, message: string) {
    setDetail(updated);
    setDrawer(null);
    void refreshList();
    toast({ title: "已确认入账", description: message });
  }

  function handleClosed(updated: FinanceImportBatchDetail, message: string) {
    setDetail(updated);
    setDrawer(null);
    void refreshList();
    toast({ title: updated.posted_count > 0 ? "已关闭批次" : "已取消本批", description: message });
  }

  async function handleMatchDone(
    updated: FinanceImportBatchDetail,
    candidate: { finance_no: string },
  ) {
    setDetail(updated);
    setDrawer(null);
    setMatchRowId(null);
    void refreshList();
    const matchedRow = updated.rows.find((row) => row.id === matchRowId);
    if (matchedRow?.status === "ready") {
      toast({
        title: "人工匹配成功",
        description: `已匹配至 ${candidate.finance_no}，按本批${updated.caliber_label}口径金额相符，可确认入账。`,
      });
    } else {
      toast({
        title: "已人工匹配，但仍为异常",
        description: matchedRow?.exception_message ?? `请按本批${updated.caliber_label}口径核对金额后重试。`,
        variant: "error",
      });
    }
  }

  const header = (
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
            onClick={() => setDrawer("template")}
            disabled={downloadingTemplate}
          >
            <Download aria-hidden="true" />
            下载银行对账模板
          </ActionButton>
          <ActionButton
            onClick={() => setDrawer("upload")}
            disabled={parsing || retrying}
          >
            <Upload aria-hidden="true" />
            上传银行对账单
          </ActionButton>
        </>
      }
    />
  );

  const matchedRow =
    drawer === "match" && detail && matchRowId
      ? detail.rows.find((row) => row.id === matchRowId) ?? null
      : null;

  return (
    <div className="flex flex-col gap-5">
      {header}

      {failed || !list ? (
        <section className={FINANCE_CARD_CLASS}>
          <ErrorState
            title="回款导入加载失败"
            description="暂时无法获取导入批次与明细，请稍后重试。"
            onRetry={retryInitial}
          />
        </section>
      ) : !detail && list.items.length === 0 ? (
        <ImportEmptyState
          onDownloadTemplate={() => setDrawer("template")}
          onUpload={() => setDrawer("upload")}
          downloading={downloadingTemplate}
        />
      ) : !detail ? (
        <section className={FINANCE_CARD_CLASS}>
          <ErrorState
            title="批次详情加载失败"
            description="导入批次列表已加载，但当前批次详情暂时不可用。"
            onRetry={refreshCurrent}
          />
        </section>
      ) : (
        <>
          <ImportFlowSteps detail={detail} />
          {pollError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-pill-amber-ink/25 bg-pill-amber px-4 py-3 text-[13px] leading-[18px] text-pill-amber-ink"
            >
              <span>解析状态刷新失败：{pollError}</span>
              <ActionButton variant="secondary" size="xs" onClick={refreshCurrent}>
                刷新状态
              </ActionButton>
            </div>
          ) : null}

          {parsing ? (
            <ImportParsingState detail={detail} />
          ) : detail.parse_status === "failed" ? (
            <ImportParseFailedState
              detail={detail}
              retrying={retrying}
              canRetry={detail.id === latestId}
              onRetry={retryParse}
            />
          ) : (
            <>
              <ImportStatusBanners detail={detail} />
              <ImportKpis detail={detail} />
              <ImportBatchCard
                detail={detail}
                voucherBusy={voucherBusy}
                onUploadVoucher={submitVoucher}
              />
              <ImportDetailTable
                detail={detail}
                downloadingErrors={downloadingErrors}
                onDownloadErrors={downloadErrors}
                onMatch={openMatch}
              />
              {!detail.closed_at ? (
                <ImportCheckoutBar
                  detail={detail}
                  editable={editable}
                  onConfirm={() => setDrawer("confirm")}
                  onCloseBatch={() => setDrawer("close")}
                />
              ) : null}
              <ImportHistoryCard
                list={list}
                currentId={detail.id}
                loadingBatchId={loadingBatchId}
                onOpenBatch={openBatch}
              />
              <ImportFooterNote />
            </>
          )}
        </>
      )}

      {drawer === "template" ? (
        <ImportTemplateDrawer onClose={() => setDrawer(null)} onDownload={downloadTemplate} />
      ) : null}
      {drawer === "upload" && list ? (
        <ImportUploadDrawer
          onClose={() => setDrawer(null)}
          onSubmit={submitUpload}
          maxFileBytes={list.max_file_bytes}
          maxRows={list.max_rows}
        />
      ) : null}
      {drawer === "match" && detail && matchedRow ? (
        <ImportMatchDrawer
          batch={detail}
          row={matchedRow}
          onClose={() => {
            setDrawer(null);
            setMatchRowId(null);
          }}
          onMatched={handleMatchDone}
        />
      ) : null}
      {drawer === "confirm" && detail ? (
        <ImportConfirmDrawer
          detail={detail}
          onClose={() => setDrawer(null)}
          onDone={handleConfirmed}
        />
      ) : null}
      {drawer === "close" && detail ? (
        <ImportCloseDrawer
          detail={detail}
          onClose={() => setDrawer(null)}
          onDone={handleClosed}
        />
      ) : null}
    </div>
  );
}
