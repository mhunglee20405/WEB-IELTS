"use client";

import { useId, useState } from "react";
import { ChevronDown, Flag } from "lucide-react";
import { SafeHtml } from "@/components/ui/safe-html";
import { resolveBackendMediaUrl } from "@/lib/api/client";
import { isSafeMediaOrDiagramUrl } from "@/lib/sanitize/html";
import {
  COMPLETION_QUESTION_TYPES,
  EXAM_QUESTION_TYPE_LABELS,
  MATCHING_QUESTION_TYPES,
  countWords,
  formatReviewChoiceDisplay,
  isAnsweredValue,
} from "@/lib/exam/question-meta";
import type {
  ExamAnswerValue,
  ExamQuestionGroupPublic,
  ExamQuestionOption,
  ExamQuestionPublic,
  ExamQuestionReviewItem,
} from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";

export interface ExamQuestionGroupRendererProps {
  group: ExamQuestionGroupPublic;
  answers: Record<string, ExamAnswerValue | undefined>;
  flaggedIds: Set<string>;
  lockedQuestionIds?: Set<string>;
  reviewItemsByQuestionId?: Record<string, ExamQuestionReviewItem>;
  disabled?: boolean;
  readOnly?: boolean;
  onAnswerChange: (questionId: string, value: ExamAnswerValue) => void;
  onToggleFlag?: (questionId: string) => void;
  activeQuestionId?: string | null;
}

export function InlineQuestionReviewBar({
  reviewItem,
}: {
  reviewItem: ExamQuestionReviewItem;
}) {
  const [expanded, setExpanded] = useState(false);
  const isBlank = !reviewItem.isCorrect && !isAnsweredValue(reviewItem.studentAnswer);
  const stuDisplay = formatReviewChoiceDisplay(
    reviewItem.studentAnswer,
    reviewItem.options,
    "(bỏ trống)",
  );
  const corrRaw =
    reviewItem.acceptedAnswers && reviewItem.acceptedAnswers.length > 0 && reviewItem.questionType !== "MULTIPLE_CHOICE_MULTIPLE"
      ? reviewItem.acceptedAnswers[0]
      : reviewItem.correctAnswer;
  const corrDisplay = formatReviewChoiceDisplay(corrRaw ?? null, reviewItem.options, "—");

  return (
    <div
      data-testid={`inline-review-${reviewItem.questionNumber}`}
      className="mt-3 space-y-2 border-t border-[var(--border-subtle)] bg-[var(--surface-page)] p-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span
          className={cn(
            "rise-chamfer-6 inline-flex items-center px-2 py-0.5 text-[11px] font-bold",
            reviewItem.isCorrect
              ? "bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]"
              : isBlank
                ? "bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
                : "bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
          )}
        >
          {reviewItem.isCorrect ? "Đúng" : isBlank ? "Bỏ trống" : "Sai"}
        </span>

        {!reviewItem.isCorrect && !isBlank && (
          <span className="text-[var(--text-secondary)]">
            Bạn chọn:{" "}
            <span className="font-semibold text-[var(--semantic-error)] line-through">
              {stuDisplay}
            </span>
          </span>
        )}

        <span className="text-[var(--text-secondary)]">
          Đáp án đúng:{" "}
          <strong className="font-bold text-[var(--brand-primary)]">
            {corrDisplay}
          </strong>
        </span>
      </div>

      {reviewItem.explanation && (
        <div>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-[var(--brand-primary)] hover:underline"
          >
            <span>Giải thích</span>
            <ChevronDown
              className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")}
              aria-hidden="true"
            />
          </button>
          {expanded && (
            <p
              data-testid={`explanation-${reviewItem.questionNumber}`}
              className="mt-1.5 border-l-2 border-[var(--brand-primary)] pl-2.5 text-xs leading-relaxed text-[var(--text-secondary)]"
            >
              {reviewItem.explanation}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const TRUE_FALSE_OPTIONS: ExamQuestionOption[] = [
  { key: "TRUE", text: "TRUE" },
  { key: "FALSE", text: "FALSE" },
  { key: "NOT_GIVEN", text: "NOT GIVEN" },
];

const YES_NO_OPTIONS: ExamQuestionOption[] = [
  { key: "YES", text: "YES" },
  { key: "NO", text: "NO" },
  { key: "NOT_GIVEN", text: "NOT GIVEN" },
];

function resolveMatchingOptions(
  question: ExamQuestionPublic,
  group: ExamQuestionGroupPublic,
): ExamQuestionOption[] {
  if (question.options && question.options.length > 0) {
    return question.options;
  }
  return group.sharedOptions ?? [];
}

function getChoiceKindLabel(question: ExamQuestionPublic): string {
  switch (question.questionType) {
    case "FLOW_CHART_COMPLETION":
      return "Bước lưu đồ";
    case "TABLE_COMPLETION":
      return "Ô bảng thông tin";
    case "DIAGRAM_LABEL_COMPLETION":
      return "Nhãn sơ đồ";
    case "SUMMARY_COMPLETION":
      return "Điền đoạn tóm tắt";
    case "NOTE_COMPLETION":
      return "Ghi chú";
    default:
      return "Câu trả lời";
  }
}

export function ExamQuestionGroupRenderer({
  group,
  answers,
  flaggedIds,
  lockedQuestionIds,
  reviewItemsByQuestionId,
  disabled = false,
  readOnly = false,
  onAnswerChange,
  onToggleFlag,
  activeQuestionId,
}: ExamQuestionGroupRendererProps) {
  const locked = disabled || readOnly;
  const resolvedDiagramUrl = group.diagramImageUrl
    ? resolveBackendMediaUrl(group.diagramImageUrl)
    : "";
  const rangeLabel =
    group.questionNumberStart === group.questionNumberEnd
      ? `Câu ${group.questionNumberStart}`
      : `Câu ${group.questionNumberStart}–${group.questionNumberEnd}`;

  return (
    <section
      aria-label={group.title ?? rangeLabel}
      className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-[var(--text-primary)]"
    >
      <header className="mb-4 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-base leading-snug font-bold whitespace-pre-line text-[var(--text-primary)]">
              {group.title ? group.title : rangeLabel}
            </h3>
            {group.title && (
              <span className="mt-1 inline-block text-xs font-semibold text-[var(--text-secondary)]">
                {rangeLabel}
              </span>
            )}
          </div>
          <span className="shrink-0 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-0.5 text-[11px] font-semibold tracking-[0.12em] text-[var(--text-primary)] uppercase">
            {EXAM_QUESTION_TYPE_LABELS[group.questionType]}
          </span>
        </div>

        <SafeHtml
          html={group.instructionHtml}
          preset="richText"
          className="mt-2 text-sm leading-relaxed text-[var(--text-primary)] [&_p]:mb-1.5"
        />

        {group.sharedOptions && group.sharedOptions.length > 0 && (
          <div className="mt-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-3">
            <p className="mb-2 text-xs font-semibold tracking-wide text-[var(--semantic-info)] uppercase">
              Danh sách lựa chọn chung
            </p>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {group.sharedOptions.map((opt) => (
                <li
                  key={opt.key}
                  className="flex items-start gap-2 text-sm text-[var(--text-primary)]"
                >
                  <span className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-1.5 py-0.5 font-mono text-xs font-bold text-[var(--semantic-info)]">
                    {opt.label ?? opt.key}
                  </span>
                  <span>{opt.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {group.summaryTemplateHtml && (
          <div className="mt-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3 text-sm text-[var(--text-primary)]">
            <SafeHtml html={group.summaryTemplateHtml} preset="richText" />
          </div>
        )}

        {resolvedDiagramUrl && isSafeMediaOrDiagramUrl(resolvedDiagramUrl) && (
          <figure className="mt-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolvedDiagramUrl}
              alt={group.title ? `Sơ đồ ${group.title}` : `Sơ đồ ${rangeLabel}`}
              className="max-h-72 w-full rounded-none object-contain"
            />
          </figure>
        )}
      </header>

      <div className="space-y-4">
        {group.questions.map((question) => {
          const isLockedCorrect = Boolean(
            !reviewItemsByQuestionId &&
              (lockedQuestionIds?.has(question.id) ||
                lockedQuestionIds?.has(String(question.questionNumber))),
          );
          const reviewItem =
            reviewItemsByQuestionId?.[question.id] ??
            reviewItemsByQuestionId?.[String(question.questionNumber)];
          return (
            <ExamSingleQuestionItem
              key={question.id}
              group={group}
              question={question}
              value={answers[question.id]}
              isFlagged={flaggedIds.has(question.id)}
              isHighlighted={activeQuestionId === question.id}
              isLockedCorrect={isLockedCorrect}
              reviewItem={reviewItem}
              locked={locked || isLockedCorrect}
              onChange={(val) => onAnswerChange(question.id, val)}
              onToggleFlag={onToggleFlag ? () => onToggleFlag(question.id) : undefined}
            />
          );
        })}
      </div>
    </section>
  );
}

interface ExamSingleQuestionItemProps {
  group: ExamQuestionGroupPublic;
  question: ExamQuestionPublic;
  value: ExamAnswerValue | undefined;
  isFlagged: boolean;
  isHighlighted: boolean;
  isLockedCorrect: boolean;
  reviewItem?: ExamQuestionReviewItem;
  locked: boolean;
  onChange: (value: ExamAnswerValue) => void;
  onToggleFlag?: () => void;
}

function ExamSingleQuestionItem({
  group,
  question,
  value,
  isFlagged,
  isHighlighted,
  isLockedCorrect,
  reviewItem,
  locked,
  onChange,
  onToggleFlag,
}: ExamSingleQuestionItemProps) {
  const inputId = useId();
  const qType = question.questionType;
  const effectiveMaxWords = question.maxWords ?? group.maxWords;
  const effectiveMaxSelections = question.maxSelections ?? group.maxSelections ?? 2;

  return (
    <div
      id={`exam-question-${question.id}`}
      tabIndex={-1}
      data-testid={`exam-question-${question.questionNumber}`}
      className={cn(
        "rounded-none border p-4 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
        isHighlighted
          ? "border-2 border-[var(--border-strong)] bg-[var(--surface-card)]"
          : "border-[var(--border-subtle)] bg-[var(--surface-card)]",
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span
            className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-none bg-[var(--text-primary)] px-2 font-mono text-xs font-bold text-[var(--surface-card)]"
            aria-label={`Câu số ${question.questionNumber}`}
          >
            {question.questionNumber}
          </span>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-base leading-relaxed font-normal whitespace-pre-line text-[var(--text-primary)]">
                {question.prompt}
              </p>
              {isLockedCorrect && (
                <span
                  data-testid={`locked-correct-badge-${question.questionNumber}`}
                  className="rise-chamfer-6 inline-flex items-center bg-[var(--semantic-pass-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--semantic-pass)]"
                >
                  Đã đúng ở lần trước
                </span>
              )}
            </div>
            {(question.blankLabel || effectiveMaxWords) && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                {question.blankLabel && (
                  <span className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-0.5">
                    {getChoiceKindLabel(question)}: <strong>{question.blankLabel}</strong>
                  </span>
                )}
                {effectiveMaxWords && COMPLETION_QUESTION_TYPES.has(qType) && (
                  <span className="rounded-none border border-[var(--semantic-warn)]/30 bg-[var(--semantic-warn-bg)] px-2 py-0.5 font-medium text-[var(--semantic-warn)]">
                    Tối đa {effectiveMaxWords} từ
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {onToggleFlag && (
          <button
            type="button"
            disabled={locked}
            aria-pressed={isFlagged}
            onClick={onToggleFlag}
            className={cn(
              "inline-flex min-h-9 min-w-9 shrink-0 items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]",
              isFlagged && "shadow-[inset_3px_0_0_0_#D97706]",
            )}
            title={isFlagged ? "Bỏ đánh dấu xem lại" : "Đánh dấu xem lại"}
          >
            <Flag className={cn("h-3.5 w-3.5", isFlagged ? "fill-[#D97706] text-[#D97706]" : "text-[var(--text-primary)]")} />
            <span className="hidden sm:inline">{isFlagged ? "Đã gắn cờ" : "Gắn cờ"}</span>
          </button>
        )}
      </div>

      {/* 1. Multiple Choice Single & True/False/NG & Yes/No/NG */}
      {(qType === "MULTIPLE_CHOICE_SINGLE" ||
        qType === "TRUE_FALSE_NOT_GIVEN" ||
        qType === "YES_NO_NOT_GIVEN") && (
        <fieldset className="space-y-2" disabled={locked}>
          <legend className="sr-only">
            Chọn một đáp án cho câu {question.questionNumber}
          </legend>
          {(qType === "TRUE_FALSE_NOT_GIVEN"
            ? TRUE_FALSE_OPTIONS
            : qType === "YES_NO_NOT_GIVEN"
              ? YES_NO_OPTIONS
              : (question.options ?? [])
          ).map((opt) => {
            const selectedVal = typeof value === "string" ? value : "";
            const isChecked = selectedVal === opt.key;
            return (
              <label
                key={opt.key}
                className={cn(
                  "lms-choice-label flex min-h-11 cursor-pointer items-center gap-3 text-base",
                  locked && "cursor-not-allowed opacity-80",
                )}
              >
                <input
                  type="radio"
                  name={`q-${question.id}`}
                  value={opt.key}
                  checked={isChecked}
                  disabled={locked}
                  onChange={() => onChange(opt.key)}
                  className="h-4 w-4 accent-[#0A0A0A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                />
                <span className="font-mono text-xs font-bold text-[var(--text-primary)]">
                  {opt.label ?? opt.key}
                </span>
                {opt.text !== opt.key && (
                  <span className="leading-snug">{opt.text}</span>
                )}
              </label>
            );
          })}
        </fieldset>
      )}

      {/* 2. Multiple Choice Multiple (Checkboxes with array answer) */}
      {qType === "MULTIPLE_CHOICE_MULTIPLE" && (
        <fieldset className="space-y-2" disabled={locked}>
          <legend className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
            Chọn {effectiveMaxSelections} đáp án đúng (đã chọn{" "}
            {Array.isArray(value) ? value.length : 0}/{effectiveMaxSelections})
          </legend>
          {(question.options ?? []).map((opt) => {
            const selectedArr = Array.isArray(value) ? value : [];
            const isChecked = selectedArr.includes(opt.key);
            const atLimit = !isChecked && selectedArr.length >= effectiveMaxSelections;
            return (
              <label
                key={opt.key}
                className={cn(
                  "lms-choice-label flex min-h-11 cursor-pointer items-center gap-3 rounded-none border px-3.5 py-2.5 text-sm transition-colors",
                  isChecked
                    ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
                  (locked || atLimit) && "cursor-not-allowed opacity-75",
                )}
              >
                <input
                  type="checkbox"
                  value={opt.key}
                  checked={isChecked}
                  disabled={locked || atLimit}
                  onChange={() => {
                    const next = isChecked
                      ? selectedArr.filter((k) => k !== opt.key)
                      : [...selectedArr, opt.key].slice(0, effectiveMaxSelections);
                    onChange(next);
                  }}
                  className="h-4 w-4 rounded-none accent-[var(--brand-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                />
                <span className="font-mono text-xs font-bold text-[var(--text-secondary)]">
                  {opt.label ?? opt.key}
                </span>
                <span className="leading-snug">{opt.text}</span>
              </label>
            );
          })}
        </fieldset>
      )}

      {/* 3. Matching (Headings, Information, Features, Sentence Endings) */}
      {MATCHING_QUESTION_TYPES.has(qType) && (
        <MatchingField
          inputId={inputId}
          question={question}
          options={resolveMatchingOptions(question, group)}
          value={typeof value === "string" ? value : ""}
          locked={locked}
          onChange={onChange}
        />
      )}

      {/* 4. Completion & Short Answer Types */}
      {COMPLETION_QUESTION_TYPES.has(qType) && (
        <CompletionField
          inputId={inputId}
          question={question}
          value={typeof value === "string" ? value : ""}
          maxWords={effectiveMaxWords}
          locked={locked}
          onChange={onChange}
        />
      )}

      {question.note && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">Gợi ý: {question.note}</p>
      )}
      {reviewItem && <InlineQuestionReviewBar reviewItem={reviewItem} />}
    </div>
  );
}

function MatchingField({
  inputId,
  question,
  options,
  value,
  locked,
  onChange,
}: {
  inputId: string;
  question: ExamQuestionPublic;
  options: ExamQuestionOption[];
  value: string;
  locked: boolean;
  onChange: (value: ExamAnswerValue) => void;
}) {
  if (options.length <= 5 && options.length > 0 && question.options && question.options.length > 0) {
    return (
      <fieldset className="space-y-2" disabled={locked}>
        <legend className="sr-only">Chọn đáp án nối cho câu {question.questionNumber}</legend>
        {options.map((opt) => {
          const isChecked = value === opt.key;
          return (
            <label
              key={opt.key}
              className={cn(
                "lms-choice-label flex min-h-11 cursor-pointer items-center gap-3 rounded-none border px-3.5 py-2.5 text-sm transition-colors",
                isChecked
                  ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
              )}
            >
              <input
                type="radio"
                name={`match-${question.id}`}
                value={opt.key}
                checked={isChecked}
                disabled={locked}
                onChange={() => onChange(opt.key)}
                className="h-4 w-4 accent-[var(--brand-primary)]"
              />
              <span className="font-mono text-xs font-bold text-[var(--text-secondary)]">
                {opt.label ?? opt.key}
              </span>
              <span>{opt.text}</span>
            </label>
          );
        })}
      </fieldset>
    );
  }

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="block text-xs font-semibold text-[var(--text-primary)]"
      >
        Chọn đáp án tương ứng (Câu {question.questionNumber})
      </label>
      <select
        id={inputId}
        value={value}
        disabled={locked}
        onChange={(e) => onChange(e.target.value)}
        className="lms-input min-h-11 w-full rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--text-primary)]"
      >
        <option value="">-- Chọn đáp án --</option>
        {options.map((opt) => (
          <option key={opt.key} value={opt.key}>
            {opt.label ?? opt.key} — {opt.text}
          </option>
        ))}
      </select>
    </div>
  );
}

function CompletionField({
  inputId,
  question,
  value,
  maxWords,
  locked,
  onChange,
}: {
  inputId: string;
  question: ExamQuestionPublic;
  value: string;
  maxWords?: number;
  locked: boolean;
  onChange: (value: ExamAnswerValue) => void;
}) {
  const wordsEntered = countWords(value);
  const exceedsLimit = Boolean(maxWords && wordsEntered > maxWords);

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="block text-xs font-semibold text-[var(--text-primary)]"
      >
        Đáp án câu {question.questionNumber}
      </label>
      <input
        id={inputId}
        type="text"
        value={value}
        disabled={locked}
        autoComplete="off"
        spellCheck={false}
        placeholder={
          maxWords
            ? `Nhập tối đa ${maxWords} từ...`
            : "Nhập đáp án của bạn..."
        }
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "lms-input min-h-11 w-full rounded-none border bg-[var(--surface-card)] px-3.5 py-2 text-sm text-[var(--text-primary)]",
          exceedsLimit ? "border-[var(--semantic-warn)] ring-1 ring-[var(--semantic-warn)]" : "border-[var(--border-input)]",
        )}
      />
      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>Số từ hiện tại: {wordsEntered}</span>
        {exceedsLimit && (
          <span role="status" aria-live="polite" className="font-medium text-amber-700">
            Cảnh báo: Bạn đang nhập vượt quá giới hạn {maxWords} từ.
          </span>
        )}
      </div>
    </div>
  );
}

