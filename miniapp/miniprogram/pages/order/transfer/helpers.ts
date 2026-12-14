/**
 * 过户文件（032 §5.6 / TransferMaterials.dc.html）纯函数：维护快照 → 三组视图。
 * 组状态（done/partial/none）一律取后端返回快照，前端不自算（026 口径）。
 */
import type { components } from "../../../../types/api";
import { formatDate } from "../../../utils/format";
import type { Attachment, AttachmentCategory } from "../../../utils/attachments";
import type { Order } from "../../../utils/order";

export type TransferGroupKey = "transfer" | "certificate" | "release";
export type MaintenanceState = "done" | "partial" | "none";

export interface TransferSlotView {
  key: string;
  category: AttachmentCategory;
  label: string;
  attachment: Attachment | null;
  meta: string;
  uploading: boolean;
  error: string;
}

export interface TransferGroupView {
  key: TransferGroupKey;
  no: number;
  title: string;
  state: MaintenanceState;
  stateText: string;
  stateTone: "green" | "amber" | "grey";
  date: string;
  dateDisplay: string;
  hasDate: boolean;
  savedAt: string;
  error: string;
  slots: TransferSlotView[];
}

interface GroupSpec {
  key: TransferGroupKey;
  no: number;
  title: string;
  dateLabel: string;
  slots: { category: AttachmentCategory; label: string }[];
}

export const GROUP_SPECS: GroupSpec[] = [
  {
    key: "transfer",
    no: 1,
    title: "过户 · 收件收据",
    dateLabel: "过户日期",
    slots: [{ category: "receipt", label: "收件收据" }],
  },
  {
    key: "certificate",
    no: 2,
    title: "新房本要三份",
    dateLabel: "新房本日期",
    slots: [
      { category: "new_property", label: "产证" },
      { category: "property_survey", label: "产调" },
      { category: "mortgage_certificate", label: "抵押证" },
    ],
  },
  {
    key: "release",
    no: 3,
    title: "注销抵押",
    dateLabel: "注销日期",
    slots: [{ category: "release_property_survey", label: "撤押产调" }],
  },
];

export function groupTitle(key: TransferGroupKey): string {
  const spec = GROUP_SPECS.find((item) => item.key === key);
  return spec ? spec.title : key;
}

export function slotKey(group: string, category: string): string {
  return `${group}-${category}`;
}

function fileMeta(attachment: Attachment | null): string {
  if (!attachment) {
    return "";
  }
  const name = attachment.original_name || "";
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toUpperCase() : "文件";
  return `${ext} · ${formatDate(attachment.uploaded_at)} 上传 · 单资料位`;
}

function stateView(state: MaintenanceState): { text: string; tone: "green" | "amber" | "grey" } {
  if (state === "done") {
    return { text: "已完成", tone: "green" };
  }
  if (state === "partial") {
    return { text: "待补齐", tone: "amber" };
  }
  return { text: "未开始", tone: "grey" };
}

export type TransferSnapshot = components["schemas"]["TransferMaintenanceResponse"];

export function buildGroups(snapshot: TransferSnapshot | null | undefined): TransferGroupView[] {
  const byKey: Record<string, components["schemas"]["TransferMaintenanceGroup"]> = {};
  (snapshot?.groups || []).forEach((group) => {
    byKey[group.key] = group;
  });
  return GROUP_SPECS.map((spec) => {
    const group = byKey[spec.key];
    const state: MaintenanceState = group ? group.state : "none";
    const tone = stateView(state);
    return {
      key: spec.key,
      no: spec.no,
      title: spec.title,
      state,
      stateText: tone.text,
      stateTone: tone.tone,
      date: group?.date || "",
      dateDisplay: group?.date || "",
      hasDate: Boolean(group?.date),
      savedAt: group?.saved_at || "",
      error: "",
      slots: spec.slots.map((slot) => ({
        key: slotKey(spec.key, slot.category),
        category: slot.category,
        label: slot.label,
        attachment: group?.slots ? group.slots[slot.category] || null : null,
        meta: fileMeta(group?.slots ? group.slots[slot.category] || null : null),
        uploading: false,
        error: "",
      })),
    };
  });
}

export function maintainedCount(snapshot: TransferSnapshot | null | undefined): number {
  return snapshot ? snapshot.maintained_count : 0;
}

export function progressPercent(count: number): number {
  return Math.max(0, Math.min(100, Math.round((count / 3) * 100)));
}

export function canEnterTransfer(order: Order): boolean {
  if (order.stage === "done" || order.stage === "cancelled") {
    return true;
  }
  if (order.stage === "disbursed") {
    return true;
  }
  return order.stage === "approval" && order.approval_result === "approved";
}
