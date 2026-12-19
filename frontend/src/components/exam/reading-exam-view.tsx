"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { BookOpen, Columns2, HelpCircle, Type } from "lucide-react";
import { SafeHtml } from "@/components/ui/safe-html";
import { MatchingHeadingsPassage } from "./matching-headings-passage";
import { ExamQuestionGroupRenderer } from "./question-renderer-v2";
import {
  ReadingAnnotationPopover,
  ReadingAnnotationToolbarControls,
  ReadingSelectionMenu,
  useReadingPassageAnnotations,
  type MarkWordFromPassagePayload,
  type ReadingAnnotationItem,
} from "./reading-annotations";
import {
  ReadingVocabToolbarButton,
  ReadingVocabWorkspace,
  type MarkWordRequest,
} from "./reading-vocab-workspace";
import type {
  ExamAnswerValue,
  ExamPartPublic,
  ExamQuestionReviewItem,
} from "@/lib/api/types";
import { isAnsweredValue } from "@/lib/exam/question-meta";
import { cn } from "@/lib/utils/cn";

export interface ReadingNotesControlHandle {
  saveNote: (id: string, note: string) => void;
  removeAnnotation: (id: string) => void;
  scrollToAnnotation: (id: string, passageId?: string) => void;
}

export interface ReadingExamViewProps {
  parts: ExamPartPublic[];
  activePartId: string;
  onSelectPart: (partId: string) => void;
  answers: Record<string, ExamAnswerValue | undefined>;
  flaggedIds: Set<string>;
  lockedQuestionIds?: Set<string>;
  reviewItemsByQuestionId?: Record<string, ExamQuestionReviewItem>;
  activeQuestionId: string | null;
  disabled?: boolean;
  readOnly?: boolean;
  /** When false (timed Exam Mode), hides Contextual Vocab Drawer & Mark Word while keeping Highlight & Note */
  enableVocabNotebook?: boolean;
  testId?: string;
  testTitle?: string;
  onAnswerChange: (questionId: string, value: ExamAnswerValue) => void;
  onToggleFlag?: (questionId: string) => void;
  onAnnotationsSnapshot?: (byPassage: Record<string, ReadingAnnotationItem[]>) => void;
  notesControlRef?: MutableRefObject<ReadingNotesControlHandle | null>;
}

type SplitRatio = "50/50" | "45/55" | "60/40";
type MobileTab = "passage" | "questions";

const SPLIT_GRID_CLASS: Record<SplitRatio, string> = {
  "50/50": "lg:grid-cols-2",
  "45/55": "lg:grid-cols-[45fr_55fr]",
  "60/40": "lg:grid-cols-[60fr_40fr]",
};

export function ReadingExamView({
  parts,
  activePartId,
  onSelectPart,
  answers,
  flaggedIds,
  lockedQuestionIds,
  reviewItemsByQuestionId,
  activeQuestionId,
  disabled = false,
  readOnly = false,
  enableVocabNotebook = false,
  testId,
  testTitle,
  onAnswerChange,
  onToggleFlag,
  onAnnotationsSnapshot,
  notesControlRef,
}: ReadingExamViewProps) {
  const [splitRatio, setSplitRatio] = useState<SplitRatio>("50/50");
  const [largeFont, setLargeFont] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("passage");
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);
  const [markRequest, setMarkRequest] = useState<MarkWordRequest | null>(null);

  const passageContainerRef = useRef<HTMLDivElement>(null);
  const activePart = parts.find((p) => p.id === activePartId) ?? parts[0];

  const handleMarkWord = useCallback((payload: MarkWordFromPassagePayload) => {
    setMarkRequest({
      id: Date.now() + Math.random(),
      annotationId: payload.annotationId,
      passageId: payload.passageId,
      word: payload.word,
      contextSentence: payload.contextSentence,
    });
  }, []);

  const ann = useReadingPassageAnnotations(passageContainerRef, {
    passageId: activePart?.id ?? "",
    enabled: Boolean(activePart?.id),
    onMarkWord: enableVocabNotebook ? handleMarkWord : undefined,
  });

  useEffect(() => {
    onAnnotationsSnapshot?.(ann.annotationsByPassage);
  }, [ann.annotationsByPassage, onAnnotationsSnapshot]);

  useEffect(() => {
    if (!notesControlRef) return;
    notesControlRef.current = {
      saveNote: ann.saveNote,
      removeAnnotation: ann.removeAnnotation,
      scrollToAnnotation: ann.scrollToAnnotation,
    };
    return () => {
      notesControlRef.current = null;
    };
  }, [ann.removeAnnotation, ann.saveNote, ann.scrollToAnnotation, notesControlRef]);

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
                onClick={() => {
                  ann.clearSelectionMenu();
                  ann.setActivePopover(null);
                  onSelectPart(part.id);
                }}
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
          {/* CBT Notes Summary & Clear Highlights */}
          <ReadingAnnotationToolbarControls
            notes={ann.notes}
            highlightCount={ann.highlightCount}
            onOpenNote={ann.openNoteEditorById}
            onRemoveNote={ann.removeAnnotation}
            onClearHighlights={ann.clearHighlightsOnly}
          />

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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] font-semibold tracking-[0.15em] text-[var(--text-secondary)] uppercase">
                {activePart.title}
              </p>
              <span className="text-[11px] text-[var(--text-secondary)]">
                Bôi đen chữ để Highlight · Note{enableVocabNotebook ? " · Đánh dấu từ" : ""}
              </span>
            </div>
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
              const matchingHeadingsGroup = part.questionGroups.find(
                (g) =>
                  g.questionType === "MATCHING_HEADINGS" ||
                  g.questions.some((q) => q.questionType === "MATCHING_HEADINGS"),
              );
              return (
                <div
                  key={part.id}
                  data-reading-passage-id={part.id}
                  onMouseUp={ann.captureSelection}
                  onTouchEnd={ann.captureSelection}
                  onClick={ann.handlePassageClick}
                  className={cn(
                    isCurrentPart ? "block" : "hidden",
                    "font-reading reading-measure select-text space-y-4 text-[var(--text-primary)] pb-28",
                    largeFont ? "!text-[18px] !leading-[1.75]" : "",
                  )}
                >
                  {matchingHeadingsGroup ? (
                    <MatchingHeadingsPassage
                      part={part}
                      group={matchingHeadingsGroup}
                      answers={answers}
                      lockedQuestionIds={reviewItemsByQuestionId ? undefined : lockedQuestionIds}
                      disabled={disabled}
                      readOnly={readOnly}
                      largeFont={largeFont}
                      onAnswerChange={onAnswerChange}
                    />
                  ) : part.paragraphs && part.paragraphs.length > 0 ? (
                    part.paragraphs.map((para) => (
                      <div key={para.label} className="flex items-start gap-3">
                        <span
                          data-ielts-ignore-selection="true"
                          className="mt-1 inline-flex h-6 min-w-6 shrink-0 select-none items-center justify-center rounded-xs border border-[var(--border-subtle)] bg-[var(--surface-page)] px-1.5 font-sans text-xs font-bold text-[var(--text-primary)]"
                        >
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
              lockedQuestionIds={lockedQuestionIds}
              reviewItemsByQuestionId={reviewItemsByQuestionId}
              disabled={disabled}
              readOnly={readOnly}
              onAnswerChange={onAnswerChange}
              onToggleFlag={onToggleFlag}
              activeQuestionId={activeQuestionId}
            />
          ))}
        </div>
      </div>

      {/* Real-exam IELTS CBT Selection Menu (Highlight -> Note -> Đánh dấu từ) */}
      <ReadingSelectionMenu
        selection={ann.selectionMenu}
        canMarkWord={enableVocabNotebook}
        onHighlight={ann.applyHighlight}
        onNote={ann.startNoteFromSelection}
        onMarkWord={ann.applyMarkWord}
      />

      {/* Active Highlight Actions / Note Editor Popover */}
      <ReadingAnnotationPopover
        popover={ann.activePopover}
        onChangePopover={ann.setActivePopover}
        onSaveNote={ann.saveNote}
        onRemove={ann.removeAnnotation}
      />

      <ReadingVocabWorkspace
        passageId={activePart.id}
        testId={testId}
        testTitle={testTitle}
        passageTitle={activePart.passageTitle ?? activePart.title}
        enabled={enableVocabNotebook}
        drawerOpen={vocabDrawerOpen}
        onOpenDrawerChange={setVocabDrawerOpen}
        markRequest={markRequest}
        onMarkRequestHandled={() => setMarkRequest(null)}
        onMarkWordConfirm={ann.confirmMarkedAnnotation}
        onMarkWordRollback={ann.rollbackMarkedAnnotation}
      />
    </div>
  );
}
