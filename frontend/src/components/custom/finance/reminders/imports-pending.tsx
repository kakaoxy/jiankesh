import Link from "next/link";
import {
  ArrowRight,
  Ban,
  FileSpreadsheet,
  Info,
  ReceiptText,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";

import {
  FINANCE_CARD_CLASS,
  FinanceFooterNote,
  FinancePageHeader,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import { cn } from "@/lib/utils";

const SECONDARY_LINK_CLASS =
  "inline-flex h-10 items-center justify-center gap-[7px] whitespace-nowrap rounded-[6px] border border-input bg-card px-4 text-[14px] font-semibold text-foreground transition-colors hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus [&_svg]:size-4";

const PRIMARY_LINK_CLASS =
  "inline-flex h-10 items-center justify-center gap-[7px] whitespace-nowrap rounded-[6px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus [&_svg]:size-4";

/** D3：本期不做回款导入，只保留路由与说明，不提供模板/上传/演示入账。 */
const NOT_IN_SCOPE = [
  { label: "模板下载", description: "不提供银行对账模板或示例文件" },
  { label: "上传解析", description: "不提供 Excel 上传、解析与校验" },
  { label: "自动匹配", description: "不自动匹配订单与应收结算项" },
  { label: "批次确认", description: "不生成导入批次、不确认入账" },
  { label: "异常清单", description: "不提供导入异常与错误报告" },
];

const OPEN_QUESTIONS = [
  "真实银行对账表格的列名与表头结构",
  "金额、日期与空值格式",
  "匹配唯一性与辅助校验规则",
  "部分到账的处理口径",
];

export function ImportsPending() {
  return (
    <div className="flex flex-col gap-5">
      <FinancePageHeader
        eyebrow="财务与绩效 · 银行回款"
        title="回款导入"
        badge="暂未开放"
        description="按真实银行对账表格为准；当前暂无相关功能，本期不开放。"
        actions={
          <Link href="/finance/bank-settlements" className={SECONDARY_LINK_CLASS}>
            返回银行结算
          </Link>
        }
      />

      <div className="grid grid-cols-1 items-start gap-4 min-[1101px]:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section
            className={cn(FINANCE_CARD_CLASS, "px-6 py-6")}
            aria-labelledby="imports-status-title"
          >
            <div className="flex flex-wrap items-start gap-3">
              <span
                aria-hidden="true"
                className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-pill-amber text-pill-amber-ink [&_svg]:size-5"
              >
                <Ban />
              </span>
              <div className="min-w-0 flex-1 basis-[320px]">
                <h2
                  id="imports-status-title"
                  className="m-0 text-[18px] leading-7 font-bold text-foreground"
                >
                  回款导入暂未开放
                </h2>
                <p className="mt-1 mb-0 text-[13px] leading-5 text-muted-foreground">
                  银行回款导入以真实银行对账表格为准；在列名、表头、金额/日期格式、匹配唯一性与部分到账处理确认前，不提供模板下载、上传解析与入账功能，避免以假模板造成错误对账。
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-[8px] border border-border bg-surface-raised px-4 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-[13px] leading-[18px] font-semibold text-foreground">
                  本期不做
                </h3>
                <FinancePill tone="amber">待真实银行对账表格确认后开发</FinancePill>
              </div>
              <ul className="mt-3 mb-0 grid list-none grid-cols-1 gap-x-5 gap-y-2.5 p-0 min-[721px]:grid-cols-2">
                {NOT_IN_SCOPE.map((item) => (
                  <li key={item.label} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-[1px] grid size-5 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground"
                    >
                      <X className="size-3" />
                    </span>
                    <div className="min-w-0">
                      <b className="block text-[13px] leading-[18px] font-semibold text-foreground">
                        {item.label}
                      </b>
                      <span className="block text-[12px] leading-[18px] text-muted-foreground">
                        {item.description}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section
            className={cn(FINANCE_CARD_CLASS, "px-6 py-5")}
            aria-labelledby="imports-single-title"
          >
            <div className="flex flex-wrap items-start gap-3">
              <span
                aria-hidden="true"
                className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-primary-soft text-primary-text [&_svg]:size-5"
              >
                <ReceiptText />
              </span>
              <div className="min-w-0 flex-1 basis-[320px]">
                <h2
                  id="imports-single-title"
                  className="m-0 text-[16px] leading-6 font-bold text-foreground"
                >
                  单笔回款请在财务订单详情登记
                </h2>
                <p className="mt-1 mb-0 text-[13px] leading-5 text-muted-foreground">
                  本期仅支持在财务订单详情内，对未结的应收结算项单笔登记回款：按结算项整项结清，登记成功后自动归集到银行结算页，并参与到期提醒重算。
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link href="/finance/orders" className={PRIMARY_LINK_CLASS}>
                    前往财务订单
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <FinanceFooterNote>
            本期不开放回款导入（模板下载、上传解析、自动匹配、批次确认、异常清单）；单笔回款请在财务订单详情登记，登记记录自动归集到银行结算页。到期提醒中的银行应收操作统一前往财务订单详情登记。
          </FinanceFooterNote>
        </div>

        <aside
          className={cn(FINANCE_CARD_CLASS, "flex min-w-0 flex-col px-5 py-5")}
          aria-labelledby="imports-pending-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="imports-pending-title"
              className="m-0 flex items-center gap-2 text-[16px] leading-6 font-bold text-foreground"
            >
              <ShieldAlert aria-hidden="true" className="size-4 shrink-0" />
              开放前待确认
            </h2>
            <FinancePill tone="grey">暂未开放</FinancePill>
          </div>
          <p className="mt-1.5 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            回款导入需以真实银行对账表格为准，以下口径确认后再设计模板与匹配规则：
          </p>
          <ul className="mt-3 mb-0 flex list-none flex-col gap-2 p-0">
            {OPEN_QUESTIONS.map((question) => (
              <li
                key={question}
                className="flex items-start gap-2 text-[13px] leading-[18px] text-foreground"
              >
                <span
                  aria-hidden="true"
                  className="mt-[7px] size-[5px] shrink-0 rounded-full bg-muted-foreground"
                />
                {question}
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-[8px] border border-border bg-surface-raised px-3 py-3">
            <div className="flex items-start gap-2 text-[12px] leading-[18px] text-muted-foreground">
              <FileSpreadsheet aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>本页不提供上传控件、模板下载或演示入账，也不接收银行对账文件。</span>
            </div>
            <div className="mt-2 flex items-start gap-2 text-[12px] leading-[18px] text-muted-foreground">
              <Upload aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>单笔到账在财务订单详情登记；批量导入待口径确认后另行开发。</span>
            </div>
          </div>
          <p className="mt-4 mb-0 flex items-start gap-2 text-[12px] leading-[18px] text-muted-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>更多说明见「银行结算」页到账记录；已有到账记录不受影响。</span>
          </p>
        </aside>
      </div>
    </div>
  );
}
