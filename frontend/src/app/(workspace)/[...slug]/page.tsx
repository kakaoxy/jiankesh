import { ModulePlaceholder } from "@/components/custom/module-placeholder";

const modules = {
  appointments: ["BUSINESS / APPOINTMENTS", "报单预约", "管理客户报单与预约信息。"],
  dispatch: ["BUSINESS / DISPATCH", "派单大厅", "将待处理订单分配给合适的跟单人。"],
  orders: ["BUSINESS / MORTGAGE ORDERS", "按揭订单", "查看与维护按揭订单全流程信息。"],
  cases: ["BUSINESS / CASE PROGRESS", "案件进度", "跟踪案件在各环节的办理进度。"],
  banks: ["BASIC DATA / BANKS", "合作银行", "维护合作银行、支行与产品政策。"],
  merchants: ["BASIC DATA / MERCHANTS", "商户门店", "维护商户与门店基础信息。"],
  "finance/orders": ["FINANCE / ORDERS", "财务订单", "处理财务应收应付与结算。"],
  "finance/imports": ["FINANCE / IMPORTS", "回款导入", "批量导入银行回款流水。"],
  performance: ["PERFORMANCE / COMMISSION", "绩效佣金", "核算绩效与提成数据。"],
} as const;

export function generateStaticParams() {
  return Object.keys(modules).map((slug) => ({ slug: slug.split("/") }));
}

export default async function ModulePage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const config = modules[slug.join("/") as keyof typeof modules];
  if (!config) {
    return (
      <ModulePlaceholder
        eyebrow="SYSTEM / PLACEHOLDER"
        title="功能建设中"
        description="该模块尚未上线，敬请期待。"
      />
    );
  }
  const [eyebrow, title, description] = config;
  return <ModulePlaceholder eyebrow={eyebrow} title={title} description={description} />;
}
