"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  CheckCircle2,
  Lock,
  MessageSquareText,
  Save,
  Send,
} from "lucide-react";
import Link from "next/link";
import * as NextNavigation from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import {
  ContextualPassageReader,
  ReadingVocabToolbarButton,
} from "@/components/exam/reading-vocab-workspace";
import { ReadingSplitWorkspace } from "@/components/student/reading-split-workspace";
import {
  Button,
  ConfirmDialog,
  PageHeader,
  QueryState,
  SafeHtml,
  StatusBadge,
} from "@/components/ui";
import { studentAssignmentsApi } from "@/lib/api/endpoints";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";
import { studentKeys } from "@/lib/api/query-keys";
import { tokenStore } from "@/lib/api/token-store";
import type { TranslationWorkspace } from "@/lib/api/types";
import { countWords } from "@/lib/exam/question-meta";
import { buildClientTranslationSegments } from "@/lib/exam/translation-segments";
import { formatVnDateTime } from "@/lib/time/vn-time";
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

function MultiPassageRedirectNotice({
  resolvedTestId,
  primaryPassageId,
  studentAssignmentId,
  passages,
}: {
  resolvedTestId: string;
  primaryPassageId: string | undefined;
  studentAssignmentId: string;
  passages: NonNullable<TranslationWorkspace["passages"]>;
}) {
  const readRouter = "useRouter" in NextNavigation ? NextNavigation.useRouter : null;
  const router = readRouter ? readRouter() : null;

  useEffect(() => {
    if (primaryPassageId && router) {
      router.replace(
        `/student/reading/${encodeURIComponent(resolvedTestId)}/translate/${encodeURIComponent(primaryPassageId)}?studentAssignmentId=${encodeURIComponent(studentAssignmentId)}`,
      );
    }
  }, [primaryPassageId, resolvedTestId, router, studentAssignmentId]);

  return (
    <div className="lms-card space-y-4 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
      <div className="space-y-1">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          Chọn Passage cần dịch trong bài tập này
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Bài tập Reading gồm {passages.length} Passage độc lập. Đang chuyển tới không gian dịch theo từng Passage...
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        {passages.map((p, idx) => (
          <Link
            key={p.passageId}
            href={`/student/reading/${encodeURIComponent(resolvedTestId)}/translate/${encodeURIComponent(p.passageId)}?studentAssignmentId=${encodeURIComponent(studentAssignmentId)}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-none border border-[var(--border-input)] bg-[var(--surface-muted)] px-4 py-2 text-xs font-semibold text-[var(--semantic-info)] hover:border-[var(--brand-primary)]"
          >
            <span>
              Dịch Passage {p.partNumber ?? idx + 1}: {p.passageTitle ?? p.title}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

interface TranslationEditorProps {
  workspace: TranslationWorkspace;
  studentAssignmentId: string;
  fallbackPassageId?: string;
  fallbackTestId?: string;
}

function TranslationEditor({
  workspace,
  studentAssignmentId,
  fallbackPassageId,
  fallbackTestId,
}: TranslationEditorProps) {
  const queryClient = useQueryClient();
  const currentUserId = resolveCurrentUserId(useAuth);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);
  const [selectedPassageId, setSelectedPassageId] = useState<string>(
    workspace.passageId ?? "",
  );
  const [feedbackBanner, setFeedbackBanner] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const isNeedsRevision =
    workspace.status === "needs_revision" || workspace.verdict === "NEEDS_REVISION";
  const isFrozen =
    !isNeedsRevision &&
    (workspace.status === "submitted" ||
      workspace.status === "approved" ||
      workspace.status === "reviewed");

  const resolvedTestId = workspace.testId ?? workspace.examTestId ?? fallbackTestId;
  const resolvedPassageId =
    workspace.passageId ?? fallbackPassageId ?? studentAssignmentId;
  const passages =
    workspace.passages && workspace.passages.length > 0
      ? workspace.passages
      : [
          {
            passageId: resolvedPassageId,
            partNumber: 1,
            title: workspace.passageTitle,
            passageTitle: workspace.passageTitle,
            passageHtml: workspace.passageHtml,
            passageVocabs: workspace.passageVocabs ?? [],
          },
        ];
  const activePassage =
    passages.find((p) => p.passageId === selectedPassageId) ?? passages[0];

  const isMultiPassageV2 = Boolean(resolvedTestId && passages.length > 1);
  const primaryV2PassageId = activePassage?.passageId ?? passages[0]?.passageId;

  const localDraftKey = `ielts-assignment-translation-draft:${currentUserId}:${studentAssignmentId}:${activePassage?.passageId ?? resolvedPassageId}`;

  const [draftsByKey, setDraftsByKey] = useState<Record<string, string>>(() => {
    if (typeof window === "undefined" || isFrozen) return {};
    try {
      const cached = window.localStorage.getItem(localDraftKey);
      return cached !== null ? { [localDraftKey]: cached } : {};
    } catch {
      return {};
    }
  });
  const [savedBaselineByKey, setSavedBaselineByKey] = useState<Record<string, string>>({});

  const baselineText = savedBaselineByKey[localDraftKey] ?? workspace.draftText ?? "";
  const storedLocalText = (() => {
    if (Object.prototype.hasOwnProperty.call(draftsByKey, localDraftKey)) {
      return draftsByKey[localDraftKey];
    }
    if (typeof window === "undefined" || isFrozen) return undefined;
    try {
      const cached = window.localStorage.getItem(localDraftKey);
      return cached !== null ? cached : undefined;
    } catch {
      return undefined;
    }
  })();

  const text = isFrozen ? (workspace.draftText ?? "") : (storedLocalText ?? baselineText);

  const handleTextChange = (next: string) => {
    setDraftsByKey((prev) => ({ ...prev, [localDraftKey]: next }));
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(localDraftKey, next);
      } catch {
        // Ignore localStorage quota issues
      }
    }
  };

  const clearLocalDraft = (savedValue: string) => {
    setSavedBaselineByKey((prev) => ({ ...prev, [localDraftKey]: savedValue }));
    setDraftsByKey((prev) => {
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

  const hasUnsavedChanges = !isFrozen && text !== baselineText;

  useEffect(() => {
    if (!hasUnsavedChanges || typeof window === "undefined") return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const saveDraftMutation = useMutation({
    mutationFn: () =>
      studentAssignmentsApi.saveTranslationDraft(studentAssignmentId, {
        translatedText: text,
      }),
    onSuccess: async () => {
      clearLocalDraft(text);
      setFeedbackBanner({
        kind: "success",
        message: "Đã lưu bản nháp dịch thuật thành công.",
      });
      await queryClient.invalidateQueries({
        queryKey: studentKeys.assignmentTranslation(studentAssignmentId),
      });
    },
    onError: (err) => {
      setFeedbackBanner({
        kind: "error",
        message: getFriendlyErrorMessage(err),
      });
    },
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      studentAssignmentsApi.submitTranslation(studentAssignmentId, {
        translatedText: text.trim(),
      }),
    onSuccess: async () => {
      clearLocalDraft(text.trim());
      setConfirmOpen(false);
      setFeedbackBanner({
        kind: "success",
        message: "Đã hoàn thành bài dịch! Bài dịch mẫu tham khảo đã mở khóa ngay bên dưới.",
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: studentKeys.assignmentTranslation(studentAssignmentId),
        }),
        queryClient.invalidateQueries({
          queryKey: ["student", "assignments"],
        }),
      ]);
    },
    onError: (err) => {
      setConfirmOpen(false);
      setFeedbackBanner({
        kind: "error",
        message: getFriendlyErrorMessage(err),
      });
    },
  });

  const minWords =
    typeof workspace.minTranslationWords === "number" && workspace.minTranslationWords >= 1
      ? workspace.minTranslationWords
      : 30;
  const wordCount = countWords(text);
  const canSubmit = wordCount >= minWords && !isFrozen;

  const isSampleUnlocked =
    workspace.sampleTranslationUnlocked ||
    workspace.status === "submitted" ||
    workspace.status === "reviewed" ||
    workspace.status === "approved" ||
    isNeedsRevision;

  const bilingualSegments = useMemo(
    () =>
      buildClientTranslationSegments({
        passageHtml: activePassage?.passageHtml ?? workspace.passageHtml,
        translatedText: text,
        sampleTranslationHtml: isSampleUnlocked ? workspace.sampleTranslationHtml ?? null : null,
        serverSegments: workspace.segments,
        isCompleted: isSampleUnlocked,
      }),
    [activePassage?.passageHtml, workspace.passageHtml, workspace.sampleTranslationHtml, workspace.segments, text, isSampleUnlocked],
  );

  const editorPanel = (
    <div className="space-y-4">
      <div className="lms-card space-y-3 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              Trạng thái bài dịch:
            </span>
            <StatusBadge status={workspace.status} />
          </div>
          {workspace.submittedAt ? (
            <span className="text-xs text-[var(--text-muted)]">
              Đã nộp lúc: {formatVnDateTime(workspace.submittedAt)}
            </span>
          ) : null}
        </div>

        {isFrozen ? (
          <div className="flex items-start gap-2 rounded-none border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] p-3 text-xs text-[var(--text-primary)]">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-pass)]"
              aria-hidden={true}
            />
            <p>
              {workspace.status === "approved" || workspace.status === "reviewed"
                ? "Bản dịch đã được giảng viên chấm Đạt."
                : "Bản dịch đã được hoàn thành. Bài dịch mẫu tham khảo đã mở khóa ngay bên dưới."}
            </p>
          </div>
        ) : null}

        {isNeedsRevision ? (
          <div className="flex items-start gap-2 rounded-none border border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] p-3 text-xs text-[var(--text-primary)]">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-warn)]"
              aria-hidden={true}
            />
            <p>Giảng viên yêu cầu bạn chỉnh sửa và nộp lại bản dịch.</p>
          </div>
        ) : null}

        {workspace.teacherFeedback ? (
          <div className="space-y-1 rounded-none border border-[var(--semantic-info)]/30 bg-[var(--semantic-info-bg)] p-3 text-sm text-[var(--text-primary)]">
            <p className="flex items-center gap-1.5 font-semibold text-[var(--semantic-info)]">
              <MessageSquareText className="h-4 w-4" aria-hidden={true} />
              Nhận xét của giảng viên
              {workspace.reviewedAt ? (
                <span className="text-xs font-normal text-[var(--text-muted)]">
                  ({formatVnDateTime(workspace.reviewedAt)})
                </span>
              ) : null}
            </p>
            <p className="text-[var(--text-secondary)]">{workspace.teacherFeedback}</p>
          </div>
        ) : null}
      </div>

      {feedbackBanner ? (
        <div
          role={feedbackBanner.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center gap-2 rounded-none border p-3 text-sm",
            feedbackBanner.kind === "success"
              ? "border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]"
              : "border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
          )}
        >
          {feedbackBanner.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          ) : null}
          <span>{feedbackBanner.message}</span>
        </div>
      ) : null}

      <div className="lms-card space-y-2.5 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="translation-draft-textarea"
            className="text-sm font-semibold text-[var(--text-primary)]"
          >
            Bản dịch tiếng Việt của bạn
          </label>
          <span className="text-xs font-medium tabular-nums text-[var(--text-secondary)]">
            {wordCount} / {minWords} từ tối thiểu
          </span>
        </div>
        <p id="translation-draft-hint" className="text-xs text-[var(--text-muted)]">
          Dịch sát nghĩa học thuật toàn bộ đoạn văn bên trái. Cần tối thiểu {minWords} từ để hoàn thành và mở bài dịch mẫu ngay.
        </p>
        <textarea
          id="translation-draft-textarea"
          rows={12}
          readOnly={isFrozen}
          aria-describedby="translation-draft-hint"
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          placeholder="Nhập bản dịch tiếng Việt tương ứng với từng đoạn văn..."
          className="lms-input min-h-[260px] resize-y rounded-none"
        />

        {!isFrozen ? (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={saveDraftMutation.isPending || submitMutation.isPending}
              onClick={() => saveDraftMutation.mutate()}
            >
              <Save className="h-4 w-4" aria-hidden={true} />
              {saveDraftMutation.isPending ? "Đang lưu nháp..." : "Lưu bản nháp"}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!canSubmit || submitMutation.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              Nộp bản dịch
            </Button>
          </div>
        ) : null}
      </div>

      {isSampleUnlocked ? (
        <div className="lms-card space-y-3 rounded-none border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)]">
          <div className="flex items-center gap-2">
            <BookOpenCheck
              className="h-4 w-4 shrink-0 text-[var(--semantic-pass)]"
              aria-hidden={true}
            />
            <h3 className="text-sm font-bold text-[var(--semantic-pass)]">
              Bài dịch mẫu tham khảo (Đối chiếu A–B–C)
            </h3>
          </div>
          {bilingualSegments.some((s) => s.sampleHtml) ? (
            <div className="space-y-2">
              {bilingualSegments.map((seg) =>
                seg.sampleHtml ? (
                  <div
                    key={seg.key}
                    className="border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3"
                  >
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-muted)] text-xs font-bold text-[var(--semantic-info)]">
                      {seg.key}
                    </span>
                    <SafeHtml
                      html={seg.sampleHtml}
                      className="mt-2 text-sm leading-relaxed text-[var(--text-primary)]"
                    />
                  </div>
                ) : null,
              )}
            </div>
          ) : workspace.sampleTranslationHtml ? (
            <SafeHtml
              html={workspace.sampleTranslationHtml}
              className="border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 text-sm leading-relaxed text-[var(--text-primary)]"
            />
          ) : (
            <p className="text-xs text-[var(--text-secondary)]">
              Bài đọc này hiện chưa có bản dịch mẫu đính kèm từ ngân hàng đề.
            </p>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Xác nhận hoàn thành bản dịch?"
        description="Sau khi nộp, bài dịch mẫu tham khảo sẽ được mở khóa ngay để bạn tự đối chiếu."
        confirmLabel="Hoàn thành bài dịch"
        cancelLabel="Tiếp tục chỉnh sửa"
        lightDismiss={false}
        isSubmitting={submitMutation.isPending}
        onConfirm={() => submitMutation.mutate()}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );

  if (isMultiPassageV2 && resolvedTestId) {
    return (
      <MultiPassageRedirectNotice
        resolvedTestId={resolvedTestId}
        primaryPassageId={primaryV2PassageId}
        studentAssignmentId={studentAssignmentId}
        passages={passages}
      />
    );
  }

  return (
    <ReadingSplitWorkspace
      leftLabel="Bài đọc gốc"
      rightLabel="Bản dịch tiếng Việt"
      leftTitle={workspace.passageTitle}
      leftHeaderActions={
        activePassage ? (
          <ReadingVocabToolbarButton
            passageId={activePassage.passageId}
            enabled
            initialItems={activePassage.passageVocabs}
            onClick={() => setVocabDrawerOpen(true)}
          />
        ) : null
      }
      leftContent={
        <ContextualPassageReader
          passages={passages}
          testId={resolvedTestId}
          testTitle={workspace.passageTitle}
          enableVocab
          selectedPassageId={activePassage?.passageId}
          onSelectPassageId={setSelectedPassageId}
          drawerOpen={vocabDrawerOpen}
          onOpenDrawerChange={setVocabDrawerOpen}
        />
      }
      rightContent={editorPanel}
    />
  );
}

export default function StudentAssignmentTranslationPage() {
  const params = NextNavigation.useParams<{ studentAssignmentId: string }>();
  const studentAssignmentId = params.studentAssignmentId;

  const translationQuery = useQuery({
    queryKey: studentKeys.assignmentTranslation(studentAssignmentId),
    queryFn: () => studentAssignmentsApi.getTranslation(studentAssignmentId),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && (error.statusCode === 403 || error.statusCode === 404)) {
        return false;
      }
      return failureCount < 1;
    },
  });

  const detailQuery = useQuery({
    queryKey: studentKeys.assignmentDetail(studentAssignmentId),
    queryFn: () => studentAssignmentsApi.getDetail(studentAssignmentId),
    enabled: Boolean(
      translationQuery.data &&
        (!translationQuery.data.passageId ||
          (!translationQuery.data.testId &&
            !translationQuery.data.examTestId &&
            (translationQuery.data.passages?.length ?? 0) > 1)),
    ),
  });

  const isLocked =
    translationQuery.isError &&
    translationQuery.error instanceof ApiError &&
    translationQuery.error.statusCode === 403;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Bài dịch"
        title="Reading đối chiếu"
        subtitle="Đọc song song đoạn văn gốc bên trái và hoàn thiện bản dịch tiếng Việt bên phải."
        actions={
          <Link
            href={`/student/assignments/${studentAssignmentId}`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden={true} />
            Quay lại bài tập
          </Link>
        }
      />

      {isLocked ? (
        <section className="lms-card space-y-3 rounded-none border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] text-[var(--text-primary)]">
          <div className="flex items-start gap-3">
            <Lock
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--semantic-warn)]"
              aria-hidden={true}
            />
            <div>
              <h2 className="text-base font-bold">Chưa mở khóa phần dịch đối chiếu</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Bạn cần đạt ngưỡng yêu cầu của bài Reading trước khi mở khóa khu vực dịch bài.
              </p>
            </div>
          </div>
          <div>
            <Link
              href={`/student/assignments/${studentAssignmentId}`}
              className="inline-flex min-h-[44px] items-center rounded-none bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
            >
              Quay lại làm bài Reading
            </Link>
          </div>
        </section>
      ) : (
        <QueryState
          isLoading={translationQuery.isLoading}
          isError={translationQuery.isError}
          error={translationQuery.error}
          onRetry={() => void translationQuery.refetch()}
          loadingLabel="Đang tải không gian dịch thuật..."
        >
          {translationQuery.data ? (
            <TranslationEditor
              key={translationQuery.data.translationId}
              workspace={translationQuery.data}
              studentAssignmentId={studentAssignmentId}
              fallbackPassageId={
                detailQuery.data?.passageId ?? detailQuery.data?.exercise.id
              }
              fallbackTestId={
                detailQuery.data?.testId ?? detailQuery.data?.examTestId
              }
            />
          ) : null}
        </QueryState>
      )}
    </div>
  );
}
