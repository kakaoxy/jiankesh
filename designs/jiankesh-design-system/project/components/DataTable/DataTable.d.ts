export interface Column<T> {
  /** 列键，取行数据字段。 */
  key: keyof T & string;
  /** 表头文案，12px/600/字距 .05em。 */
  title: string;
  /** num：mono + tabular-nums + 右对齐。 */
  align?: 'left' | 'right';
  /** 主标识列用 foreground + 500。 */
  emphasis?: boolean;
  /** 单元格渲染（状态徽标、金额、链接）。 */
  render?: (row: T) => unknown;
  sortable?: boolean;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  /** 行唯一键。 */
  rowKey: (row: T) => string;
  /** 行点击进详情；只挂一个动作。 */
  onRowClick?: (row: T) => void;
  /** 当前排序键与方向。 */
  sort?: { key: string; dir: 'asc' | 'desc' };
  /** 表尾总数与分页；窄屏请改用卡片列表。 */
  pagination?: { page: number; pageSize: number; total: number; onChange: (page: number) => void };
  /** 有值时代替表格渲染。 */
  empty?: unknown;
  error?: unknown;
}

export declare function DataTable<T extends Record<string, unknown>>(props: DataTableProps<T>): unknown;
