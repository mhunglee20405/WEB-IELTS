"use client";

import { AlertCircle, Inbox, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { buttonVariants } from "./button";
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
    <div className="space-y-4" aria-hidden="true">
      <div className="flex items-center justify-between gap-4">
        <div className="lms-shimmer h-5 w-44 rounded-[2px]" />
        <div className="lms-shimmer h-5 w-24 rounded-[2px]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="lms-shimmer h-20 rounded-[2px]" />
        <div className="lms-shimmer h-20 rounded-[2px]" />
        <div className="lms-shimmer h-20 rounded-[2px]" />
      </div>
      <div className="lms-shimmer h-24 w-full rounded-[2px]" />
      <div className="lms-shimmer h-24 w-full rounded-[2px]" />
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
      <div aria-busy="true" className="lms-card p-6">
        <span className="sr-only">{loadingLabel}</span>
        {skeleton ?? <DefaultSkeleton />}
      </div>
    );
  }

  if (isError) {
    // const requestId = error instanceof ApiError ? error.requestId : undefined;
    const message = getFriendlyErrorMessage(error);

    return (
      <div
        role="alert"
        className="lms-card items-start gap-4 border-l-4 border-[#B3261E] bg-[#FCE9E7] p-6 text-black dark:border-[#FF9389] dark:bg-[#B3261E]/25 dark:text-white"
      >
        <div className="flex items-start gap-3">
          <AlertCircle
            className="mt-0.5 h-5 w-5 shrink-0 text-[#B3261E] dark:text-[#FF9389]"
            aria-hidden={true}
          />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#B3261E] dark:text-[#FF9389]">
              Không thể tải dữ liệu
            </h2>
            <p className="text-sm text-[#47454F] dark:text-[#C9C7D1]">{message}</p>
            {/* {requestId ? (
              <p className="font-mono text-xs text-[#66636F] dark:text-[#A5A2B2]">
                Mã tra cứu: {requestId}
              </p>
            ) : null} */}
          </div>
        </div>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className={buttonVariants({ variant: "soft", size: "sm" })}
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
      <div className="lms-card items-center justify-center gap-3.5 px-6 py-10 text-center">
        <div className="rise-chamfer-sm flex h-12 w-12 items-center justify-center bg-[#ECE9FD] text-[#5538EE] dark:bg-[#5538EE]/25 dark:text-[#A998FF]">
          <Inbox className="h-6 w-6" aria-hidden={true} />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-black dark:text-white">
            {emptyTitle}
          </h2>
          <p className="max-w-md text-sm text-[#47454F] dark:text-[#C9C7D1]">
            {emptyDescription}
          </p>
        </div>
        {emptyAction ? <div className="pt-1">{emptyAction}</div> : null}
      </div>
    );
  }

  return <>{children}</>;
}
