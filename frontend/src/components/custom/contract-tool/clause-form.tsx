"use client";

import { useContractToolState } from "./contract-tool-context";
import { ErrorBanner, FieldError, InlineNote } from "./contract-tool-fields";

const CLAUSE_OPTIONS = [
  { id: "article09", label: "第九条 乙方违约责任", sub: "乙方违约时适用 · 逾期每日万分之五 · 根本性违约金 20%" },
  { id: "article10", label: "第十条 甲方违约责任", sub: "甲方违约时适用 · 逾期每日万分之五 · 根本性违约金 20%" },
] as const;

export function ClauseForm() {
  const { state, dispatch } = useContractToolState();
  const clause = state.clause;
  const e = state.errors.clause;
  const clauseBad = Boolean(e.selected);

  return (
    <>
      {clauseBad ? <ErrorBanner>请先选择要生成的条款。</ErrorBanner> : null}
      <section className="ct-card ct-form-card">
        <div className="ct-fc-head">
          <h2 className="ct-fc-title">选择正文条款</h2>
          <span className="ct-fc-meta">二选一</span>
        </div>
        <p className="ct-fc-sub">选定后只生成所选一方的违约责任条款，两份不会同时输出。</p>
        <div
          className={clauseBad ? "ct-clause-options ct-invalid" : "ct-clause-options"}
          role="group"
          aria-label="正文条款"
          aria-describedby={clauseBad ? "selected-error" : undefined}
          data-field="selected"
        >
          {CLAUSE_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              className={clause.selected === o.id ? "ct-clause-opt ct-on" : "ct-clause-opt"}
              aria-pressed={clause.selected === o.id}
              onClick={() => dispatch({ type: "SET_CLAUSE_FIELD", patch: { selected: o.id } })}
            >
              <span className="ct-radio" aria-hidden="true" />
              <span>
                <b>{o.label}</b>
                <span className="ct-sub">{o.sub}</span>
              </span>
            </button>
          ))}
        </div>
        {clauseBad ? <FieldError id="selected-error" message={e.selected} /> : null}
        <InlineNote>输出仅包含条款正文（1）（2）（3），不含合同抬头、甲乙方与落款。</InlineNote>
      </section>
    </>
  );
}
