"use client";

import {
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
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import {
  ContextualPassageReader,
  ReadingVocabToolbarButton,
} from "@/components/exam/reading-vocab-workspace";
import { ReadingSplitWorkspace } from "@/components/student/reading-split-workspace";
import {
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
import { formatVnDateTime } from "@/lib/time/vn-time";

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
    <div className="lms-card space-y-4 p-6">
      <div className="space-y-1">
        <h2 className="text-base font-bold text-slate-900">
          Chọn Passage cần dịch trong bài tập này
        </h2>
        <p className="text-sm text-slate-600">
          Bài tập Reading gồm {passages.length} Passage độc lập. Đang chuyển tới không gian dịch theo từng Passage...
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        {passages.map((p, idx) => (
          <Link
            key={p.passageId}
            href={`/student/reading/${encodeURIComponent(resolvedTestId)}/translate/${encodeURIComponent(p.passageId)}?studentAssignmentId=${encodeURIComponent(studentAssignmentId)}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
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

  const isFrozen =
    workspace.status === "submitted" ||
    workspace.status === "approved" ||
    workspace.status === "reviewed";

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
        message: "Đã hoàn thành và lưu bài dịch của bạn.",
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

  const editorPanel = (
    <div className="space-y-4">
      <div className="lms-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-900">Trạng thái bài dịch:</span>
            <StatusBadge status={workspace.status} />
          </div>
          {workspace.submittedAt ? (
            <span className="text-xs text-slate-600">
              Đã nộp lúc: {formatVnDateTime(workspace.submittedAt)}
            </span>
          ) : null}
        </div>

        {isFrozen ? (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden={true} />
            <p>
              {workspace.status === "approved" || workspace.status === "reviewed"
                ? "Bản dịch đã được giảng viên duyệt hoàn tất."
                : "Bản dịch của bạn đã được hoàn thành và khóa chỉnh sửa. Bạn có thể tự đối chiếu trực tiếp với bài dịch mẫu tham khảo bên dưới."}
            </p>
          </div>
        ) : null}

        {workspace.teacherFeedback ? (
          <div className="space-y-1 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
            <p className="flex items-center gap-1.5 font-semibold">
              <MessageSquareText className="h-4 w-4" aria-hidden={true} />
              Nhận xét của giảng viên
              {workspace.reviewedAt ? (
                <span className="text-xs font-normal text-indigo-800">
                  ({formatVnDateTime(workspace.reviewedAt)})
                </span>
              ) : null}
            </p>
            <p>{workspace.teacherFeedback}</p>
          </div>
        ) : null}
      </div>

      {feedbackBanner ? (
        <div
          role={feedbackBanner.kind === "error" ? "alert" : "status"}
          className={
            feedbackBanner.kind === "success"
              ? "flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950"
              : "rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-950"
          }
        >
          {feedbackBanner.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden={true} />
          ) : null}
          <span>{feedbackBanner.message}</span>
        </div>
      ) : null}

      <div className="lms-card space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="translation-draft-textarea"
            className="text-sm font-semibold text-slate-900"
          >
            Bản dịch tiếng Việt của bạn
          </label>
          <span className="text-xs font-medium tabular-nums text-slate-700">
            {wordCount} / {minWords} từ tối thiểu
          </span>
        </div>
        <p id="translation-draft-hint" className="text-xs text-slate-600">
          Dịch sát nghĩa học thuật toàn bộ đoạn văn bên trái. Cần tối thiểu {minWords} từ để hoàn thành bài dịch.
        </p>
        <textarea
          id="translation-draft-textarea"
          rows={12}
          readOnly={isFrozen}
          aria-describedby="translation-draft-hint"
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          placeholder="Nhập bản dịch tiếng Việt tương ứng với từng đoạn văn..."
          className="lms-input min-h-[260px] resize-y"
        />

        {!isFrozen ? (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saveDraftMutation.isPending || submitMutation.isPending}
              onClick={() => saveDraftMutation.mutate()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              <Save className="h-4 w-4" aria-hidden={true} />
              {saveDraftMutation.isPending ? "Đang lưu nháp..." : "Lưu bản nháp"}
            </button>
            <button
              type="button"
              disabled={!canSubmit || submitMutation.isPending}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              Nộp bản dịch
            </button>
          </div>
        ) : null}
      </div>

      {isFrozen && workspace.sampleTranslationUnlocked ? (
        <div className="lms-card space-y-2.5 border-emerald-200 bg-emerald-50/40">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden={true} />
            <h3 className="text-sm font-bold text-emerald-950">
              Bài dịch mẫu tham khảo
            </h3>
          </div>
          {workspace.sampleTranslationHtml ? (
            <SafeHtml
              html={workspace.sampleTranslationHtml}
              className="prose prose-sm max-w-none rounded-lg border border-emerald-200/80 bg-white p-3.5 text-slate-800"
            />
          ) : (
            <p className="text-xs text-slate-600">
              Bài đọc này hiện chưa có bản dịch mẫu đính kèm từ ngân hàng đề.
            </p>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Xác nhận hoàn thành bản dịch?"
        description="Sau khi nộp, bản dịch sẽ được ghi nhận hoàn thành và khóa chỉnh sửa. Bạn có chắc chắn muốn nộp ngay?"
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
        title="Bài dịch Reading đối chiếu"
        subtitle="Đọc song song đoạn văn gốc bên trái và hoàn thiện bản dịch tiếng Việt bên phải."
        actions={
          <Link
            href={`/student/assignments/${studentAssignmentId}`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden={true} />
            Quay lại bài tập
          </Link>
        }
      />

      {isLocked ? (
        <section className="lms-card space-y-3 border-amber-300 bg-amber-50 text-amber-950">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden={true} />
            <div>
              <h2 className="text-base font-bold">Chưa mở khóa phần dịch đối chiếu</h2>
              <p className="text-sm">
                Bạn cần đạt tối thiểu 70% ở phần câu hỏi Reading trước khi mở khóa khu vực dịch
                bài.
              </p>
            </div>
          </div>
          <div>
            <Link
              href={`/student/assignments/${studentAssignmentId}`}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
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

