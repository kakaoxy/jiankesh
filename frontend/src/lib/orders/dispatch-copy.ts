// 派单页一键复制文本（039）：PC 与小程序共用同一份输出契约，见
// docs/To-do/039-派单页一键复制订单信息.md §3.2。
//
// 约束：纯函数、不依赖 DOM；金额入参为「万元」；不加入客户姓名/电话/证件号/订单编号。

import type { LoanMethod } from "./types.ts";

export type DispatchCopyInput = {
  /** 签单地址（appointment_address）。 */
  address?: string | null;
  /** 报单经纪人姓名（字段清单「对接人」）。 */
  contactName?: string | null;
  /** 经纪人档案电话；缺失留空。 */
  contactPhone?: string | null;
  appointmentDate?: string | null;
  appointmentTime?: string | null;
  /** 合同价（万元）。 */
  contractWan?: number | null;
  loanMethod?: LoanMethod | "";
  /** 商贷（万元）。 */
  commercialWan?: number | null;
  /** 公积金（万元）。 */
  fundWan?: number | null;
  marriage?: string | null;
  bankShort?: string | null;
  note?: string | null;
};

/** 一行一字段：折叠换行与连续空白，避免复制内容出现额外行。 */
function inline(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value.replace(/\s+/g, " ").trim();
}

/** 后端无经纪人时快照占位「未分配经纪人」，复制时按空值处理。 */
function contactText(value: string | null | undefined): string {
  const text = inline(value);
  return text === "未分配经纪人" ? "" : text;
}

/** 万元纯数字：不带单位/千分位，最多 2 位小数去尾零；0 与负数视为未填。 */
function wanText(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return "";
  }
  return String(Number(numeric.toFixed(2)));
}

/** 预约时间：`12月13号13点`；分钟非 0 时 `13点30分`；日期/时间缺失时只输出已有部分。 */
export function dispatchCopyTimeText(
  date: string | null | undefined,
  time: string | null | undefined,
): string {
  const iso = (date ?? "").slice(0, 10);
  const parts = iso.split("-");
  const dateText =
    parts.length === 3 &&
    Number.isFinite(Number(parts[0])) &&
    Number.isFinite(Number(parts[1])) &&
    Number.isFinite(Number(parts[2]))
      ? `${Number(parts[1])}月${Number(parts[2])}号`
      : "";
  const match = /^(\d{1,2}):(\d{2})/.exec((time ?? "").trim());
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
  method: LoanMethod | "",
  commercialWan: number | null | undefined,
  fundWan: number | null | undefined,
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

export function buildDispatchCopyText(input: DispatchCopyInput): string {
  return [
    `地址：${inline(input.address)}`,
    `对接人：${contactText(input.contactName)}`,
    `对接人电话：${inline(input.contactPhone)}`,
    `时间：${dispatchCopyTimeText(input.appointmentDate, input.appointmentTime)}`,
    `合同价：${wanText(input.contractWan)}`,
    `金额：${dispatchCopyAmountText(input.loanMethod ?? "", input.commercialWan, input.fundWan)}`,
    `婚姻状况：${inline(input.marriage)}`,
    `银行：${inline(input.bankShort)}`,
    `备注：${inline(input.note)}`,
  ].join("\n");
}
