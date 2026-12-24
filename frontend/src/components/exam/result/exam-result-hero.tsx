"use client";

import { useContext } from "react";
import Link from "next/link";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { AuthContext } from "@/components/auth/auth-provider";
import { RiseLogo } from "@/components/ui/rise-logo";
import type { ExamResultResponse } from "@/lib/api/types";
import { formatExamDurationSeconds } from "@/lib/exam/question-meta";
import { useNowMs } from "@/lib/time/use-now";
import { formatVnDateTime, getZonedDateParts } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

export interface EligibleTranslatePassageLink {
  passageId: string;
  partNumber: number;
  passageTitle: string;
  href: string;
}

export interface ExamResultHeroProps {
  result: ExamResultResponse;
  studentName?: string | null;
  primaryTranslateHref?: string | null;
  eligiblePassages?: EligibleTranslatePassageLink[];
  listeningDictationHref?: string | null;
  retakeHref: string;
  backHref: string;
  assignmentHref?: string | null;
  extensionHref?: string | null;
  reviewInRoomHref?: string | null;
  onRetryWrongOnly?: () => void;
  isRetryingWrongOnly?: boolean;
  nowMs?: number;
}

const CHAMFER_32 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-32px),calc(100%-32px)_100%,0_100%)]";
const CHAMFER_16 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-16px),calc(100%-16px)_100%,0_100%)]";
const CHAMFER_8 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-8px),calc(100%-8px)_100%,0_100%)]";
const CHAMFER_6 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-6px),calc(100%-6px)_100%,0_100%)]";

function formatShortDateVi(iso: string): string {
  const parts = getZonedDateParts(iso, "Asia/Ho_Chi_Minh");
  if (!Number.isFinite(parts.year)) return "—";
  const dd = String(parts.day).padStart(2, "0");
  const mm = String(parts.month).padStart(2, "0");
  return `${dd}/${mm}/${parts.year}`;
}

function formatDurationCompact(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) {
    return formatExamDurationSeconds(safe);
  }
  const mins = Math.max(1, Math.round(safe / 60));
  return `${mins} phút`;
}

function skillDisplayName(skill: ExamResultResponse["skill"]): string {
  switch (skill) {
    case "LISTENING":
      return "Listening";
    case "READING":
      return "Reading";
    case "VOCABULARY":
      return "Vocabulary";
    case "GRAMMAR":
      return "Grammar";
    default:
      return skill;
  }
}

export function ExamResultHero({
  result,
  studentName,
  primaryTranslateHref,
  eligiblePassages = [],
  listeningDictationHref,
  retakeHref,
  backHref,
  assignmentHref,
  extensionHref,
  reviewInRoomHref,
  onRetryWrongOnly,
  isRetryingWrongOnly = false,
  nowMs,
}: ExamResultHeroProps) {
  const auth = useContext(AuthContext);
  const authFullName = auth?.user?.fullName?.trim() || null;
  const resolvedStudentName =
    studentName?.trim() || authFullName || "Học viên RISE";

  const isFull = result.mode === "FULL";
  const isHomework = Boolean(result.studentAssignmentId);
  const attemptNo = Math.max(1, result.attemptNumber ?? 1);
  const threshold = result.passThresholdPercent ?? 70;
  const scorePercentRounded = Math.round(result.scorePercent);

  const showBandAsHero =
    isFull &&
    result.ieltsBandEstimate !== null &&
    result.ieltsBandEstimate !== undefined &&
    (result.skill === "READING" || result.skill === "LISTENING");

  const bigNumber = showBandAsHero
    ? result.ieltsBandEstimate!.toFixed(1)
    : `${result.correctCount}/${result.totalQuestions}`;
  const bigLabel = showBandAsHero ? "Band" : "câu đúng";

  const neededQuestions = Math.max(
    1,
    Math.ceil((threshold / 100) * Math.max(1, result.totalQuestions)),
  );
  const missingQuestions = Math.max(1, neededQuestions - result.correctCount);

  const clampedScoreBar = Math.min(100, Math.max(0, result.scorePercent));
  const clampedThresholdMark = Math.min(100, Math.max(0, threshold));
  const clampedLabelPos = Math.min(88, Math.max(12, clampedThresholdMark));

  const delta =
    typeof result.previousCorrectCount === "number"
      ? result.correctCount - result.previousCorrectCount
      : null;

  const liveNowMs = useNowMs(60_000);
  const currentNowMs = nowMs ?? liveNowMs;
  const deadlineIso = result.assignmentInfo?.effectiveDeadlineAt ?? null;
  const deadlineMs = deadlineIso ? Date.parse(deadlineIso) : Number.NaN;
  const remainingMs = Number.isFinite(deadlineMs) ? deadlineMs - currentNowMs : Number.NaN;
  const isUrgentDeadline =
    !result.passed &&
    Number.isFinite(remainingMs) &&
    remainingMs > 0 &&
    remainingMs <= 24 * 3_600_000;
  const urgentHoursLeft = isUrgentDeadline
    ? Math.max(1, Math.ceil(remainingMs / 3_600_000))
    : null;

  const canRetake = result.assignmentInfo ? result.assignmentInfo.canRetake : true;

  const hasTranslateCta =
    result.skill === "READING" &&
    result.translationEligible &&
    Boolean(primaryTranslateHref);

  return (
    <div className="space-y-6">
      {/* Context Breadcrumb & Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="text-sm font-semibold text-[var(--accent-primary)]">
            <Link
              href={assignmentHref || backHref}
              className="text-[#3A22C4] hover:underline dark:text-[#A998FF]"
            >
              {isHomework ? "Bài tập" : "Luyện thi IELTS"}
            </Link>{" "}
            <span aria-hidden="true">›</span> {result.testTitle}{" "}
            <span aria-hidden="true">›</span> Lần {attemptNo}
          </div>
          <h1 className="m-0 text-[28px] leading-[34px] font-semibold tracking-[-0.035em] text-[var(--text-primary)] sm:text-4xl">
            {result.testTitle}
          </h1>
          <p className="text-[13px] text-[#66636F] tabular-nums dark:text-[#A5A2B2]">
            {isFull ? "Full Test" : "Bài tập"} ·{" "}
            {result.submissionTrigger === "MANUAL"
              ? "Bạn đã nộp lúc"
              : result.submissionTrigger ? "Hệ thống tự nộp lúc" : "Nộp lúc"}{" "}
            {formatVnDateTime(result.submittedAt)} ·
            Lần làm thứ {attemptNo}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={backHref}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 border border-[#C9C7D1] bg-white px-3.5 py-2 text-xs font-semibold text-black transition-colors hover:border-black hover:bg-[#F5F5F5] dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white dark:hover:border-[#A998FF]",
              CHAMFER_6,
            )}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Quay lại đề thi
          </Link>
          {assignmentHref && (
            <Link
              href={assignmentHref}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 border border-[#3A22C4]/30 bg-[#ECE9FD] px-3.5 py-2 text-xs font-semibold text-[#3A22C4] transition-colors hover:bg-[#E2DCFC] dark:border-[#A998FF]/40 dark:bg-[#5538EE]/20 dark:text-[#A998FF]",
                CHAMFER_6,
              )}
            >
              Bài tập được giao
            </Link>
          )}
        </div>
      </div>

      {/* Hero Row (3 : 2 Split) */}
      <div className="flex flex-wrap items-stretch gap-6">
        {/* Left: Dark Score Card (#17161C, 32px chamfer + Iris diagonal slash) */}
        <section
          aria-label="Thẻ điểm"
          className={cn(
            "relative flex min-w-0 max-w-full flex-[3_1_460px] [overflow-wrap:anywhere] flex-col gap-8 overflow-hidden bg-[var(--night-card)] p-4 text-white sm:p-8 dark:border dark:border-[#2B2936]",
            CHAMFER_32,
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="text-xs font-semibold tracking-[0.1em] text-[#A998FF] uppercase">
              {skillDisplayName(result.skill)} · {isFull ? "Full Test" : "Bài tập"}
            </span>
            {result.passed ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 bg-white px-3 py-1.5 text-[13px] font-semibold text-[#3A22C4]",
                  CHAMFER_6,
                )}
              >
                <span aria-hidden="true">✓</span>
                <span>Đạt ≥ {threshold}%</span>
              </span>
            ) : (
              <span
                className={cn(
                  "inline-flex items-center gap-1 bg-white/12 px-3 py-1.5 text-[13px] font-semibold text-[#E2E0E8]",
                  CHAMFER_6,
                )}
              >
                <span>Dưới {threshold}%</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <span className="text-[84px] leading-[0.9] font-semibold tracking-[-0.045em] tabular-nums sm:text-[112px] lg:text-[128px]">
              {bigNumber}
            </span>
            <span className="pb-1 text-[24px] leading-[30px] font-semibold tracking-[-0.035em] sm:text-[28px] sm:leading-[34px]">
              {bigLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-y-4 border-t sm:grid-cols-3 border-white/16 pt-4">
            <div className="pr-4">
              {showBandAsHero ? (
                <>
                  <div className="text-2xl leading-none font-semibold tracking-[-0.045em] tabular-nums sm:text-[28px]">
                    {result.correctCount}/{result.totalQuestions}
                  </div>
                  <div className="mt-2 text-[13px] text-[#C9C7D1]">
                    Câu đúng (
                    <span data-testid="result-score-percent">{scorePercentRounded}%</span>)
                  </div>
                </>
              ) : (
                <>
                  <div
                    data-testid="result-score-percent"
                    className="text-2xl leading-none font-semibold tracking-[-0.045em] tabular-nums sm:text-[28px]"
                  >
                    {scorePercentRounded}%
                  </div>
                  <div className="mt-2 text-[13px] text-[#C9C7D1]">
                    Tỉ lệ đúng
                    {result.ieltsBandEstimate !== null &&
                    result.ieltsBandEstimate !== undefined
                      ? ` · Band ~${result.ieltsBandEstimate.toFixed(1)}`
                      : ""}
                  </div>
                </>
              )}
            </div>

            <div className="border-l border-white/16 px-4 sm:pl-6">
              <div className="text-2xl leading-none font-semibold tracking-[-0.045em] tabular-nums sm:text-[28px]">
                {formatDurationCompact(result.timeSpentSeconds)}
              </div>
              <div className="mt-2 text-[13px] text-[#C9C7D1]">Thời gian làm</div>
            </div>

            <div className="col-span-2 border-white/16 sm:col-span-1 sm:border-l sm:pl-6">
              <div className="text-xl leading-none font-semibold tracking-[-0.045em] tabular-nums sm:text-[26px]">
                {formatShortDateVi(result.submittedAt)}
              </div>
              <div className="mt-2 text-[13px] text-[#C9C7D1]">Ngày làm</div>
            </div>
          </div>

          <div className="relative z-10 mt-auto flex items-end gap-6 pt-4">
            <RiseLogo variant="wordmark" tone="white" className="h-5 sm:h-6" />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold text-white">
                {resolvedStudentName}
              </div>
              <div className="mt-1 truncate text-xs text-[#C9C7D1]">{result.testTitle}</div>
            </div>
          </div>

          {/* Brand Identity 4.0 Iris Diagonal Slash */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bottom-0 h-[120px] w-[202px] bg-[#5538EE] opacity-95 [clip-path:polygon(56.08%_0,100%_0,43.92%_100%,0_100%)]"
          />
        </section>

        {/* Right: Action, Threshold Gap & Facts Card (#FFFFFF, 16px chamfer) */}
        <section
          aria-label="Trạng thái và hành động tiếp theo"
          className={cn(
            "flex min-w-0 max-w-full flex-[2_1_340px] [overflow-wrap:anywhere] flex-col gap-7 bg-[var(--surface-card)] p-4 text-[var(--text-primary)] sm:p-8",
            CHAMFER_16,
          )}
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {result.passed ? (
                <span
                  className={cn(
                    "inline-flex items-center bg-[#ECE9FD] px-2.5 py-1.5 text-[13px] font-medium text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]",
                    CHAMFER_6,
                  )}
                >
                  ✓ Đã đạt
                </span>
              ) : (
                <span
                  className={cn(
                    "inline-flex items-center bg-white px-2.5 py-1.5 text-[13px] font-medium text-black shadow-[inset_0_0_0_1px_#000000] dark:bg-[#22202B] dark:text-white dark:shadow-[inset_0_0_0_1px_#FFFFFF]",
                    CHAMFER_6,
                  )}
                >
                  ! Chưa đạt
                </span>
              )}
            </div>

            <div className="text-[20px] leading-[28px] font-semibold tracking-[-0.025em]">
              {result.passed
                ? `Bạn đã đạt yêu cầu ${neededQuestions}/${result.totalQuestions} câu (≥ ${threshold}%).`
                : `Cần đúng thêm ${missingQuestions} câu để đạt yêu cầu.`}
            </div>

            {/* Threshold Marker Progress Bar */}
            <div className="flex flex-col gap-2">
              <div className="relative h-2.5 bg-[#E2E0E8] dark:bg-[#2B2936]">
                <div
                  style={{ width: `${clampedScoreBar}%` }}
                  className="absolute inset-y-0 left-0 bg-black transition-[width] duration-300 dark:bg-white"
                />
                <div
                  style={{ left: `${clampedThresholdMark}%` }}
                  className="absolute -top-1 -bottom-1 w-0.5 bg-[#5538EE] dark:bg-[#A998FF]"
                />
              </div>
              <div className="relative h-[18px] text-xs font-semibold text-[#3A22C4] tabular-nums dark:text-[#A998FF]">
                <span
                  style={{ left: `${clampedLabelPos}%` }}
                  className="absolute -translate-x-1/2 whitespace-nowrap"
                >
                  Đạt từ {neededQuestions} câu ({threshold}%)
                </span>
              </div>
            </div>

            {delta !== null && (
              <div className="text-[13px] text-[#66636F] tabular-nums dark:text-[#A5A2B2]">
                {delta > 0
                  ? `Hơn lần trước ${delta} câu đúng`
                  : delta === 0
                    ? `Bằng lần trước (${result.correctCount} câu đúng)`
                    : `Ít hơn lần trước ${Math.abs(delta)} câu đúng`}
              </div>
            )}
          </div>

          <div className="mt-auto flex flex-col gap-4">
            {/* Primary Context CTA */}
            {hasTranslateCta && primaryTranslateHref ? (
              <Link
                href={primaryTranslateHref}
                data-testid="result-translate-cta"
                className={cn(
                  "flex items-center justify-between bg-[#5538EE] px-6 py-4 text-base font-semibold text-white transition-colors hover:bg-[#4328D6]",
                  CHAMFER_8,
                )}
              >
                <span>Làm bài dịch đối chiếu</span>
                <span aria-hidden="true">→</span>
              </Link>
            ) : result.passed && result.answerReviewAvailable ? (
              <a
                href="#dap-an"
                className={cn(
                  "flex items-center justify-between bg-[#5538EE] px-6 py-4 text-base font-semibold text-white transition-colors hover:bg-[#4328D6]",
                  CHAMFER_8,
                )}
              >
                <span>Xem đáp án và giải thích</span>
                <span aria-hidden="true">→</span>
              </a>
            ) : canRetake ? (
              <Link
                href={retakeHref}
                className={cn(
                  "flex items-center justify-between bg-[#5538EE] px-6 py-4 text-base font-semibold text-white transition-colors hover:bg-[#4328D6]",
                  CHAMFER_8,
                )}
              >
                <span>Làm lại đề này</span>
                <span aria-hidden="true">→</span>
              </Link>
            ) : (
              <Link
                href={assignmentHref || backHref}
                className={cn(
                  "flex items-center justify-between bg-black px-6 py-4 text-base font-semibold text-white transition-colors hover:bg-[#17161C] dark:bg-white dark:text-black",
                  CHAMFER_8,
                )}
              >
                <span>Quay lại bài tập</span>
                <span aria-hidden="true">→</span>
              </Link>
            )}

            {/* Additional Unlocked Passage Translation Pills (Multi-passage Reading) */}
            {result.translationEnabled !== false && eligiblePassages.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {eligiblePassages.map((p) => (
                  <Link
                    key={p.passageId}
                    href={p.href}
                    className={cn(
                      "inline-flex items-center border border-[#C9C7D1] bg-[#F5F5F5] px-2.5 py-1 text-xs font-semibold text-[#3A22C4] hover:border-[#3A22C4] hover:bg-[#ECE9FD] dark:border-[#3E3B4D] dark:bg-[#22202B] dark:text-[#A998FF]",
                      CHAMFER_6,
                    )}
                  >
                    Dịch Passage {p.partNumber}
                  </Link>
                ))}
              </div>
            )}

            {/* Minimal Facts Table */}
            <div className="flex flex-col border-t border-[#E2E0E8] dark:border-[#2B2936]">
              {!result.passed && deadlineIso && (
                <div className="flex items-center justify-between gap-4 border-b border-[#E2E0E8] py-3.5 text-sm dark:border-[#2B2936]">
                  <span className="text-[#66636F] dark:text-[#A5A2B2]">Hạn nộp</span>
                  <span className="flex flex-wrap items-center justify-end gap-2 text-right font-semibold tabular-nums">
                    {urgentHoursLeft !== null && (
                      <span
                        className={cn(
                          "bg-white px-2.5 py-1 text-xs font-medium text-black shadow-[inset_0_0_0_1px_#000000] dark:bg-[#22202B] dark:text-white dark:shadow-[inset_0_0_0_1px_#FFFFFF]",
                          CHAMFER_6,
                        )}
                      >
                        ! Còn {urgentHoursLeft} giờ
                      </span>
                    )}
                    <span>{formatVnDateTime(deadlineIso)}</span>
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-4 border-b border-[#E2E0E8] py-3.5 text-sm dark:border-[#2B2936]">
                <span className="text-[#66636F] dark:text-[#A5A2B2]">
                  {result.skill === "LISTENING" ? "Đáp án và transcript" : "Đáp án"}
                </span>
                <span className="text-right font-semibold tabular-nums">
                  {result.answerReviewAvailable
                    ? "Đã mở"
                    : `Mở khi đúng ${neededQuestions} câu`}
                </span>
              </div>

              {result.skill === "READING" && result.translationEnabled !== false && (
                <div className="flex items-center justify-between gap-4 border-b border-[#E2E0E8] py-3.5 text-sm dark:border-[#2B2936]">
                  <span className="text-[#66636F] dark:text-[#A5A2B2]">Bài dịch</span>
                  <span className="text-right font-semibold tabular-nums">
                    {result.translationEligible ? "Đã mở" : `Mở khi đạt ≥ ${threshold}%`}
                  </span>
                </div>
              )}
            </div>

            {/* Secondary Contextual Links */}
            <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">
              {!result.passed && canRetake && onRetryWrongOnly && (
                <button
                  type="button"
                  disabled={isRetryingWrongOnly}
                  onClick={onRetryWrongOnly}
                  data-testid="result-retry-wrong-only-btn"
                  className={cn(
                    "inline-flex min-h-9 cursor-pointer items-center gap-1.5 border border-[#5538EE] bg-[#ECE9FD] px-3 py-1.5 text-xs font-semibold text-[#3A22C4] transition-colors hover:bg-[#DFD9FC] disabled:opacity-60 dark:border-[#A998FF] dark:bg-[#5538EE]/20 dark:text-[#A998FF]",
                    CHAMFER_6,
                  )}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isRetryingWrongOnly ? "Đang tạo lượt thi..." : "Làm lại câu sai"}</span>
                </button>
              )}
              {result.answerReviewAvailable && reviewInRoomHref && (
                <Link
                  href={reviewInRoomHref}
                  data-testid="result-review-in-room-link"
                  className="text-[#3A22C4] hover:underline dark:text-[#A998FF]"
                >
                  Xem lại bài làm
                </Link>
              )}
              {!result.passed && extensionHref && result.studentAssignmentId && (
                <Link
                  href={extensionHref}
                  className="text-[#3A22C4] hover:underline dark:text-[#A998FF]"
                >
                  Xin gia hạn
                </Link>
              )}
              {result.passed && result.skill === "LISTENING" && listeningDictationHref && (
                <Link
                  href={listeningDictationHref}
                  data-testid="result-listening-dictation-cta"
                  className={cn(
                    "inline-flex min-h-9 items-center border border-[#5538EE] bg-[#ECE9FD] px-3 py-1.5 text-xs font-semibold text-[#3A22C4] transition-colors hover:bg-[#DFD9FC] dark:border-[#A998FF] dark:bg-[#5538EE]/20 dark:text-[#A998FF]",
                    CHAMFER_6,
                  )}
                >
                  Nghe chép chính tả bài này
                </Link>
              )}
              {result.passed && result.answerReviewAvailable && hasTranslateCta && (
                <a
                  href="#dap-an"
                  className="text-[#3A22C4] hover:underline dark:text-[#A998FF]"
                >
                  Xem đáp án bên dưới
                </a>
              )}
              {result.passed && canRetake && (
                <Link
                  href={retakeHref}
                  className="inline-flex items-center gap-1.5 text-[#47454F] hover:text-black hover:underline dark:text-[#C9C7D1] dark:hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Làm lại đề này
                </Link>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
