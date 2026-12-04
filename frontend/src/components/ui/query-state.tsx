"use client";

import { AlertCircle, Inbox, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";

export interface QueryStateProps {
  isLoading: boolean;
  isError?: boolean;
  error?: unknown;
  isEmpty?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  loadingLabel?: string;
  skeleton?: ReactNode;
  children: ReactNode;
}

function DefaultSkeleton() {
  return (
    <div className="space-y-3.5" aria-hidden="true">
      <div className="flex items-center justify-between gap-4">
        <div className="lms-shimmer h-5 w-44 rounded-xs" />
        <div className="lms-shimmer h-5 w-24 rounded-xs" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="lms-shimmer h-16 rounded-xs" />
        <div className="lms-shimmer h-16 rounded-xs" />
        <div className="lms-shimmer h-16 rounded-xs" />
      </div>
      <div className="lms-shimmer h-20 w-full rounded-xs" />
      <div className="lms-shimmer h-20 w-full rounded-xs" />
    </div>
  );
}

export function QueryState({
  isLoading,
  isError = false,
  error,
  isEmpty = false,
  onRetry,
  emptyTitle = "Chưa có dữ liệu",
  emptyDescription = "Hiện tại chưa có mục nào phù hợp để hiển thị.",
  emptyAction,
  loadingLabel = "Đang tải dữ liệu...",
  skeleton,
  children,
}: QueryStateProps) {
  if (isLoading) {
    return (
      <div
        aria-busy="true"
        className="rounded-sm border border-[#D4D4D4] bg-white p-5 dark:border-[#262626] dark:bg-[#0A0A0A]"
      >
        <span className="sr-only">{loadingLabel}</span>
        {skeleton ?? <DefaultSkeleton />}
      </div>
    );
  }

  if (isError) {
    const requestId = error instanceof ApiError ? error.requestId : undefined;
    const message = getFriendlyErrorMessage(error);

    return (
      <div
        role="alert"
        className="flex flex-col items-start gap-3 rounded-sm border border-black bg-white p-6 text-black shadow-[inset_3px_0_0_0_#DC2626] dark:border-white dark:bg-[#0A0A0A] dark:text-white"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" aria-hidden={true} />
          <div className="space-y-1">
            <h2 className="text-base font-bold">Không thể tải dữ liệu</h2>
            <p className="text-sm">{message}</p>
            {requestId ? (
              <p className="font-mono text-xs">Mã tra cứu: {requestId}</p>
            ) : null}
          </div>
        </div>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-10 items-center gap-2 rounded-sm border border-black bg-black px-4 py-2 text-xs font-semibold tracking-[0.12em] text-white uppercase hover:bg-[#1A1A1A] dark:border-white dark:bg-white dark:text-black"
          >
            <RefreshCw className="h-4 w-4" aria-hidden={true} />
            <span>Thử lại</span>
          </button>
        ) : null}
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-sm border border-dashed border-black bg-white p-8 text-center dark:border-white dark:bg-[#0A0A0A]">
        <div className="flex h-12 w-12 items-center justify-center border border-black bg-[#F5F5F5] text-black dark:border-white dark:bg-[#141414] dark:text-white">
          <Inbox className="h-6 w-6" aria-hidden={true} />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-bold text-black dark:text-white">
            {emptyTitle}
          </h2>
          <p className="max-w-md text-sm text-black dark:text-white">
            {emptyDescription}
          </p>
        </div>
        {emptyAction ? <div className="pt-1">{emptyAction}</div> : null}
      </div>
    );
  }

  return <>{children}</>;
}
