"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import { QueryState } from "./query-state";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  renderCell: (row: T) => ReactNode;
  align?: "start" | "end";
}

export interface DataTableProps<T> {
  caption: string;
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowKey: (row: T) => string;
  isLoading?: boolean;
  isError?: boolean;
  error?: unknown;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}

/**
 * Accessible responsive table following modern-web-guidance `responsive-table`:
 * - Keyboard-scrollable wrapper (`tabIndex={0}`, `role="region"`, `aria-labelledby`).
 * - Required `<caption>`, `<th scope="col">`, and `<th scope="row">` for the primary column.
 * - Automatically collapses into container-queried stacked cards under 600px width
 *   using CSS custom properties `--cell-label`.
 */
export function DataTable<T>({
  caption,
  columns,
  rows,
  getRowKey,
  isLoading = false,
  isError = false,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: DataTableProps<T>) {
  const captionId = useId();
  const primaryColumn = columns[0];
  const secondaryColumns = columns.slice(1);

  return (
    <QueryState
      isLoading={isLoading}
      isError={isError}
      error={error}
      isEmpty={!isLoading && !isError && rows.length === 0}
      onRetry={onRetry}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyAction={emptyAction}
    >
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="lms-table-wrapper rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]"
      >
        <table className="lms-table">
          <caption id={captionId}>{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={column.align === "end" ? "text-end" : "text-start"}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const rawKey = getRowKey ? getRowKey(row) : undefined;
              const rowObj =
                typeof row === "object" && row !== null
                  ? (row as Record<string, unknown>)
                  : undefined;
              const fallbackId =
                rowObj?.id || rowObj?._id || rowObj?.studentId || rowObj?.key;
              const rowKey =
                rawKey !== undefined && rawKey !== null && rawKey !== ""
                  ? String(rawKey)
                  : fallbackId
                    ? String(fallbackId)
                    : `row-${index}`;

              const rowStyle: CSSProperties & Record<string, string | number | undefined> = {
                "--stagger-idx": Math.min(index, 12),
              };

              return (
                <tr
                  key={rowKey}
                  style={rowStyle}
                >
                  {primaryColumn ? (
                    <th scope="row">{primaryColumn.renderCell(row)}</th>
                  ) : null}
                  {secondaryColumns.map((column) => {
                    const cellStyle: CSSProperties & Record<string, string | number | undefined> = {
                      "--cell-label": `"${column.header.replaceAll('"', '\\"')}"`,
                    };
                    return (
                      <td
                        key={column.key}
                        style={cellStyle}
                        className={column.align === "end" ? "md:text-end" : undefined}
                      >
                        {column.renderCell(row)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </QueryState>
  );
}

