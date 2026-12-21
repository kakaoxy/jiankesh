"use client";

import * as React from "react";
import { Download, LoaderCircle, Search, SearchX, X } from "lucide-react";

import { ApiError } from "@/lib/api-client";
import { downloadContractToolFile, fetchContractToolFiles } from "@/lib/api/contract-tool";
import type { ContractToolFileItem } from "@/lib/api/contract-tool";
import { useToast } from "@/components/custom/toast";
import { useContractToolState } from "./contract-tool-context";

function FilesSkeleton() {
  return (
    <div className="ct-files-wrap" aria-busy="true" aria-label="正在加载文件目录">
      <div className="ct-file-group">
        <div className="ct-skel-title" />
        <div className="ct-file-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="ct-skel-row" />
          ))}
        </div>
      </div>
      <span className="sr-only">正在加载文件目录</span>
    </div>
  );
}

export function ContractToolFiles() {
  const { state, dispatch } = useContractToolState();
  const { toast } = useToast();
  const [downloadingId, setDownloadingId] = React.useState<string | null>(null);
  const startedRef = React.useRef(false);

  const loadFiles = React.useCallback(async () => {
    dispatch({ type: "FILES_LOAD_START" });
    try {
      const data = await fetchContractToolFiles();
      dispatch({ type: "FILES_LOAD_SUCCESS", data });
    } catch (error) {
      dispatch({ type: "FILES_LOAD_ERROR", message: error instanceof Error ? error.message : "请稍后重试" });
    }
  }, [dispatch]);

  React.useEffect(() => {
    if (state.files.status !== "idle" || startedRef.current) return;
    startedRef.current = true;
    void loadFiles();
  }, [state.files.status, loadFiles]);

  const retry = () => {
    void loadFiles();
  };

  async function handleDownload(item: ContractToolFileItem) {
    if (downloadingId !== null || !item.enabled || !item.download_url) return;
    setDownloadingId(item.id);
    try {
      await downloadContractToolFile(item.download_url, item.download_name);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
      toast({
        title: "下载失败：" + (error instanceof Error ? error.message : "请稍后重试"),
        variant: "error",
      });
    } finally {
      setDownloadingId(null);
    }
  }

  if (state.files.status === "idle" || state.files.status === "loading") return <FilesSkeleton />;

  if (state.files.status === "error") {
    return (
      <div className="ct-card ct-files-empty" role="alert">
        <span className="ct-ico" aria-hidden="true">
          <SearchX strokeWidth={1.75} />
        </span>
        <h3>文件目录加载失败</h3>
        <p>{state.files.message}</p>
        <button type="button" className="ct-btn ct-btn-outline" onClick={retry}>
          重试
        </button>
      </div>
    );
  }

  const data = state.files.data;
  if (!data || data.groups.length === 0) {
    return (
      <div className="ct-card ct-files-empty">
        <span className="ct-ico" aria-hidden="true">
          <SearchX strokeWidth={1.75} />
        </span>
        <h3>暂无文件</h3>
        <p>文件目录为空，请稍后重试。</p>
        <button type="button" className="ct-btn ct-btn-outline" onClick={retry}>
          重试
        </button>
      </div>
    );
  }

  const query = state.files.query;
  const q = String(query || "").trim().toLowerCase();
  const group = state.files.group || "all";
  const visibleGroups = data.groups
    .filter((g) => group === "all" || g.id === group)
    .map((g) => ({
      ...g,
      items: g.items.filter((it) => {
        if (!q) return true;
        return (it.name + " " + it.download_name).toLowerCase().includes(q);
      }),
    }))
    .filter((g) => g.items.length > 0);

  let visibleCount = 0;
  let visibleDownloadable = 0;
  visibleGroups.forEach((g) => {
    visibleCount += g.items.length;
    visibleDownloadable += g.items.filter((it) => it.enabled).length;
  });
  const hasFileQuery = query !== "";
  const filesSummary =
    group === "all" && !q
      ? `共 ${data.total_count} 项 · ${data.downloadable_count} 项可下载`
      : `筛选结果 ${visibleCount} 项（可下载 ${visibleDownloadable} 项）`;
  const chips = [{ id: "all", label: "全部", count: data.total_count }].concat(
    data.groups.map((g) => ({ id: g.id, label: g.title, count: g.items.length })),
  );

  return (
    <div className="ct-files-wrap">
      <div className="ct-files-toolbar">
        <div className="ct-search">
          <Search aria-hidden="true" strokeWidth={1.9} />
          <input
            type="search"
            aria-label="搜索文件名称"
            placeholder="搜索文件名称"
            value={query}
            onChange={(e) => dispatch({ type: "SET_FILE_QUERY", query: e.target.value })}
          />
          {hasFileQuery ? (
            <button type="button" className="ct-clear" aria-label="清空搜索" onClick={() => dispatch({ type: "SET_FILE_QUERY", query: "" })}>
              <X aria-hidden="true" strokeWidth={2} />
            </button>
          ) : null}
        </div>
        <div className="ct-seg" role="group" aria-label="文件分组">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              className={group === c.id ? "ct-seg-btn ct-on" : "ct-seg-btn"}
              aria-pressed={group === c.id}
              onClick={() => dispatch({ type: "SET_FILE_GROUP", group: c.id })}
            >
              {c.label}
              <span className="ct-cnt">{c.count}</span>
            </button>
          ))}
        </div>
        <span className="ct-files-summary">{filesSummary}</span>
      </div>

      {visibleGroups.length > 0 ? (
        visibleGroups.map((g) => (
          <section className="ct-file-group" key={g.id} aria-labelledby={`fg-${g.id}`}>
            <div className="ct-fg-head">
              <h2 className="ct-fg-title" id={`fg-${g.id}`}>
                {g.title}
              </h2>
              <span className="ct-fg-count">
                {q ? `匹配 ${g.items.length} / ${data.groups.find((x) => x.id === g.id)?.items.length ?? 0}` : `${g.items.length} 项`}
              </span>
              <span className="ct-fg-desc">{g.description}</span>
            </div>
            <div className="ct-file-grid">
              {g.items.map((it) =>
                it.enabled ? (
                  <button
                    key={it.id}
                    type="button"
                    className="ct-file-row"
                    aria-label={`下载 ${it.name}`}
                    aria-busy={downloadingId === it.id || undefined}
                    disabled={downloadingId === it.id}
                    onClick={() => void handleDownload(it)}
                  >
                    <span className="ct-ftype" aria-hidden="true">
                      {it.ext}
                    </span>
                    <span className="ct-fname">{it.name}</span>
                    {downloadingId === it.id ? (
                      <>
                        <span className="ct-fmeta">下载中…</span>
                        <span className="ct-fdl" aria-hidden="true">
                          <LoaderCircle className="ct-spin" strokeWidth={1.75} />
                        </span>
                      </>
                    ) : (
                      <span className="ct-fdl" aria-hidden="true">
                        <Download strokeWidth={1.75} />
                      </span>
                    )}
                  </button>
                ) : (
                  <div key={it.id} className="ct-file-row ct-disabled" aria-disabled="true">
                    <span className="ct-ftype" aria-hidden="true">
                      {it.ext}
                    </span>
                    <span className="ct-fname">{it.name}</span>
                    <span className="ct-fmeta">暂未提供</span>
                  </div>
                ),
              )}
            </div>
          </section>
        ))
      ) : (
        <div className="ct-card ct-files-empty">
          <span className="ct-ico" aria-hidden="true">
            <SearchX strokeWidth={1.75} />
          </span>
          <h3>没有找到匹配的文件</h3>
          <p>换个关键词，或查看全部分组。</p>
          <button type="button" className="ct-btn ct-btn-outline" onClick={() => dispatch({ type: "CLEAR_FILE_FILTERS" })}>
            清空筛选
          </button>
        </div>
      )}
    </div>
  );
}
