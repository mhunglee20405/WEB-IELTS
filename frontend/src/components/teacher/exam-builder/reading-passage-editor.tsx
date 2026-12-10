"use client";

import { Trash2 } from "lucide-react";
import { Button, RichTextEditor } from "@/components/ui";
import type { DraftPart, DraftPassageVocab } from "../exam-builder-types";
import { PassageVocabAuthoring } from "../passage-vocab-authoring";

export interface ReadingPassageEditorProps {
  part: DraftPart;
  partIdx: number;
  partsCount: number;
  testId?: string;
  isPublishedLocked: boolean;
  onUpdatePart: (updater: (part: DraftPart) => DraftPart) => void;
  onDeletePart: () => void;
  registerFlushPendingVocab?: (flushFn: (() => DraftPassageVocab[] | null) | null) => void;
}

export function ReadingPassageEditor({
  part,
  partIdx,
  partsCount,
  testId,
  isPublishedLocked,
  onUpdatePart,
  onDeletePart,
  registerFlushPendingVocab,
}: ReadingPassageEditorProps) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <h3 className="text-sm font-bold text-blue-800 uppercase">
          Passage {partIdx + 1}
        </h3>
        {!isPublishedLocked && partsCount > 1 && (
          <Button size="sm" variant="ghost" onClick={onDeletePart}>
            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
            Xóa phần này
          </Button>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Tên phần thi
          </label>
          <input
            disabled={isPublishedLocked}
            value={part.title}
            onChange={(e) => {
              const v = e.target.value;
              onUpdatePart((item) => ({ ...item, title: v }));
            }}
            className="lms-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Thời lượng riêng (phút)
          </label>
          <input
            type="number"
            min={1}
            max={120}
            disabled={isPublishedLocked}
            value={part.durationMinutes}
            onChange={(e) => {
              const v = Number(e.target.value) || 20;
              onUpdatePart((item) => ({ ...item, durationMinutes: v }));
            }}
            className="lms-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div className="space-y-2">
        <label className="text-xs font-semibold text-slate-700">
          Nội dung bài đọc Reading (Hỗ trợ định dạng TinyMCE &amp; Paragraph)
        </label>
        <RichTextEditor
          id={`passage-editor-${partIdx}`}
          disabled={isPublishedLocked}
          value={part.passageHtml}
          onChange={(v) => onUpdatePart((item) => ({ ...item, passageHtml: v }))}
          placeholder="Nhập nội dung bài đọc Reading, định dạng in đậm Paragraph A, B, C, tiêu đề, bảng số liệu..."
          height={280}
        />

        <div className="grid gap-2.5 lg:grid-cols-2">
          <details className="rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-3 dark:border-indigo-800/70 dark:bg-indigo-950/30">
            <summary className="cursor-pointer select-none text-xs font-bold text-indigo-900 dark:text-indigo-200">
              Từ vựng Passage {partIdx + 1} ({part.vocabs?.length ?? 0} từ)
            </summary>
            <div className="mt-3">
              <PassageVocabAuthoring
                passageId={part.id}
                testId={testId}
                partNumber={partIdx + 1}
                vocabs={part.vocabs ?? []}
                disabled={isPublishedLocked}
                registerFlushPending={registerFlushPendingVocab}
                onChange={(nextVocabs) =>
                  onUpdatePart((item) => ({ ...item, vocabs: nextVocabs }))
                }
              />
            </div>
          </details>

          <details className="rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-3 dark:border-emerald-800/70 dark:bg-emerald-950/30">
            <summary className="cursor-pointer select-none text-xs font-bold text-emerald-900 dark:text-emerald-200">
              Bài dịch mẫu &amp; số từ tối thiểu ({part.minTranslationWords ?? 30} từ ·{" "}
              {part.sampleTranslationHtml?.trim() ? "Đã nhập" : "Chưa nhập"})
            </summary>
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`passage-min-words-${partIdx}`}
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Số từ tối thiểu để mở bài dịch mẫu:
                </label>
                <input
                  id={`passage-min-words-${partIdx}`}
                  type="number"
                  min={1}
                  max={2000}
                  disabled={isPublishedLocked}
                  value={part.minTranslationWords ?? 30}
                  onChange={(e) => {
                    const nextVal = Math.max(1, Number(e.target.value) || 30);
                    onUpdatePart((item) => ({
                      ...item,
                      minTranslationWords: nextVal,
                    }));
                  }}
                  className="h-8 w-20 rounded-lg border border-slate-300 bg-white px-2 text-center text-xs font-semibold text-slate-900 tabular-nums"
                />
              </div>
              <textarea
                id={`passage-sample-translation-${partIdx}`}
                rows={4}
                disabled={isPublishedLocked}
                value={part.sampleTranslationHtml ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdatePart((item) => ({
                    ...item,
                    sampleTranslationHtml: val,
                  }));
                }}
                placeholder="Nhập hoặc dán bản dịch tiếng Việt mẫu cho Passage này..."
                className="lms-input w-full resize-y rounded-lg border border-slate-300 bg-white p-2.5 text-sm leading-relaxed text-slate-900"
              />
            </div>
          </details>
        </div>
      </div>
    </>
  );
}
