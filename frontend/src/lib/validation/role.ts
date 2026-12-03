import { z } from "zod";

/**
 * 与后端 `app/schemas/role.py` 语义对齐（阶段 4 §3.9）。
 * code 唯一性最终由后端 409/40906 判定，前端只做格式校验。
 */
const CODE_PATTERN = /^[a-z0-9_]{3,32}$/;

const nameField = z
  .string()
  .trim()
  .min(2, "请输入 2–20 位角色名称")
  .max(20, "请输入 2–20 位角色名称");

const codeField = z
  .string()
  .trim()
  .min(1, "角色标识需为 3–32 位小写字母、数字或下划线")
  .regex(CODE_PATTERN, "角色标识需为 3–32 位小写字母、数字或下划线");

const descriptionField = z.string().trim().max(100, "描述不能超过 100 字").optional();

export const createRoleSchema = z.object({
  name: nameField,
  code: codeField,
  description: descriptionField,
  copy_from_role_id: z.number().int().positive().nullable(),
});

export const updateRoleSchema = z.object({
  name: nameField,
  description: descriptionField,
});

export type CreateRoleValues = z.infer<typeof createRoleSchema>;
export type UpdateRoleValues = z.infer<typeof updateRoleSchema>;

/** 数据范围控件文案（§3.7）：与用户列表摘要列（`SCOPE_LABELS`）刻意区分。 */
export const SCOPE_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
  description: string;
}> = [
  { value: "all", label: "全部数据", description: "全部订单、银行与财务数据" },
  { value: "all_orders", label: "全部订单", description: "全部订单、配单、案件进度与银行政策" },
  {
    value: "finance",
    label: "财务数据 + 必要订单",
    description: "财务订单、应收应付、结算与绩效锁定；可读必要订单",
  },
  { value: "department", label: "本部门及下属", description: "按组织架构限定可见范围" },
  {
    value: "self_store",
    label: "本人及本人维护门店",
    description: "销售 / 报单人默认范围",
  },
  { value: "self", label: "仅本人", description: "个人数据与个人备忘" },
];

/** 左栏“数据范围模型”卡：仅作模型说明，不可交互（§3.4）。 */
export const SCOPE_MODEL_OPTIONS = [
  { label: "全部数据", description: "全部订单、银行与财务数据" },
  { label: "本部门及下属", description: "按组织架构限定可见范围" },
  { label: "本人及本人维护门店", description: "销售 / 报单人默认范围" },
  { label: "仅本人", description: "个人数据与个人备忘" },
] as const;

export function scopeLabelOf(value: string): string {
  return SCOPE_OPTIONS.find((option) => option.value === value)?.label ?? value;
}
