"use client";

import { useRef, useState } from "react";
import { BookOpen, Columns2, HelpCircle, Highlighter, RotateCcw, Type } from "lucide-react";
import { SafeHtml } from "@/components/ui/safe-html";
import { ExamQuestionGroupRenderer } from "./question-renderer-v2";
import {
  ReadingVocabToolbarButton,
  ReadingVocabWorkspace,
  usePassageSelectionCapture,
} from "./reading-vocab-workspace";
import type { ExamAnswerValue, ExamPartPublic } from "@/lib/api/types";
import { isAnsweredValue } from "@/lib/exam/question-meta";
import { cn } from "@/lib/utils/cn";

export interface ReadingExamViewProps {
  parts: ExamPartPublic[];
  activePartId: string;
  onSelectPart: (partId: string) => void;
  answers: Record<string, ExamAnswerValue | undefined>;
  flaggedIds: Set<string>;
  activeQuestionId: string | null;
  disabled?: boolean;
  readOnly?: boolean;
  /** When false (timed Exam Mode), hides Contextual Vocab Drawer & Select-to-Save while keeping basic Highlighting */
  enableVocabNotebook?: boolean;
  testId?: string;
  testTitle?: string;
  onAnswerChange: (questionId: string, value: ExamAnswerValue) => void;
  onToggleFlag?: (questionId: string) => void;
}

type SplitRatio = "50/50" | "45/55" | "60/40";
type MobileTab = "passage" | "questions";

const SPLIT_GRID_CLASS: Record<SplitRatio, string> = {
  "50/50": "lg:grid-cols-2",
  "45/55": "lg:grid-cols-[45fr_55fr]",
  "60/40": "lg:grid-cols-[60fr_40fr]",
};

function wrapReadingSelectionInHighlight(container: HTMLElement): boolean {
  if (typeof window === "undefined") return false;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return false;

  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return false;

  const textNodes: Text[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
  let node = walker.nextNode();
  while (node) {
    if (node.textContent && node.textContent.trim().length > 0 && range.intersectsNode(node)) {
      textNodes.push(node as Text);
    }
    node = walker.nextNode();
  }

  let wrappedAny = false;
  for (const textNode of textNodes) {
    if (textNode.parentElement?.closest("mark[data-ielts-hl]")) continue;
    const len = textNode.textContent?.length ?? 0;
    const startOffset = textNode === range.startContainer ? range.startOffset : 0;
    const endOffset = textNode === range.endContainer ? range.endOffset : len;
    if (endOffset <= startOffset) continue;

    const subRange = document.createRange();
    subRange.setStart(textNode, startOffset);
    subRange.setEnd(textNode, endOffset);

    const mark = document.createElement("mark");
    mark.setAttribute("data-ielts-hl", "true");
    mark.className =
      "cursor-pointer rounded-xs bg-amber-200/85 px-0.5 text-slate-900 hover:bg-amber-300/90";
    mark.title = "Bấm để xóa highlight";
    try {
      subRange.surroundContents(mark);
      wrappedAny = true;
    } catch {
      // Ignore partial node boundary error
    }
  }

  selection.removeAllRanges();
  return wrappedAny;
}

export function ReadingExamView({
  parts,
  activePartId,
  onSelectPart,
  answers,
  flaggedIds,
  activeQuestionId,
  disabled = false,
  readOnly = false,
  enableVocabNotebook = false,
  testId,
  testTitle,
  onAnswerChange,
  onToggleFlag,
}: ReadingExamViewProps) {
  const [splitRatio, setSplitRatio] = useState<SplitRatio>("50/50");
  const [largeFont, setLargeFont] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("passage");
  const [highlightEnabled, setHighlightEnabled] = useState(false);
  const [highlightResetCounter, setHighlightResetCounter] = useState(0);
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);

  const passageContainerRef = useRef<HTMLDivElement>(null);
  const activePart = parts.find((p) => p.id === activePartId) ?? parts[0];

  const {
    candidate: selectionCandidate,
    captureSelection,
    clearCandidate,
  } = usePassageSelectionCapture(passageContainerRef, enableVocabNotebook && !highlightEnabled);

  if (!activePart) return null;

  return (
    <div className="mx-auto flex h-full max-h-full w-full max-w-[1440px] min-h-0 flex-1 flex-col gap-3 px-4 pt-3 pb-2 sm:px-6 overflow-hidden">
      {/* Passage Tabs & Controls Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2">
        <div
          role="tablist"
          aria-label="Danh sách bài đọc"
          className="flex flex-wrap items-center gap-1.5"
        >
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
            const isSelected = part.id === activePart.id;
            return (
              <button
                key={part.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onSelectPart(part.id)}
                className={cn(
                  "inline-flex min-h-9 items-center gap-2 rounded-md border px-3 py-1 text-xs font-bold tracking-wider uppercase transition-colors",
                  isSelected
                    ? "border-[var(--border-strong)] bg-[var(--text-primary)] text-[var(--surface-card)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                )}
              >
                <span>Passage {part.partNumber}</span>
                <span
                  className={cn(
                    "rounded-xs border px-1.5 py-0.5 font-mono text-[11px] tabular-nums",
                    isSelected
                      ? "border-current/30 bg-transparent"
                      : "border-[var(--border-subtle)] bg-[var(--surface-page)]",
                  )}
                >
                  {answeredInPart}/{totalInPart}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Basic Highlight Toggle (always available, including Exam Mode) */}
          <button
            type="button"
            role="switch"
            aria-checked={highlightEnabled}
            onClick={() => {
              setHighlightEnabled((v) => !v);
              clearCandidate();
            }}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
              highlightEnabled
                ? "border-amber-300 bg-amber-50 font-semibold text-amber-900"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            <Highlighter className="h-3.5 w-3.5" />
            Highlight
          </button>

          {highlightEnabled && (
            <button
              type="button"
              onClick={() => setHighlightResetCounter((c) => c + 1)}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Xóa highlight
            </button>
          )}

          {/* Contextual Vocabulary Notebook Button (hidden in timed Exam Mode) */}
          <ReadingVocabToolbarButton
            passageId={activePart.id}
            enabled={enableVocabNotebook}
            onClick={() => setVocabDrawerOpen(true)}
          />

          <button
            type="button"
            onClick={() => setLargeFont((v) => !v)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Type className="h-3.5 w-3.5" />
            {largeFont ? "Cỡ chữ chuẩn" : "Chữ lớn hơn"}
          </button>

          <div className="hidden items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-page)] p-0.5 lg:inline-flex">
            <Columns2 className="ml-1.5 h-3.5 w-3.5 text-[var(--text-primary)]" />
            {(["45/55", "50/50", "60/40"] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => setSplitRatio(ratio)}
                className={cn(
                  "rounded-xs px-2 py-1 font-mono text-[11px] font-bold",
                  splitRatio === ratio
                    ? "bg-[var(--text-primary)] text-[var(--surface-card)]"
                    : "text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                )}
              >
                {ratio}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile Tab Toggle */}
      <div className="grid shrink-0 grid-cols-2 gap-2 lg:hidden" role="tablist" aria-label="Chế độ xem trên di động">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "passage"}
          onClick={() => setMobileTab("passage")}
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border text-sm font-semibold",
            mobileTab === "passage"
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-slate-200 bg-white text-slate-700",
          )}
        >
          <BookOpen className="h-4 w-4" />
          Bài đọc
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "questions"}
          onClick={() => setMobileTab("questions")}
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border text-sm font-semibold",
            mobileTab === "questions"
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-slate-200 bg-white text-slate-700",
          )}
        >
          <HelpCircle className="h-4 w-4" />
          Câu hỏi ({activePart.questionCount})
        </button>
      </div>

      {/* Independent Scrollable Two-Pane Workspace */}
      <div
        className={cn(
          "grid min-h-0 flex-1 gap-4 overflow-hidden lg:h-full",
          SPLIT_GRID_CLASS[splitRatio],
        )}
      >
        {/* Left Pane: Passage (Independent Scroll & Hidden Scrollbar) */}
        <article
          aria-label={activePart.passageTitle ?? activePart.title}
          className={cn(
            "h-full min-h-0 overflow-y-auto overscroll-contain rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)] scrollbar-none [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
            mobileTab === "passage" ? "block" : "hidden lg:block",
          )}
        >
          <header className="mb-5 max-w-[68ch] border-b border-[var(--border-subtle)] pb-3.5">
            <p className="text-[12px] font-semibold tracking-[0.15em] text-[var(--text-secondary)] uppercase">
              {activePart.title}
            </p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              {activePart.passageTitle ?? activePart.title}
            </h2>
            {activePart.instructions && (
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)]">{activePart.instructions}</p>
            )}
          </header>

          <div ref={passageContainerRef}>
            {parts.map((part) => {
              const isCurrentPart = part.id === activePart.id;
              return (
                <div
                  key={`${part.id}-${highlightResetCounter}`}
                  onMouseUp={(e) => {
                    if (highlightEnabled) {
                      wrapReadingSelectionInHighlight(e.currentTarget);
                    } else if (enableVocabNotebook) {
                      captureSelection();
                    }
                  }}
                  onTouchEnd={() => {
                    if (!highlightEnabled && enableVocabNotebook) {
                      captureSelection();
                    }
                  }}
                  onClick={(e) => {
                    const target = e.target as HTMLElement;
                    const mark = target.closest("mark[data-ielts-hl]");
                    if (mark && mark.parentNode) {
                      const parent = mark.parentNode;
                      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
                      parent.removeChild(mark);
                      parent.normalize();
                    }
                  }}
                  className={cn(
                    isCurrentPart ? "block" : "hidden",
                    "font-reading reading-measure select-text space-y-4 text-[var(--text-primary)] pb-28",
                    largeFont ? "!text-[18px] !leading-[1.75]" : "",
                  )}
                >
                  {part.paragraphs && part.paragraphs.length > 0 ? (
                    part.paragraphs.map((para) => (
                      <div key={para.label} className="flex items-start gap-3">
                        <span className="mt-1 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-xs border border-[var(--border-subtle)] bg-[var(--surface-page)] px-1.5 font-sans text-xs font-bold text-[var(--text-primary)]">
                          {para.label}
                        </span>
                        <p className="flex-1">{para.text}</p>
                      </div>
                    ))
                  ) : part.passageHtml ? (
                    <SafeHtml
                      html={part.passageHtml}
                      preset="richText"
                      className="font-reading reading-measure"
                    />
                  ) : (
                    <p className="text-sm text-[var(--text-secondary)]">Chưa có nội dung bài đọc.</p>
                  )}
                </div>
              );
            })}
          </div>
        </article>

        {/* Right Pane: Question Groups (Independent Scroll & Hidden Scrollbar) */}
        <div
          className={cn(
            "h-full min-h-0 space-y-4 overflow-y-auto overscroll-contain pb-28 scrollbar-none [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden lg:pr-1",
            mobileTab === "questions" ? "block" : "hidden lg:block",
          )}
        >
          {activePart.questionGroups.map((group) => (
            <ExamQuestionGroupRenderer
              key={group.id}
              group={group}
              answers={answers}
              flaggedIds={flaggedIds}
              disabled={disabled}
              readOnly={readOnly}
              onAnswerChange={onAnswerChange}
              onToggleFlag={onToggleFlag}
              activeQuestionId={activeQuestionId}
            />
          ))}
        </div>
      </div>

      <ReadingVocabWorkspace
        passageId={activePart.id}
        testId={testId}
        testTitle={testTitle}
        passageTitle={activePart.passageTitle ?? activePart.title}
        enabled={enableVocabNotebook}
        drawerOpen={vocabDrawerOpen}
        onOpenDrawerChange={setVocabDrawerOpen}
        selectionCandidate={selectionCandidate}
        onClearSelection={clearCandidate}
      />
    </div>
  );
}
