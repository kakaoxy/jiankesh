import { EmptyState } from "@/components/custom/empty-state";
import { PageHeader } from "@/components/custom/page-header";

export function ModulePlaceholder({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <>
      <PageHeader eyebrow={eyebrow} title={title} description={description} />
      <section className="mt-6 rounded-[12px] border border-border bg-card shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
        <EmptyState
          variant="page"
          title="该模块尚未上线"
          description="模块正在按计划建设，敬请期待。"
        />
      </section>
    </>
  );
}
