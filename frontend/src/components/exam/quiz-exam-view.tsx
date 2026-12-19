"use client";

import { Flag } from "lucide-react";
import { InlineQuestionReviewBar } from "./question-renderer-v2";
import type {
  ExamAnswerValue,
  ExamPartPublic,
  ExamQuestionReviewItem,
  ExamSkill,
} from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";

export interface QuizExamViewProps {
  skill: ExamSkill;
  parts: ExamPartPublic[];
  answers: Record<string, ExamAnswerValue | undefined>;
  flaggedIds: Set<string>;
  lockedQuestionIds?: Set<string>;
  reviewItemsByQuestionId?: Record<string, ExamQuestionReviewItem>;
  activeQuestionId: string | null;
  disabled?: boolean;
  readOnly?: boolean;
  onAnswerChange: (questionId: string, value: ExamAnswerValue) => void;
  onToggleFlag?: (questionId: string) => void;
}

export function QuizExamView({
  skill,
  parts,
  answers,
  flaggedIds,
  lockedQuestionIds,
  reviewItemsByQuestionId,
  activeQuestionId,
  disabled = false,
  readOnly = false,
  onAnswerChange,
  onToggleFlag,
}: QuizExamViewProps) {
  const locked = disabled || readOnly;
  const flatQuestions = parts.flatMap((part) =>
    part.questionGroups.flatMap((group) => group.questions),
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto w-full max-w-3xl space-y-5 pb-10">
        <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-5 py-3.5 text-[var(--text-primary)]">
          <p className="text-xs font-bold uppercase tracking-wide text-[var(--semantic-info)]">
            {skill === "VOCABULARY" ? "IELTS Vocabulary Practice" : "IELTS Grammar Practice"}
          </p>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Chọn một đáp án đúng nhất cho mỗi câu hỏi trắc nghiệm bên dưới ({flatQuestions.length} câu).
          </p>
        </div>

        {flatQuestions.map((q) => {
          const selectedValue = typeof answers[q.id] === "string" ? (answers[q.id] as string) : "";
          const isFlagged = flaggedIds.has(q.id);
          const isActive = activeQuestionId === q.id;
          const isLockedCorrect = Boolean(
            !reviewItemsByQuestionId &&
              (lockedQuestionIds?.has(q.id) ||
                lockedQuestionIds?.has(String(q.questionNumber))),
          );
          const qLocked = locked || isLockedCorrect;
          const reviewItem =
            reviewItemsByQuestionId?.[q.id] ??
            reviewItemsByQuestionId?.[String(q.questionNumber)];
          const options = q.options ?? [];

          return (
            <section
              key={q.id}
              id={`exam-question-${q.id}`}
              data-testid={`exam-question-${q.questionNumber}`}
              tabIndex={-1}
              className={cn(
                "scroll-mt-24 rounded-none border bg-[var(--surface-card)] p-5 text-[var(--text-primary)] transition-colors focus:outline-hidden",
                isActive ? "border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]" : "border-[var(--border-subtle)]",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-none bg-[var(--text-primary)] px-2 font-mono text-xs font-bold text-[var(--surface-card)] tabular-nums">
                    {q.questionNumber}
                  </span>
                  <div className="space-y-1">
                    <p className="whitespace-pre-line text-sm sm:text-[15px] font-semibold leading-relaxed text-[var(--text-primary)]">
                      {q.prompt}
                    </p>
                    {isLockedCorrect && (
                      <span
                        data-testid={`locked-correct-badge-${q.questionNumber}`}
                        className="rise-chamfer-6 inline-flex items-center bg-[var(--semantic-pass-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--semantic-pass)]"
                      >
                        Đã đúng ở lần trước
                      </span>
                    )}
                  </div>
                </div>

                {onToggleFlag && (
                  <button
                    type="button"
                    disabled={qLocked}
                    aria-label={`Gắn cờ câu ${q.questionNumber}`}
                    onClick={() => onToggleFlag(q.id)}
                    className={cn(
                      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-none border transition-colors",
                      isFlagged
                        ? "border-[#D97706] bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <Flag className={cn("h-3.5 w-3.5", isFlagged && "fill-current")} />
                  </button>
                )}
              </div>

              <div className="mt-4 space-y-2" role="radiogroup" aria-label={`Câu ${q.questionNumber}`}>
                {options.map((opt) => {
                  const isChecked = selectedValue === opt.key;
                  return (
                    <label
                      key={opt.key}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-none border px-3.5 py-2.5 text-sm transition-colors",
                        qLocked && "cursor-not-allowed opacity-75",
                        isChecked
                          ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-page)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
                      )}
                    >
                      <input
                        type="radio"
                        name={`quiz-q-${q.id}`}
                        value={opt.key}
                        disabled={qLocked}
                        checked={isChecked}
                        onChange={() => onAnswerChange(q.id, opt.key)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
                      />
                      <span
                        className={cn(
                          "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-none font-mono text-xs font-bold",
                          isChecked
                            ? "bg-[var(--brand-primary)] text-white"
                            : "border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]",
                        )}
                      >
                        {opt.key}
                      </span>
                      <span className="flex-1 leading-relaxed">{opt.text}</span>
                    </label>
                  );
                })}
              </div>
              {reviewItem && <InlineQuestionReviewBar reviewItem={reviewItem} />}
            </section>
          );
        })}
      </div>
    </div>
  );
}
