"use client";

import { useContractToolState } from "./contract-tool-context";
import { ErrorBanner, FieldError, InlineNote, OptionGroup, TextField } from "./contract-tool-fields";

const PROPERTY_FEE: { value: "included" | "excluded"; label: string }[] = [
  { value: "included", label: "含有" },
  { value: "excluded", label: "不含" },
];
const HOUSEHOLD: { value: "yes" | "no"; label: string }[] = [
  { value: "yes", label: "有" },
  { value: "no", label: "无" },
];
const RELOCATION: { value: "relocate" | "not"; label: string }[] = [
  { value: "relocate", label: "动迁" },
  { value: "not", label: "非动迁" },
];
const BUYER_COUNT: { value: "one" | "multiple"; label: string }[] = [
  { value: "one", label: "一人" },
  { value: "multiple", label: "多人" },
];

export function SupplementForm() {
  const { state, dispatch } = useContractToolState();
  const sup = state.supplement;
  const e = state.errors.supplement;
  const errCount = Object.keys(e).length;
  const set = (patch: Partial<typeof sup>) => dispatch({ type: "SET_SUPPLEMENT_FIELD", patch });
  const showMoveOut = sup.household === "yes";
  const cur = String(sup.householdMoveOutDate || "").trim() || "办理产权过户手续之前";
  const hhNoNote =
    sup.household === "no"
      ? "户口为「无」时：第 2 条标题带「（若有）」，正文迁出时间仍按当前值「" + cur + "」写入（旧系统既有行为，待业务确认）。"
      : "";

  return (
    <>
      {errCount > 0 ? <ErrorBanner>还有 {errCount} 项需要补全，已在下方用红框标出。</ErrorBanner> : null}
      <section className="ct-card ct-form-card">
        <div className="ct-fc-head">
          <h2 className="ct-fc-title">补充约定</h2>
          <span className="ct-fc-meta">对应正文第十二条</span>
        </div>
        <p className="ct-fc-sub">四项均需选择；选择结果决定第 1、2、5、6 条中的差异片段。</p>
        <div className="ct-field-row">
          <div className="ct-field" data-field="propertyFee">
            <span className="ct-f-label" id="lbl-pf">
              物业交接费用是否已含<span className="ct-req" aria-hidden="true">*</span>
            </span>
            <OptionGroup labelId="lbl-pf" options={PROPERTY_FEE} value={sup.propertyFee} onChange={(v) => set({ propertyFee: v })} invalid={Boolean(e.propertyFee)} errorId="propertyFee-error" />
            {e.propertyFee ? <FieldError id="propertyFee-error" message={e.propertyFee} /> : null}
          </div>
          <div className="ct-field" data-field="household">
            <span className="ct-f-label" id="lbl-hh">
              户口<span className="ct-req" aria-hidden="true">*</span>
            </span>
            <OptionGroup labelId="lbl-hh" options={HOUSEHOLD} value={sup.household} onChange={(v) => set({ household: v })} invalid={Boolean(e.household)} errorId="household-error" />
            {e.household ? <FieldError id="household-error" message={e.household} /> : null}
          </div>
          <div className="ct-field" data-field="relocation">
            <span className="ct-f-label" id="lbl-reloc">
              甲方是否动迁房<span className="ct-req" aria-hidden="true">*</span>
            </span>
            <OptionGroup labelId="lbl-reloc" options={RELOCATION} value={sup.relocation} onChange={(v) => set({ relocation: v })} invalid={Boolean(e.relocation)} errorId="relocation-error" />
            {e.relocation ? <FieldError id="relocation-error" message={e.relocation} /> : null}
          </div>
          <div className="ct-field" data-field="buyerCount">
            <span className="ct-f-label" id="lbl-count">
              乙方人数<span className="ct-req" aria-hidden="true">*</span>
            </span>
            <OptionGroup labelId="lbl-count" options={BUYER_COUNT} value={sup.buyerCount} onChange={(v) => set({ buyerCount: v })} invalid={Boolean(e.buyerCount)} errorId="buyerCount-error" />
            {e.buyerCount ? <FieldError id="buyerCount-error" message={e.buyerCount} /> : null}
          </div>
        </div>
        {showMoveOut ? (
          <TextField
            id="sup-moveout"
            fieldKey="householdMoveOutDate"
            label="户口迁出时间"
            value={sup.householdMoveOutDate}
            onChange={(v) => set({ householdMoveOutDate: v })}
            help="写入第 2 条「甲方应于……办理原有户口的迁出手续」。"
            error={e.householdMoveOutDate}
          />
        ) : null}
        {hhNoNote ? <InlineNote tone="warn">{hhNoNote}</InlineNote> : null}
        <p className="ct-f-help">乙方人数选「多人」时输出 6.2 条（共同共有）；选「一人」时不输出 6.2 条。</p>
      </section>
    </>
  );
}
