"use client";

import type {
  FinanceImportBatchDetail,
  FinanceImportCaliber,
  FinanceImportListResponse,
  FinanceImportRow,
} from "@/lib/api/finance";

import { ImportCloseDrawer, ImportConfirmDrawer } from "./imports-confirm-drawers";
import { ImportMatchDrawer } from "./imports-match-drawer";
import type { ImportDrawerKind } from "./imports-shared";
import { ImportTemplateDrawer, ImportUploadDrawer } from "./imports-upload-drawers";

export function ImportDrawers({
  drawer,
  detail,
  list,
  matchedRow,
  onClose,
  onDownloadTemplate,
  onSubmitUpload,
  onMatched,
  onRefresh,
  onConfirmed,
  onClosed,
}: {
  drawer: ImportDrawerKind;
  detail: FinanceImportBatchDetail | null;
  list: FinanceImportListResponse | null;
  matchedRow: FinanceImportRow | null;
  onClose: () => void;
  onDownloadTemplate: () => Promise<void>;
  onSubmitUpload: (caliber: FinanceImportCaliber, file: File) => Promise<void>;
  onMatched: (
    updated: FinanceImportBatchDetail,
    candidate: { finance_no: string },
  ) => void;
  onRefresh: () => Promise<boolean>;
  onConfirmed: (updated: FinanceImportBatchDetail, message: string) => void;
  onClosed: (updated: FinanceImportBatchDetail, message: string) => void;
}) {
  return (
    <>
      {drawer === "template" ? (
        <ImportTemplateDrawer onClose={onClose} onDownload={onDownloadTemplate} />
      ) : null}
      {drawer === "upload" && list ? (
        <ImportUploadDrawer
          onClose={onClose}
          onSubmit={onSubmitUpload}
          maxFileBytes={list.max_file_bytes}
          maxRows={list.max_rows}
        />
      ) : null}
      {drawer === "match" && detail && matchedRow ? (
        <ImportMatchDrawer
          batch={detail}
          row={matchedRow}
          onClose={onClose}
          onMatched={onMatched}
          onRefresh={onRefresh}
        />
      ) : null}
      {drawer === "confirm" && detail ? (
        <ImportConfirmDrawer
          detail={detail}
          onClose={onClose}
          onDone={onConfirmed}
          onRefresh={onRefresh}
        />
      ) : null}
      {drawer === "close" && detail ? (
        <ImportCloseDrawer
          detail={detail}
          onClose={onClose}
          onDone={onClosed}
          onRefresh={onRefresh}
        />
      ) : null}
    </>
  );
}
