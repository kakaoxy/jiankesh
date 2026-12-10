import { toYuan } from "./money.ts";
import type { LoanCount, LoanMethod, Order, Supervision } from "./types.ts";
import type { ApiOrderSignConfirm } from "./api.ts";
import type { SignFormState, SignPolicyForm } from "./sign-form.ts";

/**
 * 组装签单确认请求。
 *
 * 门店/经纪人/销售人只在相对订单发生变化时提交：
 * - 后端对非空 agent_id 会无条件重新校验，未变的停用经纪人会被拒绝；
 * - 门店变化时后端会清空经纪人，因此需要把重新选择的经纪人一并带上。
 */
export function buildSignConfirmPayload({
  order,
  form,
  bankBranchId,
  officerId,
  policyForm,
  salesPolicy,
  contractValue,
  loanValue,
  commercialValue,
  fundValue,
  isCombo,
  needsAgency,
}: {
  order: Order;
  form: SignFormState;
  bankBranchId: number | null;
  officerId: number | null;
  policyForm: SignPolicyForm;
  salesPolicy: string | null;
  contractValue: number;
  loanValue: number;
  commercialValue: number;
  fundValue: number;
  isCombo: boolean;
  needsAgency: boolean;
}): ApiOrderSignConfirm {
  const storeChanged = form.storeId !== (order.storeId ?? 0);
  const agentChanged = form.agentId !== (order.agentId ?? 0);
  const salesChanged = form.salesId !== (order.salesId ?? 0);
  // 纯公积金没有商贷金额，政策基数按 0，阶段/特别政策不参与（后端同样强制）。
  const fundOnly = form.loanMethod === "公积金";
  return {
    order_no: form.orderNo.trim().toUpperCase() || null,
    sign_date: form.signDate,
    sign_address: form.address.trim(),
    property_address: form.propertyAddress.trim(),
    contract_amount: toYuan(contractValue),
    // validate() 已保证贷款方式/套数/监管情况必选。
    loan_method: form.loanMethod as LoanMethod,
    loan_amount: toYuan(loanValue),
    commercial_loan_amount: isCombo ? toYuan(commercialValue) : null,
    fund_loan_amount: isCombo ? toYuan(fundValue) : null,
    loan_count: form.loanCount as LoanCount,
    multi_child: form.multiChild,
    customer_name: form.clientName.trim(),
    customer_phone: form.clientPhone.trim() || null,
    customer_id_card: form.clientIdCard.trim().toUpperCase() || null,
    marriage: form.marriage || null,
    work_type: form.work || null,
    special_note: form.specialNote.trim() || null,
    store_id: storeChanged && form.storeId ? form.storeId : null,
    agent_id: storeChanged ? form.agentId || null : agentChanged && form.agentId ? form.agentId : null,
    sales_id: salesChanged && form.salesId ? form.salesId : null,
    bank_branch_id: bankBranchId,
    officer_id: officerId,
    sales_policy_side: policyForm.side,
    sales_pub_subsidy: !fundOnly && policyForm.side === "pub" && policyForm.pubSubsidy,
    sales_stage_applied: !fundOnly && policyForm.stageApplied,
    sales_special_applied: !fundOnly && policyForm.specialApplied,
    sales_policy: salesPolicy,
    supervision: form.supervision as Supervision,
    supervision_agency: needsAgency
      ? form.agency === "其他机构"
        ? "其他"
        : (form.agency as "置业担保" | "同策")
      : null,
    supervision_agency_name:
      needsAgency && form.agency === "其他机构" ? form.otherAgency.trim() : null,
    has_cost: form.costIncurred,
    cost_amount: form.costIncurred ? form.costAmount : "0",
    cost_note: form.costIncurred ? form.costNote || null : null,
  };
}
