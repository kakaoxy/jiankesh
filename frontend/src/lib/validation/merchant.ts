import { z } from "zod";

/** 与 `backend/app/schemas/merchant.py` 对齐：手机号选填，填了必须是 11 位手机号。 */
export const MOBILE_PATTERN = /^1[3-9]\d{9}$/;

const optionalText = (max: number, message: string) =>
  z.string().trim().max(max, message).optional();

export const storeFormSchema = z.object({
  owner_id: z.number({ error: "请选择所属销售" }).int().positive("请选择所属销售"),
  name: z.string().trim().min(1, "请填写门店名称").max(30, "门店名称不超过 30 字"),
  company: optionalText(100, "所属公司不超过 100 字"),
  district: optionalText(20, "区域不超过 20 字"),
  area: optionalText(30, "商圈不超过 30 字"),
  address: optionalText(200, "地址不超过 200 字"),
  invoice_title: optionalText(100, "发票抬头不超过 100 字"),
  status: z.enum(["active", "disabled"]),
  remark: optionalText(500, "备注不超过 500 字"),
});

export type StoreFormValues = z.infer<typeof storeFormSchema>;

export const agentFormSchema = z.object({
  store_id: z.number({ error: "请选择所属门店" }).int().positive("请选择所属门店"),
  name: z.string().trim().min(2, "姓名需 2–20 字").max(20, "姓名需 2–20 字"),
  phone: z
    .string()
    .trim()
    .refine((value) => value === "" || MOBILE_PATTERN.test(value), "请输入 11 位手机号"),
  status: z.enum(["active", "disabled"]),
  remark: optionalText(500, "备注不超过 500 字"),
});

export type AgentFormValues = z.infer<typeof agentFormSchema>;
