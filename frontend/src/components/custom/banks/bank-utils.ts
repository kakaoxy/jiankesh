import { BRANCH_LEVELS } from "@/lib/validation/bank";
import type { PolicyRateTier } from "@/lib/api/banks";

/** 合作银行模块共用的纯展示格式化；金额/比率按后端字符串直出。 */

export function formatRate(value: string | null | undefined): string {
  return value === null || value === undefined || value === "" ? "—" : `${value}‰`;
}

/** 名册公司结算列：三个值用 ` / ` 连接，空值显示「—」。 */
export function formatCompanyRates(
  pub: string | null | undefined,
  pri: string | null | undefined,
  sub: string | null | undefined,
): string {
  return [pub, pri, sub]
    .map((value) => (value === null || value === undefined || value === "" ? "—" : value))
    .join(" / ");
}

/** 阶段/特别政策：按金额显示「500 元/单」，按比例显示「0.7‰」，未设置为「—」。 */
export function formatPolicyValue(
  mode: string | null | undefined,
  value: string | null | undefined,
): string {
  if (!mode || value === null || value === undefined || value === "") return "—";
  if (mode === "amount") return `${formatAmount(value)} 元/单`;
  if (mode === "ratio") return `${formatAmount(value)}‰`;
  return "—";
}

/** 去掉金额字符串无意义的尾零（后端返回 500.00）。 */
export function formatAmount(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return String(Number(number.toFixed(2)));
}

/** 档位返点按按揭金额（元）展示为万元，去掉无意义的尾零。 */
export function formatWan(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const wan = Number(value) / 10000;
  if (!Number.isFinite(wan)) return "—";
  return Number.isInteger(wan) ? String(wan) : String(Number(wan.toFixed(2)));
}

/** 平铺版本返回自身返点；档位版本返回各档最高值（名册/详情展示口径）。 */
export type RateField =
  | "pub_rate"
  | "pri_rate"
  | "sub_rate"
  | "company_pub_rate"
  | "company_pri_rate"
  | "company_sub_rate";

export function topRate(
  tiers: PolicyRateTier[] | null | undefined,
  field: RateField,
): string | null {
  const values = (tiers ?? [])
    .map((tier) => tier[field])
    .filter((value): value is string => Boolean(value));
  if (values.length === 0) return null;
  return values.reduce((best, value) => (Number(value) > Number(best) ? value : best));
}

export function tierRangeLabel(tiers: PolicyRateTier[] | null | undefined): string {
  const items = tiers ?? [];
  if (items.length === 0) return "—";
  return items.map((tier) => `≥${formatWan(tier.min_amount)} 万`).join(" / ");
}

export function tierSummary(tiers: PolicyRateTier[] | null | undefined): string {
  const items = tiers ?? [];
  if (items.length === 0) return "—";
  return items
    .map(
      (tier) =>
        `≥${formatWan(tier.min_amount)} 万 对公 ${formatRate(tier.pub_rate)} · 对私 ${formatRate(
          tier.pri_rate,
        )} · 补贴 ${formatRate(tier.sub_rate)} · 公司 ${formatCompanyRates(
          tier.company_pub_rate,
          tier.company_pri_rate,
          tier.company_sub_rate,
        )}`,
    )
    .join("；");
}

/** 万元输入转元，保留 2 位小数；仅供分档表单提交。 */
export function wanToYuan(value: string): string {
  const amount = Number(value.trim());
  return Number.isFinite(amount) ? (amount * 10000).toFixed(2) : "0";
}

export function yuanToWanInput(value: string | null | undefined): string {
  if (!value) return "";
  const wan = Number(value) / 10000;
  return Number.isFinite(wan) ? String(Number(wan.toFixed(2))) : "";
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

/** 手机 11 位按 3-4-4 分组；座机原样展示（§7.5），避免区号与号码切错。 */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return "—";
  const compact = value.replace(/[\s-]/g, "");
  if (/^1\d{10}$/.test(compact)) {
    return `${compact.slice(0, 3)} ${compact.slice(3, 7)} ${compact.slice(7)}`;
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
