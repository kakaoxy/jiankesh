/** 签单页政策解析与试算回显：只回显，提交以服务端锁定为准（032 §5.14 / D22）。 */
import { formatRate, formatYuan, wanToYuan } from "../../../utils/format";
import type {
  PolicyChoice,
  PolicyRateTier,
  PolicyResolveResponse,
  PolicyState,
  PolicySummary,
  PolicyView,
  SignForm,
} from "./types";

export function policyBaseWan(form: SignForm): string {
  if (form.loanMethod === "公积金") {
    return "0";
  }
  return form.commercialWan.trim() || "0";
}

/** 万 → 元分字符串（政策 resolve 参数按元到分传）。 */
export function amountToYuanParam(wan: string): string {
  const yuan = wanToYuan(wan);
  if (!yuan) {
    return "0.00";
  }
  return `${yuan}.00`;
}

function effectiveRates(data: PolicyResolveResponse): {
  pub: string | null;
  pri: string | null;
  sub: string | null;
} {
  const summary = data.matched as PolicySummary;
  const tier = data.matched_tier as PolicyRateTier | null | undefined;
  const pick = (tierValue: string | null | undefined, summaryValue: string | null) =>
    tierValue !== null && tierValue !== undefined ? tierValue : summaryValue;
  return {
    pub: pick(tier ? tier.pub_rate : null, summary.pub_rate),
    pri: pick(tier ? tier.pri_rate : null, summary.pri_rate),
    sub: pick(tier ? tier.sub_rate : null, summary.sub_rate),
  };
}

function chipValue(mode: "amount" | "ratio" | null, value: string | null): string {
  if (!mode || value === null) {
    return "";
  }
  return mode === "amount" ? `+${formatYuan(value)} 元` : `+${formatRate(value)}‰`;
}

export function buildPolicyView(state: PolicyState, form: SignForm): PolicyView {
  const empty: PolicyView = {
    status: state.status,
    hint: "",
    error: "",
    canSubmit: false,
    versionNo: 0,
    pubAvailable: false,
    priAvailable: false,
    pubSideText: "对公",
    priSideText: "对私",
    subsidyAvailable: false,
    stageAvailable: false,
    specialAvailable: false,
    subsidyChipText: "对公补贴 未提供",
    stageChipText: "阶段政策未提供",
    specialChipText: "特别政策未提供",
    sideMissingText: "",
    totalText: "先选银行和金额",
  };
  if (state.status === "idle") {
    empty.hint = state.message || "请先选择银行和金额";
    empty.totalText = state.message || "先选银行和金额";
    return empty;
  }
  if (state.status === "loading") {
    empty.hint = "正在读取该机构在签单日期的政策…";
    empty.totalText = "读取中…";
    return empty;
  }
  if (state.status === "error") {
    empty.hint = state.message || "政策读取失败";
    empty.error = empty.hint;
    empty.totalText = "—";
    return empty;
  }
  const data = state.data;
  if (!data || !data.matched) {
    const message = (data && data.message) || "该机构在签单日期暂无可用的销售政策。";
    empty.hint = message;
    empty.error = message;
    empty.totalText = "—";
    return empty;
  }
  const rates = effectiveRates(data);
  empty.pubAvailable = rates.pub !== null;
  empty.priAvailable = rates.pri !== null;
  empty.pubSideText = rates.pub !== null ? "对公" : "对公 未提供";
  empty.priSideText = rates.pri !== null ? "对私" : "对私 未提供";
  empty.versionNo = data.matched.version_no;
  const baseWan = policyBaseWan(form);
  const base = Number(baseWan) || 0;
  const baseIsZero = base <= 0;
  empty.subsidyAvailable = form.side === "pub" && rates.sub !== null && !baseIsZero;
  const stageMode = data.matched.stage_mode;
  const stageValue = data.matched.stage_value;
  const specialMode = data.matched.special_mode;
  const specialValue = data.matched.special_value;
  empty.stageAvailable = stageMode !== null && stageValue !== null && !baseIsZero;
  empty.specialAvailable = specialMode !== null && specialValue !== null && !baseIsZero;
  if (!empty.pubAvailable && !empty.priAvailable) {
    empty.sideMissingText = "这家对公/对私未提供。";
  } else if (!empty.pubAvailable) {
    empty.sideMissingText = "这家对公未提供。";
  } else if (!empty.priAvailable) {
    empty.sideMissingText = "这家对私未提供。";
  }
  empty.subsidyChipText = `对公补贴 ${rates.sub !== null ? `+${formatRate(rates.sub)}‰` : "未提供"}`;
  empty.stageChipText = empty.stageAvailable
    ? `阶段 ${chipValue(stageMode, stageValue)}`
    : "阶段政策未提供";
  empty.specialChipText = empty.specialAvailable
    ? `特别 ${chipValue(specialMode, specialValue)}`
    : "特别政策未提供";
  empty.hint = `V${data.matched.version_no} · 商贷基数 ${formatRate(baseWan)} 万${
    baseIsZero ? "（纯公积金无商贷金额，政策合计为 0）" : ""
  }`;
  if (!empty.pubAvailable && !empty.priAvailable) {
    empty.error = "该机构政策未配置对公/对私返点，暂不能签单。";
    empty.totalText = "—";
    return empty;
  }
  const rateText = form.side === "pub" ? rates.pub : rates.pri;
  if (rateText === null) {
    empty.error = "该机构政策未配置当前政策类型，请切换对公/对私。";
    empty.totalText = "—";
    return empty;
  }
  const choice = policyChoiceFrom(state, form);
  if (!choice) {
    empty.error = "该机构政策未配置当前政策类型，请切换对公/对私。";
    empty.totalText = "—";
    return empty;
  }
  empty.totalText = formatYuan(computePolicyTotal(baseWan, choice), { symbol: true });
  empty.canSubmit = true;
  return empty;
}

export function policyChoiceFrom(state: PolicyState, form: SignForm): PolicyChoice | null {
  if (state.status !== "ready" || !state.data || !state.data.matched) {
    return null;
  }
  const rates = effectiveRates(state.data);
  const rateText = form.side === "pub" ? rates.pub : rates.pri;
  if (rateText === null) {
    return null;
  }
  const baseIsZero = Number(policyBaseWan(form)) <= 0;
  const summary = state.data.matched;
  const stageMode = summary.stage_mode;
  const stageValue = summary.stage_value;
  const specialMode = summary.special_mode;
  const specialValue = summary.special_value;
  return {
    side: form.side,
    rate: Number(rateText),
    pubSubsidyRate:
      form.side === "pub" && form.pubSubsidy && rates.sub !== null ? Number(rates.sub) : null,
    stageMode:
      form.stageApplied && !baseIsZero && stageMode && stageValue !== null ? stageMode : null,
    stageValue:
      form.stageApplied && !baseIsZero && stageValue !== null ? Number(stageValue) : null,
    specialMode:
      form.specialApplied && !baseIsZero && specialMode && specialValue !== null
        ? specialMode
        : null,
    specialValue:
      form.specialApplied && !baseIsZero && specialValue !== null ? Number(specialValue) : null,
  };
}

export function computePolicyTotal(baseWan: string, choice: PolicyChoice): number {
  const yuan = Number(wanToYuan(baseWan) || "0");
  if (!Number.isFinite(yuan) || yuan <= 0) {
    return 0;
  }
  const base = (yuan * choice.rate) / 1000;
  const subsidy = choice.pubSubsidyRate !== null ? (yuan * choice.pubSubsidyRate) / 1000 : 0;
  const stage =
    choice.stageMode === "amount"
      ? (choice.stageValue ?? 0)
      : choice.stageMode === "ratio"
        ? (yuan * (choice.stageValue ?? 0)) / 1000
        : 0;
  const special =
    choice.specialMode === "amount"
      ? (choice.specialValue ?? 0)
      : choice.specialMode === "ratio"
        ? (yuan * (choice.specialValue ?? 0)) / 1000
        : 0;
  return Math.round((base + subsidy + stage + special + Number.EPSILON) * 100) / 100;
}
