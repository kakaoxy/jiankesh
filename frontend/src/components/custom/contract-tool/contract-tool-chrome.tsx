"use client";

import { Lock, RotateCcw, X } from "lucide-react";

import { BrandMark } from "@/components/custom/brand-mark";
import { CONTRACT_TOOL_TABS } from "@/lib/contract-tool/state.ts";
import type { TabId } from "@/lib/contract-tool/types.ts";

export const PAGE_HEADS: Record<TabId, { eyebrow: string; title: string; lede: string; note: string }> = {
  payment: {
    eyebrow: "合同工具 · 付款协议",
    title: "付款协议",
    lede: "按上家抵押、下家贷款与尾款安排生成付款条款，核对后复制到合同正文。",
    note: "本地生成 · 不保存任何数据",
  },
  supplement: {
    eyebrow: "合同工具 · 补充条款一",
    title: "补充条款一",
    lede: "按物业、户口、动迁与乙方人数生成补充条款全文，共 6 条。",
    note: "本地生成 · 不保存任何数据",
  },
  clause: {
    eyebrow: "合同工具 · 违约条款",
    title: "违约条款",
    lede: "选择正文第九条或第十条，生成对应的违约责任条款。",
    note: "本地生成 · 不保存任何数据",
  },
  files: {
    eyebrow: "合同工具 · 协议等文件",
    title: "协议等文件",
    lede: "签约条款、工具表单、常用文书与交易中心文书，共 49 项；下载名统一带扩展名。",
    note: "模板由后台维护 · 下载走受控接口",
  },
};

export function ContractToolTopBar() {
  return (
    <header className="ct-toolbar-top">
      <div className="ct-tb-brand">
        <BrandMark size={30} className="rounded-[6px]" />
        <div>
          <b>合同工具</b>
          <span>签约文书生成</span>
        </div>
      </div>
    </header>
  );
}

export function ContractToolPageHead({ tab }: { tab: TabId }) {
  const head = PAGE_HEADS[tab];
  return (
    <header className="ct-page-head">
      <div>
        <div className="ct-eyebrow">{head.eyebrow}</div>
        <h1 id="contract-tool-page-title" tabIndex={-1}>
          {head.title}
        </h1>
        <p className="ct-lede">{head.lede}</p>
      </div>
      <span className="ct-head-note">
        <Lock aria-hidden="true" strokeWidth={1.75} />
        {head.note}
      </span>
    </header>
  );
}

export function ContractToolModuleBar({
  tab,
  onPick,
  onReset,
  onExit,
}: {
  tab: TabId;
  onPick: (tab: TabId) => void;
  onReset: () => void;
  onExit: () => void;
}) {
  return (
    <div className="ct-module-bar">
      <nav className="ct-module-tabs" aria-label="合同工具模块">
        {CONTRACT_TOOL_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? "ct-module-tab ct-on" : "ct-module-tab"}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => onPick(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <div className="ct-module-actions">
        {tab !== "files" ? (
          <button type="button" className="ct-btn ct-btn-ghost-sm" onClick={onReset}>
            <RotateCcw aria-hidden="true" strokeWidth={1.75} />
            重置
          </button>
        ) : null}
        <button type="button" className="ct-btn ct-btn-outline ct-btn-sm" onClick={onExit}>
          <X aria-hidden="true" strokeWidth={1.75} />
          返回系统
        </button>
      </div>
    </div>
  );
}
