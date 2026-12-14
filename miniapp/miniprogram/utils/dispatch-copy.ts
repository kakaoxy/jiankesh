/**
 * 派单信息一键复制文本（039）：派单页与订单详情（派单状态）共用，
 * 输出契约与 PC `dispatch-copy.ts` 一致，
 * 见 docs/To-do/039-派单页一键复制订单信息.md §3.2。
 *
 * 金额入参已是万元字符串；合同价传订单原始「元」字符串，内部转万。
 * 不加入客户姓名/电话/证件号/订单编号。
 */
import { yuanToWanInput } from "./format";

export interface DispatchCopySource {
  /** 签单地址（appointment_address）。 */
  address: string;
  /** 报单经纪人姓名（字段清单「对接人」）。 */
  contactName: string;
  contactPhone: string;
  appointmentDate: string;
  appointmentTime: string;
  /** 订单合同价（元字符串）。 */
  contractYuan: string | null | undefined;
  loanMethod: string;
  /** 商贷（万元字符串）。 */
  commercialWan: string;
  /** 公积金（万元字符串）。 */
  fundWan: string;
  marriage: string | null | undefined;
  bankShort: string;
  note: string | null | undefined;
}

/** 一行一字段：折叠换行与连续空白，避免复制内容出现额外行。 */
function inlineText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value.replace(/\s+/g, " ").trim();
}

/** 后端无经纪人时快照占位「未分配经纪人」，复制时按空值处理。 */
function contactText(value: string | null | undefined): string {
  const text = inlineText(value);
  return text === "未分配经纪人" ? "" : text;
}

/** 万元纯数字：不带单位/千分位，最多 2 位小数去尾零；0 与负数视为未填。 */
function wanText(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "";
  }
  const numeric = Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return "";
  }
  return String(Number(numeric.toFixed(2)));
}

/** 预约时间：`12月13号13点`；分钟非 0 时 `13点30分`；日期/时间缺失时只输出已有部分。 */
export function dispatchCopyTimeText(date: string, time: string): string {
  const parts = (date || "").slice(0, 10).split("-");
  const dateText =
    parts.length === 3 &&
    Number.isFinite(Number(parts[0])) &&
    Number.isFinite(Number(parts[1])) &&
    Number.isFinite(Number(parts[2]))
      ? `${Number(parts[1])}月${Number(parts[2])}号`
      : "";
  const match = /^(\d{1,2}):(\d{2})/.exec((time || "").trim());
  let timeText = "";
  if (match) {
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    timeText = minute === 0 ? `${hour}点` : `${hour}点${minute}分`;
  }
  return `${dateText}${timeText}`;
}

/** 金额：组合贷「40公+40商」（公积金在前）、纯商贷「190商」、纯公积金「60公」。 */
export function dispatchCopyAmountText(
  method: string,
  commercialWan: string,
  fundWan: string,
): string {
  const commercial = method === "公积金" ? "" : wanText(commercialWan);
  const fund = method === "商贷" ? "" : wanText(fundWan);
  if (commercial && fund) {
    return `${fund}公+${commercial}商`;
  }
  if (fund) {
    return `${fund}公`;
  }
  return commercial ? `${commercial}商` : "";
}

export function buildDispatchCopyText(source: DispatchCopySource): string {
  return [
    `地址：${inlineText(source.address)}`,
    `对接人：${contactText(source.contactName)}`,
    `对接人电话：${inlineText(source.contactPhone)}`,
    `时间：${dispatchCopyTimeText(source.appointmentDate, source.appointmentTime)}`,
    `合同价：${wanText(yuanToWanInput(source.contractYuan))}`,
    `金额：${dispatchCopyAmountText(source.loanMethod, source.commercialWan, source.fundWan)}`,
    `婚姻状况：${inlineText(source.marriage)}`,
    `银行：${inlineText(source.bankShort)}`,
    `备注：${inlineText(source.note)}`,
  ].join("\n");
}
