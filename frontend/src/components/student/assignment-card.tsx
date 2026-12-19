import { canAttemptAssignment, canExtendAssignment } from "@/lib/student/assignment-access";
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
  return diffMs <= 0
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
    item.status === "passed",
  );

  const canAttempt = canAttemptAssignment(item, nowMs);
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
    <article className="lms-card lms-card-split gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3 text-[var(--text-primary)]">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <MetaTag variant={skillTagVariant}>
            <SkillIcon className="h-3.5 w-3.5" aria-hidden={true} />
            {getExerciseTypeLabel(item.exerciseType)}
          </MetaTag>
          <StatusBadge
            status={badgeStatus}
            labelOverride={isPreOpen ? "Chưa mở" : badgeStatus === "not_started" && canAttempt ? "Đang mở" : undefined}
          />
          <span className="text-xs font-medium text-[var(--text-secondary)]">{item.courseTitle}</span>

          {!isPreOpen ? (
            <>
              <MetaTag variant="neutral">Số lần làm: {item.attemptsCount}</MetaTag>
              {item.bestScore != null ? (
                <MetaTag variant={isPassed ? "success" : "warning"}>
                  Điểm cao nhất: {item.bestScore}% (Yêu cầu &ge; {passThreshold}%)
                  {!isPassed && item.bestScore === passThreshold ? " · Điểm trước khi làm tròn chưa đạt" : null}
                </MetaTag>
              ) : <MetaTag variant="neutral">Yêu cầu ≥ {passThreshold}%</MetaTag>}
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

        <h3 className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
          {item.title}
        </h3>

        <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
          <div>
            <dt className="inline font-medium text-[var(--text-primary)]">Ngày giao: </dt>
            <dd className="inline">{formatDateKeyVi(item.assignedDate)}</dd>
          </div>
          <div>
            <dt className="inline font-medium text-[var(--text-primary)]">Mở bài: </dt>
            <dd className="inline">{formatVnDateTime(item.openAt)}</dd>
          </div>
          <div>
            <dt className="inline font-medium text-[var(--text-primary)]">
              {hasExtendedDue ? "Hạn mới (đã gia hạn): " : "Hạn nộp: "}
            </dt>
            <dd className="inline">
              {formatVnDateTime(item.effectiveDueAt)}{" "}
              <span
                className={cn(
                  "font-medium",
                  remaining.isOverdue && !isPassed
                    ? "text-[var(--semantic-error)]"
                    : "text-[var(--text-primary)]",
                )}
              >
                ({isPassed ? "Đã đạt" : remaining.label})
              </span>
            </dd>
          </div>
        </dl>

        {isPreOpen ? (
          <div className="flex items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            <p>
              Bài tập sẽ tự động mở vào{" "}
              <strong className="font-semibold text-[var(--text-primary)]">{formatVnDateTime(item.openAt)}</strong> (giờ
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
            className="rise-chamfer-btn rise-chamfer-btn--disabled inline-flex min-h-9 items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium cursor-not-allowed"
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden={true} />
            Chưa đến giờ mở bài
          </button>
        ) : isPassed ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/student/assignments/${item.studentAssignmentId}/review`}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--semantic-pass)]" aria-hidden={true} />
              Xem lại đáp án
            </Link>
            {canAttempt ? (
              <Link
                href={`/student/assignments/${item.studentAssignmentId}`}
                className={buttonVariants({ variant: "soft", size: "sm" })}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
                Làm lại bài tập
              </Link>
            ) : null}
          </div>
        ) : canAttempt ? (
          <Link
            href={`/student/assignments/${item.studentAssignmentId}`}
            className={buttonVariants({ variant: "soft", size: "sm", className: "min-h-10" })}
          >
            {ctaLabel}
            <span className="sr-only">: {item.title}</span>
          </Link>
        ) : (
          <span className="text-sm text-[var(--text-secondary)]">
            {remaining.isOverdue || item.status === "overdue" ? "Đã hết hạn nộp" : "Không còn lượt làm bài"}
          </span>
        )}

        {!isPreOpen && !isPassed && canExtendAssignment(item) ? (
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

