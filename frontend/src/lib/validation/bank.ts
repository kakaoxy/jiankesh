import { z } from "zod";

/**
 * 与 `backend/app/schemas/bank.py` 对齐（002 §6）。
 * 唯一性（银行简称 40920、机构名 40921）由后端兜底，前端只做即时校验。
 */
export const BRANCH_LEVELS = [
  { value: "headquarters", label: "总行" },
  { value: "branch", label: "分行" },
  { value: "sub_branch", label: "支行" },
  { value: "business_dept", label: "营业部" },
] as const;

export const BRANCH_LEVEL_LABEL: Record<string, string> = Object.fromEntries(
  BRANCH_LEVELS.map((item) => [item.value, item.label]),
);

const MOBILE_PATTERN = /^1[3-9]\d{9}$/;

/** 与后端 `normalize_phone` 同口径：全角转半角、去空白，兼容手机/座机/分机。 */
export function isValidBankPhone(value: string): boolean {
  const compact = value
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, "");
  if (MOBILE_PATTERN.test(compact)) return true;
  const parts = compact.split("-");
  if (parts.length === 1) {
    const digits = parts[0];
    const areaLength = digits.startsWith("010") || digits.startsWith("02") ? 3 : 4;
    parts.splice(0, 1, digits.slice(0, areaLength), digits.slice(areaLength));
  }
  if (parts.length < 2 || parts.length > 3) return false;
  const [area, number, extension] = parts;
  return (
    /^0\d{2,3}$/.test(area) &&
    /^\d{7,8}$/.test(number) &&
    (!extension || /^\d{1,6}$/.test(extension))
  );
}

const statusField = z.enum(["active", "disabled"]);

export const bankFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "银行全称需 2–100 字")
    .max(100, "银行全称需 2–100 字"),
  short_name: z
    .string()
    .trim()
    .min(2, "银行简称需 2–20 字")
    .max(20, "银行简称需 2–20 字"),
  status: statusField,
  remark: z.string().trim().max(500, "备注不能超过 500 字").optional(),
});

export type BankFormValues = z.infer<typeof bankFormSchema>;

const branchBase = {
  name: z.string().trim().min(2, "机构简称需 2–50 字").max(50, "机构简称需 2–50 字"),
  full_name: z.string().trim().min(2, "机构全称需 2–200 字").max(200, "机构全称需 2–200 字"),
  level: z.enum(["headquarters", "branch", "sub_branch", "business_dept"], {
    error: "请选择机构层级",
  }),
  city: z.string().trim().min(2, "城市需 2–20 字").max(20, "城市需 2–20 字"),
  district: z.string().trim().min(2, "区域需 2–20 字").max(20, "区域需 2–20 字"),
  address: z.string().trim().max(200, "地址不能超过 200 字").optional(),
  phone: z.string().trim().refine(isValidBankPhone, "请输入有效手机号或座机（如 021-0000 0001）"),
  contact_department: z.string().trim().max(50, "对接部门不能超过 50 字").optional(),
  contact_name: z.string().trim().max(20, "对接人不能超过 20 字").optional(),
  status: statusField,
  remark: z.string().trim().max(500, "备注不能超过 500 字").optional(),
};

export const branchFormSchema = z.object({
  bank_id: z.number({ error: "请选择归属银行" }).int().positive("请选择归属银行"),
  ...branchBase,
});

export type BranchFormValues = z.infer<typeof branchFormSchema>;
export type BranchEditFormValues = Omit<BranchFormValues, "bank_id">;

const rateField = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || /^\d{1,2}(\.\d)?$/.test(value),
    "返点保留 1 位小数（0–30）",
  )
  .refine((value) => value === "" || (Number(value) > 0 && Number(value) <= 30), "返点需在 0–30 之间");

const noteField = (label: string, max = 200) =>
  z.string().trim().max(max, `${label}不能超过 ${max} 字`);

const tierAmountField = z
  .string()
  .trim()
  .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), "请填写万元金额，最多 2 位小数")
  .refine((value) => Number(value) <= 99999999.99, "金额不能超过 99999999.99 万元");

const policyModeField = z.enum(["none", "amount", "ratio"]);

export const policyModeLabels = {
  none: "不设置",
  amount: "按金额（元/单）",
  ratio: "按比例（‰）",
} as const;

export const policyTierSchema = z.object({
  min_amount_wan: tierAmountField,
  pub_rate: rateField,
  pri_rate: rateField,
  sub_rate: rateField,
  company_pub_rate: rateField,
  company_pri_rate: rateField,
  company_sub_rate: rateField,
});

export const policyFormSchema = z
  .object({
    pub_rate: rateField,
    pri_rate: rateField,
    sub_rate: rateField,
    company_pub_rate: rateField,
    company_pri_rate: rateField,
    company_sub_rate: rateField,
    rate_tiers: z.array(policyTierSchema).max(20, "最多设置 20 个返点档位"),
    stage_mode: policyModeField,
    stage_value: z.string().trim(),
    stage_note: noteField("阶段政策说明"),
    special_mode: policyModeField,
    special_value: z.string().trim(),
    special_note: noteField("特别政策说明"),
    effective_from: z.string().trim().min(1, "请选择生效时间"),
    change_note: z.string().trim().max(500, "变更说明不能超过 500 字"),
  })
  .superRefine((values, ctx) => {
    const tiers = values.rate_tiers;
    const hasTier = tiers.length > 0;
    const flatRates = [
      values.pub_rate,
      values.pri_rate,
      values.sub_rate,
      values.company_pub_rate,
      values.company_pri_rate,
      values.company_sub_rate,
    ];
    const hasFlat = flatRates.some((value) => value.trim() !== "");
    const hasPolicy =
      values.stage_mode !== "none" ||
      values.special_mode !== "none";

    if (hasTier && hasFlat) {
      ctx.addIssue({
        code: "custom",
        path: ["pub_rate"],
        message: "已按按揭金额分档，请勿再填写版本级返点",
      });
      return;
    }
    if (!hasTier && !hasFlat && !hasPolicy) {
      ctx.addIssue({
        code: "custom",
        path: ["pub_rate"],
        message: "返点与阶段/特别政策至少填写一项",
      });
      return;
    }

    function validatePolicyValue(
      mode: "none" | "amount" | "ratio",
      raw: string,
      label: string,
      path: "stage_value" | "special_value",
    ) {
      const value = raw.trim();
      if (mode === "none") return;
      if (value === "") {
        ctx.addIssue({ code: "custom", path: [path], message: `请填写${label}的数值` });
        return;
      }
      if (mode === "amount") {
        if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 1_000_000_000) {
          ctx.addIssue({ code: "custom", path: [path], message: "金额需大于 0，最多 2 位小数" });
        }
        return;
      }
      if (!/^\d{1,2}(\.\d)?$/.test(value) || Number(value) <= 0 || Number(value) > 30) {
        ctx.addIssue({ code: "custom", path: [path], message: "比例需在 0–30‰ 之间，保留 1 位小数" });
      }
    }

    validatePolicyValue(values.stage_mode, values.stage_value, "阶段政策", "stage_value");
    validatePolicyValue(values.special_mode, values.special_value, "特别政策", "special_value");

    if (!hasTier) return;

    tiers.forEach((tier, index) => {
      const hasRate = [
        tier.pub_rate,
        tier.pri_rate,
        tier.sub_rate,
        tier.company_pub_rate,
        tier.company_pri_rate,
        tier.company_sub_rate,
      ].some((value) => value.trim() !== "");
      if (!hasRate) {
        ctx.addIssue({
          code: "custom",
          path: ["rate_tiers", index, "pub_rate"],
          message: "每档至少填一项返点",
        });
      }
    });
    const amounts = tiers.map((tier) => Number(tier.min_amount_wan));
    if (amounts.some((amount, index) => index > 0 && amount <= amounts[index - 1])) {
      ctx.addIssue({
        code: "custom",
        path: ["rate_tiers"],
        message: "档位金额需从低到高严格递增",
      });
    }
  });

export type PolicyFormValues = z.infer<typeof policyFormSchema>;
export type PolicyMode = "none" | "amount" | "ratio";

export function toRateOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function toModeOrNull(mode: PolicyMode): "amount" | "ratio" | null {
  return mode === "none" ? null : mode;
}
