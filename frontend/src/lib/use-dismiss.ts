"use client";

import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";

type Options = {
  /** Escape 只关闭当前浮层时，阻止事件继续冒泡到外层菜单/对话框。 */
  stopEscapePropagation?: boolean;
};

/**
 * 点击浮层外部或按 Escape 时关闭。
 * 只处理“打开 -> 关闭”这一条路径；触发器与菜单内容仍由调用方渲染。
 */
export function useDismiss(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  setOpen: Dispatch<SetStateAction<boolean>>,
  { stopEscapePropagation = false }: Options = {},
) {
  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (stopEscapePropagation) event.stopPropagation();
      setOpen(false);
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, ref, setOpen, stopEscapePropagation]);
}
