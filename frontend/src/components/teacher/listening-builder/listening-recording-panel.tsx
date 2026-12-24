"use client";

import { Eye, Headphones, Plus, Trash2, Upload } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { resolveBackendMediaUrl } from "@/lib/api/client";
import { mediaApi } from "@/lib/api/endpoints/media";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { cn } from "@/lib/utils/cn";
import type { DraftPart } from "../exam-builder-types";

export const MAX_LISTENING_RECORDINGS = 4;

export interface ListeningRecordingTabsCardProps {
  parts: DraftPart[];
  safePartIdx: number;
  totalQuestions: number;
  groupStartNumbers: number[][];
  previewAudioUrl: Record<number, string>;
  isPublishedLocked: boolean;
  onSelectPartIdx: (idx: number) => void;
  onAddRecording: () => void;
  onOpenPreview: () => void;
}

export function ListeningRecordingTabsCard({
  parts,
  safePartIdx,
  totalQuestions,
  groupStartNumbers,
  previewAudioUrl,
  isPublishedLocked,
  onSelectPartIdx,
  onAddRecording,
  onOpenPreview,
}: ListeningRecordingTabsCardProps) {
  return (
    <Card className="space-y-4 border-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            2. Cấu trúc đề thi IELTS Listening ({parts.length}/{MAX_LISTENING_RECORDINGS}{" "}
            Recordings · {totalQuestions} câu)
          </h2>
          <p className="text-xs text-slate-600">
            Mỗi Recording quản lý tệp âm thanh riêng và các nhóm câu hỏi 2 cột đồng bộ (60% nội dung / 40% đáp án).
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={onOpenPreview}
          data-testid="listening-live-preview-btn"
        >
          <Eye className="h-4 w-4 text-blue-600" />
          Xem trước giao diện học sinh
        </Button>
      </div>

      {/* Recording 1 - 4 Pill Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        {parts.map((part, pIdx) => {
          const pStart = groupStartNumbers[pIdx]?.[0] ?? 1;
          const pCount = part.groups.reduce((s, g) => s + g.questions.length, 0);
          const isSelected = pIdx === safePartIdx;
          const hasAudio = Boolean(part.audioAssetId.trim() || previewAudioUrl[pIdx]);

          return (
            <button
              key={pIdx}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onSelectPartIdx(pIdx)}
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all",
                isSelected
                  ? "bg-blue-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200",
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  hasAudio ? "bg-emerald-400" : "bg-amber-400",
                )}
                title={hasAudio ? "Đã gắn audio" : "Chưa có file audio"}
              />
              <span>Recording {pIdx + 1}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                  isSelected ? "bg-blue-800 text-white" : "bg-white text-slate-600",
                )}
              >
                {pCount > 0 ? `Q${pStart}–${pStart + pCount - 1}` : "0 câu"}
              </span>
            </button>
          );
        })}

        {!isPublishedLocked && parts.length < MAX_LISTENING_RECORDINGS && (
          <button
            type="button"
            onClick={onAddRecording}
            className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-blue-300 bg-blue-50/60 px-3.5 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm Recording ({parts.length}/{MAX_LISTENING_RECORDINGS})
          </button>
        )}
      </div>
    </Card>
  );
}

export interface ListeningRecordingAudioPanelProps {
  activePart: DraftPart;
  safePartIdx: number;
  partsCount: number;
  isPublishedLocked: boolean;
  uploadPercent?: number;
  previewAudioSrc?: string;
  onDurationChange?: (minutes: number) => void;
  onUpdatePart: (updater: (part: DraftPart) => DraftPart) => void;
  onDeletePart: () => void;
  onAudioFileChange: (file: File | undefined) => void;
  onSetPreviewAudioUrl: (url: string) => void;
  onError: (msg: string) => void;
}

export function ListeningRecordingAudioPanel({
  activePart,
  safePartIdx,
  partsCount,
  isPublishedLocked,
  uploadPercent,
  previewAudioSrc,
  onDurationChange,
  onUpdatePart,
  onDeletePart,
  onAudioFileChange,
  onSetPreviewAudioUrl,
  onError,
}: ListeningRecordingAudioPanelProps) {
  return (
    <>
      {/* Recording Header & Delete Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
            <Headphones className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Recording {safePartIdx + 1}: {activePart.title}
            </h3>
            <p className="text-[11px] text-slate-500">
              Cài đặt tên phần nghe, tải file âm thanh riêng và biên soạn các nhóm câu hỏi.
            </p>
          </div>
        </div>

        {!isPublishedLocked && partsCount > 1 && (
          <Button size="sm" variant="ghost" onClick={onDeletePart}>
            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
            Xóa Recording {safePartIdx + 1}
          </Button>
        )}
      </div>

      {/* Recording Metadata (Title & Duration) */}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Tiêu đề Recording {safePartIdx + 1}
          </label>
          <input
            disabled={isPublishedLocked}
            value={activePart.title}
            placeholder={`Ví dụ: Recording ${safePartIdx + 1} — Accommodation Enquiry`}
            onChange={(e) => {
              const v = e.target.value;
              onUpdatePart((item) => ({ ...item, title: v }));
            }}
            className="lms-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="listening-part-duration" className="mb-1 block text-xs font-semibold text-slate-700">
            Lượt đầu khi làm riêng phần này (phút, 0 = không giới hạn)
          </label>
          <input
            type="number"
            min={0}
            max={180}
            disabled={isPublishedLocked}
            id="listening-part-duration"
            value={activePart.durationMinutes}
            onChange={(e) => {
              const v = Math.max(0, Number(e.target.value));
              if (onDurationChange) onDurationChange(v);
              else onUpdatePart((item) => ({ ...item, durationMinutes: v }));
            }}
            className="lms-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </div>

      {/* Dedicated Audio Upload & Live Player Area for this Recording */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <Headphones className="h-4 w-4 text-blue-700" />
            Tệp âm thanh Recording {safePartIdx + 1} (Bắt buộc)
          </div>
          {activePart.audioAssetId ? (
            <Badge variant="success">Asset: {activePart.audioAssetId}</Badge>
          ) : (
            <Badge variant="warning">Chưa gắn tệp âm thanh</Badge>
          )}
        </div>

        {!isPublishedLocked && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-blue-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-blue-700 shadow-2xs hover:bg-blue-50">
              <Upload className="h-3.5 w-3.5" />
              Tải tệp audio (MP3/WAV/M4A)
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => onAudioFileChange(e.target.files?.[0])}
              />
            </label>
            <input
              value={activePart.audioAssetId}
              placeholder="Hoặc nhập audioAssetId / đường dẫn /audio/... có sẵn"
              onChange={(e) => {
                const v = e.target.value;
                onUpdatePart((item) => ({ ...item, audioAssetId: v }));
              }}
              className="lms-input flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
          </div>
        )}

        {uploadPercent !== undefined && uploadPercent < 100 && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-medium text-blue-700">
              <span>Đang tải tệp âm thanh lên máy chủ &amp; Database...</span>
              <span>{uploadPercent}%</span>
            </div>
            <progress className="lms-progress h-2 w-full" value={uploadPercent} max={100} />
          </div>
        )}

        {previewAudioSrc ? (
          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
            <p className="mb-1.5 text-[11px] font-semibold text-slate-600">
              Nghe thử Recording {safePartIdx + 1}:
            </p>
            <audio controls src={previewAudioSrc} className="h-9 w-full" />
          </div>
        ) : activePart.audioAssetId.trim() ? (
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                void mediaApi
                  .getAudioPlayback(activePart.audioAssetId.trim())
                  .then((res) => {
                    if (res?.streamUrl) {
                      onSetPreviewAudioUrl(resolveBackendMediaUrl(res.streamUrl));
                    }
                  })
                  .catch((err) => {
                    onError(getFriendlyErrorMessage(err));
                  });
              }}
            >
              <Headphones className="h-3.5 w-3.5" />
              Nghe thử audio đã lưu
            </Button>
          </div>
        ) : null}

        <div className="grid gap-3 pt-1 text-xs sm:grid-cols-3">
          <label className="inline-flex min-h-9 items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              disabled={isPublishedLocked}
              checked={activePart.audioAllowPause}
              onChange={(e) => {
                const checked = e.target.checked;
                onUpdatePart((item) => ({ ...item, audioAllowPause: checked }));
              }}
            />
            Cho phép tạm dừng
          </label>
          <label className="inline-flex min-h-9 items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              disabled={isPublishedLocked}
              checked={activePart.audioAllowSeek}
              onChange={(e) => {
                const checked = e.target.checked;
                onUpdatePart((item) => ({ ...item, audioAllowSeek: checked }));
              }}
            />
            Cho phép tua thanh tiến độ
          </label>
          <input
            type="number"
            min={1}
            disabled={isPublishedLocked}
            placeholder="Giới hạn lượt nghe (trống = không giới hạn)"
            value={activePart.audioMaxPlayCount}
            onChange={(e) => {
              const v = e.target.value;
              onUpdatePart((item) => ({ ...item, audioMaxPlayCount: v }));
            }}
            className="lms-input rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Transcript / Audio Script (Chỉ giảng viên xem &amp; mở khóa cho học sinh khi đạt ≥ 70%)
          </label>
          <textarea
            rows={2}
            disabled={isPublishedLocked}
            value={activePart.transcript}
            placeholder="Nhập toàn văn lời thoại hội thoại / bài giảng..."
            onChange={(e) => {
              const v = e.target.value;
              onUpdatePart((item) => ({ ...item, transcript: v }));
            }}
            className="lms-input w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs"
          />
        </div>
      </div>
    </>
  );
}
