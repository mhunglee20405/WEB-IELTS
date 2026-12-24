"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Plus,
  Save,
} from "lucide-react";
import { Badge, Button, Card, ConfirmDialog } from "@/components/ui";
import { resolveBackendMediaUrl } from "@/lib/api/client";
import { mediaApi } from "@/lib/api/endpoints/media";
import { teacherExamTestsApi } from "@/lib/api/endpoints/teacher-exam-tests";
import { vocabularyApi } from "@/lib/api/endpoints/vocabulary";
import { extractApiErrorDetails, getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys } from "@/lib/api/query-keys";
import type {
  ExamDifficulty,
  ExamMode,
  ExamSkill,
  ExamTestDetailAuthoring,
  ExamTestPurpose,
  ValidateExamTestResponse,
} from "@/lib/api/types";
import {
  buildDraftPartPayload,
  createEmptyDraftPart,
  toDraftPart,
  type DraftPart,
  type DraftPassageVocab,
} from "./exam-builder-types";
import { ExamMetadataSection } from "./exam-builder/exam-metadata-section";
import { QuestionGroupEditor } from "./exam-builder/question-group-editor";
import { ReadingPassageEditor } from "./exam-builder/reading-passage-editor";
import { ListeningTestBuilder } from "./listening-test-builder";
import { QuizTestBuilder } from "./quiz-test-builder";

const VOCAB_SYNC_WARNING_MESSAGE =
  "Đã lưu đề thi, nhưng đồng bộ danh sách từ vựng Passage gặp lỗi — vui lòng lưu lại phần từ vựng.";

export function ExamTestBuilder({
  initialTest,
}: {
  initialTest?: ExamTestDetailAuthoring;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isEditingExisting = Boolean(initialTest);
  const isPublishedLocked = false;

  const [title, setTitle] = useState(initialTest?.title ?? "");
  const [subtitle, setSubtitle] = useState(initialTest?.subtitle ?? "");
  const [skill, setSkill] = useState<ExamSkill>(initialTest?.skill ?? "READING");
  const [purpose, setPurpose] = useState<ExamTestPurpose>(
    initialTest?.purpose ?? "PRACTICE",
  );
  const [forecastQuarter, setForecastQuarter] = useState(
    initialTest?.forecastQuarter ?? "",
  );
  const [forecastImageUrlsText, setForecastImageUrlsText] = useState(
    (initialTest?.forecastImageUrls ?? []).join("\n"),
  );
  const [difficulty, setDifficulty] = useState<string>(
    initialTest?.difficulty ?? "TARGET_65",
  );
  const [tagsText, setTagsText] = useState((initialTest?.tags ?? []).join(", "));
  const [retryMinutes, setRetryMinutes] = useState((initialTest?.retryDurationSeconds ?? 0) / 60);
  const [durationMinutes, setDurationMinutes] = useState(
    initialTest ? Math.max(0, Math.round(initialTest.totalDurationSeconds / 60)) : 20,
  );
  const isQuizSkill = skill === "VOCABULARY" || skill === "GRAMMAR";
  const [allowPartMode, setAllowPartMode] = useState(
    initialTest?.allowedModes.includes("PART") ?? true,
  );
  const [allowFullMode, setAllowFullMode] = useState(
    initialTest?.allowedModes.includes("FULL") ?? false,
  );
  const [instructions, setInstructions] = useState(initialTest?.instructions ?? "");
  const [parts, setParts] = useState<DraftPart[]>(() =>
    initialTest && initialTest.parts.length > 0
      ? initialTest.parts.map(toDraftPart)
      : [createEmptyDraftPart(initialTest?.skill ?? "READING", 0)],
  );

  const [contentDirty, setDirty] = useState(false);
  const publishedPartTimings = parts.flatMap((part) => {
    if (skill !== "LISTENING" || !part.id) return [];
    const original = initialTest?.parts.find((p) => p.id === part.id);
    if (!original || Math.round((original.durationSeconds ?? 1200) / 60) === part.durationMinutes) return [];
    return [{ id: part.id, durationSeconds: part.durationMinutes * 60 }];
  });
  const dirty = contentDirty || publishedPartTimings.length > 0 || (skill === "LISTENING" && (
    retryMinutes * 60 !== (initialTest?.retryDurationSeconds ?? 0) ||
    durationMinutes !== (initialTest ? Math.round(initialTest.totalDurationSeconds / 60) : 20)
  ));
  const [uploadPercent, setUploadPercent] = useState<Record<number, number>>({});
  const [previewAudioUrl, setPreviewAudioUrl] = useState<Record<number, string>>(() => {
    const initial: Record<number, string> = {};
    (initialTest?.parts ?? []).forEach((p, idx) => {
      const rawUrl = p.audioAsset?.playbackUrl;
      if (rawUrl) {
        initial[idx] = resolveBackendMediaUrl(rawUrl);
      }
    });
    return initial;
  });
  const [validationResult, setValidationResult] = useState<ValidateExamTestResponse | null>(
    null,
  );
  const [statusBanner, setStatusBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [vocabSyncWarning, setVocabSyncWarning] = useState<string | null>(null);
  const [confirmNewVersionOpen, setConfirmNewVersionOpen] = useState(false);
  const [isCreatingNewVersion, setIsCreatingNewVersion] = useState(false);
  const vocabFlushersRef = useRef<
    Record<number, (() => DraftPassageVocab[] | null) | null>
  >({});

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty && !isPublishedLocked) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, isPublishedLocked]);

  useEffect(() => {
    if (!initialTest || initialTest.skill !== "READING") return;
    let cancelled = false;
    void Promise.all(
      initialTest.parts.map(async (p) => {
        try {
          const res = await vocabularyApi.getTeacherPassageVocabs(p.id);
          return { partId: p.id, items: res.items };
        } catch {
          return null;
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      const byPartId = new Map<string, DraftPart["vocabs"]>();
      results.forEach((entry) => {
        if (!entry) return;
        byPartId.set(
          entry.partId,
          entry.items.map((v) => ({
            id: v.id,
            word: v.word,
            partOfSpeech: v.partOfSpeech,
            ipa: v.ipa ?? "",
            meaningVi: v.meaningVi,
            paraphraseNote: v.paraphraseNote ?? "",
            contextSentence: v.contextSentence ?? "",
          })),
        );
      });
      if (byPartId.size > 0) {
        setParts((prev) =>
          prev.map((part) =>
            part.id && byPartId.has(part.id) && part.vocabs === undefined
              ? { ...part, vocabs: byPartId.get(part.id) }
              : part,
          ),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialTest]);

  const markDirty = () => {
    setDirty(true);
    setStatusBanner(null);
    setVocabSyncWarning(null);
  };

  const validateTiming = () => {
    if (!Number.isInteger(durationMinutes) || durationMinutes < 0 || durationMinutes > 180) {
      throw new Error("Thời gian làm bài phải là số phút nguyên từ 0 đến 180.");
    }
    if (skill !== "LISTENING") return;
    if (!Number.isInteger(retryMinutes) || retryMinutes < 0 || retryMinutes > 1440) {
      throw new Error("Thời gian làm lại phải là số phút nguyên từ 0 đến 1440.");
    }
    if (parts.some(({ durationMinutes: value }) => !Number.isInteger(value) || value < 0 || value > 180)) {
      throw new Error("Thời gian mỗi phần phải là số phút nguyên từ 0 đến 180.");
    }
  };

  const timingMutation = useMutation({
    mutationFn: async () => {
      validateTiming();
      if (!initialTest) throw new Error("Chưa có đề đã xuất bản.");
      await teacherExamTestsApi.update(initialTest.id, {
        fullDurationSeconds: durationMinutes * 60,
        retryDurationSeconds: retryMinutes * 60,
        publishedPartTimings,
      });
      await queryClient.invalidateQueries({ queryKey: examKeys.teacherTestDetail(initialTest.id) });
      void queryClient.invalidateQueries({ queryKey: examKeys.teacherBankRoot });
    },
  });

  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      validateTiming();
      setVocabSyncWarning(null);
      if (title.trim().length < 3) {
        throw new Error("Tiêu đề đề thi phải có tối thiểu 3 ký tự.");
      }
      const allowedModes: ExamMode[] = isQuizSkill ? ["FULL"] : [];
      if (!isQuizSkill) {
        if (allowPartMode) allowedModes.push("PART");
        if (allowFullMode) allowedModes.push("FULL");
        if (allowedModes.length === 0) {
          allowedModes.push("PART");
        }
      }
      const parsedTags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const parsedForecastImages =
        purpose === "FORECAST"
          ? forecastImageUrlsText
              .split(/[\n,]+/)
              .map((u) => u.trim())
              .filter(Boolean)
          : undefined;
      const resolvedForecastQuarter =
        purpose === "FORECAST" ? forecastQuarter.trim() || undefined : undefined;

      let testId = initialTest?.id;
      if (!testId) {
        const created = await teacherExamTestsApi.create({
          title: title.trim(),
          subtitle: subtitle.trim() || undefined,
          skill,
          purpose,
          forecastQuarter: resolvedForecastQuarter,
          forecastImageUrls: parsedForecastImages,
          difficulty: difficulty as ExamDifficulty,
          tags: parsedTags,
          totalDurationSeconds: durationMinutes * 60,
          retryDurationSeconds: skill === "LISTENING" ? retryMinutes * 60 : undefined,
          allowedModes,
          instructions: instructions.trim() || undefined,
        });
        testId = created.id;
        for (let i = 0; i < parts.length; i++) {
          await teacherExamTestsApi.createPart(
            testId,
            buildDraftPartPayload(parts, skill, parts[i]!, i, parts[i]!.id),
          );
        }
      } else {
        await teacherExamTestsApi.update(testId, {
          title: title.trim(),
          subtitle: subtitle.trim() || undefined,
          purpose,
          forecastQuarter: resolvedForecastQuarter,
          forecastImageUrls: parsedForecastImages,
          difficulty,
          tags: parsedTags,
          totalDurationSeconds: durationMinutes * 60,
          retryDurationSeconds: skill === "LISTENING" ? retryMinutes * 60 : undefined,
          allowedModes,
          instructions: instructions.trim() || undefined,
        });
        await teacherExamTestsApi.replaceStructure(
          testId,
          parts.map((p, i) => buildDraftPartPayload(parts, skill, p, i, p.id)),
        );
      }

      const savedDetail = await teacherExamTestsApi.getById(testId);
      let vocabSyncFailed = false;
      const syncedVocabsByPartIndex = new Map<number, DraftPart["vocabs"]>();
      if (skill === "READING") {
        for (let i = 0; i < savedDetail.parts.length; i++) {
          const savedPart = savedDetail.parts[i];
          const flushedVocabs = vocabFlushersRef.current[i]?.();
          const draftVocabs =
            flushedVocabs && (flushedVocabs.length > 0 || parts[i]?.vocabs !== undefined)
              ? flushedVocabs
              : parts[i]?.vocabs;
          if (savedPart && draftVocabs !== undefined) {
            try {
              const syncRes = await vocabularyApi.syncTeacherPassageVocabs(savedPart.id, {
                testId: savedDetail.id,
                partNumber: savedPart.partNumber,
                items: draftVocabs.map((v) => ({
                  ...(v.id ? { id: v.id } : {}),
                  word: v.word.trim(),
                  partOfSpeech: v.partOfSpeech,
                  ipa: v.ipa.trim() || undefined,
                  meaningVi: v.meaningVi.trim(),
                  paraphraseNote: v.paraphraseNote.trim() || undefined,
                  contextSentence: v.contextSentence.trim() || undefined,
                })),
              });
              syncedVocabsByPartIndex.set(
                i,
                syncRes.items.map((item) => ({
                  id: item.id,
                  word: item.word,
                  partOfSpeech: item.partOfSpeech,
                  ipa: item.ipa ?? "",
                  meaningVi: item.meaningVi,
                  paraphraseNote: item.paraphraseNote ?? "",
                  contextSentence: item.contextSentence ?? "",
                })),
              );
            } catch {
              vocabSyncFailed = true;
            }
          }
        }
      }
      if (vocabSyncFailed) {
        setVocabSyncWarning(VOCAB_SYNC_WARNING_MESSAGE);
      }

      return { savedDetail, syncedVocabsByPartIndex };
    },
    onSuccess: ({ savedDetail: saved, syncedVocabsByPartIndex }) => {
      setDirty(false);
      setValidationResult(null);
      setParts((prev) =>
        prev.map((draftPart, idx) => {
          const serverPart = saved.parts[idx];
          const syncedVocabs = syncedVocabsByPartIndex.get(idx);
          return {
            ...draftPart,
            ...(serverPart ? { id: serverPart.id } : {}),
            ...(syncedVocabs !== undefined ? { vocabs: syncedVocabs } : {}),
          };
        }),
      );
      void queryClient.invalidateQueries({ queryKey: examKeys.teacherBankRoot });
      queryClient.setQueryData(examKeys.teacherTestDetail(saved.id), saved);
      setStatusBanner({
        type: "success",
        text: "Đã lưu bản nháp đề thi thành công.",
      });
      if (!isEditingExisting) {
        router.replace(`/teacher/question-bank/${encodeURIComponent(saved.id)}/edit`);
      }
    },
    onError: (err) => {
      const details = extractApiErrorDetails(err);
      if (details.length > 0) {
        setValidationResult({
          valid: false,
          errors: details.map((message) => ({ message })),
          warnings: [],
        });
        setStatusBanner({
          type: "error",
          text: `Chưa thể lưu đề thi — vui lòng hoàn thiện ${details.length} mục bên dưới.`,
        });
        return;
      }
      setStatusBanner({
        type: "error",
        text: getFriendlyErrorMessage(err),
      });
    },
  });

  const validateAndPublishMutation = useMutation({
    mutationFn: async (alsoPublish: boolean) => {
      const { savedDetail: saved } = await saveDraftMutation.mutateAsync();
      const validation = await teacherExamTestsApi.validate(saved.id);
      setValidationResult(validation);
      if (!validation.valid) {
        return { saved, validation, published: false };
      }
      if (alsoPublish) {
        const pub = await teacherExamTestsApi.publish(saved.id);
        return { saved: pub, validation, published: true };
      }
      return { saved, validation, published: false };
    },
    onSuccess: ({ saved, validation, published }) => {
      void queryClient.invalidateQueries({ queryKey: examKeys.teacherBankRoot });
      queryClient.setQueryData(examKeys.teacherTestDetail(saved.id), saved);
      if (!validation.valid) {
        setStatusBanner({
          type: "error",
          text: `Chưa thể xuất bản đề thi — vui lòng hoàn thiện ${validation.errors.length} mục bên dưới.`,
        });
        return;
      }
      setStatusBanner({
        type: "success",
        text:
          initialTest?.status === "PUBLISHED"
            ? "Đã cập nhật đề thi thành công!"
            : "Đã xuất bản đề thi thành công! Học viên có thể làm bài ngay.",
      });
      if (published) {
        router.refresh();
      }
    },
    onError: (err) => {
      const details = extractApiErrorDetails(err);
      if (details.length > 0) {
        setValidationResult({
          valid: false,
          errors: details.map((message) => ({ message })),
          warnings: [],
        });
        setStatusBanner({
          type: "error",
          text: `Chưa thể xuất bản đề thi — vui lòng hoàn thiện ${details.length} mục bên dưới.`,
        });
        return;
      }
      setStatusBanner({
        type: "error",
        text: getFriendlyErrorMessage(err),
      });
    },
  });

  const handleAudioFileChange = async (partIdx: number, file: File | undefined) => {
    if (!file || isPublishedLocked) return;
    try {
      setStatusBanner(null);
      const uploaded = await teacherExamTestsApi.uploadListeningAudio(file, {
        onProgress: (pct) => setUploadPercent((prev) => ({ ...prev, [partIdx]: pct })),
      });
      setParts((prev) =>
        prev.map((p, i) => (i === partIdx ? { ...p, audioAssetId: uploaded.assetId } : p)),
      );
      markDirty();
      const playback = await mediaApi.getAudioPlayback(uploaded.assetId).catch(() => null);
      if (playback?.streamUrl) {
        setPreviewAudioUrl((prev) => ({
          ...prev,
          [partIdx]: resolveBackendMediaUrl(playback.streamUrl),
        }));
      }
      setStatusBanner({
        type: "success",
        text: `Đã tải lên tệp audio "${uploaded.filename}" thành công (Asset: ${uploaded.assetId}).`,
      });
    } catch (err) {
      setStatusBanner({ type: "error", text: getFriendlyErrorMessage(err) });
    }
  };

  const runCreateNewVersion = async (saveDirtyFirst: boolean) => {
    if (!initialTest) return;
    setIsCreatingNewVersion(true);
    try {
      if (saveDirtyFirst && dirty) {
        await saveDraftMutation.mutateAsync();
      }
      const cloned = await teacherExamTestsApi.newVersion(initialTest.id);
      setConfirmNewVersionOpen(false);
      void queryClient.invalidateQueries({ queryKey: examKeys.teacherBankRoot });
      router.replace(`/teacher/question-bank/${encodeURIComponent(cloned.id)}/edit`);
    } catch (err) {
      setConfirmNewVersionOpen(false);
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : getFriendlyErrorMessage(err),
      });
    } finally {
      setIsCreatingNewVersion(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/teacher/question-bank"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Quay lại Kho đề thi
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {dirty && !isPublishedLocked && (
            <Badge variant="warning">Chưa lưu thay đổi</Badge>
          )}
          {initialTest && (
            <>
              <Badge variant={initialTest.status === "PUBLISHED" ? "success" : "warning"}>
                {initialTest.status} · v{initialTest.version}
              </Badge>
              <Link
                href={`/teacher/question-bank/${encodeURIComponent(initialTest.id)}/preview`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" />
                Xem trước
              </Link>
            </>
          )}
        </div>
      </div>

      {initialTest?.status === "PUBLISHED" && (
        <Card className="rounded-none border-[var(--brand-primary)]/40 bg-[var(--semantic-info-bg)] py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--semantic-info)]">
              {initialTest.hasDraft && initialTest.draftVersion
                ? `Đang dùng phiên bản v${initialTest.activeVersion ?? initialTest.version} · có nháp v${initialTest.draftVersion}. Nhấn "Lưu bản nháp" để tiếp tục soạn nháp, hoặc "Xuất bản phiên bản mới" để áp dụng ngay.`
                : `Đề thi đang ở trạng thái Xuất bản (v${initialTest.activeVersion ?? initialTest.version} đang dùng). Nhấn "Lưu bản nháp" để lưu tạm trước khi "Xuất bản phiên bản mới", hoặc nhân bản sang bản nháp mới độc lập.`}
            </p>
            <Button
              size="sm"
              variant="secondary"
              loading={isCreatingNewVersion}
              onClick={() => {
                if (dirty) {
                  setConfirmNewVersionOpen(true);
                  return;
                }
                void runCreateNewVersion(false);
              }}
            >
              Tạo phiên bản nháp mới (v{(initialTest.activeVersion ?? initialTest.version) + 1})
            </Button>
          </div>
        </Card>
      )}

      {statusBanner && (
        <div
          role="status"
          aria-live="polite"
          className={
            statusBanner.type === "success"
              ? "flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
              : "flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900"
          }
        >
          {statusBanner.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {vocabSyncWarning && (
        <div
          role="alert"
          data-testid="vocab-sync-warning-banner"
          className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>{vocabSyncWarning}</span>
        </div>
      )}

      {validationResult && validationResult.errors.length > 0 && (
        <Card className="border-rose-200 bg-rose-50/40">
          <h2 className="text-sm font-bold text-rose-900">
            Vui lòng hoàn thiện {validationResult.errors.length} mục sau:
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-800">
            {validationResult.errors.map((err, idx) => (
              <li key={idx}>{err.message}</li>
            ))}
          </ul>
        </Card>
      )}

      <ExamMetadataSection
        title={title}
        subtitle={subtitle}
        skill={skill}
        purpose={purpose}
        forecastQuarter={forecastQuarter}
        forecastImageUrlsText={forecastImageUrlsText}
        difficulty={difficulty}
        tagsText={tagsText}
        durationMinutes={durationMinutes}
        allowPartMode={allowPartMode}
        allowFullMode={allowFullMode}
        instructions={instructions}
        isQuizSkill={isQuizSkill}
        isEditingExisting={isEditingExisting}
        isPublishedLocked={isPublishedLocked}
        onTitleChange={(v) => {
          setTitle(v);
          markDirty();
        }}
        onSubtitleChange={(v) => {
          setSubtitle(v);
          markDirty();
        }}
        onSkillChange={(nextSkill) => {
          setSkill(nextSkill);
          setParts([createEmptyDraftPart(nextSkill, 0)]);
          if (nextSkill === "LISTENING") {
            setAllowFullMode(true);
          } else if (nextSkill === "VOCABULARY" || nextSkill === "GRAMMAR") {
            setDurationMinutes(15);
            setAllowFullMode(true);
            setAllowPartMode(false);
          }
          markDirty();
        }}
        onPurposeChange={(v) => {
          setPurpose(v);
          markDirty();
        }}
        onForecastQuarterChange={(v) => {
          setForecastQuarter(v);
          markDirty();
        }}
        onForecastImageUrlsTextChange={(v) => {
          setForecastImageUrlsText(v);
          markDirty();
        }}
        onDifficultyChange={(v) => {
          setDifficulty(v);
          markDirty();
        }}
        onTagsTextChange={(v) => {
          setTagsText(v);
          markDirty();
        }}
        onDurationMinutesChange={(v) => {
          setDurationMinutes(v);
          timingMutation.reset();
          if (skill !== "LISTENING") markDirty();
        }}
        onAllowPartModeChange={(checked) => {
          setAllowPartMode(checked);
          markDirty();
        }}
        onAllowFullModeChange={(checked) => {
          setAllowFullMode(checked);
          markDirty();
        }}
        onInstructionsChange={(v) => {
          setInstructions(v);
          markDirty();
        }}
      />

      {skill === "LISTENING" && (
        <Card className="space-y-3 p-4">
          <label className="block text-sm font-semibold" htmlFor="retry-minutes">
            Thời gian từ lượt thứ hai (phút)
          </label>
          <input id="retry-minutes" type="number" min={0} max={1440}
            className="lms-input w-32 rounded-lg border px-3 py-2"
            value={retryMinutes}
            onChange={(e) => {
              setRetryMinutes(Math.max(0, Number(e.target.value)));
              timingMutation.reset();
            }}
          />
          <p className="text-sm text-slate-600">
            Nhập 0 để bỏ giới hạn thời gian. Hạn nộp bài vẫn áp dụng.
            Lượt đầu ưu tiên thời gian khi giao bài, sau đó là thời gian của phần nghe hoặc cả đề.
            Khi làm lại bài chưa đạt, học viên chỉ cần sửa câu sai và câu bỏ trống.
          </p>
          {initialTest?.status === "PUBLISHED" && (
            <>
              <Button variant="secondary" loading={timingMutation.isPending}
                disabled={saveDraftMutation.isPending || validateAndPublishMutation.isPending}
                onClick={() => timingMutation.mutate()}>
                Áp dụng thời gian cho lượt bắt đầu sau
              </Button>
              {timingMutation.isSuccess && <p role="status">Đã lưu thời gian. Các lượt đang làm giữ nguyên đồng hồ.</p>}
              {timingMutation.isError && <p role="alert">{getFriendlyErrorMessage(timingMutation.error)}</p>}
            </>
          )}
        </Card>
      )}

      {/* Parts (Reading Passages / Listening Recordings / Vocabulary & Grammar Quiz) */}
      {skill === "LISTENING" ? (
        <ListeningTestBuilder
          testTitle={title}
          parts={parts}
          setParts={setParts}
          isPublishedLocked={isPublishedLocked}
          uploadPercent={uploadPercent}
          previewAudioUrl={previewAudioUrl}
          onAudioFileChange={(pIdx, f) => void handleAudioFileChange(pIdx, f)}
          onSetPreviewAudioUrl={(pIdx, url) =>
            setPreviewAudioUrl((prev) => ({ ...prev, [pIdx]: url }))
          }
          onError={(msg) => setStatusBanner({ type: "error", text: msg })}
          markDirty={markDirty}
          onDurationChange={(index, minutes) => {
            setParts((prev) => prev.map((part, i) =>
              i === index ? { ...part, durationMinutes: minutes } : part,
            ));
            timingMutation.reset();
          }}
          savedPreviewHref={
            initialTest
              ? `/teacher/question-bank/${encodeURIComponent(initialTest.id)}/preview`
              : undefined
          }
        />
      ) : isQuizSkill ? (
        <QuizTestBuilder
          skill={skill}
          parts={parts}
          setParts={setParts}
          disabled={isPublishedLocked}
          markDirty={markDirty}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              2. Danh sách Passage ({parts.length})
            </h2>
            {!isPublishedLocked && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setParts((prev) => [...prev, createEmptyDraftPart(skill, prev.length)]);
                  markDirty();
                }}
              >
                <Plus className="h-4 w-4" />
                Thêm Passage
              </Button>
            )}
          </div>

          {parts.map((part, partIdx) => (
            <Card key={partIdx} className="space-y-4 border-slate-300">
              <ReadingPassageEditor
                part={part}
                partIdx={partIdx}
                partsCount={parts.length}
                testId={initialTest?.id}
                isPublishedLocked={isPublishedLocked}
                registerFlushPendingVocab={(flushFn) => {
                  vocabFlushersRef.current[partIdx] = flushFn;
                }}
                onUpdatePart={(updater) => {
                  setParts((prev) =>
                    prev.map((item, i) => (i === partIdx ? updater(item) : item)),
                  );
                  markDirty();
                }}
                onDeletePart={() => {
                  setParts((prev) => prev.filter((_, i) => i !== partIdx));
                  markDirty();
                }}
              />

              <QuestionGroupEditor
                groups={part.groups}
                partIdx={partIdx}
                defaultNewGroupType="SENTENCE_COMPLETION"
                isPublishedLocked={isPublishedLocked}
                onChangeGroups={(updater) => {
                  setParts((prev) =>
                    prev.map((p, i) =>
                      i === partIdx ? { ...p, groups: updater(p.groups) } : p,
                    ),
                  );
                  markDirty();
                }}
              />
            </Card>
          ))}
        </div>
      )}

      {/* Bottom Save & Publish Action Bar */}
      <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur-xs">
        <Button
          variant="secondary"
          disabled={timingMutation.isPending}
          loading={saveDraftMutation.isPending}
          onClick={() => saveDraftMutation.mutate()}
          data-testid="teacher-save-draft-btn"
        >
          <Save className="h-4 w-4" />
          Lưu bản nháp
        </Button>
        <Button
          variant="primary"
          disabled={timingMutation.isPending}
          loading={validateAndPublishMutation.isPending}
          onClick={() => validateAndPublishMutation.mutate(true)}
          data-testid="teacher-publish-exam-btn"
        >
          <CheckCircle2 className="h-4 w-4" />
          {initialTest?.status === "PUBLISHED" ? "Xuất bản phiên bản mới" : "Xuất bản đề thi"}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmNewVersionOpen}
        title="Lưu thay đổi trước khi tạo phiên bản mới?"
        description="Bạn đang có chỉnh sửa chưa lưu trên đề thi hiện tại. Hệ thống sẽ lưu các thay đổi này trước khi nhân bản sang phiên bản nháp mới."
        confirmLabel="Lưu & tạo bản nháp mới"
        cancelLabel="Hủy"
        isSubmitting={isCreatingNewVersion || saveDraftMutation.isPending}
        onClose={() => setConfirmNewVersionOpen(false)}
        onConfirm={() => void runCreateNewVersion(true)}
      />
    </div>
  );
}
