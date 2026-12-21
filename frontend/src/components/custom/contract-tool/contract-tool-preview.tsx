"use client";

import { Copy, Check, FileText, Info, RotateCw, TriangleAlert } from "lucide-react";

import { getPreviewStatus, isDirty } from "@/lib/contract-tool/state.ts";
import type { TextTabId } from "@/lib/contract-tool/types.ts";
import { useContractToolState } from "./contract-tool-context";

const EMPTY_DESC: Record<TextTabId, string> = {
  payment: "在左侧选择交易情况并填写金额，然后点击「生成条款」。",
  supplement: "在左侧选择物业、户口、动迁与乙方人数，然后点击「生成条款」。",
  clause: "在左侧选择第九条或第十条，然后点击「生成条款」。",
};

export function ContractToolPreview({ onGenerate, onCopy }: { onGenerate: () => void; onCopy: () => void }) {
  const { state, dispatch } = useContractToolState();
  const mod = state.tab as TextTabId;
  const isClause = mod === "clause";
  const result = state.results[mod];
  const errCount = Object.keys(state.errors[mod] || {}).length;
  const formNow = mod === "payment" ? state.payment : mod === "supplement" ? state.supplement : state.clause;
  const dirty = isDirty(result, state.snapshots[mod], formNow);
  const status = getPreviewStatus(result, errCount, dirty);
  const showDoc = !!(result && result.ok);
  const showEmpty = !result;
  const showError = !!(result && !result.ok);
  const stale = showDoc && dirty;
  const canCopy = showDoc;
  const copied = state.copiedKey === mod && canCopy;
  const cleanState = canCopy && !dirty;
  const copyLabel = copied ? "已复制" : "复制条款";
  const errorDesc =
    errCount > 0
      ? "左侧还有 " + errCount + " 项必填未完成，已用红框标出。补全后重新点击「生成条款」。"
      : "必填项已补全，点击「生成条款」重新生成条款。";
  const hlLegend = isClause
    ? "整段条款随第九条 / 第十条切换，不设差异底纹"
    : state.highlight
      ? "黄色底纹标记随选项变化的内容"
      : "已关闭高亮：预览与复制均为纯文本";

  return (
    <div className="ct-preview-col">
      <div className="ct-pv-bar">
        <span className="ct-pv-title">
          <FileText aria-hidden="true" strokeWidth={1.75} />
          条款预览
        </span>
        <span className={`ct-pill ct-${status.tone}`} data-testid="contract-tool-status">
          <span className="ct-dot" aria-hidden="true" />
          {status.text}
        </span>
        <div className="ct-pv-actions">
          {!isClause ? (
            <button
              type="button"
              className={state.highlight ? "ct-hl-toggle ct-on" : "ct-hl-toggle"}
              aria-pressed={state.highlight}
              onClick={() => dispatch({ type: "TOGGLE_HIGHLIGHT" })}
            >
              <span className="ct-track" aria-hidden="true">
                <span className="ct-knob" />
              </span>
              高亮变动内容
            </button>
          ) : null}
          {cleanState ? (
            <>
              <button type="button" className="ct-btn ct-btn-outline" onClick={onGenerate}>
                <RotateCw aria-hidden="true" strokeWidth={1.75} />
                重新生成
              </button>
              <button type="button" className="ct-btn ct-btn-primary" onClick={onCopy}>
                {copied ? <Check aria-hidden="true" strokeWidth={2} /> : <Copy aria-hidden="true" strokeWidth={1.75} />}
                {copyLabel}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={canCopy ? "ct-btn ct-btn-outline" : "ct-btn ct-btn-outline ct-is-disabled"}
                disabled={!canCopy}
                onClick={canCopy ? onCopy : undefined}
                title={!canCopy ? "请先生成条款" : undefined}
              >
                {copied ? <Check aria-hidden="true" strokeWidth={2} /> : <Copy aria-hidden="true" strokeWidth={1.75} />}
                {copyLabel}
              </button>
              <button type="button" className="ct-btn ct-btn-primary" onClick={onGenerate}>
                <FileText aria-hidden="true" strokeWidth={1.75} />
                生成条款
              </button>
            </>
          )}
        </div>
      </div>

      <div className="ct-card ct-preview-card">
        {stale ? (
          <div className="ct-stale-bar" role="status">
            <TriangleAlert aria-hidden="true" strokeWidth={1.9} />
            <span>
              <b>选项已修改</b>，下方仍是上次生成的条款；点击「生成条款」更新预览。
            </span>
          </div>
        ) : null}

        {showDoc && result && result.ok ? (
          <div className="ct-doc" lang="zh-CN" aria-label="生成的条款正文">
            {result.blocks.map((b, i) => (
              <p key={i} className={b.cls === "doc-h" ? "ct-doc-h" : "ct-doc-p"}>
                {b.segs.map((s, j) =>
                  s.m && state.highlight ? (
                    <mark key={j} className="ct-hl">
                      {s.t}
                    </mark>
                  ) : (
                    <span key={j}>{s.t}</span>
                  ),
                )}
              </p>
            ))}
          </div>
        ) : null}

        {showEmpty ? (
          <div className="ct-pv-state">
            <span className="ct-ico" aria-hidden="true">
              <FileText aria-hidden="true" strokeWidth={1.75} />
            </span>
            <h3>还没有生成条款</h3>
            <p>{EMPTY_DESC[mod]}</p>
            <span className="ct-pv-state-hint">
              <Info aria-hidden="true" strokeWidth={1.75} />
              条款不会自动刷新，每次修改后都需要重新生成
            </span>
          </div>
        ) : null}

        {showError ? (
          <div className="ct-pv-state ct-error">
            <span className="ct-ico" aria-hidden="true">
              <TriangleAlert aria-hidden="true" strokeWidth={1.75} />
            </span>
            <h3>条款未生成</h3>
            <p>{errorDesc}</p>
          </div>
        ) : null}

        <div className="ct-pv-foot">
          <span>仅复制条款正文，不含合同抬头、甲乙方与落款。</span>
          <span className="ct-legend">{hlLegend}</span>
        </div>
      </div>
    </div>
  );
}
