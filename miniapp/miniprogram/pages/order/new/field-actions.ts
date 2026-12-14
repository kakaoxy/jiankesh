/** 新建报单表单字段事件（032 §5.3）：只做事件 → 表单补丁，校验/组装在 helpers.ts。 */
import type {
  LoanCount,
  LoanMethod,
  Marriage,
  NewOrderForm,
  Supervision,
  SupervisionAgency,
  WorkType,
} from "./helpers";

export interface FieldPage {
  data: {
    form: NewOrderForm;
  };
  setData(patch: Record<string, unknown>): void;
  patchForm(patch: Partial<NewOrderForm>): void;
  refreshDerived(): void;
}

export function updateField(page: FieldPage, field: keyof NewOrderForm, value: string): void {
  page.setData({ [`form.${field}`]: value, [`errors.${field}`]: "" });
  page.refreshDerived();
}

export function changeDate(page: FieldPage, value: string): void {
  page.patchForm({ appointment_date: value });
  page.setData({ "errors.appointment_date": "" });
}

export function changeTime(page: FieldPage, value: string): void {
  page.patchForm({ appointment_time: value });
  page.setData({ "errors.appointment_time": "" });
}

export function changeLoanMethod(page: FieldPage, value: LoanMethod): void {
  if (!value || value === page.data.form.loan_method) {
    return;
  }
  const patch: Partial<NewOrderForm> = { loan_method: value };
  if (value === "公积金") {
    patch.commercial_amount = "";
  }
  if (value === "商贷") {
    patch.fund_amount = "";
  }
  page.patchForm(patch);
  page.setData({
    "errors.loan_method": "",
    "errors.commercial_amount": "",
    "errors.fund_amount": "",
  });
}

export function changeLoanCount(page: FieldPage, value: LoanCount): void {
  page.patchForm({ loan_count: value });
}

export function changeMultiChild(page: FieldPage, value: string): void {
  page.patchForm({ multi_child: value === "1" });
}

export function changeMarriage(page: FieldPage, value: Marriage): void {
  page.patchForm({ marriage: value });
}

export function changeWork(page: FieldPage, value: WorkType): void {
  page.patchForm({ work_type: value });
}

export function changeSupervision(page: FieldPage, value: Supervision): void {
  const patch: Partial<NewOrderForm> = { supervision: value };
  if (value !== "纯监管" && value !== "带押过户") {
    patch.supervision_agency = "";
    patch.supervision_agency_name = "";
  }
  page.patchForm(patch);
  page.setData({ "errors.supervision_agency": "" });
}

export function changeAgency(page: FieldPage, value: SupervisionAgency): void {
  const patch: Partial<NewOrderForm> = { supervision_agency: value };
  if (value !== "其他") {
    patch.supervision_agency_name = "";
  }
  page.patchForm(patch);
}

export function changeMerchantStage(page: FieldPage, value: string): void {
  page.patchForm({ merchant_stage: value === "1" });
}

export function changeMerchantSpecial(page: FieldPage, value: string): void {
  page.patchForm({ merchant_special: value === "1" });
}

export function changeMerchantAdjust(page: FieldPage, value: "increase" | "decrease"): void {
  page.patchForm({ merchant_adjust_direction: value });
}
