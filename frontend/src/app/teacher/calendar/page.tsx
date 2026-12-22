"use client";

import Link from "next/link";
import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AlertCircle,
  BarChart3,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  Video,
} from "lucide-react";
import { LessonModal } from "@/components/teacher/lesson-modal";
import {
  buttonVariants,
  ConfirmDialog,
  MetaTag,
  ModalDialog,
  PageHeader,
  QueryState,
  StatusBadge,
  TabPanel,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { coursesApi, lessonsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { teacherKeys } from "@/lib/api/query-keys";
import {
  getExerciseTypeLabel,
  type Assignment,
  type Lesson,
  type UnifiedCalendarEvent,
} from "@/lib/api/types";
import { useCalendarMode, type CalendarMode } from "@/lib/hooks/use-calendar-mode";
import { isHttpsUrl } from "@/lib/sanitize/html";
import { fetchAllTeacherAssignments } from "@/lib/teacher/data-helpers";
import { computeLiveLessonStatus, isPastLesson } from "@/lib/time/lesson-status";
import { useNowMs } from "@/lib/time/use-now";
import {
  DEFAULT_TIMEZONE,
  addDaysToDateKey,
  formatDateKeyVi,
  formatVnDate,
  formatVnDateTime,
  formatVnTime,
  getMonthGridForDateKey,
  getVnDailyWindowSync,
  getWeekRangeForDateKey,
  getZonedDateParts,
  resolveZonedEventTime,
} from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

type CalendarLayer = "all" | "lessons" | "assignments" | "mock_exams";

const WEEKDAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

const MODE_TABS: readonly TabItem<CalendarMode>[] = [
  { id: "week", label: "Lịch tuần" },
  { id: "month", label: "Lịch tháng" },
];

function groupLessonsByDateKey(lessons: Lesson[]): {
  grouped: Map<string, Lesson[]>;
  invalidCount: number;
} {
  const grouped = new Map<string, Lesson[]>();
  let invalidCount = 0;

  const validLessons: Lesson[] = [];
  for (const lesson of lessons) {
    const rawTime = lesson.startTime || lesson.startAt;
    if (!rawTime || typeof rawTime !== "string" || rawTime.trim() === "") {
      invalidCount += 1;
      continue;
    }
    const ms = Date.parse(rawTime);
    if (Number.isNaN(ms)) {
      invalidCount += 1;
      continue;
    }
    validLessons.push(lesson);
  }

  validLessons.sort((a, b) => {
    const timeA = Date.parse(a.startTime || a.startAt || "");
    const timeB = Date.parse(b.startTime || b.startAt || "");
    return timeA - timeB;
  });

  for (const lesson of validLessons) {
    const rawTime = lesson.startTime || lesson.startAt || "";
    try {
      const key = getZonedDateParts(rawTime, DEFAULT_TIMEZONE).dateKey;
      const list = grouped.get(key) ?? [];
      list.push(lesson);
      grouped.set(key, list);
    } catch {
      invalidCount += 1;
    }
  }

  return { grouped, invalidCount };
}

function groupMockExamsByDateKey(
  events: UnifiedCalendarEvent[],
): Map<string, UnifiedCalendarEvent[]> {
  const grouped = new Map<string, UnifiedCalendarEvent[]>();
  const mockExams = events
    .filter((ev) => ev.kind === "MOCK_EXAM" && !Number.isNaN(Date.parse(ev.startAt)))
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));

  for (const ev of mockExams) {
    try {
      const key = getZonedDateParts(ev.startAt, DEFAULT_TIMEZONE).dateKey;
      const list = grouped.get(key) ?? [];
      list.push(ev);
      grouped.set(key, list);
    } catch {
      // Skip malformed dates
    }
  }
  return grouped;
}

function getAssignmentDateKey(assignment: Assignment): string | null {
  if (assignment.assignedDate && /^\d{4}-\d{2}-\d{2}/.test(assignment.assignedDate)) {
    return assignment.assignedDate.slice(0, 10);
  }
  const fallback = assignment.openAt || assignment.dueAt;
  if (!fallback) return null;
  const ms = Date.parse(fallback);
  if (Number.isNaN(ms)) return null;
  try {
    return getZonedDateParts(fallback, DEFAULT_TIMEZONE).dateKey;
  } catch {
    return null;
  }
}

function groupAssignmentsByDateKey(assignments: Assignment[]): Map<string, Assignment[]> {
  const grouped = new Map<string, Assignment[]>();
  const sorted = [...assignments].sort((a, b) => {
    const da = getAssignmentDateKey(a) ?? "";
    const db = getAssignmentDateKey(b) ?? "";
    if (da !== db) return da.localeCompare(db);
    return (a.title || "").localeCompare(b.title || "", "vi");
  });

  for (const asg of sorted) {
    const key = getAssignmentDateKey(asg);
    if (!key) continue;
    const list = grouped.get(key) ?? [];
    list.push(asg);
    grouped.set(key, list);
  }
  return grouped;
}

function getAssignmentLiveBadge(
  assignment: Assignment,
  nowMs: number,
): {
  status: "completed" | "passed" | "upcoming";
  label: string;
} {
  const openMs = new Date(
    assignment.openAt ??
      (assignment as unknown as Record<string, string>).availableAt ??
      "",
  ).getTime();
  const dueMs = new Date(
    assignment.dueAt ??
      (assignment as unknown as Record<string, string>).deadlineAt ??
      "",
  ).getTime();

  let liveStatus: string = assignment.status ?? "scheduled";
  if (!Number.isNaN(openMs) && !Number.isNaN(dueMs)) {
    if (nowMs < openMs) liveStatus = "scheduled";
    else if (nowMs >= openMs && nowMs < dueMs) liveStatus = "available";
    else liveStatus = "expired";
  }

  const status: "completed" | "passed" | "upcoming" =
    liveStatus === "closed" || liveStatus === "expired" || liveStatus === "completed"
      ? "completed"
      : liveStatus === "available" || liveStatus === "published"
        ? "passed"
        : "upcoming";

  const label =
    liveStatus === "closed" || liveStatus === "completed"
      ? "Đã đóng"
      : liveStatus === "expired"
        ? "Hết hạn"
        : liveStatus === "available" || liveStatus === "published"
          ? "Đang mở"
          : "Sắp mở";

  return { status, label };
}

function isSafeInternalHref(rawHref?: string | null): boolean {
  if (!rawHref) return false;
  const trimmed = rawHref.trim();
  return trimmed.startsWith("/") && !trimmed.startsWith("//");
}

async function fetchPaginatedLessons(
  query: { from: string; to: string; courseId?: string },
  maxPages = 10,
): Promise<Lesson[]> {
  const first = await lessonsApi.list({
    ...query,
    page: 1,
    limit: 100,
  });
  const items: Lesson[] = [...first.items];
  const lastPage = Math.min(Math.max(1, first.totalPages ?? 1), maxPages);
  for (let page = 2; page <= lastPage; page += 1) {
    const next = await lessonsApi.list({
      ...query,
      page,
      limit: 100,
    });
    items.push(...next.items);
  }
  return items;
}

function CompactAssignmentRow({
  assignment,
  nowMs,
}: {
  assignment: Assignment;
  nowMs: number;
}) {
  const badge = getAssignmentLiveBadge(assignment, nowMs);
  const asgId = assignment.id || (assignment as unknown as { _id?: string })._id || "";
  const dateKey = getAssignmentDateKey(assignment);

  return (
    <div className="flex flex-col justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5 text-[var(--text-primary)] sm:flex-row sm:items-center">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {dateKey ? (
            <span className="rounded-none bg-[var(--semantic-pass-bg)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--semantic-pass)]">
              {formatDateKeyVi(dateKey)}
            </span>
          ) : null}
          <MetaTag variant={assignment.exerciseType === "listening" ? "info" : "accent"}>
            {getExerciseTypeLabel(assignment.exerciseType)}
          </MetaTag>
          <StatusBadge status={badge.status} labelOverride={badge.label} />
        </div>
        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
          {assignment.title}
        </p>
        <p className="text-xs tabular-nums text-[var(--text-muted)]">
          {assignment.courseTitle ? `${assignment.courseTitle} · ` : ""}
          {`Mở ${formatVnDateTime(assignment.openAt)} · Hạn ${formatVnDateTime(assignment.dueAt)}`}
        </p>
      </div>
      <Link
        href={`/teacher/assignments/${encodeURIComponent(asgId)}/results`}
        className={buttonVariants({
          variant: "soft",
          size: "sm",
          className: "shrink-0 self-start sm:self-center",
        })}
      >
        <BarChart3 className="h-3.5 w-3.5" aria-hidden={true} />
        Kết quả
      </Link>
    </div>
  );
}

function TeacherLessonRowCard({
  lesson,
  nowMs,
  onSelectAttendance,
  onOpenCancel,
  onEdit,
  onDelete,
}: {
  lesson: Lesson;
  nowMs: number;
  onSelectAttendance: (lesson: Lesson) => void;
  onOpenCancel: (lesson: Lesson) => void;
  onEdit: (lesson: Lesson) => void;
  onDelete: (lesson: Lesson) => void;
}) {
  const liveStatus = computeLiveLessonStatus(lesson, nowMs);
  const safeMeetUrl =
    lesson.meetUrl && isHttpsUrl(lesson.meetUrl) ? lesson.meetUrl : null;
  const startIso = lesson.startTime || lesson.startAt;
  const endIso = lesson.endTime || lesson.endAt;
  const isCancelled = liveStatus === "cancelled";
  const isCompleted = liveStatus === "completed";

  return (
    <article className="flex flex-col gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 text-[var(--text-primary)]">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={liveStatus}
            labelOverride={isCancelled ? "Nghỉ" : undefined}
          />
          {lesson.isMakeup ? (
            <span className="rounded-none border border-[var(--brand-primary)]/35 bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
              Học bù
            </span>
          ) : null}
          {lesson.courseTitle ? (
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {lesson.courseTitle}
            </span>
          ) : null}
        </div>
        <h3
          className={cn(
            "text-base font-semibold text-[var(--text-primary)]",
            isCancelled && "line-through text-[var(--text-muted)]",
          )}
        >
          {lesson.title}
        </h3>
        <p className="text-xs tabular-nums text-[var(--text-secondary)]">
          {startIso && endIso && !Number.isNaN(Date.parse(startIso)) && !Number.isNaN(Date.parse(endIso))
            ? `${formatVnDate(startIso)} · ${formatVnTime(startIso)} – ${formatVnTime(endIso)} (GMT+7)`
            : "Chưa xác định thời gian"}
        </p>
        {lesson.cancelReason ? (
          <p className="text-xs text-[var(--semantic-error)]">
            {`Lý do nghỉ: ${lesson.cancelReason}`}
          </p>
        ) : null}
        {lesson.meetUrl && !safeMeetUrl ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--semantic-warn)]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            Liên kết Google Meet bị chặn do không đúng định dạng HTTPS an toàn.
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
        {!isCancelled && !isCompleted && safeMeetUrl ? (
          <a
            href={safeMeetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({
              variant: "soft",
              size: "sm",
              className: "min-h-[38px]",
            })}
          >
            Vào lớp
            <ExternalLink className="h-3.5 w-3.5" aria-hidden={true} />
          </a>
        ) : null}

        {!isCancelled ? (
          <button
            type="button"
            onClick={() => onSelectAttendance(lesson)}
            className={buttonVariants({
              variant: "secondary",
              size: "sm",
              className: "min-h-[38px]",
            })}
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden={true} />
            Điểm danh
          </button>
        ) : null}

        {!isCancelled && !isCompleted ? (
          <button
            type="button"
            onClick={() => onOpenCancel(lesson)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-none border border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] px-3 text-xs font-semibold text-[var(--semantic-warn)] transition-colors hover:opacity-90"
          >
            <CalendarOff className="h-3.5 w-3.5" aria-hidden={true} />
            Báo nghỉ
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => onEdit(lesson)}
          aria-label={`Chỉnh sửa: ${lesson.title}`}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-page)]"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden={true} />
          Sửa
        </button>

        <button
          type="button"
          onClick={() => onDelete(lesson)}
          aria-label={`Xóa: ${lesson.title}`}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-none border border-[var(--semantic-error)]/35 bg-[var(--surface-card)] px-3 text-xs font-semibold text-[var(--semantic-error)] hover:bg-[var(--semantic-error-bg)]"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
          Xóa
        </button>
      </div>
    </article>
  );
}

interface CancelLessonModalProps {
  lesson: Lesson | null;
  onClose: () => void;
  onCancelled: (message: string) => void;
}

function CancelAndMakeupModal({
  lesson,
  onClose,
  onCancelled,
}: CancelLessonModalProps) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [makeupTitle, setMakeupTitle] = useState("");
  const [makeupDateKey, setMakeupDateKey] = useState("");
  const [makeupStartHm, setMakeupStartHm] = useState("");
  const [makeupEndHm, setMakeupEndHm] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const cancelMutation = useMutation({
    mutationFn: async ({
      target,
      reasonText,
      makeup,
    }: {
      target: Lesson;
      reasonText: string;
      makeup: { title: string; dateKey: string; startHm: string; endHm: string } | null;
    }) => {
      let makeupStartAt: string | undefined;
      let makeupEndAt: string | undefined;

      if (makeup) {
        const [startResolved, endResolved] = await Promise.all([
          resolveZonedEventTime(makeup.dateKey, makeup.startHm, DEFAULT_TIMEZONE),
          resolveZonedEventTime(makeup.dateKey, makeup.endHm, DEFAULT_TIMEZONE),
        ]);
        makeupStartAt = startResolved.isoUtc;
        makeupEndAt = endResolved.isoUtc;
      }

      return lessonsApi.cancelLesson(target.id, {
        ...(reasonText ? { reason: reasonText } : {}),
        ...(makeupStartAt && makeupEndAt
          ? {
              makeupStartAt,
              makeupEndAt,
              ...(makeup?.title ? { makeupTitle: makeup.title } : {}),
            }
          : {}),
      });
    },
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["teacher", "lessons"] });
      await queryClient.invalidateQueries({ queryKey: ["teacher", "calendar-feed"] });
      await queryClient.invalidateQueries({ queryKey: ["teacher", "lesson-attendance"] });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard });
      const msg = res.makeupLesson
        ? `Đã báo nghỉ buổi học và tạo lịch học bù "${res.makeupLesson.title}".`
        : `Đã báo nghỉ buổi "${res.title}". Buổi nghỉ không tính vắng cho học viên.`;
      onCancelled(msg);
      onClose();
    },
    onError: (err) => {
      setFormError(getFriendlyErrorMessage(err));
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!lesson) return;

    const trimmedReason = reason.trim();
    const trimmedTitle = makeupTitle.trim();
    const trimmedDate = makeupDateKey.trim();
    const trimmedStart = makeupStartHm.trim();
    const trimmedEnd = makeupEndHm.trim();
    const hasAnyMakeupField = Boolean(
      trimmedTitle || trimmedDate || trimmedStart || trimmedEnd,
    );

    if (hasAnyMakeupField) {
      if (!trimmedDate || !trimmedStart || !trimmedEnd) {
        setFormError(
          "Vui lòng nhập đầy đủ ngày học bù, giờ bắt đầu và giờ kết thúc học bù.",
        );
        return;
      }
      if (trimmedStart >= trimmedEnd) {
        setFormError("Giờ kết thúc buổi học bù phải sau giờ bắt đầu.");
        return;
      }
    }

    setFormError(null);
    cancelMutation.mutate({
      target: lesson,
      reasonText: trimmedReason,
      makeup: hasAnyMakeupField
        ? {
            title: trimmedTitle,
            dateKey: trimmedDate,
            startHm: trimmedStart,
            endHm: trimmedEnd,
          }
        : null,
    });
  };

  return (
    <ModalDialog
      open={Boolean(lesson)}
      onClose={onClose}
      size="lg"
      title="Báo nghỉ & xếp lịch học bù"
      description="Buổi giảng viên cho nghỉ sẽ hiển thị 'Nghỉ' và không tính vắng cho học viên."
    >
      {lesson ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3.5 text-sm">
            <p className="font-semibold text-[var(--text-primary)]">{lesson.title}</p>
            <p className="mt-0.5 text-xs tabular-nums text-[var(--text-secondary)]">
              {lesson.courseTitle ? `${lesson.courseTitle} · ` : ""}
              {formatVnDateTime(lesson.startTime || lesson.startAt || "")} (GMT+7)
            </p>
          </div>

          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-none border border-[var(--semantic-error)]/40 bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-error)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
              <span>{formError}</span>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="cancel-lesson-reason"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Lý do nghỉ (tùy chọn)
            </label>
            <textarea
              id="cancel-lesson-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: Giáo viên bận công tác đột xuất..."
              className="lms-input mt-1.5 w-full rounded-none text-sm"
            />
          </div>

          <fieldset className="space-y-3 rounded-none border border-[var(--border-subtle)] p-4">
            <legend className="px-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Xếp lịch học bù (tùy chọn)
            </legend>

            <div>
              <label
                htmlFor="makeup-title"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Tiêu đề buổi học bù
              </label>
              <input
                id="makeup-title"
                type="text"
                value={makeupTitle}
                onChange={(e) => setMakeupTitle(e.target.value)}
                placeholder={`VD: Học bù: ${lesson.title}`}
                className="lms-input mt-1.5 w-full rounded-none text-sm"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="makeup-date"
                  className="block text-sm font-medium text-[var(--text-primary)]"
                >
                  Ngày học bù
                </label>
                <input
                  id="makeup-date"
                  type="date"
                  value={makeupDateKey}
                  onChange={(e) => setMakeupDateKey(e.target.value)}
                  className="lms-input mt-1.5 w-full rounded-none text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="makeup-start"
                  className="block text-sm font-medium text-[var(--text-primary)]"
                >
                  Giờ bắt đầu học bù
                </label>
                <input
                  id="makeup-start"
                  type="time"
                  value={makeupStartHm}
                  onChange={(e) => setMakeupStartHm(e.target.value)}
                  className="lms-input mt-1.5 w-full rounded-none text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="makeup-end"
                  className="block text-sm font-medium text-[var(--text-primary)]"
                >
                  Giờ kết thúc học bù
                </label>
                <input
                  id="makeup-end"
                  type="time"
                  value={makeupEndHm}
                  onChange={(e) => setMakeupEndHm(e.target.value)}
                  className="lms-input mt-1.5 w-full rounded-none text-sm"
                />
              </div>
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={cancelMutation.isPending}
              className={buttonVariants({ variant: "danger", size: "md" })}
            >
              {cancelMutation.isPending ? "Đang xử lý..." : "Xác nhận báo nghỉ"}
            </button>
          </div>
        </form>
      ) : null}
    </ModalDialog>
  );
}

export default function TeacherCalendarPage() {
  const tabsPrefix = useId();
  const queryClient = useQueryClient();
  const nowMs = useNowMs(30_000);
  const todayKey = getZonedDateParts(nowMs, DEFAULT_TIMEZONE).dateKey;
  const attendanceCardRef = useRef<HTMLElement | null>(null);

  const [showPastLessons, setShowPastLessons] = useState(false);
  const [deletingLesson, setDeletingLesson] = useState<Lesson | null>(null);
  const [cancellingLesson, setCancellingLesson] = useState<Lesson | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [manualAttendanceLessonId, setManualAttendanceLessonId] = useState<string | null>(
    null,
  );
  const [mode, setMode] = useCalendarMode("ielts_teacher_calendar_mode", "week");
  const [layer, setLayer] = useState<CalendarLayer>("all");
  const [anchorDateKey, setAnchorDateKey] = useState<string>(() => todayKey);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => todayKey);
  const [courseFilter, setCourseFilter] = useState<string>("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [modalNonce, setModalNonce] = useState(0);

  const deleteLessonMutation = useMutation({
    mutationFn: (id: string) => lessonsApi.remove(id),
    onSuccess: async () => {
      setDeletingLesson(null);
      await queryClient.invalidateQueries({ queryKey: ["teacher", "lessons"] });
      await queryClient.invalidateQueries({ queryKey: ["teacher", "calendar-feed"] });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard });
    },
  });

  const coursesQuery = useQuery({
    queryKey: teacherKeys.courses("all", "", 1),
    queryFn: () => coursesApi.list({ limit: 100 }),
  });

  const assignmentsQuery = useQuery({
    queryKey: teacherKeys.assignmentsRoot,
    queryFn: () => fetchAllTeacherAssignments(coursesQuery.data?.items),
    enabled: coursesQuery.isSuccess,
  });

  const weekRange = useMemo(() => getWeekRangeForDateKey(anchorDateKey), [anchorDateKey]);
  const monthGrid = useMemo(() => getMonthGridForDateKey(anchorDateKey), [anchorDateKey]);

  const activeRange =
    mode === "week"
      ? { from: weekRange.fromUtcIso, to: weekRange.toUtcIso }
      : { from: monthGrid.fromUtcIso, to: monthGrid.toUtcIso };

  const recentPastWindow = useMemo(() => {
    const startKey = addDaysToDateKey(todayKey, -21);
    const from = getVnDailyWindowSync(startKey, "00:00", 24).startUtcIso;
    const to = getVnDailyWindowSync(todayKey, "00:00", 24).endExclusiveUtcIso;
    return { from, to };
  }, [todayKey]);

  const upcomingWindow = useMemo(() => {
    const startKey = addDaysToDateKey(todayKey, -1);
    const endKey = addDaysToDateKey(todayKey, 30);
    const from = getVnDailyWindowSync(startKey, "00:00", 24).startUtcIso;
    const to = getVnDailyWindowSync(endKey, "00:00", 24).endExclusiveUtcIso;
    return { from, to };
  }, [todayKey]);

  const lessonsQuery = useQuery({
    queryKey: teacherKeys.lessons(
      activeRange.from,
      activeRange.to,
      courseFilter || undefined,
    ),
    queryFn: () =>
      lessonsApi.list({
        from: activeRange.from,
        to: activeRange.to,
        courseId: courseFilter || undefined,
        limit: 100,
      }),
    placeholderData: keepPreviousData,
  });

  const recentPastLessonsQuery = useQuery({
    queryKey: [
      "teacher",
      "lessons",
      "recent-past",
      todayKey,
      courseFilter || "all",
    ],
    queryFn: () =>
      fetchPaginatedLessons({
        from: recentPastWindow.from,
        to: recentPastWindow.to,
        courseId: courseFilter || undefined,
      }),
    staleTime: 30_000,
  });

  const upcomingLessonsQuery = useQuery({
    queryKey: [
      "teacher",
      "lessons",
      "upcoming-spotlight",
      todayKey,
      courseFilter || "all",
    ],
    queryFn: () =>
      fetchPaginatedLessons({
        from: upcomingWindow.from,
        to: upcomingWindow.to,
        courseId: courseFilter || undefined,
      }),
    staleTime: 30_000,
  });

  const calendarFeedQuery = useQuery({
    queryKey: [
      "teacher",
      "calendar-feed",
      activeRange.from,
      activeRange.to,
      courseFilter || "all",
    ],
    queryFn: () =>
      lessonsApi.getCalendarFeed({
        from: activeRange.from,
        to: activeRange.to,
        courseId: courseFilter || undefined,
      }),
    retry: false,
    placeholderData: keepPreviousData,
  });

  const courses = useMemo(() => coursesQuery.data?.items ?? [], [coursesQuery.data]);
  const allLessons = useMemo(() => lessonsQuery.data?.items ?? [], [lessonsQuery.data]);
  const combinedLessons = useMemo(() => {
    const byId = new Map<string, Lesson>();
    for (const l of recentPastLessonsQuery.data ?? []) byId.set(l.id, l);
    for (const l of upcomingLessonsQuery.data ?? []) byId.set(l.id, l);
    for (const l of allLessons) byId.set(l.id, l);
    return Array.from(byId.values());
  }, [recentPastLessonsQuery.data, upcomingLessonsQuery.data, allLessons]);

  const nextTeachingLesson = useMemo(() => {
    const upcoming = combinedLessons
      .filter((l) => {
        const st = computeLiveLessonStatus(l, nowMs);
        return st === "scheduled" || st === "live";
      })
      .sort(
        (a, b) =>
          Date.parse(a.startTime || a.startAt || "") -
          Date.parse(b.startTime || b.startAt || ""),
      );
    return upcoming[0] ?? null;
  }, [combinedLessons, nowMs]);

  const recentCompletedLesson = useMemo(() => {
    const completed = combinedLessons
      .filter((l) => computeLiveLessonStatus(l, nowMs) === "completed")
      .sort(
        (a, b) =>
          Date.parse(b.startTime || b.startAt || "") -
          Date.parse(a.startTime || a.startAt || ""),
      );
    if (completed[0]) return completed[0];
    const live = combinedLessons.filter(
      (l) => computeLiveLessonStatus(l, nowMs) === "live",
    );
    return live[0] ?? null;
  }, [combinedLessons, nowMs]);

  const activeAttendanceLessonId =
    manualAttendanceLessonId ?? recentCompletedLesson?.id ?? null;

  const activeAttendanceLesson = useMemo(
    () =>
      activeAttendanceLessonId
        ? combinedLessons.find((l) => l.id === activeAttendanceLessonId) ?? null
        : null,
    [combinedLessons, activeAttendanceLessonId],
  );

  const attendanceQueryKey = useMemo(
    () => ["teacher", "lesson-attendance", activeAttendanceLessonId] as const,
    [activeAttendanceLessonId],
  );

  const attendanceQuery = useQuery({
    queryKey: attendanceQueryKey,
    queryFn: () => lessonsApi.getAttendance(activeAttendanceLessonId!),
    enabled: Boolean(activeAttendanceLessonId),
    retry: false,
  });

  const updateAttendanceMutation = useMutation({
    mutationFn: ({
      lessonId,
      absentStudentIds,
    }: {
      lessonId: string;
      absentStudentIds: string[];
    }) => lessonsApi.updateAttendance(lessonId, { absentStudentIds }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(
        ["teacher", "lesson-attendance", updated.lessonId],
        updated,
      );
      await queryClient.invalidateQueries({ queryKey: ["teacher", "lessons"] });
      await queryClient.invalidateQueries({ queryKey: ["teacher", "calendar-feed"] });
    },
  });

  const handleToggleStudentAbsent = (targetStudentId: string) => {
    const summary = attendanceQuery.data;
    if (!summary || summary.status === "cancelled" || updateAttendanceMutation.isPending) {
      return;
    }
    const currentAbsentIds = summary.students
      .filter((s) => s.isAbsent)
      .map((s) => s.studentId);
    const nextAbsentIds = currentAbsentIds.includes(targetStudentId)
      ? currentAbsentIds.filter((id) => id !== targetStudentId)
      : [...currentAbsentIds, targetStudentId];

    updateAttendanceMutation.mutate({
      lessonId: summary.lessonId,
      absentStudentIds: nextAbsentIds,
    });
  };

  const handleJumpToAttendance = (lesson: Lesson) => {
    setManualAttendanceLessonId(lesson.id);
    attendanceCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const hiddenPastCount = useMemo(
    () => allLessons.filter((l) => isPastLesson(l, nowMs)).length,
    [allLessons, nowMs],
  );
  const lessons = useMemo(
    () =>
      showPastLessons
        ? allLessons
        : allLessons.filter((l) => !isPastLesson(l, nowMs)),
    [allLessons, showPastLessons, nowMs],
  );
  const { grouped: lessonsByDate, invalidCount } = useMemo(
    () => groupLessonsByDateKey(lessons),
    [lessons],
  );

  const mockExamsByDate = useMemo(
    () => groupMockExamsByDateKey(calendarFeedQuery.data?.events ?? []),
    [calendarFeedQuery.data],
  );
  const allMockExamsCount = useMemo(
    () =>
      (calendarFeedQuery.data?.events ?? []).filter((ev) => ev.kind === "MOCK_EXAM")
        .length,
    [calendarFeedQuery.data],
  );

  const filteredAssignments = useMemo(() => {
    const items = assignmentsQuery.data ?? [];
    if (!courseFilter) return items;
    return items.filter((a) => {
      const aCourseId =
        typeof a.courseId === "object" && a.courseId !== null
          ? (a.courseId as { id?: string; _id?: string }).id ||
            (a.courseId as { id?: string; _id?: string })._id
          : a.courseId;
      return String(aCourseId) === String(courseFilter);
    });
  }, [assignmentsQuery.data, courseFilter]);

  const assignmentsByDate = useMemo(
    () => groupAssignmentsByDateKey(filteredAssignments),
    [filteredAssignments],
  );

  const weekAssignments = useMemo(() => {
    const list: Assignment[] = [];
    for (const key of weekRange.dateKeys) {
      const dayItems = assignmentsByDate.get(key);
      if (dayItems) list.push(...dayItems);
    }
    return list;
  }, [weekRange.dateKeys, assignmentsByDate]);

  const weekMockExams = useMemo(() => {
    const list: UnifiedCalendarEvent[] = [];
    for (const key of weekRange.dateKeys) {
      const dayItems = mockExamsByDate.get(key);
      if (dayItems) list.push(...dayItems);
    }
    return list;
  }, [weekRange.dateKeys, mockExamsByDate]);

  const monthAssignmentCount = useMemo(() => {
    let count = 0;
    for (const cell of monthGrid.cells) {
      count += assignmentsByDate.get(cell.dateKey)?.length ?? 0;
    }
    return count;
  }, [monthGrid.cells, assignmentsByDate]);

  const activeRangeAssignmentCount =
    mode === "week" ? weekAssignments.length : monthAssignmentCount;

  const showLessons = layer === "all" || layer === "lessons";
  const showAssignments = layer === "all" || layer === "assignments";
  const showMockExams = layer === "all" || layer === "mock_exams";

  const openCreateModal = () => {
    setEditingLesson(null);
    setModalNonce((n) => n + 1);
    setModalOpen(true);
  };

  const openEditModal = (lesson: Lesson) => {
    setEditingLesson(lesson);
    setModalNonce((n) => n + 1);
    setModalOpen(true);
  };

  const handleNavigate = (direction: -1 | 1) => {
    if (mode === "week") {
      setAnchorDateKey((prev) => addDaysToDateKey(prev, direction * 7));
    } else {
      const nextMonth = monthGrid.month + direction;
      const date = new Date(Date.UTC(monthGrid.year, nextMonth - 1, 1));
      const y = date.getUTCFullYear();
      const m = String(date.getUTCMonth() + 1).padStart(2, "0");
      const firstOfMonth = `${y}-${m}-01`;
      setAnchorDateKey(firstOfMonth);
      setSelectedDayKey(firstOfMonth);
    }
  };

  const rangeHeading =
    mode === "week"
      ? `Tuần ${formatDateKeyVi(weekRange.dateKeys[0]!)} – ${formatDateKeyVi(
          weekRange.dateKeys[6]!,
        )}`
      : `Tháng ${String(monthGrid.month).padStart(2, "0")}/${monthGrid.year}`;

  const selectedDayLessons = lessonsByDate.get(selectedDayKey) ?? [];
  const selectedDayAssignments = assignmentsByDate.get(selectedDayKey) ?? [];
  const selectedDayMockExams = mockExamsByDate.get(selectedDayKey) ?? [];
  const nextSafeMeetUrl =
    nextTeachingLesson?.meetUrl && isHttpsUrl(nextTeachingLesson.meetUrl)
      ? nextTeachingLesson.meetUrl
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Lịch giảng dạy"
        title="& Điểm danh"
        subtitle="Theo dõi buổi dạy trực tuyến, báo nghỉ kèm học bù, điểm danh 1 chạm và lịch giao bài theo múi giờ Việt Nam (GMT+7)."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/teacher/assignments/new"
              className={buttonVariants({ variant: "soft", size: "md" })}
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              Giao bài tập
            </Link>
            <button
              type="button"
              onClick={openCreateModal}
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <Plus className="h-4 w-4" aria-hidden={true} />
              Lên lịch buổi học
            </button>
          </div>
        }
      />

      {statusNotice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-none border border-[var(--semantic-pass)]/40 bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm font-medium text-[var(--semantic-pass)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
            {statusNotice}
          </span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-xs font-semibold underline underline-offset-2"
          >
            Đóng
          </button>
        </div>
      ) : null}

      {/* Top dual cards: Dark Next Teaching Session + 1-Click Attendance */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section
          aria-label="Buổi dạy tiếp theo"
          className="rise-chamfer-32 relative flex flex-col justify-between gap-5 overflow-hidden rounded-none bg-[var(--night-card)] p-6 text-white lg:col-span-5"
        >
          <div
            aria-hidden={true}
            className="pointer-events-none absolute -right-12 -bottom-12 h-36 w-36 rotate-45 bg-[#5538EE]/25"
          />
          <div
            aria-hidden={true}
            className="pointer-events-none absolute right-0 bottom-0 h-1.5 w-24 bg-[#5538EE]"
          />

          <div className="relative space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-[-0.01em] text-white">
                Buổi dạy tiếp theo
              </h2>
              {nextTeachingLesson?.isMakeup ? (
                <span className="rounded-none border border-[#A998FF]/40 bg-[#5538EE]/30 px-2 py-0.5 text-[11px] font-semibold text-[#ECE9FD]">
                  Học bù
                </span>
              ) : null}
            </div>

            {nextTeachingLesson ? (
              <div className="space-y-2">
                <p className="text-[36px] leading-[42px] font-light tracking-[-0.03em] tabular-nums text-white">
                  {formatVnTime(nextTeachingLesson.startTime || nextTeachingLesson.startAt || "")}
                </p>
                <p className="text-sm font-semibold text-[#ECE9FD]">
                  {nextTeachingLesson.title}
                </p>
                <p className="text-xs tabular-nums text-[#C9C7D1]">
                  {`${formatVnDate(nextTeachingLesson.startTime || nextTeachingLesson.startAt || "")} · ${formatVnTime(nextTeachingLesson.startTime || nextTeachingLesson.startAt || "")} – ${formatVnTime(nextTeachingLesson.endTime || nextTeachingLesson.endAt || "")} (GMT+7)`}
                </p>
                {nextTeachingLesson.courseTitle ? (
                  <p className="text-xs text-[#C9C7D1]">{nextTeachingLesson.courseTitle}</p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-2xl font-light text-white">Chưa có buổi dạy sắp tới</p>
                <p className="text-xs text-[#C9C7D1]">
                  Lên lịch buổi học mới để học viên nhìn thấy trong lịch học hợp nhất.
                </p>
              </div>
            )}
          </div>

          <div className="relative flex flex-col gap-2.5 border-t border-white/15 pt-4 sm:flex-row">
            {nextTeachingLesson ? (
              <>
                {nextTeachingLesson.meetUrl && !nextSafeMeetUrl ? (
                  <p className="flex flex-1 items-center gap-1.5 text-xs text-[#F2BD55]">
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden={true} />
                    Liên kết Google Meet không đúng định dạng HTTPS an toàn.
                  </p>
                ) : nextSafeMeetUrl ? (
                  <a
                    href={nextSafeMeetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-none px-4 py-2.5 text-sm font-medium no-underline"
                  >
                    <span>Vào lớp</span>
                    <ExternalLink className="h-4 w-4" aria-hidden={true} />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex min-h-[44px] flex-1 cursor-not-allowed items-center justify-center rounded-none border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-medium text-[#C9C7D1]"
                  >
                    Chưa cập nhật liên kết Meet
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCancellingLesson(nextTeachingLesson)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-none border border-white/30 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
                >
                  <CalendarOff className="h-4 w-4" aria-hidden={true} />
                  Báo nghỉ buổi này
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={openCreateModal}
                className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none px-4 py-2.5 text-sm font-medium"
              >
                <Plus className="h-4 w-4" aria-hidden={true} />
                Lên lịch buổi học
              </button>
            )}
          </div>
        </section>

        {/* 1-Click Attendance Card */}
        <section
          ref={attendanceCardRef}
          aria-label="Điểm danh buổi gần nhất"
          className="rise-chamfer-16 flex flex-col justify-between gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)] lg:col-span-7"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                  Điểm danh buổi gần nhất
                </h2>
                {activeAttendanceLesson ? (
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                    {`${activeAttendanceLesson.title} · ${formatVnDate(activeAttendanceLesson.startTime || activeAttendanceLesson.startAt || "")}`}
                  </p>
                ) : null}
              </div>

              {manualAttendanceLessonId &&
              recentCompletedLesson &&
              manualAttendanceLessonId !== recentCompletedLesson.id ? (
                <button
                  type="button"
                  onClick={() => setManualAttendanceLessonId(null)}
                  className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  Về buổi gần nhất
                </button>
              ) : null}
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              Hết buổi, hệ thống tự ghi có mặt. Bấm tên học viên vắng để đổi.
            </p>

            {!activeAttendanceLessonId ? (
              <div className="rounded-none border border-dashed border-[var(--border-subtle)] px-4 py-6 text-sm text-[var(--text-muted)]">
                Chưa có buổi học đã kết thúc để điểm danh.
              </div>
            ) : attendanceQuery.isLoading ? (
              <div className="lms-shimmer h-24 rounded-none bg-[var(--surface-page)]" />
            ) : attendanceQuery.isError ? (
              <div
                role="alert"
                className="rounded-none border border-[var(--semantic-error)]/35 bg-[var(--semantic-error-bg)] px-4 py-3 text-xs text-[var(--semantic-error)]"
              >
                {getFriendlyErrorMessage(attendanceQuery.error)}
              </div>
            ) : attendanceQuery.data ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--border-subtle)] py-2.5">
                  <p className="text-base font-semibold tabular-nums text-[var(--text-primary)]">
                    {`${attendanceQuery.data.presentCount} có mặt · ${attendanceQuery.data.absentCount} vắng`}
                  </p>
                  {updateAttendanceMutation.isPending ? (
                    <span className="text-xs font-medium text-[var(--accent-primary)]">
                      Đang lưu điểm danh...
                    </span>
                  ) : attendanceQuery.data.attendanceUpdatedAt ? (
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      {`Cập nhật ${formatVnDateTime(attendanceQuery.data.attendanceUpdatedAt)}`}
                    </span>
                  ) : null}
                </div>

                {updateAttendanceMutation.isError ? (
                  <p
                    role="alert"
                    className="text-xs font-medium text-[var(--semantic-error)]"
                  >
                    {getFriendlyErrorMessage(updateAttendanceMutation.error)}
                  </p>
                ) : null}

                {attendanceQuery.data.students.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Khóa học này chưa có học viên đang theo học.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {attendanceQuery.data.students.map((student) => (
                      <button
                        key={student.studentId}
                        type="button"
                        aria-pressed={student.isAbsent}
                        disabled={
                          updateAttendanceMutation.isPending ||
                          attendanceQuery.data.status === "cancelled"
                        }
                        onClick={() => handleToggleStudentAbsent(student.studentId)}
                        className={cn(
                          "inline-flex min-h-[38px] items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                          student.isAbsent
                            ? "border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]"
                            : "border-[var(--semantic-pass)]/40 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)] hover:opacity-90",
                        )}
                      >
                        {student.isAbsent ? (
                          <UserX className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                        ) : (
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                        )}
                        <span>{student.fullName}</span>
                        <span className="sr-only">
                          {student.isAbsent ? " (Vắng)" : " (Có mặt)"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </section>
      </div>

      {invalidCount > 0 ? (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-none border border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--semantic-warn)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>
            {`Đã ẩn ${invalidCount} buổi học có định dạng thời gian không hợp lệ từ máy chủ để bảo đảm tính chính xác của lịch giảng dạy.`}
          </span>
        </div>
      ) : null}

      <Toolbar
        tabs={
          <Tabs
            idPrefix={tabsPrefix}
            ariaLabel="Chế độ xem lịch dạy"
            items={MODE_TABS}
            value={mode}
            onChange={setMode}
          />
        }
      >
        <select
          aria-label="Lọc theo khóa học"
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
          className="lms-input h-11 w-full rounded-none text-sm sm:w-48"
        >
          <option value="">Tất cả khóa học</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code} — {course.title}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleNavigate(-1)}
            aria-label={mode === "week" ? "Tuần trước" : "Tháng trước"}
            className={buttonVariants({
              variant: "secondary",
              size: "md",
              className: "h-11 min-h-11 w-11 p-0",
            })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden={true} />
          </button>
          <span className="inline-flex h-11 items-center gap-2 rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-3.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            <Calendar
              className="h-4 w-4 text-[var(--brand-primary)]"
              aria-hidden={true}
            />
            {rangeHeading}
          </span>
          <button
            type="button"
            onClick={() => handleNavigate(1)}
            aria-label={mode === "week" ? "Tuần sau" : "Tháng sau"}
            className={buttonVariants({
              variant: "secondary",
              size: "md",
              className: "h-11 min-h-11 w-11 p-0",
            })}
          >
            <ChevronRight className="h-4 w-4" aria-hidden={true} />
          </button>
          <button
            type="button"
            onClick={() => {
              setAnchorDateKey(todayKey);
              setSelectedDayKey(todayKey);
            }}
            className={buttonVariants({
              variant: "soft",
              size: "md",
              className: "h-11 min-h-11",
            })}
          >
            Hôm nay
          </button>
        </div>
      </Toolbar>

      {/* Layer filter & color legend */}
      <div
        role="group"
        aria-label="Lọc loại lịch hiển thị"
        className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLayer("all")}
            aria-pressed={layer === "all"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
              layer === "all"
                ? "border-[var(--border-strong)] bg-[var(--border-strong)] text-[var(--surface-card)]"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-page)]",
            )}
          >
            {`Tất cả (${lessons.length + activeRangeAssignmentCount + allMockExamsCount})`}
          </button>
          <button
            type="button"
            onClick={() => setLayer("lessons")}
            aria-pressed={layer === "lessons"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
              layer === "lessons"
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--semantic-info-bg)]",
            )}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-none",
                layer === "lessons" ? "bg-white" : "bg-[var(--brand-primary)]",
              )}
              aria-hidden={true}
            />
            {`Buổi học (${lessons.length})`}
          </button>
          <button
            type="button"
            onClick={() => setLayer("assignments")}
            aria-pressed={layer === "assignments"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
              layer === "assignments"
                ? "border-[var(--semantic-pass)] bg-[var(--semantic-pass)] text-white"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--semantic-pass-bg)]",
            )}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-none",
                layer === "assignments" ? "bg-white" : "bg-[var(--semantic-pass)]",
              )}
              aria-hidden={true}
            />
            {`Lịch giao bài (${activeRangeAssignmentCount})`}
          </button>
          <button
            type="button"
            onClick={() => setLayer("mock_exams")}
            aria-pressed={layer === "mock_exams"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
              layer === "mock_exams"
                ? "border-[var(--semantic-warn)] bg-[var(--semantic-warn)] text-white"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--semantic-warn-bg)]",
            )}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-none",
                layer === "mock_exams" ? "bg-white" : "bg-[var(--semantic-warn)]",
              )}
              aria-hidden={true}
            />
            {`Đề thi thử (${allMockExamsCount})`}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hiddenPastCount > 0 ? (
            <button
              type="button"
              onClick={() => setShowPastLessons((prev) => !prev)}
              aria-pressed={showPastLessons}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-none border px-2.5 py-1.5 text-xs font-semibold transition-colors",
                showPastLessons
                  ? "border-[var(--semantic-info)]/40 bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]"
                  : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-page)]",
              )}
            >
              {showPastLessons ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden={true} />
                  Ẩn buổi đã qua
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden={true} />
                  {`Hiện ${hiddenPastCount} buổi đã qua`}
                </>
              )}
            </button>
          ) : null}
        </div>
      </div>

      <QueryState
        isLoading={lessonsQuery.isLoading}
        isError={lessonsQuery.isError}
        error={lessonsQuery.error}
        onRetry={() => void lessonsQuery.refetch()}
        loadingLabel="Đang tải lịch dạy..."
      >
        <TabPanel idPrefix={tabsPrefix} value="week" activeValue={mode} className="space-y-6">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
            {weekRange.dateKeys.map((dateKey, idx) => {
              const dayLessons = showLessons ? lessonsByDate.get(dateKey) ?? [] : [];
              const dayAssignments = showAssignments
                ? assignmentsByDate.get(dateKey) ?? []
                : [];
              const dayMockExams = showMockExams
                ? mockExamsByDate.get(dateKey) ?? []
                : [];
              const isToday = dateKey === todayKey;
              const isEmpty =
                dayLessons.length === 0 &&
                dayAssignments.length === 0 &&
                dayMockExams.length === 0;
              return (
                <section
                  key={dateKey}
                  aria-label={`${WEEKDAY_SHORT[idx]} ${formatDateKeyVi(dateKey)}`}
                  className={cn(
                    "flex flex-col gap-2 rounded-none border p-3",
                    isToday
                      ? "border-[var(--brand-primary)] bg-[var(--surface-muted)]/60"
                      : "border-[var(--border-subtle)] bg-[var(--surface-card)]",
                  )}
                >
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                      {`${WEEKDAY_SHORT[idx]} · ${formatDateKeyVi(dateKey).slice(0, 5)}`}
                    </span>
                    {isToday ? (
                      <span className="rounded-none bg-[var(--brand-primary)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        Hôm nay
                      </span>
                    ) : null}
                  </div>
                  {isEmpty ? (
                    <p className="text-xs text-[var(--text-muted)]">Trống lịch</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {dayLessons.map((lesson) => {
                        const liveStatus = computeLiveLessonStatus(lesson, nowMs);
                        return (
                          <li key={`lesson-${lesson.id}`}>
                            <button
                              type="button"
                              onClick={() => openEditModal(lesson)}
                              className={cn(
                                "w-full rounded-none border p-2 text-left text-xs transition-colors",
                                liveStatus === "live"
                                  ? "border-[var(--semantic-pass)]/40 bg-[var(--semantic-pass-bg)]"
                                  : liveStatus === "completed" ||
                                      liveStatus === "cancelled"
                                    ? "border-[var(--border-subtle)] bg-[var(--surface-page)] text-[var(--text-muted)]"
                                    : "border-[var(--semantic-info)]/30 bg-[var(--semantic-info-bg)]",
                              )}
                            >
                              <p className="flex items-center justify-between gap-1 font-semibold tabular-nums text-[var(--semantic-info)]">
                                <span className="inline-flex items-center gap-1">
                                  <Video className="h-3 w-3 shrink-0" aria-hidden={true} />
                                  <span>
                                    {`${formatVnTime(lesson.startTime)} – ${formatVnTime(lesson.endTime)}`}
                                  </span>
                                </span>
                                {liveStatus === "live" ? (
                                  <span className="rounded-none bg-[var(--semantic-pass)] px-1 py-0.5 text-[9px] font-bold text-white">
                                    LIVE
                                  </span>
                                ) : liveStatus === "cancelled" ? (
                                  <span className="rounded-none bg-[var(--surface-subtle)] px-1 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                                    Nghỉ
                                  </span>
                                ) : null}
                              </p>
                              <p
                                className={cn(
                                  "mt-0.5 line-clamp-2 font-medium text-[var(--text-primary)]",
                                  liveStatus === "cancelled" && "line-through",
                                )}
                              >
                                {lesson.title}
                              </p>
                            </button>
                          </li>
                        );
                      })}
                      {dayMockExams.map((ev) => (
                        <li key={ev.id}>
                          <Link
                            href={
                              isSafeInternalHref(ev.ctaHref)
                                ? ev.ctaHref!
                                : "/teacher/mock-exams"
                            }
                            className="block w-full rounded-none border border-[var(--semantic-warn)]/35 bg-[var(--semantic-warn-bg)] p-2 text-left text-xs transition-colors hover:opacity-90"
                          >
                            <p className="flex items-center gap-1 font-semibold text-[var(--semantic-warn)]">
                              <FileCheck2
                                className="h-3 w-3 shrink-0"
                                aria-hidden={true}
                              />
                              <span>Đề thi thử</span>
                            </p>
                            <p className="mt-0.5 line-clamp-2 font-medium text-[var(--text-primary)]">
                              {ev.title}
                            </p>
                          </Link>
                        </li>
                      ))}
                      {dayAssignments.map((asg) => {
                        const asgId =
                          asg.id || (asg as unknown as { _id?: string })._id || "";
                        return (
                          <li key={`asg-${asgId}`}>
                            <Link
                              href={`/teacher/assignments/${encodeURIComponent(asgId)}/results`}
                              className="block w-full rounded-none border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] p-2 text-left text-xs transition-colors hover:opacity-90"
                            >
                              <p className="flex items-center gap-1 font-semibold text-[var(--semantic-pass)]">
                                <ClipboardList
                                  className="h-3 w-3 shrink-0"
                                  aria-hidden={true}
                                />
                                <span>{`BT ${getExerciseTypeLabel(asg.exerciseType)}`}</span>
                              </p>
                              <p className="mt-0.5 line-clamp-2 font-medium text-[var(--text-primary)]">
                                {asg.title}
                              </p>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>

          <div
            className={cn(
              "grid grid-cols-1 gap-6",
              showLessons && showAssignments && "lg:grid-cols-2",
            )}
          >
            {showLessons ? (
              <section aria-label="Danh sách buổi học trong tuần" className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                  <span
                    className="h-2.5 w-2.5 rounded-none bg-[var(--brand-primary)]"
                    aria-hidden={true}
                  />
                  {`Buổi học trong tuần (${lessons.length})`}
                </h2>
                {lessons.length === 0 ? (
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-sm text-[var(--text-muted)]">
                    {hiddenPastCount > 0 && !showPastLessons
                      ? `Tất cả ${hiddenPastCount} buổi học trong tuần này đã qua và đang được ẩn.`
                      : "Tuần này chưa có buổi học nào được lên lịch."}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {lessons.map((lesson) => (
                      <TeacherLessonRowCard
                        key={lesson.id}
                        lesson={lesson}
                        nowMs={nowMs}
                        onSelectAttendance={handleJumpToAttendance}
                        onOpenCancel={setCancellingLesson}
                        onEdit={openEditModal}
                        onDelete={setDeletingLesson}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            {showAssignments ? (
              <section aria-label="Lịch giao bài tập trong tuần" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                    <span
                      className="h-2.5 w-2.5 rounded-none bg-[var(--semantic-pass)]"
                      aria-hidden={true}
                    />
                    {`Lịch giao bài tập trong tuần (${weekAssignments.length})`}
                  </h2>
                  <Link
                    href="/teacher/assignments"
                    className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    Xem tất cả →
                  </Link>
                </div>
                {weekAssignments.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-sm text-[var(--text-muted)]">
                    <span>Tuần này chưa có bài tập nào được lên lịch giao.</span>
                    <Link
                      href="/teacher/assignments/new"
                      className={buttonVariants({ variant: "soft", size: "sm" })}
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden={true} />
                      Giao bài ngay
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {weekAssignments.map((asg) => (
                      <CompactAssignmentRow
                        key={asg.id || (asg as unknown as { _id?: string })._id}
                        assignment={asg}
                        nowMs={nowMs}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>

          {showMockExams && (layer === "mock_exams" || weekMockExams.length > 0) ? (
            <section aria-label="Đề thi thử trong tuần" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                  <span
                    className="h-2.5 w-2.5 rounded-none bg-[var(--semantic-warn)]"
                    aria-hidden={true}
                  />
                  {`Đề thi thử trong tuần (${weekMockExams.length})`}
                </h2>
                <Link
                  href="/teacher/mock-exams"
                  className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  Quản lý đề thi →
                </Link>
              </div>
              {weekMockExams.length === 0 ? (
                <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-sm text-[var(--text-muted)]">
                  Tuần này chưa có đề thi thử nào được lên lịch.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {weekMockExams.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-none border border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--semantic-warn)]">
                            <FileCheck2 className="h-3 w-3 shrink-0" aria-hidden={true} />
                            Đề thi thử
                          </span>
                          {ev.courseTitle ? (
                            <span className="text-xs font-medium text-[var(--text-muted)]">
                              {ev.courseTitle}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          {ev.title}
                        </p>
                        <p className="text-xs tabular-nums text-[var(--text-muted)]">
                          {`${formatVnDateTime(ev.startAt)} (GMT+7)`}
                        </p>
                      </div>
                      <Link
                        href={
                          isSafeInternalHref(ev.ctaHref)
                            ? ev.ctaHref!
                            : "/teacher/mock-exams"
                        }
                        className={buttonVariants({ variant: "soft", size: "sm" })}
                      >
                        {ev.ctaLabel || "Xem đề thi"}
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </TabPanel>

        <TabPanel idPrefix={tabsPrefix} value="month" activeValue={mode} className="space-y-6">
          <div className="overflow-x-auto rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)]">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] bg-[var(--surface-page)] text-center text-xs font-semibold text-[var(--text-secondary)]">
                {WEEKDAY_SHORT.map((dayLabel) => (
                  <div key={dayLabel} className="py-2.5">
                    {dayLabel}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthGrid.cells.map((cell) => {
                  const dayLessons = showLessons ? lessonsByDate.get(cell.dateKey) ?? [] : [];
                  const dayAssignments = showAssignments
                    ? assignmentsByDate.get(cell.dateKey) ?? []
                    : [];
                  const dayMockExams = showMockExams
                    ? mockExamsByDate.get(cell.dateKey) ?? []
                    : [];
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDayKey;
                  const totalItems =
                    dayLessons.length + dayAssignments.length + dayMockExams.length;
                  const visibleLessons = dayLessons.slice(0, 2);
                  const remainingAfterLessons = Math.max(0, 3 - visibleLessons.length);
                  const visibleMocks = dayMockExams.slice(0, remainingAfterLessons);
                  const remainingSlots = Math.max(
                    0,
                    remainingAfterLessons - visibleMocks.length,
                  );
                  const visibleAssignments = dayAssignments.slice(0, remainingSlots);
                  const hiddenCount =
                    totalItems -
                    visibleLessons.length -
                    visibleMocks.length -
                    visibleAssignments.length;

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => setSelectedDayKey(cell.dateKey)}
                      aria-pressed={isSelected}
                      aria-label={`${formatDateKeyVi(cell.dateKey)}, ${dayLessons.length} buổi học, ${dayAssignments.length} bài tập, ${dayMockExams.length} đề thi thử`}
                      className={cn(
                        "flex min-h-[96px] flex-col items-start gap-1 border-r border-b border-[var(--border-subtle)] p-2 text-left transition-colors hover:bg-[var(--surface-page)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]",
                        !cell.inCurrentMonth &&
                          "bg-[var(--surface-page)]/70 text-[var(--text-muted)]",
                        isSelected &&
                          "bg-[var(--surface-muted)] ring-2 ring-inset ring-[var(--brand-primary)]",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 items-center justify-center rounded-none text-xs font-semibold tabular-nums",
                          isToday
                            ? "bg-[var(--brand-primary)] text-white"
                            : cell.inCurrentMonth
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]",
                        )}
                      >
                        {Number(cell.dateKey.slice(8, 10))}
                      </span>
                      {visibleLessons.map((lesson) => (
                        <span
                          key={`m-l-${lesson.id}`}
                          className="w-full truncate rounded-none bg-[var(--semantic-info-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--semantic-info)]"
                        >
                          {`${formatVnTime(lesson.startTime)} ${lesson.title}`}
                        </span>
                      ))}
                      {visibleMocks.map((ev) => (
                        <span
                          key={`m-m-${ev.id}`}
                          className="w-full truncate rounded-none bg-[var(--semantic-warn-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--semantic-warn)]"
                        >
                          {`Thi: ${ev.title}`}
                        </span>
                      ))}
                      {visibleAssignments.map((asg) => {
                        const asgId =
                          asg.id || (asg as unknown as { _id?: string })._id || "";
                        return (
                          <span
                            key={`m-a-${asgId}`}
                            className="w-full truncate rounded-none bg-[var(--semantic-pass-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--semantic-pass)]"
                          >
                            {`BT: ${asg.title}`}
                          </span>
                        );
                      })}
                      {hiddenCount > 0 ? (
                        <span className="text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                          {`+${hiddenCount} mục khác`}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div
            className={cn(
              "grid grid-cols-1 gap-6",
              showLessons && showAssignments && "lg:grid-cols-2",
            )}
          >
            {showLessons ? (
              <section aria-label="Buổi học trong ngày" className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                  <span
                    className="h-2.5 w-2.5 rounded-none bg-[var(--brand-primary)]"
                    aria-hidden={true}
                  />
                  {`Buổi học ngày ${formatDateKeyVi(selectedDayKey)} (${selectedDayLessons.length})`}
                </h2>
                {selectedDayLessons.length === 0 ? (
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-sm text-[var(--text-muted)]">
                    {`Không có buổi học nào trong ngày ${formatDateKeyVi(selectedDayKey)}.`}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedDayLessons.map((lesson) => (
                      <TeacherLessonRowCard
                        key={lesson.id}
                        lesson={lesson}
                        nowMs={nowMs}
                        onSelectAttendance={handleJumpToAttendance}
                        onOpenCancel={setCancellingLesson}
                        onEdit={openEditModal}
                        onDelete={setDeletingLesson}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            {showAssignments ? (
              <section aria-label="Bài tập giao trong ngày" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                    <span
                      className="h-2.5 w-2.5 rounded-none bg-[var(--semantic-pass)]"
                      aria-hidden={true}
                    />
                    {`Bài tập giao ngày ${formatDateKeyVi(selectedDayKey)} (${selectedDayAssignments.length})`}
                  </h2>
                  <Link
                    href="/teacher/assignments/new"
                    className="text-xs font-semibold text-[var(--semantic-pass)] hover:underline"
                  >
                    + Giao bài
                  </Link>
                </div>
                {selectedDayAssignments.length === 0 ? (
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-sm text-[var(--text-muted)]">
                    {`Không có bài tập nào được giao trong ngày ${formatDateKeyVi(selectedDayKey)}.`}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {selectedDayAssignments.map((asg) => (
                      <CompactAssignmentRow
                        key={asg.id || (asg as unknown as { _id?: string })._id}
                        assignment={asg}
                        nowMs={nowMs}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>

          {showMockExams && selectedDayMockExams.length > 0 ? (
            <section aria-label="Đề thi thử trong ngày" className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                <span
                  className="h-2.5 w-2.5 rounded-none bg-[var(--semantic-warn)]"
                  aria-hidden={true}
                />
                {`Đề thi thử ngày ${formatDateKeyVi(selectedDayKey)} (${selectedDayMockExams.length})`}
              </h2>
              <div className="space-y-2.5">
                {selectedDayMockExams.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {ev.title}
                      </p>
                      <p className="text-xs tabular-nums text-[var(--text-muted)]">
                        {`${formatVnDateTime(ev.startAt)} (GMT+7)`}
                      </p>
                    </div>
                    <Link
                      href={
                        isSafeInternalHref(ev.ctaHref)
                          ? ev.ctaHref!
                          : "/teacher/mock-exams"
                      }
                      className={buttonVariants({ variant: "soft", size: "sm" })}
                    >
                      {ev.ctaLabel || "Xem đề thi"}
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </TabPanel>
      </QueryState>

      <LessonModal
        key={editingLesson?.id ?? `new-${modalNonce}`}
        open={modalOpen}
        courses={courses}
        initialLesson={editingLesson}
        defaultDateKey={selectedDayKey}
        onClose={() => setModalOpen(false)}
      />

      <CancelAndMakeupModal
        key={cancellingLesson?.id ?? "cancel-none"}
        lesson={cancellingLesson}
        onClose={() => setCancellingLesson(null)}
        onCancelled={(msg) => setStatusNotice(msg)}
      />

      <ConfirmDialog
        open={Boolean(deletingLesson)}
        variant="danger"
        title="Xóa buổi học đã tạo?"
        description={
          deletingLesson
            ? `Buổi học "${deletingLesson.title}" sẽ bị xóa vĩnh viễn khỏi lịch dạy và lịch học của học viên.`
            : ""
        }
        confirmLabel="Xóa buổi học"
        cancelLabel="Giữ lại"
        isSubmitting={deleteLessonMutation.isPending}
        onClose={() => setDeletingLesson(null)}
        onConfirm={() => {
          if (deletingLesson) {
            deleteLessonMutation.mutate(deletingLesson.id);
          }
        }}
      />
    </div>
  );
}
