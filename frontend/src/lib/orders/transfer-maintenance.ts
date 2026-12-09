// 026 过户资料维护：读数据 → 卡片视图模型的唯一适配层。
//
// 设计约束：
// - 纯函数，不依赖 React/DOM，便于单测。
// - 数据来源唯一：`OrderResponse.transfer_maintenance`（未创建维护行也返回三组空态）；
//   本地只保留「未保存的日期草稿」，用于编辑态状态重算与 dirty 判定。
// - 状态规则与设计稿 JS 一致：`done = 日期 && 该组至少一份材料`；
//   `partial = 日期或材料只其一`；`none = 都空`；计数 = done 组数。

import { todayISO } from "../date.ts";
import type {
  MaintenanceState,
  OrderAttachment,
  TransferGroupKey,
  TransferMaintenance,
  TransferMaintenanceGroup,
} from "./types.ts";

export type TransferSlotDefinition = {
  category: string;
  /** 空态 tile 上显示的资料名（设计稿逐字）。 */
  label: string;
  /** 无障碍标签用的完整资料名。 */
  ariaLabel: string;
};

export type TransferGroupDefinition = {
  key: TransferGroupKey;
  name: string;
  subtitle: string;
  dateLabel: string;
  slots: readonly TransferSlotDefinition[];
};

/** 三组的固定顺序、文案与资料位（设计稿 Disbursement.dc.html 548–680 行）。 */
export const TRANSFER_MAINTENANCE_GROUPS: readonly TransferGroupDefinition[] = [
  {
    key: "transfer",
    name: "过户信息",
    subtitle: "过户日期与收件收据",
    dateLabel: "过户日期",
    slots: [{ category: "receipt", label: "收件收据", ariaLabel: "收件收据" }],
  },
  {
    key: "certificate",
    name: "新产证信息",
    subtitle: "出产证日期与产证材料",
    dateLabel: "出产证日期",
    slots: [
      { category: "new_property", label: "产证", ariaLabel: "产证" },
      { category: "property_survey", label: "产调", ariaLabel: "产调" },
      { category: "mortgage_certificate", label: "抵押证", ariaLabel: "抵押证" },
    ],
  },
  {
    key: "release",
    name: "撤押信息",
    subtitle: "撤押日期与产调",
    dateLabel: "撤押日期",
    slots: [
      { category: "release_property_survey", label: "产调", ariaLabel: "撤押产调" },
    ],
  },
];

export type TransferDateDrafts = Record<TransferGroupKey, string>;

export type TransferMaintenanceView = TransferMaintenance;

function groupDefinition(key: TransferGroupKey): TransferGroupDefinition {
  const definition = TRANSFER_MAINTENANCE_GROUPS.find((item) => item.key === key);
  if (!definition) throw new Error(`未知的过户资料分组：${key}`);
  return definition;
}

export function maintenanceState(
  date: string,
  files: readonly (OrderAttachment | undefined)[],
): MaintenanceState {
  const hasDate = Boolean(date);
  const hasFiles = files.some(Boolean);
  if (hasDate && hasFiles) return "done";
  if (hasDate || hasFiles) return "partial";
  return "none";
}

/** 服务端快照中的单组（未创建维护行时仍是三组空态，不会缺失）。 */
export function serverGroup(
  server: TransferMaintenance | undefined,
  key: TransferGroupKey,
): TransferMaintenanceGroup | undefined {
  return server?.groups.find((group) => group.key === key);
}

export function initialTransferDates(
  server: TransferMaintenance | undefined,
): TransferDateDrafts {
  const dates = {} as TransferDateDrafts;
  for (const definition of TRANSFER_MAINTENANCE_GROUPS) {
    dates[definition.key] = serverGroup(server, definition.key)?.date ?? "";
  }
  return dates;
}

/**
 * 由服务端快照 + 本地未保存日期草稿派生卡片视图（026 §4.2/§4.3）。
 * 文件位、保存时间与维护人一律以服务端为准；草稿只影响该组日期、编辑态状态与计数。
 */
export function buildTransferMaintenance(
  server: TransferMaintenance | undefined,
  drafts: Partial<TransferDateDrafts> = {},
): TransferMaintenanceView {
  const groups: TransferMaintenanceGroup[] = TRANSFER_MAINTENANCE_GROUPS.map((definition) => {
    const snapshot = serverGroup(server, definition.key);
    const date = drafts[definition.key] ?? snapshot?.date ?? "";
    const slots: TransferMaintenanceGroup["slots"] = {};
    for (const slot of definition.slots) {
      const attachment = snapshot?.slots[slot.category];
      if (attachment) slots[slot.category] = attachment;
    }
    return {
      key: definition.key,
      name: definition.name,
      state: maintenanceState(
        date,
        definition.slots.map((slot) => slots[slot.category]),
      ),
      date,
      savedAt: snapshot?.savedAt ?? "",
      savedByName: snapshot?.savedByName ?? "",
      slots,
    };
  });
  return {
    maintainedCount: groups.filter((group) => group.state === "done").length,
    groups,
  };
}

export function findViewGroup(
  view: TransferMaintenanceView,
  key: TransferGroupKey,
): TransferMaintenanceGroup {
  const group = view.groups.find((item) => item.key === key);
  if (!group) throw new Error(`视图缺少过户资料分组：${key}`);
  return group;
}

export function transferGroupName(key: TransferGroupKey): string {
  return groupDefinition(key).name;
}

/** 日期边界（026 §6）：2000-01-01 ≤ d ≤ 今天（Asia/Shanghai）。 */
export function transferDateError(date: string): string | null {
  if (!date) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "日期格式不正确";
  if (date < "2000-01-01" || date > todayISO()) return "日期需在 2000-01-01 至今天之间";
  return null;
}

/** 保存接口的 `date`：空字符串按契约传 null（清空）。 */
export function toSaveDate(date: string): string | null {
  return date || null;
}

/** 保存回执时间展示：`MM-DD HH:mm`（Asia/Shanghai）。 */
export function formatSavedAt(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const part = (type: "month" | "day" | "hour" | "minute") =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}
