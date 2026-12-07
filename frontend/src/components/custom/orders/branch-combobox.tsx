"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";

import { Input } from "@/components/custom/form-controls";
import { bankBranchLabel } from "@/lib/orders/presentation";
import { cn } from "@/lib/utils";

/** 组合框只依赖展示所需字段，签单确认与改派等页面可按各自数据源映射。 */
export type BranchOption = {
  id: string;
  shortName: string;
  branch: string;
  fullName: string;
  region: string;
};

type Props = {
  id: string;
  branches: BranchOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  invalid?: boolean;
  clearable?: boolean;
  ariaLabel?: string;
  /** 无选中值时的占位文案。 */
  placeholder?: string;
  /** 选项单位（机构/银行），用于计数与选项列表无障碍名称。 */
  noun?: string;
  /** 已选中时的清空按钮文案。 */
  clearLabel?: string;
};

/** 支行过多时用输入匹配替代长下拉；匹配银行简称/支行/全称/区域，键盘可操作。 */
export function BranchCombobox({
  id,
  branches,
  value,
  onChange,
  disabled,
  invalid,
  clearable = true,
  ariaLabel,
  placeholder = "输入银行或支行搜索",
  noun = "机构",
  clearLabel = "清空签单机构",
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = branches.find((item) => item.id === value) ?? null;
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalizedQuery) return branches;
    return branches.filter((item) =>
      [item.shortName, item.branch, item.fullName, item.region].some((field) =>
        (field ?? "").toLowerCase().includes(normalizedQuery),
      ),
    );
  }, [branches, normalizedQuery]);

  const listId = `${id}-listbox`;
  const optionId = (branchId: string) => `${id}-option-${branchId}`;

  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function openList() {
    if (disabled) return;
    setOpen(true);
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function closeList() {
    setOpen(false);
    // 已选中机构时回到标签；未选中时保留搜索词，避免关闭下拉后输入内容丢失。
    if (selected) setQuery("");
  }

  function choose(branch: BranchOption) {
    onChange(branch.id);
    setQuery("");
    setOpen(false);
    inputRef.current?.focus();
  }

  function clear(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (selected) onChange(null);
    setQuery("");
    setOpen(false);
    inputRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (filtered.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((index) => (index + step + filtered.length) % filtered.length);
      return;
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      const branch = filtered[activeIndex];
      if (branch) choose(branch);
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      closeList();
      return;
    }
    if (event.key === "Tab" && open) closeList();
  }

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) closeList();
      }}
    >
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[activeIndex] ? optionId(filtered[activeIndex].id) : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        disabled={disabled}
        value={open ? query : selected ? bankBranchLabel(selected.shortName, selected.branch) : query}
        placeholder={placeholder}
        data-value={value ?? ""}
        className={cn("pr-14", open && "border-primary ring-[3px] ring-primary/12")}
        onClick={() => {
          if (!open) openList();
        }}
        onFocus={() => {
          if (!open) openList();
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {(selected || query) && !disabled && clearable ? (
        <button
          type="button"
          aria-label={selected ? clearLabel : "清空搜索"}
          onMouseDown={(event) => event.preventDefault()}
          onClick={clear}
          className="absolute right-8 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-text-faint hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
      <ChevronsUpDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-faint" />

      {open ? (
        <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-[8px] border border-border bg-card shadow-raised">
          <ul ref={listRef} id={listId} role="listbox" aria-label={`${noun}选项`} className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-[11px] text-text-faint">未找到匹配机构</li>
            ) : (
              filtered.map((item, index) => {
                const isSelected = item.id === value;
                const primary = bankBranchLabel(item.shortName, item.branch);
                const secondary = [item.fullName, item.region].filter(Boolean).join(" · ");
                return (
                  <li
                    key={item.id}
                    id={optionId(item.id)}
                    role="option"
                    aria-selected={isSelected}
                    data-index={index}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(item)}
                    className={cn(
                      "cursor-pointer px-3 py-2 text-[12px] transition-colors",
                      index === activeIndex ? "bg-secondary" : "bg-card",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{primary}</span>
                      {isSelected ? <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" /> : null}
                    </span>
                    {secondary && secondary !== primary ? (
                      <span className="mt-0.5 block truncate text-[10px] text-text-faint">{secondary}</span>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
          <p className="border-t border-border px-3 py-1.5 text-[9.5px] text-text-faint">
            {query ? `匹配 ${filtered.length} 家${noun}` : `共 ${branches.length} 家${noun}，输入可快速筛选`}
          </p>
        </div>
      ) : null}
    </div>
  );
}
