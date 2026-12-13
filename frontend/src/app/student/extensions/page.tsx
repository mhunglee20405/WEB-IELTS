"use client";

import { canExtendAssignment } from "@/lib/student/assignment-access";
import { CalendarClock, CheckCircle2, Clock, Send, ShieldAlert } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  buttonVariants,
  DataTable,
  PageHeader,
  Pagination,
  QueryState,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { assignmentsApi, authApi, extensionsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { studentKeys } from "@/lib/api/query-keys";
import {
  MAX_EXTENSIONS_PER_MONTH,
  type ExtensionRequestItem,
  type StudentAssignmentSummary,
} from "@/lib/api/types";
import { useNowMs } from "@/lib/time/use-now";
import {
  formatVnDateTime,
  getMonthKeyInTimezone,
  getZonedDateParts,
} from "@/lib/time/vn-time";

const MAX_EXTENSION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EXTENSION_MS = MAX_EXTENSION_DAYS * DAY_MS;

function formatVnDateTimeLocalValue(input: Date | string | number): string {
  const parts = getZonedDateParts(input, "Asia/Ho_Chi_Minh");
  const yyyy = String(parts.year).padStart(4, "0");
  const mm = String(parts.month).padStart(2, "0");
  const dd = String(parts.day).padStart(2, "0");
  const hh = String(parts.hour).padStart(2, "0");
  const min = String(parts.minute).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function parseVnDateTimeLocalToUtcMs(localValue: string): number {
  const trimmed = localValue.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) {
    return Number.NaN;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  const utcShifted = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    utcShifted.getUTCFullYear() !== year ||
    utcShifted.getUTCMonth() !== month - 1 ||
    utcShifted.getUTCDate() !== day
  ) {
    return Number.NaN;
  }
  // Asia/Ho_Chi_Minh has a fixed UTC+7 offset with no DST
  return utcShifted.getTime() - 7 * 60 * 60 * 1000;
}

function computeDeadlineBoundsForAssignment(
  assignment: StudentAssignmentSummary | null,
  nowMs: number,
): {
  currentDueMs: number | null;
  minDeadlineMs: number;
  maxDeadlineMs: number | null;
  minDeadlineLocalValue: string;
  maxDeadlineLocalValue: string;
  defaultRequestedLocalValue: string;
} {
  const rawDueMs = assignment ? Date.parse(assignment.effectiveDueAt) : Number.NaN;
  const currentDueMs = Number.isNaN(rawDueMs) ? null : rawDueMs;
  const baseFloorMs = currentDueMs !== null ? Math.max(currentDueMs, nowMs) : nowMs;
  const minDeadlineMs = Math.ceil((baseFloorMs + 60_000) / 60_000) * 60_000;
  const maxDeadlineMs = currentDueMs !== null ? currentDueMs + MAX_EXTENSION_MS : null;
  const maxDeadlineLocalValue =
    maxDeadlineMs !== null ? formatVnDateTimeLocalValue(maxDeadlineMs) : "";

  const desiredDefaultMs = Math.ceil((baseFloorMs + DAY_MS) / 60_000) * 60_000;
  const defaultRequestedLocalValue =
    maxDeadlineMs !== null && desiredDefaultMs > maxDeadlineMs
      ? maxDeadlineLocalValue
      : formatVnDateTimeLocalValue(desiredDefaultMs);

  return {
    currentDueMs,
    minDeadlineMs,
    maxDeadlineMs,
    minDeadlineLocalValue: formatVnDateTimeLocalValue(minDeadlineMs),
    maxDeadlineLocalValue,
    defaultRequestedLocalValue,
  };
}

const EXTENSION_COLUMNS: DataTableColumn<ExtensionRequestItem>[] = [
  {
    key: "assignment",
    header: "Bài tập & Khóa học",
    renderCell: (row) => (
      <div>
        <p className="font-semibold text-[#17161C] dark:text-[#F5F5F5]">{row.assignmentTitle}</p>
        {row.courseTitle ? (
          <p className="text-xs text-[#66636F] dark:text-[#A39FB0]">{row.courseTitle}</p>
        ) : null}
      </div>
    ),
  },
  {
    key: "dates",
    header: "Mốc hạn nộp (GMT+7)",
    renderCell: (row) => (
      <div className="space-y-0.5 text-xs tabular-nums">
        <p className="text-[#66636F] dark:text-[#A39FB0]">
          Hạn cũ: <span className="font-medium text-[#17161C] dark:text-[#E2E0E8]">{formatVnDateTime(row.currentDueAt)}</span>
        </p>
        <p className="font-semibold text-[#3A22C4] dark:text-[#A998FF]">
          {row.status === "approved"
            ? `Hạn mới duyệt: ${formatVnDateTime(row.grantedDueAt || row.requestedDueAt)}`
            : `Xin dời đến: ${formatVnDateTime(row.requestedDueAt)}`}
        </p>
      </div>
    ),
  },
  {
    key: "reason",
    header: "Lý do & Ghi nhận",
    renderCell: (row) => {
      const isSystemNote = Boolean(row.decisionNote?.startsWith("Hệ thống"));
      return (
        <div className="space-y-1 text-xs">
          <p className="text-[#17161C] dark:text-[#E2E0E8]">{row.reason}</p>
          {row.decisionNote ? (
            <p className="rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-2.5 py-1.5 text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
              <strong className="font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                {isSystemNote ? "Tự động:" : "Giảng viên:"}
              </strong>{" "}
              {row.decisionNote}
            </p>
          ) : null}
        </div>
      );
    },
  },
  {
    key: "status",
    header: "Trạng thái",
    renderCell: (row) => (
      <div className="space-y-1">
        <StatusBadge status={row.status} />
        <p className="text-xs tabular-nums text-[#66636F] dark:text-[#A39FB0]">
          Gửi lúc: {formatVnDateTime(row.createdAt)}
        </p>
      </div>
    ),
  },
];

interface ExtensionFormProps {
  eligibleAssignments: StudentAssignmentSummary[];
  initialSelectedId: string;
  usedThisMonth: number;
  maxPerMonth: number;
  nowMs: number;
}

function ExtensionRequestForm({
  eligibleAssignments,
  initialSelectedId,
  usedThisMonth,
  maxPerMonth,
  nowMs,
}: ExtensionFormProps) {
  const queryClient = useQueryClient();
  const resolvedDefaultId =
    eligibleAssignments.find((a) => a.studentAssignmentId === initialSelectedId)
      ?.studentAssignmentId ??
    eligibleAssignments[0]?.studentAssignmentId ??
    "";

  const [selectedAssignmentId, setSelectedAssignmentId] =
    useState<string>(resolvedDefaultId);
  const selectedAssignment = useMemo(
    () =>
      eligibleAssignments.find(
        (item) => item.studentAssignmentId === selectedAssignmentId,
      ) ?? null,
    [eligibleAssignments, selectedAssignmentId],
  );

  const deadlineBounds = useMemo(
    () => computeDeadlineBoundsForAssignment(selectedAssignment, nowMs),
    [selectedAssignment, nowMs],
  );

  const [requestedDateTime, setRequestedDateTime] = useState<string>(
    () => deadlineBounds.defaultRequestedLocalValue,
  );
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const handleAssignmentSelect = (nextId: string) => {
    setSelectedAssignmentId(nextId);
    const found = eligibleAssignments.find((a) => a.studentAssignmentId === nextId) ?? null;
    if (found) {
      const nextBounds = computeDeadlineBoundsForAssignment(found, Date.now());
      setRequestedDateTime(nextBounds.defaultRequestedLocalValue);
    }
    setValidationError(null);
    setServerError(null);
  };

  const requestMutation = useMutation({
    mutationFn: (payload: {
      studentAssignmentId: string;
      requestedDueAt: string;
      reason: string;
    }) =>
      extensionsApi.requestForAssignment(payload.studentAssignmentId, {
        requestedDueAt: payload.requestedDueAt,
        reason: payload.reason,
      }),
    onSuccess: async () => {
      setServerError(null);
      setValidationError(null);
      setReason("");
      setSuccessBanner(
        "Hệ thống đã tự động duyệt gia hạn và cập nhật hạn nộp mới cho bài tập của bạn. Thông báo đã được gửi tới giảng viên.",
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["student", "extensions"] }),
        queryClient.invalidateQueries({ queryKey: studentKeys.profile }),
        queryClient.invalidateQueries({ queryKey: studentKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: ["student", "assignments"] }),
      ]);
    },
    onError: (err) => {
      setSuccessBanner(null);
      setServerError(getFriendlyErrorMessage(err));
    },
  });

  const isQuotaExhausted = usedThisMonth >= maxPerMonth;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSuccessBanner(null);
    setServerError(null);

    if (!selectedAssignmentId || !selectedAssignment) {
      setValidationError("Vui lòng chọn một bài tập chưa đạt để xin gia hạn.");
      return;
    }
    const requestedMs = parseVnDateTimeLocalToUtcMs(requestedDateTime);
    if (!requestedDateTime || Number.isNaN(requestedMs)) {
      setValidationError("Vui lòng chọn ngày giờ hết hạn đề xuất hợp lệ.");
      return;
    }
    const submitNowMs = Date.now();
    const { currentDueMs, maxDeadlineMs } = computeDeadlineBoundsForAssignment(
      selectedAssignment,
      submitNowMs,
    );
    if ((currentDueMs !== null && requestedMs <= currentDueMs) || requestedMs <= submitNowMs) {
      const floorIso = new Date(
        Math.max(currentDueMs ?? submitNowMs, submitNowMs) + 60_000,
      ).toISOString();
      setValidationError(
        `Hạn nộp mới phải sau hạn nộp hiện tại và ở tương lai (tối thiểu từ ${formatVnDateTime(floorIso)} GMT+7).`,
      );
      return;
    }
    if (maxDeadlineMs !== null && requestedMs > maxDeadlineMs) {
      setValidationError(
        `Hạn nộp mới không được vượt quá ${MAX_EXTENSION_DAYS} ngày kể từ hạn nộp hiện tại (tối đa đến ${formatVnDateTime(new Date(maxDeadlineMs).toISOString())} GMT+7).`,
      );
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10) {
      setValidationError("Lý do xin gia hạn cần tối thiểu 10 ký tự để gửi thông báo cho giảng viên.");
      return;
    }
    if (trimmedReason.length > 500) {
      setValidationError("Lý do xin gia hạn không vượt quá 500 ký tự.");
      return;
    }

    setValidationError(null);
    const requestedDueAt = new Date(requestedMs).toISOString();
    requestMutation.mutate({
      studentAssignmentId: selectedAssignmentId,
      requestedDueAt,
      reason: trimmedReason,
    });
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="lms-card space-y-5 p-6"
      aria-labelledby="extension-form-heading"
    >
      <h2 id="extension-form-heading" className="text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]">
        Xin gia hạn tự động
      </h2>

      {successBanner ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-3.5 py-2.5 text-xs text-[#0B6E4F] sm:text-sm dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{successBanner}</span>
        </div>
      ) : null}

      {validationError || serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{validationError ?? serverError}</span>
        </div>
      ) : null}

      {isQuotaExhausted ? (
        <div
          role="alert"
          className="rounded-[2px] border border-[#855400]/30 bg-[#FBF0D9] px-3.5 py-2.5 text-xs text-[#855400] sm:text-sm dark:border-[#F2BD55]/30 dark:bg-[#33240C] dark:text-[#F2BD55]"
        >
          Bạn đã sử dụng hết hạn mức {usedThisMonth} / {maxPerMonth} lượt gia hạn trong tháng
          này nên không thể xin gia hạn thêm. Hạn mức sẽ tự động đặt lại vào ngày 01 tháng sau.
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="ext-assignment" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
            Chọn bài tập cần gia hạn
          </label>
          <select
            id="ext-assignment"
            disabled={isQuotaExhausted || eligibleAssignments.length === 0}
            value={selectedAssignmentId}
            onChange={(e) => handleAssignmentSelect(e.target.value)}
            className="lms-input h-11 text-sm"
          >
            {eligibleAssignments.length === 0 ? (
              <option value="">Không còn bài tập nào cần gia hạn</option>
            ) : (
              eligibleAssignments.map((item) => (
                <option key={item.studentAssignmentId} value={item.studentAssignmentId}>
                  {item.title} (Hạn hiện tại: {formatVnDateTime(item.effectiveDueAt)})
                </option>
              ))
            )}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="ext-date" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
            Hạn nộp mới đề xuất (giờ Việt Nam GMT+7)
          </label>
          <input
            id="ext-date"
            type="datetime-local"
            min={deadlineBounds.minDeadlineLocalValue}
            max={deadlineBounds.maxDeadlineLocalValue || undefined}
            disabled={isQuotaExhausted || eligibleAssignments.length === 0}
            aria-describedby="ext-date-hint"
            value={requestedDateTime}
            onChange={(e) => {
              setRequestedDateTime(e.target.value);
              setValidationError(null);
            }}
            className="lms-input h-11 text-sm"
          />
          <p id="ext-date-hint" className="text-xs text-[#66636F] dark:text-[#A39FB0]">
            Chỉ được gia hạn tối đa <strong>+{MAX_EXTENSION_DAYS} ngày</strong> kể từ hạn hiện tại
            {deadlineBounds.maxDeadlineMs !== null ? (
              <>
                {" "}
                (tối đa đến{" "}
                <strong>
                  {formatVnDateTime(new Date(deadlineBounds.maxDeadlineMs).toISOString())}
                </strong>{" "}
                GMT+7).
              </>
            ) : (
              "."
            )}
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="ext-reason" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
            Lý do xin gia hạn
          </label>
          <span className="text-xs tabular-nums text-[#66636F] dark:text-[#A39FB0]">
            {reason.trim().length} / 500 ký tự
          </span>
        </div>
        <textarea
          id="ext-reason"
          rows={3}
          disabled={isQuotaExhausted || eligibleAssignments.length === 0}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ví dụ: Em bị ốm và cần thêm 24 giờ để hoàn thành bài đọc và phần dịch..."
          className="lms-input min-h-[88px] resize-y text-sm"
        />
      </div>

      <div className="flex justify-end border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
        <button
          type="submit"
          disabled={
            requestMutation.isPending ||
            isQuotaExhausted ||
            eligibleAssignments.length === 0
          }
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          <Send className="h-4 w-4" aria-hidden={true} />
          {requestMutation.isPending ? "Đang gửi yêu cầu..." : "Gửi yêu cầu gia hạn"}
        </button>
      </div>
    </form>
  );
}

function ExtensionsContent() {
  const searchParams = useSearchParams();
  const initialSelectedId = searchParams.get("studentAssignmentId") ?? "";
  const [page, setPage] = useState(1);
  const nowMs = useNowMs(60_000);
  const currentMonthKey = getMonthKeyInTimezone(nowMs);

  const extensionsQuery = useQuery({
    queryKey: studentKeys.extensionsMine(page),
    queryFn: () => extensionsApi.listMine({ page, limit: 20 }),
  });

  const assignmentsQuery = useQuery({
    queryKey: studentKeys.assignmentSummaries,
    queryFn: () => assignmentsApi.listAllMine(),
  });

  const profileQuery = useQuery({
    queryKey: studentKeys.profile,
    queryFn: () => authApi.getStudentProfile(),
  });

  const eligibleAssignments = useMemo(
    () => (assignmentsQuery.data?.items ?? []).filter(canExtendAssignment),
    [assignmentsQuery.data],
  );

  const rows = extensionsQuery.data?.items ?? [];
  const maxPerMonth =
    profileQuery.data?.maxExtensionsPerMonth ?? MAX_EXTENSIONS_PER_MONTH;
  const usedThisMonth =
    profileQuery.data?.extensionsUsedThisMonth ??
    rows.filter((ext) => getMonthKeyInTimezone(ext.createdAt) === currentMonthKey).length;
  const remainingQuota = Math.max(0, maxPerMonth - usedThisMonth);

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Gia hạn"
        title="nộp bài"
        subtitle={`Hạn mức gia hạn tháng ${currentMonthKey} (Asia/Ho_Chi_Minh).`}
      />

      <section aria-label="Hạn mức gia hạn tháng hiện tại" className="grid gap-4 sm:grid-cols-3">
        <article className="lms-card gap-2 px-5 py-4">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#66636F] dark:text-[#A39FB0]">
            <span>Đã sử dụng trong tháng</span>
            <Clock className="h-4 w-4 text-[#855400] dark:text-[#F2BD55]" aria-hidden={true} />
          </div>
          <p className="text-[28px] font-bold leading-none tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
            {usedThisMonth} / {maxPerMonth} lượt
          </p>
        </article>

        <article className="lms-card gap-2 px-5 py-4">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#66636F] dark:text-[#A39FB0]">
            <span>Lượt còn lại</span>
            <CalendarClock className="h-4 w-4 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
          </div>
          <p className="text-[28px] font-bold leading-none tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
            {remainingQuota} lượt
          </p>
        </article>

        <article className="lms-card gap-2 px-5 py-4">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#66636F] dark:text-[#A39FB0]">
            <span>Bài tập đủ điều kiện xin gia hạn</span>
            <CheckCircle2 className="h-4 w-4 text-[#0B6E4F] dark:text-[#5FD3A6]" aria-hidden={true} />
          </div>
          <p className="text-[28px] font-bold leading-none tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
            {eligibleAssignments.length} bài
          </p>
        </article>
      </section>

      <QueryState
        isLoading={assignmentsQuery.isLoading || profileQuery.isLoading}
        isError={assignmentsQuery.isError}
        error={assignmentsQuery.error}
        onRetry={() => void assignmentsQuery.refetch()}
        loadingLabel="Đang tải danh sách bài tập..."
      >
        <ExtensionRequestForm
          key={`${initialSelectedId}-${eligibleAssignments.length}`}
          eligibleAssignments={eligibleAssignments}
          initialSelectedId={initialSelectedId}
          usedThisMonth={usedThisMonth}
          maxPerMonth={maxPerMonth}
          nowMs={nowMs}
        />
      </QueryState>

      <section aria-label="Lịch sử yêu cầu gia hạn" className="space-y-3">
        <h2 className="text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]">
          Lịch sử yêu cầu gia hạn
        </h2>
        <DataTable
          caption="Danh sách các yêu cầu gia hạn bạn đã gửi trong hệ thống"
          columns={EXTENSION_COLUMNS}
          rows={rows}
          getRowKey={(row) => row.id}
          isLoading={extensionsQuery.isLoading}
          isError={extensionsQuery.isError}
          error={extensionsQuery.error}
          onRetry={() => void extensionsQuery.refetch()}
          emptyTitle="Chưa có yêu cầu gia hạn nào"
          emptyDescription="Khi bạn gửi đơn xin gia hạn cho bài tập chưa đạt, trạng thái phê duyệt sẽ hiển thị tại đây."
        />
        {extensionsQuery.data && extensionsQuery.data.totalPages > 1 ? (
          <Pagination
            page={extensionsQuery.data.page}
            totalPages={extensionsQuery.data.totalPages}
            totalItems={extensionsQuery.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </section>
    </div>
  );
}

export default function StudentExtensionsPage() {
  return (
    <Suspense
      fallback={
        <div className="lms-card text-sm text-slate-600">
          Đang tải trang gia hạn...
        </div>
      }
    >
      <ExtensionsContent />
    </Suspense>
  );
}

