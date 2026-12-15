"use client";

import Link from "next/link";
import {
  BookMarked,
  BookmarkCheck,
  ExternalLink,
  Layers,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button, ModalDialog } from "@/components/ui";
import type {
  PassageVocabItem,
  UserVocabNotebookEntry,
  VocabReviewStatus,
} from "@/lib/api/types";
import { VOCAB_STATUS_LABELS, splitSentenceByWord } from "@/lib/exam/vocab-context";
import { cn } from "@/lib/utils/cn";

export interface VocabPassageDrawerProps {
  open: boolean;
  passageTitle: string;
  activeTab: "teacher" | "saved";
  onTabChange: (tab: "teacher" | "saved") => void;
  teacherVocabs: PassageVocabItem[];
  savedEntries: UserVocabNotebookEntry[];
  savedNormalizedSet: Set<string>;
  unsavedTeacherCount: number;
  isLoadingTeacher: boolean;
  isLoadingSaved: boolean;
  isSavingOne: boolean;
  isBulkSaving: boolean;
  feedback: { type: "success" | "error"; text: string } | null;
  onDismissFeedback: () => void;
  onClose: () => void;
  onBulkSave: () => void;
  onSaveTeacherItem: (item: PassageVocabItem) => void;
  onToggleStatus: (id: string, nextStatus: VocabReviewStatus) => void;
  onEditEntry: (entry: UserVocabNotebookEntry) => void;
  onDeleteEntry: (entry: UserVocabNotebookEntry) => void;
}

export function VocabPassageDrawer({
  open,
  passageTitle,
  activeTab,
  onTabChange,
  teacherVocabs,
  savedEntries,
  savedNormalizedSet,
  unsavedTeacherCount,
  isLoadingTeacher,
  isLoadingSaved,
  isSavingOne,
  isBulkSaving,
  feedback,
  onDismissFeedback,
  onClose,
  onBulkSave,
  onSaveTeacherItem,
  onToggleStatus,
  onEditEntry,
  onDeleteEntry,
}: VocabPassageDrawerProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Sổ tay từ vựng theo ngữ cảnh"
      size="drawer-right"
      hideHeader
      lightDismiss
      data-testid="reading-vocab-drawer"
    >
      <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <BookMarked className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-bold text-slate-900">Sổ tay từ vựng</h2>
            </div>
            <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{passageTitle}</p>
          </div>
          <button
            type="button"
            aria-label="Đóng sổ từ vựng"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Tabs */}
        <div
          role="tablist"
          aria-label="Phân loại từ vựng bài đọc"
          className="grid grid-cols-2 gap-1.5 border-b border-slate-200 bg-slate-50 px-5 py-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "teacher"}
            onClick={() => onTabChange("teacher")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              activeTab === "teacher"
                ? "bg-white text-indigo-700 shadow-xs ring-1 ring-indigo-200"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            Từ vựng bài này ({teacherVocabs.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "saved"}
            onClick={() => onTabChange("saved")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              activeTab === "saved"
                ? "bg-white text-indigo-700 shadow-xs ring-1 ring-indigo-200"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            Đã lưu trong bài ({savedEntries.length})
          </button>
        </div>

        {feedback ? (
          <div
            role="status"
            className={cn(
              "mx-5 mt-3 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium",
              feedback.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800",
            )}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={onDismissFeedback}
              className="text-[11px] font-bold underline"
            >
              Đóng
            </button>
          </div>
        ) : null}

        {/* Tab Content */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {activeTab === "teacher" ? (
            <>
              {teacherVocabs.length > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-950">
                    <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                    <span>
                      {unsavedTeacherCount > 0
                        ? `Còn ${unsavedTeacherCount} từ chưa lưu`
                        : "Đã lưu toàn bộ từ vựng gợi ý"}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={unsavedTeacherCount === 0}
                    loading={isBulkSaving}
                    onClick={onBulkSave}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Lưu tất cả
                  </Button>
                </div>
              )}

              {isLoadingTeacher ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Đang tải từ vựng trọng tâm...
                </p>
              ) : teacherVocabs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                  <p className="text-xs font-medium text-slate-600">
                    Giảng viên chưa gắn từ vựng trọng tâm cho Passage này.
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Bôi đen trực tiếp từ bất kỳ trên bài đọc và chọn &ldquo;Đánh dấu từ&rdquo; để lưu vào sổ tay!
                  </p>
                </div>
              ) : (
                teacherVocabs.map((item) => {
                  const isSaved = savedNormalizedSet.has(item.word.trim().toLowerCase());
                  return (
                    <div
                      key={item.id}
                      className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-slate-900">
                              {item.word}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                              {item.partOfSpeech}
                            </span>
                          </div>
                          {item.ipa && (
                            <p className="font-mono text-[11px] text-slate-500">{item.ipa}</p>
                          )}
                        </div>

                        {isSaved ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                            <BookmarkCheck className="h-3.5 w-3.5" />
                            Đã lưu
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={isSavingOne}
                            onClick={() => onSaveTeacherItem(item)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Lưu vào sổ
                          </Button>
                        )}
                      </div>

                      <p className="text-xs font-medium text-slate-800">{item.meaningVi}</p>

                      {item.paraphraseNote && (
                        <p className="rounded-md bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-950 ring-1 ring-amber-200/70">
                          <span className="font-bold">Paraphrase:</span> {item.paraphraseNote}
                        </p>
                      )}

                      {item.contextSentence && (
                        <p className="text-[11px] italic leading-relaxed text-slate-600">
                          &ldquo;
                          {splitSentenceByWord(item.contextSentence, item.word).map(
                            (seg, sIdx) =>
                              seg.highlight ? (
                                <strong key={sIdx} className="font-bold text-slate-900">
                                  {seg.text}
                                </strong>
                              ) : (
                                <span key={sIdx}>{seg.text}</span>
                              ),
                          )}
                          &rdquo;
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </>
          ) : isLoadingSaved ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Đang tải các từ đã lưu...
            </p>
          ) : savedEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
              <p className="text-xs font-medium text-slate-600">
                Bạn chưa lưu từ vựng nào trong bài đọc này.
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Bôi đen chữ trong bài đọc hoặc bấm &ldquo;Lưu vào sổ&rdquo; ở tab bên cạnh.
              </p>
            </div>
          ) : (
            savedEntries.map((entry) => (
              <div
                key={entry.id}
                className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900">{entry.word}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {entry.partOfSpeech}
                      </span>
                    </div>
                    {entry.ipa && (
                      <p className="font-mono text-[11px] text-slate-500">{entry.ipa}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onToggleStatus(
                          entry.id,
                          entry.status === "mastered" ? "learning" : "mastered",
                        )
                      }
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 transition-colors",
                        entry.status === "mastered"
                          ? "bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100"
                          : "bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100",
                      )}
                    >
                      {VOCAB_STATUS_LABELS[entry.status]}
                    </button>
                    <button
                      type="button"
                      aria-label={`Sửa ${entry.word}`}
                      onClick={() => onEditEntry(entry)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Xóa ${entry.word}`}
                      onClick={() => onDeleteEntry(entry)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-xs font-medium text-slate-800">
                  {entry.meaningVi ? (
                    entry.meaningVi
                  ) : (
                    <span className="italic text-slate-400">Chưa cập nhật nghĩa</span>
                  )}
                </p>

                {entry.contextSentence && (
                  <p className="text-[11px] italic leading-relaxed text-slate-600">
                    &ldquo;
                    {splitSentenceByWord(entry.contextSentence, entry.word).map(
                      (seg, sIdx) =>
                        seg.highlight ? (
                          <strong key={sIdx} className="font-bold text-slate-900">
                            {seg.text}
                          </strong>
                        ) : (
                          <span key={sIdx}>{seg.text}</span>
                        ),
                    )}
                    &rdquo;
                  </p>
                )}

                {entry.personalNote && (
                  <p className="rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">
                    Ghi chú: {entry.personalNote}
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Drawer Footer */}
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3">
          <Link
            href="/student/vocab-notebook"
            onClick={onClose}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Mở trang Sổ từ vựng của tôi
          </Link>
        </div>
      </aside>
    </ModalDialog>
  );
}
