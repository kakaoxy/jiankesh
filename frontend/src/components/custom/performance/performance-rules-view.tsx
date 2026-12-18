"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { ErrorState } from "@/components/custom/empty-state";
import { FinancePill, FinanceSelect } from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import { ApiError } from "@/lib/api-client";
import {
  fetchPerformanceRules,
  savePerformanceManager,
  savePerformanceRule,
  type PerformanceRules,
} from "@/lib/api/performance";

import {
  blankRuleDraft,
  buildRulePayload,
  draftFromRule,
  PerformanceRuleEditor,
  type RuleDraft,
  type RuleDraftErrors,
} from "./performance-rule-editor";
import { pillTone } from "./performance-shared";
import { CardSub, CardTitle, DataCard } from "./performance-ui";

const SUMMARY_LABELS: Record<string, string> = {
  version: "生效版本",
  sales_tiers: "销售点数阶梯",
  follower: "跟单佣金",
  receptionist: "接待人定额 / 跟单扣款",
  manager: "管理佣金",
  base: "销售点数基数",
  settle: "结算触发",
};

const DRAFT_FIELD_ERROR_KEYS: Partial<Record<keyof RuleDraft, string>> = {
  effectiveMonth: "effective_month",
  followerThreshold: "follower_threshold_amount",
  followerFixed: "follower_fixed_amount",
  followerOverRate: "follower_over_rate",
  receptionistCost: "receptionist_amount",
  managerRate: "manager_rate",
};

function messageOf(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : "网络异常，请稍后重试。";
}

export function PerformanceRulesView({ onDataChanged }: { onDataChanged: () => void }) {
  const { toast } = useToast();
  const [rules, setRules] = React.useState<PerformanceRules | null>(null);
  const [selectedMonth, setSelectedMonth] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [retryNonce, setRetryNonce] = React.useState(0);
  const [draft, setDraft] = React.useState<RuleDraft | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<RuleDraftErrors>({});
  const [editorError, setEditorError] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [savingManager, setSavingManager] = React.useState(false);
  const [openingEditor, setOpeningEditor] = React.useState(false);
  const [monthSwitching, setMonthSwitching] = React.useState(false);
  // 编辑器内「生效签单月」切换/打开/关闭的请求序号：迟到响应不得覆盖当前草稿。
  const editorSeqRef = React.useRef(0);

  React.useEffect(() => {
    let cancelled = false;
    // 筛选或重试开启新一轮请求，先进入加载态并清掉旧错误。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchPerformanceRules(selectedMonth)
      .then((next) => {
        if (cancelled) return;
        setRules(next);
        if (next.selected_month !== selectedMonth) setSelectedMonth(next.selected_month);
      })
      .catch((caught) => {
        if (!cancelled) setError(messageOf(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMonth, retryNonce]);

  async function changeViewMonth(value: string) {
    editorSeqRef.current += 1;
    setMonthSwitching(false);
    setDraft(null);
    setFieldErrors({});
    setEditorError("");
    setSelectedMonth(value);
  }

  function closeEditor() {
    editorSeqRef.current += 1;
    setMonthSwitching(false);
    setDraft(null);
    setFieldErrors({});
    setEditorError("");
  }

  async function openEditor() {
    if (!rules || openingEditor || loading || error) return;
    const editable = rules.editable_months;
    if (editable.length === 0) return;
    const target =
      selectedMonth && editable.includes(selectedMonth) ? selectedMonth : editable[0];
    editorSeqRef.current += 1;
    const seq = editorSeqRef.current;
    setOpeningEditor(true);
    setMonthSwitching(false);
    try {
      if (rules.is_empty) {
        setDraft(blankRuleDraft(target));
      } else {
        const targetRules = await fetchPerformanceRules(target);
        if (seq !== editorSeqRef.current) return;
        const base = targetRules.rule;
        setDraft(
          base
            ? draftFromRule(
                base,
                target,
                base.effective_month === target ? base.updated_at : null,
              )
            : blankRuleDraft(target),
        );
      }
      setFieldErrors({});
      setEditorError("");
    } catch (caught) {
      toast({ title: "无法打开规则编辑", description: messageOf(caught), variant: "error" });
    } finally {
      setOpeningEditor(false);
    }
  }

  function changeDraftField(field: keyof RuleDraft, value: string) {
    setFieldErrors((current) => {
      const next = { ...current };
      const errorKey = DRAFT_FIELD_ERROR_KEYS[field];
      if (errorKey) delete next[errorKey];
      return next;
    });
    setEditorError("");
    setDraft((current) => (current ? { ...current, [field]: value } : current));
  }

  function changeTier(index: number, field: "upTo" | "rate", value: string) {
    setFieldErrors((current) => {
      const next = { ...current };
      delete next.sales_tiers;
      delete next.rate;
      delete next.up_to_amount;
      return next;
    });
    setEditorError("");
    setDraft((current) =>
      current
        ? {
            ...current,
            tiers: current.tiers.map((tier, tierIndex) =>
              tierIndex === index ? { ...tier, [field]: value } : tier,
            ),
          }
        : current,
    );
  }

  async function handleEffectiveMonthChange(value: string) {
    if (!draft || saving || monthSwitching || value === draft.effectiveMonth) return;
    const previousDraft = draft;
    const seq = ++editorSeqRef.current;
    setMonthSwitching(true);
    setFieldErrors({});
    setEditorError("");
    // 切换期间锁定输入/保存；失败时整体恢复切换前的月份与草稿，不留下“新月 + 旧草稿”。
    setDraft({ ...previousDraft, effectiveMonth: value, expectedUpdatedAt: null });
    if (!rules || rules.is_empty) {
      setMonthSwitching(false);
      return;
    }
    try {
      const targetRules = await fetchPerformanceRules(value);
      if (seq !== editorSeqRef.current) return;
      const base = targetRules.rule;
      setDraft(
        base
          ? draftFromRule(
              base,
              value,
              base.effective_month === value ? base.updated_at : null,
            )
          : blankRuleDraft(value),
      );
    } catch (caught) {
      if (seq !== editorSeqRef.current) return;
      setDraft(previousDraft);
      setEditorError(messageOf(caught));
    } finally {
      if (seq === editorSeqRef.current) setMonthSwitching(false);
    }
  }

  async function handleSaveRule() {
    if (!draft || saving || monthSwitching || loading || error) return;
    const { payload, errors } = buildRulePayload(draft);
    if (!payload || Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setEditorError(Object.values(errors)[0] ?? "请核对输入后再保存");
      return;
    }
    setSaving(true);
    setEditorError("");
    try {
      const next = await savePerformanceRule(draft.effectiveMonth, payload);
      editorSeqRef.current += 1;
      setMonthSwitching(false);
      setRules(next);
      setSelectedMonth(next.selected_month);
      setDraft(null);
      setFieldErrors({});
      toast({
        title: `已保存规则版本 ${next.rule?.version_label ?? ""}`,
        description: `自 ${next.rule?.effective_month_label ?? ""} 签单月起生效；历史规则不变。`,
      });
      onDataChanged();
    } catch (caught) {
      if (caught instanceof ApiError) {
        setEditorError(caught.message);
        setFieldErrors(caught.fieldErrors ?? {});
      } else {
        setEditorError("网络异常，请稍后重试。");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleManagerChange(value: string) {
    if (!rules?.selected_month || savingManager || loading || error || monthSwitching) return;
    const managerId = value === "" ? null : Number(value);
    if (managerId !== null && (!Number.isInteger(managerId) || managerId <= 0)) return;
    setSavingManager(true);
    try {
      const next = await savePerformanceManager(rules.selected_month, {
        manager_user_id: managerId,
        expected_updated_at: rules.manager.updated_at,
      });
      setRules(next);
      if (next.selected_month !== selectedMonth) setSelectedMonth(next.selected_month);
      toast({
        title: managerId === null ? "已清除管理人" : "已更新管理人",
        description: "仅影响之后尚未发生结算的签单月。",
      });
      onDataChanged();
    } catch (caught) {
      toast({ title: "管理人保存失败", description: messageOf(caught), variant: "error" });
      setRetryNonce((value) => value + 1);
    } finally {
      setSavingManager(false);
    }
  }

  if (error && !rules) {
    return (
      <div className="rounded-[12px] border border-border bg-card shadow-subtle">
        <ErrorState
          title="规则与口径加载失败"
          description={error}
          onRetry={() => setRetryNonce((value) => value + 1)}
        />
      </div>
    );
  }
  if (!rules) {
    return (
      <div className="grid min-h-[260px] place-items-center rounded-[12px] border border-border bg-card text-[13px] text-muted-foreground shadow-subtle">
        正在加载规则与口径…
      </div>
    );
  }

  const manager = rules.manager;
  const managerOptions = [
    { value: "", label: "未配置" },
    ...manager.options,
    ...(manager.current_id !== null &&
    !manager.options.some((item) => item.value === String(manager.current_id))
      ? [{ value: String(manager.current_id), label: manager.current_name }]
      : []),
  ];
  const editableOptions = rules.editable_months.map((month) => ({
    value: month,
    label: rules.month_options.find((item) => item.value === month)?.label ?? month,
  }));
  const hasEditable = rules.editable_months.length > 0;
  const selectedLabel =
    rules.month_options.find((item) => item.value === rules.selected_month)?.label ?? "—";
  const managerRateText = (rules.rule?.manager_rate ?? "—")
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
  // 切月失败时 rules 仍是旧月数据：下拉与内容一起显示旧月，重试仍按 selectedMonth 目标重取。
  const viewMonthValue = error
    ? (rules.selected_month ?? "")
    : (selectedMonth ?? rules.selected_month ?? "");
  const editorNode = draft ? (
    <PerformanceRuleEditor
      draft={draft}
      monthOptions={editableOptions}
      saving={saving}
      monthSwitching={monthSwitching}
      error={editorError}
      fieldErrors={fieldErrors}
      onFieldChange={changeDraftField}
      onTierChange={changeTier}
      onEffectiveMonthChange={(value) => void handleEffectiveMonthChange(value)}
      onSave={() => void handleSaveRule()}
      onCancel={closeEditor}
    />
  ) : null;
  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-3 py-2 text-[12px] leading-[18px] text-primary-text"
        >
          <span className="min-w-0 flex-1">规则与口径加载失败：{error}</span>
          <button
            type="button"
            className="rounded-[4px] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary-focus"
            onClick={() => setRetryNonce((value) => value + 1)}
          >
            重试
          </button>
        </div>
      ) : null}
      {loading ? (
        <p role="status" className="m-0 text-[12px] leading-[18px] text-muted-foreground">
          正在加载规则与口径…
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">
          规则与管理人按签单月生效，已发生结算的签单月自动锁定；销售阶梯档位固定 4 行，可填写 0–4 档有效值。
        </p>
        <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
          查看签单月
          <FinanceSelect
            value={viewMonthValue}
            onChange={(value) => void changeViewMonth(value)}
            options={rules.month_options}
            ariaLabel="选择要查看的签单月规则"
            className="w-[160px]"
            disabled={
              loading ||
              rules.month_options.length === 0 ||
              Boolean(draft) ||
              openingEditor ||
              savingManager ||
              monthSwitching
            }
          />
        </label>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 min-[1181px]:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.75fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <DataCard padded>
            {rules.is_empty ? (
              draft ? (
                editorNode
              ) : (
                <div className="text-center">
                  <CardTitle>还没有核算规则</CardTitle>
                  <CardSub>
                    首次保存的规则生效签单月就是核算起点，早于该月不回填；管理佣金按签单月单独配置、不受销售阶梯档数影响。
                  </CardSub>
                  <div className="mt-4">
                    <ActionButton
                      onClick={() => void openEditor()}
                      disabled={
                        !hasEditable ||
                        Boolean(draft) ||
                        openingEditor ||
                        loading ||
                        Boolean(error)
                      }
                    >
                      {openingEditor ? "正在打开…" : "设置核算规则"}
                    </ActionButton>
                  </div>
                  {!hasEditable ? (
                    <p className="mt-2 mb-0 text-[12px] text-muted-foreground">
                      当前没有有签单订单的可配置签单月。
                    </p>
                  ) : null}
                </div>
              )
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle
                      small={
                        rules.rule
                          ? `${rules.rule.version_label} · 生效自 ${rules.rule.effective_month_label}`
                          : "未配置规则"
                      }
                    >
                      当前适用的核算规则
                    </CardTitle>
                    <CardSub>
                      点数按<b>签单月</b>签约商贷累计定档；回款批只决定能不能进入待结算，不改变点数。
                    </CardSub>
                  </div>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void openEditor()}
                    disabled={
                      !hasEditable ||
                      Boolean(draft) ||
                      openingEditor ||
                      loading ||
                      Boolean(error)
                    }
                  >
                    {openingEditor ? "正在打开…" : "调整未结算月规则"}
                  </ActionButton>
                </div>
                {rules.rule ? (
                  <div className="mt-3">
                    {rules.rule.summary_rows.map((row) => (
                      <div
                        key={row.value}
                        className="flex justify-between gap-5 border-b border-divider-soft py-2 text-[13px] leading-[19px] last:border-b-0"
                      >
                        <span className="shrink-0 text-muted-foreground">
                          {SUMMARY_LABELS[row.value] ?? row.value}
                        </span>
                        <b className="text-right font-semibold text-foreground">{row.label}</b>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 mb-0 text-[13px] text-muted-foreground">
                    当前查看的签单月没有适用的规则版本。
                  </p>
                )}
                {editorNode}
                {!hasEditable && !draft ? (
                  <p className="mt-3 mb-0 text-[12px] leading-[18px] text-muted-foreground">
                    当前没有尚未结算的可编辑签单月，只能查看规则。
                  </p>
                ) : null}
              </>
            )}
          </DataCard>


          <DataCard padded>
            <CardTitle>规则版本</CardTitle>
            {rules.versions.length === 0 ? (
              <p className="mt-3 mb-0 text-[13px] text-muted-foreground">还没有规则版本。</p>
            ) : (
              <div className="mt-2.5">
                {rules.versions.map((version) => (
                  <div
                    key={version.version_label}
                    className="flex items-start justify-between gap-3 border-b border-divider-soft py-3 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <p className="m-0 text-[13px] leading-[19px]">
                        <b className="font-mono font-semibold">{version.version_label}</b>{" "}
                        <span className="ml-1 inline-flex h-5 items-center rounded-[4px] bg-surface px-[6px] text-[12px] text-muted-foreground">
                          生效自 {version.effective_month_label}
                        </span>
                      </p>
                      <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">
                        {version.summary}
                      </p>
                    </div>
                    <FinancePill tone={pillTone(version.status_tone)}>
                      <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
                      {version.status_label}
                    </FinancePill>
                  </div>
                ))}
              </div>
            )}
          </DataCard>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <DataCard className="flex flex-col gap-3 px-5 py-[18px]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[12px] text-muted-foreground">当前管理人</div>
                <div className="mt-1 text-[20px] leading-7 font-semibold">
                  {manager.current_name}
                </div>
              </div>
              <FinancePill tone={pillTone(manager.status_tone)}>
                <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
                {manager.status_label}
              </FinancePill>
            </div>
            <CardSub>
              同一时期只有一名管理人，从跟单人中选。管理佣金按全公司当月签单金额 × 万
              {managerRateText}计，不按个人点数。
            </CardSub>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] leading-[17px] font-semibold text-muted-foreground">
                调整管理人
              </span>
              <FinanceSelect
                value={manager.current_id === null ? "" : String(manager.current_id)}
                onChange={(value) => void handleManagerChange(value)}
                options={managerOptions}
                ariaLabel={`调整 ${selectedLabel} 管理人`}
                disabled={
                  manager.locked ||
                  savingManager ||
                  loading ||
                  Boolean(error) ||
                  monthSwitching
                }
              />
            </label>
            <p className="m-0 text-[12px] leading-[17px] text-muted-foreground">{manager.hint}</p>
          </DataCard>

          <DataCard padded>
            <CardTitle>口径速览</CardTitle>
            <div className="mt-2">
              {[
                ["归属", "签单日期所在自然月"],
                ["定档", "当月有效签单商贷合计 · 全额跳档"],
                ["结算", "对公积分已结清且业务确认已解锁的订单按单汇总结算"],
                ["调整", "取消使当月降档 → 已结订单回调"],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="flex justify-between gap-4 border-b border-divider-soft py-2 text-[13px] leading-[19px] last:border-b-0"
                >
                  <span className="shrink-0 text-muted-foreground">{label}</span>
                  <b className="text-right font-semibold">{value}</b>
                </div>
              ))}
            </div>
          </DataCard>
        </div>
      </div>
    </div>
  );
}
