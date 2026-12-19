"use client";

import { useMemo, useState } from "react";
import { GripVertical, X } from "lucide-react";
import { SafeHtml } from "@/components/ui/safe-html";
import type {
  ExamAnswerValue,
  ExamPartPublic,
  ExamQuestionGroupPublic,
  ExamQuestionOption,
  ExamQuestionPublic,
} from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";

export interface MatchingHeadingsPassageProps {
  part: ExamPartPublic;
  group: ExamQuestionGroupPublic;
  answers: Record<string, ExamAnswerValue | undefined>;
  lockedQuestionIds?: Set<string>;
  disabled?: boolean;
  readOnly?: boolean;
  largeFont?: boolean;
  onAnswerChange: (questionId: string, value: ExamAnswerValue) => void;
}

function extractParagraphLabelFromPrompt(prompt: string): string | null {
  const match =
    /(?:paragraph|section|đoạn)\s+([A-Z])\b/i.exec(prompt) ??
    /^\s*([A-Z])\s*$/i.exec(prompt);
  return match?.[1] ? match[1].toUpperCase() : null;
}

function resolveHeadingOptions(group: ExamQuestionGroupPublic): ExamQuestionOption[] {
  if (group.sharedOptions && group.sharedOptions.length > 0) {
    return group.sharedOptions;
  }
  const firstWithOpts = group.questions.find((q) => q.options && q.options.length > 0);
  return firstWithOpts?.options ?? [];
}

function resolveQuestionForParagraph(
  group: ExamQuestionGroupPublic,
  label: string,
  paraIndex: number,
  hasExplicitMapping: boolean,
): ExamQuestionPublic | undefined {
  const normalizedLabel = label.trim().toUpperCase();
  if (hasExplicitMapping) {
    return group.questions.find(
      (q) => extractParagraphLabelFromPrompt(q.prompt) === normalizedLabel,
    );
  }
  return group.questions[paraIndex];
}

export function MatchingHeadingsPassage({
  part,
  group,
  answers,
  lockedQuestionIds,
  disabled = false,
  readOnly = false,
  largeFont = false,
  onAnswerChange,
}: MatchingHeadingsPassageProps) {
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragOverQuestionId, setDragOverQuestionId] = useState<string | null>(null);
  const [openPickerKey, setOpenPickerKey] = useState<string | null>(null);

  const headings = useMemo(() => resolveHeadingOptions(group), [group]);

  const hasExplicitMapping = useMemo(
    () =>
      group.questions.some(
        (q) => extractParagraphLabelFromPrompt(q.prompt) !== null,
      ),
    [group.questions],
  );

  const headingTextByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of headings) {
      map.set(opt.key, opt.text);
    }
    return map;
  }, [headings]);

  const usedKeys = useMemo(() => {
    const set = new Set<string>();
    for (const q of group.questions) {
      const val = answers[q.id];
      if (typeof val === "string" && val.trim()) {
        set.add(val.trim());
      }
    }
    return set;
  }, [answers, group.questions]);

  const globalLocked = disabled || readOnly;

  const assignHeading = (questionId: string, headingKey: string) => {
    onAnswerChange(questionId, headingKey);
    setOpenPickerKey(null);
    setDragOverQuestionId(null);
    setDraggingKey(null);
  };

  const renderDropzone = (
    paraLabel: string,
    question: ExamQuestionPublic,
  ) => {
    const currentVal =
      typeof answers[question.id] === "string"
        ? (answers[question.id] as string).trim()
        : "";
    const isQuestionLocked =
      globalLocked ||
      Boolean(
        lockedQuestionIds?.has(question.id) ||
          lockedQuestionIds?.has(String(question.questionNumber)),
      );
    const isOver = dragOverQuestionId === question.id;
    const isPickerOpen = openPickerKey === paraLabel && !isQuestionLocked;
    const headingText = currentVal ? headingTextByKey.get(currentVal) ?? "" : "";

    return (
      <div
        data-ielts-ignore-selection="true"
        className="mb-2 select-none"
      >
        <div
          data-testid={`heading-dropzone-${paraLabel}`}
          role="button"
          tabIndex={isQuestionLocked ? -1 : 0}
          aria-disabled={isQuestionLocked}
          aria-label={`Chọn hoặc thả tiêu đề cho đoạn ${paraLabel} (Câu ${question.questionNumber})`}
          aria-expanded={isPickerOpen}
          onClick={() => {
            if (isQuestionLocked) return;
            setOpenPickerKey((prev) => (prev === paraLabel ? null : paraLabel));
          }}
          onKeyDown={(e) => {
            if (isQuestionLocked) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setOpenPickerKey((prev) => (prev === paraLabel ? null : paraLabel));
            }
            if (e.key === "Escape") {
              setOpenPickerKey(null);
            }
          }}
          onDragOver={(e) => {
            if (isQuestionLocked) return;
            e.preventDefault();
            if (dragOverQuestionId !== question.id) {
              setDragOverQuestionId(question.id);
            }
          }}
          onDragLeave={() => {
            if (dragOverQuestionId === question.id) {
              setDragOverQuestionId(null);
            }
          }}
          onDrop={(e) => {
            if (isQuestionLocked) return;
            e.preventDefault();
            const droppedKey =
              e.dataTransfer?.getData("text/plain")?.trim() || draggingKey || "";
            if (droppedKey) {
              assignHeading(question.id, droppedKey);
            } else {
              setDragOverQuestionId(null);
            }
          }}
          className={cn(
            "rise-chamfer-6 flex min-h-10 w-full items-center justify-between gap-2 border px-3 py-1.5 text-xs transition-colors",
            isQuestionLocked
              ? "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--surface-page)] text-[var(--text-secondary)] opacity-85"
              : "cursor-pointer",
            isOver
              ? "border-2 border-[var(--brand-primary)] bg-[var(--surface-muted)]"
              : currentVal
                ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                : "border-dashed border-[var(--border-input)] bg-[var(--surface-page)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)]",
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center bg-[var(--text-primary)] px-1.5 font-mono text-[11px] font-bold text-[var(--surface-card)] tabular-nums">
              {question.questionNumber}
            </span>
            {currentVal ? (
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {currentVal}
                {headingText ? ` — ${headingText}` : ""}
              </span>
            ) : (
              <span className="truncate">Kéo hoặc chọn tiêu đề vào đây</span>
            )}
          </div>

          {currentVal && !isQuestionLocked && (
            <button
              type="button"
              aria-label={`Bỏ tiêu đề câu ${question.questionNumber}`}
              onClick={(e) => {
                e.stopPropagation();
                assignHeading(question.id, "");
              }}
              className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-[var(--text-secondary)] hover:text-[var(--semantic-error)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {isPickerOpen && (
          <div
            role="listbox"
            aria-label={`Danh sách tiêu đề cho đoạn ${paraLabel}`}
            className="mt-1.5 grid gap-1 border border-[var(--border-strong)] bg-[var(--surface-card)] p-2"
          >
            {headings.map((opt) => {
              const selected = currentVal === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-testid={`heading-picker-option-${paraLabel}-${opt.key}`}
                  onClick={() => assignHeading(question.id, opt.key)}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-2 border px-2.5 py-1.5 text-left text-xs transition-colors",
                    selected
                      ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] font-semibold text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-page)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]",
                  )}
                >
                  <span className="inline-flex min-w-5 shrink-0 items-center justify-center bg-[var(--surface-card)] px-1 font-mono text-[11px] font-bold text-[var(--brand-primary)] border border-[var(--border-subtle)]">
                    {opt.label ?? opt.key}
                  </span>
                  <span className="flex-1 leading-snug">{opt.text}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div data-testid="matching-headings-passage" className="space-y-4">
      {/* Draggable Heading Bank */}
      {headings.length > 0 && (
        <div
          data-ielts-ignore-selection="true"
          className="select-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3"
        >
          <p className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-[var(--text-secondary)] uppercase">
            Danh sách tiêu đề (kéo thả hoặc bấm ô đoạn văn)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {headings.map((opt) => {
              const used = usedKeys.has(opt.key);
              return (
                <div
                  key={opt.key}
                  data-testid={`heading-bank-chip-${opt.key}`}
                  draggable={!globalLocked}
                  onDragStart={(e) => {
                    if (globalLocked) return;
                    setDraggingKey(opt.key);
                    e.dataTransfer?.setData("text/plain", opt.key);
                  }}
                  onDragEnd={() => {
                    setDraggingKey(null);
                    setDragOverQuestionId(null);
                  }}
                  className={cn(
                    "rise-chamfer-6 inline-flex items-center gap-1.5 border px-2 py-1 text-xs transition-colors",
                    globalLocked
                      ? "cursor-default border-[var(--border-subtle)] bg-[var(--surface-card)] opacity-80"
                      : "cursor-grab border-[var(--border-input)] bg-[var(--surface-card)] hover:border-[var(--brand-primary)] active:cursor-grabbing",
                    used && "border-[var(--brand-primary)]/40 bg-[var(--surface-muted)] opacity-70",
                  )}
                >
                  {!globalLocked && (
                    <GripVertical
                      className="h-3 w-3 shrink-0 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="font-mono text-[11px] font-bold text-[var(--brand-primary)]">
                    {opt.label ?? opt.key}
                  </span>
                  <span className="text-[var(--text-primary)]">{opt.text}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Paragraphs with Inline Dropzones (preserving plain-text passage annotations!) */}
      {part.paragraphs && part.paragraphs.length > 0 ? (
        <div className="space-y-4">
          {part.paragraphs.map((para, paraIdx) => {
            const matchedQuestion = resolveQuestionForParagraph(
              group,
              para.label,
              paraIdx,
              hasExplicitMapping,
            );
            return (
              <div key={para.label} className="space-y-1">
                {matchedQuestion && renderDropzone(para.label.toUpperCase(), matchedQuestion)}
                <div className="flex items-start gap-3">
                  <span
                    data-ielts-ignore-selection="true"
                    className="mt-1 inline-flex h-6 min-w-6 shrink-0 select-none items-center justify-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-1.5 font-sans text-xs font-bold text-[var(--text-primary)]"
                  >
                    {para.label}
                  </span>
                  <p className="flex-1">{para.text}</p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          <div data-ielts-ignore-selection="true" className="select-none space-y-2">
            {group.questions.map((q, idx) => {
              const label =
                extractParagraphLabelFromPrompt(q.prompt) ??
                String.fromCharCode(65 + idx);
              return (
                <div key={q.id}>
                  <p className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">
                    {q.prompt || `Đoạn ${label}`}
                  </p>
                  {renderDropzone(label, q)}
                </div>
              );
            })}
          </div>
          {part.passageHtml && (
            <SafeHtml
              html={part.passageHtml}
              preset="richText"
              className={cn(
                "font-reading reading-measure",
                largeFont ? "!text-[18px] !leading-[1.75]" : "",
              )}
            />
          )}
        </div>
      )}
    </div>
  );
}
