"use client";

import { Card } from "@/components/ui";
import type { ExamSkill, ExamTestPurpose } from "@/lib/api/types";

export interface ExamMetadataSectionProps {
  title: string;
  subtitle: string;
  skill: ExamSkill;
  purpose: ExamTestPurpose;
  forecastQuarter: string;
  forecastImageUrlsText: string;
  difficulty: string;
  tagsText: string;
  durationMinutes: number;
  allowPartMode: boolean;
  allowFullMode: boolean;
  instructions: string;
  isQuizSkill: boolean;
  isEditingExisting: boolean;
  isPublishedLocked: boolean;
  onTitleChange: (value: string) => void;
  onSubtitleChange: (value: string) => void;
  onSkillChange: (nextSkill: ExamSkill) => void;
  onPurposeChange: (value: ExamTestPurpose) => void;
  onForecastQuarterChange: (value: string) => void;
  onForecastImageUrlsTextChange: (value: string) => void;
  onDifficultyChange: (value: string) => void;
  onTagsTextChange: (value: string) => void;
  onDurationMinutesChange: (value: number) => void;
  onAllowPartModeChange: (checked: boolean) => void;
  onAllowFullModeChange: (checked: boolean) => void;
  onInstructionsChange: (value: string) => void;
}

export function ExamMetadataSection({
  title,
  subtitle,
  skill,
  purpose,
  forecastQuarter,
  forecastImageUrlsText,
  difficulty,
  tagsText,
  durationMinutes,
  allowPartMode,
  allowFullMode,
  instructions,
  isQuizSkill,
  isEditingExisting,
  isPublishedLocked,
  onTitleChange,
  onSubtitleChange,
  onSkillChange,
  onPurposeChange,
  onForecastQuarterChange,
  onForecastImageUrlsTextChange,
  onDifficultyChange,
  onTagsTextChange,
  onDurationMinutesChange,
  onAllowPartModeChange,
  onAllowFullModeChange,
  onInstructionsChange,
}: ExamMetadataSectionProps) {
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">1. Thông tin chung</h2>
        {!isQuizSkill && (
          <span className="text-xs text-slate-500">
            {difficulty} · {allowPartMode ? "Part" : ""}
            {allowPartMode && allowFullMode ? " & " : ""}
            {allowFullMode ? "Full Test" : ""}
          </span>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-12">
        <div className={isQuizSkill ? "md:col-span-5" : "md:col-span-6"}>
          <label
            className="mb-1 block text-xs font-semibold text-slate-700"
            htmlFor="exam-title-input"
          >
            Tiêu đề đề thi *
          </label>
          <input
            id="exam-title-input"
            disabled={isPublishedLocked}
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder={
              isQuizSkill
                ? "VD: Academic Vocabulary — Environment & Climate"
                : "VD: IELTS Reading Practice — Marine Biology"
            }
            className="lms-input h-10 w-full rounded-none border border-[var(--border-input)] px-3 text-sm"
          />
        </div>

        <div className="md:col-span-4">
          <label
            className="mb-1 block text-xs font-semibold text-slate-700"
            htmlFor="exam-skill-select"
          >
            Kỹ năng / Dạng bài IELTS
          </label>
          <select
            id="exam-skill-select"
            disabled={isPublishedLocked || isEditingExisting}
            value={skill}
            onChange={(e) => onSkillChange(e.target.value as ExamSkill)}
            className="lms-input h-10 w-full rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-3 text-sm"
          >
            <option value="READING">IELTS Reading (Passage)</option>
            <option value="LISTENING">IELTS Listening (Section + Audio)</option>
            <option value="VOCABULARY">Vocabulary (Trắc nghiệm Từ vựng)</option>
            <option value="GRAMMAR">Grammar (Trắc nghiệm Ngữ pháp)</option>
          </select>
        </div>

        <div className={isQuizSkill ? "md:col-span-3" : "md:col-span-2"}>
          <label
            className="mb-1 block text-xs font-semibold text-slate-700"
            htmlFor="exam-dur-input"
          >
            {isQuizSkill
              ? "Thời gian làm bài (phút, nhập 0 nếu không giới hạn)"
              : skill === "LISTENING" ? "Lượt đầu cả đề (phút)" : "Thời gian (phút)"}
          </label>
          <input
            id="exam-dur-input"
            type="number"
            min={isQuizSkill || skill === "LISTENING" ? 0 : 1}
            max={180}
            disabled={isPublishedLocked}
            value={durationMinutes}
            onChange={(e) => {
              const raw = Number(e.target.value);
              onDurationMinutesChange(
                isQuizSkill || skill === "LISTENING" ? Math.max(0, Number.isFinite(raw) ? raw : 0) : raw || 20,
              );
            }}
            className="lms-input h-10 w-full rounded-none border border-[var(--border-input)] px-3 text-sm tabular-nums"
          />
        </div>
      </div>

      {/* Purpose & Forecast Metadata */}
      <div className="grid gap-3 border-t border-[var(--border-subtle)] pt-3 md:grid-cols-12">
        <div className="md:col-span-4">
          <label
            className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
            htmlFor="exam-purpose-select"
          >
            Mục đích đề thi
          </label>
          <select
            id="exam-purpose-select"
            disabled={isPublishedLocked}
            value={purpose}
            onChange={(e) => onPurposeChange(e.target.value as ExamTestPurpose)}
            className="lms-input h-10 w-full rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-3 text-sm"
          >
            <option value="ASSIGNMENT">Bài tập</option>
            <option value="PRACTICE">Đề luyện tập</option>
            <option value="FORECAST">Đề dự đoán</option>
            <option value="MOCK_EXAM">Đề thi thử</option>
          </select>
        </div>

        {purpose === "FORECAST" && (
          <>
            <div className="md:col-span-3">
              <label
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
                htmlFor="exam-forecast-quarter-input"
              >
                Quý dự đoán
              </label>
              <input
                id="exam-forecast-quarter-input"
                disabled={isPublishedLocked}
                value={forecastQuarter}
                onChange={(e) => onForecastQuarterChange(e.target.value)}
                placeholder="VD: Q1 2026"
                className="lms-input h-10 w-full rounded-none border border-[var(--border-input)] px-3 text-sm"
              />
            </div>

            <div className="md:col-span-5">
              <label
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
                htmlFor="exam-forecast-images-input"
              >
                Ảnh đề dự đoán (URL, cách nhau dấu phẩy hoặc xuống dòng)
              </label>
              <textarea
                id="exam-forecast-images-input"
                rows={2}
                disabled={isPublishedLocked}
                value={forecastImageUrlsText}
                onChange={(e) => onForecastImageUrlsTextChange(e.target.value)}
                placeholder="https://.../page-1.png&#10;https://.../page-2.png"
                className="lms-input w-full rounded-none border border-[var(--border-input)] px-3 py-2 text-xs"
              />
            </div>
          </>
        )}
      </div>

      <details className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
        <summary className="cursor-pointer select-none text-xs font-semibold text-slate-700 hover:text-blue-700 dark:text-slate-300">
          Tùy chọn bổ sung (Mô tả
          {!isQuizSkill ? ", Độ khó, Tags, Chế độ thi, Hướng dẫn" : ""})
        </summary>
        <div className="mt-3 grid gap-3 border-t border-slate-200/80 pt-3 md:grid-cols-2 dark:border-slate-700">
          <div className={isQuizSkill ? "md:col-span-2" : ""}>
            <label
              className="mb-1 block text-xs font-semibold text-slate-700"
              htmlFor="exam-subtitle-input"
            >
              {isQuizSkill ? "Mô tả ngắn / Chủ đề" : "Mô tả ngắn"}
            </label>
            <input
              id="exam-subtitle-input"
              disabled={isPublishedLocked}
              value={subtitle}
              onChange={(e) => onSubtitleChange(e.target.value)}
              placeholder={
                isQuizSkill
                  ? "Chủ điểm từ vựng hoặc ngữ pháp trọng tâm..."
                  : "Ghi chú phạm vi hoặc kỹ năng trọng tâm..."
              }
              className="lms-input h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>

          {!isQuizSkill && (
            <>
              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="exam-diff-select"
                >
                  Độ khó
                </label>
                <select
                  id="exam-diff-select"
                  disabled={isPublishedLocked}
                  value={difficulty}
                  onChange={(e) => onDifficultyChange(e.target.value)}
                  className="lms-input h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="FOUNDATION">Nền tảng</option>
                  <option value="INTERMEDIATE">Trung cấp</option>
                  <option value="TARGET_65">Target 6.5</option>
                  <option value="TARGET_75_PLUS">Target 7.5+</option>
                </select>
              </div>

              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="exam-tags-input"
                >
                  Tags (cách nhau dấu phẩy)
                </label>
                <input
                  id="exam-tags-input"
                  disabled={isPublishedLocked}
                  value={tagsText}
                  onChange={(e) => onTagsTextChange(e.target.value)}
                  placeholder="Academic, Environment, True/False"
                  className="lms-input h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Chế độ thi cho phép
                </span>
                <div className="flex flex-wrap gap-4 pt-1 text-xs font-medium">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      disabled={isPublishedLocked}
                      checked={allowPartMode}
                      onChange={(e) => onAllowPartModeChange(e.target.checked)}
                    />
                    Part Practice
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      disabled={isPublishedLocked}
                      checked={allowFullMode}
                      onChange={(e) => onAllowFullModeChange(e.target.checked)}
                    />
                    Full Test
                  </label>
                </div>
              </div>

              <div className="md:col-span-2">
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="exam-inst-input"
                >
                  Hướng dẫn làm bài cho học viên
                </label>
                <textarea
                  id="exam-inst-input"
                  rows={2}
                  disabled={isPublishedLocked}
                  value={instructions}
                  onChange={(e) => onInstructionsChange(e.target.value)}
                  className="lms-input w-full rounded-lg border border-slate-300 p-2 text-sm"
                />
              </div>
            </>
          )}
        </div>
      </details>
    </Card>
  );
}
