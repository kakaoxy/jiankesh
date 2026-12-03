"use client";

import * as React from "react";
import { CheckCircle2, X, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

type ToastVariant = "success" | "error";

type ToastItem = {
  id: number;
  title: string;
  description?: string;
  variant: ToastVariant;
};

type ToastContextValue = {
  toast: (input: { title: string; description?: string; variant?: ToastVariant }) => void;
};

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const counter = React.useRef(0);

  const dismiss = React.useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = React.useCallback<ToastContextValue["toast"]>(
    ({ title, description, variant = "success" }) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((current) => [...current.slice(-2), { id, title, description, variant }]);
      window.setTimeout(() => dismiss(id), variant === "success" ? 3000 : 5000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-6 right-6 z-[80] flex w-[min(360px,calc(100vw-48px))] flex-col gap-2"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            className={cn(
              "pointer-events-auto flex items-start gap-2 rounded-[8px] bg-foreground px-[14px] py-3 text-white shadow-raised dark:bg-secondary",
              item.variant === "success" ? "border-l-[3px] border-l-success" : "border-l-[3px] border-l-destructive",
            )}
          >
            {item.variant === "success" ? (
              <CheckCircle2 aria-hidden="true" className="mt-[1px] size-4 shrink-0 text-success" />
            ) : (
              <XCircle aria-hidden="true" className="mt-[1px] size-4 shrink-0 text-destructive" />
            )}
            <div className="min-w-0 flex-1">
              <p className="m-0 text-xs font-semibold">{item.title}</p>
              {item.description ? (
                <p className="mt-[3px] mb-0 text-[11px] leading-[1.5] text-white/75">{item.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="关闭通知"
              onClick={() => dismiss(item.id)}
              className="flex size-4 shrink-0 items-center justify-center text-white/60 hover:text-white"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = React.useContext(ToastContext);
  if (!context) throw new Error("useToast 必须在 ToastProvider 内使用");
  return context;
}
