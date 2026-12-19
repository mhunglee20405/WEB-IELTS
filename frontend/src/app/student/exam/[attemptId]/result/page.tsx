"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import {
  ReadingAnnotationPopover,
  ReadingAnnotationToolbarControls,
  ReadingSelectionMenu,
  useReadingPassageAnnotations,
  type MarkWordFromPassagePayload,
} from "@/components/exam/reading-annotations";
import {
  ReadingVocabToolbarButton,
  ReadingVocabWorkspace,
  type MarkWordRequest,
} from "@/components/exam/reading-vocab-workspace";
import { ExamListeningReviewSplit } from "@/components/exam/result/exam-listening-review-split";
import { ExamResultBreakdowns } from "@/components/exam/result/exam-result-breakdowns";
import { ExamResultHero } from "@/components/exam/result/exam-result-hero";
import { QueryState, SafeHtml } from "@/components/ui";
import {
  dictationApi,
  examAttemptsApi,
  readingTranslationsApi,
} from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { dictationKeys, examKeys } from "@/lib/api/query-keys";
import type { ExamQuestionReviewItem } from "@/lib/api/types";
import {
  COMPLETION_QUESTION_TYPES,
  EXAM_QUESTION_TYPE_SHORT_LABELS,
  formatReviewChoiceDisplay,
  isAnsweredValue,
} from "@/lib/exam/question-meta";
import { cn } from "@/lib/utils/cn";

const CHAMFER_16 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-16px),calc(100%-16px)_100%,0_100%)]";
const CHAMFER_6 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-6px),calc(100%-6px)_100%,0_100%)]";

function resolveQuestionNo(item: ExamQuestionReviewItem, fallback: number): number {
  const legacyNo = (item as { number?: number }).number;
  return item.questionNumber ?? legacyNo ?? fallback;
}

function resolveCorrectAnswerText(item: ExamQuestionReviewItem): {
  primary: string;
  acceptedList: string[] | null;
} {
  const isSingleAnswerCompletion =
    (Boolean(item.questionType) && COMPLETION_QUESTION_TYPES.has(item.questionType)) ||
    item.questionType === "SHORT_ANSWER";

  if (
    isSingleAnswerCompletion &&
    item.acceptedAnswers &&
    item.acceptedAnswers.length > 0
  ) {
    return {
      primary: formatReviewChoiceDisplay(item.acceptedAnswers[0], item.options, "—"),
      acceptedList:
        item.acceptedAnswers.length > 1
          ? item.acceptedAnswers.map((v) => (v === "NOT_GIVEN" ? "NOT GIVEN" : v))
          : null,
    };
  }

  if (Array.isArray(item.correctAnswer)) {
    if (item.questionType !== "MULTIPLE_CHOICE_MULTIPLE") {
      return {
        primary: formatReviewChoiceDisplay(
          item.correctAnswer[0] ?? null,
          item.options,
          "—",
        ),
        acceptedList: null,
      };
    }
    return {
      primary: formatReviewChoiceDisplay(item.correctAnswer, item.options, "—"),
      acceptedList: null,
    };
  }

  return {
    primary: formatReviewChoiceDisplay(item.correctAnswer ?? null, item.options, "—"),
    acceptedList: null,
  };
}

export default function StudentExamResultPage() {
  const params = useParams<{ attemptId: string }>();
  const router = useRouter();
  const attemptId = decodeURIComponent(params.attemptId);

  const [reviewFilter, setReviewFilter] = useState<"ALL" | "WRONG_ONLY">("ALL");
  const [selectedTranscriptPartId, setSelectedTranscriptPartId] = useState<string>("");
  const [selectedReadingPartId, setSelectedReadingPartId] = useState<string>("");
  const [selectedQuestionNumber, setSelectedQuestionNumber] = useState<number | null>(
    null,
  );
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);
  const [markRequest, setMarkRequest] = useState<MarkWordRequest | null>(null);
  const readingReviewPassageRef = useRef<HTMLDivElement>(null);
  const readingReviewCardRef = useRef<HTMLElement>(null);

  const handleMarkWord = useCallback((payload: MarkWordFromPassagePayload) => {
    setMarkRequest({
      id: Date.now() + Math.random(),
      annotationId: payload.annotationId,
      passageId: payload.passageId,
      word: payload.word,
      contextSentence: payload.contextSentence,
    });
  }, []);

  const resultQuery = useQuery({
    queryKey: examKeys.attemptResult(attemptId),
    queryFn: () => examAttemptsApi.getResult(attemptId),
  });

  const result = resultQuery.data;

  const retryWrongOnlyMutation = useMutation({
    mutationFn: () => {
      if (!result) {
        return Promise.reject(new Error("Chưa tải xong kết quả bài thi."));
      }
      return examAttemptsApi.start({
        testId: result.testId,
        mode: result.mode,
        partId: result.partId ?? undefined,
        studentAssignmentId: result.studentAssignmentId ?? undefined,
        retryWrongOnly: true,
      });
    },
    onSuccess: (newAttempt) => {
      router.push(`/student/exam/${encodeURIComponent(newAttempt.attemptId)}`);
    },
  });

  const reviewQuery = useQuery({
    queryKey: examKeys.attemptReview(attemptId),
    queryFn: () => examAttemptsApi.getReview(attemptId),
    enabled: Boolean(result && result.answerReviewAvailable),
  });

  const eligibilityQuery = useQuery({
    queryKey: examKeys.translationEligibility(
      result?.testId ?? "",
      result?.studentAssignmentId ?? undefined,
    ),
    queryFn: () =>
      readingTranslationsApi.getEligibility(
        result!.testId,
        result?.studentAssignmentId ?? undefined,
      ),
    enabled: Boolean(result && result.skill === "READING"),
  });

  const listeningDictationQuery = useQuery({
    queryKey: dictationKeys.studentList(
      undefined,
      undefined,
      1,
      undefined,
      false,
      result?.testId ?? "",
    ),
    queryFn: () =>
      dictationApi.list({
        sourceExamTestId: result!.testId,
        limit: 1,
      }),
    enabled: Boolean(result && result.skill === "LISTENING" && result.passed),
  });

  const linkedListeningDictation = listeningDictationQuery.data?.items?.[0] ?? null;
  const listeningDictationHref =
    result && result.skill === "LISTENING" && result.passed
      ? linkedListeningDictation
        ? `/student/dictation/${encodeURIComponent(linkedListeningDictation.id)}`
        : `/student/dictation?sourceTestId=${encodeURIComponent(result.testId)}`
      : null;

  const reviewItems = useMemo(
    () => reviewQuery.data?.items ?? [],
    [reviewQuery.data?.items],
  );
  const rawReviewParts = useMemo(
    () => reviewQuery.data?.parts ?? [],
    [reviewQuery.data?.parts],
  );
  const resultMode = result?.mode;
  const resultPartId = result?.partId;
  const reviewParts = useMemo(
    () =>
      resultMode === "PART" && resultPartId
        ? rawReviewParts.filter((p) => p.id === resultPartId)
        : rawReviewParts,
    [rawReviewParts, resultMode, resultPartId],
  );

  const activeReadingPart =
    reviewParts.find((p) => p.id === selectedReadingPartId) ?? reviewParts[0];

  const readingAnn = useReadingPassageAnnotations(readingReviewPassageRef, {
    passageId: activeReadingPart?.id ?? "",
    enabled: Boolean(activeReadingPart?.id),
    onMarkWord: handleMarkWord,
  });

  const wrongCount = useMemo(
    () => reviewItems.filter((item) => !item.isCorrect).length,
    [reviewItems],
  );

  const filteredReviewItems = useMemo(
    () =>
      reviewFilter === "WRONG_ONLY"
        ? reviewItems.filter((item) => !item.isCorrect)
        : reviewItems,
    [reviewFilter, reviewItems],
  );

  const buildTranslateHref = useCallback(
    (passageId: string) => {
      if (!result) return "#";
      const base = `/student/reading/${encodeURIComponent(result.testId)}/translate/${encodeURIComponent(passageId)}`;
      return result.studentAssignmentId
        ? `${base}?studentAssignmentId=${encodeURIComponent(result.studentAssignmentId)}`
        : base;
    },
    [result],
  );

  const eligiblePassages = useMemo(
    () =>
      (eligibilityQuery.data?.passages.filter((p) => p.eligible) ?? []).map((p) => ({
        passageId: p.passageId,
        partNumber: p.partNumber,
        passageTitle: p.passageTitle,
        href: buildTranslateHref(p.passageId),
      })),
    [buildTranslateHref, eligibilityQuery.data?.passages],
  );

  const fallbackUnlockedPassageId =
    result?.partId ??
    result?.partBreakdown[0]?.partId ??
    reviewParts[0]?.id ??
    undefined;

  const primaryTranslatePassageId =
    result?.partId && eligiblePassages.some((p) => p.passageId === result.partId)
      ? result.partId
      : (eligiblePassages[0]?.passageId ??
        (result?.translationEligible ? fallbackUnlockedPassageId : undefined));

  const primaryTranslateHref = primaryTranslatePassageId
    ? buildTranslateHref(primaryTranslatePassageId)
    : null;

  const handleSelectQuestionFromMatrix = useCallback(
    (questionNumber: number, partId?: string) => {
      setSelectedQuestionNumber(questionNumber);
      // Ensure target question is visible if user previously filtered to wrong-only
      if (reviewFilter === "WRONG_ONLY") {
        const targetItem = reviewItems.find(
          (it, idx) => resolveQuestionNo(it, idx + 1) === questionNumber,
        );
        if (targetItem?.isCorrect) {
          setReviewFilter("ALL");
        }
      }
      if (partId && result?.skill === "LISTENING") {
        setSelectedTranscriptPartId(partId);
      }
    },
    [result?.skill, reviewFilter, reviewItems],
  );

  const handleViewInReadingPassage = useCallback((partId?: string) => {
    if (partId) {
      setSelectedReadingPartId(partId);
    }
    readingReviewCardRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    });
  }, []);

  const practiceDetailHref = result
    ? `/student/practice/${encodeURIComponent(result.testId)}`
    : "/student/practice";
  const assignmentHref = result?.studentAssignmentId
    ? `/student/assignments/${encodeURIComponent(result.studentAssignmentId)}`
    : null;
  const extensionHref = result?.studentAssignmentId
    ? `/student/extensions?studentAssignmentId=${encodeURIComponent(result.studentAssignmentId)}`
    : null;
  const retakeHref = result?.studentAssignmentId
    ? `${practiceDetailHref}?mode=${encodeURIComponent(result.mode)}${result.partId ? `&partId=${encodeURIComponent(result.partId)}` : ""}&studentAssignmentId=${encodeURIComponent(result.studentAssignmentId)}`
    : practiceDetailHref;

  const reviewInRoomHref = result?.answerReviewAvailable
    ? `/student/exam/${encodeURIComponent(result.attemptId)}?view=review`
    : null;

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 pb-10">
      <QueryState
        isLoading={resultQuery.isLoading}
        isError={resultQuery.isError}
        error={resultQuery.error}
        isEmpty={!result}
        emptyTitle="Chưa tìm thấy kết quả bài thi"
        emptyDescription="Lượt làm bài chưa hoàn tất hoặc đã hết hạn lưu trữ."
        onRetry={() => void resultQuery.refetch()}
      >
        {result && (
          <>
            {retryWrongOnlyMutation.isError && (
              <div
                role="alert"
                className="border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-4 py-2.5 text-sm font-medium text-[var(--semantic-error)]"
              >
                {getFriendlyErrorMessage(retryWrongOnlyMutation.error)}
              </div>
            )}

            {/* Block 1 & 2: RISE 4.0 Header, Dark Score Card & Action/Gap Card */}
            <ExamResultHero
              result={result}
              primaryTranslateHref={primaryTranslateHref}
              eligiblePassages={eligiblePassages}
              listeningDictationHref={listeningDictationHref}
              retakeHref={retakeHref}
              backHref={practiceDetailHref}
              assignmentHref={assignmentHref}
              extensionHref={extensionHref}
              reviewInRoomHref={reviewInRoomHref}
              onRetryWrongOnly={() => retryWrongOnlyMutation.mutate()}
              isRetryingWrongOnly={retryWrongOnlyMutation.isPending}
            />

            {/* Block 3 & 4: Type/Section Breakdowns & 40x40 Per-Question Matrix */}
            <ExamResultBreakdowns
              result={result}
              reviewItems={reviewItems}
              onSelectQuestion={handleSelectQuestionFromMatrix}
            />

            {/* Reading Passage Review & Contextual Vocabulary (Layered Highlight -> Note -> Đánh dấu từ) */}
            {result.skill === "READING" &&
              result.answerReviewAvailable &&
              reviewParts.length > 0 &&
              activeReadingPart && (
                <section
                  ref={readingReviewCardRef}
                  aria-label="Đọc lại bài và sổ tay từ vựng theo ngữ cảnh"
                  className={cn(
                    "space-y-4 bg-white p-6 text-black dark:border dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
                    CHAMFER_16,
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <BookOpen
                          className="h-5 w-5 text-[#3A22C4] dark:text-[#A998FF]"
                          aria-hidden="true"
                        />
                        <h2 className="m-0 text-[20px] leading-[28px] font-semibold tracking-[-0.025em]">
                          Đọc lại bài &amp; Sổ tay từ vựng theo ngữ cảnh
                        </h2>
                      </div>
                      <p className="mt-0.5 text-xs text-[#66636F] dark:text-[#A5A2B2]">
                        Bôi đen chữ trên bài đọc để Highlight, thêm Note hoặc Đánh dấu từ trực tiếp
                        vào Sổ từ vựng.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ReadingAnnotationToolbarControls
                        notes={readingAnn.notes}
                        highlightCount={readingAnn.highlightCount}
                        onOpenNote={readingAnn.openNoteEditorById}
                        onRemoveNote={readingAnn.removeAnnotation}
                        onClearHighlights={readingAnn.clearHighlightsOnly}
                      />
                      <ReadingVocabToolbarButton
                        passageId={activeReadingPart.id}
                        enabled
                        onClick={() => setVocabDrawerOpen(true)}
                      />
                    </div>
                  </div>

                  {reviewParts.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {reviewParts.map((part) => {
                        const isActive = part.id === activeReadingPart.id;
                        return (
                          <button
                            key={part.id}
                            type="button"
                            onClick={() => setSelectedReadingPartId(part.id)}
                            className={cn(
                              "min-h-9 cursor-pointer border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                              CHAMFER_6,
                              isActive
                                ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                                : "border-[#C9C7D1] bg-white text-black hover:border-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white",
                            )}
                          >
                            Passage {part.partNumber}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div
                    ref={readingReviewPassageRef}
                    className="max-h-[440px] select-text overflow-y-auto border border-[#E2E0E8] bg-[#F5F5F5]/50 p-5 text-[15px] leading-7 text-black dark:border-[#2B2936] dark:bg-[#0D0C10] dark:text-[#F5F5F5]"
                  >
                    {reviewParts.map((part) => {
                      const isCurrent = part.id === activeReadingPart.id;
                      return (
                        <div
                          key={part.id}
                          data-reading-passage-id={part.id}
                          onMouseUp={readingAnn.captureSelection}
                          onTouchEnd={readingAnn.captureSelection}
                          onClick={readingAnn.handlePassageClick}
                          className={isCurrent ? "block" : "hidden"}
                        >
                          <p className="mb-3 text-sm font-bold">
                            {part.passageTitle ?? part.title}
                          </p>
                          {part.passageHtml ? (
                            <SafeHtml html={part.passageHtml} preset="richText" />
                          ) : (
                            <p className="text-xs text-[#66636F] italic dark:text-[#A5A2B2]">
                              Nội dung bài đọc không có sẵn ở chế độ xem tóm tắt này.
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <ReadingSelectionMenu
                    selection={readingAnn.selectionMenu}
                    canMarkWord
                    onHighlight={readingAnn.applyHighlight}
                    onNote={readingAnn.startNoteFromSelection}
                    onMarkWord={readingAnn.applyMarkWord}
                  />

                  <ReadingAnnotationPopover
                    popover={readingAnn.activePopover}
                    onChangePopover={readingAnn.setActivePopover}
                    onSaveNote={readingAnn.saveNote}
                    onRemove={readingAnn.removeAnnotation}
                  />

                  <ReadingVocabWorkspace
                    passageId={activeReadingPart.id}
                    testId={result.testId}
                    testTitle={result.testTitle}
                    passageTitle={activeReadingPart.passageTitle ?? activeReadingPart.title}
                    enabled
                    drawerOpen={vocabDrawerOpen}
                    onOpenDrawerChange={setVocabDrawerOpen}
                    markRequest={markRequest}
                    onMarkRequestHandled={() => setMarkRequest(null)}
                    onMarkWordConfirm={readingAnn.confirmMarkedAnnotation}
                    onMarkWordRollback={readingAnn.rollbackMarkedAnnotation}
                  />
                </section>
              )}

            {/* Block 5: Listening 2-Column Split ("Đáp án và transcript") */}
            {result.skill === "LISTENING" && result.answerReviewAvailable && (
              <QueryState
                isLoading={reviewQuery.isLoading}
                isError={reviewQuery.isError}
                error={reviewQuery.error}
                isEmpty={reviewItems.length === 0 && reviewParts.length === 0}
                emptyTitle="Chưa có dữ liệu đáp án cho phần nghe này"
                emptyDescription="Vui lòng tải lại trang để đồng bộ lời giải và transcript."
                onRetry={() => void reviewQuery.refetch()}
              >
                <ExamListeningReviewSplit
                  parts={reviewParts}
                  items={reviewItems}
                  reviewFilter={reviewFilter}
                  onFilterChange={setReviewFilter}
                  selectedQuestionNumber={selectedQuestionNumber}
                  selectedPartId={selectedTranscriptPartId}
                  onSelectPartId={setSelectedTranscriptPartId}
                  onSelectQuestionNumber={(qNo, partId) => {
                    setSelectedQuestionNumber(qNo);
                    if (partId) setSelectedTranscriptPartId(partId);
                  }}
                />
              </QueryState>
            )}

            {/* Block 6: Reading / Generic Flat RISE 4.0 "Đáp án và giải thích" */}
            {result.skill !== "LISTENING" && result.answerReviewAvailable && (
              <section
                id="dap-an"
                aria-label="Đáp án và giải thích"
                className={cn(
                  "flex flex-col gap-4 bg-white p-6 text-black dark:border dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
                  CHAMFER_16,
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="m-0 text-[20px] leading-[28px] font-semibold tracking-[-0.025em]">
                    Đáp án và giải thích
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setReviewFilter("ALL")}
                      className={cn(
                        "min-h-10 cursor-pointer border px-4 py-2 text-sm font-medium transition-colors",
                        reviewFilter === "ALL"
                          ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                          : "border-[#C9C7D1] bg-white text-black hover:border-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white",
                      )}
                    >
                      Tất cả ({reviewItems.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewFilter("WRONG_ONLY")}
                      className={cn(
                        "min-h-10 cursor-pointer border px-4 py-2 text-sm font-medium transition-colors",
                        reviewFilter === "WRONG_ONLY"
                          ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                          : "border-[#C9C7D1] bg-white text-black hover:border-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white",
                      )}
                    >
                      Chỉ câu sai ({wrongCount})
                    </button>
                  </div>
                </div>

                <QueryState
                  isLoading={reviewQuery.isLoading}
                  isError={reviewQuery.isError}
                  error={reviewQuery.error}
                  isEmpty={filteredReviewItems.length === 0}
                  emptyTitle="Không có câu hỏi nào trong bộ lọc này"
                  emptyDescription="Tuyệt vời — không có câu sai nào ở bộ lọc hiện tại."
                  onRetry={() => void reviewQuery.refetch()}
                >
                  <div className="flex flex-col" data-testid="answer-review-list">
                    {filteredReviewItems.map((item, idx) => {
                      const qNo = resolveQuestionNo(item, idx + 1);
                      const isBlank = !item.isCorrect && !isAnsweredValue(item.studentAnswer);
                      const stuText = formatReviewChoiceDisplay(
                        item.studentAnswer,
                        item.options,
                        "(bỏ trống)",
                      );
                      const { primary: corrText, acceptedList } =
                        resolveCorrectAnswerText(item);

                      return (
                        <article
                          key={item.questionId}
                          id={`q-${qNo}`}
                          className="flex flex-col gap-2 border-t border-[#E2E0E8] py-4 target:bg-[#ECE9FD] target:outline-8 target:outline-[#ECE9FD] dark:border-[#2B2936] dark:target:bg-[#5538EE]/20 dark:target:outline-[#5538EE]/20"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2.5 py-1 text-[13px] font-medium tabular-nums",
                                CHAMFER_6,
                                item.isCorrect
                                  ? "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]"
                                  : isBlank
                                    ? "bg-[#E2E0E8] text-[#47454F] dark:bg-[#2B2936] dark:text-[#C9C7D1]"
                                    : "bg-white text-black shadow-[inset_0_0_0_1px_#000000] dark:bg-[#17161C] dark:text-white dark:shadow-[inset_0_0_0_1px_#FFFFFF]",
                              )}
                            >
                              {item.isCorrect ? "✓ Đúng" : isBlank ? "– Bỏ trống" : "✕ Sai"} ·
                              Câu {qNo}
                            </span>

                            <span className="text-[13px] text-[#66636F] dark:text-[#A5A2B2]">
                              {EXAM_QUESTION_TYPE_SHORT_LABELS[item.questionType] ??
                                item.questionType}
                            </span>

                            {item.referenceParagraph && (
                              <span className="border border-[#E2E0E8] bg-[#F5F5F5] px-2 py-0.5 text-xs font-medium text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
                                Đoạn {item.referenceParagraph}
                              </span>
                            )}
                          </div>

                          <div className="whitespace-pre-line text-base leading-[26px] font-semibold">
                            {item.prompt}
                          </div>

                          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[15px]">
                            <span>
                              Bạn chọn:{" "}
                              <strong
                                className={cn(
                                  !item.isCorrect && !isBlank && "line-through",
                                  isBlank && "font-medium text-[#66636F] dark:text-[#A5A2B2]",
                                )}
                              >
                                {stuText}
                              </strong>
                            </span>
                            <span>
                              Đáp án đúng:{" "}
                              <strong className="text-[#3A22C4] dark:text-[#A998FF]">
                                {corrText}
                              </strong>
                              {acceptedList && (
                                <span className="ml-1.5 text-xs text-[#66636F] dark:text-[#A5A2B2]">
                                  (Chấp nhận: {acceptedList.join(" / ")})
                                </span>
                              )}
                            </span>
                          </div>

                          {item.explanation && (
                            <div className="text-[15px] leading-6 text-[#47454F] dark:text-[#C9C7D1]">
                              {item.explanation}
                            </div>
                          )}

                          {result.skill === "READING" && reviewParts.length > 0 && (
                            <div className="flex flex-wrap gap-4 pt-0.5 text-sm font-semibold">
                              <button
                                type="button"
                                onClick={() => handleViewInReadingPassage(item.partId)}
                                className="cursor-pointer border-0 bg-transparent p-0 text-[#3A22C4] hover:underline dark:text-[#A998FF]"
                              >
                                Xem trong bài đọc
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.partId) {
                                    setSelectedReadingPartId(item.partId);
                                  }
                                  setVocabDrawerOpen(true);
                                }}
                                className="cursor-pointer border-0 bg-transparent p-0 text-[#3A22C4] hover:underline dark:text-[#A998FF]"
                              >
                                Sổ từ vựng Passage
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </QueryState>
              </section>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}
