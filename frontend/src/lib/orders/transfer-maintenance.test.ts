import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildTransferMaintenance,
  effectiveTransferDate,
  findViewGroup,
  formatSavedAt,
  isTransferGroupDirty,
  maintenanceState,
  serverGroup,
  toSaveDate,
  transferDateError,
  type TransferDateDrafts,
} from "./transfer-maintenance.ts";
import type { OrderAttachment, TransferMaintenance } from "./types.ts";

// 026 §4.2：测试数据为虚构客户与材料，禁止真实 PII（C2）。

function attachment(id: number): OrderAttachment {
  return {
    id,
    stage: "disbursed",
    category: "receipt",
    fileName: `收件收据-${id}.jpg`,
    contentType: "image/jpeg",
    sizeBytes: 1024,
    downloadUrl: `/api/v1/orders/1/attachments/${id}`,
  };
}

function serverSnapshot(overrides: {
  transferDate?: string | null;
  certDate?: string | null;
  slots?: TransferMaintenance["groups"][number]["slots"];
}): TransferMaintenance {
  return {
    maintainedCount: 0,
    groups: [
      {
        key: "transfer",
        name: "过户信息",
        state: "none",
        date: overrides.transferDate ?? "",
        savedAt: "",
        savedByName: "",
        slots: overrides.slots ?? { receipt: undefined },
      },
      {
        key: "certificate",
        name: "新产证信息",
        state: "none",
        date: overrides.certDate ?? "",
        savedAt: "",
        savedByName: "",
        slots: { new_property: undefined, property_survey: undefined, mortgage_certificate: undefined },
      },
      {
        key: "release",
        name: "撤押信息",
        state: "none",
        date: "",
        savedAt: "",
        savedByName: "",
        slots: { release_property_survey: undefined },
      },
    ],
  };
}

test("状态三档：日期 + 至少一份材料 = done；只其一 = partial；全空 = none", () => {
  assert.equal(maintenanceState("2026-12-05", [attachment(1)]), "done");
  assert.equal(maintenanceState("2026-12-05", [undefined]), "partial");
  assert.equal(maintenanceState("", [attachment(1)]), "partial");
  assert.equal(maintenanceState("", [undefined]), "none");
  // 组 2 不要求三个位都传（026 §4.2 / Q5=A）
  assert.equal(maintenanceState("2026-12-05", [attachment(1), undefined, undefined]), "done");
});

test("未编辑的组永远取服务端值，不会被挂载时的旧快照当成草稿（H1）", () => {
  const server = serverSnapshot({ transferDate: "2026-12-09" });
  const drafts: TransferDateDrafts = {};

  assert.equal(effectiveTransferDate(server, "transfer", drafts), "2026-12-09");
  assert.equal(isTransferGroupDirty(server, "transfer", drafts), false);
  // 服务端刷新（他人保存）后，无草稿 => 展示与 dirty 都跟随新值
  const refreshed = serverSnapshot({ transferDate: "2026-12-10" });
  assert.equal(effectiveTransferDate(refreshed, "transfer", drafts), "2026-12-10");
  assert.equal(isTransferGroupDirty(refreshed, "transfer", drafts), false);
});

test("草稿只影响被编辑的组：日期清空是有效草稿，其它组仍取服务端", () => {
  const server = serverSnapshot({ transferDate: "2026-12-09", certDate: "2026-12-08" });
  const drafts: TransferDateDrafts = { transfer: "" };

  assert.equal(effectiveTransferDate(server, "transfer", drafts), "");
  assert.equal(isTransferGroupDirty(server, "transfer", drafts), true);
  assert.equal(effectiveTransferDate(server, "certificate", drafts), "2026-12-08");
  assert.equal(isTransferGroupDirty(server, "certificate", drafts), false);
});

test("草稿与服务端同值不算未保存修改", () => {
  const server = serverSnapshot({ transferDate: "2026-12-09" });
  assert.equal(isTransferGroupDirty(server, "transfer", { transfer: "2026-12-09" }), false);
});

test("视图派生：草稿参与编辑态计数，文件与保存人取服务端", () => {
  const server = serverSnapshot({ slots: { receipt: attachment(7) } });
  server.groups[0].savedAt = "12-09 08:54";
  server.groups[0].savedByName = "测试跟单";

  const none = buildTransferMaintenance(server);
  assert.equal(none.maintainedCount, 0);
  assert.equal(findViewGroup(none, "transfer").state, "partial");
  assert.equal(findViewGroup(none, "transfer").savedByName, "测试跟单");

  const drafted = buildTransferMaintenance(server, { transfer: "2026-12-09" });
  assert.equal(drafted.maintainedCount, 1);
  assert.equal(findViewGroup(drafted, "transfer").state, "done");
  assert.equal(findViewGroup(drafted, "certificate").state, "none");
});

test("日期边界：2000-01-01 ≤ d ≤ 今天（Asia/Shanghai）", () => {
  assert.equal(transferDateError(""), null);
  assert.equal(transferDateError("2026-12-05"), null);
  assert.equal(transferDateError("1999-12-31"), "日期需在 2000-01-01 至今天之间");
  assert.equal(transferDateError("2000-01-01"), null);
  assert.equal(transferDateError("2999-01-01"), "日期需在 2000-01-01 至今天之间");
  assert.equal(transferDateError("2026/12/05"), "日期格式不正确");
  assert.equal(transferDateError("2026-12-5"), "日期格式不正确");
});

test("保存载荷：空串按契约传 null（清空），其余原样", () => {
  assert.equal(toSaveDate(""), null);
  assert.equal(toSaveDate("2026-12-05"), "2026-12-05");
});

test("最近维护/上传时间统一按 Asia/Shanghai 格式化为 MM-DD HH:mm", () => {
  assert.equal(formatSavedAt(""), "");
  assert.equal(formatSavedAt("2026-12-09T08:54:18+08:00"), "12-09 08:54");
  // 同一时刻用 UTC 表达也必须落在上海时间（+08:00），不随浏览器时区漂移
  assert.equal(formatSavedAt("2026-12-09T00:54:18Z"), "12-09 08:54");
  assert.equal(formatSavedAt("not-a-date"), "not-a-date");
});

test("服务端快照缺组时返回 undefined，视图仍补齐三组空态", () => {
  assert.equal(serverGroup(undefined, "transfer"), undefined);
  const view = buildTransferMaintenance(undefined);
  assert.equal(view.maintainedCount, 0);
  assert.deepEqual(
    view.groups.map((group) => group.key),
    ["transfer", "certificate", "release"],
  );
});
