import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type DataColumn<T> = {
  key: string;
  header: ReactNode;
  width?: string;
  align?: "left" | "right";
  className?: string;
  render: (row: T, index: number) => ReactNode;
};

export function DataTable<T>({
  columns,
  rows,
  minWidth = 1100,
  rowKey,
  rowClassName,
  empty,
  ariaLabel,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  minWidth?: number;
  rowKey: (row: T, index: number) => string | number;
  rowClassName?: (row: T) => string | undefined;
  empty?: ReactNode;
  ariaLabel: string;
}) {
  return (
    <div className="w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus" tabIndex={0} aria-label={ariaLabel}>
      <table
        className="w-full border-collapse table-fixed"
        style={{ minWidth }}
      >
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={column.width ? { width: column.width } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr className="h-12 bg-primary/[0.05]">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  "px-3 text-left text-[12px] font-semibold tracking-[0.05em] text-primary-text whitespace-nowrap",
                  column.align === "right" && "text-right",
                  column.className,
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="h-[240px] p-0">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr
                key={rowKey(row, index)}
                className={cn(
                  "h-14 border-b border-divider-users transition-colors last:border-b-0 hover:bg-surface-raised focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-primary",
                  rowClassName?.(row),
                )}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(
                      "px-3 py-3 align-middle text-[14px] text-foreground",
                      column.align === "right" && "text-right",
                      column.className,
                    )}
                  >
                    {column.render(row, index)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
