import { z } from "zod";

import type { Order } from "./types";

const CONTRIBUTION_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

function toBasisPoints(value: string): number | null {
  const match = CONTRIBUTION_PATTERN.exec(value.trim());
  if (!match) return null;
  const whole = Number(match[1]);
  if (!Number.isSafeInteger(whole)) return null;
  const fraction = (match[2] ?? "").padEnd(2, "0");
  return whole * 100 + (fraction ? Number(fraction) : 0);
}

function formatBasisPoints(value: number): string {
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

/** 与后端 Pydantic/Service 同口径：百分数、最多两位小数、大于 0 且小于 100。 */
export function validateContributionPercent(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return "请填写第二销售人贡献比例";
  if (!CONTRIBUTION_PATTERN.test(value)) return "请输入数字，最多保留 2 位小数";
  const basisPoints = toBasisPoints(value);
  if (basisPoints === null) return "请输入有效的贡献比例";
  if (basisPoints <= 0 || basisPoints >= 10000) {
    return "贡献比例须大于 0 且小于 100";
  }
  return undefined;
}

/** 编辑预览用：报单人比例由后端最终计算，这里只按百分数做十进制整数减法。 */
export function contributionRemainder(raw: string): string | null {
  if (validateContributionPercent(raw)) return null;
  const basisPoints = toBasisPoints(raw.trim());
  return basisPoints === null ? null : formatBasisPoints(10000 - basisPoints);
}

export function formatContributionPercent(value: string): string {
  const basisPoints = toBasisPoints(value);
  return basisPoints === null ? value : formatBasisPoints(basisPoints);
}

export const salesAllocationSchema = z.object({
  secondarySalesId: z.number().int().positive("请选择第二销售人"),
  contributionPercent: z
    .string()
    .trim()
    .superRefine((value, context) => {
      const error = validateContributionPercent(value);
      if (error) context.addIssue({ code: "custom", message: error });
    }),
});

export type SalesAllocationFormValues = z.input<typeof salesAllocationSchema>;

export function salesAllocationEditBlock(
  order: Pick<Order, "orderNo" | "stage" | "salesContributionLockedAt">,
  hasPermission: boolean,
): string | null {
  if (!hasPermission) return "无维护权限";
  if (order.salesContributionLockedAt) return "销售人分配已随绩效锁定，不能修改";
  if (!order.orderNo) return "签单确认后可维护销售人分配";
  if (order.stage === "cancelled") return "订单已取消，不能维护销售人分配";
  return null;
}

/**
 * 业务确认入口：报单人本人或具备办理权限（order.case.update）的运营/管理员可确认；
 * 第二销售人通常只有销售权限，不是报单人时不可见。与后端 business_confirm_order 的
 * “报单人或 order.case.update 持有人”口径一致，且入口仍受 order.appointment.update 约束。
 */
export function canAccessBusinessConfirm(
  order: Pick<Order, "salesId">,
  access: { canConfirm: boolean; canUpdate?: boolean; currentUserId?: number },
): boolean {
  if (!access.canConfirm) return false;
  const isPrimary =
    access.currentUserId !== undefined && order.salesId === access.currentUserId;
  return isPrimary || Boolean(access.canUpdate);
}
