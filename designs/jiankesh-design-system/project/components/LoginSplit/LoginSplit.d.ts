import type * as React from 'react';

export interface LoginSplitProps {
  /** 左侧一句话定位，建议不超过 14 字。 */
  tagline: string;
  /** 一句话补充，13px `muted-foreground`。 */
  description?: string;
  /** 左侧底部指标（≤3 组）。 */
  stats?: { value: string; label: string }[];
  /** 登录卡标题，默认「登录」。 */
  title?: string;
  /** 表单与提交按钮。 */
  children?: React.ReactNode;
  /** 卡片内错误提示（账号或密码错误），不用 toast。 */
  error?: string;
}

export declare function LoginSplit(props: LoginSplitProps): React.ReactElement;
