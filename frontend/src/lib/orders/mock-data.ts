// T# 演示订单数据：后端订单 API 未实现。全部为脱敏假数据，禁止替换为真实客户 PII。
import { ACTIVE_ORDERS } from "./mock-seeds-active";
import { CLOSED_ORDERS } from "./mock-seeds-closed";
import type { Order } from "./types";

export const MOCK_ORDERS: Order[] = [...ACTIVE_ORDERS, ...CLOSED_ORDERS];

export function findMockOrder(raw: string): Order | undefined {
  const decoded = decodeURIComponent(raw);
  return MOCK_ORDERS.find(
    (order) => order.key === decoded || order.orderNo === decoded || order.appointmentNo === decoded,
  );
}
