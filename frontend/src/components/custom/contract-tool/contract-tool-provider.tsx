"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { ContractToolConfirmDialog } from "./contract-tool-confirm";
import { ContractToolWorkspace } from "./contract-tool-workspace";

type ContractToolShellValue = { openContractTool: () => void };

const ContractToolShellContext = React.createContext<ContractToolShellValue | null>(null);

export function useContractToolShell(): ContractToolShellValue {
  const value = React.useContext(ContractToolShellContext);
  if (!value) throw new Error("useContractToolShell 必须在 ContractToolProvider 内使用");
  return value;
}

/**
 * AppShell 层级的合同工具 Provider：不卸载 children，仅在其上叠加全屏 Dialog。
 * 关闭即卸载工作区组件，所有输入/结果随之清空（无任何持久化）。
 */
export function ContractToolProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [exitOpen, setExitOpen] = React.useState(false);
  const openerRef = React.useRef<HTMLElement | null>(null);
  const hasContentRef = React.useRef(false);

  const onHasContentChange = React.useCallback((hasContent: boolean) => {
    hasContentRef.current = hasContent;
  }, []);

  const openContractTool = React.useCallback(() => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    hasContentRef.current = false;
    setOpen(true);
  }, []);

  const requestExit = React.useCallback(() => {
    if (hasContentRef.current) setExitOpen(true);
    else setOpen(false);
  }, []);

  const handleOpenChange = React.useCallback((next: boolean) => {
    if (next) {
      setOpen(true);
      return;
    }
    if (hasContentRef.current) {
      setExitOpen(true);
      return;
    }
    setOpen(false);
  }, []);

  // 打开时锁定 document.body 滚动并恢复原值（Radix 自身也做滚动锁，字符串显式处理以符合 059 §4.2）。
  React.useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const shellValue = React.useMemo(() => ({ openContractTool }), [openContractTool]);

  return (
    <ContractToolShellContext.Provider value={shellValue}>
      {children}
      <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-background" />
          <DialogPrimitive.Content
            className="fixed inset-0 z-[60] overflow-y-auto bg-background text-foreground focus:outline-none"
            aria-modal="true"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              document.getElementById("contract-tool-page-title")?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const opener = openerRef.current;
              if (opener && opener.isConnected) opener.focus();
            }}
          >
            <DialogPrimitive.Title className="sr-only">合同工具</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">合同工具：签约文书生成工作区</DialogPrimitive.Description>
            <ContractToolWorkspace onRequestExit={requestExit} onHasContentChange={onHasContentChange} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <ContractToolConfirmDialog
        open={exitOpen}
        onOpenChange={(next) => {
          if (!next) setExitOpen(false);
        }}
        title="退出合同工具？"
        description="当前填写的内容不会保存，退出后将清空。"
        cancelText="继续填写"
        confirmText="退出并清空"
        onConfirm={() => {
          setExitOpen(false);
          setOpen(false);
        }}
      />
    </ContractToolShellContext.Provider>
  );
}
