"use client";

import { Field, Input, Textarea } from "@/components/custom/form-controls";
import { InfoGrid, OrderPanel, SectionTitle } from "@/components/custom/orders/order-ui";
import { formatMoney } from "@/lib/orders/presentation";
import type { FieldErrors, FormState } from "@/components/custom/orders/sign-confirm-panels";
import { cn } from "@/lib/utils";

export function SignConfirmCostPanel({
  form,
  errors,
  patch,
  clearError,
  editable,
}: {
  form: FormState;
  errors: FieldErrors;
  patch: (next: Partial<FormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
  editable?: boolean;
}) {
  return (
    <OrderPanel>
      <div className="flex flex-col gap-4">
        <SectionTitle index={5} title="成本" hint="成本归集" />
        {!editable ? (
          <InfoGrid
            columns={3}
            items={[
              { label: "是否有支出", value: form.costIncurred ? "有支出" : "无支出" },
              { label: "成本金额", value: form.costIncurred ? `${formatMoney(form.costAmount ? Number(form.costAmount) : 0)} 元` : "0 元" },
              { label: "成本备注", value: form.costIncurred ? form.costNote || "—" : "—", full: true },
            ]}
          />
        ) : (
          <>
            <p className="text-[9px] leading-[1.6] text-muted-foreground">
              成本单笔计入财务订单「其他成本」，不参与返点计算，负数表示补贴或冲减。
            </p>
            <div className="inline-flex w-full max-w-[280px] rounded-[7px] bg-[#f7f4f1] p-0.5" role="tablist" aria-label="是否有支出">
              {[
                { value: true, label: "有支出" },
                { value: false, label: "无支出" },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="tab"
                  aria-selected={form.costIncurred === item.value}
                  onClick={() => {
                    patch({ costIncurred: item.value });
                    clearError("cost");
                  }}
                  className={cn(
                    "h-8 flex-1 rounded-[6px] text-[10px]",
                    form.costIncurred === item.value
                      ? "border border-primary-border bg-card font-semibold text-primary-text"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {form.costIncurred ? (
              <>
                <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
                  <Field label="成本金额" htmlFor="sign-cost" required error={errors.cost}>
                    <div className="flex items-stretch">
                      <Input
                        id="sign-cost"
                        type="number"
                        step={0.01}
                        value={form.costAmount}
                        onChange={(event) => {
                          patch({ costAmount: event.target.value });
                          clearError("cost");
                        }}
                        className="rounded-r-none"
                        aria-invalid={Boolean(errors.cost)}
                      />
                      <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-3 text-[11px] text-muted-foreground">
                        元
                      </span>
                    </div>
                  </Field>
                  <div className="flex items-end pb-2 text-[9.5px] leading-[1.5] text-muted-foreground">
                    成本计入“其他成本 · 单笔归集”，审批通过后进入财务订单；可填负数表示补贴或冲减，不能为 0。
                  </div>
                </div>
                <Field label="成本备注" htmlFor="sign-cost-note" description={`最多 200 字 · ${form.costNote.length}/200`}>
                  <Textarea
                    id="sign-cost-note"
                    maxLength={200}
                    rows={2}
                    value={form.costNote}
                    onChange={(event) => patch({ costNote: event.target.value })}
                    placeholder="列明成本构成，便于财务核对"
                  />
                </Field>
              </>
            ) : (
              <div className="rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[10px] leading-[1.5] text-muted-foreground">
                选择“无支出”后成本金额记为 0，提交前检查会提示确认；如需补录请在审批前联系跟单主管。
              </div>
            )}
          </>
        )}
      </div>
    </OrderPanel>
  );
}
