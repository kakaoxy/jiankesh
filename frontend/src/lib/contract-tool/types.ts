/** 合同工具纯逻辑类型：与 UI 无关，供生成、校验与状态推导共用。 */

export type TabId = "clause" | "supplement" | "payment" | "files";
export type TextTabId = Exclude<TabId, "files">;

export type Custodian = "seller" | "agency";
export type PropertyFee = "included" | "excluded";
export type Household = "yes" | "no";
export type Relocation = "relocate" | "not";
export type BuyerCount = "one" | "multiple";
export type ClauseSelection = "article09" | "article10";

export type PaymentForm = {
  mortgage: boolean | null;
  buyerLoan: boolean | null;
  deposit: string;
  downPayment: string;
  downPaymentTime: string;
  downPaymentTotal: string;
  secondPayment: string;
  secondPaymentTime: string;
  hasTail: boolean | null;
  tailAmount: string;
  tailRetained: boolean | null;
  custodian: Custodian | null;
  custodianCompany: string;
  handoverTimeWithTail: string;
  handoverTimeNoTail: string;
};

export type SupplementForm = {
  propertyFee: PropertyFee | null;
  household: Household | null;
  relocation: Relocation | null;
  householdMoveOutDate: string;
  buyerCount: BuyerCount | null;
};

export type ClauseForm = { selected: ClauseSelection | null };

export type DocSegment = { t: string; m: boolean };
export type DocBlock = { cls: "doc-p" | "doc-h"; segs: DocSegment[] };
export type DocResult = { blocks: DocBlock[]; count: number };

export type ModuleResult = { ok: true; blocks: DocBlock[]; count: number } | { ok: false };

export type ValidationErrors = Record<string, string>;

export type ResultsState = {
  payment: ModuleResult | null;
  supplement: ModuleResult | null;
  clause: ModuleResult | null;
};

export type ErrorsState = {
  payment: ValidationErrors;
  supplement: ValidationErrors;
  clause: ValidationErrors;
};

export type SnapshotsState = {
  payment: string | null;
  supplement: string | null;
  clause: string | null;
};
