"use client";

import { useCallback, useEffect, useState } from "react";

import type {
  ApiOrder,
  ApiOrderApproval,
  ApiOrderBusinessConfirm,
  ApiOrderCreate,
  ApiOrderDisbursement,
  ApiOrderDispatch,
  ApiOrderSignConfirm,
} from "./api";
import {
  approvalRequest,
  businessConfirmRequest,
  createOrder,
  disbursementRequest,
  dispatchOrderRequest,
  fetchOrder,
  fetchOrders,
  mapApiOrder,
  signConfirmRequest,
  toYuan,
} from "./api";
import type {
  ApprovalCondition,
  DispatchResult,
  NewAppointmentInput,
  Order,
  SignConfirmInput,
} from "./types";

function replaceOrder(orders: Order[], api: ApiOrder): Order[] {
  const mapped = mapApiOrder(api);
  const index = orders.findIndex((item) => item.key === mapped.key || item.id === mapped.id);
  if (index < 0) return [mapped, ...orders];
  const next = [...orders];
  next[index] = mapped;
  return next;
}

function resolveOrder(orders: Order[], key: string): Order {
  let decoded = key;
  try {
    decoded = decodeURIComponent(key);
  } catch {
    decoded = key;
  }
  const order = orders.find(
    (item) => item.key === decoded || item.orderNo === decoded || item.appointmentNo === decoded,
  );
  if (!order?.id) throw new Error("订单不存在或尚未同步，请刷新后重试。");
  return order;
}

export type OrderStore = {
  orders: Order[];
  hydrated: boolean;
  error: string | null;
  getOrder: (raw: string) => Order | undefined;
  dispatchOrder: (key: string, input: DispatchResult) => Promise<Order>;
  signOrder: (key: string, input: SignConfirmInput) => Promise<Order>;
  recordApproval: (
    key: string,
    amount: number,
    condition: ApprovalCondition,
    note: string,
    bank: string,
    date: string,
    passed: boolean,
  ) => Promise<Order>;
  recordDisbursement: (key: string, amount: number, note: string, date: string) => Promise<Order>;
  setBusinessConfirm: (key: string, status: "confirmed" | "rejected" | "pending", reason?: string) => Promise<Order>;
  addAppointment: (input: NewAppointmentInput) => Promise<Order>;
  refresh: () => Promise<void>;
  refreshOrder: (key: string) => Promise<Order>;
};

export function useOrderStore(scope?: "sales"): OrderStore {
  const [orders, setOrders] = useState<Order[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchOrders({ page_size: 100, scope });
      setOrders(data.items.map(mapApiOrder));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "订单加载失败，请稍后重试。");
    } finally {
      setHydrated(true);
    }
  }, [scope]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 挂载时拉取订单，setState 发生在异步回调中
    void refresh();
  }, [refresh]);

  const refreshOrder = useCallback(async (key: string) => {
    const api = await fetchOrder(key);
    setOrders((prev) => replaceOrder(prev, api));
    return mapApiOrder(api);
  }, []);

  const apply = useCallback((api: ApiOrder) => {
    setOrders((prev) => replaceOrder(prev, api));
    return mapApiOrder(api);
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

  const dispatchOrder = useCallback<OrderStore["dispatchOrder"]>(
    async (key, input) => {
      const order = resolveOrder(orders, key);
      if (!input.bankBranchId || !input.officerId || !input.ownerId) {
        throw new Error("派单信息不完整，请重新选择机构、信贷员和跟单人。");
      }
      const payload: ApiOrderDispatch = {
        bank_branch_id: input.bankBranchId,
        officer_id: input.officerId,
        follow_up_id: input.ownerId,
        receiver_id: input.receiverId ?? null,
        sales_policy: input.salesPolicy,
        supervision: input.supervision,
        supervision_agency: input.agency === "置业担保" || input.agency === "同策" ? input.agency : input.agency ? "其他" : null,
        supervision_agency_name: input.agency && input.agency !== "置业担保" && input.agency !== "同策" ? input.agency : null,
        appointment_time: order.appointmentTime ?? null,
      };
      return apply(await dispatchOrderRequest(order.id!, payload));
    },
    [orders, apply],
  );

  const signOrder = useCallback<OrderStore["signOrder"]>(
    async (key, input) => {
      const order = resolveOrder(orders, key);
      if (!order.loanMethod || !order.loanCount) {
        throw new Error("订单缺少贷款方式或套数，请先补充订单信息。");
      }
      const payload: ApiOrderSignConfirm = {
        sign_date: input.signDate,
        sign_time: input.signTime,
        sign_address: input.address,
        loan_method: input.loanMethod,
        loan_amount: toYuan(order.amount),
        loan_count: order.loanCount,
        customer_name: order.clientName,
        bank_branch_id: order.bankBranchId ?? null,
        officer_id: order.officerId ?? null,
        sales_policy: order.salesPolicy ?? null,
        supervision: input.supervision,
        supervision_agency: input.agency === "置业担保" || input.agency === "同策" ? input.agency : input.agency ? "其他" : null,
        supervision_agency_name: input.agency && input.agency !== "置业担保" && input.agency !== "同策" ? input.agency : null,
        has_cost: input.costIncurred,
        cost_amount: input.costIncurred ? String(input.costAmount ?? 0) : "0",
        cost_note: input.costIncurred ? input.costNote ?? null : null,
      };
      return apply(await signConfirmRequest(order.id!, payload));
    },
    [orders, apply],
  );

  const recordApproval = useCallback<OrderStore["recordApproval"]>(
    async (key, amount, condition, note, bank, date, passed) => {
      const order = resolveOrder(orders, key);
      const payload: ApiOrderApproval = {
        approval_date: date,
        approval_result: passed ? "approved" : "rejected",
        approval_bank_name: passed ? bank : null,
        approval_bank_short: passed ? (order.bankShort ?? bank) : null,
        approval_amount: passed ? toYuan(amount) : null,
        disbursement_condition: passed ? condition : null,
        approval_note: note || null,
      };
      return apply(await approvalRequest(order.id!, payload));
    },
    [orders, apply],
  );

  const recordDisbursement = useCallback<OrderStore["recordDisbursement"]>(
    async (key, amount, note, date) => {
      const order = resolveOrder(orders, key);
      const payload: ApiOrderDisbursement = {
        disbursement_date: date,
        disbursement_amount: toYuan(amount),
        disbursement_note: note || null,
      };
      return apply(await disbursementRequest(order.id!, payload));
    },
    [orders, apply],
  );

  const setBusinessConfirm = useCallback<OrderStore["setBusinessConfirm"]>(
    async (key, status, reason) => {
      const order = resolveOrder(orders, key);
      const payload: ApiOrderBusinessConfirm = { result: status, reason: reason ?? null };
      return apply(await businessConfirmRequest(order.id!, payload));
    },
    [orders, apply],
  );

  const addAppointment = useCallback<OrderStore["addAppointment"]>(
    async (input) => {
      const payload: ApiOrderCreate = {
        appointment_date: input.appointmentDate,
        appointment_time: input.appointmentTime,
        appointment_address: input.address,
        customer_name: input.clientName,
        customer_phone: input.clientPhone,
        customer_id_card: input.clientIdCard,
        marriage: input.clientMarriage,
        work_type: input.clientWork,
        special_note: input.remark || null,
        store_id: input.storeId ?? null,
        store_name: input.store || null,
        agent_id: input.agentId ?? null,
        agent_name: input.agentName ?? input.contactName ?? null,
        contact_name: input.contactName || input.sales,
        contact_phone: input.contactPhone,
        contract_amount: toYuan(input.contractAmount),
        loan_method: input.loanMethod,
        loan_amount: toYuan(input.amount),
        loan_count: input.loanCount,
        multi_child: input.multiChild,
        intention_bank_name: input.intentBank || null,
        intention_bank_short: input.intentBank || null,
        merchant_policy: null,
      };
      return apply(await createOrder(payload));
    },
    [apply],
  );

  return {
    orders,
    hydrated,
    error,
    getOrder,
    dispatchOrder,
    signOrder,
    recordApproval,
    recordDisbursement,
    setBusinessConfirm,
    addAppointment,
    refresh,
    refreshOrder,
  };
}
