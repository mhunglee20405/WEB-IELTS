"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookMarked, BookOpen } from "lucide-react";
import { Card, ConfirmDialog, SafeHtml } from "@/components/ui";
import { vocabularyApi } from "@/lib/api/endpoints/vocabulary";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { vocabKeys } from "@/lib/api/query-keys";
import type {
  PassageVocabItem,
  UserVocabNotebookEntry,
  VocabPartOfSpeech,
  VocabReviewStatus,
} from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";
import {
  VocabSelectionPopover,
  usePassageSelectionCapture,
  type SelectedVocabCandidate,
} from "./vocab/use-passage-selection-capture";
import { VocabPassageDrawer } from "./vocab/vocab-passage-drawer";
import {
  VocabEditModal,
  VocabQuickSaveModal,
  type VocabEditFormState,
  type VocabQuickSaveFormState,
} from "./vocab/vocab-quick-save-modal";

export { usePassageSelectionCapture, type SelectedVocabCandidate };

export interface ReadingVocabWorkspaceProps {
  passageId: string;
  testId?: string;
  testTitle?: string;
  passageTitle?: string;
  initialItems?: PassageVocabItem[];
  enabled: boolean;
  drawerOpen: boolean;
  onOpenDrawerChange: (open: boolean) => void;
  selectionCandidate: SelectedVocabCandidate | null;
  onClearSelection: () => void;
}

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
    queryKey: vocabKeys.notebookList(undefined, passageId, undefined, 1),
    queryFn: () => vocabularyApi.listNotebook({ passageId, limit: 100 }),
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
  selectionCandidate,
  onClearSelection,
}: ReadingVocabWorkspaceProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"teacher" | "saved">("teacher");
  const [quickSaveOpen, setQuickSaveOpen] = useState(false);
  const [quickForm, setQuickForm] = useState<VocabQuickSaveFormState>({
    word: "",
    partOfSpeech: "n",
    meaningVi: "",
    contextSentence: "",
    personalNote: "",
  });
  const [editingEntry, setEditingEntry] = useState<UserVocabNotebookEntry | null>(null);
  const [editForm, setEditForm] = useState<VocabEditFormState | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<UserVocabNotebookEntry | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const passageVocabsQuery = useQuery({
    queryKey: vocabKeys.studentPassage(passageId),
    queryFn: () => vocabularyApi.getPassageVocabs(passageId),
    enabled: enabled && Boolean(passageId),
  });

  const savedInPassageQuery = useQuery({
    queryKey: vocabKeys.notebookList(undefined, passageId, undefined, 1),
    queryFn: () => vocabularyApi.listNotebook({ passageId, limit: 100 }),
    enabled: enabled && Boolean(passageId),
  });

  const invalidateVocabQueries = () => {
    void queryClient.invalidateQueries({ queryKey: vocabKeys.notebookRoot });
    void queryClient.invalidateQueries({ queryKey: vocabKeys.studentPassage(passageId) });
  };

  const teacherVocabs = passageVocabsQuery.data?.items ?? initialItems ?? [];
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
      word: string;
      partOfSpeech: VocabPartOfSpeech;
      ipa?: string;
      meaningVi: string;
      contextSentence?: string;
      personalNote?: string;
      paraphraseNote?: string;
      sourcePassageVocabId?: string;
    }) =>
      vocabularyApi.createNotebookEntry({
        passageId,
        testId: resolvedTestId,
        sourcePassageTitle: resolvedPassageTitle,
        sourceTestTitle: resolvedTestTitle,
        ...payload,
      }),
    onSuccess: (created) => {
      invalidateVocabQueries();
      setFeedback({ type: "success", text: `Đã lưu "${created.word}" vào sổ tay từ vựng.` });
      setQuickSaveOpen(false);
      onClearSelection();
    },
    onError: (err) => {
      setFeedback({ type: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const bulkSaveMutation = useMutation({
    mutationFn: () =>
      vocabularyApi.bulkSaveFromPassage({
        passageId,
        testId: resolvedTestId,
        sourcePassageTitle: resolvedPassageTitle,
        sourceTestTitle: resolvedTestTitle,
        items: teacherVocabs.map((v) => ({
          word: v.word,
          partOfSpeech: v.partOfSpeech,
          ipa: v.ipa,
          meaningVi: v.meaningVi,
          paraphraseNote: v.paraphraseNote,
          contextSentence: v.contextSentence,
        })),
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
      return vocabularyApi.updateNotebookEntry(editingEntry.id, {
        word: editForm.word.trim(),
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

  const openQuickSaveFromSelection = () => {
    if (!selectionCandidate) return;
    setFeedback(null);
    setQuickForm({
      word: selectionCandidate.word,
      partOfSpeech: selectionCandidate.word.includes(" ") ? "phrase" : "n",
      meaningVi: "",
      contextSentence: selectionCandidate.contextSentence,
      personalNote: "",
    });
    setQuickSaveOpen(true);
    window.getSelection()?.removeAllRanges();
  };

  const handleSaveTeacherVocab = (item: PassageVocabItem) => {
    setFeedback(null);
    saveOneMutation.mutate({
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
      <VocabSelectionPopover
        candidate={selectionCandidate}
        hidden={quickSaveOpen}
        onQuickSave={openQuickSaveFromSelection}
      />

      <VocabQuickSaveModal
        open={quickSaveOpen}
        passageTitle={resolvedPassageTitle}
        form={quickForm}
        setForm={setQuickForm}
        errorMessage={feedback?.type === "error" ? feedback.text : null}
        isSaving={saveOneMutation.isPending}
        onClose={() => setQuickSaveOpen(false)}
        onSubmit={() => {
          saveOneMutation.mutate({
            word: quickForm.word.trim(),
            partOfSpeech: quickForm.partOfSpeech,
            meaningVi: quickForm.meaningVi.trim(),
            contextSentence: quickForm.contextSentence.trim() || undefined,
            personalNote: quickForm.personalNote.trim() || undefined,
          });
        }}
      />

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
 * Shared contextual Reading passage reader with multi-passage selector, Select-to-Save
 * floating popover, and Slide-over Vocabulary Notebook Drawer for Assignment workspaces.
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
  headerSubtitle = "Bôi đen từ bất kỳ trên bài đọc để lưu vào sổ cá nhân hoặc mở Sổ từ vựng gợi ý từ Giảng viên.",
  passageContainerClassName,
}: ContextualPassageReaderProps) {
  const [internalPassageId, setInternalPassageId] = useState<string>(
    passages[0]?.passageId ?? "",
  );
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);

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
  const { candidate, captureSelection, clearCandidate } = usePassageSelectionCapture(
    passageRef,
    enableVocab && Boolean(activePassage?.passageId),
  );

  if (!activePassage) {
    return null;
  }

  const passageSelector =
    passages.length > 1 ? (
      <div className="mb-3 flex flex-wrap gap-2">
        {passages.map((p) => (
          <button
            key={p.passageId}
            type="button"
            onClick={() => {
              setEffectivePassageId(p.passageId);
              clearCandidate();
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
      {passageSelector}
      <div
        ref={passageRef}
        onMouseUp={captureSelection}
        onTouchEnd={captureSelection}
        className={cn("select-text", passageContainerClassName)}
      >
        {passages.length > 1 && (
          <p className="mb-2 text-sm font-bold text-slate-900">
            {activePassage.passageTitle ?? activePassage.title}
          </p>
        )}
        <SafeHtml
          html={activePassage.passageHtml || "<p>Không có nội dung bài đọc.</p>"}
          lang="en"
          preset="richText"
        />
      </div>

      <ReadingVocabWorkspace
        passageId={activePassage.passageId}
        testId={testId}
        testTitle={testTitle}
        passageTitle={activePassage.passageTitle ?? activePassage.title}
        initialItems={activePassage.passageVocabs}
        enabled={enableVocab}
        drawerOpen={isDrawerOpen}
        onOpenDrawerChange={setIsDrawerOpen}
        selectionCandidate={candidate}
        onClearSelection={clearCandidate}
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
