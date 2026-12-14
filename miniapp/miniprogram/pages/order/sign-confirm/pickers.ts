/** 签单确认页选择器动作（门店/经纪人/机构/信贷员）。 */
import type { OptionItem } from "../../../utils/options";
import {
  loadAgents,
  loadBranches,
  loadLoanOfficers,
  loadStores,
} from "../../../utils/options";
import type { SignPageContext } from "./page-context";
import { schedulePolicyResolve } from "./policy-actions";

export function openStorePicker(page: SignPageContext): void {
  page.setData({ storePicker: true });
  loadStores()
    .then((stores) =>
      page.setData({ stores: mergeSelected(stores, page.data.form.storeId, page.data.form.storeName) }),
    )
    .catch(() => undefined);
}

export function closeStorePicker(page: SignPageContext): void {
  page.setData({ storePicker: false });
}

export function selectStore(
  page: SignPageContext,
  event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>,
): void {
  const { id, name } = event.detail;
  const changed = id !== page.data.form.storeId;
  page.setData(
    {
      storePicker: false,
      form: changed
        ? { ...page.data.form, storeId: id, storeName: name, agentId: 0, agentName: "" }
        : { ...page.data.form, storeId: id, storeName: name },
      errors: { ...page.data.errors, store_id: "" },
    },
    () => {
      if (!changed) {
        return;
      }
      loadAgents(id)
        .then((agents) => page.setData({ agents }))
        .catch(() => page.setData({ agents: [] }));
    },
  );
}

export function openAgentPicker(page: SignPageContext): void {
  page.setData({ agentPicker: true });
  loadAgents(page.data.form.storeId)
    .then((agents) =>
      page.setData({ agents: mergeSelected(agents, page.data.form.agentId, page.data.form.agentName) }),
    )
    .catch(() => undefined);
}

export function closeAgentPicker(page: SignPageContext): void {
  page.setData({ agentPicker: false });
}

export function selectAgent(
  page: SignPageContext,
  event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>,
): void {
  page.setData({
    agentPicker: false,
    form: { ...page.data.form, agentId: event.detail.id, agentName: event.detail.name },
    errors: { ...page.data.errors, agent_id: "" },
  });
}

export function openBranchPicker(page: SignPageContext): void {
  page.setData({ branchPicker: true });
  loadBranches()
    .then((branches) =>
      page.setData({
        branches: mergeSelected(branches, page.data.form.bankBranchId, page.data.form.bankName),
      }),
    )
    .catch(() => undefined);
}

export function closeBranchPicker(page: SignPageContext): void {
  page.setData({ branchPicker: false });
}

export function selectBranch(
  page: SignPageContext,
  event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>,
): void {
  const { id, name } = event.detail;
  const changed = id !== page.data.form.bankBranchId;
  page.setData(
    {
      branchPicker: false,
      form: changed
        ? {
            ...page.data.form,
            bankBranchId: id,
            bankName: name,
            officerId: 0,
            officerName: "",
            officerPhone: "",
          }
        : { ...page.data.form, bankBranchId: id, bankName: name },
      errors: { ...page.data.errors, bank_branch_id: "", officer_id: "" },
    },
    () => {
      if (!changed) {
        return;
      }
      loadLoanOfficers(id)
        .then((officers) => page.setData({ officers }))
        .catch(() => page.setData({ officers: [] }));
      schedulePolicyResolve(page);
    },
  );
  if (!changed) {
    schedulePolicyResolve(page);
  }
}

export function openOfficerPicker(page: SignPageContext): void {
  page.setData({ officerPicker: true });
  loadLoanOfficers(page.data.form.bankBranchId)
    .then((officers) =>
      page.setData({
        officers: mergeSelected(
          officers,
          page.data.form.officerId,
          page.data.form.officerName,
          page.data.form.officerPhone,
        ),
      }),
    )
    .catch(() => undefined);
}

export function closeOfficerPicker(page: SignPageContext): void {
  page.setData({ officerPicker: false });
}

export function selectOfficer(
  page: SignPageContext,
  event: WechatMiniprogram.CustomEvent<{ id: number; name: string; item: OptionItem }>,
): void {
  const item = event.detail.item;
  page.setData({
    officerPicker: false,
    form: {
      ...page.data.form,
      officerId: event.detail.id,
      officerName: event.detail.name,
      officerPhone: item && item.sub ? item.sub : "",
    },
    errors: { ...page.data.errors, officer_id: "" },
  });
}

/** 当前订单已选的机构/经纪人/信贷员不在候选列表时补一行，避免选择行显示空。 */
export function mergeSelected(
  options: OptionItem[],
  id: number,
  name: string,
  sub?: string,
): OptionItem[] {
  if (!id || !name) {
    return options;
  }
  if (options.some((item) => item.id === id)) {
    return options;
  }
  const head: OptionItem = { id, name, sub: sub || "" };
  return [head].concat(options);
}
