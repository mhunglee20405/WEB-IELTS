"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Headphones, Languages, ShieldAlert } from "lucide-react";
import { Button, ModalDialog } from "@/components/ui";
import { dailyGoalsApi, dictationApi, teacherExamTestsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import type { Course, DailyGoalItem, DailyGoalType } from "@/lib/api/types";
import { useNowMs } from "@/lib/time/use-now";
import { addDaysToDateKey, getZonedDateParts } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

type LegacyCourse = Course & { _id?: string };

export interface DailyGoalModalProps {
  open: boolean;
  courses: Course[];
  defaultCourseId?: string;
  onClose: () => void;
  onCreated?: (goal: DailyGoalItem) => void;
}

interface DailyGoalFormProps {
  courses: Course[];
  defaultCourseId?: string;
  onClose: () => void;
  onCreated?: (goal: DailyGoalItem) => void;
}

function getCourseId(course: Course): string {
  return course.id || (course as LegacyCourse)._id || "";
}

function DailyGoalForm({
  courses,
  defaultCourseId,
  onClose,
  onCreated,
}: DailyGoalFormProps) {
  const queryClient = useQueryClient();
  const nowMs = useNowMs(60_000);
  const todayKey = getZonedDateParts(nowMs).dateKey;

  const assignableCourses = useMemo(
    () => courses.filter((c) => c.status === "active" || c.status === "upcoming"),
    [courses],
  );

  const initialCourseId =
    (defaultCourseId &&
      defaultCourseId !== "all" &&
      assignableCourses.some((c) => getCourseId(c) === defaultCourseId) &&
      defaultCourseId) ||
    (assignableCourses[0] ? getCourseId(assignableCourses[0]) : "");

  const [courseId, setCourseId] = useState(initialCourseId);
  const [goalType, setGoalType] = useState<DailyGoalType>("DICTATION");
  const [dictationExerciseId, setDictationExerciseId] = useState("");
  const [examTestId, setExamTestId] = useState("");
  const [passageId, setPassageId] = useState("");
  const [title, setTitle] = useState("");
  const [dailyTargetCount, setDailyTargetCount] = useState("5");
  const [startDateVn, setStartDateVn] = useState(todayKey);
  const [endDateVn, setEndDateVn] = useState(() => addDaysToDateKey(todayKey, 6));
  const [penaltyOnMiss, setPenaltyOnMiss] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const dictationListQuery = useQuery({
    queryKey: ["teacher", "daily-goal-modal", "dictation"],
    queryFn: () => dictationApi.teacherList({ status: "PUBLISHED", limit: 100 }),
  });

  const readingTestsQuery = useQuery({
    queryKey: ["teacher", "daily-goal-modal", "reading-tests"],
    queryFn: () =>
      teacherExamTestsApi.list({ skill: "READING", status: "PUBLISHED", limit: 100 }),
  });

  const testDetailQuery = useQuery({
    queryKey: ["teacher", "daily-goal-modal", "reading-test-detail", examTestId],
    queryFn: () => teacherExamTestsApi.getById(examTestId),
    enabled: goalType === "RETRANSLATION" && Boolean(examTestId),
  });

  const dictationOptions = dictationListQuery.data?.items ?? [];
  const readingTestOptions = readingTestsQuery.data?.items ?? [];
  const passageOptions = testDetailQuery.data?.parts ?? [];

  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof dailyGoalsApi.create>[0]) =>
      dailyGoalsApi.create(payload),
    onSuccess: async (created) => {
      setServerError(null);
      setValidationError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["teacher", "daily-goals"] }),
        queryClient.invalidateQueries({ queryKey: ["student", "daily-goals"] }),
      ]);
      onCreated?.(created);
      onClose();
    },
    onError: (err) => {
      setServerError(getFriendlyErrorMessage(err));
    },
  });

  const handleTypeChange = (nextType: DailyGoalType) => {
    setGoalType(nextType);
    setValidationError(null);
    setServerError(null);
    setDailyTargetCount(nextType === "DICTATION" ? "5" : "2");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);

    if (!courseId) {
      setValidationError("Vui lòng chọn khóa học áp dụng.");
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setValidationError("Vui lòng nhập tiêu đề mục tiêu hằng ngày.");
      return;
    }

    if (goalType === "DICTATION" && !dictationExerciseId) {
      setValidationError("Vui lòng chọn một bài nghe chép đã xuất bản.");
      return;
    }

    if (goalType === "RETRANSLATION" && !examTestId) {
      setValidationError("Vui lòng chọn một đề Reading đã xuất bản.");
      return;
    }

    const parsedCount = Number(dailyTargetCount);
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 100) {
      setValidationError("Số lượng mục tiêu mỗi ngày phải là số nguyên từ 1 đến 100.");
      return;
    }

    if (!startDateVn || !endDateVn || endDateVn < startDateVn) {
      setValidationError("Ngày kết thúc phải cùng ngày hoặc sau ngày bắt đầu.");
      return;
    }

    setValidationError(null);
    createMutation.mutate({
      courseId,
      type: goalType,
      title: trimmedTitle,
      dictationExerciseId: goalType === "DICTATION" ? dictationExerciseId : undefined,
      examTestId: goalType === "RETRANSLATION" ? examTestId : undefined,
      passageId:
        goalType === "RETRANSLATION" && passageId ? passageId : undefined,
      dailyTargetCount: parsedCount,
      startDateVn,
      endDateVn,
      penaltyOnMiss,
      status: "ACTIVE",
    });
  };

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-4">
      {validationError || serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-error)] sm:text-sm"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{validationError ?? serverError}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="dg-course"
          className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
        >
          Khóa học áp dụng
        </label>
        <select
          id="dg-course"
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          className="lms-input h-11 rounded-none text-sm"
        >
          {assignableCourses.length === 0 ? (
            <option value="">Không có khóa học đang hoạt động / sắp mở</option>
          ) : (
            assignableCourses.map((course) => {
              const id = getCourseId(course);
              return (
                <option key={id} value={id}>
                  {course.code} — {course.title}
                </option>
              );
            })
          )}
        </select>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
          Loại mục tiêu hằng ngày
        </legend>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            aria-pressed={goalType === "DICTATION"}
            onClick={() => handleTypeChange("DICTATION")}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-none border px-3 py-2 text-sm font-medium transition-colors",
              goalType === "DICTATION"
                ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--accent-primary)]"
                : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]",
            )}
          >
            <Headphones className="h-4 w-4" aria-hidden={true} />
            Nghe chép
          </button>
          <button
            type="button"
            aria-pressed={goalType === "RETRANSLATION"}
            onClick={() => handleTypeChange("RETRANSLATION")}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-none border px-3 py-2 text-sm font-medium transition-colors",
              goalType === "RETRANSLATION"
                ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--accent-primary)]"
                : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]",
            )}
          >
            <Languages className="h-4 w-4" aria-hidden={true} />
            Dịch lại
          </button>
        </div>
      </fieldset>

      {goalType === "DICTATION" ? (
        <div className="space-y-1.5">
          <label
            htmlFor="dg-dictation"
            className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
          >
            Bài nghe chép
          </label>
          <select
            id="dg-dictation"
            value={dictationExerciseId}
            onChange={(e) => {
              const nextId = e.target.value;
              setDictationExerciseId(nextId);
              if (!title.trim() && nextId) {
                const match = dictationOptions.find((item) => item.id === nextId);
                if (match) setTitle(`Nghe chép: ${match.title}`);
              }
            }}
            className="lms-input h-11 rounded-none text-sm"
          >
            <option value="">— Chọn bài nghe chép đã xuất bản —</option>
            {dictationOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} ({item.sentenceCount} câu)
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="dg-exam-test"
              className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
            >
              Đề Reading nguồn
            </label>
            <select
              id="dg-exam-test"
              value={examTestId}
              onChange={(e) => {
                const nextId = e.target.value;
                setExamTestId(nextId);
                setPassageId("");
                if (!title.trim() && nextId) {
                  const match = readingTestOptions.find((item) => item.id === nextId);
                  if (match) setTitle(`Dịch lại: ${match.title}`);
                }
              }}
              className="lms-input h-11 rounded-none text-sm"
            >
              <option value="">— Chọn đề Reading đã xuất bản —</option>
              {readingTestOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="dg-passage"
              className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
            >
              Passage (tùy chọn)
            </label>
            <select
              id="dg-passage"
              disabled={!examTestId || testDetailQuery.isLoading}
              value={passageId}
              onChange={(e) => setPassageId(e.target.value)}
              className="lms-input h-11 rounded-none text-sm"
            >
              <option value="">Tất cả các Passage</option>
              {passageOptions.map((part) => (
                <option key={part.id} value={part.id}>
                  Passage {part.partNumber}: {part.passageTitle || part.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5 sm:col-span-2">
          <label
            htmlFor="dg-title"
            className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
          >
            Tiêu đề mục tiêu
          </label>
          <input
            id="dg-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              goalType === "DICTATION"
                ? "Ví dụ: Nghe chép 5 câu/ngày — Cam 18"
                : "Ví dụ: Dịch lại 2 đoạn/ngày — Urban Heat"
            }
            className="lms-input h-11 rounded-none text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="dg-target-count"
            className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
          >
            {goalType === "DICTATION" ? "Số câu mỗi ngày" : "Số đoạn mỗi ngày"}
          </label>
          <input
            id="dg-target-count"
            type="number"
            min={1}
            max={100}
            value={dailyTargetCount}
            onChange={(e) => setDailyTargetCount(e.target.value)}
            className="lms-input h-11 rounded-none text-sm tabular-nums"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="dg-start-date"
            className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
          >
            Ngày bắt đầu (GMT+7)
          </label>
          <input
            id="dg-start-date"
            type="date"
            value={startDateVn}
            onChange={(e) => setStartDateVn(e.target.value)}
            className="lms-input h-11 rounded-none text-sm tabular-nums"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="dg-end-date"
            className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
          >
            Ngày kết thúc (GMT+7)
          </label>
          <input
            id="dg-end-date"
            type="date"
            min={startDateVn}
            value={endDateVn}
            onChange={(e) => setEndDateVn(e.target.value)}
            className="lms-input h-11 rounded-none text-sm tabular-nums"
          />
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]">
        <input
          id="dg-penalty"
          type="checkbox"
          checked={penaltyOnMiss}
          onChange={(e) => setPenaltyOnMiss(e.target.checked)}
          className="h-4 w-4 rounded-none accent-[var(--brand-primary)]"
        />
        <span>Tính điểm phạt nếu không hoàn thành trong ngày (miễn trừ khi xin gia hạn cả ngày)</span>
      </label>

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] pt-4">
        <Button type="button" variant="secondary" size="md" onClick={onClose}>
          Hủy
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="md"
          loading={createMutation.isPending}
          disabled={assignableCourses.length === 0}
        >
          Xác nhận giao mục tiêu
        </Button>
      </div>
    </form>
  );
}

export function DailyGoalModal({
  open,
  courses,
  defaultCourseId,
  onClose,
  onCreated,
}: DailyGoalModalProps) {
  return (
    <ModalDialog
      open={open}
      title="Giao mục tiêu mỗi ngày"
      description="Thiết lập chỉ tiêu nghe chép hoặc dịch lại hằng ngày theo múi giờ Việt Nam (GMT+7)."
      size="lg"
      lightDismiss={false}
      onClose={onClose}
    >
      <DailyGoalForm
        key={`${String(open)}-${defaultCourseId ?? "all"}`}
        courses={courses}
        defaultCourseId={defaultCourseId}
        onClose={onClose}
        onCreated={onCreated}
      />
    </ModalDialog>
  );
}
