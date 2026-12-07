import { z } from "zod";

import { isValidBankPhone } from "@/lib/validation/bank";

/** 与 `backend/app/schemas/loan_officer.py` 对齐：离职必须有离职日，在职不得有。 */
export const officerFormSchema = z
  .object({
    branch_id: z.number({ error: "请选择归属机构" }).int().positive("请选择归属机构"),
    name: z.string().trim().min(2, "姓名需 2–20 字").max(20, "姓名需 2–20 字"),
    phone: z
      .string()
      .trim()
      .refine(isValidBankPhone, "请输入有效手机号或座机（如 021-0000 0001）"),
    other_contact: z.string().trim().max(50, "其他联系方式不能超过 50 字").optional(),
    status: z.enum(["active", "left"]),
    leave_date: z.string().trim().optional(),
    remark: z.string().trim().max(500, "备注不能超过 500 字").optional(),
  })
  .superRefine((values, ctx) => {
    if (values.status === "left") {
      if (!values.leave_date) {
        ctx.addIssue({ code: "custom", path: ["leave_date"], message: "请选择离职日期" });
        return;
      }
      const today = new Date();
      const todayText = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0"),
      ].join("-");
      if (values.leave_date > todayText) {
        ctx.addIssue({ code: "custom", path: ["leave_date"], message: "离职日不能晚于今天" });
      }
    } else if (values.leave_date) {
      ctx.addIssue({ code: "custom", path: ["leave_date"], message: "在职时无需填写离职日" });
    }
  });

export type OfficerFormValues = z.infer<typeof officerFormSchema>;
