"use client";

import * as React from "react";

import { useToast } from "@/components/custom/toast";
import { buildCopyHtml, buildCopyText } from "@/lib/contract-tool/copy.ts";
import { hasAnyContractToolContent } from "@/lib/contract-tool/state.ts";
import type { TextTabId, ValidationErrors } from "@/lib/contract-tool/types.ts";
import { firstErrorField, validateClause, validatePayment, validateSupplement } from "@/lib/contract-tool/validation.ts";
import { ClauseForm } from "./clause-form";
import { ContractToolConfirmDialog } from "./contract-tool-confirm";
import { ContractToolModuleBar, ContractToolPageHead, ContractToolTopBar } from "./contract-tool-chrome";
import { ContractToolStateContext } from "./contract-tool-context";
import { ContractToolFiles } from "./contract-tool-files";
import { ContractToolPreview } from "./contract-tool-preview";
import { contractToolReducer, createInitialWorkspaceState } from "./contract-tool-reducer";
import { PaymentForm } from "./payment-form";
import { SupplementForm } from "./supplement-form";
import "./contract-tool-shell.css";
import "./contract-tool-forms.css";
import "./contract-tool-preview.css";
import "./contract-tool-files.css";

const RESET_DESCRIPTIONS: Record<TextTabId, string> = {
  payment: "将清空「付款协议」中已选择和已填写的内容，并移除已生成的条款。此操作不可撤销。",
  supplement: "将清空「补充条款一」中已选择的内容与迁出时间，并移除已生成的条款。此操作不可撤销。",
  clause: "将清空「违约条款」的条款选择，并移除已生成的条款。此操作不可撤销。",
};

export function ContractToolWorkspace({
  onRequestExit,
  onHasContentChange,
}: {
  onRequestExit: () => void;
  onHasContentChange: (hasContent: boolean) => void;
}) {
  const [state, dispatch] = React.useReducer(contractToolReducer, undefined, createInitialWorkspaceState);
  const { toast } = useToast();
  const copyTimerRef = React.useRef<number | null>(null);

  const hasContent = hasAnyContractToolContent(state.payment, state.supplement, state.clause, state.results);
  React.useEffect(() => {
    onHasContentChange(hasContent);
  }, [hasContent, onHasContentChange]);

  React.useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  function errorsFor(mod: TextTabId): ValidationErrors {
    if (mod === "payment") return validatePayment(state.payment);
    if (mod === "supplement") return validateSupplement(state.supplement);
    return validateClause(state.clause);
  }

  function handleGenerate(mod: TextTabId) {
    const errors = errorsFor(mod);
    dispatch({ type: "GENERATE", mod });
    if (Object.keys(errors).length > 0) {
      const first = firstErrorField(mod, errors);
      if (first) {
        window.setTimeout(() => {
          const el = document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] button`);
          el?.focus();
        }, 60);
      }
    }
  }

  async function handleCopy() {
    if (state.tab === "files") return;
    const mod = state.tab;
    const result = state.results[mod];
    if (!result || !result.ok) return;
    const html = buildCopyHtml(result.blocks, state.highlight);
    const text = buildCopyText(result.blocks);
    let ok = false;
    try {
      if (
        navigator.clipboard &&
        typeof navigator.clipboard.write === "function" &&
        typeof ClipboardItem !== "undefined"
      ) {
        const item = new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        });
        await navigator.clipboard.write([item]);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      toast({ title: "复制失败：请在预览区手动选择文本后复制", variant: "error" });
      return;
    }
    dispatch({ type: "SET_COPIED", key: mod });
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      dispatch({ type: "SET_COPIED", key: null });
    }, 2000);
    toast({ title: "已复制到剪贴板，可直接粘贴到 Word" });
  }

  function confirmReset() {
    dispatch({ type: "CONFIRM_RESET" });
    toast({ title: "已清空当前页，可重新填写" });
  }

  const tab = state.tab;

  return (
    <ContractToolStateContext.Provider value={{ state, dispatch }}>
      <div className="ct-tool" data-testid="contract-tool-workspace">
        <ContractToolTopBar />
        <main className="ct-tool-main">
          <ContractToolPageHead tab={tab} />
          <ContractToolModuleBar
            tab={tab}
            onPick={(next) => dispatch({ type: "SET_TAB", tab: next })}
            onReset={() => dispatch({ type: "OPEN_RESET" })}
            onExit={onRequestExit}
          />
          {tab === "files" ? (
            <ContractToolFiles />
          ) : (
            <div className="ct-work-grid">
              <div className="ct-form-col">
                {tab === "payment" ? <PaymentForm /> : null}
                {tab === "supplement" ? <SupplementForm /> : null}
                {tab === "clause" ? <ClauseForm /> : null}
              </div>
              <ContractToolPreview mod={tab} onGenerate={() => handleGenerate(tab)} onCopy={() => void handleCopy()} />
            </div>
          )}
        </main>
        <ContractToolConfirmDialog
          open={state.resetOpen}
          onOpenChange={(open) => dispatch({ type: open ? "OPEN_RESET" : "CLOSE_RESET" })}
          title="清空当前页？"
          description={tab === "files" ? "" : RESET_DESCRIPTIONS[tab]}
          cancelText="继续填写"
          confirmText="清空重填"
          onConfirm={confirmReset}
        />
      </div>
    </ContractToolStateContext.Provider>
  );
}
