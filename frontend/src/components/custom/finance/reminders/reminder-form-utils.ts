import type { FinanceReminderSettings } from "@/lib/api/finance";

export type ServerFieldErrors = {
  nonAdvance?: string;
  advance?: string;
  branches?: string;
};

export type BankInputs = Record<number, string>;

/** 将 settings.branches 转为按 branch_id 索引的输入初值。 */
export function buildBankInputs(branches: FinanceReminderSettings["branches"]): BankInputs {
  const inputs: BankInputs = {};
  for (const branch of branches) inputs[branch.branch_id] = String(branch.days);
  return inputs;
}

/** 后端 422 fieldErrors → 表单字段；兼容 branches.N.days 等嵌套键。 */
export function mapServerFieldErrors(raw?: Record<string, string>): ServerFieldErrors {
  if (!raw) return {};
  const mapped: ServerFieldErrors = {};
  for (const [key, message] of Object.entries(raw)) {
    if (!message) continue;
    if (key.includes("non_advance")) mapped.nonAdvance = message;
    else if (key.includes("advance_days") || key === "employee_advance_days") {
      mapped.advance = message;
    } else if (key.startsWith("branches")) mapped.branches = message;
  }
  return mapped;
}
