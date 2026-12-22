"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import * as NextNavigation from "next/navigation";
import { useParams, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  CheckCircle2,
  Lock,
  Save,
  Send,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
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
import { Badge, Button, Card, PageHeader, QueryState, SafeHtml } from "@/components/ui";
import { readingTranslationsApi } from "@/lib/api/endpoints";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys } from "@/lib/api/query-keys";
import { tokenStore } from "@/lib/api/token-store";
import { countWords } from "@/lib/exam/question-meta";
import {
  buildClientTranslationSegments,
  joinClientSegmentsText,
} from "@/lib/exam/translation-segments";
import { formatVnDateTime, getZonedDateParts } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

function resolveCurrentUserId(
  readAuth: () => { user: { id: string } | null },
): string {
  try {
    const id = readAuth()?.user?.id;
    if (id) return id;
  } catch {
    // Outside <AuthProvider> in standalone unit tests
  }
  return tokenStore.getSession()?.user.id ?? "anon";
}

function SearchParamsBridge({
  children,
}: {
  children: (sp: ReturnType<typeof useSearchParams>) => ReactNode;
}) {
  const sp = useSearchParams();
  return <>{children(sp)}</>;
}

export default function StudentReadingTranslationWorkspacePage() {
  const hasSearchParamsHook = "useSearchParams" in NextNavigation;
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-[var(--text-muted)]" role="status">
          Đang tải không gian dịch bài đọc...
        </div>
      }
    >
      {hasSearchParamsHook ? (
        <SearchParamsBridge>
          {(sp) => <StudentReadingTranslationWorkspaceInner searchParams={sp} />}
        </SearchParamsBridge>
      ) : (
        <StudentReadingTranslationWorkspaceInner searchParams={null} />
      )}
    </Suspense>
  );
}

function StudentReadingTranslationWorkspaceInner({
  searchParams,
}: {
  searchParams: { get(name: string): string | null } | null;
}) {
  const params = useParams<{ testId: string; passageId: string }>();
  const queryClient = useQueryClient();
  const userId = resolveCurrentUserId(useAuth);
  const testId = decodeURIComponent(params.testId);
  const passageId = decodeURIComponent(params.passageId);
  const localDraftKey = `ielts-reading-translation-draft:${userId}:${testId}:${passageId}`;

  const [draftByKey, setDraftByKey] = useState<Record<string, string>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const cached = window.localStorage.getItem(localDraftKey);
      return cached !== null ? { [localDraftKey]: cached } : {};
    } catch {
      return {};
    }
  });
  const [todayVn] = useState(() => getZonedDateParts(Date.now()).dateKey);
  const [segmentDraftsByKey, setSegmentDraftsByKey] = useState<Record<string, string>>({});
  const [submittingSegmentKey, setSubmittingSegmentKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);
  const [markRequest, setMarkRequest] = useState<MarkWordRequest | null>(null);
  const passageRef = useRef<HTMLDivElement>(null);

  const handleMarkWord = useCallback((payload: MarkWordFromPassagePayload) => {
    setMarkRequest({
      id: Date.now() + Math.random(),
      annotationId: payload.annotationId,
      passageId: payload.passageId,
      word: payload.word,
      contextSentence: payload.contextSentence,
    });
  }, []);

  const ann = useReadingPassageAnnotations(passageRef, {
    passageId,
    enabled: Boolean(passageId),
    onMarkWord: handleMarkWord,
  });

  const studentAssignmentId =
    searchParams?.get("studentAssignmentId") ??
    (typeof window !== "undefined"
      ? (new URLSearchParams(window.location.search).get("studentAssignmentId") ?? undefined)
      : undefined);

  const eligibilityQuery = useQuery({
    queryKey: examKeys.translationEligibility(testId, studentAssignmentId),
    queryFn: () => readingTranslationsApi.getEligibility(testId, studentAssignmentId),
  });

  const detailQuery = useQuery({
    queryKey: examKeys.translationPassage(passageId, testId, studentAssignmentId),
    queryFn: () => readingTranslationsApi.getPassage(passageId, testId, studentAssignmentId),
    retry: (count, error) => {
      if (error instanceof ApiError && error.statusCode === 403) return false;
      return count < 1;
    },
  });

  const detail = detailQuery.data;
  const isNeedsRevision = detail?.verdict === "NEEDS_REVISION";
  const isLockedSubmitted =
    !isNeedsRevision &&
    (detail?.status === "SUBMITTED" || detail?.status === "REVIEWED");

  const resolvedSegments = useMemo(() => {
    if (!detail) return [];
    const isCompleted =
      detail.status === "SUBMITTED" || detail.status === "REVIEWED";
    return buildClientTranslationSegments({
      passageHtml: detail.passageHtml,
      paragraphs: detail.paragraphs,
      translatedText: detail.textVi,
      sampleTranslationHtml: detail.sampleTranslationHtml ?? null,
      serverSegments: detail.segments,
      isCompleted,
    });
  }, [detail]);

  const useParagraphBilingualMode =
    resolvedSegments.length > 1 || Boolean(detail?.isRetranslationGoal);

  const persistedLocalDraft = (() => {
    if (Object.prototype.hasOwnProperty.call(draftByKey, localDraftKey)) {
      return draftByKey[localDraftKey];
    }
    if (typeof window === "undefined") return undefined;
    try {
      const raw = window.localStorage.getItem(localDraftKey);
      return raw !== null ? raw : undefined;
    } catch {
      return undefined;
    }
  })();

  const getSegmentValue = (segKey: string, fallbackText: string): string => {
    if (Object.prototype.hasOwnProperty.call(segmentDraftsByKey, segKey)) {
      return segmentDraftsByKey[segKey] ?? "";
    }
    return fallbackText;
  };

  const segmentsPayload = resolvedSegments.map((seg) => ({
    key: seg.key,
    translatedText: getSegmentValue(seg.key, seg.translatedText),
  }));

  const textVi = useParagraphBilingualMode
    ? joinClientSegmentsText(segmentsPayload)
    : isLockedSubmitted
      ? (detail?.textVi ?? "")
      : (persistedLocalDraft ?? detail?.textVi ?? "");

  const clearLocalDraft = () => {
    setDraftByKey((prev) => {
      const next = { ...prev };
      delete next[localDraftKey];
      return next;
    });
    setSegmentDraftsByKey({});
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(localDraftKey);
      } catch {
        // Ignore storage errors
      }
    }
  };

  const setTextVi = (next: string) => {
    setDraftByKey((prev) => ({ ...prev, [localDraftKey]: next }));
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(localDraftKey, next);
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const hasUnsavedChanges =
    !isLockedSubmitted &&
    (useParagraphBilingualMode
      ? Object.keys(segmentDraftsByKey).length > 0
      : persistedLocalDraft !== undefined && persistedLocalDraft !== (detail?.textVi ?? ""));

  useEffect(() => {
    if (!hasUnsavedChanges || typeof window === "undefined") return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const minWords = detail?.minTranslationWords ?? 30;
  const currentWordCount = countWords(textVi);
  const meetsMinWords = currentWordCount >= minWords;

  const saveDraftMutation = useMutation({
    mutationFn: () =>
      readingTranslationsApi.saveDraft(passageId, {
        testId,
        ...(studentAssignmentId ? { studentAssignmentId } : {}),
        textVi,
        ...(useParagraphBilingualMode ? { segments: segmentsPayload } : {}),
        revision: detail?.revision ?? 1,
      }),
    onMutate: () => {
      setNotice(null);
      setErrorMessage(null);
    },
    onSuccess: (updated) => {
      clearLocalDraft();
      queryClient.setQueryData(
        examKeys.translationPassage(passageId, testId, studentAssignmentId),
        updated,
      );
      void queryClient.invalidateQueries({ queryKey: ["student", "daily-goals"] });
      void queryClient.invalidateQueries({
        queryKey: examKeys.translationEligibility(testId, studentAssignmentId),
      });
      setErrorMessage(null);
      setNotice("Đã lưu bản nháp tiếng Việt trên máy chủ.");
    },
    onError: (err) => {
      setNotice(null);
      setErrorMessage(getFriendlyErrorMessage(err));
    },
  });

  const submitMutation = useMutation({
    mutationFn: (opts?: { segmentKey?: string }) => {
      const segKey = opts?.segmentKey;
      setSubmittingSegmentKey(segKey ?? null);
      const singleSegText = segKey
        ? (segmentsPayload.find((s) => s.key === segKey)?.translatedText ?? "")
        : textVi;
      return readingTranslationsApi.submit(passageId, {
        testId,
        ...(studentAssignmentId ? { studentAssignmentId } : {}),
        textVi: singleSegText,
        ...(segKey ? { segmentKey: segKey } : {}),
        ...(useParagraphBilingualMode
          ? {
              segments: segmentsPayload.filter((entry) => {
                const segMeta = resolvedSegments.find((r) => r.key === entry.key);
                return segMeta?.status !== "SUBMITTED";
              }),
            }
          : {}),
        revision: detail?.revision,
      });
    },
    onMutate: () => {
      setNotice(null);
      setErrorMessage(null);
    },
    onSuccess: (updated, opts) => {
      if (opts?.segmentKey) {
        setSegmentDraftsByKey((prev) => {
          const next = { ...prev };
          delete next[opts.segmentKey!];
          return next;
        });
        setNotice(
          `Đã nộp Đoạn ${opts.segmentKey}! Bản dịch mẫu tham khảo cho đoạn ${opts.segmentKey} đã được mở khóa ngay.`,
        );
      } else {
        clearLocalDraft();
        setNotice("Đã hoàn thành bài dịch! Bài dịch mẫu tham khảo đã được mở khóa ngay bên dưới.");
      }
      queryClient.setQueryData(
        examKeys.translationPassage(passageId, testId, studentAssignmentId),
        updated,
      );
      void queryClient.invalidateQueries({ queryKey: ["student", "daily-goals"] });
      void queryClient.invalidateQueries({
        queryKey: examKeys.translationEligibility(testId, studentAssignmentId),
      });
      setErrorMessage(null);
    },
    onError: (err) => {
      setNotice(null);
      setErrorMessage(getFriendlyErrorMessage(err));
    },
    onSettled: () => setSubmittingSegmentKey(null),
  });

  const is403Locked =
    detailQuery.error instanceof ApiError && detailQuery.error.statusCode === 403;
  const isLocked =
    is403Locked || detail?.status === "LOCKED" || detail?.unlocked === false;

  const isFullSampleUnlocked = Boolean(
    detail &&
      (detail.isRetranslationGoal || detail.status === "SUBMITTED" ||
        detail.status === "REVIEWED" ||
        detail.verdict === "NEEDS_REVISION" ||
        (detail.sampleTranslationUnlocked && Boolean(detail.sampleTranslationHtml))),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/student/practice/${encodeURIComponent(testId)}`}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Quay lại đề Reading
        </Link>
      </div>

      <PageHeader
        lead="Dịch song ngữ"
        title="A–B–C"
        subtitle="Hoàn thiện bản dịch tiếng Việt theo từng đoạn. Bản dịch mẫu tham khảo mở khóa ngay khi bạn nộp bài."
      />

      {eligibilityQuery.data ? (
        <div
          role="navigation"
          aria-label="Chọn Passage dịch"
          className="flex flex-wrap gap-2 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3"
        >
          {eligibilityQuery.data.passages.map((p) => {
            const active = p.passageId === passageId;
            return p.eligible ? (
              <Link
                key={p.passageId}
                href={`/student/reading/${encodeURIComponent(testId)}/translate/${encodeURIComponent(p.passageId)}${studentAssignmentId ? `?studentAssignmentId=${encodeURIComponent(studentAssignmentId)}` : ""}`}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--surface-page)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                )}
              >
                <span>Passage {p.partNumber}</span>
                {p.isRetranslationGoal ? (
                  <span className="rounded-none bg-[var(--semantic-info-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--semantic-info)]">
                    Mục tiêu ngày
                  </span>
                ) : null}
                <Badge variant={active ? "neutral" : p.status === "REVIEWED" ? "success" : "info"}>
                  {p.status}
                </Badge>
              </Link>
            ) : (
              <span
                key={p.passageId}
                aria-disabled="true"
                title={p.lockReason ?? "Chưa đạt ngưỡng mở khóa dịch"}
                className="inline-flex min-h-10 cursor-not-allowed items-center gap-2 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Passage {p.partNumber} (Khóa)</span>
              </span>
            );
          })}
        </div>
      ) : null}

      {isLocked ? (
        <Card className="rise-chamfer-16 rounded-none border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] text-center">
          <div className="mx-auto flex max-w-md flex-col items-center py-6">
            <Lock className="h-9 w-9 text-[var(--semantic-warn)]" aria-hidden="true" />
            <h2 className="mt-3 text-base font-bold text-[var(--text-primary)]">
              Passage này chưa được mở khóa luyện dịch
            </h2>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              Bạn cần đạt ngưỡng yêu cầu của Passage này hoặc được giao mục tiêu dịch hằng ngày.
            </p>
            <Link
              href={`/student/practice/${encodeURIComponent(testId)}`}
              className="mt-4 inline-flex min-h-10 items-center rounded-none bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
            >
              Luyện bài Reading ngay
            </Link>
          </div>
        </Card>
      ) : (
        <QueryState
          isLoading={detailQuery.isLoading}
          isError={detailQuery.isError}
          error={detailQuery.error}
          isEmpty={!detail}
          emptyTitle="Không tìm thấy dữ liệu bài dịch"
          emptyDescription="Passage không tồn tại trong hệ thống."
          onRetry={() => void detailQuery.refetch()}
        >
          {detail ? (
            <div className="space-y-5">
              {/* Header Toolbar with Vocab & Annotation controls */}
              <Card className="rise-chamfer-8 flex flex-wrap items-center justify-between gap-3 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[var(--accent-primary)] uppercase">
                      Passage {detail.partNumber}
                    </span>
                    {detail.isRetranslationGoal ? (
                      <Badge variant="info">Mục tiêu dịch hằng ngày</Badge>
                    ) : null}
                    <Badge variant={isLockedSubmitted ? "success" : isNeedsRevision ? "warning" : "neutral"}>
                      {isLockedSubmitted
                        ? "Đã hoàn thành"
                        : isNeedsRevision
                          ? "Cần dịch lại"
                          : "Đang dịch"}
                    </Badge>
                  </div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    {detail.passageTitle}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <ReadingAnnotationToolbarControls
                    notes={ann.notes}
                    highlightCount={ann.highlightCount}
                    onOpenNote={ann.openNoteEditorById}
                    onRemoveNote={ann.removeAnnotation}
                    onClearHighlights={ann.clearHighlightsOnly}
                  />
                  <ReadingVocabToolbarButton
                    passageId={passageId}
                    enabled
                    onClick={() => setVocabDrawerOpen(true)}
                  />
                  <Badge variant="neutral">Bản dịch #{detail.revision}</Badge>
                </div>
              </Card>

              {isNeedsRevision && detail.teacherFeedback ? (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-none border border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] p-4 text-sm text-[var(--text-primary)]"
                >
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--semantic-warn)]"
                    aria-hidden="true"
                  />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[var(--semantic-warn)]">
                      Giảng viên yêu cầu dịch lại
                    </p>
                    <p className="text-[var(--text-secondary)]">{detail.teacherFeedback}</p>
                  </div>
                </div>
              ) : null}

              {notice ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 rounded-none border border-[var(--semantic-pass)]/40 bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm font-medium text-[var(--semantic-pass)]"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              ) : null}

              {errorMessage ? (
                <div
                  role="alert"
                  className="rounded-none border border-[var(--semantic-error)]/40 bg-[var(--semantic-error-bg)] px-4 py-3 text-sm text-[var(--semantic-error)]"
                >
                  {errorMessage}
                </div>
              ) : null}

              <ReadingSelectionMenu
                selection={ann.selectionMenu}
                canMarkWord
                onHighlight={ann.applyHighlight}
                onNote={ann.startNoteFromSelection}
                onMarkWord={ann.applyMarkWord}
              />

              <ReadingAnnotationPopover
                popover={ann.activePopover}
                onChangePopover={ann.setActivePopover}
                onSaveNote={ann.saveNote}
                onRemove={ann.removeAnnotation}
              />

              <ReadingVocabWorkspace
                passageId={passageId}
                testId={testId}
                testTitle={detail.testTitle}
                passageTitle={detail.passageTitle}
                enabled
                drawerOpen={vocabDrawerOpen}
                onOpenDrawerChange={setVocabDrawerOpen}
                markRequest={markRequest}
                onMarkRequestHandled={() => setMarkRequest(null)}
                onMarkWordConfirm={ann.confirmMarkedAnnotation}
                onMarkWordRollback={ann.rollbackMarkedAnnotation}
              />

              {useParagraphBilingualMode ? (
                <div className="space-y-4">
                  <div
                    data-reading-passage-id={passageId}
                    ref={passageRef}
                    onMouseUp={ann.captureSelection}
                    onTouchEnd={ann.captureSelection}
                    onClick={ann.handlePassageClick}
                    className="select-text space-y-4"
                  >
                    {resolvedSegments.map((seg, index) => {
                      const segText = getSegmentValue(seg.key, seg.translatedText);
                      const dailyRetry = detail.isRetranslationGoal && Number(searchParams?.get("paragraph")) === index + 1 &&
                        (!seg.submittedAt || getZonedDateParts(Date.parse(seg.submittedAt)).dateKey !== todayVn);
                      const segFrozen = !dailyRetry && !isNeedsRevision && seg.status === "SUBMITTED";
                      const segSampleUnlocked = Boolean(
                        seg.sampleHtml &&
                          (seg.status === "SUBMITTED" ||
                            Boolean(seg.submittedAt) ||
                            isFullSampleUnlocked),
                      );
                      const isSegSubmitting =
                        submitMutation.isPending && submittingSegmentKey === seg.key;

                      return (
                        <section
                          key={seg.key}
                          ref={(node) => {
                            if (node && Number(searchParams?.get("paragraph")) === index + 1 && !node.dataset.goal) {
                              node.dataset.goal = "today";
                              node.scrollIntoView?.({ block: "center" });
                            }
                          }}
                          aria-label={`Đoạn ${seg.key}`}
                          className="border border-[var(--border-subtle)] bg-[var(--surface-card)] data-[goal=today]:border-[var(--accent-primary)]"
                        >
                          <div
                            data-ielts-ignore-selection="true"
                            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-page)] px-4 py-2.5"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className="inline-flex h-6 w-6 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-muted)] text-xs font-bold text-[var(--semantic-info)]"
                              >
                                {seg.key}
                              </span>
                              <span className="text-xs font-semibold text-[var(--text-primary)]">
                                Đoạn {seg.key}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {seg.submittedAt ? (
                                <span className="text-[11px] text-[var(--text-muted)]">
                                  Đã nộp: {formatVnDateTime(seg.submittedAt)}
                                </span>
                              ) : null}
                              <Badge variant={seg.status === "SUBMITTED" ? "success" : "neutral"}>
                                {seg.status === "SUBMITTED" ? "Đã nộp" : "Bản nháp"}
                              </Badge>
                            </div>
                          </div>

                          <div className="grid gap-4 p-4 lg:grid-cols-2">
                            <div className="space-y-1.5">
                              <p
                                data-ielts-ignore-selection="true"
                                className="text-xs font-semibold text-[var(--text-muted)] uppercase"
                              >
                                Đoạn gốc
                              </p>
                              <SafeHtml
                                html={seg.sourceHtml}
                                lang="en"
                                preset="richText"
                                className="font-reading reading-measure text-sm leading-relaxed text-[var(--text-primary)]"
                              />
                            </div>

                            <div data-ielts-ignore-selection="true" className="space-y-2.5">
                              <label
                                htmlFor={`translation-seg-${seg.key}`}
                                className="block text-xs font-semibold text-[var(--text-muted)] uppercase"
                              >
                                Bản dịch đoạn {seg.key}
                              </label>
                              <textarea
                                id={`translation-seg-${seg.key}`}
                                rows={4}
                                disabled={segFrozen}
                                value={segText}
                                onChange={(e) =>
                                  setSegmentDraftsByKey((prev) => ({
                                    ...prev,
                                    [seg.key]: e.target.value,
                                  }))
                                }
                                placeholder={`Nhập bản dịch tiếng Việt cho đoạn ${seg.key}...`}
                                className="lms-input w-full rounded-none p-3 text-sm leading-relaxed disabled:opacity-75"
                              />

                              {!segFrozen ? (
                                <div className="flex justify-end">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    loading={isSegSubmitting}
                                    disabled={
                                      segText.trim().length === 0 ||
                                      saveDraftMutation.isPending ||
                                      submitMutation.isPending
                                    }
                                    onClick={() => submitMutation.mutate({ segmentKey: seg.key })}
                                  >
                                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                    Nộp đoạn {seg.key}
                                  </Button>
                                </div>
                              ) : null}

                              {segSampleUnlocked && seg.sampleHtml ? (
                                <div className="border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] p-3">
                                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-pass)]">
                                    <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                    Bài dịch mẫu — Đoạn {seg.key}
                                  </p>
                                  <SafeHtml
                                    html={seg.sampleHtml}
                                    preset="richText"
                                    className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)]"
                                  />
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </section>
                      );
                    })}
                  </div>

                  {/* Sticky summary / full submission controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
                    <div className="space-y-0.5 text-xs">
                      <p
                        className={cn(
                          "font-semibold tabular-nums",
                          meetsMinWords
                            ? "text-[var(--semantic-pass)]"
                            : "text-[var(--text-secondary)]",
                        )}
                      >
                        Tổng số từ: {currentWordCount} / {minWords} từ tối thiểu
                      </p>
                      {!isLockedSubmitted && !meetsMinWords ? (
                        <p className="text-[var(--semantic-warn)]">
                          Cần thêm {Math.max(0, minWords - currentWordCount)} từ để nộp toàn bài (hoặc nộp lẻ từng đoạn bên trên).
                        </p>
                      ) : null}
                    </div>

                    {!isLockedSubmitted && !isLocked ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          loading={saveDraftMutation.isPending}
                          disabled={textVi.trim().length < 1 || submitMutation.isPending}
                          onClick={() => saveDraftMutation.mutate()}
                        >
                          <Save className="h-4 w-4" aria-hidden="true" />
                          Lưu nháp
                        </Button>
                        <Button
                          variant="primary"
                          loading={submitMutation.isPending && submittingSegmentKey === null}
                          disabled={!meetsMinWords || saveDraftMutation.isPending}
                          onClick={() => submitMutation.mutate(undefined)}
                          data-testid="translation-submit-btn"
                        >
                          <Send className="h-4 w-4" aria-hidden="true" />
                          Hoàn thành &amp; Xem bài dịch mẫu
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="grid gap-5 lg:grid-cols-2">
                  <Card className="space-y-4 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)] lg:max-h-[75vh] lg:overflow-y-auto">
                    <div
                      data-reading-passage-id={passageId}
                      ref={passageRef}
                      onMouseUp={ann.captureSelection}
                      onTouchEnd={ann.captureSelection}
                      onClick={ann.handlePassageClick}
                      className="select-text"
                    >
                      <SafeHtml
                        html={detail.passageHtml}
                        preset="richText"
                        className="font-reading reading-measure"
                      />
                    </div>
                  </Card>

                  <div className="space-y-4">
                    <Card className="space-y-4 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-bold text-[var(--text-primary)]">
                          Bản dịch tiếng Việt của bạn
                        </h2>
                        <Badge variant={isLockedSubmitted ? "success" : "warning"}>
                          {isLockedSubmitted ? "Đã hoàn thành" : "Đang dịch"}
                        </Badge>
                      </div>

                      <label htmlFor="translation-vi-editor" className="sr-only">
                        Nội dung dịch tiếng Việt
                      </label>
                      <textarea
                        id="translation-vi-editor"
                        rows={12}
                        disabled={isLockedSubmitted}
                        value={textVi}
                        onChange={(e) => setTextVi(e.target.value)}
                        placeholder="Dịch trung thực ý nghĩa học thuật của đoạn văn sang tiếng Việt mạch lạc..."
                        className="lms-input writing-editor w-full rounded-none p-4 disabled:opacity-70"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                        <span
                          className={cn(
                            "tabular-nums",
                            meetsMinWords
                              ? "font-semibold text-[var(--semantic-pass)]"
                              : "font-medium text-[var(--text-secondary)]",
                          )}
                        >
                          Số từ: {currentWordCount} / {minWords} từ tối thiểu
                        </span>
                        {detail.updatedAt ? (
                          <span>
                            Cập nhật lần cuối: {formatVnDateTime(detail.updatedAt)}
                          </span>
                        ) : null}
                      </div>

                      {!isLockedSubmitted && !isLocked ? (
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            variant="secondary"
                            loading={saveDraftMutation.isPending}
                            disabled={textVi.trim().length < 10 || submitMutation.isPending}
                            onClick={() => saveDraftMutation.mutate()}
                          >
                            <Save className="h-4 w-4" aria-hidden="true" />
                            Lưu nháp
                          </Button>
                          <Button
                            variant="primary"
                            loading={submitMutation.isPending}
                            disabled={!meetsMinWords || saveDraftMutation.isPending}
                            onClick={() => submitMutation.mutate(undefined)}
                            data-testid="translation-submit-btn"
                          >
                            <Send className="h-4 w-4" aria-hidden="true" />
                            Hoàn thành &amp; Xem bài dịch mẫu
                          </Button>
                        </div>
                      ) : null}
                    </Card>
                  </div>
                </div>
              )}

              {/* Whole-passage Sample Translation — unlocked IMMEDIATELY upon submit (Rule #3) */}
              {isFullSampleUnlocked ? (
                <Card className="rise-chamfer-8 rounded-none border-[var(--semantic-pass)]/40 bg-[var(--semantic-pass-bg)] p-5">
                  <div className="flex items-center gap-2 text-sm font-bold text-[var(--semantic-pass)]">
                    <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
                    Bài dịch mẫu tham khảo
                  </div>
                  {detail.sampleTranslationHtml && detail.sampleTranslationHtml.trim() ? (
                    /<[a-z][\s\S]*>/i.test(detail.sampleTranslationHtml) ? (
                      <SafeHtml
                        html={detail.sampleTranslationHtml}
                        preset="richText"
                        className="mt-2.5 text-sm leading-7 text-[var(--text-primary)]"
                      />
                    ) : (
                      <p className="mt-2.5 whitespace-pre-wrap text-sm leading-7 text-[var(--text-primary)]">
                        {detail.sampleTranslationHtml}
                      </p>
                    )
                  ) : (
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Giảng viên chưa cập nhật bài dịch mẫu cho Passage này.
                    </p>
                  )}
                </Card>
              ) : (
                <Card className="rounded-none border-[var(--border-subtle)] bg-[var(--surface-page)] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    Bài dịch mẫu mở khóa ngay sau khi bạn nộp đoạn văn hoặc hoàn thành toàn bài (không cần chờ giảng viên chấm).
                  </div>
                </Card>
              )}
            </div>
          ) : null}
        </QueryState>
      )}
    </div>
  );
}
