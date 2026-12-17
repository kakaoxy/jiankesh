"use client";

import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { Search } from "lucide-react";

import { Field } from "@/components/custom/form-controls";
import type { ApiSalesOption } from "@/lib/orders/api";
import { cn } from "@/lib/utils";

export function SalesAllocationCandidateField({
  candidateInputId,
  candidateListId,
  comboRef,
  inputRef,
  listRef,
  query,
  listOpen,
  picked,
  activeOption,
  activeOptionIndex,
  visibleOptions,
  optionsStatus,
  selectableCandidateCount,
  candidateDescribedBy,
  error,
  onInputClick,
  onInputChange,
  onInputKeyDown,
  onChooseCandidate,
  onSetActiveIndex,
  onRetry,
}: {
  candidateInputId: string;
  candidateListId: string;
  comboRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  listRef: RefObject<HTMLDivElement | null>;
  query: string;
  listOpen: boolean;
  picked: { id: number; name: string } | null;
  activeOption: ApiSalesOption | undefined;
  activeOptionIndex: number;
  visibleOptions: ApiSalesOption[];
  optionsStatus: "loading" | "ready" | "error";
  selectableCandidateCount: number;
  candidateDescribedBy: string;
  error: string | undefined;
  onInputClick: () => void;
  onInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onInputKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  onChooseCandidate: (item: { id: number; name: string }) => void;
  onSetActiveIndex: (index: number) => void;
  onRetry: () => void;
}) {
  const optionId = (id: number) => `${candidateListId}-option-${id}`;

  return (
    <Field
      label="第二销售人"
      htmlFor={candidateInputId}
      required
      error={error}
      description="输入姓名搜索并选择；仅展示在职且具备报单权限的销售人。"
    >
      <div ref={comboRef} className="relative">
        <div
          className={cn(
            "flex h-9 items-center gap-2 rounded-[6px] border border-input bg-card px-[10px] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/12",
            error && "border-destructive",
          )}
        >
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            id={candidateInputId}
            role="combobox"
            aria-expanded={listOpen}
            aria-controls={candidateListId}
            aria-autocomplete="list"
            aria-required="true"
            aria-describedby={candidateDescribedBy}
            aria-invalid={error ? true : undefined}
            aria-activedescendant={
              listOpen && activeOption ? optionId(activeOption.id) : undefined
            }
            autoComplete="off"
            value={query}
            placeholder="搜索并选择第二销售人"
            onFocus={(event) => {
              if (picked) event.currentTarget.select();
            }}
            onClick={onInputClick}
            onChange={onInputChange}
            onKeyDown={onInputKeyDown}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] text-foreground outline-none placeholder:text-text-faint"
          />
        </div>
        {listOpen ? (
          <div
            id={candidateListId}
            role="listbox"
            aria-label="第二销售人候选"
            className="mt-1.5 overflow-hidden rounded-[8px] border border-border bg-card shadow-raised"
          >
            {optionsStatus === "loading" && selectableCandidateCount === 0 ? (
              <p className="px-3 py-3 text-[12px] text-muted-foreground">
                正在加载销售人…
              </p>
            ) : null}
            {optionsStatus === "error" ? (
              <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-[12px] text-danger-deep">
                <span>销售人列表加载失败</span>
                <button
                  type="button"
                  className="font-semibold text-primary-text underline-offset-2 hover:underline"
                  onClick={onRetry}
                >
                  重试
                </button>
              </div>
            ) : null}
            {visibleOptions.length > 0 ? (
              <div ref={listRef} className="max-h-[200px] overflow-y-auto p-1">
                {visibleOptions.map((item, index) => {
                  const isPicked = picked?.id === item.id;
                  const isActive = index === activeOptionIndex;
                  return (
                    <button
                      key={item.id}
                      id={optionId(item.id)}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isPicked}
                      data-index={index}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => onSetActiveIndex(index)}
                      onMouseMove={() => onSetActiveIndex(index)}
                      onClick={() => onChooseCandidate(item)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary-focus",
                        isPicked && "bg-primary-soft",
                        isActive &&
                          "outline-2 -outline-offset-2 outline-primary-focus",
                        !isPicked && isActive && "bg-surface-hover",
                      )}
                    >
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-semibold text-primary-text">
                        {item.name.slice(0, 1)}
                      </span>
                      <span className="text-foreground">{item.name}</span>
                      {isPicked ? (
                        <span className="ml-auto text-[12px] font-semibold text-primary-text">
                          已选
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {optionsStatus !== "loading" &&
            optionsStatus !== "error" &&
            visibleOptions.length === 0 ? (
              <p className="px-3 py-3 text-[12px] text-muted-foreground">
                没有匹配的在职销售人，请更换关键词。
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Field>
  );
}
