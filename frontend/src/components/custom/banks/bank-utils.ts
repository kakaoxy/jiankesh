import { BRANCH_LEVELS } from "@/lib/validation/bank";

/** 合作银行模块共用的纯展示格式化；金额/比率按后端字符串直出。 */

export function formatRate(value: string | null | undefined): string {
  return value === null || value === undefined || value === "" ? "—" : `${value}‰`;
}

export function formatReward(value: string | null | undefined): string {
  return value === null || value === undefined || value === "" ? "—" : value;
}

export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  return value.slice(0, 10);
}

export function formatMonthDay(value: string | null | undefined): string {
  if (!value) return "—";
  return value.slice(5, 10);
}

export function formatEffective(from: string | null | undefined, to: string | null | undefined): string {
  if (!from) return "—";
  return to ? `${from.slice(0, 10)} → ${to.slice(0, 10)}` : `${from.slice(0, 10)} 起`;
}

/** 手机 11 位按 3-4-4 分组，座机按 区号-4-4 分组，方便对照台账。 */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return "—";
  const compact = value.replace(/[\s-]/g, "");
  if (/^1\d{10}$/.test(compact)) {
    return `${compact.slice(0, 3)} ${compact.slice(3, 7)} ${compact.slice(7)}`;
  }
  const landline = compact.match(/^(0\d{2,3})(\d{7,8})$/);
  if (landline) {
    const [, area, number] = landline;
    return `${area}-${number.slice(0, number.length - 4)} ${number.slice(-4)}`;
  }
  return value;
}

export function levelLabel(level: string): string {
  return BRANCH_LEVELS.find((item) => item.value === level)?.label ?? level;
}

/** 演示环境统一按上海时区取“今天”，避免服务端 UTC 与浏览器跨日。 */
export function todayInShanghai(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function policyStatusLabel(status: string): string {
  if (status === "effective") return "生效中";
  if (status === "pending") return "待生效";
  return "已停止";
}
