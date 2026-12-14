/**
 * 新建报单选择器动作（032 §5.3/§5.18.1）：门店/经纪人/业务员/银行与快速新建。
 * 门店归属跟随销售人（后端 42243）；普通销售账号仅能加载本人门店。
 */
import type { components } from "../../../../types/api";
import type { LoginUser } from "../../../utils/auth";
import { errorMessage, isApiError, request } from "../../../utils/request";
import {
  createAgent,
  createStore,
  loadAgents,
  loadStores,
  type OptionItem,
} from "../../../utils/options";
import type { NewOrderForm } from "./helpers";

type MerchantStoreOption = components["schemas"]["MerchantStoreOption"];
type MerchantStoreResponse = components["schemas"]["MerchantStoreResponse"];

export interface OptionPage {
  data: {
    user: LoginUser | null;
    form: NewOrderForm;
    storeOptions: OptionItem[];
    agentOptions: OptionItem[];
    storesLoading: boolean;
    createStoreName: string;
    createStoreAddress: string;
    createAgentName: string;
    createAgentPhone: string;
  };
  setData(patch: Record<string, unknown>): void;
  patchForm(patch: Partial<NewOrderForm>): void;
}

// ---------- 选择器开关 ----------
export function openStorePicker(page: OptionPage): void {
  if (page.data.storesLoading) {
    return;
  }
  page.setData({ storePickerShow: true });
}

export function closeStorePicker(page: OptionPage): void {
  page.setData({ storePickerShow: false });
}

export function openAgentPicker(page: OptionPage): void {
  if (!page.data.form.store_id) {
    wx.showToast({ title: "先选门店", icon: "none" });
    return;
  }
  page.setData({ agentPickerShow: true });
}

export function closeAgentPicker(page: OptionPage): void {
  page.setData({ agentPickerShow: false });
}

export function openSalesPicker(page: OptionPage): void {
  page.setData({ salesPickerShow: true });
}

export function closeSalesPicker(page: OptionPage): void {
  page.setData({ salesPickerShow: false });
}

export function openBankPicker(page: OptionPage): void {
  page.setData({ bankPickerShow: true });
}

export function closeBankPicker(page: OptionPage): void {
  page.setData({ bankPickerShow: false });
}

export function selectBank(page: OptionPage, id: number, name: string): void {
  page.patchForm({ intention_bank_id: id, intention_bank_name: name });
  page.setData({ bankPickerShow: false });
}

// ---------- 门店 ----------
export async function selectStore(page: OptionPage, id: number, name: string, address = ""): Promise<void> {
  page.setData({ storePickerShow: false });
  page.patchForm({ store_id: id, store_name: name, agent_id: 0, agent_name: "" });
  page.setData({ "errors.store_id": "", "errors.agent_id": "" });
  const nextAddress = address || (await fetchStoreAddress(id));
  // 快速切换门店时，旧请求的回填不得覆盖新门店。
  if (page.data.form.store_id !== id) {
    return;
  }
  if (nextAddress && !page.data.form.appointment_address.trim()) {
    page.patchForm({ appointment_address: nextAddress });
  }
  await loadAgentsForStore(page, id);
}

/** 门店地址回填（012）：详情接口不可见时不阻断选店，签单地址仍可手填。 */
async function fetchStoreAddress(storeId: number): Promise<string> {
  try {
    const store = await request<MerchantStoreResponse>(`/merchant/stores/${storeId}`);
    return store.address || "";
  } catch (_error) {
    return "";
  }
}

export async function loadAgentsForStore(page: OptionPage, storeId: number): Promise<void> {
  try {
    const options = await loadAgents(storeId);
    if (page.data.form.store_id !== storeId) {
      return;
    }
    page.setData({ agentOptions: options });
  } catch (_error) {
    if (page.data.form.store_id !== storeId) {
      return;
    }
    page.setData({ agentOptions: [] });
    wx.showToast({ title: "经纪人加载失败", icon: "none" });
  }
}

export function selectAgent(page: OptionPage, id: number, name: string): void {
  page.patchForm({ agent_id: id, agent_name: name });
  page.setData({ agentPickerShow: false, "errors.agent_id": "" });
}

// ---------- 业务员 ----------
export async function selectSales(page: OptionPage, id: number, name: string): Promise<void> {
  if (!id || id === page.data.form.sales_id) {
    page.setData({ salesPickerShow: false });
    return;
  }
  page.patchForm({
    sales_id: id,
    sales_name: name,
    store_id: 0,
    store_name: "",
    agent_id: 0,
    agent_name: "",
    appointment_address: "",
  });
  page.setData({
    salesPickerShow: false,
    storeOptions: [],
    agentOptions: [],
    "errors.sales_id": "",
    "errors.store_id": "",
  });
  await loadStoresForSales(page, id);
}

export async function loadStoresForSales(page: OptionPage, salesId: number): Promise<void> {
  const user = page.data.user;
  page.setData({ storesLoading: true });
  try {
    if (user && salesId === user.id) {
      const options = await loadStores();
      if (page.data.form.sales_id !== salesId) {
        return;
      }
      page.setData({ storeOptions: options });
    } else {
      const rows = await request<MerchantStoreOption[]>("/merchant/stores/options?status=active");
      if (page.data.form.sales_id !== salesId) {
        return;
      }
      page.setData({
        storeOptions: rows
          .filter((row) => row.owner_id === salesId)
          .map((row) => ({ id: row.id, name: row.name })),
      });
    }
  } catch (error) {
    if (page.data.form.sales_id !== salesId) {
      return;
    }
    page.setData({ storeOptions: [] });
    wx.showToast({ title: errorMessage(error), icon: "none" });
  } finally {
    page.setData({ storesLoading: false });
  }
}

// ---------- 快速新建门店 ----------
export function openCreateStore(page: OptionPage): void {
  const user = page.data.user;
  if (user && page.data.form.sales_id !== user.id) {
    wx.showToast({ title: "只能为本人维护门店", icon: "none" });
    return;
  }
  page.setData({
    storePickerShow: false,
    createStoreShow: true,
    createStoreName: "",
    createStoreAddress: "",
    createStoreError: "",
  });
}

export function closeCreateStore(page: OptionPage): void {
  page.setData({ createStoreShow: false });
}

export function updateCreateStoreName(page: OptionPage, value: string): void {
  page.setData({ createStoreName: value, createStoreError: "" });
}

export function updateCreateStoreAddress(page: OptionPage, value: string): void {
  page.setData({ createStoreAddress: value });
}

export async function confirmCreateStore(page: OptionPage): Promise<void> {
  if (page.data.createStoreName.trim() && page.data.createStoreName.trim().length > 30) {
    page.setData({ createStoreError: "门店名称不能超过 30 个字" });
    return;
  }
  const name = page.data.createStoreName.trim();
  if (!name) {
    page.setData({ createStoreError: "请填写门店名称" });
    return;
  }
  page.setData({ creatingStore: true, createStoreError: "" });
  try {
    const option = await createStore({
      name,
      address: page.data.createStoreAddress.trim() || undefined,
    });
    page.setData({ createStoreShow: false, creatingStore: false });
    await selectStore(page, option.id, option.name, page.data.createStoreAddress.trim());
    wx.showToast({ title: "门店已新建", icon: "none" });
  } catch (error) {
    if (isApiError(error) && error.fieldErrors.name) {
      page.setData({ createStoreError: error.fieldErrors.name });
    } else {
      page.setData({ createStoreError: errorMessage(error) });
    }
    page.setData({ creatingStore: false });
  }
}

// ---------- 快速新建经纪人 ----------
export function openCreateAgent(page: OptionPage): void {
  if (!page.data.form.store_id) {
    wx.showToast({ title: "先选门店", icon: "none" });
    return;
  }
  page.setData({
    agentPickerShow: false,
    createAgentShow: true,
    createAgentName: "",
    createAgentPhone: "",
    createAgentError: "",
  });
}

export function closeCreateAgent(page: OptionPage): void {
  page.setData({ createAgentShow: false });
}

export function updateCreateAgentName(page: OptionPage, value: string): void {
  page.setData({ createAgentName: value, createAgentError: "" });
}

export function updateCreateAgentPhone(page: OptionPage, value: string): void {
  page.setData({ createAgentPhone: value });
}

export async function confirmCreateAgent(page: OptionPage): Promise<void> {
  const name = page.data.createAgentName.trim();
  if (name.length < 2 || name.length > 20) {
    page.setData({ createAgentError: "经纪人姓名需 2–20 个字" });
    return;
  }
  if (page.data.createAgentPhone.length > 20) {
    page.setData({ createAgentError: "电话不能超过 20 个字符" });
    return;
  }
  page.setData({ creatingAgent: true, createAgentError: "" });
  try {
    const option = await createAgent({
      storeId: page.data.form.store_id,
      name,
      phone: page.data.createAgentPhone.trim() || undefined,
    });
    page.setData({ createAgentShow: false, creatingAgent: false });
    selectAgent(page, option.id, option.name);
    wx.showToast({ title: "经纪人已新建", icon: "none" });
  } catch (error) {
    if (isApiError(error) && error.fieldErrors.name) {
      page.setData({ createAgentError: error.fieldErrors.name });
    } else {
      page.setData({ createAgentError: errorMessage(error) });
    }
    page.setData({ creatingAgent: false });
  }
}
