import { AGENCIES } from "@/lib/orders/options";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import { resolveSplitAmounts } from "@/lib/orders/presentation";
import type { LoanMethod, Order, Supervision } from "@/lib/orders/types";

export type FieldErrors = Partial<
  Record<
    | "org"
    | "officer"
    | "owner"
    | "agency"
    | "supervision"
    | "appointmentDate"
    | "appointmentTime"
    | "address"
    | "sales"
    | "loanMethod"
    | "commercialAmount"
    | "fundAmount",
    string
  >
>;

/** 表单错误键 → 控件 id；本地校验按错误对象键顺序取首错，服务端 422 按此顺序取首错。 */
export const FIELD_FOCUS: Record<keyof FieldErrors, string> = {
  appointmentDate: "dispatch-appointment-date",
  appointmentTime: "dispatch-appointment-time",
  address: "dispatch-address",
  sales: "dispatch-sales",
  // 签单机构是卡片选择器，无独立可聚焦控件，错误时回退聚焦机构区的信贷员控件。
  org: "dispatch-officer",
  officer: "dispatch-officer",
  owner: "dispatch-owner",
  commercialAmount: "dispatch-commercial",
  fundAmount: "dispatch-fund",
  supervision: "dispatch-supervision",
  agency: "dispatch-agency",
  loanMethod: "dispatch-loan-method",
};

export const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));

export type DispatchBranch = {
  id: string;
  bankId: number;
  shortName: string;
  branch: string;
  fullName: string;
  region: string;
  pubRate: string | null;
  priRate: string | null;
  status: string;
  bankStatus: string;
  officers: { id: string; name: string; phone: string; status: string }[];
};

export type DispatchUnassignedBank = {
  id: number;
  name: string;
  shortName: string;
};

export type AssignDraft = {
  owner: string;
  receiverId: number | null;
  supervision: Supervision;
  agency: string;
  agencyName: string;
};

export type AppointmentDraft = {
  date: string;
  time: string;
  address: string;
  salesId: number;
};

export type LoanDraft = {
  loanMethod: LoanMethod | "";
  commercialAmount: string;
  fundAmount: string;
};

export function initialLoan(order: Order): LoanDraft {
  const split = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  return {
    loanMethod: order.loanMethod ?? "",
    commercialAmount: split.commercial === undefined ? "" : String(split.commercial),
    fundAmount: split.fund === undefined ? "" : String(split.fund),
  };
}

export function initialAssign(
  order: Order,
  owners: { id: number; name: string }[],
  currentUserName: string,
): AssignDraft {
  const savedAgency = order.agency ?? "";
  const known = (AGENCIES as readonly string[]).includes(savedAgency);
  const owner =
    order.owner && owners.some((item) => item.name === order.owner)
      ? order.owner
      : owners.some((item) => item.name === currentUserName)
        ? currentUserName
        : (owners[0]?.name ?? "");
  return {
    owner,
    receiverId: order.receiverId ?? null,
    supervision: order.supervision ?? "暂不确定",
    agency: known || !savedAgency ? savedAgency : "其他",
    agencyName: known ? "" : savedAgency,
  };
}
