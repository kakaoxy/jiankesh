import { createPaymentForm, createSupplementForm } from "./state.ts";
import type { PaymentForm, SupplementForm } from "./types.ts";

/** 测试假数据（仅覆盖 059 验收 P-01 ~ P-04、S-01、S-02）。 */
export function paymentWith(overrides: Partial<PaymentForm> = {}): PaymentForm {
  return { ...createPaymentForm(), ...overrides };
}

export function p01Form(): PaymentForm {
  return paymentWith({
    mortgage: true,
    buyerLoan: true,
    deposit: "5",
    downPayment: "200",
    downPaymentTotal: "300",
    secondPayment: "80",
    hasTail: true,
    tailAmount: "15",
    tailRetained: true,
    custodian: "seller",
  });
}

export function p02Form(): PaymentForm {
  return paymentWith({
    mortgage: false,
    buyerLoan: false,
    deposit: "3",
    downPayment: "150",
    downPaymentTotal: "200",
    secondPayment: "60",
    hasTail: false,
  });
}

export function p03Form(): PaymentForm {
  return { ...p01Form(), tailRetained: false, custodian: null };
}

export function p04Form(): PaymentForm {
  return { ...p01Form(), custodian: "agency", custodianCompany: "某某地产" };
}

export function supplementWith(overrides: Partial<SupplementForm> = {}): SupplementForm {
  return { ...createSupplementForm(), ...overrides };
}

export function s01Form(): SupplementForm {
  return supplementWith({ propertyFee: "included", household: "yes", relocation: "relocate", buyerCount: "multiple" });
}

export function s02Form(): SupplementForm {
  return supplementWith({ propertyFee: "excluded", household: "no", relocation: "not", buyerCount: "one" });
}

export function textOf(blocks: { segs: { t: string }[] }[]): string[] {
  return blocks.map((b) => b.segs.map((s) => s.t).join(""));
}
