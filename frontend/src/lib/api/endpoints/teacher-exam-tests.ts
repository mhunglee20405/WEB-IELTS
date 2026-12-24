import { isMockApiMode } from "../../env";
import { apiRequest, buildQueryString, resolveDirectUploadUrl } from "../client";
import { ApiError } from "../error";
import { ExamTestDetailStudentSchema } from "../schemas";
import type {
  ExamActiveAttemptBanner,
  ExamAnswerValue,
  ExamAudioAssetPublic,
  ExamDifficulty,
  ExamSkill,
  ExamMode,
  ExamPartType,
  ExamPassageParagraph,
  ExamQuestionAuthoring,
  ExamQuestionOption,
  ExamQuestionType,
  ExamTestDetailAuthoring,
  ExamTestDetailStudent,
  ExamTestPurpose,
  ExamTestStatus,
  ExamTestSummary,
  PaginatedResponse,
  CreateTeacherExamTestRequest,
  UpdateTeacherExamTestRequest,
  UpsertExamPartInput,
  UpsertExamQuestionGroupInput,
  ValidateExamTestIssue,
  ValidateExamTestResponse,
  ExamPartAuthoring,
  ExamQuestionGroupAuthoring,
} from "../types";
import { mediaApi } from "./media";

export interface ListTeacherExamTestsQuery {
  skill?: ExamSkill;
  status?: ExamTestStatus;
  purpose?: ExamTestPurpose;
  mode?: ExamMode;
  difficulty?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export type ReplacePartPayload = UpsertExamPartInput;

export function buildAcceptedKeys(
  correctAnswer: string | string[] | undefined,
  acceptedAnswers?: string[],
): string[] {
  const raw = Array.isArray(correctAnswer)
    ? [...correctAnswer, ...(acceptedAnswers ?? [])]
    : [String(correctAnswer ?? "").trim(), ...(acceptedAnswers ?? [])];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const trimmed = String(item ?? "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/vnd.wave",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/aac",
  "audio/ogg",
  "audio/webm",
  "audio/flac",
  "audio/x-flac",
  "audio/opus",
]);

function inferAudioMimeType(file: File): string {
  const normalizedType = file.type ? file.type.split(";")[0]!.trim().toLowerCase() : "";
  if (normalizedType === "audio/wave" || normalizedType === "audio/vnd.wave") {
    return "audio/wav";
  }
  if (normalizedType && ALLOWED_AUDIO_MIME_TYPES.has(normalizedType)) {
    return normalizedType;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".webm")) return "audio/webm";
  if (lower.endsWith(".flac")) return "audio/flac";
  return normalizedType || "application/octet-stream";
}

function uploadFileToSignedUrl(
  uploadUrl: string,
  file: File,
  mimeType: string,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const resolvedUrl = resolveDirectUploadUrl(uploadUrl);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", resolvedUrl, true);
    xhr.setRequestHeader("Content-Type", mimeType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(
          new ApiError({
            statusCode: xhr.status || 500,
            code: "AUDIO_UPLOAD_FAILED",
            message: `Tải tệp âm thanh lên không thành công (HTTP ${xhr.status}).`,
          }),
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiError({
          statusCode: 0,
          code: "AUDIO_UPLOAD_FAILED",
          message: "Lỗi mạng khi tải tệp âm thanh lên bộ nhớ lưu trữ.",
        }),
      );
    };

    xhr.send(file);
  });
}

interface RawExamOptionPayload {
  key?: string;
  id?: string;
  label?: string;
  text?: string;
}

interface RawExamQuestionPayload {
  id?: string | number;
  groupId?: string;
  questionNumber?: number;
  number?: number;
  prompt?: string;
  questionType?: ExamQuestionType;
  type?: ExamQuestionType;
  options?: RawExamOptionPayload[];
  blankLabel?: string;
  maxSelections?: number;
  maxWords?: number;
  correctAnswer?: ExamAnswerValue;
  acceptedAnswers?: string[];
  grading?: {
    acceptedKeys?: string[] | string;
    caseSensitive?: boolean;
    maxWords?: number;
  };
  referenceParagraph?: string;
  explanation?: string;
}

interface RawExamQuestionGroupPayload {
  id?: string;
  groupNumber?: number;
  order?: number;
  title?: string;
  instructionHtml?: string;
  instruction?: string;
  questionType?: ExamQuestionType;
  type?: ExamQuestionType;
  sharedOptions?: ExamQuestionOption[];
  summaryTemplateHtml?: string;
  diagramImageUrl?: string;
  maxWords?: number;
  maxSelections?: number;
  questions?: RawExamQuestionPayload[];
}

interface RawExamPartPayload {
  id?: string;
  _id?: string;
  partNumber?: number;
  ordinal?: number;
  partType?: ExamPartType;
  type?: string;
  title?: string;
  instructions?: string;
  passageTitle?: string;
  passageHtml?: string;
  contentHtml?: string;
  sampleTranslationHtml?: string | null;
  minTranslationWords?: number | null;
  paragraphs?: ExamPassageParagraph[];
  audioAsset?: ExamAudioAssetPublic;
  audioAssetId?: string;
  audioPlaybackUrl?: string;
  audioAllowPause?: boolean;
  audioAllowSeek?: boolean;
  audioMaxPlayCount?: number | null;
  durationSeconds?: number;
  transcript?: string;
  questionCount?: number;
  questionNumberRange?: { start: number; end: number };
  questionGroups?: RawExamQuestionGroupPayload[];
}

interface RawExamTestPayload {
  id?: string | number;
  title?: string;
  subtitle?: string;
  description?: string;
  instructions?: string;
  skill?: ExamSkill;
  status?: ExamTestStatus;
  purpose?: ExamTestPurpose;
  forecastQuarter?: string;
  forecastImageUrls?: string[];
  version?: number;
  activeVersion?: number;
  hasDraft?: boolean;
  draftVersion?: number | null;
  editRevision?: number;
  partCount?: number;
  totalQuestions?: number;
  totalDurationSeconds?: number;
  fullDurationSeconds?: number;
  retryDurationSeconds?: number;
  difficulty?: ExamDifficulty | string;
  tags?: string[];
  allowedModes?: ExamMode[];
  createdBy?: { id: string; fullName: string };
  parts?: RawExamPartPayload[];
  activeAttempt?: ExamActiveAttemptBanner | null;
  updatedAt?: string | Date;
  publishedAt?: string | Date;
}

type OptionWithOptionalId = ExamQuestionOption & { id?: string };
type ExtendedUpsertPartInput = UpsertExamPartInput & {
  type?: ExamPartType;
  ordinal?: number;
  contentHtml?: string;
  audioAssetId?: string;
};
type RawCreatedPartResponse = ExamPartAuthoring & {
  _id?: string;
  ordinal?: number;
};

export function normalizeStudentTestDetail(rawInput: unknown): ExamTestDetailStudent {
  if (!rawInput || typeof rawInput !== "object") {
    return rawInput as ExamTestDetailStudent;
  }
  const raw = rawInput as RawExamTestPayload;

  const duration =
    raw.totalDurationSeconds ??
    raw.fullDurationSeconds ??
    (raw.skill === "READING" ? 3600 : raw.skill === "LISTENING" ? 1800 : 900);

  const parts = (raw.parts || []).map((p, pIdx) => {
    let qMin = Infinity;
    let qMax = -Infinity;
    let totalQuestions = 0;

    const questionGroups = (p.questionGroups || []).map((g, gIdx) => {
      const gQuestions = (g.questions || []).map((q) => {
        const qNum = Number(q.questionNumber ?? q.number ?? 1);
        if (qNum < qMin) qMin = qNum;
        if (qNum > qMax) qMax = qNum;
        totalQuestions++;
        return {
          id: String(q.id || q.number || `q-${qNum}`),
          groupId: String(q.groupId || g.id || `grp-${gIdx + 1}`),
          questionNumber: qNum,
          prompt: q.prompt || "",
          questionType: (q.questionType || q.type || g.questionType || g.type) as ExamQuestionType,
          options: (q.options || []).map((o) => ({
            key: o.key || o.id || "A",
            text: o.text || "",
          })),
          blankLabel: q.blankLabel,
          maxSelections: q.maxSelections ?? g.maxSelections ?? 1,
          maxWords: q.maxWords ?? q.grading?.maxWords ?? g.maxWords,
        };
      });

      return {
        id: String(g.id || `grp-${gIdx + 1}`),
        partId: String(p.id || `part-${pIdx + 1}`),
        groupNumber: g.groupNumber ?? g.order ?? gIdx + 1,
        title: g.title,
        instructionHtml: g.instructionHtml ?? g.instruction ?? "",
        questionType: (g.questionType ?? g.type) as ExamQuestionType,
        questionNumberStart: gQuestions.length > 0 ? gQuestions[0]!.questionNumber : 1,
        questionNumberEnd:
          gQuestions.length > 0 ? gQuestions[gQuestions.length - 1]!.questionNumber : 1,
        sharedOptions: g.sharedOptions,
        summaryTemplateHtml: g.summaryTemplateHtml,
        diagramImageUrl: g.diagramImageUrl ?? undefined,
        maxWords: g.maxWords,
        questions: gQuestions,
      };
    });

    if (qMin > qMax) {
      qMin = 1;
      qMax = Math.max(1, totalQuestions);
    }

    const resolvedAssetId = p.audioAsset?.assetId ?? p.audioAssetId;
    const resolvedPlaybackUrl = p.audioAsset?.playbackUrl ?? p.audioPlaybackUrl;
    const audioAsset: ExamAudioAssetPublic | undefined =
      p.audioAsset || resolvedAssetId || resolvedPlaybackUrl
        ? {
            ...p.audioAsset,
            assetId: resolvedAssetId ?? "external-audio",
            playbackUrl: resolvedPlaybackUrl,
            durationSeconds: p.audioAsset?.durationSeconds ?? p.durationSeconds,
            allowPause: p.audioAsset?.allowPause ?? p.audioAllowPause,
            allowSeek: p.audioAsset?.allowSeek ?? p.audioAllowSeek,
            maxPlayCount: p.audioAsset?.maxPlayCount ?? p.audioMaxPlayCount,
          }
        : undefined;

    return {
      id: String(p.id || `part-${pIdx + 1}`),
      partNumber: p.partNumber ?? p.ordinal ?? pIdx + 1,
      partType: (p.partType ?? (p.type || "PASSAGE").toUpperCase()) as ExamPartType,
      title: p.title || `Part ${pIdx + 1}`,
      instructions: p.instructions,
      passageTitle: p.passageTitle ?? p.title,
      passageHtml: p.passageHtml ?? p.contentHtml ?? "",
      paragraphs: p.paragraphs,
      audioAsset,
      durationSeconds: p.durationSeconds,
      questionCount: p.questionCount ?? totalQuestions,
      questionNumberRange: p.questionNumberRange ?? { start: qMin, end: qMax },
      questionGroups,
    };
  });

  const normalized = {
    id: String(raw.id),
    title: raw.title || "",
    subtitle: raw.subtitle,
    skill: raw.skill as ExamSkill,
    status: raw.status || "DRAFT",
    purpose: raw.purpose,
    forecastQuarter: raw.forecastQuarter,
    forecastImageUrls: Array.isArray(raw.forecastImageUrls) ? raw.forecastImageUrls : undefined,
    version: raw.version || 1,
    partCount: raw.partCount ?? parts.length,
    totalQuestions:
      raw.totalQuestions ?? parts.reduce((acc, p) => acc + (p.questionCount || 0), 0),
    totalDurationSeconds: duration,
    difficulty: raw.difficulty,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    allowedModes:
      Array.isArray(raw.allowedModes) && raw.allowedModes.length > 0
        ? raw.allowedModes
        : (["PART", "FULL"] as ExamMode[]),
    createdBy: raw.createdBy,
    instructions: raw.instructions ?? raw.description,
    parts,
    activeAttempt: raw.activeAttempt ?? null,
    updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : new Date().toISOString(),
    publishedAt: raw.publishedAt ? new Date(raw.publishedAt).toISOString() : undefined,
  };

  return ExamTestDetailStudentSchema.parse(normalized);
}

export function normalizeTeacherTestDetail(rawInput: unknown): ExamTestDetailAuthoring {
  if (!rawInput || typeof rawInput !== "object") {
    return rawInput as ExamTestDetailAuthoring;
  }
  const raw = rawInput as RawExamTestPayload;

  const duration =
    raw.totalDurationSeconds ??
    raw.fullDurationSeconds ??
    (raw.skill === "READING" ? 3600 : raw.skill === "LISTENING" ? 1800 : 900);

  const parts: ExamPartAuthoring[] = (raw.parts || []).map((p, pIdx) => {
    let qMin = Infinity;
    let qMax = -Infinity;
    let totalQuestions = 0;
    const resolvedPartId = String(p.id || `part-${pIdx + 1}`);

    const questionGroups: ExamQuestionGroupAuthoring[] = (p.questionGroups || []).map((g, gIdx) => {
      const resolvedGroupId = String(g.id || `grp-${gIdx + 1}`);
      const gQuestions: ExamQuestionAuthoring[] = (g.questions || []).map((q) => {
        const qNum = Number(q.questionNumber ?? q.number ?? 1);
        if (qNum < qMin) qMin = qNum;
        if (qNum > qMax) qMax = qNum;
        totalQuestions++;
        const accepted =
          q.acceptedAnswers ??
          (Array.isArray(q.grading?.acceptedKeys) ? q.grading.acceptedKeys : undefined);
        const correct =
          q.correctAnswer ??
          (Array.isArray(q.grading?.acceptedKeys) ? q.grading.acceptedKeys[0] : q.grading?.acceptedKeys);

        return {
          id: String(q.id || q.number || `q-${qNum}`),
          groupId: String(q.groupId || resolvedGroupId),
          questionNumber: qNum,
          prompt: q.prompt || "",
          questionType: (q.questionType ?? q.type ?? g.questionType ?? g.type) as ExamQuestionType,
          options: (q.options || []).map((o) => ({
            key: o.key || o.id || "A",
            text: o.text || "",
          })),
          correctAnswer: correct ?? "",
          acceptedAnswers: accepted,
          blankLabel: q.blankLabel,
          maxSelections: q.maxSelections,
          maxWords: q.maxWords ?? q.grading?.maxWords ?? g.maxWords,
          caseSensitive: q.grading?.caseSensitive,
          referenceParagraph: q.referenceParagraph,
          explanation: q.explanation,
        };
      });

      return {
        id: resolvedGroupId,
        partId: resolvedPartId,
        groupNumber: g.groupNumber ?? g.order ?? gIdx + 1,
        title: g.title,
        instructionHtml: g.instructionHtml ?? g.instruction ?? "",
        questionType: (g.questionType ?? g.type) as ExamQuestionType,
        questionNumberStart: gQuestions.length > 0 ? gQuestions[0]!.questionNumber : 1,
        questionNumberEnd:
          gQuestions.length > 0 ? gQuestions[gQuestions.length - 1]!.questionNumber : 1,
        sharedOptions: g.sharedOptions,
        summaryTemplateHtml: g.summaryTemplateHtml,
        diagramImageUrl: g.diagramImageUrl ?? undefined,
        maxWords: g.maxWords,
        maxSelections: g.maxSelections,
        questions: gQuestions,
      };
    });

    if (qMin > qMax) {
      qMin = 1;
      qMax = Math.max(1, totalQuestions);
    }

    const resolvedAssetId = p.audioAsset?.assetId ?? p.audioAssetId;
    const resolvedPlaybackUrl = p.audioAsset?.playbackUrl ?? p.audioPlaybackUrl;
    const audioAsset: ExamAudioAssetPublic | undefined =
      p.audioAsset || resolvedAssetId || resolvedPlaybackUrl
        ? {
            ...p.audioAsset,
            assetId: resolvedAssetId ?? "",
            playbackUrl: resolvedPlaybackUrl,
            durationSeconds: p.audioAsset?.durationSeconds ?? p.durationSeconds,
            allowPause: p.audioAsset?.allowPause ?? p.audioAllowPause,
            allowSeek: p.audioAsset?.allowSeek ?? p.audioAllowSeek,
            maxPlayCount: p.audioAsset?.maxPlayCount ?? p.audioMaxPlayCount,
          }
        : undefined;

    return {
      id: resolvedPartId,
      partNumber: p.partNumber ?? p.ordinal ?? pIdx + 1,
      partType: (p.partType ?? (p.type || "PASSAGE").toUpperCase()) as ExamPartType,
      title: p.title || `Part ${pIdx + 1}`,
      instructions: p.instructions,
      passageTitle: p.passageTitle ?? p.title,
      passageHtml: p.passageHtml ?? p.contentHtml ?? "",
      sampleTranslationHtml: p.sampleTranslationHtml ?? undefined,
      minTranslationWords: p.minTranslationWords ?? undefined,
      paragraphs: p.paragraphs,
      audioAsset,
      durationSeconds: p.durationSeconds,
      transcript: p.transcript,
      questionCount: p.questionCount ?? totalQuestions,
      questionNumberRange: p.questionNumberRange ?? { start: qMin, end: qMax },
      questionGroups,
    };
  });

  return {
    id: String(raw.id),
    title: raw.title || "",
    subtitle: raw.subtitle,
    skill: raw.skill as ExamSkill,
    status: raw.status || "DRAFT",
    purpose: raw.purpose,
    forecastQuarter: raw.forecastQuarter,
    forecastImageUrls: Array.isArray(raw.forecastImageUrls) ? raw.forecastImageUrls : undefined,
    version: raw.version || 1,
    activeVersion: raw.activeVersion ?? raw.version ?? 1,
    hasDraft: Boolean(raw.hasDraft),
    draftVersion: raw.draftVersion ?? null,
    retryDurationSeconds: raw.retryDurationSeconds,
    editRevision: raw.editRevision ?? 1,
    partCount: raw.partCount ?? parts.length,
    totalQuestions:
      raw.totalQuestions ?? parts.reduce((acc, p) => acc + (p.questionCount || 0), 0),
    totalDurationSeconds: duration,
    difficulty: raw.difficulty,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    allowedModes:
      Array.isArray(raw.allowedModes) && raw.allowedModes.length > 0
        ? raw.allowedModes
        : ["PART", "FULL"],
    createdBy: raw.createdBy,
    instructions: raw.instructions ?? raw.description,
    parts,
    updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : new Date().toISOString(),
    publishedAt: raw.publishedAt ? new Date(raw.publishedAt).toISOString() : undefined,
  };
}

export const normalizeAuthoringTestDetail = normalizeTeacherTestDetail;

function buildBackendGroupDto(
  g: UpsertExamQuestionGroupInput,
  gIdx: number,
  options?: { includeGroupId?: boolean },
) {
  const groupWithOptionalId = g as UpsertExamQuestionGroupInput & { id?: string };
  return {
    ...(options?.includeGroupId && groupWithOptionalId.id
      ? { id: groupWithOptionalId.id }
      : {}),
    title: g.title?.trim() || undefined,
    instruction: g.instructionHtml || undefined,
    type: g.questionType,
    order: g.groupNumber || gIdx + 1,
    sharedOptions: g.sharedOptions?.map((o) => ({
      key: o.key || (o as OptionWithOptionalId).id || "",
      text: o.text,
    })),
    summaryTemplateHtml: g.summaryTemplateHtml || undefined,
    diagramImageUrl: g.diagramImageUrl || undefined,
    maxWords: g.maxWords,
    maxSelections: g.maxSelections,
    questions: g.questions.map((q) => ({
      number: q.questionNumber,
      prompt: q.prompt,
      type: q.questionType || g.questionType,
      points: 1,
      options: q.options?.map((o) => ({
        key: o.key || (o as OptionWithOptionalId).id || "",
        text: o.text,
      })),
      blankLabel: q.blankLabel?.trim() || undefined,
      maxSelections: q.maxSelections,
      grading: {
        acceptedKeys: buildAcceptedKeys(q.correctAnswer, q.acceptedAnswers),
        caseSensitive: q.caseSensitive ?? false,
        maxWords: q.maxWords,
      },
      referenceParagraph: q.referenceParagraph?.trim() || undefined,
      explanation: q.explanation?.trim() || undefined,
    })),
  };
}

export const teacherExamTestsApi = {
  list(query: ListTeacherExamTestsQuery = {}): Promise<PaginatedResponse<ExamTestSummary>> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<ExamTestSummary>>({
      method: "GET",
      path: `/teacher/exam-tests${qs}`,
    });
  },

  create(payload: CreateTeacherExamTestRequest): Promise<ExamTestDetailAuthoring> {
    const isMock = isMockApiMode();
    const isQuiz = payload.skill === "VOCABULARY" || payload.skill === "GRAMMAR";
    const defaultDuration =
      payload.skill === "READING" ? 3600 : payload.skill === "LISTENING" ? 1800 : 900;
    const body: Record<string, unknown> = {
      title: payload.title.trim(),
      skill: payload.skill,
      description: payload.description || payload.instructions || payload.subtitle || undefined,
      allowedModes: payload.allowedModes ?? (isQuiz ? ["FULL"] : ["PART", "FULL"]),
      retryDurationSeconds: payload.retryDurationSeconds,
      passScore: payload.passScore ?? 70,
      fullDurationSeconds:
        payload.fullDurationSeconds ?? payload.totalDurationSeconds ?? defaultDuration,
      translationEnabled: payload.translationEnabled ?? (payload.skill === "READING"),
    };

    if (payload.subtitle) body.subtitle = payload.subtitle;
    if (payload.difficulty) body.difficulty = payload.difficulty;
    if (payload.tags) body.tags = payload.tags;
    if (payload.purpose !== undefined) body.purpose = payload.purpose;
    if (payload.forecastQuarter !== undefined) {
      body.forecastQuarter = payload.forecastQuarter;
    }
    if (payload.forecastImageUrls !== undefined) {
      body.forecastImageUrls = payload.forecastImageUrls;
    }

    if (isMock) {
      if (payload.totalDurationSeconds !== undefined) {
        body.totalDurationSeconds = payload.totalDurationSeconds;
      }
      if (payload.instructions) body.instructions = payload.instructions;
    }

    return apiRequest<ExamTestDetailAuthoring, typeof body>({
      method: "POST",
      path: "/teacher/exam-tests",
      body,
    });
  },

  async getById(testId: string): Promise<ExamTestDetailAuthoring> {
    const raw = await apiRequest<ExamTestDetailAuthoring>({
      method: "GET",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}`,
    });
    return normalizeTeacherTestDetail(raw);
  },

  update(
    testId: string,
    payload: UpdateTeacherExamTestRequest,
  ): Promise<ExamTestDetailAuthoring> {
    const isMock = isMockApiMode();
    const body: Record<string, unknown> = {};
    if (payload.title) body.title = payload.title.trim();
    if (payload.description || payload.instructions || payload.subtitle) {
      body.description = payload.description || payload.instructions || payload.subtitle;
    }
    if (payload.allowedModes) body.allowedModes = payload.allowedModes;
    if (payload.publishedPartTimings) body.publishedPartTimings = payload.publishedPartTimings;
    if (payload.retryDurationSeconds !== undefined) body.retryDurationSeconds = payload.retryDurationSeconds;
    if (payload.passScore !== undefined) body.passScore = payload.passScore;
    if (payload.fullDurationSeconds !== undefined) {
      body.fullDurationSeconds = payload.fullDurationSeconds;
    } else if (payload.totalDurationSeconds !== undefined) {
      body.fullDurationSeconds = payload.totalDurationSeconds;
    }
    if (payload.translationEnabled !== undefined) {
      body.translationEnabled = payload.translationEnabled;
    }

    if (payload.subtitle !== undefined) body.subtitle = payload.subtitle;
    if (payload.difficulty) body.difficulty = payload.difficulty;
    if (payload.tags) body.tags = payload.tags;
    if (payload.purpose !== undefined) body.purpose = payload.purpose;
    if (payload.forecastQuarter !== undefined) {
      body.forecastQuarter = payload.forecastQuarter;
    }
    if (payload.forecastImageUrls !== undefined) {
      body.forecastImageUrls = payload.forecastImageUrls;
    }

    if (isMock) {
      if (payload.totalDurationSeconds !== undefined) {
        body.totalDurationSeconds = payload.totalDurationSeconds;
      }
      if (payload.instructions !== undefined) body.instructions = payload.instructions;
    }

    return apiRequest<ExamTestDetailAuthoring, typeof body>({
      method: "PATCH",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}`,
      body,
    });
  },

  async createPart(testId: string, payload: UpsertExamPartInput): Promise<ExamPartAuthoring> {
    if (isMockApiMode()) {
      return apiRequest<ExamPartAuthoring, UpsertExamPartInput>({
        method: "POST",
        path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts`,
        body: payload,
      });
    }

    // Backend CreateExamPartDto: { id?, type, ordinal, title, contentHtml, audioAssetId, audioPlaybackUrl, transcript, audioAllowPause, audioAllowSeek, audioMaxPlayCount, durationSeconds }
    const extPayload = payload as ExtendedUpsertPartInput;
    const partDto = {
      ...(payload.id ? { id: payload.id } : {}),
      type: extPayload.partType || extPayload.type || "PASSAGE",
      ordinal: extPayload.partNumber || extPayload.ordinal || 1,
      title: payload.title.trim(),
      contentHtml: extPayload.passageHtml || extPayload.contentHtml || undefined,
      sampleTranslationHtml: payload.sampleTranslationHtml ?? undefined,
      minTranslationWords: payload.minTranslationWords ?? undefined,
      audioAssetId: extPayload.audioAsset?.assetId || extPayload.audioAssetId || undefined,
      audioPlaybackUrl: payload.audioAsset?.playbackUrl || undefined,
      transcript: payload.transcript ?? undefined,
      audioAllowPause: payload.audioAsset?.allowPause ?? true,
      audioAllowSeek: payload.audioAsset?.allowSeek ?? true,
      audioMaxPlayCount: payload.audioAsset?.maxPlayCount ?? undefined,
      durationSeconds: payload.durationSeconds,
    };

    const updatedTest = await apiRequest<
      { parts?: RawCreatedPartResponse[] } & RawCreatedPartResponse,
      typeof partDto
    >({
      method: "POST",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts`,
      body: partDto,
    });

    const partsList = updatedTest?.parts || [];
    const createdPart =
      partsList[partsList.length - 1] ||
      partsList.find((p) => p.ordinal === partDto.ordinal) ||
      updatedTest;

    const partId = createdPart?.id || createdPart?._id;

    if (partId && payload.questionGroups && payload.questionGroups.length > 0) {
      for (let gIdx = 0; gIdx < payload.questionGroups.length; gIdx++) {
        const g = payload.questionGroups[gIdx]!;
        const groupDto = buildBackendGroupDto(g, gIdx);

        await apiRequest({
          method: "POST",
          path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts/${encodeURIComponent(partId)}/question-groups`,
          body: groupDto,
        });
      }
    }

    return createdPart;
  },

  async replaceStructure(
    testId: string,
    parts: ReplacePartPayload[],
  ): Promise<ExamTestDetailAuthoring> {
    const body = {
      parts: parts.map((payload, pIdx) => {
        const extPayload = payload as ExtendedUpsertPartInput;
        return {
          ...(payload.id ? { id: payload.id } : {}),
          type: extPayload.partType || extPayload.type || "PASSAGE",
          ordinal: extPayload.partNumber || extPayload.ordinal || pIdx + 1,
          title: payload.title.trim(),
          contentHtml: extPayload.passageHtml || extPayload.contentHtml || undefined,
          sampleTranslationHtml: payload.sampleTranslationHtml ?? undefined,
          minTranslationWords: payload.minTranslationWords ?? undefined,
          audioAssetId: extPayload.audioAsset?.assetId || extPayload.audioAssetId || undefined,
          audioPlaybackUrl: payload.audioAsset?.playbackUrl || undefined,
          transcript: payload.transcript ?? undefined,
          audioAllowPause: payload.audioAsset?.allowPause ?? true,
          audioAllowSeek: payload.audioAsset?.allowSeek ?? true,
          audioMaxPlayCount: payload.audioAsset?.maxPlayCount ?? undefined,
          durationSeconds: payload.durationSeconds,
          questionGroups: (payload.questionGroups ?? []).map((g, gIdx) =>
            buildBackendGroupDto(g, gIdx, { includeGroupId: true }),
          ),
        };
      }),
    };

    const raw = await apiRequest<unknown, typeof body>({
      method: "PUT",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/structure`,
      body,
    });
    return normalizeTeacherTestDetail(raw);
  },

  updatePart(
    testId: string,
    partId: string,
    payload: Partial<UpsertExamPartInput>,
  ): Promise<ExamPartAuthoring> {
    if (isMockApiMode()) {
      return apiRequest<ExamPartAuthoring, Partial<UpsertExamPartInput>>({
        method: "PATCH",
        path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts/${encodeURIComponent(partId)}`,
        body: payload,
      });
    }

    const body: Record<string, unknown> = {};
    if (payload.title) body.title = payload.title.trim();
    if (payload.partNumber !== undefined) body.ordinal = payload.partNumber;
    if (payload.passageHtml !== undefined) body.contentHtml = payload.passageHtml;
    if (payload.sampleTranslationHtml !== undefined) {
      body.sampleTranslationHtml = payload.sampleTranslationHtml;
    }
    if (payload.minTranslationWords !== undefined) {
      body.minTranslationWords = payload.minTranslationWords;
    }
    if (payload.audioAsset?.assetId) body.audioAssetId = payload.audioAsset.assetId;
    if (payload.audioAsset?.playbackUrl !== undefined) {
      body.audioPlaybackUrl = payload.audioAsset.playbackUrl;
    }
    if (payload.audioAsset?.allowPause !== undefined) {
      body.audioAllowPause = payload.audioAsset.allowPause;
    }
    if (payload.audioAsset?.allowSeek !== undefined) {
      body.audioAllowSeek = payload.audioAsset.allowSeek;
    }
    if (payload.audioAsset?.maxPlayCount !== undefined && payload.audioAsset.maxPlayCount !== null) {
      body.audioMaxPlayCount = payload.audioAsset.maxPlayCount;
    }
    if (payload.transcript !== undefined) body.transcript = payload.transcript;
    if (payload.durationSeconds !== undefined) body.durationSeconds = payload.durationSeconds;

    return apiRequest<ExamPartAuthoring, typeof body>({
      method: "PATCH",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts/${encodeURIComponent(partId)}`,
      body,
    });
  },

  deletePart(testId: string, partId: string): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>({
      method: "DELETE",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts/${encodeURIComponent(partId)}`,
    });
  },

  createQuestionGroup(
    testId: string,
    partId: string,
    payload: UpsertExamQuestionGroupInput,
  ): Promise<ExamQuestionGroupAuthoring> {
    if (isMockApiMode()) {
      return apiRequest<ExamQuestionGroupAuthoring, UpsertExamQuestionGroupInput>({
        method: "POST",
        path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts/${encodeURIComponent(partId)}/question-groups`,
        body: payload,
      });
    }

    const body = buildBackendGroupDto(payload, (payload.groupNumber || 1) - 1);

    return apiRequest<ExamQuestionGroupAuthoring, typeof body>({
      method: "POST",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/parts/${encodeURIComponent(partId)}/question-groups`,
      body,
    });
  },

  updateQuestionGroup(
    testId: string,
    groupId: string,
    payload: Partial<UpsertExamQuestionGroupInput>,
  ): Promise<ExamQuestionGroupAuthoring> {
    if (isMockApiMode()) {
      return apiRequest<ExamQuestionGroupAuthoring, Partial<UpsertExamQuestionGroupInput>>({
        method: "PATCH",
        path: `/teacher/exam-tests/${encodeURIComponent(testId)}/question-groups/${encodeURIComponent(groupId)}`,
        body: payload,
      });
    }

    const body: Record<string, unknown> = {};
    if (payload.title !== undefined) body.title = payload.title?.trim() || undefined;
    if (payload.instructionHtml !== undefined) body.instruction = payload.instructionHtml;
    if (payload.questionType) body.type = payload.questionType;
    if (payload.groupNumber !== undefined) body.order = payload.groupNumber;
    if (payload.sharedOptions) {
      body.sharedOptions = payload.sharedOptions.map((o) => ({
        key: o.key || (o as OptionWithOptionalId).id || "",
        text: o.text,
      }));
    }
    if (payload.maxWords !== undefined) body.maxWords = payload.maxWords;
    if (payload.maxSelections !== undefined) body.maxSelections = payload.maxSelections;
    if (payload.summaryTemplateHtml !== undefined) {
      body.summaryTemplateHtml = payload.summaryTemplateHtml;
    }
    if (payload.diagramImageUrl !== undefined) {
      body.diagramImageUrl = payload.diagramImageUrl || undefined;
    }
    if (payload.questions) {
      body.questions = payload.questions.map((q) => ({
        number: q.questionNumber,
        prompt: q.prompt,
        type: q.questionType || payload.questionType,
        points: 1,
        options: q.options?.map((o) => ({
          key: o.key || (o as OptionWithOptionalId).id || "",
          text: o.text,
        })),
        blankLabel: q.blankLabel?.trim() || undefined,
        maxSelections: q.maxSelections,
        grading: {
          acceptedKeys: buildAcceptedKeys(q.correctAnswer, q.acceptedAnswers),
          caseSensitive: q.caseSensitive ?? false,
          maxWords: q.maxWords,
        },
        referenceParagraph: q.referenceParagraph?.trim() || undefined,
        explanation: q.explanation?.trim() || undefined,
      }));
    }

    return apiRequest<ExamQuestionGroupAuthoring, typeof body>({
      method: "PATCH",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/question-groups/${encodeURIComponent(groupId)}`,
      body,
    });
  },

  deleteQuestionGroup(testId: string, groupId: string): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>({
      method: "DELETE",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/question-groups/${encodeURIComponent(groupId)}`,
    });
  },

  async validate(testId: string): Promise<ValidateExamTestResponse> {
    interface RawValidateResponse {
      valid?: boolean;
      isValid?: boolean;
      errors?: Array<string | ValidateExamTestIssue>;
      warnings?: ValidateExamTestIssue[];
    }
    const raw = await apiRequest<RawValidateResponse>({
      method: "POST",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/validate`,
    });
    const isValid =
      raw?.valid ?? raw?.isValid ?? (Array.isArray(raw?.errors) ? raw.errors.length === 0 : false);
    const errors: ValidateExamTestIssue[] = (raw?.errors || []).map((err) =>
      typeof err === "string" ? { message: err } : err,
    );
    return {
      valid: Boolean(isValid),
      errors,
      warnings: raw?.warnings || [],
    };
  },

  async preview(testId: string): Promise<ExamTestDetailStudent> {
    const raw = await apiRequest<unknown>({
      method: "GET",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/preview`,
    });
    return normalizeStudentTestDetail(raw);
  },

  publish(testId: string): Promise<ExamTestDetailAuthoring> {
    return apiRequest<ExamTestDetailAuthoring>({
      method: "POST",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/publish`,
    });
  },

  newVersion(testId: string): Promise<ExamTestDetailAuthoring> {
    return apiRequest<ExamTestDetailAuthoring>({
      method: "POST",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/new-version`,
    });
  },

  archive(testId: string): Promise<ExamTestDetailAuthoring> {
    return apiRequest<ExamTestDetailAuthoring>({
      method: "POST",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}/archive`,
    });
  },

  delete(testId: string): Promise<{ ok: boolean; message?: string }> {
    return apiRequest<{ ok: boolean; message?: string }>({
      method: "DELETE",
      path: `/teacher/exam-tests/${encodeURIComponent(testId)}`,
    });
  },

  async uploadListeningAudio(
    file: File,
    options?: {
      onProgress?: (percent: number) => void;
      durationSeconds?: number;
    },
  ): Promise<{ assetId: string; mimeType: string; filename: string }> {
    const mimeType = inferAudioMimeType(file);
    if (!ALLOWED_AUDIO_MIME_TYPES.has(mimeType)) {
      throw new ApiError({
        statusCode: 400,
        code: "AUDIO_UPLOAD_FAILED",
        message: "Định dạng âm thanh chưa được hỗ trợ. Vui lòng dùng MP3, WAV, M4A, OGG hoặc WebM.",
      });
    }
    if (file.size > 50 * 1024 * 1024) {
      throw new ApiError({
        statusCode: 400,
        code: "AUDIO_UPLOAD_FAILED",
        message: "Dung lượng tệp âm thanh vượt quá giới hạn 50MB.",
      });
    }

    options?.onProgress?.(10);
    const init = await mediaApi.initAudioUpload({
      filename: file.name,
      mimeType,
      sizeBytes: file.size,
    });

    if (isMockApiMode()) {
      options?.onProgress?.(60);
    } else {
      await uploadFileToSignedUrl(init.uploadUrl, file, mimeType, options?.onProgress);
    }

    await mediaApi.completeAudioUpload({
      assetId: init.assetId,
      durationSeconds: options?.durationSeconds,
    });
    options?.onProgress?.(100);

    return {
      assetId: init.assetId,
      mimeType,
      filename: file.name,
    };
  },
};

