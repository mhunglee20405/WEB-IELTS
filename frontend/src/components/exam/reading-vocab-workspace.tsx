"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, BookMarked, BookOpen, CheckCircle2, X } from "lucide-react";
import { Card, ConfirmDialog, SafeHtml } from "@/components/ui";
import { vocabularyApi } from "@/lib/api/endpoints/vocabulary";
import { getFriendlyErrorMessage, normalizeApiError } from "@/lib/api/error";
import { vocabKeys } from "@/lib/api/query-keys";
import type {
  PassageVocabItem,
  UserVocabNotebookEntry,
  VocabPartOfSpeech,
  VocabReviewStatus,
} from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";
import {
  ReadingAnnotationPopover,
  ReadingAnnotationToolbarControls,
  ReadingSelectionMenu,
  useReadingPassageAnnotations,
  type MarkWordFromPassagePayload,
} from "./reading-annotations";
import {
  usePassageSelectionCapture,
  type SelectedVocabCandidate,
} from "./vocab/use-passage-selection-capture";
import { VocabPassageDrawer } from "./vocab/vocab-passage-drawer";
import {
  VocabEditModal,
  type VocabEditFormState,
} from "./vocab/vocab-quick-save-modal";

export { usePassageSelectionCapture, type SelectedVocabCandidate };

export interface MarkWordRequest {
  id: number;
  annotationId?: string;
  passageId?: string;
  word: string;
  contextSentence?: string;
}

export interface ReadingVocabWorkspaceProps {
  passageId: string;
  testId?: string;
  testTitle?: string;
  passageTitle?: string;
  initialItems?: PassageVocabItem[];
  enabled: boolean;
  drawerOpen: boolean;
  onOpenDrawerChange: (open: boolean) => void;
  markRequest?: MarkWordRequest | null;
  onMarkRequestHandled?: () => void;
  /** Called when saving a marked word succeeds (2xx or 409) to finalize optimistic mark (R11) */
  onMarkWordConfirm?: (annotationId: string, passageId: string) => void;
  /** Called if saving a marked word fails so the passage DOM mark is rolled back (M7 & R11) */
  onMarkWordRollback?: (annotationId: string, passageId: string) => void;
  selectionCandidate?: SelectedVocabCandidate | null;
  onClearSelection?: () => void;
}

const DRAWER_NOTEBOOK_LIMIT = 100;

export function ReadingVocabToolbarButton({
  passageId,
  enabled,
  initialItems,
  onClick,
}: {
  passageId: string;
  enabled: boolean;
  initialItems?: PassageVocabItem[];
  onClick: () => void;
}) {
  const passageVocabsQuery = useQuery({
    queryKey: vocabKeys.studentPassage(passageId),
    queryFn: () => vocabularyApi.getPassageVocabs(passageId),
    enabled: enabled && Boolean(passageId),
  });

  const savedNotebookQuery = useQuery({
    queryKey: vocabKeys.notebookList(
      undefined,
      passageId,
      undefined,
      1,
      DRAWER_NOTEBOOK_LIMIT,
    ),
    queryFn: () =>
      vocabularyApi.listNotebook({ passageId, page: 1, limit: DRAWER_NOTEBOOK_LIMIT }),
    enabled: enabled && Boolean(passageId),
  });

  if (!enabled) return null;

  const teacherItems = passageVocabsQuery.data?.items ?? initialItems ?? [];
  const savedItems = savedNotebookQuery.data?.items ?? [];
  const uniqueWords = new Set<string>();
  for (const item of teacherItems) {
    const normalized = item.word.trim().toLowerCase();
    if (normalized) uniqueWords.add(normalized);
  }
  for (const entry of savedItems) {
    const normalized = entry.word.trim().toLowerCase();
    if (normalized) uniqueWords.add(normalized);
  }
  const extraSavedCount = Math.max(
    0,
    (savedNotebookQuery.data?.total ?? savedItems.length) - savedItems.length,
  );
  const badgeCount = uniqueWords.size + extraSavedCount;

  return (
    <button
      type="button"
      data-testid="reading-vocab-drawer-btn"
      onClick={onClick}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800 transition-colors hover:bg-indigo-100"
    >
      <BookMarked className="h-3.5 w-3.5 text-indigo-700" />
      <span>Sổ từ vựng</span>
      <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
        {badgeCount}
      </span>
    </button>
  );
}

export function ReadingVocabWorkspace({
  passageId,
  testId,
  testTitle,
  passageTitle,
  initialItems,
  enabled,
  drawerOpen,
  onOpenDrawerChange,
  markRequest,
  onMarkRequestHandled,
  onMarkWordConfirm,
  onMarkWordRollback,
  onClearSelection,
}: ReadingVocabWorkspaceProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"teacher" | "saved">("teacher");
  const [editingEntry, setEditingEntry] = useState<UserVocabNotebookEntry | null>(null);
  const [editForm, setEditForm] = useState<VocabEditFormState | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<UserVocabNotebookEntry | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );
  const [toast, setToast] = useState<{ type: "success" | "info" | "error"; text: string } | null>(
    null,
  );
  const lastHandledMarkIdRef = useRef<number | null>(null);
  const latestMarkSeqByKeyRef = useRef<Record<string, number>>({});

  const passageVocabsQuery = useQuery({
    queryKey: vocabKeys.studentPassage(passageId),
    queryFn: () => vocabularyApi.getPassageVocabs(passageId),
    enabled: enabled && Boolean(passageId),
  });

  const savedInPassageQuery = useQuery({
    queryKey: vocabKeys.notebookList(
      undefined,
      passageId,
      undefined,
      1,
      DRAWER_NOTEBOOK_LIMIT,
    ),
    queryFn: () =>
      vocabularyApi.listNotebook({ passageId, page: 1, limit: DRAWER_NOTEBOOK_LIMIT }),
    enabled: enabled && Boolean(passageId),
  });

  const invalidateVocabQueries = useCallback(
    (targetPassageId = passageId) => {
      void queryClient.invalidateQueries({ queryKey: vocabKeys.notebookRoot });
      void queryClient.invalidateQueries({
        queryKey: vocabKeys.studentPassage(targetPassageId),
      });
    },
    [passageId, queryClient],
  );

  const teacherVocabs = useMemo(
    () => passageVocabsQuery.data?.items ?? initialItems ?? [],
    [initialItems, passageVocabsQuery.data?.items],
  );
  const savedEntries = useMemo(
    () => savedInPassageQuery.data?.items ?? [],
    [savedInPassageQuery.data?.items],
  );
  const resolvedPassageTitle =
    passageTitle ?? passageVocabsQuery.data?.passageTitle ?? "Bài đọc IELTS Reading";
  const resolvedTestTitle = testTitle ?? passageVocabsQuery.data?.testTitle;
  const resolvedTestId = testId ?? passageVocabsQuery.data?.testId;

  const savedNormalizedSet = useMemo(
    () => new Set(savedEntries.map((e) => e.word.trim().toLowerCase())),
    [savedEntries],
  );

  const saveOneMutation = useMutation({
    mutationFn: (payload: {
      requestSeq?: number;
      wordKey?: string;
      targetPassageId: string;
      annotationId?: string;
      word: string;
      partOfSpeech: VocabPartOfSpeech;
      ipa?: string;
      meaningVi?: string;
      contextSentence?: string;
      personalNote?: string;
      paraphraseNote?: string;
      sourcePassageVocabId?: string;
    }) => {
      return vocabularyApi.createNotebookEntry({
        passageId: payload.targetPassageId,
        testId: resolvedTestId,
        sourcePassageTitle: resolvedPassageTitle,
        sourceTestTitle: resolvedTestTitle,
        word: payload.word,
        partOfSpeech: payload.partOfSpeech,
        ipa: payload.ipa,
        meaningVi: payload.meaningVi,
        contextSentence: payload.contextSentence,
        personalNote: payload.personalNote,
        paraphraseNote: payload.paraphraseNote,
        sourcePassageVocabId: payload.sourcePassageVocabId,
      });
    },
    onSuccess: (created, variables) => {
      if (variables.annotationId) {
        onMarkWordConfirm?.(variables.annotationId, variables.targetPassageId);
      }
      invalidateVocabQueries(variables.targetPassageId);
      const isSuperseded =
        variables.wordKey !== undefined &&
        variables.requestSeq !== undefined &&
        (latestMarkSeqByKeyRef.current[variables.wordKey] ?? 0) > variables.requestSeq;
      if (!isSuperseded) {
        const msg = `Đã đánh dấu "${created.word}" vào Sổ từ vựng.`;
        setFeedback({ type: "success", text: msg });
        setToast({ type: "success", text: msg });
      }
      onClearSelection?.();
    },
    onError: (err, variables) => {
      const normalized = normalizeApiError(err);
      const isSuperseded =
        variables.wordKey !== undefined &&
        variables.requestSeq !== undefined &&
        (latestMarkSeqByKeyRef.current[variables.wordKey] ?? 0) > variables.requestSeq;
      if (normalized.statusCode === 409) {
        // M7 & R11: Confirm mark and refresh cache on 409 so already-saved entry appears in Drawer immediately
        if (variables.annotationId) {
          onMarkWordConfirm?.(variables.annotationId, variables.targetPassageId);
        }
        invalidateVocabQueries(variables.targetPassageId);
        if (!isSuperseded) {
          const msg = `Từ "${variables.word}" đã có trong Sổ từ vựng bài này.`;
          setFeedback({ type: "success", text: msg });
          setToast({ type: "info", text: msg });
        }
        return;
      }
      // M7 & R11: Roll back ONLY this specific annotationId (never rolls back a newer annotationId!)
      if (variables.annotationId) {
        onMarkWordRollback?.(variables.annotationId, variables.targetPassageId);
      }
      if (!isSuperseded) {
        const friendly = getFriendlyErrorMessage(err);
        setFeedback({ type: "error", text: friendly });
        setToast({ type: "error", text: friendly });
      }
    },
  });

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const mutateSaveOne = saveOneMutation.mutate;

  useEffect(() => {
    if (!enabled || !markRequest) return;
    if (lastHandledMarkIdRef.current === markRequest.id) return;
    lastHandledMarkIdRef.current = markRequest.id;

    const targetPassageId = markRequest.passageId || passageId;
    const cleanWord = markRequest.word.trim().replace(/\s+/g, " ");
    if (!cleanWord) {
      if (markRequest.annotationId) {
        onMarkWordRollback?.(markRequest.annotationId, targetPassageId);
      }
      onMarkRequestHandled?.();
      return;
    }

    const normalizedWord = cleanWord.toLowerCase();
    const wordKey = `${targetPassageId}:${normalizedWord}`;
    const nextSeq = (latestMarkSeqByKeyRef.current[wordKey] ?? 0) + 1;
    latestMarkSeqByKeyRef.current[wordKey] = nextSeq;

    const matchedTeacherVocab =
      targetPassageId === passageId
        ? teacherVocabs.find((v) => v.word.trim().toLowerCase() === normalizedWord)
        : undefined;

    if (matchedTeacherVocab) {
      mutateSaveOne({
        requestSeq: nextSeq,
        wordKey,
        targetPassageId,
        annotationId: markRequest.annotationId,
        word: matchedTeacherVocab.word,
        partOfSpeech: matchedTeacherVocab.partOfSpeech,
        ipa: matchedTeacherVocab.ipa,
        meaningVi: matchedTeacherVocab.meaningVi,
        contextSentence: markRequest.contextSentence || matchedTeacherVocab.contextSentence,
        paraphraseNote: matchedTeacherVocab.paraphraseNote,
        sourcePassageVocabId: matchedTeacherVocab.id,
      });
    } else {
      mutateSaveOne({
        requestSeq: nextSeq,
        wordKey,
        targetPassageId,
        annotationId: markRequest.annotationId,
        word: cleanWord,
        partOfSpeech: cleanWord.includes(" ") ? "phrase" : "n",
        meaningVi: "",
        contextSentence: markRequest.contextSentence?.trim() || undefined,
      });
    }
    onMarkRequestHandled?.();
  }, [
    enabled,
    markRequest,
    mutateSaveOne,
    onMarkRequestHandled,
    onMarkWordRollback,
    passageId,
    teacherVocabs,
  ]);

  const bulkSaveMutation = useMutation({
    mutationFn: () =>
      vocabularyApi.bulkSaveFromPassage({
        passageId,
        testId: resolvedTestId,
        sourcePassageTitle: resolvedPassageTitle,
        sourceTestTitle: resolvedTestTitle,
      }),
    onSuccess: (res) => {
      invalidateVocabQueries();
      setFeedback({
        type: "success",
        text:
          res.savedCount > 0
            ? `Đã lưu ${res.savedCount} từ mới${res.skippedCount > 0 ? ` (bỏ qua ${res.skippedCount} từ đã có)` : ""}.`
            : "Tất cả từ vựng trọng tâm bài này đã có trong sổ của bạn.",
      });
    },
    onError: (err) => {
      setFeedback({ type: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: VocabReviewStatus }) =>
      vocabularyApi.updateNotebookStatus(id, nextStatus),
    onSuccess: () => invalidateVocabQueries(),
    onError: (err) => setFeedback({ type: "error", text: getFriendlyErrorMessage(err) }),
  });

  const updateEntryMutation = useMutation({
    mutationFn: () => {
      if (!editingEntry || !editForm) {
        throw new Error("Thiếu dữ liệu chỉnh sửa.");
      }
      // H7: Do NOT send `word` — marked word is immutable!
      return vocabularyApi.updateNotebookEntry(editingEntry.id, {
        partOfSpeech: editForm.partOfSpeech,
        meaningVi: editForm.meaningVi.trim(),
        contextSentence: editForm.contextSentence.trim(),
        personalNote: editForm.personalNote.trim(),
        status: editForm.status,
      });
    },
    onSuccess: () => {
      invalidateVocabQueries();
      setEditingEntry(null);
      setEditForm(null);
      setFeedback({ type: "success", text: "Đã cập nhật từ vựng trong sổ tay." });
    },
    onError: (err) => setFeedback({ type: "error", text: getFriendlyErrorMessage(err) }),
  });

  const deleteEntryMutation = useMutation({
    mutationFn: (id: string) => vocabularyApi.deleteNotebookEntry(id),
    onSuccess: () => {
      invalidateVocabQueries();
      setDeletingEntry(null);
      setFeedback({ type: "success", text: "Đã xóa từ khỏi sổ tay." });
    },
    onError: (err) => setFeedback({ type: "error", text: getFriendlyErrorMessage(err) }),
  });

  if (!enabled) return null;

  const handleSaveTeacherVocab = (item: PassageVocabItem) => {
    setFeedback(null);
    saveOneMutation.mutate({
      targetPassageId: passageId,
      word: item.word,
      partOfSpeech: item.partOfSpeech,
      ipa: item.ipa,
      meaningVi: item.meaningVi,
      contextSentence: item.contextSentence,
      paraphraseNote: item.paraphraseNote,
      sourcePassageVocabId: item.id,
    });
  };

  const unsavedTeacherCount = teacherVocabs.filter(
    (v) => !savedNormalizedSet.has(v.word.trim().toLowerCase()),
  ).length;

  return (
    <>
      {toast && !drawerOpen && (
        <div
          role={toast.type === "error" ? "alert" : "status"}
          data-testid="vocab-mark-toast"
          className={cn(
            "fixed right-5 bottom-5 z-[92] flex max-w-sm items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-xl",
            toast.type === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-indigo-200 bg-slate-900 text-white",
          )}
        >
          {toast.type === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          <span className="flex-1">{toast.text}</span>
          {toast.type !== "error" && (
            <button
              type="button"
              onClick={() => {
                setToast(null);
                setActiveTab("saved");
                onOpenDrawerChange(true);
              }}
              className="shrink-0 rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
            >
              Xem sổ từ
            </button>
          )}
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setToast(null)}
            className="rounded p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <VocabPassageDrawer
        open={drawerOpen}
        passageTitle={resolvedPassageTitle}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        teacherVocabs={teacherVocabs}
        savedEntries={savedEntries}
        savedNormalizedSet={savedNormalizedSet}
        unsavedTeacherCount={unsavedTeacherCount}
        isLoadingTeacher={passageVocabsQuery.isLoading}
        isLoadingSaved={savedInPassageQuery.isLoading}
        isSavingOne={saveOneMutation.isPending}
        isBulkSaving={bulkSaveMutation.isPending}
        feedback={feedback}
        onDismissFeedback={() => setFeedback(null)}
        onClose={() => onOpenDrawerChange(false)}
        onBulkSave={() => bulkSaveMutation.mutate()}
        onSaveTeacherItem={handleSaveTeacherVocab}
        onToggleStatus={(id, nextStatus) =>
          toggleStatusMutation.mutate({ id, nextStatus })
        }
        onEditEntry={(entry) => {
          setEditingEntry(entry);
          setEditForm({
            word: entry.word,
            partOfSpeech: entry.partOfSpeech,
            meaningVi: entry.meaningVi,
            contextSentence: entry.contextSentence ?? "",
            personalNote: entry.personalNote ?? "",
            status: entry.status,
          });
        }}
        onDeleteEntry={(entry) => setDeletingEntry(entry)}
      />

      <VocabEditModal
        open={Boolean(editingEntry && editForm)}
        form={editForm}
        setForm={setEditForm}
        isSaving={updateEntryMutation.isPending}
        onClose={() => {
          setEditingEntry(null);
          setEditForm(null);
        }}
        onSubmit={() => updateEntryMutation.mutate()}
      />

      <ConfirmDialog
        open={Boolean(deletingEntry)}
        title={`Xóa từ "${deletingEntry?.word ?? ""}"?`}
        description="Từ vựng này sẽ bị xóa khỏi Sổ tay từ vựng cá nhân của bạn."
        confirmLabel="Xóa từ vựng"
        cancelLabel="Hủy"
        variant="danger"
        isSubmitting={deleteEntryMutation.isPending}
        onConfirm={() => {
          if (deletingEntry) deleteEntryMutation.mutate(deletingEntry.id);
        }}
        onClose={() => setDeletingEntry(null)}
      />
    </>
  );
}

export interface ContextualPassageItem {
  passageId: string;
  partNumber: number;
  title: string;
  passageTitle?: string;
  passageHtml: string;
  passageVocabs?: PassageVocabItem[];
}

export interface ContextualPassageReaderProps {
  passages: ContextualPassageItem[];
  testId?: string;
  testTitle?: string;
  enableVocab: boolean;
  selectedPassageId?: string;
  onSelectPassageId?: (passageId: string) => void;
  drawerOpen?: boolean;
  onOpenDrawerChange?: (open: boolean) => void;
  showHeader?: boolean;
  headerTitle?: string;
  headerSubtitle?: string;
  passageContainerClassName?: string;
}

/**
 * Shared contextual Reading passage reader with IELTS CBT selection menu
 * (Highlight -> Note -> Đánh dấu từ) and Slide-over Vocabulary Notebook Drawer.
 * Keeps all passages mounted (hidden/block) so DOM highlights & notes persist across switches (M5).
 */
export function ContextualPassageReader({
  passages,
  testId,
  testTitle,
  enableVocab,
  selectedPassageId: controlledPassageId,
  onSelectPassageId,
  drawerOpen: controlledDrawerOpen,
  onOpenDrawerChange,
  showHeader = false,
  headerTitle = "Đọc lại bài & Sổ tay từ vựng theo ngữ cảnh",
  headerSubtitle = "Bôi đen văn bản để Highlight, tạo Note ghi chú hoặc Đánh dấu từ trực tiếp vào Sổ từ vựng.",
  passageContainerClassName,
}: ContextualPassageReaderProps) {
  const [internalPassageId, setInternalPassageId] = useState<string>(
    passages[0]?.passageId ?? "",
  );
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);
  const [markRequest, setMarkRequest] = useState<MarkWordRequest | null>(null);

  const effectivePassageId =
    controlledPassageId ??
    (passages.some((p) => p.passageId === internalPassageId)
      ? internalPassageId
      : (passages[0]?.passageId ?? ""));
  const setEffectivePassageId = onSelectPassageId ?? setInternalPassageId;

  const isDrawerOpen = controlledDrawerOpen ?? internalDrawerOpen;
  const setIsDrawerOpen = onOpenDrawerChange ?? setInternalDrawerOpen;

  const activePassage =
    passages.find((p) => p.passageId === effectivePassageId) ?? passages[0];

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
    passageId: activePassage?.passageId ?? "",
    enabled: Boolean(activePassage?.passageId),
    onMarkWord: enableVocab ? handleMarkWord : undefined,
  });

  if (!activePassage) {
    return null;
  }

  const passageSelector =
    passages.length > 1 ? (
      <div className="flex flex-wrap gap-2">
        {passages.map((p) => (
          <button
            key={p.passageId}
            type="button"
            onClick={() => {
              setEffectivePassageId(p.passageId);
              ann.clearSelectionMenu();
              ann.setActivePopover(null);
            }}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              p.passageId === activePassage.passageId
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            Passage {p.partNumber}
          </button>
        ))}
      </div>
    ) : null;

  const body = (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {passageSelector ?? <div />}
        <ReadingAnnotationToolbarControls
          notes={ann.notes}
          highlightCount={ann.highlightCount}
          onOpenNote={ann.openNoteEditorById}
          onRemoveNote={ann.removeAnnotation}
          onClearHighlights={ann.clearHighlightsOnly}
        />
      </div>

      <div ref={passageRef} className={cn("select-text", passageContainerClassName)}>
        {passages.map((p) => {
          const isCurrent = p.passageId === activePassage.passageId;
          return (
            <div
              key={p.passageId}
              data-reading-passage-id={p.passageId}
              onMouseUp={ann.captureSelection}
              onTouchEnd={ann.captureSelection}
              onClick={ann.handlePassageClick}
              className={isCurrent ? "block" : "hidden"}
            >
              {passages.length > 1 && (
                <p className="mb-2 text-sm font-bold text-slate-900">
                  {p.passageTitle ?? p.title}
                </p>
              )}
              <SafeHtml
                html={p.passageHtml || "<p>Không có nội dung bài đọc.</p>"}
                lang="en"
                preset="richText"
              />
            </div>
          );
        })}
      </div>

      <ReadingSelectionMenu
        selection={ann.selectionMenu}
        canMarkWord={enableVocab}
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
        passageId={activePassage.passageId}
        testId={testId}
        testTitle={testTitle}
        passageTitle={activePassage.passageTitle ?? activePassage.title}
        initialItems={activePassage.passageVocabs}
        enabled={enableVocab}
        drawerOpen={isDrawerOpen}
        onOpenDrawerChange={setIsDrawerOpen}
        markRequest={markRequest}
        onMarkRequestHandled={() => setMarkRequest(null)}
        onMarkWordConfirm={ann.confirmMarkedAnnotation}
        onMarkWordRollback={ann.rollbackMarkedAnnotation}
      />
    </>
  );

  if (!showHeader) {
    return body;
  }

  return (
    <Card className="space-y-4 border-indigo-200 bg-indigo-50/20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-indigo-700" />
            <h2 className="text-base font-bold text-slate-900">{headerTitle}</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-600">{headerSubtitle}</p>
        </div>
        <ReadingVocabToolbarButton
          passageId={activePassage.passageId}
          enabled={enableVocab}
          initialItems={activePassage.passageVocabs}
          onClick={() => setIsDrawerOpen(true)}
        />
      </div>
      {body}
    </Card>
  );
}
