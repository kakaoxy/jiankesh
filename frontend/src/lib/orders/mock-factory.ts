// T# 演示订单工厂：后端订单 API 未实现。仅生成脱敏假数据。
import type { Order } from "./types";

export type OrderSeed = Pick<Order, "key" | "clientName" | "store" | "sales" | "loanMethod" | "amount" | "stage"> &
  Partial<Order>;

export function makeOrder(seed: OrderSeed): Order {
  return {
    clientPhone: "138****0000",
    clientIdCard: "310***********0000",
    clientMarriage: "已婚",
    clientWork: "上班族",
    district: "浦东新区",
    owner: "",
    loanCount: "首套",
    contractAmount: Math.round(seed.amount * 1.32),
    costIncurred: true,
    costAmount: 12000,
    costNote: "评估费 3,000 元 + 抵押登记及公证 9,000 元",
    supervision: "纯监管",
    agency: "置业担保",
    docs: 5,
    updatedAt: "2026-12-05 11:48",
    createdAt: "2026-12-01 09:12",
    ...seed,
    timeline: seed.timeline ?? [
      { title: "订单更新", description: `${seed.store} · ${seed.stage === "dispatch" ? "待分配签单机构" : "状态已更新"}`, at: "12-05 11:48" },
      { title: `${seed.sales} 提交报单`, description: `${seed.store} · 申请 ${seed.amount} 万`, at: "12-01 09:12" },
    ],
  };
}

