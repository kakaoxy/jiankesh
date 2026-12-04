/**
 * 数据范围中文文案唯一来源。
 * 工作台壳层与用户列表/抽屉必须引用同一份常量，避免同一指标两套口径（AGENTS.md C3）。
 */
export const DATA_SCOPE_LABELS: Record<string, string> = {
  all: "全量数据",
  all_orders: "全部订单",
  finance: "财务数据 + 必要订单",
  department: "本部门及下属",
  self_store: "仅本人订单及维护门店",
  self: "仅本人",
};

export function dataScopeLabel(scope: string): string {
  return DATA_SCOPE_LABELS[scope] ?? scope;
}
