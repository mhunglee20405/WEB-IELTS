"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import type { ExamQuestionType } from "@/lib/api/types";
import {
  EXAM_QUESTION_TYPE_LABELS,
  MATCHING_QUESTION_TYPES,
} from "@/lib/exam/question-meta";
import { createEmptyQuestion, type DraftGroup } from "../exam-builder-types";

export interface QuestionGroupEditorProps {
  groups: DraftGroup[];
  partIdx: number;
  defaultNewGroupType?: ExamQuestionType;
  isPublishedLocked: boolean;
  onChangeGroups: (updater: (groups: DraftGroup[]) => DraftGroup[]) => void;
}

export function QuestionGroupEditor({
  groups,
  partIdx,
  defaultNewGroupType = "SENTENCE_COMPLETION",
  isPublishedLocked,
  onChangeGroups,
}: QuestionGroupEditorProps) {
  const updateGroup = (
    groupIdx: number,
    updater: (group: DraftGroup) => DraftGroup,
  ) => {
    onChangeGroups((prev) =>
      prev.map((g, gi) => (gi === groupIdx ? updater(g) : g)),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold tracking-wide text-slate-700 uppercase">
          Nhóm câu hỏi ({groups.length})
        </h4>
        {!isPublishedLocked && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              onChangeGroups((prev) => [
                ...prev,
                {
                  title: `Nhóm câu ${prev.length + 1}`,
                  instructionHtml: "<p>Complete the items below.</p>",
                  summaryTemplateHtml: "",
                  questionType: defaultNewGroupType,
                  sharedOptionsText: "",
                  maxWords: 2,
                  maxSelections: 2,
                  questions: [createEmptyQuestion(defaultNewGroupType)],
                },
              ]);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm nhóm câu hỏi
          </Button>
        )}
      </div>

      {groups.map((group, groupIdx) => (
        <div
          key={groupIdx}
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="w-full sm:w-72">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Dạng câu hỏi mặc định
                </label>
                <select
                  disabled={isPublishedLocked}
                  value={group.questionType}
                  onChange={(e) => {
                    const nextType = e.target.value as ExamQuestionType;
                    updateGroup(groupIdx, (g) => ({
                      ...g,
                      questionType: nextType,
                      questions: g.questions.map((q) => ({
                        ...q,
                        questionType: nextType,
                      })),
                    }));
                  }}
                  className="lms-input w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {(
                    Object.entries(EXAM_QUESTION_TYPE_LABELS) as Array<
                      [ExamQuestionType, string]
                    >
                  ).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {!isPublishedLocked && groups.length > 1 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onChangeGroups((prev) => prev.filter((_, gi) => gi !== groupIdx))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  Xóa nhóm
                </Button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tiêu đề nhóm / Hướng dẫn
              </label>
              <textarea
                rows={3}
                disabled={isPublishedLocked}
                value={group.title}
                placeholder="Nhập tiêu đề nhóm hoặc hướng dẫn làm bài (hỗ trợ xuống dòng nhiều dòng)..."
                onChange={(e) => {
                  const v = e.target.value;
                  updateGroup(groupIdx, (g) => ({ ...g, title: v }));
                }}
                className="lms-input w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
              />
            </div>
          </div>

          {MATCHING_QUESTION_TYPES.has(group.questionType) && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bảng lựa chọn chung (mỗi dòng `key|nội dung`, ví dụ `i|Heading 1`)
              </label>
              <textarea
                rows={3}
                disabled={isPublishedLocked}
                value={group.sharedOptionsText}
                onChange={(e) => {
                  const v = e.target.value;
                  updateGroup(groupIdx, (g) => ({ ...g, sharedOptionsText: v }));
                }}
                className="lms-input w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-xs"
              />
            </div>
          )}

          {/* Individual Questions inside Group */}
          <div className="space-y-3">
            {group.questions.map((q, qIdx) => (
              <div
                key={qIdx}
                className="space-y-2 rounded-lg border border-slate-200 bg-white p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Câu #{qIdx + 1} · {EXAM_QUESTION_TYPE_LABELS[q.questionType]}
                  </span>
                  {!isPublishedLocked && group.questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateGroup(groupIdx, (g) => ({
                          ...g,
                          questions: g.questions.filter((_, qi) => qi !== qIdx),
                        }))
                      }
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Xóa câu
                    </button>
                  )}
                </div>

                <textarea
                  rows={3}
                  disabled={isPublishedLocked}
                  placeholder="Nội dung câu hỏi..."
                  value={q.prompt}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateGroup(groupIdx, (g) => ({
                      ...g,
                      questions: g.questions.map((qq, qi) =>
                        qi === qIdx ? { ...qq, prompt: v } : qq,
                      ),
                    }));
                  }}
                  className="lms-input w-full rounded-lg border border-slate-300 p-2.5 text-sm leading-relaxed"
                />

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
                      updateGroup(groupIdx, (g) => ({
                        ...g,
                        questions: g.questions.map((qq, qi) =>
                          qi === qIdx ? { ...qq, optionsText: v } : qq,
                        ),
                      }));
                    }}
                    className="lms-input w-full rounded-lg border border-slate-300 p-2 font-mono text-xs"
                  />
                )}

                {q.questionType === "MULTIPLE_CHOICE_MULTIPLE" && (
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor={`max-sel-${partIdx}-${groupIdx}-${qIdx}`}
                      className="text-xs font-medium text-slate-600"
                    >
                      Số đáp án cần chọn
                    </label>
                    <input
                      id={`max-sel-${partIdx}-${groupIdx}-${qIdx}`}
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
                        updateGroup(groupIdx, (g) => ({
                          ...g,
                          questions: g.questions.map((qq, qi) =>
                            qi === qIdx ? { ...qq, maxSelections: parsedVal } : qq,
                          ),
                        }));
                      }}
                      className="lms-input w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                    />
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    disabled={isPublishedLocked}
                    placeholder="Đáp án đúng (vd: TRUE hoặc A, D)"
                    value={q.correctAnswerText}
                    onChange={(e) => {
                      const v = e.target.value;
                      updateGroup(groupIdx, (g) => ({
                        ...g,
                        questions: g.questions.map((qq, qi) =>
                          qi === qIdx ? { ...qq, correctAnswerText: v } : qq,
                        ),
                      }));
                    }}
                    className="lms-input rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    disabled={isPublishedLocked}
                    placeholder="Biến thể chấp nhận (cách dấu phẩy)"
                    value={q.acceptedAnswersText}
                    onChange={(e) => {
                      const v = e.target.value;
                      updateGroup(groupIdx, (g) => ({
                        ...g,
                        questions: g.questions.map((qq, qi) =>
                          qi === qIdx ? { ...qq, acceptedAnswersText: v } : qq,
                        ),
                      }));
                    }}
                    className="lms-input rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    disabled={isPublishedLocked}
                    placeholder="Giải thích / Tham chiếu đoạn"
                    value={q.explanation}
                    onChange={(e) => {
                      const v = e.target.value;
                      updateGroup(groupIdx, (g) => ({
                        ...g,
                        questions: g.questions.map((qq, qi) =>
                          qi === qIdx ? { ...qq, explanation: v } : qq,
                        ),
                      }));
                    }}
                    className="lms-input rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            ))}

            {!isPublishedLocked && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  updateGroup(groupIdx, (g) => ({
                    ...g,
                    questions: [...g.questions, createEmptyQuestion(g.questionType)],
                  }))
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm câu hỏi vào nhóm
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
