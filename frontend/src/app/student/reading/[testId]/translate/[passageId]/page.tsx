"use client";

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import * as NextNavigation from "next/navigation";
import { useParams, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpenCheck, CheckCircle2, Lock, Save, Send } from "lucide-react";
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
        <div className="p-6 text-sm text-slate-600" role="status">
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
  const isLockedSubmitted =
    detail?.status === "SUBMITTED" || detail?.status === "REVIEWED";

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

  const textVi = isLockedSubmitted
    ? (detail?.textVi ?? "")
    : (persistedLocalDraft ?? detail?.textVi ?? "");

  const clearLocalDraft = () => {
    setDraftByKey((prev) => {
      const next = { ...prev };
      delete next[localDraftKey];
      return next;
    });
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
    persistedLocalDraft !== undefined &&
    persistedLocalDraft !== (detail?.textVi ?? "");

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
    mutationFn: () =>
      readingTranslationsApi.submit(passageId, {
        testId,
        ...(studentAssignmentId ? { studentAssignmentId } : {}),
        textVi,
        revision: detail?.revision,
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
      void queryClient.invalidateQueries({
        queryKey: examKeys.translationEligibility(testId, studentAssignmentId),
      });
      setErrorMessage(null);
      setNotice("Đã hoàn thành bài dịch! Bài dịch mẫu tham khảo đã được mở khóa bên dưới.");
    },
    onError: (err) => {
      setNotice(null);
      setErrorMessage(getFriendlyErrorMessage(err));
    },
  });

  const is403Locked =
    detailQuery.error instanceof ApiError && detailQuery.error.statusCode === 403;
  const isLocked =
    is403Locked || detail?.status === "LOCKED" || detail?.unlocked === false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/student/practice/${encodeURIComponent(testId)}`}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Quay lại đề Reading
        </Link>
      </div>

      <PageHeader
        title="Không gian dịch bài đọc IELTS Reading"
        subtitle="Hoàn thiện bản dịch tiếng Việt cho các Passage đã đạt yêu cầu."
      />

      {/* Dynamic Multi-Passage Selector from Backend Eligibility */}
      {eligibilityQuery.data && (
        <div
          role="navigation"
          aria-label="Chọn Passage dịch"
          className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3"
        >
          {eligibilityQuery.data.passages.map((p) => {
            const active = p.passageId === passageId;
            return p.eligible ? (
              <Link
                key={p.passageId}
                href={`/student/reading/${encodeURIComponent(testId)}/translate/${encodeURIComponent(p.passageId)}${studentAssignmentId ? `?studentAssignmentId=${encodeURIComponent(studentAssignmentId)}` : ""}`}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100",
                )}
              >
                <span>Passage {p.partNumber}</span>
                <Badge variant={active ? "neutral" : p.status === "REVIEWED" ? "success" : "info"}>
                  {p.status}
                </Badge>
              </Link>
            ) : (
              <span
                key={p.passageId}
                aria-disabled="true"
                title={p.lockReason ?? "Chưa đạt ngưỡng mở khóa dịch"}
                className="inline-flex min-h-10 cursor-not-allowed items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-500"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Passage {p.partNumber} (Khóa)</span>
              </span>
            );
          })}
        </div>
      )}

      {isLocked ? (
        <Card className="border-amber-200 bg-amber-50/50 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center py-6">
            <Lock className="h-9 w-9 text-amber-600" />
            <h2 className="mt-3 text-base font-bold text-slate-900">
              Passage này chưa được mở khóa luyện dịch
            </h2>
            <p className="mt-1.5 text-sm text-slate-700">
              Bạn cần đạt ngưỡng yêu cầu của Passage này hoặc Full Test để mở khóa trình biên tập dịch.
            </p>
            <Link
              href={`/student/practice/${encodeURIComponent(testId)}`}
              className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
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
          {detail && (
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Left: Source Reading Passage */}
              <Card className="space-y-4 lg:max-h-[75vh] lg:overflow-y-auto">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <p className="text-xs font-bold text-blue-700 uppercase">
                      Passage {detail.partNumber} — Văn bản gốc
                    </p>
                    <h2 className="text-base font-bold text-slate-900">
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
                </div>

                <div
                  data-reading-passage-id={passageId}
                  ref={passageRef}
                  onMouseUp={ann.captureSelection}
                  onTouchEnd={ann.captureSelection}
                  onClick={ann.handlePassageClick}
                  className="select-text"
                >
                  {detail.paragraphs && detail.paragraphs.length > 0 ? (
                    <div className="font-reading reading-measure space-y-4">
                      {detail.paragraphs.map((p) => (
                        <div key={p.label} className="flex items-start gap-2.5">
                          <span
                            data-ielts-ignore-selection="true"
                            className="mt-1 inline-flex h-6 min-w-6 shrink-0 select-none items-center justify-center rounded-xs border border-black/10 bg-[#F5F5F5] px-1.5 font-sans text-xs font-bold text-[#0A0A0A] dark:border-white/15 dark:bg-[#1C1C1C] dark:text-white"
                          >
                            {p.label}
                          </span>
                          <p className="flex-1">{p.text}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <SafeHtml
                      html={detail.passageHtml}
                      preset="richText"
                      className="font-reading reading-measure"
                    />
                  )}
                </div>
              </Card>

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

              {/* Right: Vietnamese Editor & Auto-Unlocked Sample Translation */}
              <div className="space-y-4">
                <Card className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      Bản dịch tiếng Việt của bạn
                    </h2>
                    <Badge
                      variant={
                        isLockedSubmitted ? "success" : "warning"
                      }
                    >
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
                    placeholder="Dịch trung thực ý nghĩa học thuật của các đoạn văn sang tiếng Việt mạch lạc..."
                    className="lms-input writing-editor w-full rounded-lg p-4 disabled:opacity-70"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className={meetsMinWords ? "font-semibold text-emerald-700" : "font-medium text-slate-600"}>
                      Số từ: {currentWordCount} / {minWords} từ tối thiểu
                    </span>
                    {detail.updatedAt && (
                      <span>
                        Cập nhật lần cuối:{" "}
                        {new Date(detail.updatedAt).toLocaleString("vi-VN")}
                      </span>
                    )}
                  </div>

                  {!isLockedSubmitted && !meetsMinWords && (
                    <p className="text-xs text-amber-700">
                      * Cần tối thiểu {minWords} từ để nộp bài và mở khóa bài dịch mẫu đối chiếu (còn thiếu {Math.max(0, minWords - currentWordCount)} từ).
                    </p>
                  )}

                  {notice && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{notice}</span>
                    </div>
                  )}

                  {errorMessage && (
                    <div
                      role="alert"
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                    >
                      {errorMessage}
                    </div>
                  )}

                  {!isLockedSubmitted && !isLocked && (
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        variant="secondary"
                        loading={saveDraftMutation.isPending}
                        disabled={textVi.trim().length < 10 || submitMutation.isPending}
                        onClick={() => saveDraftMutation.mutate()}
                      >
                        <Save className="h-4 w-4" />
                        Lưu nháp
                      </Button>
                      <Button
                        variant="primary"
                        loading={submitMutation.isPending}
                        disabled={!meetsMinWords || saveDraftMutation.isPending}
                        onClick={() => submitMutation.mutate()}
                        data-testid="translation-submit-btn"
                      >
                        <Send className="h-4 w-4" />
                        Hoàn thành & Xem bài dịch mẫu
                      </Button>
                    </div>
                  )}
                </Card>

                {isLockedSubmitted ? (
                  <Card className="border-emerald-200 bg-emerald-50/40 dark:border-emerald-800/80 dark:bg-emerald-950/40">
                    <div className="flex items-center gap-2 text-sm font-bold text-emerald-950 dark:text-emerald-200">
                      <BookOpenCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                      Bài dịch mẫu tham khảo
                    </div>
                    {detail.sampleTranslationHtml && detail.sampleTranslationHtml.trim() ? (
                      /<[a-z][\s\S]*>/i.test(detail.sampleTranslationHtml) ? (
                        <SafeHtml
                          html={detail.sampleTranslationHtml}
                          preset="richText"
                          className="mt-2.5 text-sm leading-7 text-slate-800 dark:text-slate-100"
                        />
                      ) : (
                        <p className="mt-2.5 whitespace-pre-wrap text-sm leading-7 text-slate-800 dark:text-slate-100">
                          {detail.sampleTranslationHtml}
                        </p>
                      )
                    ) : (
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                        Giảng viên chưa cập nhật bài dịch mẫu cho Passage này.
                      </p>
                    )}
                  </Card>
                ) : (
                  <Card className="border-slate-200 bg-slate-50/60">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <Lock className="h-3.5 w-3.5 text-slate-500" />
                      Bài dịch mẫu đang bị khóa — hoàn thành tối thiểu {minWords} từ và bấm nộp để xem bài dịch mẫu đối chiếu.
                    </div>
                  </Card>
                )}
              </div>
            </div>
          )}
        </QueryState>
      )}
    </div>
  );
}
