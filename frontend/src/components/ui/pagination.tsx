"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface PaginationProps {
  page: number;
  totalPages: number;
  totalItems?: number;
  onPageChange: (nextPage: number) => void;
  className?: string;
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  onPageChange,
  className,
}: PaginationProps) {
  if (totalPages <= 1) {
    if (totalItems === undefined || totalItems <= 0) {
      return null;
    }
    return (
      <p className={cn("pt-1 text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]", className)}>
        Hiển thị toàn bộ{" "}
        <span className="font-semibold text-black dark:text-white">{totalItems}</span> mục
      </p>
    );
  }

  const safeTotalPages = Math.max(1, totalPages);
  const startPage = Math.max(1, page - 2);
  const endPage = Math.min(safeTotalPages, startPage + 4);
  const pages: number[] = [];
  for (let p = startPage; p <= endPage; p += 1) {
    pages.push(p);
  }

  return (
    <nav
      aria-label="Phân trang"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 pt-2 text-sm text-[#47454F] dark:text-[#C9C7D1]",
        className,
      )}
    >
      <p>
        Trang <span className="font-semibold text-black dark:text-white">{page}</span> /{" "}
        {safeTotalPages}
        {totalItems !== undefined ? ` (${totalItems} mục)` : ""}
      </p>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Trang trước"
          className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-[2px] border border-[#C9C7D1] bg-white px-3 text-sm font-medium text-black transition-colors hover:border-black hover:bg-[#ECE9FD] disabled:cursor-not-allowed disabled:bg-[#E2E0E8] disabled:text-[#66636F] dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white dark:hover:border-[#A998FF] dark:hover:bg-[#22202B] dark:disabled:bg-[#22202B] dark:disabled:text-[#66636F]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden={true} />
          <span className="hidden sm:inline">Trước</span>
        </button>

        {pages.map((p) => (
          <button
            key={p}
            type="button"
            aria-current={p === page ? "page" : undefined}
            onClick={() => onPageChange(p)}
            className={cn(
              "inline-flex min-h-10 min-w-10 items-center justify-center rounded-[2px] border px-3 text-sm font-medium tabular-nums transition-colors",
              p === page
                ? "border-[#5538EE] bg-[#5538EE] font-semibold text-white"
                : "border-[#C9C7D1] bg-white text-black hover:border-black hover:bg-[#ECE9FD] dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white dark:hover:border-[#A998FF] dark:hover:bg-[#22202B]",
            )}
          >
            {p}
          </button>
        ))}

        <button
          type="button"
          disabled={page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Trang sau"
          className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-[2px] border border-[#C9C7D1] bg-white px-3 text-sm font-medium text-black transition-colors hover:border-black hover:bg-[#ECE9FD] disabled:cursor-not-allowed disabled:bg-[#E2E0E8] disabled:text-[#66636F] dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white dark:hover:border-[#A998FF] dark:hover:bg-[#22202B] dark:disabled:bg-[#22202B] dark:disabled:text-[#66636F]"
        >
          <span className="hidden sm:inline">Sau</span>
          <ChevronRight className="h-4 w-4" aria-hidden={true} />
        </button>
      </div>
    </nav>
  );
}
