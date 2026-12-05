"use client";

// T# 订单客户端状态：后端订单 API 未实现。演示数据与写入均保存在 localStorage，
// 不请求任何订单接口；接入后端后应整体替换为服务端查询与 mutation。
import { useCallback, useEffect, useState } from "react";

import { MOCK_ORDERS } from "./mock-data";
import type {
  ApprovalCondition,
  DispatchResult,
  NewAppointmentInput,
  Order,
  SignConfirmInput,
} from "./types";

const STORAGE_KEY = "jk-orders-demo-v1";
const SIGNED_ORDER_NO = "JK202612005";

function readStoredOrders(): Order[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed as Order[];
  } catch {
    return null;
  }
}

function writeStoredOrders(orders: Order[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch {
    // 演示环境存储不可用时保持内存状态，不阻断交互。
  }
}

function nowLabel(): string {
  return "刚刚";
}

export type OrderStore = {
  orders: Order[];
  hydrated: boolean;
  getOrder: (raw: string) => Order | undefined;
  dispatchOrder: (key: string, input: DispatchResult) => void;
  signOrder: (key: string, input: SignConfirmInput) => void;
  recordApproval: (
    key: string,
    amount: number,
    condition: ApprovalCondition,
    note: string,
    bank: string,
    date: string,
  ) => void;
  recordDisbursement: (key: string, amount: number, note: string, date: string, checklist: [boolean, boolean, boolean]) => void;
  setBusinessConfirm: (key: string, status: "confirmed" | "rejected" | "pending") => void;
  addAppointment: (input: NewAppointmentInput) => Order;
  resetStore: () => void;
};

export function useOrderStore(): OrderStore {
  const [orders, setOrders] = useState<Order[]>(MOCK_ORDERS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const stored = readStoredOrders();
      if (stored) setOrders(stored);
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const commit = useCallback((updater: (prev: Order[]) => Order[]) => {
    setOrders((prev) => {
      const next = updater(prev);
      writeStoredOrders(next);
      return next;
    });
  }, []);

  const getOrder = useCallback(
    (raw: string) => {
      let decoded = raw;
      try {
        decoded = decodeURIComponent(raw);
      } catch {
        decoded = raw;
      }
      return orders.find(
        (order) => order.key === decoded || order.orderNo === decoded || order.appointmentNo === decoded,
      );
    },
    [orders],
  );

  const dispatchOrder = useCallback(
    (key: string, input: DispatchResult) => {
      commit((prev) =>
        prev.map((order) =>
          order.key === key
            ? {
                ...order,
                stage: "sign",
                owner: input.owner,
                bankShort: input.bankShort,
                branch: input.branch,
                bankFull: input.bankFull,
                officer: input.officer,
                officerPhone: input.officerPhone,
                salesPolicy: input.salesPolicy,
                receiver: input.receiver,
                supervision: input.supervision,
                agency: input.agency,
                updatedAt: nowLabel(),
                timeline: [
                  {
                    title: "完成派单",
                    description: `分配${input.bankShort}·${input.branch} · ${input.officer}`,
                    at: nowLabel(),
                  },
                  ...order.timeline,
                ],
              }
            : order,
        ),
      );
    },
    [commit],
  );

  const signOrder = useCallback(
    (key: string, input: SignConfirmInput) => {
      commit((prev) =>
        prev.map((order) =>
          order.key === key
            ? {
                ...order,
                orderNo: SIGNED_ORDER_NO,
                stage: "approval",
                businessConfirm: undefined,
                signDate: input.signDate,
                signTime: input.signTime,
                address: input.address,
                loanMethod: input.loanMethod,
                supervision: input.supervision,
                agency: input.agency,
                costIncurred: input.costIncurred,
                costAmount: input.costIncurred ? input.costAmount : 0,
                costNote: input.costIncurred ? input.costNote : "",
                updatedAt: nowLabel(),
                timeline: [
                  {
                    title: "订单成立",
                    description: `生成编号 ${SIGNED_ORDER_NO} · 财务订单同步`,
                    at: nowLabel(),
                  },
                  ...order.timeline,
                ],
              }
            : order,
        ),
      );
    },
    [commit],
  );

  const recordApproval = useCallback<OrderStore["recordApproval"]>(
    (key, amount, condition, note, bank, date) => {
      commit((prev) =>
        prev.map((order) =>
          order.key === key
            ? {
                ...order,
                approvedAmount: amount,
                stage: "approval",
                businessConfirm: "pending",
                updatedAt: nowLabel(),
                approval: { date, bank, amount, condition, note, passed: true },
                timeline: [
                  { title: "登记审批通过", description: `${bank} · ${amount} 万`, at: nowLabel() },
                  ...order.timeline,
                ],
              }
            : order,
        ),
      );
    },
    [commit],
  );

  const recordDisbursement = useCallback<OrderStore["recordDisbursement"]>(
    (key, amount, note, date, checklist) => {
      commit((prev) =>
        prev.map((order) =>
          order.key === key
            ? {
                ...order,
                stage: "disbursed",
                updatedAt: nowLabel(),
                disbursement: {
                  date,
                  amount,
                  note,
                  receiptNo: order.disbursement?.receiptNo ?? "SL20261205031",
                  checklist,
                },
                timeline: [
                  { title: "登记放款", description: `${order.bankShort ?? "银行"} · ${amount} 万`, at: nowLabel() },
                  ...order.timeline,
                ],
              }
            : order,
        ),
      );
    },
    [commit],
  );

  const setBusinessConfirm = useCallback<OrderStore["setBusinessConfirm"]>(
    (key, status) => {
      commit((prev) =>
        prev.map((order) =>
          order.key === key
            ? {
                ...order,
                businessConfirm: status,
                updatedAt: nowLabel(),
                timeline: [
                  {
                    title:
                      status === "confirmed" ? "销售确认业务确认" : status === "rejected" ? "销售驳回业务确认" : "撤销驳回",
                    description:
                      status === "confirmed"
                        ? "实际审批金额、放款条件、成本金额已锁定"
                        : status === "rejected"
                          ? "等待跟单人修正后重新提交"
                          : "业务确认回到待确认",
                    at: nowLabel(),
                  },
                  ...order.timeline,
                ],
              }
            : order,
        ),
      );
    },
    [commit],
  );

  const addAppointment = useCallback<OrderStore["addAppointment"]>(
    (input) => {
      const created: Order = {
        key: "A-1099",
        appointmentNo: "A-1099",
        clientName: input.clientName,
        clientPhone: input.clientPhone,
        clientIdCard: input.clientIdCard,
        clientMarriage: input.clientMarriage,
        clientWork: input.clientWork,
        store: input.store,
        district: input.district,
        sales: input.sales,
        owner: "",
        stage: "dispatch",
        loanMethod: input.loanMethod,
        loanCount: input.loanCount,
        contractAmount: input.contractAmount,
        amount: input.amount,
        costIncurred: false,
        costAmount: 0,
        bankShort: input.intentBank,
        supervision: input.supervision,
        agency: input.agency,
        docs: input.docs,
        address: input.address,
        updatedAt: nowLabel(),
        createdAt: nowLabel(),
        timeline: [
          {
            title: `${input.sales} 提交报单`,
            description: `${input.store} · 申请 ${input.amount} 万 · 意向${input.intentBank}`,
            at: nowLabel(),
          },
        ],
      };
      commit((prev) => [created, ...prev]);
      return created;
    },
    [commit],
  );

  const resetStore = useCallback(() => {
    if (typeof window !== "undefined") window.localStorage.removeItem(STORAGE_KEY);
    setOrders(MOCK_ORDERS);
  }, []);

  return {
    orders,
    hydrated,
    getOrder,
    dispatchOrder,
    signOrder,
    recordApproval,
    recordDisbursement,
    setBusinessConfirm,
    addAppointment,
    resetStore,
  };
}
