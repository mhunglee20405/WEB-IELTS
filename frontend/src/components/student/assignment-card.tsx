import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  FileText,
  Headphones,
  Languages,
  Lock,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { buttonVariants, MetaTag, StatusBadge } from "@/components/ui";
import {
  PASS_SCORE_THRESHOLD,
  getExerciseTypeLabel,
  type StudentAssignmentSummary,
} from "@/lib/api/types";
import {
  formatBalancedDuration,
  formatDateKeyVi,
  formatVnDateTime,
} from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

export interface AssignmentCardProps {
  item: StudentAssignmentSummary;
  nowMs: number;
}

function getRemainingSummary(effectiveDueAt: string, nowMs: number): {
  isOverdue: boolean;
  label: string;
} {
  const diffMs = new Date(effectiveDueAt).getTime() - nowMs;
  if (Number.isNaN(diffMs)) {
    return { isOverdue: false, label: "—" };
  }
  const absMinutes = Math.floor(Math.abs(diffMs) / 60_000);
  const days = Math.floor(absMinutes / (60 * 24));
  const hours = Math.floor((absMinutes % (60 * 24)) / 60);
  const minutes = absMinutes % 60;
  const formatted = formatBalancedDuration({ days, hours, minutes });
  return diffMs < 0
    ? { isOverdue: true, label: `Quá hạn ${formatted}` }
    : { isOverdue: false, label: `Còn ${formatted}` };
}

export function AssignmentCard({ item, nowMs }: AssignmentCardProps) {
  const openAtMs = new Date(item.openAt).getTime();
  const isPreOpen = !Number.isNaN(openAtMs) && openAtMs > nowMs;
  const hasExtendedDue = item.effectiveDueAt !== item.dueAt;
  const remaining = getRemainingSummary(item.effectiveDueAt, nowMs);

  const passThreshold = item.passThreshold ?? PASS_SCORE_THRESHOLD;
  const isPassed = Boolean(
    item.passed ||
    item.answerReviewUnlocked ||
    item.status === "passed" ||
    (item.bestScore !== null && item.bestScore !== undefined && item.bestScore >= passThreshold),
  );

  const badgeStatus = isPreOpen
    ? "upcoming"
    : isPassed
      ? "passed"
      : item.status;

  const ctaLabel = isPassed
    ? "Xem kết quả & đáp án"
    : item.status === "in_progress"
      ? "Tiếp tục làm bài"
      : item.attemptsCount > 0
        ? "Làm lại bài"
        : "Bắt đầu làm bài";

  const SkillIcon =
    item.exerciseType === "reading"
      ? BookOpen
      : item.exerciseType === "listening"
        ? Headphones
        : item.exerciseType === "vocabulary"
          ? Languages
          : FileText;

  const skillTagVariant =
    item.exerciseType === "reading"
      ? "accent"
      : item.exerciseType === "listening"
        ? "info"
        : item.exerciseType === "vocabulary"
          ? "success"
          : "warning";

  return (
    <article className="lms-card lms-card-split gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <MetaTag variant={skillTagVariant}>
            <SkillIcon className="h-3.5 w-3.5" aria-hidden={true} />
            {getExerciseTypeLabel(item.exerciseType)}
          </MetaTag>
          <StatusBadge
            status={badgeStatus}
            labelOverride={isPreOpen ? "Chưa mở" : undefined}
          />
          <span className="text-xs font-medium text-slate-600">{item.courseTitle}</span>

          {!isPreOpen ? (
            <>
              <MetaTag variant="neutral">Số lần làm: {item.attemptsCount}</MetaTag>
              {item.bestScore !== null ? (
                <MetaTag variant={isPassed ? "success" : "warning"}>
                  Điểm cao nhất: {item.bestScore}% (Yêu cầu &ge; {passThreshold}%)
                </MetaTag>
              ) : null}
              {item.answerReviewUnlocked || isPassed ? (
                <MetaTag variant="success">Đã mở đáp án chi tiết</MetaTag>
              ) : null}
              {item.translationAvailable ? (
                <MetaTag variant="info">Có bài dịch đối chiếu</MetaTag>
              ) : null}
              {item.penaltyApplied ? (
                <MetaTag variant="danger">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden={true} />
                  Có điểm phạt quá hạn
                </MetaTag>
              ) : null}
            </>
          ) : null}
        </div>

        <h3 className="text-sm font-semibold leading-snug text-slate-900">
          {item.title}
        </h3>

        <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
          <div>
            <dt className="inline font-medium text-slate-700">Ngày giao: </dt>
            <dd className="inline">{formatDateKeyVi(item.assignedDate)}</dd>
          </div>
          <div>
            <dt className="inline font-medium text-slate-700">Mở bài: </dt>
            <dd className="inline">{formatVnDateTime(item.openAt)}</dd>
          </div>
          <div>
            <dt className="inline font-medium text-slate-700">
              {hasExtendedDue ? "Hạn mới (đã gia hạn): " : "Hạn nộp: "}
            </dt>
            <dd className="inline">
              {formatVnDateTime(item.effectiveDueAt)}{" "}
              <span
                className={cn(
                  "font-medium",
                  remaining.isOverdue && !isPassed ? "text-red-700" : "text-slate-700",
                )}
              >
                ({isPassed ? "Đã đạt" : remaining.label})
              </span>
            </dd>
          </div>
        </dl>

        {isPreOpen ? (
          <div className="flex items-center gap-1.5 rounded-sm border border-black bg-[#F5F5F5] px-2.5 py-1.5 text-xs text-black dark:border-white dark:bg-[#141414] dark:text-white">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            <p>
              Bài tập sẽ tự động mở vào{" "}
              <strong className="font-semibold">{formatVnDateTime(item.openAt)}</strong> (giờ
              Việt Nam). Câu hỏi và tệp nghe chỉ hiển thị sau thời điểm mở bài.
            </p>
          </div>
        ) : null}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-2">
        {isPreOpen ? (
          <button
            type="button"
            disabled
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-not-allowed"
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden={true} />
            Chưa đến giờ mở bài
          </button>
        ) : isPassed ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href={`/student/assignments/${item.studentAssignmentId}/review`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-sm border border-black bg-white px-3 py-1.5 text-xs font-semibold text-black shadow-[inset_3px_0_0_0_#16A34A] hover:bg-[#F5F5F5] dark:border-white dark:bg-[#0A0A0A] dark:text-white"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden={true} />
              Xem lại đáp án
            </Link>
            <Link
              href={`/student/assignments/${item.studentAssignmentId}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-sm border border-black bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-[#F5F5F5] dark:border-white dark:bg-[#0A0A0A] dark:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
              Làm lại bài tập
            </Link>
          </div>
        ) : (
          <Link
            href={`/student/assignments/${item.studentAssignmentId}`}
            className={buttonVariants({ variant: "primary", size: "sm", className: "min-h-9" })}
          >
            {ctaLabel}
            <span className="sr-only">: {item.title}</span>
          </Link>
        )}

        {!isPreOpen && !isPassed ? (
          <Link
            href={`/student/extensions?studentAssignmentId=${encodeURIComponent(
              item.studentAssignmentId,
            )}`}
            className={buttonVariants({ variant: "ghost", size: "sm", className: "min-h-8" })}
          >
            Xin gia hạn
            <span className="sr-only">: {item.title}</span>
          </Link>
        ) : null}
      </footer>
    </article>
  );
}

