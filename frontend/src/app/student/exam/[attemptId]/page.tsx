"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Clock, Lock, Send, StickyNote } from "lucide-react";
import { AuthContext } from "@/components/auth/auth-provider";
import { CbtNotesDrawer, type CbtNoteDrawerItem } from "@/components/exam/cbt-notes-drawer";
import { CbtScoreRingPopover } from "@/components/exam/cbt-score-ring-popover";
import {
  AutosaveIndicator,
  ExamRoomThemeContext,
  ExamShell,
  QuestionNavigator,
  SubmitConfirmationDialog,
  type ExamRoomTheme,
} from "@/components/exam/exam-shell";
import { ListeningExamView } from "@/components/exam/listening-exam-view";
import { QuizExamView } from "@/components/exam/quiz-exam-view";
import type { ReadingAnnotationItem } from "@/components/exam/reading-annotations";
import {
  ReadingExamView,
  type ReadingNotesControlHandle,
} from "@/components/exam/reading-exam-view";
import { Button, QueryState, RiseLogo } from "@/components/ui";
import { createIdempotencyKey } from "@/lib/api/client";
import { examAttemptsApi } from "@/lib/api/endpoints/exam-attempts";
import { mockExamsApi } from "@/lib/api/endpoints/mock-exams";
import { ApiError, getFriendlyErrorMessage, normalizeApiError } from "@/lib/api/error";
import { examKeys, studentKeys, mockExamKeys } from "@/lib/api/query-keys";
import type {
  ExamAnswerValue,
  ExamAttemptDetail,
  ExamPartPublic,
  ExamQuestionReviewItem,
  ExamResultResponse,
  ExamReviewPart,
  ExamReviewResponse,
} from "@/lib/api/types";
import { countAnsweredQuestions } from "@/lib/exam/question-meta";
import { clearCachedExamDraft, useExamAutosave } from "@/lib/exam/use-exam-autosave";
import { useExamTimer } from "@/lib/exam/use-exam-timer";
import { cn } from "@/lib/utils/cn";

const THEME_OPTIONS: ReadonlyArray<{ id: ExamRoomTheme; label: string }> = [
  { id: "light", label: "Sáng" },
  { id: "dark", label: "Tối" },
  { id: "eye", label: "Bảo vệ mắt" },
];

function buildPartsFromReview(review: ExamReviewResponse): ExamPartPublic[] {
  const byPartId = new Map<string, ExamQuestionReviewItem[]>();
  for (const item of review.items) {
    const pid = item.partId || `part-${item.partNumber || 1}`;
    const list = byPartId.get(pid) ?? [];
    list.push(item);
    byPartId.set(pid, list);
  }

  const sourceParts: ExamReviewPart[] =
    review.parts && review.parts.length > 0
      ? review.parts
      : Array.from(byPartId.keys()).map((pid, idx) => ({
          id: pid,
          partNumber: idx + 1,
          title: review.skill === "READING" ? `Passage ${idx + 1}` : `Section ${idx + 1}`,
        }));

  return sourceParts.map((part, idx) => {
    const items = (byPartId.get(part.id) ?? []).sort(
      (a, b) => a.questionNumber - b.questionNumber,
    );
    const numbers = items.map((i) => i.questionNumber);
    const qMin = numbers.length > 0 ? Math.min(...numbers) : 1;
    const qMax = numbers.length > 0 ? Math.max(...numbers) : Math.max(1, items.length);
    const groupType = items[0]?.questionType ?? "MULTIPLE_CHOICE_SINGLE";
    return {
      id: part.id,
      partNumber: part.partNumber ?? idx + 1,
      partType:
        review.skill === "READING"
          ? "PASSAGE"
          : review.skill === "LISTENING"
            ? "SECTION"
            : "QUIZ",
      title: part.title,
      passageTitle: part.passageTitle ?? part.title,
      passageHtml: part.passageHtml ?? "",
      audioAsset: part.audioAsset,
      questionCount: items.length,
      questionNumberRange: { start: qMin, end: qMax },
      questionGroups:
        items.length > 0
          ? [
              {
                id: `rev-grp-${part.id}`,
                partId: part.id,
                groupNumber: 1,
                instructionHtml: "",
                questionType: groupType,
                questionNumberStart: qMin,
                questionNumberEnd: qMax,
                questions: items.map((item) => ({
                  id: item.questionId,
                  groupId: `rev-grp-${part.id}`,
                  questionNumber: item.questionNumber,
                  prompt: item.prompt,
                  questionType: item.questionType,
                  options: item.options,
                })),
              },
            ]
          : [],
    };
  });
}

function buildSyntheticAttemptFromReview(
  result: ExamResultResponse,
  review: ExamReviewResponse,
): ExamAttemptDetail {
  const answers: Record<string, ExamAnswerValue> = {};
  for (const item of review.items) {
    if (item.studentAnswer !== null && item.studentAnswer !== undefined) {
      answers[item.questionId] = item.studentAnswer;
    }
  }
  return {
    attemptId: result.attemptId,
    testId: result.testId,
    testTitle: result.testTitle,
    skill: result.skill,
    mode: result.mode,
    partId: result.partId ?? null,
    studentAssignmentId: result.studentAssignmentId ?? null,
    strictExamMode: result.strictExamMode,
    status: result.status,
    revision: 1,
    startedAt: result.submittedAt,
    expiresAt: null,
    serverTime: result.submittedAt,
    remainingSeconds: 0,
    durationSeconds: 0,
    parts: buildPartsFromReview(review),
    answers,
    flaggedQuestionIds: [],
    lockedCorrectQuestionIds: [],
    attemptOrdinal: result.attemptNumber ?? 1,
    totalQuestions: result.totalQuestions,
    answeredCount: Object.keys(answers).length,
    submittedAt: result.submittedAt,
  };
}

export default function StudentExamAttemptPage() {
  const params = useParams<{ attemptId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const attemptId = decodeURIComponent(params.attemptId);
  const isReviewMode = searchParams.get("view") === "review";

  const attemptQuery = useQuery({
    queryKey: examKeys.attemptDetail(attemptId),
    queryFn: () => examAttemptsApi.getById(attemptId),
    staleTime: 0,
    refetchOnWindowFocus: !isReviewMode,
    refetchOnReconnect: !isReviewMode,
    refetchInterval: ({ state }) =>
      !isReviewMode &&
      state.data?.studentAssignmentId &&
      state.data.status === "IN_PROGRESS"
        ? 15000
        : false,
  });

  const resultQuery = useQuery({
    queryKey: examKeys.attemptResult(attemptId),
    queryFn: () => examAttemptsApi.getResult(attemptId),
    enabled: isReviewMode,
    staleTime: 0,
  });

  const reviewQuery = useQuery({
    queryKey: examKeys.attemptReview(attemptId),
    queryFn: () => examAttemptsApi.getReview(attemptId),
    enabled:
      isReviewMode &&
      (!resultQuery.data || resultQuery.data.answerReviewAvailable),
    retry: false,
    staleTime: 0,
  });

  if (isReviewMode) {
    const reviewError = reviewQuery.error;
    const isForbiddenReviewError =
      reviewQuery.isError &&
      ((reviewError instanceof ApiError && reviewError.statusCode === 403) ||
        normalizeApiError(reviewError).statusCode === 403 ||
        normalizeApiError(reviewError).code === "ANSWER_LOCKED");

    const isLockedReview =
      (resultQuery.data !== undefined && !resultQuery.data.answerReviewAvailable) ||
      isForbiddenReviewError;

    const isNon403ReviewError = reviewQuery.isError && !isLockedReview;

    const isLoadingReview =
      (resultQuery.isLoading && !reviewQuery.data) ||
      (reviewQuery.isLoading && !isLockedReview && !isNon403ReviewError);

    if (isLockedReview) {
      return (
        <ExamShell backHref={`/student/exam/${encodeURIComponent(attemptId)}/result`}>
          <div className="flex min-h-dvh items-center justify-center p-6">
            <div className="rise-chamfer-16 max-w-lg border border-[var(--border-strong)] bg-[var(--surface-card)] p-8 text-center text-[var(--text-primary)]">
              <div className="mx-auto flex h-12 w-12 items-center justify-center bg-[var(--surface-muted)] text-[var(--brand-primary)]">
                <Lock className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-xl font-semibold tracking-tight">
                Chưa mở khóa xem lại bài làm
              </h1>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                {resultQuery.data?.answerReviewLockedReason ||
                  "Đáp án và giải thích chỉ mở khóa sau khi bạn đạt ngưỡng yêu cầu của bài tập."}
              </p>
              <div className="mt-6 flex justify-center">
                <Link
                  href={`/student/exam/${encodeURIComponent(attemptId)}/result`}
                  className="rise-chamfer-8 inline-flex min-h-11 items-center bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
                >
                  Về trang kết quả
                </Link>
              </div>
            </div>
          </div>
        </ExamShell>
      );
    }

    const reviewData = reviewQuery.data;
    const resultData = resultQuery.data;
    const resolvedAttempt =
      attemptQuery.data ??
      (resultData && reviewData
        ? buildSyntheticAttemptFromReview(resultData, reviewData)
        : undefined);

    return (
      <ExamShell backHref={`/student/exam/${encodeURIComponent(attemptId)}/result`}>
        <QueryState
          isLoading={isLoadingReview}
          isError={isNon403ReviewError || (resultQuery.isError && !reviewData)}
          error={isNon403ReviewError ? reviewError : resultQuery.error}
          isEmpty={!resolvedAttempt || !reviewData}
          emptyTitle="Không tìm thấy dữ liệu xem lại bài làm"
          emptyDescription="Vui lòng quay lại trang kết quả và thử lại."
          onRetry={() => {
            if (isNon403ReviewError) {
              void reviewQuery.refetch();
            } else {
              void resultQuery.refetch();
              void reviewQuery.refetch();
            }
          }}
        >
          {resolvedAttempt && reviewData && (
            <ActiveExamWorkspace
              attempt={resolvedAttempt}
              isReviewMode
              reviewResult={resultData ?? null}
              reviewData={reviewData}
              refreshAttempt={async () => (await attemptQuery.refetch()).data}
              onCompleted={() => {
                router.replace(`/student/exam/${encodeURIComponent(attemptId)}/result`);
              }}
            />
          )}
        </QueryState>
      </ExamShell>
    );
  }

  if (attemptQuery.isError && normalizeApiError(attemptQuery.error).code === "PLACEMENT_BLANK_EXPIRED") {
    return <ExamShell backHref="/student/practice?tab=mock"><BlankPlacementNotice /></ExamShell>;
  }

  return (
    <ExamShell backHref="/student/practice">
      <QueryState
        isLoading={attemptQuery.isLoading}
        isError={attemptQuery.isError && !attemptQuery.data}
        error={attemptQuery.error}
        isEmpty={!attemptQuery.data}
        emptyTitle="Không tìm thấy phòng thi"
        emptyDescription="Lượt thi không tồn tại hoặc bạn không có quyền truy cập."
        onRetry={() => void attemptQuery.refetch()}
      >
        {attemptQuery.data && (
          <ActiveExamWorkspace
            key={attemptId}
            attempt={attemptQuery.data}
            isReviewMode={false}
            reviewResult={null}
            reviewData={null}
            refreshAttempt={async () => {
              const latest = await attemptQuery.refetch();
              return latest.isSuccess ? latest.data : undefined;
            }}
            onCompleted={() => {
              void queryClient.invalidateQueries({ queryKey: examKeys.attemptsRoot });
              void queryClient.invalidateQueries({ queryKey: studentKeys.dashboard });
              if (attemptQuery.data?.mockExamSessionId) {
                void queryClient.invalidateQueries({ queryKey: studentKeys.profile });
                void queryClient.invalidateQueries({ queryKey: mockExamKeys.studentList });
              }
              router.replace(`/student/exam/${encodeURIComponent(attemptId)}/result`);
            }}
          />
        )}
      </QueryState>
    </ExamShell>
  );
}

function BlankPlacementNotice() {
  return (
    <div role="alert" className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-950">
      Phần thi đã hết giờ và chưa có câu trả lời. Bạn có thể làm lại phần này khi kỳ thi còn mở.{" "}
      <Link href="/student/practice?tab=mock" className="font-bold underline">Quay lại danh sách thi thử</Link>
    </div>
  );
}

function ActiveExamWorkspace({
  attempt,
  isReviewMode,
  reviewResult,
  reviewData,
  refreshAttempt,
  onCompleted,
}: {
  attempt: ExamAttemptDetail;
  isReviewMode: boolean;
  reviewResult: ExamResultResponse | null;
  reviewData: ExamReviewResponse | null;
  refreshAttempt: () => Promise<ExamAttemptDetail | undefined>;
  onCompleted: () => void;
}) {
  const router = useRouter();
  const auth = useContext(AuthContext);
  const roomThemeCtx = useContext(ExamRoomThemeContext);
  const studentName = auth?.user?.fullName?.trim() || "Học viên RISE";

  const [selectedPartId, setSelectedPartId] = useState<string>(attempt.parts[0]?.id ?? "");
  const activePartId = attempt.parts.some((p) => p.id === selectedPartId)
    ? selectedPartId
    : (attempt.parts[0]?.id ?? "");
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [isSubmitPending, setIsSubmitPending] = useState(false);
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const [annotationsByPassage, setAnnotationsByPassage] = useState<
    Record<string, ReadingAnnotationItem[]>
  >({});
  const [pendingJumpAnn, setPendingJumpAnn] = useState<{
    id: string;
    passageId: string;
  } | null>(null);
  const [serverLocked, setServerLocked] = useState(
    isReviewMode || attempt.status === "SUBMITTED" || attempt.status === "EXPIRED",
  );

  const notesControlRef = useRef<ReadingNotesControlHandle | null>(null);
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const submittingRef = useRef(false);

  const isLocked = isReviewMode || serverLocked || attempt.status !== "IN_PROGRESS";
  const isUntimed = attempt.durationSeconds <= 0 && !(attempt.skill === "LISTENING" && attempt.expiresAt);
  const attemptOrdinal = attempt.attemptOrdinal ?? 1;

  const lockedCorrectQuestionIds = useMemo(
    () => new Set(isReviewMode ? [] : (attempt.lockedCorrectQuestionIds ?? [])),
    [attempt.lockedCorrectQuestionIds, isReviewMode],
  );

  const reviewItemsByQuestionId = useMemo(() => {
    if (!isReviewMode || !reviewData) return undefined;
    const map: Record<string, ExamQuestionReviewItem> = {};
    for (const item of reviewData.items) {
      map[item.questionId] = item;
      map[String(item.questionNumber)] = item;
    }
    return map;
  }, [isReviewMode, reviewData]);

  const timer = useExamTimer({
    expiresAt: attempt.expiresAt,
    serverTime: attempt.serverTime,
    initialRemainingSeconds: attempt.remainingSeconds,
    active: !isLocked && !isUntimed,
    onExpire: () => {
      if (!isReviewMode && !isUntimed) void executeSubmit("expiry");
    },
  });

  const autosave = useExamAutosave({
    attemptId: attempt.attemptId,
    initialAnswers: attempt.answers,
    initialFlaggedIds: attempt.flaggedQuestionIds ?? [],
    initialRevision: attempt.revision,
    remainingSeconds: isUntimed ? null : timer.remainingSeconds,
    disabled: isLocked || (!isUntimed && timer.isExpired) || isSubmitPending,
    onServerSync: ({ serverTime, remainingSeconds }) => {
      timer.syncServerClock(serverTime, remainingSeconds);
    },
    onAttemptLocked: () => {
      setServerLocked(true);
    },
  });

  const [advanceMockError, setAdvanceMockError] = useState<string | null>(null);
  const submitMutation = useMutation({
    networkMode: "always",
    onMutate: () => {
      setIsSubmitPending(true);
      setAdvanceMockError(null);
    },
    mutationFn: async (source: "manual" | "expiry") => {
      if (source === "expiry") return examAttemptsApi.expire(attempt.attemptId);
      const flushed = await autosave.flushBeforeSubmit();
      return examAttemptsApi.submit(
        attempt.attemptId,
        {
          expectedRevision: flushed.revision,
          answers: flushed.answers,
          flaggedQuestionIds: flushed.flaggedQuestionIds,
        },
        idempotencyKeyRef.current,
      );
    },
    onSuccess: async (result) => {
      setServerLocked(true);
      clearCachedExamDraft(attempt.attemptId);
      setSubmitOpen(false);
      const mockSessionId = result.mockExamSessionId ?? attempt.mockExamSessionId ?? null;
      if (result.skill === "LISTENING" && mockSessionId) {
        try {
          const nextLeg = await mockExamsApi.advanceToReading(mockSessionId);
          router.replace(`/student/exam/${encodeURIComponent(nextLeg.attempt.attemptId)}`);
          return;
        } catch (err) {
          setAdvanceMockError(getFriendlyErrorMessage(err));
          return;
        }
      }
      onCompleted();
    },
    onSettled: () => {
      setIsSubmitPending(false);
    },
  });

  const blankExpired = submitMutation.isError &&
    normalizeApiError(submitMutation.error).code === "PLACEMENT_BLANK_EXPIRED";

  async function executeSubmit(source: "manual" | "expiry") {
    if (submittingRef.current || isReviewMode) return;
    submittingRef.current = true;
    try {
      await submitMutation.mutateAsync(source);
    } catch (err) {
      const code = normalizeApiError(err).code;
      if (source === "manual" && code === "ANSWERS_REVISION_CONFLICT") {
        setSubmitOpen(false);
        idempotencyKeyRef.current = createIdempotencyKey();
        const latest = await refreshAttempt();
        if (latest?.status === "IN_PROGRESS" && autosave.syncRejectedSubmit(latest)) {
          submitMutation.reset();
        }
        return;
      }
      if (source === "expiry" && code === "ATTEMPT_STILL_ACTIVE") {
        const latest = await refreshAttempt();
        if (latest?.status === "IN_PROGRESS") {
          timer.syncServerClock(latest.serverTime, latest.remainingSeconds);
          submitMutation.reset();
        }
        return;
      }
      if (code === "PLACEMENT_BLANK" || code === "PLACEMENT_BLANK_EXPIRED") {
        setSubmitOpen(false);
        idempotencyKeyRef.current = createIdempotencyKey();
        if (code === "PLACEMENT_BLANK_EXPIRED") clearCachedExamDraft(attempt.attemptId);
      }
      if (code === "ATTEMPT_ALREADY_SUBMITTED") {
        clearCachedExamDraft(attempt.attemptId);
        onCompleted();
      }
    } finally {
      submittingRef.current = false;
    }
  }

  const [exitError, setExitError] = useState(false);
  const handleSaveAndExit = async (destination?: "/") => {
    if (submittingRef.current) return;
    setExitError(false);
    if (!isLocked) {
      try {
        await autosave.flushBeforeSubmit();
      } catch {
        setExitError(true);
        return;
      }
    }
    const backHref = attempt.mockExamSessionId
      ? "/student/practice?tab=mock"
      : attempt.studentAssignmentId
        ? "/student/assignments"
        : `/student/practice/${encodeURIComponent(attempt.testId)}`;
    router.push(destination ?? backHref);
  };

  useEffect(() => {
    if (!pendingJumpAnn) return;
    if (activePartId !== pendingJumpAnn.passageId) return;
    const raf =
      typeof window !== "undefined" && typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame(() => {
            notesControlRef.current?.scrollToAnnotation(
              pendingJumpAnn.id,
              pendingJumpAnn.passageId,
            );
            setPendingJumpAnn(null);
          })
        : null;
    if (raf === null) {
      notesControlRef.current?.scrollToAnnotation(
        pendingJumpAnn.id,
        pendingJumpAnn.passageId,
      );
    }
    return () => {
      if (raf !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(raf);
      }
    };
  }, [activePartId, pendingJumpAnn]);

  const handleAnnotationsSnapshot = useCallback(
    (byPassage: Record<string, ReadingAnnotationItem[]>) => {
      setAnnotationsByPassage(byPassage);
    },
    [],
  );

  const drawerItems = useMemo<CbtNoteDrawerItem[]>(() => {
    const labelById = new Map<string, string>();
    for (const part of attempt.parts) {
      labelById.set(
        part.id,
        part.partType === "PASSAGE"
          ? `Passage ${part.partNumber}`
          : `Part ${part.partNumber}`,
      );
    }
    const flat: CbtNoteDrawerItem[] = [];
    for (const [pid, list] of Object.entries(annotationsByPassage)) {
      const passageLabel = labelById.get(pid);
      for (const item of list) {
        flat.push({ ...item, passageLabel });
      }
    }
    return flat;
  }, [annotationsByPassage, attempt.parts]);

  const handleJumpToNote = (item: CbtNoteDrawerItem) => {
    if (item.passageId && attempt.parts.some((p) => p.id === item.passageId)) {
      setSelectedPartId(item.passageId);
      setPendingJumpAnn({ id: item.id, passageId: item.passageId });
    } else {
      notesControlRef.current?.scrollToAnnotation(item.id, item.passageId);
    }
  };

  const flaggedSet = useMemo(() => new Set(autosave.flaggedIds), [autosave.flaggedIds]);
  const answeredCount = countAnsweredQuestions(autosave.answers);
  const strictListening =
    Boolean(attempt.studentAssignmentId) || Boolean(attempt.strictExamMode);
  const currentRoomTheme = roomThemeCtx?.roomTheme ?? "light";

  return (
    <div className="flex h-screen h-dvh max-h-dvh w-full flex-col overflow-hidden bg-[var(--surface-page)] text-[var(--text-primary)]">
      {/* RISE 4.0 Black Header (#000000 / --sidebar-bg) */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-white/15 bg-[var(--sidebar-bg)] text-white">
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Left: RiseLogo + Test Title + Student Name & Attempt Ordinal */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
            <Link
              href="/"
              aria-label="RISE IELTS"
              className="inline-flex min-h-11 shrink-0 items-center"
              onNavigate={(event) => {
                event.preventDefault();
                void handleSaveAndExit("/");
              }}
            >
              <RiseLogo variant="wordmark" tone="white" className="h-6" decorative />
            </Link>
            <div className="h-6 w-px bg-white/20" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="m-0 truncate text-sm font-semibold tracking-tight text-white sm:text-base">
                {attempt.testTitle}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#C9C7D1]">
                <span className="truncate">{studentName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#A998FF]">
                  {isReviewMode ? "Xem lại bài đã đạt" : `Lần ${attemptOrdinal}`}
                </span>
                {!isReviewMode && (
                  <>
                    <span aria-hidden="true" className="hidden sm:inline">
                      ·
                    </span>
                    <span className="hidden font-mono tabular-nums sm:inline">
                      {answeredCount}/{attempt.totalQuestions} câu
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Center: Countdown Timer OR Score Ring Popover (?view=review) */}
          <div className="flex items-center justify-center">
            {isReviewMode && reviewResult ? (
              <CbtScoreRingPopover
                result={reviewResult}
                attemptOrdinal={attemptOrdinal}
              />
            ) : isUntimed ? (
              <span
                data-testid="exam-timer"
                className="inline-flex min-h-9 items-center gap-1.5 border border-white/20 bg-[#17161C] px-3 text-xs font-semibold text-white"
              >
                <Clock className="h-3.5 w-3.5 text-[#A998FF]" aria-hidden="true" />
                Không giới hạn giờ
              </span>
            ) : (
              <div
                data-testid="exam-timer"
                className={cn(
                  "inline-flex min-h-9 items-center gap-2 border px-3 py-1 font-mono text-xs font-bold tabular-nums",
                  timer.isExpired || attempt.status === "EXPIRED" || timer.isCritical
                    ? "lms-timer-urgent border-[#FF9389] bg-[#361515] text-[#FF9389]"
                    : timer.isWarningLow
                      ? "border-[#F2BD55] bg-[#33240C] text-[#F2BD55]"
                      : "border-white/20 bg-[#17161C] text-white",
                )}
              >
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {timer.isExpired || attempt.status === "EXPIRED"
                    ? "00:00 (Hết giờ)"
                    : `${timer.formatted} còn lại`}
                </span>
              </div>
            )}
          </div>

          {/* Right: 3-way Theme Switcher, Save/Exit or Back, Ghi chú [N], Nộp bài */}
          <div className="flex flex-wrap items-center gap-2">
            {roomThemeCtx && (
              <div
                role="group"
                aria-label="Chế độ hiển thị phòng thi"
                data-testid="exam-theme-switcher"
                className="inline-flex items-center border border-white/20 bg-[#17161C] p-0.5"
              >
                {THEME_OPTIONS.map((opt) => {
                  const active = currentRoomTheme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => roomThemeCtx.setRoomTheme(opt.id)}
                      className={cn(
                        "cursor-pointer border-0 px-2 py-1 text-[11px] font-semibold transition-colors",
                        active
                          ? "bg-white text-black"
                          : "bg-transparent text-[#C9C7D1] hover:text-white",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              data-testid="cbt-notes-drawer-toggle"
              aria-expanded={notesDrawerOpen}
              onClick={() => setNotesDrawerOpen((v) => !v)}
              className={cn(
                "rise-chamfer-6 inline-flex min-h-9 cursor-pointer items-center gap-1.5 border px-2.5 text-xs font-semibold transition-colors",
                notesDrawerOpen
                  ? "border-[#A998FF] bg-[#5538EE] text-white"
                  : "border-white/25 bg-[#17161C] text-white hover:border-white",
              )}
            >
              <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ghi chú [{drawerItems.length}]</span>
            </button>

            {isReviewMode ? (
              <Link
                href={`/student/exam/${encodeURIComponent(attempt.attemptId)}/result`}
                className="rise-chamfer-6 inline-flex min-h-9 items-center border border-white/25 bg-[#17161C] px-3 text-xs font-semibold text-white transition-colors hover:border-white"
              >
                Về trang kết quả
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleSaveAndExit()}
                  className="rise-chamfer-6 inline-flex min-h-9 cursor-pointer items-center border border-white/25 bg-[#17161C] px-3 text-xs font-semibold text-white transition-colors hover:border-white"
                >
                  Lưu và thoát
                </button>
                <button
                  type="button"
                  disabled={isLocked || (!isUntimed && timer.isExpired) || submitMutation.isPending}
                  onClick={() => setSubmitOpen(true)}
                  data-testid="exam-submit-open-btn"
                  className="rise-chamfer-8 inline-flex min-h-9 cursor-pointer items-center gap-1.5 border-0 bg-[#5538EE] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#4328D6] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Nộp bài
                </button>
              </>
            )}
          </div>
        </div>

        {/* Subtle autosave status strip inside header during active attempt */}
        {!isReviewMode && (
          <div className="flex items-center justify-between border-t border-white/10 bg-[#17161C] px-4 py-1 text-[11px] sm:px-6">
            <span className="text-[#C9C7D1]">
              {lockedCorrectQuestionIds.size > 0
                ? `Chế độ làm lại câu sai · ${lockedCorrectQuestionIds.size} câu đã đúng được khóa`
                : `${attempt.skill} · ${attempt.mode === "FULL" ? "Full Test" : "Part Practice"}`}
            </span>
            <div className="[&_span]:text-[#E2E0E8]">
              <AutosaveIndicator
                status={autosave.syncStatus}
                lastSavedAt={autosave.lastSavedAt}
                errorMessage={autosave.errorMessage}
                onRetry={() => void autosave.flush()}
              />
            </div>
          </div>
        )}
      </header>

      {exitError && !isLocked && (
        <p role="alert" className="bg-amber-50 px-4 py-2 text-sm text-amber-950">
          Bạn vẫn đang ở trong bài. Hãy kiểm tra trạng thái lưu và bấm “Lưu và thoát” lần nữa.
        </p>
      )}
      {!isReviewMode && autosave.conflictNotice && (
        <p role="alert" className="bg-amber-50 px-4 py-2 text-sm text-amber-950">
          {autosave.conflictNotice}
        </p>
      )}
      {!isReviewMode && blankExpired && <BlankPlacementNotice />}
      {!isReviewMode && isLocked && !blankExpired && (
        <div
          role="status"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm font-medium text-amber-950"
        >
          {attempt.status === "EXPIRED" || (!isUntimed && timer.isExpired)
            ? "Thời gian làm bài đã hết. Bài thi đã khóa chỉnh sửa."
            : "Lượt làm bài này đã được nộp."}{" "}
          <Link
            href={`/student/exam/${encodeURIComponent(attempt.attemptId)}/result`}
            className="ml-2 font-bold text-[#3A22C4] underline"
          >
            Xem kết quả ngay
          </Link>
        </div>
      )}

      {advanceMockError && (
        <div
          role="alert"
          className="mx-auto mt-3 flex max-w-3xl flex-wrap items-center justify-between gap-2 border border-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] px-4 py-2 text-sm text-[var(--semantic-warn)]"
        >
          <span>
            Đã nộp xong phần Listening nhưng chưa tự chuyển sang Reading: {advanceMockError}
          </span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              const sid = attempt.mockExamSessionId;
              if (!sid) {
                onCompleted();
                return;
              }
              void (async () => {
                try {
                  const nextLeg = await mockExamsApi.advanceToReading(sid);
                  router.replace(`/student/exam/${encodeURIComponent(nextLeg.attempt.attemptId)}`);
                } catch (err) {
                  setAdvanceMockError(getFriendlyErrorMessage(err));
                }
              })();
            }}
          >
            Vào phần Reading
          </Button>
        </div>
      )}

      {submitMutation.isError && !blankExpired &&
        (submitMutation.variables !== "expiry" || timer.isExpired) && (
        <div className="mx-auto mt-3 flex max-w-3xl items-center gap-2 border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{getFriendlyErrorMessage(submitMutation.error)}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void executeSubmit(submitMutation.variables === "expiry" ? "expiry" : "manual")}
          >
            {submitMutation.variables === "expiry" ? "Kiểm tra lại thời gian" : "Thử nộp lại"}
          </Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {attempt.skill === "READING" ? (
            <ReadingExamView
              parts={attempt.parts}
              activePartId={activePartId}
              onSelectPart={setSelectedPartId}
              answers={autosave.answers}
              flaggedIds={flaggedSet}
              lockedQuestionIds={lockedCorrectQuestionIds}
              reviewItemsByQuestionId={reviewItemsByQuestionId}
              activeQuestionId={activeQuestionId}
              disabled={isLocked || (!isUntimed && timer.isExpired)}
              readOnly={isReviewMode}
              enableVocabNotebook={
                isReviewMode ||
                isLocked ||
                (Boolean(attempt.studentAssignmentId) && !attempt.strictExamMode)
              }
              testId={attempt.testId}
              testTitle={attempt.testTitle}
              onAnswerChange={autosave.setAnswer}
              onToggleFlag={isReviewMode ? undefined : autosave.toggleFlag}
              onAnnotationsSnapshot={handleAnnotationsSnapshot}
              notesControlRef={notesControlRef}
            />
          ) : attempt.skill === "LISTENING" ? (
            <ListeningExamView
              attemptId={attempt.attemptId}
              parts={attempt.parts}
              activePartId={activePartId}
              onSelectPart={setSelectedPartId}
              answers={autosave.answers}
              flaggedIds={flaggedSet}
              lockedQuestionIds={lockedCorrectQuestionIds}
              reviewItemsByQuestionId={reviewItemsByQuestionId}
              activeQuestionId={activeQuestionId}
              disabled={isLocked || (!isUntimed && timer.isExpired)}
              readOnly={isReviewMode}
              attemptOrdinal={attemptOrdinal}
              strictExamMode={strictListening}
              isReviewMode={isReviewMode}
              onAnswerChange={autosave.setAnswer}
              onToggleFlag={isReviewMode ? undefined : autosave.toggleFlag}
            />
          ) : (
            <QuizExamView
              skill={attempt.skill}
              parts={attempt.parts}
              answers={autosave.answers}
              flaggedIds={flaggedSet}
              lockedQuestionIds={lockedCorrectQuestionIds}
              reviewItemsByQuestionId={reviewItemsByQuestionId}
              activeQuestionId={activeQuestionId}
              disabled={isLocked || (!isUntimed && timer.isExpired)}
              readOnly={isReviewMode}
              onAnswerChange={autosave.setAnswer}
              onToggleFlag={isReviewMode ? undefined : autosave.toggleFlag}
            />
          )}
        </main>

        <CbtNotesDrawer
          open={notesDrawerOpen}
          onClose={() => setNotesDrawerOpen(false)}
          items={drawerItems}
          onJumpTo={handleJumpToNote}
          onSaveEdit={(id, note) => notesControlRef.current?.saveNote(id, note)}
          onDelete={(id) => notesControlRef.current?.removeAnnotation(id)}
        />
      </div>

      <QuestionNavigator
        parts={attempt.parts}
        activePartId={activePartId}
        answers={autosave.answers}
        flaggedIds={flaggedSet}
        lockedQuestionIds={lockedCorrectQuestionIds}
        activeQuestionId={activeQuestionId}
        readOnly={isReviewMode || isLocked}
        onSelectPart={setSelectedPartId}
        onToggleFlag={isReviewMode ? undefined : autosave.toggleFlag}
        onSelectQuestion={(partId, questionId) => {
          setSelectedPartId(partId);
          setActiveQuestionId(questionId);
        }}
      />

      {!isReviewMode && (
        <SubmitConfirmationDialog
          open={submitOpen}
          answeredCount={answeredCount}
          totalQuestions={attempt.totalQuestions}
          flaggedCount={autosave.flaggedIds.length}
          isSubmitting={submitMutation.isPending}
          onClose={() => setSubmitOpen(false)}
          onConfirm={() => void executeSubmit("manual")}
        />
      )}
    </div>
  );
}
