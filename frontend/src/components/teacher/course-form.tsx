"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
  UserCheck,
  Video,
} from "lucide-react";
import { usersApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { CourseFormSchema } from "@/lib/api/schemas";
import type {
  Course,
  CourseFormat,
  CourseStatus,
  CourseWeeklySlot,
} from "@/lib/api/types";
import {
  addDaysToDateKey,
  DEFAULT_TIMEZONE,
  formatDateKeyVi,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

const WEEKDAY_OPTIONS: ReadonlyArray<{ value: number; shortLabel: string; label: string }> = [
  { value: 1, shortLabel: "T2", label: "Thứ 2" },
  { value: 2, shortLabel: "T3", label: "Thứ 3" },
  { value: 3, shortLabel: "T4", label: "Thứ 4" },
  { value: 4, shortLabel: "T5", label: "Thứ 5" },
  { value: 5, shortLabel: "T6", label: "Thứ 6" },
  { value: 6, shortLabel: "T7", label: "Thứ 7" },
  { value: 0, shortLabel: "CN", label: "Chủ nhật" },
];

export interface TeacherCardIdentity {
  id: string;
  fullName: string;
  email?: string;
  roles?: string[];
}

export interface CourseFormValues {
  code: string;
  title: string;
  description: string;
  courseType: CourseFormat;
  startBand: string;
  targetBand: string;
  status: CourseStatus;
  teacherId: string;
  timezone: string;
  startDate: string;
  endDate: string;
  defaultMeetUrl: string;
  weeklySchedule: CourseWeeklySlot[];
}

export interface CourseFormSubmitPayload {
  code: string;
  title: string;
  description?: string;
  courseType: CourseFormat;
  startBand: number;
  targetBand: number;
  status: CourseStatus;
  teacherId: string;
  timezone: string;
  startDate?: string | null;
  endDate?: string | null;
  defaultMeetUrl?: string | null;
  weeklySchedule?: CourseWeeklySlot[];
}

export interface CourseFormProps {
  mode: "create" | "edit";
  actorRole?: "teacher" | "admin";
  currentUserCard?: TeacherCardIdentity;
  initialCourse?: Course;
  defaultTeacherId?: string;
  isPending: boolean;
  serverError: unknown;
  submitLabel: string;
  onSubmit: (values: CourseFormSubmitPayload) => void | Promise<void>;
  onCancel?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GV";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function toVnCourseDateKey(raw?: string | null): string {
  if (!raw || !raw.trim()) return "";
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return "";
  return getZonedDateParts(parsed, DEFAULT_TIMEZONE).dateKey;
}

export function CourseForm({
  mode,
  actorRole = "admin",
  currentUserCard,
  initialCourse,
  defaultTeacherId = "",
  isPending,
  serverError,
  submitLabel,
  onSubmit,
  onCancel,
}: CourseFormProps) {
  const isTeacherCreating = actorRole === "teacher" && mode === "create";
  const isLockedPendingApproval =
    isTeacherCreating ||
    (actorRole === "teacher" && initialCourse?.status === "pending_approval");
  const showPendingApprovalOption =
    actorRole === "admin" && initialCourse?.status === "pending_approval";

  const normalizedInitialStatus: CourseStatus = isTeacherCreating
    ? "pending_approval"
    : initialCourse?.status === "draft"
      ? "active"
      : initialCourse?.status === "archived"
        ? "completed"
        : (initialCourse?.status ?? "active");

  const initialStartKey = useMemo(
    () => toVnCourseDateKey(initialCourse?.startDate),
    [initialCourse?.startDate],
  );
  const initialEndKey = useMemo(
    () => toVnCourseDateKey(initialCourse?.endDate),
    [initialCourse?.endDate],
  );
  const initialMeetUrl = useMemo(
    () => initialCourse?.defaultMeetUrl?.trim() ?? "",
    [initialCourse?.defaultMeetUrl],
  );

  const [values, setValues] = useState<CourseFormValues>(() => ({
    code: initialCourse?.code ?? "",
    title: initialCourse?.title ?? "",
    description: initialCourse?.description ?? "",
    courseType: initialCourse?.courseType ?? "group",
    startBand: String(initialCourse?.startBand ?? 5.0),
    targetBand: String(initialCourse?.targetBand ?? 6.5),
    status: normalizedInitialStatus,
    teacherId:
      initialCourse?.teacherId ||
      currentUserCard?.id ||
      defaultTeacherId,
    timezone: initialCourse?.timezone ?? DEFAULT_TIMEZONE,
    startDate: toVnCourseDateKey(initialCourse?.startDate),
    endDate: toVnCourseDateKey(initialCourse?.endDate),
    defaultMeetUrl: initialCourse?.defaultMeetUrl ?? "",
    weeklySchedule: initialCourse?.weeklySchedule?.map((s) => ({ ...s })) ?? [],
  }));

  const [teacherSearch, setTeacherSearch] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const teachersQuery = useQuery({
    queryKey: ["users", "teachers-cards"],
    queryFn: () => usersApi.listTeachers(),
  });

  const teacherCards = useMemo<TeacherCardIdentity[]>(() => {
    const map = new Map<string, TeacherCardIdentity>();
    if (currentUserCard?.id) {
      map.set(currentUserCard.id, currentUserCard);
    }
    if (initialCourse?.teacherId && initialCourse.teacherName) {
      map.set(initialCourse.teacherId, {
        id: initialCourse.teacherId,
        fullName: initialCourse.teacherName,
        roles: ["teacher"],
      });
    }
    for (const u of teachersQuery.data?.items ?? []) {
      map.set(u.id, {
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        roles: u.roles,
      });
    }
    const list = Array.from(map.values());
    if (!teacherSearch.trim()) return list;
    const kw = teacherSearch.trim().toLowerCase();
    return list.filter(
      (item) =>
        item.fullName.toLowerCase().includes(kw) ||
        (item.email?.toLowerCase().includes(kw) ?? false),
    );
  }, [currentUserCard, initialCourse, teacherSearch, teachersQuery.data?.items]);

  const effectiveTeacherId =
    actorRole === "teacher"
      ? currentUserCard?.id || values.teacherId || defaultTeacherId || teacherCards[0]?.id || ""
      : values.teacherId || defaultTeacherId || teacherCards[0]?.id || "";

  const updateField = <K extends keyof CourseFormValues>(key: K, next: CourseFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: next }));
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleStartDateChange = (dateVal: string) => {
    updateField("startDate", dateVal);
    if (mode === "create" && !isTeacherCreating && dateVal) {
      const todayVn = new Date().toLocaleDateString("en-CA", { timeZone: DEFAULT_TIMEZONE });
      if (dateVal > todayVn) {
        updateField("status", "upcoming");
      } else {
        updateField("status", "active");
      }
    }
  };

  const handleAddScheduleSlot = () => {
    const usedDays = new Set(values.weeklySchedule.map((s) => s.dayOfWeek));
    const nextDay =
      WEEKDAY_OPTIONS.find((opt) => !usedDays.has(opt.value))?.value ?? 1;
    updateField("weeklySchedule", [
      ...values.weeklySchedule,
      {
        dayOfWeek: nextDay,
        startTimeHm: "19:30",
        endTimeHm: "21:00",
        title: "",
      },
    ]);
  };

  const handleToggleQuickDay = (dayOfWeek: number) => {
    const exists = values.weeklySchedule.some((s) => s.dayOfWeek === dayOfWeek);
    if (exists) {
      updateField(
        "weeklySchedule",
        values.weeklySchedule.filter((s) => s.dayOfWeek !== dayOfWeek),
      );
    } else {
      updateField("weeklySchedule", [
        ...values.weeklySchedule,
        {
          dayOfWeek,
          startTimeHm: "19:30",
          endTimeHm: "21:00",
          title: "",
        },
      ]);
    }
  };

  const handleUpdateSlot = (
    index: number,
    patch: Partial<CourseWeeklySlot>,
  ) => {
    const next = values.weeklySchedule.map((slot, i) =>
      i === index ? { ...slot, ...patch } : slot,
    );
    updateField("weeklySchedule", next);
  };

  const handleRemoveSlot = (index: number) => {
    updateField(
      "weeklySchedule",
      values.weeklySchedule.filter((_, i) => i !== index),
    );
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const effectiveStatus: CourseStatus = isLockedPendingApproval
      ? "pending_approval"
      : values.status;

    const normalizedSchedule = values.weeklySchedule.map((slot) => ({
      dayOfWeek: Number(slot.dayOfWeek),
      startTimeHm: slot.startTimeHm,
      endTimeHm: slot.endTimeHm,
      title: slot.title?.trim() || undefined,
      meetUrl: slot.meetUrl?.trim() || undefined,
    }));

    const parsed = CourseFormSchema.safeParse({
      code: values.code,
      title: values.title,
      description: values.description || undefined,
      courseType: values.courseType,
      startBand: values.startBand,
      targetBand: values.targetBand,
      status: effectiveStatus,
      teacherId: effectiveTeacherId,
      timezone: values.timezone || DEFAULT_TIMEZONE,
      startDate: values.startDate || undefined,
      endDate: values.endDate || undefined,
      defaultMeetUrl: values.defaultMeetUrl.trim() || undefined,
      weeklySchedule: normalizedSchedule,
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!errors[key]) {
          errors[key] = issue.message;
        }
      }
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    if (mode === "edit") {
      const resolvedStartDate =
        parsed.data.startDate ?? (initialStartKey ? null : undefined);
      const resolvedEndDate =
        parsed.data.endDate ?? (initialEndKey ? null : undefined);
      const resolvedMeetUrl =
        parsed.data.defaultMeetUrl ?? (initialMeetUrl ? null : undefined);

      await onSubmit({
        ...parsed.data,
        startDate: resolvedStartDate,
        endDate: resolvedEndDate,
        defaultMeetUrl: resolvedMeetUrl,
      });
      return;
    }
    await onSubmit(parsed.data);
  };

  const selectedTeacherCard =
    teacherCards.find((c) => c.id === effectiveTeacherId) ??
    currentUserCard ??
    null;

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
      {serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{getFriendlyErrorMessage(serverError)}</span>
        </div>
      ) : null}

      <div className="grid gap-3.5 sm:grid-cols-2">
        <div>
          <label
            htmlFor="course-code"
            className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
          >
            Mã khóa học <span className="text-red-700 dark:text-red-400">*</span>
          </label>
          <input
            id="course-code"
            name="code"
            type="text"
            required
            readOnly={mode === "edit"}
            value={values.code}
            onChange={(e) => updateField("code", e.target.value)}
            aria-invalid={Boolean(fieldErrors.code)}
            aria-describedby={fieldErrors.code ? "course-code-err" : undefined}
            placeholder="VD: IELTS-ACAD-K14"
            className="lms-input mt-1 h-10 text-sm read-only:bg-slate-100 read-only:text-slate-600 dark:read-only:bg-slate-800 dark:read-only:text-slate-400"
          />
          {fieldErrors.code ? (
            <p id="course-code-err" className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">
              {fieldErrors.code}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="course-type"
            className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
          >
            Hình thức lớp học <span className="text-red-700 dark:text-red-400">*</span>
          </label>
          <select
            id="course-type"
            name="courseType"
            value={values.courseType}
            onChange={(e) => updateField("courseType", e.target.value as CourseFormat)}
            className="lms-input mt-1 h-10 py-1.5 text-sm"
          >
            <option value="group">Lớp nhóm (Group)</option>
            <option value="1:1">Lớp 1:1 (Tối đa 1 học viên)</option>
          </select>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Lớp 1:1 tự động giới hạn tối đa 1 học viên đang theo học.
          </p>
        </div>
      </div>

      <div>
        <label
          htmlFor="course-title"
          className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
        >
          Tên khóa học <span className="text-red-700 dark:text-red-400">*</span>
        </label>
        <input
          id="course-title"
          name="title"
          type="text"
          required
          value={values.title}
          onChange={(e) => updateField("title", e.target.value)}
          aria-invalid={Boolean(fieldErrors.title)}
          aria-describedby={fieldErrors.title ? "course-title-err" : undefined}
          placeholder="VD: IELTS Academic Reading & Listening Band 7.0"
          className="lms-input mt-1 h-10 text-sm"
        />
        {fieldErrors.title ? (
          <p id="course-title-err" className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">
            {fieldErrors.title}
          </p>
        ) : null}
      </div>

      <div className="grid gap-3.5 sm:grid-cols-3">
        <div>
          <label
            htmlFor="start-band"
            className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
          >
            Band xuất phát <span className="text-red-700 dark:text-red-400">*</span>
          </label>
          <input
            id="start-band"
            name="startBand"
            type="number"
            min="0"
            max="9"
            step="0.5"
            required
            value={values.startBand}
            onChange={(e) => updateField("startBand", e.target.value)}
            aria-invalid={Boolean(fieldErrors.startBand)}
            aria-describedby={fieldErrors.startBand ? "start-band-err" : undefined}
            className="lms-input mt-1 h-10 text-sm tabular-nums"
          />
          {fieldErrors.startBand ? (
            <p id="start-band-err" className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">
              {fieldErrors.startBand}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="target-band"
            className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
          >
            Band mục tiêu <span className="text-red-700 dark:text-red-400">*</span>
          </label>
          <input
            id="target-band"
            name="targetBand"
            type="number"
            min="0"
            max="9"
            step="0.5"
            required
            value={values.targetBand}
            onChange={(e) => updateField("targetBand", e.target.value)}
            aria-invalid={Boolean(fieldErrors.targetBand)}
            aria-describedby={fieldErrors.targetBand ? "target-band-err" : undefined}
            className="lms-input mt-1 h-10 text-sm tabular-nums"
          />
          {fieldErrors.targetBand ? (
            <p id="target-band-err" className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">
              {fieldErrors.targetBand}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="course-status"
            className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
          >
            Trạng thái
          </label>
          {isLockedPendingApproval ? (
            <div
              id="course-status"
              className="mt-1 flex h-10 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <Clock className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden={true} />
              <span>Chờ quản trị phê duyệt</span>
            </div>
          ) : (
            <select
              id="course-status"
              name="status"
              value={values.status}
              onChange={(e) => updateField("status", e.target.value as CourseStatus)}
              className="lms-input mt-1 h-10 py-1.5 text-sm"
            >
              <option value="active">Đang hoạt động</option>
              <option value="upcoming">Sắp mở</option>
              <option value="completed">Đã kết thúc</option>
              {showPendingApprovalOption ? (
                <option value="pending_approval">Chờ quản trị phê duyệt</option>
              ) : null}
            </select>
          )}
        </div>
      </div>

      {/* Selectable Teacher Cards (never manual ID text input) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200">
            Giảng viên phụ trách <span className="text-red-700 dark:text-red-400">*</span>
          </span>
          {actorRole === "admin" && (teachersQuery.data?.items?.length ?? 0) > 4 ? (
            <input
              type="search"
              value={teacherSearch}
              onChange={(e) => setTeacherSearch(e.target.value)}
              placeholder="Lọc nhanh tên hoặc email giảng viên..."
              aria-label="Tìm thẻ giảng viên phụ trách"
              className="lms-input h-8 w-64 text-xs"
            />
          ) : null}
        </div>

        {actorRole === "teacher" ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-blue-600 bg-blue-50/60 px-3.5 py-2.5 dark:border-blue-500 dark:bg-blue-950/30">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                {getInitials(selectedTeacherCard?.fullName ?? "Giảng viên")}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-950 dark:text-slate-100">
                  {selectedTeacherCard?.fullName ?? "Giảng viên hiện tại"}
                </p>
                {selectedTeacherCard?.email ? (
                  <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                    {selectedTeacherCard.email}
                  </p>
                ) : null}
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-700 px-2.5 py-0.5 text-[11px] font-semibold text-white">
              <UserCheck className="h-3.5 w-3.5" aria-hidden={true} />
              Phụ trách lớp
            </span>
          </div>
        ) : teacherCards.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400">
            {teachersQuery.isLoading
              ? "Đang tải danh sách thẻ giảng viên..."
              : "Chưa có tài khoản giảng viên nào phù hợp."}
          </div>
        ) : (
          <div
            role="radiogroup"
            aria-label="Chọn thẻ giảng viên phụ trách"
            className="grid gap-2.5 sm:grid-cols-2"
          >
            {teacherCards.map((t) => {
              const isSelected = effectiveTeacherId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => updateField("teacherId", t.id)}
                  className={cn(
                    "flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all",
                    isSelected
                      ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600 dark:border-blue-500 dark:bg-blue-950/40 dark:ring-blue-500"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800/70",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                        isSelected
                          ? "bg-blue-700 text-white"
                          : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
                      )}
                    >
                      {getInitials(t.fullName)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-950 dark:text-slate-100">
                        {t.fullName}
                      </p>
                      {t.email ? (
                        <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                          {t.email}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {isSelected ? (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400"
                      aria-hidden={true}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        )}

        {fieldErrors.teacherId ? (
          <p id="teacher-id-err" className="text-xs font-medium text-red-700 dark:text-red-400">
            {fieldErrors.teacherId}
          </p>
        ) : null}
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2">
        <div>
          <label
            htmlFor="start-date"
            className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
          >
            Ngày khai giảng
          </label>
          <input
            id="start-date"
            name="startDate"
            type="date"
            value={values.startDate}
            onChange={(e) => handleStartDateChange(e.target.value)}
            className="lms-input mt-1 h-10 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="end-date"
            className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
          >
            Ngày kết thúc dự kiến (để trống mặc định 12 tuần)
          </label>
          <input
            id="end-date"
            name="endDate"
            type="date"
            value={values.endDate}
            onChange={(e) => updateField("endDate", e.target.value)}
            aria-invalid={Boolean(fieldErrors.endDate)}
            aria-describedby={fieldErrors.endDate ? "end-date-err" : undefined}
            className="lms-input mt-1 h-10 text-sm"
          />
          {fieldErrors.endDate ? (
            <p id="end-date-err" className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">
              {fieldErrors.endDate}
            </p>
          ) : values.startDate && !values.endDate && /^\d{4}-\d{2}-\d{2}$/.test(values.startDate) ? (
            mode === "edit" && Boolean(initialStartKey) && !initialEndKey ? (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Khóa học cuốn chiếu (chưa giới hạn ngày kết thúc — giữ nguyên khi lưu).
              </p>
            ) : (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Mặc định 12 tuần tính từ ngày khai giảng:{" "}
                <strong className="font-semibold text-slate-800 dark:text-slate-200">
                  {formatDateKeyVi(addDaysToDateKey(values.startDate, 84))}
                </strong>
              </p>
            )
          ) : null}
        </div>
      </div>

      {/* Recurring Weekly Teaching Schedule */}
      <section
        aria-label="Lịch dạy cố định hàng tuần"
        className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <CalendarClock className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden={true} />
              Lịch dạy cố định hàng tuần (Tự động nhảy lịch)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Tự động đổ buổi học lên Lịch dạy và cuốn chiếu qua các tuần tiếp theo. Bạn vẫn có thể sửa giờ hoặc xóa lẻ từng buổi trên Lịch dạy.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddScheduleSlot}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-900/60"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden={true} />
            Thêm buổi dạy trong tuần
          </button>
        </div>

        {/* Quick weekday chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-slate-600 dark:text-slate-400">
            Chọn nhanh thứ:
          </span>
          {WEEKDAY_OPTIONS.map((opt) => {
            const active = values.weeklySchedule.some((s) => s.dayOfWeek === opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleToggleQuickDay(opt.value)}
                aria-pressed={active}
                className={cn(
                  "inline-flex h-7 min-w-9 items-center justify-center rounded-md border px-2 text-xs font-semibold transition-colors",
                  active
                    ? "border-blue-700 bg-blue-700 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700",
                )}
              >
                {opt.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Default Google Meet URL */}
        <div>
          <label
            htmlFor="default-meet-url"
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            <Video className="h-3.5 w-3.5 text-slate-500" aria-hidden={true} />
            Link Google Meet mặc định cho lớp (tùy chọn)
          </label>
          <input
            id="default-meet-url"
            type="url"
            value={values.defaultMeetUrl}
            onChange={(e) => updateField("defaultMeetUrl", e.target.value)}
            placeholder="https://meet.google.com/abc-defg-hij"
            aria-invalid={Boolean(fieldErrors.defaultMeetUrl)}
            className="lms-input mt-1 h-9 text-xs sm:text-sm"
          />
          {fieldErrors.defaultMeetUrl ? (
            <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">
              {fieldErrors.defaultMeetUrl}
            </p>
          ) : null}
        </div>

        {/* Slot list */}
        {values.weeklySchedule.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            Chưa thiết lập ca học cố định. Bấm các nút <strong>T2..CN</strong> hoặc{" "}
            <strong>Thêm buổi dạy trong tuần</strong> để hệ thống tự lên lịch dạy.
          </p>
        ) : (
          <div className="space-y-2.5">
            {values.weeklySchedule.map((slot, idx) => (
              <div
                key={`${idx}-${slot.dayOfWeek}`}
                className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Thứ học buổi ${idx + 1}`}
                    value={slot.dayOfWeek}
                    onChange={(e) =>
                      handleUpdateSlot(idx, { dayOfWeek: Number(e.target.value) })
                    }
                    className="lms-input h-9 w-full py-1 text-xs sm:w-36 sm:text-sm"
                  >
                    {WEEKDAY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-1 flex-wrap items-center gap-2 sm:flex-none">
                    <input
                      type="time"
                      aria-label={`Giờ bắt đầu buổi ${idx + 1}`}
                      value={slot.startTimeHm}
                      onChange={(e) =>
                        handleUpdateSlot(idx, { startTimeHm: e.target.value })
                      }
                      className="lms-input h-9 w-[148px] px-2.5 py-1 text-xs tabular-nums sm:text-sm"
                    />
                    <span className="text-xs font-medium text-slate-400" aria-hidden={true}>
                      –
                    </span>
                    <input
                      type="time"
                      aria-label={`Giờ kết thúc buổi ${idx + 1}`}
                      value={slot.endTimeHm}
                      onChange={(e) =>
                        handleUpdateSlot(idx, { endTimeHm: e.target.value })
                      }
                      className="lms-input h-9 w-[148px] px-2.5 py-1 text-xs tabular-nums sm:text-sm"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveSlot(idx)}
                    aria-label={`Xóa buổi dạy ${idx + 1}`}
                    className="ml-auto inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                  </button>
                </div>

                <input
                  type="text"
                  aria-label={`Tên chuyên đề buổi ${idx + 1}`}
                  value={slot.title ?? ""}
                  onChange={(e) => handleUpdateSlot(idx, { title: e.target.value })}
                  placeholder="Chuyên đề (tùy chọn, VD: Reading & Listening)"
                  className="lms-input h-9 w-full py-1 text-xs sm:text-sm"
                />
              </div>
            ))}
          </div>
        )}

        {fieldErrors.weeklySchedule ? (
          <p className="text-xs font-medium text-red-700 dark:text-red-400">
            {fieldErrors.weeklySchedule}
          </p>
        ) : null}
      </section>

      <div>
        <label
          htmlFor="course-description"
          className="block text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200"
        >
          Mô tả lộ trình học tập
        </label>
        <textarea
          id="course-description"
          name="description"
          rows={3}
          value={values.description}
          onChange={(e) => updateField("description", e.target.value)}
          placeholder="Mục tiêu luyện đề Reading & Listening và dịch thuật hằng ngày..."
          className="lms-input mt-1 text-sm"
        />
      </div>

      {isTeacherCreating ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/30 dark:text-amber-200">
          Sau khi bấm <strong>{submitLabel}</strong>, khóa học sẽ ở trạng thái{" "}
          <strong>Chờ quản trị phê duyệt</strong> và lịch dạy hàng tuần sẽ được ghi nhận sẵn trên Lịch dạy của bạn.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 pt-3.5 dark:border-slate-800">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Hủy
          </button>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex min-h-10 items-center rounded-lg bg-blue-700 px-5 py-1.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
        >
          {isPending ? "Đang lưu..." : submitLabel}
        </button>
      </div>
    </form>
  );
}
