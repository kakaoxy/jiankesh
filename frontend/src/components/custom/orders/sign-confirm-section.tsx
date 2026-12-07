"use client";

import type { ReactNode } from "react";

import { ActionButton } from "@/components/custom/action-button";
import { OrderSection } from "@/components/custom/orders/order-ui";
import {
  BLOCK_INDEX,
  BLOCK_TITLES,
  type EditBlock,
} from "@/lib/orders/sign-form";

/**
 * 签单确认的区块外壳：只读时右上角“修改”，编辑中换成“取消/完成”。
 * 其他区块编辑中时修改按钮禁用，避免未完成的修改被覆盖。
 */
export function SignConfirmSection({
  block,
  hint,
  editing,
  disabled,
  onEdit,
  onCancel,
  onSave,
  children,
}: {
  block: EditBlock;
  hint?: ReactNode;
  editing: boolean;
  disabled: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  const title = BLOCK_TITLES[block];
  return (
    <OrderSection
      index={BLOCK_INDEX[block]}
      title={title}
      hint={hint}
      action={
        editing ? (
          <>
            <ActionButton variant="secondary" size="xs" onClick={onCancel} aria-label={`取消修改${title}`}>
              取消
            </ActionButton>
            <ActionButton variant="primary" size="xs" onClick={onSave} aria-label={`完成修改${title}`}>
              完成
            </ActionButton>
          </>
        ) : (
          <ActionButton
            variant="secondary"
            size="xs"
            onClick={onEdit}
            disabled={disabled}
            aria-label={`修改${title}`}
          >
            修改
          </ActionButton>
        )
      }
    >
      {children}
    </OrderSection>
  );
}
