"use client";

import type { Dispatch, SetStateAction } from "react";
import { Check } from "lucide-react";
import { Button, ModalDialog } from "@/components/ui";
import type { VocabPartOfSpeech, VocabReviewStatus } from "@/lib/api/types";
import { VOCAB_POS_OPTIONS } from "@/lib/exam/vocab-context";

export interface VocabQuickSaveFormState {
  word: string;
  partOfSpeech: VocabPartOfSpeech;
  meaningVi: string;
  contextSentence: string;
  personalNote: string;
}

export interface VocabEditFormState {
  word: string;
  partOfSpeech: VocabPartOfSpeech;
  meaningVi: string;
  contextSentence: string;
  personalNote: string;
  status: VocabReviewStatus;
}

export interface VocabQuickSaveModalProps {
  open: boolean;
  passageTitle: string;
  form: VocabQuickSaveFormState;
  setForm: Dispatch<SetStateAction<VocabQuickSaveFormState>>;
  errorMessage?: string | null;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: () => void;
}

export function VocabQuickSaveModal({
  open,
  passageTitle,
  form,
  setForm,
  errorMessage,
  isSaving,
  onClose,
  onSubmit,
}: VocabQuickSaveModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Lưu vào sổ tay từ vựng"
      description={`Nguồn: ${passageTitle}`}
      data-testid="vocab-quick-save-modal"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!form.word.trim() || !form.meaningVi.trim()) return;
          onSubmit();
        }}
        className="space-y-4"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Từ / Cụm từ (đánh dấu từ bài đọc)
            </label>
            <input
              readOnly
              aria-readonly="true"
              value={form.word}
              className="lms-input w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Từ loại
            </label>
            <select
              value={form.partOfSpeech}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  partOfSpeech: e.target.value as VocabPartOfSpeech,
                }))
              }
              className="lms-input w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              {VOCAB_POS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Nghĩa tiếng Việt *
          </label>
          <input
            required
            autoFocus
            value={form.meaningVi}
            onChange={(e) => setForm((p) => ({ ...p, meaningVi: e.target.value }))}
            placeholder="Nhập nghĩa tiếng Việt phù hợp ngữ cảnh..."
            className="lms-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Câu ngữ cảnh (trích từ bài đọc)
          </label>
          <textarea
            rows={2}
            value={form.contextSentence}
            onChange={(e) => setForm((p) => ({ ...p, contextSentence: e.target.value }))}
            className="lms-input w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-800"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Ghi chú cá nhân (tuỳ chọn)
          </label>
          <input
            value={form.personalNote}
            onChange={(e) => setForm((p) => ({ ...p, personalNote: e.target.value }))}
            placeholder="Cách nhớ nhanh, cụm collocation hoặc paraphrase..."
            className="lms-input w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
        </div>

        {errorMessage ? (
          <p role="alert" className="text-xs font-medium text-rose-700">
            {errorMessage}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={isSaving}
            disabled={!form.word.trim() || !form.meaningVi.trim()}
          >
            <Check className="h-4 w-4" />
            Lưu
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

export interface VocabEditModalProps {
  open: boolean;
  form: VocabEditFormState | null;
  setForm: Dispatch<SetStateAction<VocabEditFormState | null>>;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: () => void;
}

export function VocabEditModal({
  open,
  form,
  setForm,
  isSaving,
  onClose,
  onSubmit,
}: VocabEditModalProps) {
  return (
    <ModalDialog
      open={open && Boolean(form)}
      onClose={onClose}
      title="Chỉnh sửa từ vựng đã lưu"
      data-testid="vocab-drawer-edit-modal"
    >
      {form ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Từ / Cụm từ (đã đánh dấu từ bài đọc)
              </label>
              <input
                readOnly
                aria-readonly="true"
                value={form.word}
                className="lms-input w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-700"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Từ loại
              </label>
              <select
                value={form.partOfSpeech}
                onChange={(e) =>
                  setForm((p) =>
                    p ? { ...p, partOfSpeech: e.target.value as VocabPartOfSpeech } : p,
                  )
                }
                className="lms-input w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              >
                {VOCAB_POS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nghĩa tiếng Việt
            </label>
            <input
              value={form.meaningVi}
              onChange={(e) =>
                setForm((p) => (p ? { ...p, meaningVi: e.target.value } : p))
              }
              placeholder="Nhập nghĩa tiếng Việt (tuỳ chọn)..."
              className="lms-input w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Câu ngữ cảnh
            </label>
            <textarea
              rows={2}
              value={form.contextSentence}
              onChange={(e) =>
                setForm((p) => (p ? { ...p, contextSentence: e.target.value } : p))
              }
              className="lms-input w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ghi chú cá nhân
              </label>
              <input
                value={form.personalNote}
                onChange={(e) =>
                  setForm((p) => (p ? { ...p, personalNote: e.target.value } : p))
                }
                className="lms-input w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Trạng thái
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm((p) =>
                    p ? { ...p, status: e.target.value as VocabReviewStatus } : p,
                  )
                }
                className="lms-input w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="learning">Đang học</option>
                <option value="mastered">Đã thuộc</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" loading={isSaving}>
              Lưu thay đổi
            </Button>
          </div>
        </form>
      ) : null}
    </ModalDialog>
  );
}
