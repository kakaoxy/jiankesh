"use client";

import { useContractToolState } from "./contract-tool-context";
import { AmountField, ErrorBanner, FieldError, InlineNote, OptionGroup, TextField } from "./contract-tool-fields";

const YES_NO: { value: boolean; label: string }[] = [
  { value: true, label: "有" },
  { value: false, label: "无" },
];
const RETAINED: { value: boolean; label: string }[] = [
  { value: true, label: "是" },
  { value: false, label: "否" },
];
const CUSTODIAN: { value: "seller" | "agency"; label: string }[] = [
  { value: "seller", label: "乙方" },
  { value: "agency", label: "居间方" },
];

function loanNoteOf(buyerLoan: boolean | null): string {
  if (buyerLoan === true) return "已选择有贷款：二期款按银行贷款流程生成，无需填写支付时间；上方金额同时作为贷款金额写入条款。";
  if (buyerLoan === false) return "已选择无贷款：二期款按下方支付时间生成单句支付条款，不使用贷款流程。";
  return "下家贷款情况决定二期款的条款结构：有贷款走贷款流程，无贷款按支付时间单句支付。";
}

function tailNoteOf(hasTail: boolean | null, tailRetained: boolean | null, custodian: "seller" | "agency" | null): string {
  if (hasTail === false) return "无尾款：不输出尾款金额、1.3 扣留条款与尾款支付条款，交接使用「收到所有房价款后」的表述。";
  if (hasTail === true && tailRetained === false) return "未在首付中扣留尾款：不输出 1.3 扣留条款；尾款支付条款仍生成，保管方写为「乙方」。";
  if (hasTail === true && tailRetained === true && custodian === "seller") return "首付中留且由乙方保管：输出 1.3 扣留条款与尾款支付条款，保管方为「乙方」。";
  if (hasTail === true && tailRetained === true && custodian === "agency") return "首付中留且由居间方保管：1.3 与尾款支付条款中的保管方写作「居间方（公司名称）」。";
  return "";
}

export function PaymentForm() {
  const { state, dispatch } = useContractToolState();
  const pay = state.payment;
  const e = state.errors.payment;
  const errCount = Object.keys(e).length;
  const set = (patch: Partial<typeof pay>) => dispatch({ type: "SET_PAYMENT_FIELD", patch });
  const setAmount = (key: "deposit" | "downPayment" | "downPaymentTotal" | "secondPayment" | "tailAmount") => (raw: string) =>
    dispatch({ type: "SET_AMOUNT", key, raw });

  const showSecondTime = pay.buyerLoan !== true;
  const showTailAmount = pay.hasTail === true;
  const showTailRetained = pay.hasTail === true;
  const showCustodian = pay.hasTail === true && pay.tailRetained === true;
  const showCompany = showCustodian && pay.custodian === "agency";
  const loanNote = loanNoteOf(pay.buyerLoan);
  const tailNote = tailNoteOf(pay.hasTail, pay.tailRetained, pay.custodian);

  const handoverDisabled = pay.hasTail == null;
  const handoverField =
    pay.hasTail === true ? "handoverTimeWithTail" : pay.hasTail === false ? "handoverTimeNoTail" : "";
  const handoverValue = pay.hasTail === true ? pay.handoverTimeWithTail : pay.hasTail === false ? pay.handoverTimeNoTail : "";
  const handoverError = pay.hasTail === true ? e.handoverTimeWithTail : pay.hasTail === false ? e.handoverTimeNoTail : undefined;
  const handoverHelp =
    pay.hasTail === true
      ? "整句写入交接条款；默认「待甲方收到除尾款以外的所有房价款后七日内」，可按本单约定修改。"
      : pay.hasTail === false
        ? "整句写入交接条款；默认「待甲方收到所有房价款后七日内」，可按本单约定修改。"
        : "交接时间随「是否有尾款」带出对应默认值，可按本单约定修改。";
  const onHandover = (v: string) => {
    if (pay.hasTail === true) set({ handoverTimeWithTail: v });
    else if (pay.hasTail === false) set({ handoverTimeNoTail: v });
  };

  return (
    <>
      {errCount > 0 ? <ErrorBanner>还有 {errCount} 项需要补全，已在下方用红框标出。</ErrorBanner> : null}

      <section className="ct-card ct-form-card">
        <div className="ct-fc-head">
          <h2 className="ct-fc-title">交易情况</h2>
          <span className="ct-fc-meta">决定协议结构</span>
        </div>
        <div className="ct-field-row">
          <div className="ct-field" data-field="mortgage">
            <span className="ct-f-label" id="lbl-mortgage">
              上家抵押情况<span className="ct-req" aria-hidden="true">*</span>
            </span>
            <OptionGroup labelId="lbl-mortgage" options={YES_NO} value={pay.mortgage} onChange={(v) => set({ mortgage: v })} invalid={Boolean(e.mortgage)} errorId="mortgage-error" />
            {e.mortgage ? <FieldError id="mortgage-error" message={e.mortgage} /> : null}
          </div>
          <div className="ct-field" data-field="buyerLoan">
            <span className="ct-f-label" id="lbl-loan">
              下家贷款情况<span className="ct-req" aria-hidden="true">*</span>
            </span>
            <OptionGroup labelId="lbl-loan" options={YES_NO} value={pay.buyerLoan} onChange={(v) => set({ buyerLoan: v })} invalid={Boolean(e.buyerLoan)} errorId="buyerLoan-error" />
            {e.buyerLoan ? <FieldError id="buyerLoan-error" message={e.buyerLoan} /> : null}
          </div>
        </div>
      </section>

      <section className="ct-card ct-form-card">
        <div className="ct-fc-head">
          <h2 className="ct-fc-title">首期款</h2>
          <span className="ct-fc-meta">对应第 1 条</span>
        </div>
        <div className="ct-field-row">
          <AmountField id="pay-deposit" fieldKey="deposit" label="定金" value={pay.deposit} onChange={setAmount("deposit")} error={e.deposit} />
          <AmountField id="pay-down" fieldKey="downPayment" label="首付" value={pay.downPayment} onChange={setAmount("downPayment")} error={e.downPayment} />
          <AmountField id="pay-total" fieldKey="downPaymentTotal" label="首付全额" value={pay.downPaymentTotal} onChange={setAmount("downPaymentTotal")} error={e.downPaymentTotal} />
          <TextField
            id="pay-time1"
            fieldKey="downPaymentTime"
            label="支付时间"
            value={pay.downPaymentTime}
            onChange={(v) => set({ downPaymentTime: v })}
            help="写入 1.2 条「乙方应于……支付首期房价款」。"
            error={e.downPaymentTime}
          />
        </div>
        <p className="ct-f-help">首付全额按合同手填，系统不会用「定金 + 首付」自动求和。</p>
      </section>

      <section className="ct-card ct-form-card">
        <div className="ct-fc-head">
          <h2 className="ct-fc-title">二期款</h2>
        </div>
        <div className="ct-field-row">
          <AmountField id="pay-second" fieldKey="secondPayment" label="金额（二期款）" value={pay.secondPayment} onChange={setAmount("secondPayment")} error={e.secondPayment} />
        </div>
        {showSecondTime ? (
          <TextField
            id="pay-time2"
            fieldKey="secondPaymentTime"
            label="支付时间"
            value={pay.secondPaymentTime}
            onChange={(v) => set({ secondPaymentTime: v })}
            help="仅在「下家贷款 = 无」时写入第二期房价款的支付时间。"
            error={e.secondPaymentTime}
          />
        ) : null}
        {loanNote ? <InlineNote>{loanNote}</InlineNote> : null}
      </section>

      <section className="ct-card ct-form-card">
        <div className="ct-fc-head">
          <h2 className="ct-fc-title">尾款</h2>
          <span className="ct-fc-meta">决定是否输出 1.3 与尾款条</span>
        </div>
        <div className="ct-field-row">
          <div className="ct-field" data-field="hasTail">
            <span className="ct-f-label" id="lbl-tail">
              是否有尾款<span className="ct-req" aria-hidden="true">*</span>
            </span>
            <OptionGroup labelId="lbl-tail" options={YES_NO} value={pay.hasTail} onChange={(v) => set({ hasTail: v })} invalid={Boolean(e.hasTail)} errorId="hasTail-error" />
            {e.hasTail ? <FieldError id="hasTail-error" message={e.hasTail} /> : null}
          </div>
          {showTailAmount ? <AmountField id="pay-tail" fieldKey="tailAmount" label="尾款金额" value={pay.tailAmount} onChange={setAmount("tailAmount")} error={e.tailAmount} /> : null}
        </div>
        {showTailRetained ? (
          <div className="ct-field-row">
            <div className="ct-field" data-field="tailRetained">
              <span className="ct-f-label" id="lbl-retained">
                是否首付中留<span className="ct-req" aria-hidden="true">*</span>
              </span>
              <OptionGroup labelId="lbl-retained" options={RETAINED} value={pay.tailRetained} onChange={(v) => set({ tailRetained: v })} invalid={Boolean(e.tailRetained)} errorId="tailRetained-error" />
              {e.tailRetained ? <FieldError id="tailRetained-error" message={e.tailRetained} /> : null}
            </div>
            {showCustodian ? (
              <div className="ct-field" data-field="custodian">
                <span className="ct-f-label" id="lbl-custodian">
                  保管方<span className="ct-req" aria-hidden="true">*</span>
                </span>
                <OptionGroup labelId="lbl-custodian" options={CUSTODIAN} value={pay.custodian} onChange={(v) => set({ custodian: v })} invalid={Boolean(e.custodian)} errorId="custodian-error" />
                {e.custodian ? <FieldError id="custodian-error" message={e.custodian} /> : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {showCompany ? (
          <TextField
            id="pay-company"
            fieldKey="custodianCompany"
            label="居间方名称"
            value={pay.custodianCompany}
            onChange={(v) => set({ custodianCompany: v })}
            placeholder="请填写居间方公司名称"
            help="写入 1.3 与尾款条，呈现为「居间方（公司名称）」。"
            error={e.custodianCompany}
          />
        ) : null}
        {tailNote ? <InlineNote>{tailNote}</InlineNote> : null}
      </section>

      <section className="ct-card ct-form-card">
        <div className="ct-fc-head">
          <h2 className="ct-fc-title">交房</h2>
        </div>
        <TextField
          id="pay-handover"
          fieldKey={handoverField}
          label="交接时间"
          value={handoverValue}
          onChange={onHandover}
          placeholder="选择是否有尾款后自动带出"
          help={handoverHelp}
          error={handoverError}
          disabled={handoverDisabled}
        />
      </section>
    </>
  );
}
