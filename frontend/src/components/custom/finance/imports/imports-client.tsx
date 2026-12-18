"use client";

import * as React from "react";
import { ActionButton } from "@/components/custom/action-button";
import { ErrorState } from "@/components/custom/empty-state";
import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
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
  type FinanceImportBatchSummary,
  type FinanceImportCaliber,
  type FinanceImportListResponse,
  type FinanceImportRow,
} from "@/lib/api/finance";

import { ImportDetailTable } from "./imports-detail-table";
import { ImportDrawers } from "./imports-dialogs";
import { ImportHistoryCard } from "./imports-history-card";
import {
  ImportBatchCard,
  ImportCheckoutBar,
  ImportFlowSteps,
  ImportFooterNote,
  ImportKpis,
  ImportStatusBanners,
} from "./imports-overview-panels";
import {
  ImportEmptyState,
  ImportParseFailedState,
  ImportParsingState,
} from "./imports-state-panels";
import { ImportPageHeader } from "./imports-page-header";
import type { ImportDrawerKind } from "./imports-shared";
function messageOf(caught: unknown): string {
  if (caught instanceof ApiError) return caught.message;
  return "网络异常，请稍后重试。";
}
type Props = {
  initialList: FinanceImportListResponse | null;
  initialDetail: FinanceImportBatchDetail | null;
  initialTargetId: number | null;
};

export function FinanceImportsClient({ initialList, initialDetail, initialTargetId }: Props) {
  const { toast } = useToast();

  const [list, setList] = React.useState<FinanceImportListResponse | null>(initialList);
  const [detail, setDetail] = React.useState<FinanceImportBatchDetail | null>(initialDetail);
  const [targetId, setTargetId] = React.useState<number | null>(initialDetail?.id ?? initialTargetId);
  const [drawer, setDrawer] = React.useState<ImportDrawerKind>(null);
  const [matchRowId, setMatchRowId] = React.useState<number | null>(null);
  const [loadingBatchId, setLoadingBatchId] = React.useState<number | null>(null);
  const [voucherBusy, setVoucherBusy] = React.useState(false);
  const [voucherError, setVoucherError] = React.useState<string | null>(null);
  const [downloadingErrors, setDownloadingErrors] = React.useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = React.useState(false);
  const [retrying, setRetrying] = React.useState(false);
  const [pollError, setPollError] = React.useState<string | null>(null);
  const [pollNonce, setPollNonce] = React.useState(0);
  const [listError, setListError] = React.useState<string | null>(null);
  const detailIdRef = React.useRef<number | null>(initialDetail?.id ?? null);
  const listSeqRef = React.useRef(0);

  const applyDetail = React.useCallback((next: FinanceImportBatchDetail | null) => {
    detailIdRef.current = next?.id ?? null;
    setDetail(next);
    if (!next) return;
    setTargetId(next.id);
    setList((previous) => {
      if (!previous) return previous;
      const summary: FinanceImportBatchSummary = next;
      const items = [summary, ...previous.items.filter((item) => item.id !== next.id)]
        .sort((left, right) => right.id - left.id)
        .slice(0, 20);
      return { ...previous, items, latest_id: Math.max(previous.latest_id ?? 0, next.id) };
    });
  }, []);

  const latestId = list?.latest_id ?? null;
  const parsing = detail?.parse_status === "pending" || detail?.parse_status === "parsing";
  const currentParsing = Boolean(parsing && detail && detail.id === latestId);
  const editable = detail?.parse_status === "parsed" && !detail.read_only && !detail.closed_at;
  const pollingId = currentParsing && detail ? detail.id : null;
  const pollingStatus = currentParsing && detail ? detail.parse_status : null;

  const refreshList = React.useCallback(async () => {
    const seq = ++listSeqRef.current;
    try {
      const next = await fetchFinanceImports();
      if (listSeqRef.current !== seq) return;
      setList(next);
      setListError(null);
      const currentId = detailIdRef.current;
      if (currentId !== null && next.latest_id !== null && currentId !== next.latest_id) {
        void fetchFinanceImportBatch(currentId)
          .then((updated) => {
            if (listSeqRef.current === seq && detailIdRef.current === currentId) {
              applyDetail(updated);
            }
          })
          .catch(() => undefined);
      }
    } catch (caught) {
      if (listSeqRef.current !== seq) return;
      setListError(messageOf(caught));
    }
  }, [applyDetail]);
  const refreshDetailById = React.useCallback(async (batchId: number): Promise<boolean> => {
    try {
      const updated = await fetchFinanceImportBatch(batchId);
      if (detailIdRef.current !== batchId) return false;
      applyDetail(updated);
      return true;
    } catch {
      return false;
    }
  }, [applyDetail]);

  const reloadAll = React.useCallback(
    async (batchId?: number | null) => {
      const nextList = await fetchFinanceImports();
      setList(nextList);
      setListError(null);
      const nextTargetId = batchId ?? targetId ?? nextList.latest_id;
      if (nextTargetId === null || nextTargetId === undefined) {
        detailIdRef.current = null;
        setDetail(null);
        setTargetId(null);
      } else {
        applyDetail(await fetchFinanceImportBatch(nextTargetId));
      }
      setPollError(null);
    },
    [applyDetail, targetId],
  );

  React.useEffect(() => {
    if (!pollingId || !pollingStatus) return;
    let cancelled = false;
    let timer = 0;
    const tick = async () => {
      try {
        const updated = await fetchFinanceImportBatch(pollingId);
        if (cancelled || detailIdRef.current !== pollingId) return;
        applyDetail(updated);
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
  }, [pollingId, pollingStatus, pollNonce, applyDetail, refreshList, toast]);

  async function retryInitial() {
    try {
      await reloadAll(targetId);
    } catch (caught) {
      toast({ title: "页面加载失败", description: messageOf(caught), variant: "error" });
    }
  }

  async function refreshCurrent() {
    if (!detail) {
      await retryInitial();
      return;
    }
    if (loadingBatchId !== null) return;
    const batchId = detail.id;
    setLoadingBatchId(batchId);
    try {
      const updated = await fetchFinanceImportBatch(batchId);
      if (detailIdRef.current !== batchId) return;
      applyDetail(updated);
      setPollError(null);
      if (updated.parse_status === "pending" || updated.parse_status === "parsing") {
        setPollNonce((value) => value + 1);
      }
      void refreshList();
    } catch (caught) {
      setPollError(messageOf(caught));
      toast({ title: "刷新批次失败", description: messageOf(caught), variant: "error" });
    } finally {
      setLoadingBatchId((current) => (current === batchId ? null : current));
    }
  }

  async function openBatch(batchId: number) {
    if (batchId === detail?.id || loadingBatchId !== null || voucherBusy) return;
    setLoadingBatchId(batchId);
    setDrawer(null);
    setMatchRowId(null);
    setVoucherError(null);
    try {
      const updated = await fetchFinanceImportBatch(batchId);
      applyDetail(updated);
      setPollError(null);
      const url = new URL(window.location.href);
      url.searchParams.set("batch", String(batchId));
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    } catch (caught) {
      toast({ title: "批次加载失败", description: messageOf(caught), variant: "error" });
    } finally {
      setLoadingBatchId((current) => (current === batchId ? null : current));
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
    setVoucherError(null);
    const updated = await uploadFinanceImport(caliber, file);
    applyDetail(updated);
    setDrawer(null);
    setPollError(null);
    setListError(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("batch");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    void refreshList();
  }

  async function retryParse() {
    if (!detail || retrying) return;
    const batchId = detail.id;
    setRetrying(true);
    try {
      const updated = await retryFinanceImportBatch(batchId);
      if (detailIdRef.current === batchId) applyDetail(updated);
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
    const batchId = detail.id;
    setVoucherBusy(true);
    setVoucherError(null);
    try {
      const updated = await uploadFinanceImportVoucher(batchId, file);
      if (detailIdRef.current === batchId) applyDetail(updated);
      void refreshList();
      toast({
        title: "批次凭证已保存",
        description: `已${detail.voucher_name ? "替换" : "上传"}凭证：${updated.voucher_name ?? file.name}`,
      });
    } catch (caught) {
      const description =
        caught instanceof ApiError
          ? (caught.fieldErrors?.voucher ?? caught.message)
          : "凭证上传失败，请稍后重试。";
      setVoucherError(description);
      toast({ title: "凭证上传失败", description, variant: "error" });
      if (caught instanceof ApiError && caught.status === 409) {
        await refreshDetailById(batchId);
      }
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
    if (detailIdRef.current === updated.id) applyDetail(updated);
    setDrawer(null);
    void refreshList();
    toast({ title: "已确认入账", description: message });
  }

  function handleClosed(updated: FinanceImportBatchDetail, message: string) {
    if (detailIdRef.current === updated.id) applyDetail(updated);
    setDrawer(null);
    void refreshList();
    toast({ title: updated.posted_count > 0 ? "已关闭批次" : "已取消本批", description: message });
  }

  async function handleMatchDone(
    updated: FinanceImportBatchDetail,
    candidate: { finance_no: string },
  ) {
    if (detailIdRef.current === updated.id) applyDetail(updated);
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

  const matchedRow =
    drawer === "match" && detail && matchRowId
      ? detail.rows.find((row) => row.id === matchRowId) ?? null
      : null;

  const historyCard =
    list ? (
      <ImportHistoryCard
        list={list}
        currentId={detail?.id ?? null}
        loadingBatchId={loadingBatchId}
        onOpenBatch={openBatch}
      />
    ) : null;

  return (
    <div className="flex flex-col gap-5">
      <ImportPageHeader
        detail={detail}
        downloadingTemplate={downloadingTemplate}
        uploadDisabled={
          !list || currentParsing || retrying || loadingBatchId !== null
        }
        onDownloadTemplate={() => setDrawer("template")}
        onUpload={() => setDrawer("upload")}
      />

      {listError && list ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-pill-amber-ink/25 bg-pill-amber px-4 py-3 text-[13px] leading-[18px] text-pill-amber-ink"
        >
          <span>批次列表刷新失败：{listError}</span>
          <ActionButton variant="secondary" size="xs" onClick={() => void refreshList()}>
            重试刷新列表
          </ActionButton>
        </div>
      ) : null}

      {!list ? (
        <section className={FINANCE_CARD_CLASS}>
          <ErrorState
            title="回款导入加载失败"
            description="暂时无法获取导入批次与明细，请稍后重试。"
            onRetry={retryInitial}
          />
        </section>
      ) : list.items.length === 0 && !detail ? (
        <ImportEmptyState
          onDownloadTemplate={() => setDrawer("template")}
          onUpload={() => setDrawer("upload")}
          downloading={downloadingTemplate}
        />
      ) : !detail ? (
        <>
          <section className={FINANCE_CARD_CLASS}>
            <ErrorState
              title="批次详情加载失败"
              description="导入批次列表已加载，但当前批次详情暂时不可用。"
              onRetry={refreshCurrent}
            />
          </section>
          {historyCard}
          <ImportFooterNote />
        </>
      ) : (
        <>
          <ImportFlowSteps detail={detail} />
          {pollError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-pill-amber-ink/25 bg-pill-amber px-4 py-3 text-[13px] leading-[18px] text-pill-amber-ink"
            >
              <span>批次状态刷新失败：{pollError}</span>
              <ActionButton
                variant="secondary"
                size="xs"
                onClick={refreshCurrent}
                disabled={loadingBatchId !== null}
              >
                刷新状态
              </ActionButton>
            </div>
          ) : null}

          {currentParsing ? (
            <ImportParsingState detail={detail} />
          ) : detail.parse_status === "failed" ? (
            <ImportParseFailedState
              detail={detail}
              retrying={retrying}
              canRetry={detail.id === latestId}
              onRetry={retryParse}
            />
          ) : parsing ? (
            <ImportParsingState detail={detail} readOnly />
          ) : (
            <>
              <ImportStatusBanners detail={detail} />
              <ImportKpis detail={detail} />
              <ImportBatchCard
                detail={detail}
                voucherBusy={voucherBusy}
                voucherError={voucherError}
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
            </>
          )}
          {historyCard}
          <ImportFooterNote />
        </>
      )}

      <ImportDrawers
        drawer={drawer}
        detail={detail}
        list={list}
        matchedRow={matchedRow}
        onClose={() => {
          setDrawer(null);
          setMatchRowId(null);
        }}
        onDownloadTemplate={downloadTemplate}
        onSubmitUpload={submitUpload}
        onMatched={handleMatchDone}
        onRefresh={() =>
          detail ? refreshDetailById(detail.id) : Promise.resolve(false)
        }
        onConfirmed={handleConfirmed}
        onClosed={handleClosed}
      />
    </div>
  );
}
