"use client";

import { DailyGoalModal } from "@/components/teacher/daily-goal-modal";
import type { DailyGoalType } from "@/lib/api/types";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createIdempotencyKey } from "@/lib/api/client";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, CalendarClock, CheckCircle2, Send } from "lucide-react";
import { buttonVariants, PageHeader, QueryState } from "@/components/ui";
import {
  assignmentsApi,
  coursesApi,
  exercisesApi,
  systemApi,
  teacherExamTestsApi,
} from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys, systemKeys, teacherKeys } from "@/lib/api/query-keys";
import { CreateAssignmentFormSchema } from "@/lib/api/schemas";
import {
  PASS_SCORE_THRESHOLD,
  type Course,
  type ExamMode,
  type ExamPartAuthoring,
  type ExamPartSummary,
} from "@/lib/api/types";
import {
  DEFAULT_TIMEZONE,
  formatDateKeyVi,
  formatVnDateTime,
  getVnDailyWindowSync,
  getZonedDateParts,
} from "@/lib/time/vn-time";

type V2PartItem = (ExamPartSummary | ExamPartAuthoring) & {
  _id?: string;
  type?: string;
  ordinal?: number;
};

const ASSIGNABLE_PAGE_LIMIT = 100;
const MAX_ASSIGNABLE_PAGES = 50;

async function fetchCoursesBySingleStatus(status: "active" | "upcoming"): Promise<Course[]> {
  const first = await coursesApi.list({ status, page: 1, limit: ASSIGNABLE_PAGE_LIMIT });
  const collected: Course[] = [...(first.items ?? [])];
  const rawPages = Number.isFinite(first.totalPages)
    ? first.totalPages
    : Math.ceil((first.total ?? collected.length) / ASSIGNABLE_PAGE_LIMIT);
  const totalPages = Math.min(MAX_ASSIGNABLE_PAGES, Math.max(1, rawPages || 1));

  for (let page = 2; page <= totalPages; page += 1) {
    const next = await coursesApi.list({ status, page, limit: ASSIGNABLE_PAGE_LIMIT });
    if (!next.items || next.items.length === 0) break;
    collected.push(...next.items);
  }
  return collected;
}

async function fetchAllAssignableCourses(): Promise<{ items: Course[] }> {
  const [activeItems, upcomingItems] = await Promise.all([
    fetchCoursesBySingleStatus("active"),
    fetchCoursesBySingleStatus("upcoming"),
  ]);
  const seen = new Set<string>();
  const items: Course[] = [];
  for (const c of [...activeItems, ...upcomingItems]) {
    if (!c?.id || seen.has(c.id)) continue;
    if (c.status !== "active" && c.status !== "upcoming") continue;
    seen.add(c.id);
    items.push(c);
  }
  return { items };
}

export default function TeacherNewAssignmentPage() {
  const router = useRouter();
  const [goalType, setGoalType] = useState<DailyGoalType | null>(() => {
    if (typeof window === "undefined") return null;
    const value = new URLSearchParams(window.location.search).get("goal");
    return value === "DICTATION" || value === "RETRANSLATION" ? value : null;
  });
  const queryClient = useQueryClient();

  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    const preselected = new URLSearchParams(window.location.search)
      .get("courseId")
      ?.trim();
    return preselected ? [preselected] : [];
  });
  const [bulkReport, setBulkReport] = useState<{
    succeededCount: number;
    failedItems: Array<{ courseLabel: string; errorMessage: string }>;
  } | null>(null);
  const [exerciseId, setExerciseId] = useState("");
  const [title, setTitle] = useState("");
  const [assignedDate, setAssignedDate] = useState(
    () => getZonedDateParts(new Date(), DEFAULT_TIMEZONE).dateKey,
  );
  const [requiredScope, setRequiredScope] = useState<ExamMode>("FULL");
  const [requiredPartId, setRequiredPartId] = useState("");
  const [durationMinutesOverride, setDurationMinutesOverride] = useState("");
  const [maxAttempts, setMaxAttempts] = useState("");
  const [allowRetake, setAllowRetake] = useState(true);
  const [strictExamMode, setStrictExamMode] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const coursesQuery = useQuery({
    queryKey: teacherKeys.courses("assignable", "", 1),
    queryFn: fetchAllAssignableCourses,
  });

  const exercisesQuery = useQuery({
    queryKey: teacherKeys.exercises("all", "published", "", 1),
    queryFn: () => exercisesApi.list({ status: "published", limit: 100 }),
  });

  const examTestsQuery = useQuery({
    queryKey: examKeys.teacherBankList(undefined, "PUBLISHED", undefined),
    queryFn: () => teacherExamTestsApi.list({ status: "PUBLISHED", limit: 100 }),
  });

  const academicSettingsQuery = useQuery({
    queryKey: systemKeys.settings,
    queryFn: () => systemApi.getSettings(),
  });

  const openTimeHm = academicSettingsQuery.data?.dailyOpenTimeHm ?? "06:00";
  const windowHours = academicSettingsQuery.data?.dailyWindowHours ?? 24;
  const passScorePercent =
    academicSettingsQuery.data?.passScorePercent ?? PASS_SCORE_THRESHOLD;

  const vnWindowPreview = useMemo(() => {
    try {
      return getVnDailyWindowSync(assignedDate, { openTimeHm, windowHours });
    } catch {
      return null;
    }
  }, [assignedDate, openTimeHm, windowHours]);

  const operationKeys = useRef(new Map<string, string>());
  const createMutation = useMutation({
    mutationFn: async (input: {
      courseIds: string[];
      payload: Omit<Parameters<typeof assignmentsApi.create>[0], "courseId">;
    }) => {
      const results = await Promise.allSettled(
        input.courseIds.map((courseId) => {
          const operation = JSON.stringify([courseId, input.payload]);
          const idempotencyKey = operationKeys.current.get(operation) ?? createIdempotencyKey();
          operationKeys.current.set(operation, idempotencyKey);
          return assignmentsApi.create({ ...input.payload, courseId, idempotencyKey });
        }),
      );

      const succeeded: Array<{ courseId: string; id: string }> = [];
      const failed: Array<{ courseId: string; error: unknown }> = [];

      results.forEach((res, idx) => {
        const cId = input.courseIds[idx]!;
        if (res.status === "fulfilled") {
          const targetId = res.value.id || (res.value as unknown as { _id?: string })._id || "";
          succeeded.push({ courseId: cId, id: targetId });
        } else {
          failed.push({ courseId: cId, error: res.reason });
        }
      });

      return { succeeded, failed };
    },
    onSuccess: async ({ succeeded, failed }) => {
      await queryClient.invalidateQueries({ queryKey: ["assignments"] });
      await queryClient.invalidateQueries({ queryKey: ["teacher", "assignments"] });
      await queryClient.invalidateQueries({ queryKey: ["student", "assignments"] });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.assignmentsRoot });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard });

      if (failed.length === 0) {
        setBulkReport(null);
        if (succeeded.length === 1 && succeeded[0]?.id) {
          router.push(`/teacher/assignments/${encodeURIComponent(succeeded[0].id)}/results`);
        } else {
          router.push("/teacher/assignments");
        }
        return;
      }

      const courseMap = new Map(
        (coursesQuery.data?.items ?? []).map((c) => [c.id, `${c.code} — ${c.title}`]),
      );
      setSelectedCourseIds(failed.map((f) => f.courseId));
      setBulkReport({
        succeededCount: succeeded.length,
        failedItems: failed.map((f) => ({
          courseLabel: courseMap.get(f.courseId) ?? f.courseId,
          errorMessage: getFriendlyErrorMessage(f.error),
        })),
      });
    },
  });

  const courses = useMemo(() => {
    const raw = coursesQuery.data?.items ?? [];
    const seen = new Set<string>();
    return raw.filter((c) => {
      if (!c?.id || seen.has(c.id)) return false;
      if (c.status !== "active" && c.status !== "upcoming") return false;
      seen.add(c.id);
      return true;
    });
  }, [coursesQuery.data?.items]);
  const effectiveSelectedCourseIds = useMemo(
    () =>
      coursesQuery.isSuccess
        ? selectedCourseIds.filter((cid) => courses.some((c) => c.id === cid))
        : [],
    [courses, coursesQuery.isSuccess, selectedCourseIds],
  );
  const publishedExercises = exercisesQuery.data?.items ?? [];
  const publishedExamTests = useMemo(
    () => examTestsQuery.data?.items ?? [],
    [examTestsQuery.data?.items],
  );
  const selectedV2TestFromList = useMemo(
    () => publishedExamTests.find((t) => t.id === exerciseId) ?? null,
    [publishedExamTests, exerciseId],
  );
  const selectedTestDetailQuery = useQuery({
    queryKey: examKeys.teacherTestDetail(exerciseId),
    queryFn: () => teacherExamTestsApi.getById(exerciseId),
    enabled: Boolean(exerciseId && selectedV2TestFromList),
  });
  const selectedV2Test = selectedTestDetailQuery.data ?? selectedV2TestFromList;
  const v2Parts = useMemo(
    () => ((selectedV2Test?.parts ?? []) as V2PartItem[]),
    [selectedV2Test?.parts],
  );

  const effectivePartCount =
    selectedV2Test?.parts?.length ?? selectedV2Test?.partCount ?? 0;
  const effectiveTotalQuestions =
    selectedV2Test?.totalQuestions ??
    v2Parts.reduce((sum, p) => sum + (p.questionCount ?? 0), 0);

  const firstAvailablePartId = v2Parts[0]?.id || v2Parts[0]?._id || "";
  const effectiveRequiredPartId =
    requiredScope === "PART" ? requiredPartId || firstAvailablePartId : requiredPartId;

  const handleExerciseChange = (nextId: string) => {
    setExerciseId(nextId);
    const chosenLegacy = publishedExercises.find((e) => e.id === nextId);
    const chosenV2 = publishedExamTests.find((t) => t.id === nextId);
    if (chosenV2) {
      const defaultScope: ExamMode = chosenV2.allowedModes.includes("FULL")
        ? "FULL"
        : "PART";
      setRequiredScope(defaultScope);
      setRequiredPartId(chosenV2.parts?.[0]?.id ?? "");
      if (!title.trim()) {
        setTitle(`${chosenV2.title} (${formatDateKeyVi(assignedDate)})`);
      }
      return;
    }
    setRequiredPartId("");
    if (chosenLegacy && !title.trim()) {
      setTitle(`${chosenLegacy.title} (${formatDateKeyVi(assignedDate)})`);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!coursesQuery.isSuccess) {
      setFieldErrors({ courseId: "Đang xác minh danh sách khóa học hợp lệ. Vui lòng thử lại." });
      return;
    }
    const durationSecs = durationMinutesOverride.trim()
      ? Number(durationMinutesOverride) * 60
      : undefined;
    const maxAttemptsNum = maxAttempts.trim() ? Number(maxAttempts) : undefined;

    if (effectiveSelectedCourseIds.length === 0) {
      setFieldErrors({ courseId: "Vui lòng chọn ít nhất 1 khóa học." });
      return;
    }

    if (selectedV2Test && requiredScope === "PART" && !effectiveRequiredPartId) {
      setFieldErrors({ requiredPartId: "Vui lòng chọn Passage hoặc Section cụ thể." });
      return;
    }

    const parsed = CreateAssignmentFormSchema.safeParse({
      courseId: effectiveSelectedCourseIds[0],
      exerciseId,
      title,
      assignedDate,
      examTestId: selectedV2Test ? selectedV2Test.id : undefined,
      requiredScope: selectedV2Test ? requiredScope : undefined,
      requiredPartId:
        selectedV2Test && requiredScope === "PART" ? effectiveRequiredPartId : null,
      allowedModes: selectedV2Test ? [requiredScope] : undefined,
      durationSecondsOverride: durationSecs ?? null,
      maxAttempts: maxAttemptsNum ?? null,
      allowRetake,
      strictExamMode,
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setBulkReport(null);
    const bounds = getVnDailyWindowSync(parsed.data.assignedDate, {
      openTimeHm,
      windowHours,
    });
    createMutation.mutate({
      courseIds: effectiveSelectedCourseIds,
      payload: {
        exerciseId: parsed.data.exerciseId,
        title: parsed.data.title,
        assignedDate: parsed.data.assignedDate,
        openAt: bounds.startUtcIso,
        dueAt: bounds.endExclusiveUtcIso,
        timezone: DEFAULT_TIMEZONE,
        examTestId: parsed.data.examTestId,
        requiredScope: parsed.data.requiredScope,
        requiredPartId:
          parsed.data.requiredScope === "PART"
            ? parsed.data.requiredPartId || undefined
            : undefined,
        allowedModes: parsed.data.allowedModes,
        durationSecondsOverride: parsed.data.durationSecondsOverride ?? undefined,
        maxAttempts: parsed.data.maxAttempts ?? undefined,
        allowRetake: parsed.data.allowRetake ?? allowRetake,
        strictExamMode: parsed.data.strictExamMode ?? strictExamMode,
      },
    });
  };

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Giao bài tập"
        title="hằng ngày"
        subtitle={`Chọn khóa học, đề đã xuất bản và ngày giao. Hệ thống tự động mở lúc ${openTimeHm} và kết thúc lúc ${vnWindowPreview?.displayEndTime ?? openTimeHm} (${windowHours} giờ) GMT+7.`}
        actions={
          <Link
            href="/teacher/assignments"
            className={buttonVariants({ variant: "secondary", size: "md" })}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden={true} />
            Danh sách bài giao
          </Link>
        }
      />

      <div className="mx-auto flex max-w-4xl flex-wrap gap-2" role="group" aria-label="Loại bài giao">
        <button type="button" aria-pressed={!goalType} className={buttonVariants({ variant: "primary", size: "sm" })} onClick={() => setGoalType(null)}>Đề Reading, Listening</button>
        <button type="button" aria-pressed={goalType === "DICTATION"} className={buttonVariants({ size: "sm" })} onClick={() => setGoalType("DICTATION")}>Nghe chép mỗi ngày</button>
        <button type="button" aria-pressed={goalType === "RETRANSLATION"} className={buttonVariants({ size: "sm" })} onClick={() => setGoalType("RETRANSLATION")}>Dịch lại bài cũ</button>
      </div>
      {goalType && coursesQuery.isSuccess && (
        <DailyGoalModal open initialType={goalType} courses={courses} defaultCourseId={selectedCourseIds[0]}
          onClose={() => setGoalType(null)} onCreated={() => router.push("/teacher/assignments")} />
      )}
      <QueryState
        isLoading={
          coursesQuery.isLoading || exercisesQuery.isLoading || examTestsQuery.isLoading
        }
        isError={
          coursesQuery.isError || exercisesQuery.isError || examTestsQuery.isError
        }
        error={coursesQuery.error ?? exercisesQuery.error ?? examTestsQuery.error}
        onRetry={() => {
          void coursesQuery.refetch();
          void exercisesQuery.refetch();
          void examTestsQuery.refetch();
        }}
        loadingLabel="Đang tải khóa học và ngân hàng đề..."
      >
        <form onSubmit={handleSubmit} noValidate className="lms-card mx-auto w-full max-w-4xl space-y-5 p-6">
          {createMutation.isError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
              <span>{getFriendlyErrorMessage(createMutation.error)}</span>
            </div>
          ) : null}

          {bulkReport ? (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
            >
              {bulkReport.succeededCount > 0 ? (
                <p className="flex items-center gap-1.5 font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
                  Đã giao thành công cho {bulkReport.succeededCount} khóa học.
                </p>
              ) : null}
              <p className="font-semibold text-red-800">
                Không thể giao cho {bulkReport.failedItems.length} khóa học (đã giữ nguyên lựa chọn để bạn thử lại):
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-red-900">
                {bulkReport.failedItems.map((item, idx) => (
                  <li key={`${item.courseLabel}-${idx}`}>
                    <strong>{item.courseLabel}:</strong> {item.errorMessage}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="space-y-4">
            <fieldset className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="text-sm font-medium text-slate-900">
                  Chọn khóa học <span className="text-red-700">*</span>{" "}
                  <span className="text-xs font-normal text-slate-500">
                    (có thể chọn nhiều lớp cùng lúc — đã chọn{" "}
                    <strong className="text-blue-700 tabular-nums">
                      {effectiveSelectedCourseIds.length}
                    </strong>
                    /{courses.length})
                  </span>
                </legend>
                {courses.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveSelectedCourseIds.length === courses.length) {
                        setSelectedCourseIds([]);
                      } else {
                        setSelectedCourseIds(courses.map((c) => c.id));
                      }
                    }}
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    {effectiveSelectedCourseIds.length === courses.length
                      ? "Bỏ chọn tất cả"
                      : "Chọn tất cả"}
                  </button>
                ) : null}
              </div>

              {courses.length === 0 ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  Chưa có khóa học nào đang mở hoặc sắp khai giảng.
                </p>
              ) : (
                <div
                  role="group"
                  aria-label="Chọn khóa học"
                  aria-describedby={fieldErrors.courseId ? "asg-course-err" : undefined}
                  className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 sm:grid-cols-2"
                >
                  {courses.map((course) => {
                    const checked = effectiveSelectedCourseIds.includes(course.id);
                    return (
                      <label
                        key={course.id}
                        className={
                          checked
                            ? "flex cursor-pointer items-start gap-2.5 rounded-lg border border-blue-400 bg-blue-50 px-3 py-2 text-sm transition-colors dark:border-blue-600 dark:bg-blue-950/60"
                            : "flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm transition-colors hover:border-blue-300 dark:border-slate-700 dark:bg-slate-900"
                        }
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedCourseIds((prev) =>
                              prev.includes(course.id)
                                ? prev.filter((id) => id !== course.id)
                                : [...prev, course.id],
                            );
                          }}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-700"
                        />
                        <span className="min-w-0 leading-snug">
                          <span className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-950 dark:text-slate-100">
                            <span className="truncate">
                              {course.code} — {course.title}
                            </span>
                            {course.status === "upcoming" ? (
                              <span className="inline-flex shrink-0 items-center rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                                Sắp mở
                              </span>
                            ) : null}
                          </span>
                          <span className="block text-xs text-slate-600 dark:text-slate-400">
                            {course.courseType === "1:1" ? "Lớp 1:1" : "Lớp nhóm"} ·{" "}
                            {course.studentCount ?? 0} học viên
                            {course.status === "upcoming" && course.startDate
                              ? ` · Khai giảng ${formatDateKeyVi(course.startDate)}`
                              : ""}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              {fieldErrors.courseId ? (
                <p id="asg-course-err" className="text-xs font-medium text-red-700">
                  {fieldErrors.courseId}
                </p>
              ) : null}
            </fieldset>

            <div>
              <label htmlFor="asg-exercise" className="block text-sm font-medium text-slate-900">
                Chọn đề đã xuất bản <span className="text-red-700">*</span>
              </label>
              <select
                id="asg-exercise"
                value={exerciseId}
                onChange={(e) => handleExerciseChange(e.target.value)}
                aria-invalid={Boolean(fieldErrors.exerciseId)}
                aria-describedby={fieldErrors.exerciseId ? "asg-ex-err" : undefined}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950"
              >
                <option value="">-- Chọn bài tập đã xuất bản --</option>
                {publishedExamTests.length > 0 && (
                  <optgroup label="Kho đề thi IELTS v2 (Hỗ trợ PART / FULL)">
                    {publishedExamTests.map((test) => (
                      <option key={test.id} value={test.id}>
                        [{test.skill} v{test.version}] {test.title} ({test.totalQuestions} câu)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Bài tập cơ bản (v1)">
                  {publishedExercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      [{ex.type.toUpperCase()} v{ex.version}] {ex.title}
                    </option>
                  ))}
                </optgroup>
              </select>
              {fieldErrors.exerciseId ? (
                <p id="asg-ex-err" className="mt-1 text-xs font-medium text-red-700">
                  {fieldErrors.exerciseId}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="asg-title" className="block text-sm font-medium text-slate-900">
                Tiêu đề bài giao cho học viên <span className="text-red-700">*</span>
              </label>
              <input
                id="asg-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={fieldErrors.title ? "asg-title-err" : undefined}
                placeholder="VD: Reading Ngày 12/11 — Urban Microclimates"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-950"
              />
              {fieldErrors.title ? (
                <p id="asg-title-err" className="mt-1 text-xs font-medium text-red-700">
                  {fieldErrors.title}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="asg-date" className="block text-sm font-medium text-slate-900">
                Ngày giao bài (GMT+7) <span className="text-red-700">*</span>
              </label>
              <input
                id="asg-date"
                type="date"
                value={assignedDate}
                onChange={(e) => setAssignedDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.assignedDate)}
                aria-describedby={fieldErrors.assignedDate ? "asg-date-err" : undefined}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-950"
              />
              {fieldErrors.assignedDate ? (
                <p id="asg-date-err" className="mt-1 text-xs font-medium text-red-700">
                  {fieldErrors.assignedDate}
                </p>
              ) : null}
            </div>
          </div>

          {selectedV2Test ? (
            <section
              aria-label="Cấu hình phạm vi giao bài IELTS v2"
              className="space-y-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-indigo-950">
                  Cấu hình phạm vi đề thi IELTS v2 ({selectedV2Test.skill})
                </h2>
                <span className="rounded bg-white px-2 py-0.5 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200">
                  {effectivePartCount} phần · {effectiveTotalQuestions} câu
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <fieldset className="space-y-1.5">
                  <legend className="text-xs font-semibold text-slate-800">
                    Phạm vi yêu cầu (Scope)
                  </legend>
                  <div className="flex gap-3 pt-1 text-sm">
                    {selectedV2Test.allowedModes.includes("FULL") && (
                      <label className="inline-flex min-h-9 items-center gap-1.5">
                        <input
                          type="radio"
                          name="requiredScope"
                          value="FULL"
                          checked={requiredScope === "FULL"}
                          onChange={() => setRequiredScope("FULL")}
                        />
                        Full Test
                      </label>
                    )}
                    {selectedV2Test.allowedModes.includes("PART") && (
                      <label className="inline-flex min-h-9 items-center gap-1.5">
                        <input
                          type="radio"
                          name="requiredScope"
                          value="PART"
                          checked={requiredScope === "PART"}
                          onChange={() => {
                            setRequiredScope("PART");
                            if (!requiredPartId && firstAvailablePartId) {
                              setRequiredPartId(firstAvailablePartId);
                            }
                          }}
                        />
                        1 Part cụ thể
                      </label>
                    )}
                  </div>
                </fieldset>

                {requiredScope === "PART" && (
                  <div>
                    <label
                      htmlFor="asg-required-part"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Chọn {selectedV2Test.skill === "READING" ? "Passage" : "Section"} bắt buộc
                    </label>
                    <select
                      id="asg-required-part"
                      value={effectiveRequiredPartId}
                      onChange={(e) => setRequiredPartId(e.target.value)}
                      className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      {v2Parts.map((part, idx) => {
                        const pId = part.id || part._id || "";
                        const pType =
                          part.partType === "PASSAGE" || part.type === "PASSAGE"
                            ? "Passage"
                            : "Section";
                        const pNum = part.partNumber ?? part.ordinal ?? idx + 1;
                        const pTitle = part.title || `${pType} ${pNum}`;
                        const pQuestions = part.questionCount ?? 0;
                        return (
                          <option key={pId || idx} value={pId}>
                            {pType} {pNum}: {pTitle} ({pQuestions} câu)
                          </option>
                        );
                      })}
                    </select>
                    {fieldErrors.requiredPartId && (
                      <p className="mt-1 text-xs font-medium text-red-700">
                        {fieldErrors.requiredPartId}
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="asg-duration-override"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Giới hạn (phút)
                    </label>
                    <input
                      id="asg-duration-override"
                      type="number"
                      min={1}
                      max={180}
                      placeholder="Mặc định"
                      value={durationMinutesOverride}
                      onChange={(e) => setDurationMinutesOverride(e.target.value)}
                      className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="asg-max-attempts"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Số lượt tối đa
                    </label>
                    <input
                      id="asg-max-attempts"
                      type="number"
                      min={1}
                      max={20}
                      placeholder="Không giới hạn"
                      value={maxAttempts}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMaxAttempts(val);
                        if (val.trim() === "1") {
                          setAllowRetake(false);
                        } else if (!val.trim() || Number(val) > 1) {
                          setAllowRetake(true);
                        }
                      }}
                      className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowRetake}
                        onChange={(e) => setAllowRetake(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Cho phép học viên làm lại bài (Retake)</span>
                    </label>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Khi bật, học viên có thể làm lại bài nhiều lần (hoặc theo số lượt tối đa) để cải thiện điểm số &ge; {passScorePercent}%.
                    </p>
                  </div>

                  {selectedV2Test.skill === "READING" && (
                    <div className="sm:col-span-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={strictExamMode}
                          onChange={(e) => setStrictExamMode(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Chế độ thi kiểm tra tính giờ nghiêm ngặt</span>
                      </label>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Khi bật, Sổ tay từ vựng theo ngữ cảnh sẽ được ẩn trong lúc học viên đang làm bài và chỉ mở lại sau khi nộp bài.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <p className="text-xs text-indigo-900">
                Tóm tắt giao bài: Học viên sẽ làm{" "}
                <strong>
                  {requiredScope === "FULL"
                    ? `toàn bộ ${effectivePartCount} phần (${effectiveTotalQuestions} câu)`
                    : v2Parts.find((p) => (p.id || p._id) === effectiveRequiredPartId)?.title ??
                    "1 phần chỉ định"}
                </strong>
                {durationMinutesOverride ? ` trong ${durationMinutesOverride} phút` : ""}
                {!allowRetake
                  ? ", chỉ thi 1 lần (không cho làm lại)"
                  : maxAttempts
                    ? `, tối đa ${maxAttempts} lượt thi`
                    : ", cho phép làm lại không giới hạn"}
                .
              </p>
            </section>
          ) : null}

          {vnWindowPreview ? (
            <div className="flex items-start gap-3 rounded-[2px] border border-[#5538EE]/25 bg-[#ECE9FD]/75 p-4 text-sm text-[#17161C] dark:border-[#A998FF]/30 dark:bg-[#231C4A] dark:text-[#F5F5F5]">
              <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-[#3A22C4] dark:text-[#A998FF]">
                  Khung mở/đóng bài tự động theo giờ Việt Nam ({DEFAULT_TIMEZONE})
                </p>
                <p className="text-[#47454F] dark:text-[#C9C7D1]">
                  Mở bài: <strong className="text-[#17161C] dark:text-[#F5F5F5]">{formatVnDateTime(vnWindowPreview.startUtcIso)}</strong> ({openTimeHm})
                  · Hạn nộp: <strong className="text-[#17161C] dark:text-[#F5F5F5]">{formatVnDateTime(vnWindowPreview.endExclusiveUtcIso)}</strong> ({vnWindowPreview.displayEndTime}, {windowHours} giờ)
                </p>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
            <Link
              href="/teacher/assignments"
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              Hủy
            </Link>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              {createMutation.isPending
                ? "Đang giao bài..."
                : selectedCourseIds.length > 1
                  ? `Xác nhận giao bài cho ${selectedCourseIds.length} lớp`
                  : "Xác nhận giao bài"}
            </button>
          </div>
        </form>
      </QueryState>
    </div>
  );
}

