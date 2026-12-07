import { z } from "zod";

/**
 * 与后端 `app/schemas/user.py` 语义对齐（阶段 3 §4.4）。
 * 唯一性最终由后端 409 判定，前端只做即时提示。
 */
const NAME_PATTERN = /^[\u4e00-\u9fa5a-zA-Z·\s]+$/;
const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const ACCOUNT_PATTERN = /^[a-z][a-z0-9._-]{3,31}$/;

export const PASSWORD_RULES = [
  "8–32 位",
  "大写、小写、数字、符号至少 3 类",
  "不含连续 3 位相同字符",
  "与登录账号不同",
  "UTF-8 编码后不超过 72 字节",
] as const;

export const PASSWORD_MAX_BYTES = 72;

export function passwordByteLength(password: string): number {
  return new TextEncoder().encode(password).length;
}

export const PASSWORD_CLASS_PATTERNS = [/\p{Lu}/u, /\p{Ll}/u, /\p{Nd}/u, /[^\p{L}\p{N}]/u] as const;

export function passwordCharLength(password: string): number {
  return [...password].length;
}

export function passwordClassCount(password: string): number {
  return PASSWORD_CLASS_PATTERNS.filter((rule) => rule.test(password)).length;
}

export function passwordIssues(password: string, account: string): string[] {
  const issues: string[] = [];
  if (passwordCharLength(password) < 8 || passwordCharLength(password) > 32) {
    issues.push("长度需 8–32 位");
  }
  const classes = passwordClassCount(password);
  if (classes < 3) issues.push("需包含大写、小写、数字、符号中的至少 3 类");
  if (/(.)\1{2,}/u.test(password)) issues.push("不能含连续 3 位相同字符");
  if (account && password.toLowerCase() === account.trim().toLowerCase()) {
    issues.push("不能与登录账号相同");
  }
  if (passwordByteLength(password) > PASSWORD_MAX_BYTES) {
    issues.push("UTF-8 编码后不能超过 72 字节");
  }
  return issues;
}

const nameField = z
  .string()
  .trim()
  .min(2, "请输入 2–20 位姓名")
  .max(20, "请输入 2–20 位姓名")
  .regex(NAME_PATTERN, "请输入 2–20 位姓名");

const phoneField = z
  .string()
  .trim()
  .min(1, "请输入有效的 11 位手机号")
  .regex(PHONE_PATTERN, "请输入有效的 11 位手机号");

const accountField = z
  .string()
  .trim()
  .min(1, "账号需以小写字母开头，4–32 位")
  .regex(ACCOUNT_PATTERN, "账号需以小写字母开头，4–32 位");

const departmentField = z.number({ error: "请选择归属部门" }).int().positive("请选择归属部门");

const roleIdsField = z.array(z.number().int()).min(1, "请至少选择一个角色");

const remarkField = z.string().max(200, "备注不能超过 200 字").optional();

export const createUserSchema = z
  .object({
    name: nameField,
    phone: phoneField,
    account: accountField,
    initial_password: z
      .string()
      .min(1, "密码需 8–32 位且包含至少 3 类字符，不能与账号相同或含连续重复字符"),
    department_id: departmentField,
    role_ids: roleIdsField,
    remark: remarkField,
    enabled: z.boolean(),
  })
  .superRefine((value, ctx) => {
    const issues = passwordIssues(value.initial_password, value.account);
    if (issues.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["initial_password"],
        message: "密码需 8–32 位且包含至少 3 类字符，不能与账号相同或含连续重复字符",
      });
    }
  });

export const updateUserSchema = z.object({
  name: nameField,
  // 编辑时留空表示不修改手机号。
  phone: z
    .string()
    .trim()
    .refine((value) => value === "" || PHONE_PATTERN.test(value), "请输入有效的 11 位手机号"),
  department_id: departmentField,
  role_ids: roleIdsField,
  remark: remarkField,
});

export type CreateUserValues = z.infer<typeof createUserSchema>;
export type UpdateUserValues = z.infer<typeof updateUserSchema>;

/** 使用加密安全随机数的 [0, max) 整数，拒绝采样消除取模偏差。 */
function randomInt(max: number): number {
  const range = 2 ** 32;
  const limit = Math.floor(range / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

/** 14 位随机密码：至少含大写/小写/数字/符号各 1，剔除易混淆字符。 */
export function generatePassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*";
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[randomInt(pool.length)];

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 14) chars.push(pick(all));
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  return chars.join("");
}
