"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";

import { Input } from "@/components/custom/form-controls";
import { cn } from "@/lib/utils";

import type { StoreOption } from "@/lib/orders/store-options";

type Props = {
  id: string;
  stores: StoreOption[];
  value: number | null;
  onChange: (id: number | null, store?: StoreOption) => void;
  disabled?: boolean;
  invalid?: boolean;
  clearable?: boolean;
  emptyText?: string;
};

/** 门店过多时用输入匹配替代长下拉；键盘可操作，选项显示区/地址/归属销售。 */
export function StoreCombobox({
  id,
  stores,
  value,
  onChange,
  disabled,
  invalid,
  clearable = true,
  emptyText,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = stores.find((store) => store.id === value) ?? null;
  const emptyLabel = stores.length === 0 && emptyText ? emptyText : "未找到匹配门店";
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalizedQuery) return stores;
    return stores.filter((store) =>
      [store.name, store.district, store.address, store.owner_name].some((field) =>
        (field ?? "").toLowerCase().includes(normalizedQuery),
      ),
    );
  }, [normalizedQuery, stores]);

  const listId = `${id}-listbox`;
  const optionId = (storeId: number) => `${id}-option-${storeId}`;

  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function openList() {
    if (disabled) return;
    setOpen(true);
    setQuery("");
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function closeList() {
    setOpen(false);
    setQuery("");
  }

  function choose(store: StoreOption) {
    onChange(store.id, store);
    closeList();
    inputRef.current?.focus();
  }

  function clear(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    onChange(null);
    closeList();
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
      const store = filtered[activeIndex];
      if (store) choose(store);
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
      ref={rootRef}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) closeList();
      }}
    >
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[activeIndex] ? optionId(filtered[activeIndex].id) : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        disabled={disabled}
        value={open ? query : (selected?.name ?? "")}
        placeholder="输入门店名称 / 地址 / 销售搜索"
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
      {selected && !disabled && clearable ? (
        <button
          type="button"
          aria-label="清空门店"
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
          <ul ref={listRef} id={listId} role="listbox" aria-label="门店选项" className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-[11px] text-text-faint">{emptyLabel}</li>
            ) : (
              filtered.map((store, index) => {
                const isSelected = store.id === value;
                return (
                  <li
                    key={store.id}
                    id={optionId(store.id)}
                    role="option"
                    aria-selected={isSelected}
                    data-index={index}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(store)}
                    className={cn(
                      "cursor-pointer px-3 py-2 text-[12px] transition-colors",
                      index === activeIndex ? "bg-secondary" : "bg-card",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{store.name}</span>
                      {isSelected ? <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" /> : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-text-faint">
                      {[store.district, store.address, store.owner_name].filter(Boolean).join(" · ") || "暂无地址"}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
          <p className="border-t border-border px-3 py-1.5 text-[9.5px] text-text-faint">
            {query ? `匹配 ${filtered.length} 家门店` : `共 ${stores.length} 家门店，输入可快速筛选`}
          </p>
        </div>
      ) : null}
    </div>
  );
}
