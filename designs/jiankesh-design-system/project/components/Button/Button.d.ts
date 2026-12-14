import type * as React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary 一屏最多一个；danger 仅用于删除/驳回。
   * @default "secondary" */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'shell';
  /** sm 32px 只用于工具栏与表格行内。
   * @default "md" */
  size?: 'md' | 'sm';
  /** 左侧 lucide 图标（16px）。 */
  icon?: React.ReactNode;
  /** 禁用时保持底色 + opacity .42，文案说明原因。 */
  disabled?: boolean;
}

export declare function Button(props: ButtonProps): React.ReactElement;
