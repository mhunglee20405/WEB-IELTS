"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { resolveBackendMediaUrl, resolveDirectUploadUrl } from "@/lib/api/client";
import { dictationApi, mediaApi } from "@/lib/api/endpoints";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";
import { dictationKeys } from "@/lib/api/query-keys";
import type {
  DictationExerciseDetail,
  ExamDifficulty,
  ExamTestStatus,
} from "@/lib/api/types";
import { splitTranscriptIntoSentences } from "@/lib/dictation/dictation-engine";
import { isMockApiMode } from "@/lib/env";

interface DraftSentence {
  id?: string;
  text: string;
  startTime: string;
  endTime: string;
  audioAssetId?: string;
  audioPlaybackUrl?: string;
  translationVi: string;
}

export interface DictationExerciseEditorProps {
  initialExercise?: DictationExerciseDetail;
}

function createValidationError(message: string): ApiError {
  return new ApiError({
    statusCode: 400,
    code: "VALIDATION_ERROR",
    message,
  });
}

export function DictationExerciseEditor({
  initialExercise,
}: DictationExerciseEditorProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [persistedExerciseId, setPersistedExerciseId] = useState<string | undefined>(
    initialExercise?.id,
  );
  const effectiveExerciseId = initialExercise?.id ?? persistedExerciseId;
  const isEditing = Boolean(effectiveExerciseId);
  const isFormDirtyRef = useRef<boolean>(false);

  const [title, setTitle] = useState(initialExercise?.title ?? "");
  const [subtitle, setSubtitle] = useState(initialExercise?.subtitle ?? "");
  const [description, setDescription] = useState(initialExercise?.description ?? "");
  const [difficulty, setDifficulty] = useState<ExamDifficulty>(
    initialExercise?.difficulty ?? "INTERMEDIATE",
  );
  const [tagsText, setTagsText] = useState((initialExercise?.tags ?? []).join(", "));
  const [audioAssetId, setAudioAssetId] = useState(initialExercise?.audioAssetId ?? "");
  // Static/external URL only — NEVER store short-lived signed URLs here (H1)
  const [staticAudioUrl, setStaticAudioUrl] = useState(
    initialExercise?.audioAssetId ? "" : (initialExercise?.audioPlaybackUrl ?? ""),
  );
  const [previewAudioUrl, setPreviewAudioUrl] = useState(
    initialExercise?.audioPlaybackUrl
      ? resolveBackendMediaUrl(initialExercise.audioPlaybackUrl)
      : "",
  );
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [editRevision, setEditRevision] = useState<number | undefined>(
    initialExercise?.editRevision,
  );
  const [currentStatus, setCurrentStatus] = useState<ExamTestStatus | undefined>(
    initialExercise?.status,
  );
  const [hasUnpublishedDraft, setHasUnpublishedDraft] = useState<boolean>(
    Boolean(initialExercise?.hasUnpublishedDraft),
  );

  const [bulkTranscript, setBulkTranscript] = useState("");
  const [sentences, setSentences] = useState<DraftSentence[]>(() =>
    initialExercise && initialExercise.sentences.length > 0
      ? initialExercise.sentences.map((s) => ({
          id: s.id,
          text: s.text,
          startTime: s.startTime !== undefined ? String(s.startTime) : "",
          endTime: s.endTime !== undefined ? String(s.endTime) : "",
          audioAssetId: s.audioAssetId,
          audioPlaybackUrl: s.audioAssetId ? undefined : s.audioPlaybackUrl,
          translationVi: s.translationVi ?? "",
        }))
      : [{ text: "", startTime: "", endTime: "", translationVi: "" }],
  );

  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  // Resolve preview URL dynamically when editing an exercise with a managed audioAssetId
  useEffect(() => {
    if (!audioAssetId || previewAudioUrl) return;
    let cancelled = false;
    void mediaApi
      .getAudioPlayback(audioAssetId)
      .then((res) => {
        if (!cancelled && res.streamUrl) {
          setPreviewAudioUrl(resolveBackendMediaUrl(res.streamUrl));
        }
      })
      .catch(() => {
        // Ignore preview fetch failure
      });
    return () => {
      cancelled = true;
    };
  }, [audioAssetId, previewAudioUrl]);

  const buildPayload = () => {
    const cleanSentences = sentences
      .map((s, idx) => {
        const rawStart = s.startTime.trim();
        const rawEnd = s.endTime.trim();
        const hasStart = rawStart !== "";
        const hasEnd = rawEnd !== "";
        if (hasStart !== hasEnd) {
          throw createValidationError(
            `Câu ${idx + 1}: vui lòng nhập đầy đủ cả mốc Bắt đầu và Kết thúc (hoặc để trống cả hai).`,
          );
        }
        const parsedStart = hasStart ? Number(rawStart) : null;
        const parsedEnd = hasEnd ? Number(rawEnd) : null;
        if (hasStart && hasEnd) {
          if (
            !Number.isFinite(parsedStart) ||
            !Number.isFinite(parsedEnd) ||
            parsedStart! < 0
          ) {
            throw createValidationError(
              `Câu ${idx + 1}: mốc thời gian Bắt đầu và Kết thúc phải là số hữu hạn không âm.`,
            );
          }
          if (parsedEnd! <= parsedStart!) {
            throw createValidationError(
              `Câu ${idx + 1}: mốc Kết thúc phải lớn hơn mốc Bắt đầu.`,
            );
          }
        }
        return {
          ...(s.id ? { id: s.id } : {}),
          order: idx + 1,
          text: s.text.trim(),
          startTime: parsedStart,
          endTime: parsedEnd,
          audioAssetId: s.audioAssetId || null,
          audioPlaybackUrl: s.audioAssetId ? null : (s.audioPlaybackUrl?.trim() || null),
          translationVi: s.translationVi.trim() || null,
        };
      })
      .filter((s) => s.text.length > 0)
      .map((s, cleanIdx) => ({
        ...s,
        order: cleanIdx + 1,
      }));

    const resolvedExercisePlaybackUrl = audioAssetId ? null : (staticAudioUrl.trim() || null);
    const hasSharedExerciseAudio = Boolean(audioAssetId || resolvedExercisePlaybackUrl);

    // R9: Multi-sentence exercise sharing one audio file must specify startTime & endTime per sentence lacking its own audio
    if (hasSharedExerciseAudio && cleanSentences.length > 1) {
      for (const s of cleanSentences) {
        const hasOwnAudio = Boolean(s.audioAssetId || s.audioPlaybackUrl);
        if (!hasOwnAudio && (s.startTime === null || s.endTime === null)) {
          throw createValidationError(
            `Câu ${s.order}: bài nhiều câu dùng chung 1 tệp âm thanh bắt buộc nhập đầy đủ mốc Bắt đầu và Kết thúc.`,
          );
        }
      }
    }

    return {
      title: title.trim(),
      subtitle: subtitle.trim() || null,
      description: description.trim() || null,
      difficulty,
      tags: tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      audioAssetId: audioAssetId || null,
      // H1: Never send short-lived signed URLs into audioPlaybackUrl!
      audioPlaybackUrl: resolvedExercisePlaybackUrl,
      sentences: cleanSentences,
      ...(isEditing && editRevision !== undefined
        ? { expectedEditRevision: editRevision }
        : {}),
    };
  };

  const syncEditorWithSavedDetail = useCallback((saved: DictationExerciseDetail) => {
    isFormDirtyRef.current = false;
    setPersistedExerciseId(saved.id);
    setTitle(saved.title);
    setSubtitle(saved.subtitle ?? "");
    setDescription(saved.description ?? "");
    setDifficulty(saved.difficulty);
    setTagsText((saved.tags ?? []).join(", "));
    setAudioAssetId(saved.audioAssetId ?? "");
    setStaticAudioUrl(saved.audioAssetId ? "" : (saved.audioPlaybackUrl ?? ""));
    if (!saved.audioAssetId) {
      setPreviewAudioUrl(
        saved.audioPlaybackUrl ? resolveBackendMediaUrl(saved.audioPlaybackUrl) : "",
      );
    }
    setEditRevision(saved.editRevision);
    setCurrentStatus(saved.status);
    setHasUnpublishedDraft(Boolean(saved.hasUnpublishedDraft));
    setSentences(
      saved.sentences.map((s) => ({
        id: s.id,
        text: s.text,
        startTime: s.startTime !== undefined ? String(s.startTime) : "",
        endTime: s.endTime !== undefined ? String(s.endTime) : "",
        audioAssetId: s.audioAssetId,
        audioPlaybackUrl: s.audioAssetId ? undefined : s.audioPlaybackUrl,
        translationVi: s.translationVi ?? "",
      })),
    );
  }, []);

  // FR-H3: Adopt fresher server detail when background refetch delivers a newer editRevision while form is clean
  useEffect(() => {
    if (!initialExercise) return;
    const incomingRev = initialExercise.editRevision ?? 1;
    const localRev = editRevision ?? 0;
    if (incomingRev <= localRev || isFormDirtyRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!isFormDirtyRef.current) {
        syncEditorWithSavedDetail(initialExercise);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editRevision, initialExercise, syncEditorWithSavedDetail]);

  const saveMutation = useMutation({
    mutationFn: async (vars: {
      publishAfterSave: boolean;
      build: typeof buildPayload;
      currentExerciseId: string | undefined;
    }) => {
      const payload = vars.build();
      if (!payload.title) {
        throw createValidationError("Vui lòng nhập tiêu đề bài nghe chép chính tả.");
      }
      if (payload.sentences.length === 0) {
        throw createValidationError("Vui lòng nhập ít nhất 1 câu nghe chép.");
      }

      const wasCreatingNew = !vars.currentExerciseId;
      const saved = vars.currentExerciseId
        ? await dictationApi.teacherUpdate(vars.currentExerciseId, payload)
        : await dictationApi.teacherCreate(payload);

      // FR-H3: Immediately sync local ID, sentence IDs, and editRevision after Step 1 succeeds
      // so a partial failure in Step 2 (teacherPublish) never creates duplicate exercises or 409 lockouts!
      syncEditorWithSavedDetail(saved);
      queryClient.setQueryData(dictationKeys.teacherDetail(saved.id), saved);
      if (wasCreatingNew && !initialExercise) {
        router.replace(`/teacher/dictation/${encodeURIComponent(saved.id)}/edit`);
      }

      if (vars.publishAfterSave) {
        const published = await dictationApi.teacherPublish(saved.id);
        queryClient.setQueryData(dictationKeys.teacherDetail(published.id), published);
        return published;
      }
      return saved;
    },
    onSuccess: (saved, vars) => {
      syncEditorWithSavedDetail(saved);
      queryClient.setQueryData(dictationKeys.teacherDetail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: dictationKeys.root });
      setBanner({
        type: "success",
        text: vars.publishAfterSave
          ? `Đã lưu và xuất bản bài "${saved.title}".`
          : saved.status === "PUBLISHED" || saved.hasUnpublishedDraft
            ? `Đã lưu bản nháp chỉnh sửa cho bài "${saved.title}" (bản đang xuất bản của học viên chưa bị thay đổi cho đến khi bấm Xuất bản).`
            : `Đã lưu bản nháp "${saved.title}".`,
      });
    },
    onError: (err) => {
      setBanner({ type: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const handleAudioFileChange = async (file: File | undefined) => {
    if (!file) return;
    setIsUploadingAudio(true);
    setBanner(null);
    try {
      const init = await mediaApi.initAudioUpload({
        filename: file.name,
        mimeType: file.type || "audio/mpeg",
        sizeBytes: file.size,
      });

      if (!isMockApiMode()) {
        const uploadTarget = resolveDirectUploadUrl(init.uploadUrl);
        const res = await fetch(uploadTarget, {
          method: "PUT",
          headers: { "Content-Type": file.type || "audio/mpeg" },
          body: file,
        });
        if (!res.ok) {
          throw new Error(`Tải tệp âm thanh lên thất bại (HTTP ${res.status}).`);
        }
        await mediaApi.completeAudioUpload({
          assetId: init.assetId,
        });
      }

      // H1: Persist ONLY assetId; keep signed playback URL strictly in previewAudioUrl!
      setAudioAssetId(init.assetId);
      setStaticAudioUrl("");
      const playback = await mediaApi.getAudioPlayback(init.assetId);
      if (playback.streamUrl) {
        setPreviewAudioUrl(resolveBackendMediaUrl(playback.streamUrl));
      }
      setBanner({ type: "success", text: `Đã tải lên tệp audio "${file.name}".` });
    } catch (err) {
      setBanner({ type: "error", text: getFriendlyErrorMessage(err) });
    } finally {
      setIsUploadingAudio(false);
    }
  };

  const handleClearAudio = () => {
    setAudioAssetId("");
    setStaticAudioUrl("");
    setPreviewAudioUrl("");
  };

  const handleAutoSplit = () => {
    const split = splitTranscriptIntoSentences(bulkTranscript);
    if (split.length === 0) return;
    setSentences(
      split.map((text) => ({
        text,
        startTime: "",
        endTime: "",
        translationVi: "",
      })),
    );
    setBulkTranscript("");
    setBanner({
      type: "success",
      text: `Đã tách tự động thành ${split.length} câu nghe chép.`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/teacher/dictation"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Danh sách bài Dictation
        </Link>
        {initialExercise && (
          <div className="flex items-center gap-2">
            {hasUnpublishedDraft && (
              <Badge variant="warning">Có bản nháp chưa xuất bản</Badge>
            )}
            <Badge variant={currentStatus === "PUBLISHED" ? "success" : "warning"}>
              {currentStatus === "PUBLISHED"
                ? "Đang xuất bản"
                : currentStatus ?? initialExercise.status}
            </Badge>
          </div>
        )}
      </div>

      {banner && (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={
            banner.type === "success"
              ? "flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800"
              : "rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800"
          }
        >
          {banner.type === "success" && (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      <Card className="space-y-4">
        <h2 className="text-base font-bold text-slate-900">Thông tin bài nghe chép</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Tiêu đề bài luyện *
            </label>
            <input
              value={title}
              onChange={(e) => {
                isFormDirtyRef.current = true;
                setTitle(e.target.value);
              }}
              placeholder="VD: IELTS Listening Part 1 — Hotel Reservation"
              className="lms-input w-full"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Mô tả ngắn
            </label>
            <input
              value={subtitle}
              onChange={(e) => {
                isFormDirtyRef.current = true;
                setSubtitle(e.target.value);
              }}
              placeholder="VD: Luyện nghe chép số điện thoại và thông tin đặt phòng"
              className="lms-input w-full"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Trình độ
            </label>
            <select
              value={difficulty}
              onChange={(e) => {
                isFormDirtyRef.current = true;
                setDifficulty(e.target.value as ExamDifficulty);
              }}
              className="lms-input w-full"
            >
              <option value="FOUNDATION">Nền tảng (5.0–5.5)</option>
              <option value="INTERMEDIATE">Trung cấp (6.0)</option>
              <option value="TARGET_65">Mục tiêu 6.5</option>
              <option value="TARGET_75_PLUS">Nâng cao 7.5+</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Thẻ chủ đề (phân cách bởi dấu phẩy)
            </label>
            <input
              value={tagsText}
              onChange={(e) => {
                isFormDirtyRef.current = true;
                setTagsText(e.target.value);
              }}
              placeholder="Listening Part 1, Academic, Environment"
              className="lms-input w-full"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Tệp Audio (tuỳ chọn — nếu bỏ trống hệ thống tự phát giọng đọc chuẩn)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {isUploadingAudio ? "Đang tải lên..." : "Tải file MP3/WAV"}
                <input
                  type="file"
                  accept="audio/*"
                  className="sr-only"
                  disabled={isUploadingAudio}
                  onChange={(e) => void handleAudioFileChange(e.target.files?.[0])}
                />
              </label>
              {previewAudioUrl && (
                <>
                  <audio
                    controls
                    src={previewAudioUrl}
                    className="h-9 max-w-[200px]"
                  />
                  <button
                    type="button"
                    aria-label="Gỡ tệp audio"
                    onClick={handleClearAudio}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Ghi chú / Hướng dẫn thêm
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => {
                isFormDirtyRef.current = true;
                setDescription(e.target.value);
              }}
              className="lms-input w-full"
            />
          </div>
        </div>
      </Card>

      <Card className="space-y-3 border-indigo-200 bg-indigo-50/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-[#5538EE]" aria-hidden="true" />
              Tách nhanh đoạn văn (Transcript) thành từng câu
            </h2>
            <p className="text-xs text-slate-600">
              Dán toàn bộ đoạn tiếng Anh vào ô bên dưới rồi bấm &ldquo;Tách câu tự động&rdquo;.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!bulkTranscript.trim()}
            onClick={handleAutoSplit}
          >
            Tách câu tự động
          </Button>
        </div>
        <textarea
          rows={3}
          value={bulkTranscript}
          onChange={(e) => setBulkTranscript(e.target.value)}
          placeholder="Dán đoạn hội thoại hoặc bài giảng tiếng Anh vào đây..."
          className="lms-input w-full bg-white text-sm"
        />
      </Card>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Danh sách câu nghe chép ({sentences.length} câu)
          </h2>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              setSentences((prev) => [
                ...prev,
                { text: "", startTime: "", endTime: "", translationVi: "" },
              ])
            }
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Thêm câu
          </Button>
        </div>

        <div className="space-y-3">
          {sentences.map((row, idx) => (
            <div
              key={row.id ?? `new-${idx}`}
              className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 items-center rounded bg-slate-900 px-2 font-mono text-xs font-bold text-white">
                    Câu {idx + 1}
                  </span>
                  {(row.audioAssetId || row.audioPlaybackUrl) && (
                    <Badge variant="info">Có audio riêng</Badge>
                  )}
                </div>
                {sentences.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Xóa câu ${idx + 1}`}
                    onClick={() =>
                      setSentences((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Xóa
                  </button>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nội dung câu tiếng Anh chuẩn *
                </label>
                <input
                  value={row.text}
                  onChange={(e) =>
                    setSentences((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, text: e.target.value } : item,
                      ),
                    )
                  }
                  placeholder="VD: Welcome to the university library orientation desk."
                  className="lms-input w-full bg-white text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Bản dịch tiếng Việt (hiện sau khi chép đúng)
                  </label>
                  <input
                    value={row.translationVi}
                    onChange={(e) =>
                      setSentences((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, translationVi: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Tuỳ chọn..."
                    className="lms-input w-full bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Bắt đầu (giây)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={row.startTime}
                    onChange={(e) =>
                      setSentences((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, startTime: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="VD: 0"
                    className="lms-input w-full bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kết thúc (giây)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={row.endTime}
                    onChange={(e) =>
                      setSentences((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, endTime: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="VD: 4.5"
                    className="lms-input w-full bg-white text-xs"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {(currentStatus ?? initialExercise?.status) === "PUBLISHED" ? (
          <p className="text-xs text-slate-600">
            <strong>Lưu bản nháp</strong> sẽ giữ thay đổi ở chế độ nháp riêng, không ảnh hưởng bản học viên đang làm cho đến khi bấm <strong>Lưu &amp; Xuất bản</strong>.
          </p>
        ) : (
          <div />
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={isUploadingAudio}
            loading={saveMutation.isPending}
            onClick={() =>
              saveMutation.mutate({
                publishAfterSave: false,
                build: buildPayload,
                currentExerciseId: effectiveExerciseId,
              })
            }
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            Lưu bản nháp
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={isUploadingAudio}
            loading={saveMutation.isPending}
            onClick={() =>
              saveMutation.mutate({
                publishAfterSave: true,
                build: buildPayload,
                currentExerciseId: effectiveExerciseId,
              })
            }
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {(currentStatus ?? initialExercise?.status) === "PUBLISHED"
              ? "Lưu & Cập nhật bản xuất bản"
              : "Lưu & Xuất bản cho học viên"}
          </Button>
        </div>
      </div>
    </div>
  );
}
