import type * as React from 'react';

/** active 启用 · pending 待激活 · disabled 停用 · dev 进行中 · failed 失败 */
export type StatusKind = 'active' | 'pending' | 'disabled' | 'dev' | 'failed';

export interface StatusBadgeProps {
  /** 决定底色与是否带状态点。 */
  status: StatusKind;
  /** 覆盖默认文案（用业务词，如「已接入」）。 */
  label?: string;
  className?: string;
}

export declare function StatusBadge(props: StatusBadgeProps): React.ReactElement;
