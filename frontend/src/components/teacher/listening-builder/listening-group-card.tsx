"use client";

import { ArrowDown, ArrowUp, HelpCircle, Plus, Trash2 } from "lucide-react";
import { Button, RichTextEditor } from "@/components/ui";
import type { ExamQuestionType } from "@/lib/api/types";
import {
  EXAM_QUESTION_TYPE_LABELS,
  MATCHING_QUESTION_TYPES,
} from "@/lib/exam/question-meta";
import {
  LISTENING_WORD_LIMIT_PRESETS,
  buildBlankSpanHtml,
  generateBlankUid,
  isRichBlankCompletionType,
} from "@/lib/exam/listening-template";
import { createEmptyQuestion, type DraftGroup } from "../exam-builder-types";

export function escapeInstructionText(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function decodeInstructionHtmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
}

export interface ListeningGroupCardProps {
  group: DraftGroup;
  partIdx: number;
  groupIdx: number;
  groupsCount: number;
  startNumber: number;
  isPublishedLocked: boolean;
  expandedExplanations: Set<string>;
  onToggleExplanation: (expKey: string) => void;
  onUpdateGroup: (updater: (g: DraftGroup) => DraftGroup) => void;
  onMoveGroup: (delta: -1 | 1) => void;
  onDeleteGroup: () => void;
}

export function ListeningGroupCard({
  group,
  partIdx,
  groupIdx,
  groupsCount,
  startNumber,
  isPublishedLocked,
  expandedExplanations,
  onToggleExplanation,
  onUpdateGroup,
  onMoveGroup,
  onDeleteGroup,
}: ListeningGroupCardProps) {
  const endNumber =
    group.questions.length > 0 ? startNumber + group.questions.length - 1 : startNumber;
  const nextBlankNumber = startNumber + group.questions.length;
  const isRichCompletion = isRichBlankCompletionType(group.questionType);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xs">
      {/* Group Toolbar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-100/70 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-bold text-white tabular-nums">
            {group.questions.length > 0
              ? startNumber === endNumber
                ? `Câu ${startNumber}`
                : `Câu ${startNumber}–${endNumber}`
              : `Nhóm #${groupIdx + 1}`}
          </span>

          <select
            disabled={isPublishedLocked}
            value={group.questionType}
            aria-label="Dạng câu hỏi của nhóm"
            onChange={(e) => {
              const nextType = e.target.value as ExamQuestionType;
              onUpdateGroup((g) => ({
                ...g,
                questionType: nextType,
                questions: g.questions.map((q) => ({
                  ...q,
                  questionType: nextType,
                })),
              }));
            }}
            className="lms-input rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
          >
            {(
              Object.entries(EXAM_QUESTION_TYPE_LABELS) as Array<[ExamQuestionType, string]>
            ).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>

          {isRichCompletion && (
            <select
              disabled={isPublishedLocked}
              aria-label="Giới hạn số từ mặc định"
              value={String(group.maxWords)}
              onChange={(e) => {
                const maxW = Number(e.target.value) || 2;
                onUpdateGroup((g) => ({
                  ...g,
                  maxWords: maxW,
                  questions: g.questions.map((q) => ({
                    ...q,
                    maxWords: maxW,
                  })),
                }));
              }}
              className="lms-input rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="1">Giới hạn: 1 từ (ONE WORD)</option>
              <option value="2">Giới hạn: Tối đa 2 từ / số</option>
              <option value="3">Giới hạn: Tối đa 3 từ / số</option>
              <option value="4">Giới hạn: Tối đa 4 từ</option>
            </select>
          )}
        </div>

        {!isPublishedLocked && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={groupIdx === 0}
              onClick={() => onMoveGroup(-1)}
              title="Di chuyển nhóm lên"
              className="rounded p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-35"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={groupIdx === groupsCount - 1}
              onClick={() => onMoveGroup(1)}
              title="Di chuyển nhóm xuống"
              className="rounded p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-35"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            {groupsCount > 1 && (
              <Button type="button" size="sm" variant="ghost" onClick={onDeleteGroup}>
                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                Xóa nhóm
              </Button>
            )}
          </div>
        )}
      </div>

      {/* 2-Column 60% / 40% Authoring Layout */}
      <div className="grid grid-cols-1 gap-5 p-4 lg:grid-cols-[60fr_40fr]">
        {/* LEFT COLUMN (~60%): Rich Text Stimulus & Blank Insertion */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tiêu đề nhóm (tuỳ chọn)
              </label>
              <input
                disabled={isPublishedLocked}
                value={group.title}
                placeholder="Ví dụ: Questions 1–10"
                onChange={(e) => {
                  const v = e.target.value;
                  onUpdateGroup((g) => ({ ...g, title: v }));
                }}
                className="lms-input w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>

            {isRichCompletion && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Mẫu hướng dẫn nhanh
                </label>
                <select
                  disabled={isPublishedLocked}
                  defaultValue=""
                  onChange={(e) => {
                    const preset = LISTENING_WORD_LIMIT_PRESETS.find(
                      (p) => p.value === e.target.value,
                    );
                    if (!preset) return;
                    onUpdateGroup((g) => ({
                      ...g,
                      maxWords: preset.maxWords,
                      instructionHtml: `<p>Complete the notes below. ${escapeInstructionText(preset.hint)}</p>`,
                      questions: g.questions.map((q) => ({
                        ...q,
                        maxWords: preset.maxWords,
                      })),
                    }));
                  }}
                  className="lms-input w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Chọn mẫu hướng dẫn IELTS --</option>
                  {LISTENING_WORD_LIMIT_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Hướng dẫn làm bài của nhóm
            </label>
            <input
              disabled={isPublishedLocked}
              value={decodeInstructionHtmlToText(group.instructionHtml)}
              placeholder="Ví dụ: Complete the notes below. Write ONE WORD ONLY for each answer."
              onChange={(e) => {
                const v = e.target.value;
                onUpdateGroup((g) => ({
                  ...g,
                  instructionHtml: v ? `<p>${escapeInstructionText(v)}</p>` : "",
                }));
              }}
              className="lms-input w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium italic text-slate-800"
            />
          </div>

          {/* Rich Text Editor for Notes / Tables / Bullet Lists + Insert Blank */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">
                {isRichCompletion
                  ? "Nội dung đề bài & vị trí chỗ trống (TinyMCE hỗ trợ Hình ảnh, Bảng biểu, Danh sách, In đậm)"
                  : "Nội dung ngữ cảnh / Hình ảnh / Bảng thông tin chung (tuỳ chọn)"}
              </label>
            </div>

            <RichTextEditor
              id={`listening-group-editor-${partIdx}-${groupIdx}`}
              disabled={isPublishedLocked}
              value={group.summaryTemplateHtml}
              height={290}
              placeholder="Nhập nội dung ghi chú, bullet points, chèn bảng (Table) hoặc chèn/dán/kéo thả hình ảnh biểu đồ, đặt con trỏ và bấm 'Chèn chỗ trống'..."
              insertBlankLabel={
                isRichCompletion ? `Chèn chỗ trống (${nextBlankNumber})_____` : undefined
              }
              onBuildBlankHtml={
                isRichCompletion
                  ? () => buildBlankSpanHtml(generateBlankUid(), nextBlankNumber)
                  : undefined
              }
              onChange={(html) => {
                onUpdateGroup((g) => ({
                  ...g,
                  summaryTemplateHtml: html,
                }));
              }}
            />

            {group.summaryTemplateHtml.includes("data:image/") && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
                Phát hiện ảnh tạm thời (Base64) chưa hoàn tất tải lên máy chủ. Vui lòng đợi tiến trình upload kết thúc hoặc tải lại ảnh qua nút Chèn hình ảnh trên thanh công cụ.
              </p>
            )}

            {isRichCompletion && (
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>
                  Mẹo: Đặt con trỏ vào dòng văn bản, gạch đầu dòng hoặc ô bảng rồi bấm{" "}
                  <strong>Chèn chỗ trống</strong> (phím tắt{" "}
                  <kbd className="rounded bg-slate-200 px-1">Ctrl+Shift+B</kbd>). Hỗ trợ chèn/kéo thả hoặc dán (
                  <kbd className="rounded bg-slate-200 px-1">Ctrl+V</kbd>) ảnh biểu đồ, bản đồ (PNG, JPG, WebP, GIF tối đa 10MB).
                </span>
              </p>
            )}
          </div>

          {MATCHING_QUESTION_TYPES.has(group.questionType) && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bảng lựa chọn chung (mỗi dòng `key|nội dung`, ví dụ `A|Ground floor`)
              </label>
              <textarea
                rows={3}
                disabled={isPublishedLocked}
                value={group.sharedOptionsText}
                onChange={(e) => {
                  const v = e.target.value;
                  onUpdateGroup((g) => ({ ...g, sharedOptionsText: v }));
                }}
                className="lms-input w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-xs"
              />
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (~40%): Synchronized Answer Keys */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <h5 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                Đáp án đúng đồng bộ ({group.questions.length} câu)
              </h5>
              {isRichCompletion && (
                <p className="text-[11px] text-slate-500">
                  Nhập nhiều đáp án cách nhau bằng dấu{" "}
                  <code className="rounded bg-slate-100 px-1 font-bold">/</code> (vd:{" "}
                  <code className="rounded bg-slate-100 px-1">grey / gray</code>)
                </p>
              )}
            </div>
          </div>

          {group.questions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
              {isRichCompletion
                ? "Chưa có chỗ trống nào trong khung soạn thảo bên trái. Hãy bấm 'Chèn chỗ trống' để tự động tạo ô đáp án tại đây."
                : "Nhóm chưa có câu hỏi. Bấm '+ Thêm câu hỏi' bên dưới để tạo."}
            </div>
          ) : (
            <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
              {group.questions.map((q, qIdx) => {
                const globalQNum = startNumber + qIdx;
                const expKey = `${partIdx}-${groupIdx}-${qIdx}`;
                const showExp = expandedExplanations.has(expKey);

                return (
                  <div
                    key={q.blankUid ?? qIdx}
                    className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/40 p-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-xs font-bold text-blue-700 tabular-nums">
                        {globalQNum}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        {!isRichCompletion && (
                          <input
                            disabled={isPublishedLocked}
                            value={q.prompt}
                            placeholder={`Nội dung câu hỏi ${globalQNum}...`}
                            onChange={(e) => {
                              const v = e.target.value;
                              onUpdateGroup((g) => ({
                                ...g,
                                questions: g.questions.map((qq, qi) =>
                                  qi === qIdx ? { ...qq, prompt: v } : qq,
                                ),
                              }));
                            }}
                            className="lms-input w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        )}

                        <input
                          disabled={isPublishedLocked}
                          value={q.correctAnswerText}
                          placeholder={
                            isRichCompletion
                              ? `Đáp án câu ${globalQNum} (vd: harbour / harbor)`
                              : q.questionType === "MULTIPLE_CHOICE_MULTIPLE"
                                ? "Đáp án đúng (vd: A, B)"
                                : "Đáp án đúng (vd: A)"
                          }
                          onChange={(e) => {
                            const v = e.target.value;
                            onUpdateGroup((g) => ({
                              ...g,
                              questions: g.questions.map((qq, qi) =>
                                qi === qIdx ? { ...qq, correctAnswerText: v } : qq,
                              ),
                            }));
                          }}
                          className="lms-input w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
                        />
                      </div>

                      {!isPublishedLocked &&
                        !isRichCompletion &&
                        group.questions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateGroup((g) => ({
                                ...g,
                                questions: g.questions.filter((_, qi) => qi !== qIdx),
                              }));
                            }}
                            className="text-xs font-medium text-rose-600 hover:underline"
                            title="Xóa câu"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                    </div>

                    {(q.questionType === "MULTIPLE_CHOICE_SINGLE" ||
                      q.questionType === "MULTIPLE_CHOICE_MULTIPLE" ||
                      q.questionType === "MATCHING_FEATURES" ||
                      q.questionType === "MATCHING_SENTENCE_ENDINGS") && (
                      <textarea
                        rows={2}
                        disabled={isPublishedLocked}
                        placeholder="Các lựa chọn (mỗi dòng A|Nội dung)"
                        value={q.optionsText}
                        onChange={(e) => {
                          const v = e.target.value;
                          onUpdateGroup((g) => ({
                            ...g,
                            questions: g.questions.map((qq, qi) =>
                              qi === qIdx ? { ...qq, optionsText: v } : qq,
                            ),
                          }));
                        }}
                        className="lms-input w-full rounded-md border border-slate-300 bg-white p-1.5 font-mono text-[11px]"
                      />
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pl-9 text-[11px]">
                      {q.questionType === "MULTIPLE_CHOICE_MULTIPLE" && (
                        <div className="flex items-center gap-1.5">
                          <label
                            htmlFor={`list-max-sel-${partIdx}-${groupIdx}-${qIdx}`}
                            className="font-medium text-slate-600"
                          >
                            Số đáp án cần chọn
                          </label>
                          <input
                            id={`list-max-sel-${partIdx}-${groupIdx}-${qIdx}`}
                            type="number"
                            min={2}
                            max={10}
                            disabled={isPublishedLocked}
                            value={q.maxSelections ?? 2}
                            onChange={(e) => {
                              const parsedVal = Math.min(
                                10,
                                Math.max(2, Number(e.target.value) || 2),
                              );
                              onUpdateGroup((g) => ({
                                ...g,
                                questions: g.questions.map((qq, qi) =>
                                  qi === qIdx ? { ...qq, maxSelections: parsedVal } : qq,
                                ),
                              }));
                            }}
                            className="w-16 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700"
                          />
                        </div>
                      )}
                      {isRichCompletion && (
                        <select
                          disabled={isPublishedLocked}
                          value={String(q.maxWords)}
                          onChange={(e) => {
                            const mw = Number(e.target.value) || 2;
                            onUpdateGroup((g) => ({
                              ...g,
                              questions: g.questions.map((qq, qi) =>
                                qi === qIdx ? { ...qq, maxWords: mw } : qq,
                              ),
                            }));
                          }}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600"
                        >
                          <option value="1">Tối đa 1 từ</option>
                          <option value="2">Tối đa 2 từ / số</option>
                          <option value="3">Tối đa 3 từ</option>
                          <option value="4">Tối đa 4 từ</option>
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => onToggleExplanation(expKey)}
                        className="text-[11px] font-medium text-blue-600 hover:underline"
                      >
                        {showExp ? "Ẩn giải thích" : "+ Thêm giải thích"}
                      </button>
                    </div>

                    {showExp && (
                      <div className="pl-9">
                        <input
                          disabled={isPublishedLocked}
                          value={q.explanation}
                          placeholder="Giải thích đáp án (hiển thị khi review >= 70%)..."
                          onChange={(e) => {
                            const v = e.target.value;
                            onUpdateGroup((g) => ({
                              ...g,
                              questions: g.questions.map((qq, qi) =>
                                qi === qIdx ? { ...qq, explanation: v } : qq,
                              ),
                            }));
                          }}
                          className="lms-input w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!isPublishedLocked && !isRichCompletion && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                onUpdateGroup((g) => ({
                  ...g,
                  questions: [...g.questions, createEmptyQuestion(g.questionType)],
                }));
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm câu hỏi vào nhóm
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
