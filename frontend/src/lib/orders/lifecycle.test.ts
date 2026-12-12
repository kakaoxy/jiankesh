import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canPerform,
  hasPendingReassignment,
  isReadOnly,
  orderPhase,
  phaseLabel,
  type OrderAction,
} from "./lifecycle.ts";
import {
  canStartSubmission,
  fieldErrorsFor,
  initialSubmissionState,
  messageForError,
  submissionError,
  submissionReducer,
} from "./submission.ts";
import type { Order } from "./types.ts";

function makeOrder(overrides: Partial<Order>): Order {
  return {
    key: "JK20261200001",
    clientName: "测试客户",
    clientPhone: "13800000000",
    clientIdCard: "110101199001010000",
    store: "测试门店",
    sales: "测试销售",
    owner: "测试跟单",
    stage: "approval",
    approvalResult: "pending",
    businessConfirm: "pending",
    contractAmount: 100,
    amount: 80,
    supervision: "不监管",
    updatedAt: "12-05 10:00",
    createdAt: "12-01 10:00",
    createdOn: "2026-12-01",
    timeline: [],
    reassignments: [],
    ...overrides,
  };
}

test("阶段归一：stage + approval_result + business_confirm 映射为互斥阶段", () => {
  assert.equal(orderPhase(makeOrder({ stage: "dispatch" })), "dispatch");
  assert.equal(orderPhase(makeOrder({ stage: "sign" })), "sign");
  assert.equal(orderPhase(makeOrder({ stage: "approval", approvalResult: "pending" })), "approval_pending");
  assert.equal(
    orderPhase(makeOrder({ stage: "approval", approvalResult: "rejected", businessConfirm: "pending" })),
    "approval_rejected",
  );
  assert.equal(
    orderPhase(makeOrder({ stage: "approval", approvalResult: "rejected", businessConfirm: "confirmed" })),
    "rejected_confirmed",
  );
  assert.equal(
    orderPhase(makeOrder({ stage: "approval", approvalResult: "rejected", businessConfirm: "rejected" })),
    "rejected_biz_rejected",
  );
  assert.equal(
    orderPhase(makeOrder({ stage: "approval", approvalResult: "approved", businessConfirm: "pending" })),
    "approved_pending_confirm",
  );
  assert.equal(
    orderPhase(makeOrder({ stage: "approval", approvalResult: "approved", businessConfirm: "confirmed" })),
    "approved_confirmed",
  );
  assert.equal(
    orderPhase(makeOrder({ stage: "approval", approvalResult: "approved", businessConfirm: "rejected" })),
    "approved_rejected",
  );
  assert.equal(orderPhase(makeOrder({ stage: "disbursed", approvalResult: "approved", businessConfirm: "confirmed" })), "disbursed");
  assert.equal(orderPhase(makeOrder({ stage: "done", approvalResult: "approved", businessConfirm: "confirmed" })), "done");
  assert.equal(orderPhase(makeOrder({ stage: "cancelled" })), "cancelled");
});

test("阶段文案：驳回态不得显示审批通过，未通过单按业务确认子状态展示", () => {
  assert.equal(phaseLabel(makeOrder({ stage: "approval", approvalResult: "pending" })), "待登记审批");
  assert.equal(
    phaseLabel(makeOrder({ stage: "approval", approvalResult: "rejected", businessConfirm: "pending" })),
    "审批未通过 · 待确认",
  );
  assert.equal(
    phaseLabel(makeOrder({ stage: "approval", approvalResult: "rejected", businessConfirm: "confirmed" })),
    "审批未通过 · 已确认",
    "已确认的未通过单不得仍显示纯「审批驳回」",
  );
  assert.equal(
    phaseLabel(makeOrder({ stage: "approval", approvalResult: "rejected", businessConfirm: "rejected" })),
    "审批未通过 · 已驳回",
  );
  assert.equal(
    phaseLabel(makeOrder({ stage: "approval", approvalResult: "approved", businessConfirm: "pending" })),
    "待业务确认",
  );
  assert.equal(
    phaseLabel(makeOrder({ stage: "approval", approvalResult: "approved", businessConfirm: "confirmed" })),
    "待放款",
  );
});

test("动作准入：派单/签单/审批/业务确认/放款互斥", () => {
  const dispatch = makeOrder({ stage: "dispatch", approvalResult: "pending" });
  assert.equal(canPerform(dispatch, "dispatch"), true);
  assert.equal(canPerform(dispatch, "sign"), false);
  assert.equal(canPerform(dispatch, "cancel"), true);
  assert.equal(canPerform(dispatch, "upload_attachment"), true);

  const sign = makeOrder({ stage: "sign", approvalResult: "pending" });
  assert.equal(canPerform(sign, "sign"), true);
  assert.equal(canPerform(sign, "dispatch"), false);

  const pending = makeOrder({ stage: "approval", approvalResult: "pending" });
  assert.equal(canPerform(pending, "register_approval"), true);
  assert.equal(canPerform(pending, "disburse"), false);
  assert.equal(canPerform(pending, "cancel"), false);
  assert.equal(canPerform(pending, "upload_attachment"), true);

  const rejected = makeOrder({ stage: "approval", approvalResult: "rejected" });
  assert.equal(canPerform(rejected, "register_approval"), true, "驳回后允许重新登记为通过");
  assert.equal(canPerform(rejected, "business_confirm"), true, "未通过单同样进入业务确认");
  assert.equal(canPerform(rejected, "disburse"), false);

  const rejectedConfirmed = makeOrder({
    stage: "approval",
    approvalResult: "rejected",
    businessConfirm: "confirmed",
  });
  assert.equal(canPerform(rejectedConfirmed, "business_confirm"), false, "已确认的未通过单不可重复确认");
  assert.equal(canPerform(rejectedConfirmed, "register_approval"), true, "已确认的未通过单仍可重新登记审批");

  const rejectedDisbursed = makeOrder({
    stage: "disbursed",
    approvalResult: "rejected",
    businessConfirm: "pending",
  });
  assert.equal(canPerform(rejectedDisbursed, "business_confirm"), true, "放款后仍允许补业务确认（含未通过单）");

  const approved = makeOrder({ stage: "approval", approvalResult: "approved" });
  assert.equal(canPerform(approved, "register_approval"), false);
  assert.equal(canPerform(approved, "business_confirm"), true);
  assert.equal(canPerform(approved, "disburse"), true);
  assert.equal(canPerform(approved, "request_reassignment"), true);

  const confirmed = makeOrder({
    stage: "approval",
    approvalResult: "approved",
    businessConfirm: "confirmed",
  });
  assert.equal(canPerform(confirmed, "business_confirm"), false);
  assert.equal(canPerform(confirmed, "upload_attachment"), true);
  assert.equal(canPerform(makeOrder({ stage: "done", businessConfirm: "confirmed" }), "upload_attachment"), false);
  assert.equal(canPerform(confirmed, "disburse"), true);
});

test("动作准入：待审批改派阻止放款，完结必须已放款且业务已确认", () => {
  const pendingReassign = makeOrder({
    stage: "approval",
    approvalResult: "approved",
    reassignments: [
      {
        id: 1,
        status: "pending",
        fromBranchName: "A",
        toBranchName: "B",
        toOfficerName: "C",
        reason: "测试",
        requestedByName: "D",
      },
    ],
  });
  assert.equal(hasPendingReassignment(pendingReassign), true);
  assert.equal(canPerform(pendingReassign, "disburse"), false);
  assert.equal(canPerform(pendingReassign, "review_reassignment"), true);
  assert.equal(canPerform(pendingReassign, "request_reassignment"), false);

  const disbursed = makeOrder({
    stage: "disbursed",
    approvalResult: "approved",
    businessConfirm: "confirmed",
  });
  assert.equal(canPerform(disbursed, "complete"), true);
  assert.equal(
    canPerform(makeOrder({ stage: "disbursed", approvalResult: "approved", businessConfirm: "pending" }), "complete"),
    false,
  );
});

test("只读判定：无可写动作的终态/审批后页面必须只读", () => {
  assert.equal(isReadOnly(makeOrder({ stage: "dispatch" })), false);
  assert.equal(isReadOnly(makeOrder({ stage: "done", businessConfirm: "confirmed" })), true);
  assert.equal(isReadOnly(makeOrder({ stage: "cancelled" })), true);
  assert.equal(
    isReadOnly(makeOrder({ stage: "disbursed", approvalResult: "approved", businessConfirm: "pending" })),
    false,
    "放款后仍允许补业务确认",
  );
});

test("提交状态机：提交中拒绝再次提交，成功/失败只能从提交中进入", () => {
  const idle = initialSubmissionState;
  assert.equal(canStartSubmission(idle), true);

  const submitting = submissionReducer(idle, { type: "submit" });
  assert.equal(submitting.status, "submitting");
  assert.equal(submissionReducer(submitting, { type: "submit" }), submitting, "双击必须被吞掉");
  assert.equal(canStartSubmission(submitting), false);

  const success = submissionReducer(submitting, { type: "succeed" });
  assert.equal(success.status, "success");
  assert.equal(submissionError(success), null);
  assert.equal(canStartSubmission(success), true, "成功后允许重新编辑");

  const failed = submissionReducer(submitting, { type: "fail", message: "网络错误" });
  assert.equal(failed.status, "error");
  assert.equal(submissionError(failed), "网络错误");

  assert.equal(submissionReducer(idle, { type: "succeed" }).status, "idle");
  assert.equal(submissionReducer(success, { type: "reset" }).status, "idle");
});

test("错误解析：只读 ApiError.fieldErrors，忽略非法结构", () => {
  const error = Object.assign(new Error("客户姓名不能为空"), {
    fieldErrors: { customer_name: "客户姓名不能为空" },
  });
  assert.equal(messageForError(error), "客户姓名不能为空");
  assert.deepEqual(fieldErrorsFor(error), { customer_name: "客户姓名不能为空" });
  assert.equal(fieldErrorsFor({ fieldErrors: "oops" }), undefined);
  assert.equal(messageForError("boom"), "提交失败，请稍后重试。");
});

test("动作集合完整性：未知动作返回 false", () => {
  const order = makeOrder({ stage: "approval" });
  assert.equal(canPerform(order, "unknown" as OrderAction), false);
});
