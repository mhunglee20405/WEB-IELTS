"use client";

import React, { createContext, useContext, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  Flag,
  Loader2,
  Moon,
  RefreshCw,
  Send,
  Sun,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import type {
  ExamActiveAttemptBanner,
  ExamAnswerValue,
  ExamMode,
  ExamPartPublic,
  ExamSkill,
} from "@/lib/api/types";
import type { ExamAutosaveStatus } from "@/lib/exam/use-exam-autosave";
import { isAnsweredValue } from "@/lib/exam/question-meta";
import { cn } from "@/lib/utils/cn";

export type ExamRoomTheme = "light" | "dark" | "eye";

export const ExamRoomThemeContext = createContext<{
  roomTheme: ExamRoomTheme;
  setRoomTheme: (theme: ExamRoomTheme) => void;
  examDark: boolean;
  toggleExamDark: () => void;
} | null>(null);

export function ExamTimer({
  formatted,
  isWarningLow,
  isCritical,
  isExpired,
}: {
  formatted: string;
  isWarningLow: boolean;
  isCritical: boolean;
  isExpired: boolean;
}) {
  return (
    <div
      data-testid="exam-timer"
      className={cn(
        "inline-flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-1.5 font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums",
        isExpired
          ? "shadow-[inset_3px_0_0_0_#DC2626]"
          : isCritical
            ? "lms-timer-urgent shadow-[inset_3px_0_0_0_#DC2626]"
            : isWarningLow
              ? "shadow-[inset_3px_0_0_0_#D97706]"
              : "",
      )}
    >
      <Clock
        className={cn(
          "h-4 w-4 shrink-0",
          isExpired || isCritical
            ? "text-[#DC2626]"
            : isWarningLow
              ? "text-[#D97706]"
              : "text-[var(--text-primary)]",
        )}
      />
      <span>{isExpired ? "00:00 (Hết giờ)" : formatted}</span>
    </div>
  );
}

export function ExamProgress({
  answeredCount,
  totalQuestions,
}: {
  answeredCount: number;
  totalQuestions: number;
}) {
  const safeTotal = Math.max(1, totalQuestions);
  const percent = Math.round((answeredCount / safeTotal) * 100);
  return (
    <div className="flex items-center gap-2.5 text-xs text-[var(--text-primary)]">
      <progress
        className="lms-progress h-2 w-24 overflow-hidden sm:w-32"
        value={answeredCount}
        max={safeTotal}
        aria-label={`Tiến độ trả lời: ${answeredCount} trên ${totalQuestions} câu`}
      />
      <span className="font-bold tabular-nums">
        {answeredCount}/{totalQuestions} câu ({percent}%)
      </span>
    </div>
  );
}

export function AutosaveIndicator({
  status,
  lastSavedAt,
  errorMessage,
  onRetry,
}: {
  status: ExamAutosaveStatus;
  lastSavedAt: string | null;
  errorMessage: string | null;
  onRetry?: () => void;
}) {
  if (status === "saving" || status === "conflict") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700"
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {status === "conflict" ? "Đang đồng bộ lại..." : "Đang lưu nháp..."}
      </span>
    );
  }

  if (status === "unsynced") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700"
      >
        <CloudOff className="h-3.5 w-3.5" />
        <span>{errorMessage ?? "Chưa đồng bộ máy chủ"}</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
          >
            <RefreshCw className="h-3 w-3" />
            Lưu lại
          </button>
        )}
      </span>
    );
  }

  if (status === "saved" && lastSavedAt) {
    const timeLabel = new Date(lastSavedAt).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        Đã lưu lúc {timeLabel}
      </span>
    );
  }

  return <span className="text-xs text-slate-500">Tự động lưu mỗi khi nhập</span>;
}

export function ExamHeader({
  title,
  skill,
  mode,
  backHref,
  timerNode,
  progressNode,
  autosaveNode,
  isPreview = false,
  isSubmitting = false,
  isLocked = false,
  onRequestSubmit,
}: {
  title: string;
  skill: ExamSkill;
  mode: ExamMode;
  backHref: string;
  timerNode?: React.ReactNode;
  progressNode?: React.ReactNode;
  autosaveNode?: React.ReactNode;
  isPreview?: boolean;
  isSubmitting?: boolean;
  isLocked?: boolean;
  onRequestSubmit?: () => void;
}) {
  const roomTheme = useContext(ExamRoomThemeContext);

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]">
      <div className="flex w-full max-w-none flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={backHref}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Thoát phòng thi</span>
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="info">
                {skill === "READING"
                  ? "Reading"
                  : skill === "LISTENING"
                    ? "Listening"
                    : skill === "VOCABULARY"
                      ? "Vocabulary"
                      : "Grammar"}
              </Badge>
              <Badge variant="neutral">
                {isPreview
                  ? "Xem trước đề"
                  : skill === "VOCABULARY" || skill === "GRAMMAR"
                    ? "Trắc nghiệm"
                    : mode === "FULL"
                      ? "Full Test"
                      : "Part Practice"}
              </Badge>
            </div>
            <h1 className="mt-0.5 truncate text-sm font-bold text-slate-900 sm:text-base">
              {title}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {autosaveNode}
          {progressNode}
          {timerNode}
          {roomTheme ? (
            <button
              type="button"
              onClick={roomTheme.toggleExamDark}
              aria-pressed={roomTheme.examDark}
              aria-label={
                roomTheme.examDark
                  ? "Chuyển phòng thi sang chế độ sáng"
                  : "Chuyển phòng thi sang chế độ tối"
              }
              title={
                roomTheme.examDark
                  ? "Phòng thi: Chuyển sang nền Sáng (#F5F5F5)"
                  : "Phòng thi: Chuyển sang nền Tối (#0A0A0A)"
              }
              data-testid="exam-theme-toggle"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              {roomTheme.examDark ? (
                <Sun className="h-4 w-4 text-[#A998FF]" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          ) : null}
          {onRequestSubmit && !isPreview && (
            <Button
              variant="primary"
              size="sm"
              loading={isSubmitting}
              disabled={isLocked || isSubmitting}
              onClick={onRequestSubmit}
              data-testid="exam-submit-open-btn"
            >
              <Send className="h-3.5 w-3.5" />
              Nộp bài
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}

export function QuestionNavigator({
  parts,
  activePartId,
  answers,
  flaggedIds,
  lockedQuestionIds,
  activeQuestionId,
  onSelectPart,
  onSelectQuestion,
  onToggleFlag,
  readOnly = false,
}: {
  parts: ExamPartPublic[];
  activePartId: string;
  answers: Record<string, ExamAnswerValue | undefined>;
  flaggedIds: Set<string>;
  lockedQuestionIds?: Set<string>;
  activeQuestionId: string | null;
  onSelectPart?: (partId: string) => void;
  onSelectQuestion: (partId: string, questionId: string) => void;
  onToggleFlag?: (questionId: string) => void;
  readOnly?: boolean;
}) {
  const jumpSeqRef = useRef(0);

  const flatQuestions = parts.flatMap((part) =>
    part.questionGroups.flatMap((g) =>
      g.questions.map((q) => ({
        partId: part.id,
        questionId: q.id,
        questionNumber: q.questionNumber,
        isLockedCorrect: Boolean(
          lockedQuestionIds?.has(q.id) ||
            lockedQuestionIds?.has(String(q.questionNumber)),
        ),
      })),
    ),
  );

  const navigableQuestions =
    lockedQuestionIds && lockedQuestionIds.size > 0
      ? flatQuestions.filter((q) => !q.isLockedCorrect)
      : flatQuestions;

  const currentFlatIdx = flatQuestions.findIndex(
    (q) => q.questionId === activeQuestionId,
  );
  const currentQuestion =
    currentFlatIdx >= 0 ? flatQuestions[currentFlatIdx] : flatQuestions[0];

  const handleStep = (direction: -1 | 1) => {
    if (navigableQuestions.length === 0) return;
    const navIdx = navigableQuestions.findIndex(
      (q) => q.questionId === currentQuestion?.questionId,
    );
    const nextIdx =
      navIdx === -1
        ? direction === 1
          ? 0
          : navigableQuestions.length - 1
        : (navIdx + direction + navigableQuestions.length) %
          navigableQuestions.length;
    const target = navigableQuestions[nextIdx];
    if (target) {
      void handleJump(target.partId, target.questionId);
    }
  };

  const handleJump = async (partId: string, questionId: string) => {
    const seq = ++jumpSeqRef.current;
    onSelectQuestion(partId, questionId);

    // Allow React frame render when switching parts before awaiting scroll completion
    await new Promise<void>((resolve) => {
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });
    if (seq !== jumpSeqRef.current) return;

    const target = document.getElementById(`exam-question-${questionId}`);
    if (!target) return;

    if (!target.hasAttribute("tabindex") && target.tabIndex < 0) {
      target.setAttribute("tabindex", "-1");
    }

    if (typeof target.scrollIntoView === "function") {
      const result = target.scrollIntoView({
        behavior: "smooth",
        block: "center",
      }) as unknown;
      if (result && typeof (result as Promise<void>).then === "function") {
        await result;
      }
    }
    if (seq !== jumpSeqRef.current) return;
    target.focus({ preventScroll: true });
    const interactiveInput = target.querySelector<HTMLElement>(
      'input:not([disabled]):not([type="hidden"]):not(.sr-only), select:not([disabled]), textarea:not([disabled])',
    );
    interactiveInput?.focus({ preventScroll: true });
  };

  const activePart = parts.find((p) => p.id === activePartId) ?? parts[0];

  return (
    <nav
      aria-label="Điều hướng câu hỏi"
      className="sticky bottom-0 z-20 shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2 text-[var(--text-primary)] sm:px-6"
    >
      <div className="flex w-full max-w-none flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 overflow-x-auto pb-0.5">
          {parts.map((part) => {
            const totalInPart = part.questionGroups.reduce(
              (acc, g) => acc + g.questions.length,
              0,
            );
            const answeredInPart = part.questionGroups.reduce(
              (acc, g) =>
                acc +
                g.questions.filter((q) => isAnsweredValue(answers[q.id])).length,
              0,
            );
            const isSelectedPart = part.id === activePart?.id;
            const partShortLabel =
              part.partType === "QUIZ"
                ? "Câu"
                : `Part ${part.partNumber}`;

            return (
              <div
                key={part.id}
                className={cn(
                  "flex items-center gap-1 rounded-none border px-2 py-1",
                  isSelectedPart
                    ? "border-[var(--border-strong)] bg-[var(--surface-page)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-card)]",
                )}
              >
                {onSelectPart ? (
                  <button
                    type="button"
                    onClick={() => onSelectPart(part.id)}
                    className={cn(
                      "mr-1 cursor-pointer border-0 bg-transparent px-1 text-[11px] font-bold tracking-[0.06em] whitespace-nowrap",
                      isSelectedPart
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    {partShortLabel} {answeredInPart}/{totalInPart}
                  </button>
                ) : (
                  <span className="mr-1 text-[11px] font-bold tracking-[0.06em] text-[var(--text-primary)] whitespace-nowrap">
                    {partShortLabel} {answeredInPart}/{totalInPart}
                  </span>
                )}
                {part.questionGroups.flatMap((g) =>
                  g.questions.map((q) => {
                    const answered = isAnsweredValue(answers[q.id]);
                    const flagged = flaggedIds.has(q.id);
                    const current = activeQuestionId === q.id;
                    const isLockedCorrect = Boolean(
                      lockedQuestionIds?.has(q.id) ||
                        lockedQuestionIds?.has(String(q.questionNumber)),
                    );
                    return (
                      <button
                        key={q.id}
                        type="button"
                        data-locked-correct={isLockedCorrect ? "true" : undefined}
                        onClick={() => void handleJump(part.id, q.id)}
                        aria-label={`Đi tới câu ${q.questionNumber}${isLockedCorrect ? ", đã đúng ở lần trước" : ""}${answered ? ", đã trả lời" : ", chưa trả lời"}${flagged ? ", đã gắn cờ" : ""}`}
                        className={cn(
                          "rise-chamfer-6 relative inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-none px-1.5 font-mono text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
                          current
                            ? "border-2 border-[var(--brand-primary)]"
                            : "border border-[var(--border-strong)]",
                          isLockedCorrect
                            ? "border-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]"
                            : answered
                              ? "bg-[var(--text-primary)] text-[var(--surface-card)]"
                              : "bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                        )}
                      >
                        {q.questionNumber}
                        {flagged && (
                          <span
                            aria-hidden="true"
                            className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 border border-[var(--surface-card)] bg-[#D97706]"
                          />
                        )}
                      </button>
                    );
                  }),
                )}
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!readOnly && onToggleFlag && currentQuestion && !currentQuestion.isLockedCorrect && (
            <button
              type="button"
              onClick={() => onToggleFlag(currentQuestion.questionId)}
              aria-pressed={flaggedIds.has(currentQuestion.questionId)}
              className={cn(
                "rise-chamfer-6 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-none border px-2.5 text-xs font-semibold transition-colors",
                flaggedIds.has(currentQuestion.questionId)
                  ? "border-[#D97706] bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]"
                  : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
              )}
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                Đánh dấu câu {currentQuestion.questionNumber}
              </span>
            </button>
          )}
          {navigableQuestions.length > 0 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                aria-label="Câu trước"
                onClick={() => handleStep(-1)}
                className="rise-chamfer-6 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Câu sau"
                onClick={() => handleStep(1)}
                className="rise-chamfer-6 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}

export function SubmitConfirmationDialog({
  open,
  answeredCount,
  totalQuestions,
  flaggedCount,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  open: boolean;
  answeredCount: number;
  totalQuestions: number;
  flaggedCount: number;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const unanswered = Math.max(0, totalQuestions - answeredCount);
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Xác nhận nộp bài thi"
      description="Sau khi nộp bài, máy chủ sẽ chấm điểm tự động và khóa chỉnh sửa cho lượt thi này."
    >
      <div className="space-y-4 text-sm text-slate-700">
        <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
          <div>
            <p className="text-xs text-slate-500">Đã trả lời</p>
            <p className="text-lg font-bold text-emerald-700">{answeredCount}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Bỏ trống</p>
            <p className="text-lg font-bold text-amber-700">{unanswered}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Đang gắn cờ</p>
            <p className="text-lg font-bold text-blue-700">{flaggedCount}</p>
          </div>
        </div>

        {unanswered > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Bạn vẫn còn <strong>{unanswered} câu chưa trả lời</strong>. Bạn có thể quay lại kiểm tra hoặc nhấn xác nhận nộp ngay.
            </span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Tiếp tục làm bài
          </Button>
          <Button
            variant="primary"
            loading={isSubmitting}
            onClick={onConfirm}
            data-testid="exam-submit-confirm-btn"
          >
            Xác nhận nộp bài
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}

export function AttemptResumeDialog({
  open,
  activeAttempt,
  onClose,
  onResume,
  onStartFresh,
}: {
  open: boolean;
  activeAttempt: ExamActiveAttemptBanner | null;
  onClose: () => void;
  onResume: (attemptId: string) => void;
  onStartFresh: () => void;
}) {
  if (!activeAttempt) return null;
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Phát hiện lượt làm bài đang mở"
      description="Hệ thống đã lưu tiến độ bài làm gần nhất của bạn trên máy chủ."
    >
      <div className="space-y-4 text-sm text-slate-700">
        <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3">
          <p className="font-semibold text-blue-950">
            Chế độ: {activeAttempt.mode === "FULL" ? "Full Test" : "Part Practice"}
          </p>
          <p className="mt-1 text-xs text-blue-900">
            Tiến độ đã lưu: {activeAttempt.answeredCount}/{activeAttempt.totalQuestions} câu hỏi
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onStartFresh}>
            Bắt đầu lựa chọn hiện tại
          </Button>
          <Button
            variant="primary"
            onClick={() => onResume(activeAttempt.attemptId)}
          >
            Tiếp tục lượt đang làm
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}

export class ExamErrorBoundary extends React.Component<
  { children: React.ReactNode; backHref?: string },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode; backHref?: string }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Lỗi hiển thị phòng thi." };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-10 w-10 text-rose-600" />
          <h2 className="mt-3 text-lg font-bold text-slate-900">
            Không thể hiển thị phòng thi
          </h2>
          <p className="mt-2 text-sm text-slate-600">{this.state.message}</p>
          <div className="mt-5 flex justify-center gap-3">
            <Button
              variant="secondary"
              onClick={() => this.setState({ hasError: false, message: "" })}
            >
              Thử tải lại
            </Button>
            <Link
              href={this.props.backHref ?? "/student/practice"}
              className="inline-flex min-h-10 items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Quay lại thư viện đề
            </Link>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ExamShell({
  children,
  backHref,
}: {
  children: React.ReactNode;
  backHref?: string;
}) {
  const [roomTheme, setRoomTheme] = useState<ExamRoomTheme>("light");
  const roomClass =
    roomTheme === "dark"
      ? "exam-dark-room bg-[#0E0D12] text-[#F3F2F7]"
      : roomTheme === "eye"
        ? "exam-eye-room bg-[#F1E8D3] text-[#2E2418]"
        : "exam-light-room bg-[#F5F5F5] text-[#000000]";

  return (
    <ExamErrorBoundary backHref={backHref}>
      <ExamRoomThemeContext.Provider
        value={{
          roomTheme,
          setRoomTheme,
          examDark: roomTheme === "dark",
          toggleExamDark: () =>
            setRoomTheme((prev) => (prev === "dark" ? "light" : "dark")),
        }}
      >
        <div
          data-exam-theme={roomTheme}
          className={cn("flex min-h-dvh w-full flex-col", roomClass)}
        >
          {children}
        </div>
      </ExamRoomThemeContext.Provider>
    </ExamErrorBoundary>
  );
}

