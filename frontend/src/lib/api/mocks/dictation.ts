import { ApiError } from "../error";
import type {
  CreateDictationExerciseRequest,
  DictationExerciseDetail,
  DictationExerciseSummary,
  DictationProgress,
  DictationSentence,
  DictationSentenceStat,
  PaginatedResponse,
  SaveDictationProgressRequest,
  UpdateDictationExerciseRequest,
} from "../types";

interface StoredMockExercise extends DictationExerciseDetail {
  lastPublishedSignature?: string;
  draft?: Omit<
    DictationExerciseDetail,
    "id" | "status" | "progress" | "hasUnpublishedDraft" | "editRevision"
  >;
}

function computeMockSentenceListSignature(sentences: DictationSentence[]): string {
  return sentences
    .map((s) => `${s.id}:${s.text.trim().toLowerCase()}`)
    .join("|");
}

function validateMockSharedAudioTimings(
  sentences: DictationSentence[],
  hasSharedAudio: boolean,
): void {
  for (const s of sentences) {
    const hasStart = s.startTime !== undefined && s.startTime !== null;
    const hasEnd = s.endTime !== undefined && s.endTime !== null;
    if (hasStart !== hasEnd) {
      throw new ApiError({
        statusCode: 400,
        code: "BAD_REQUEST",
        message: `Câu ${s.order}: cần nhập đầy đủ cả thời điểm bắt đầu (startTime) và kết thúc (endTime).`,
      });
    }
    if (hasStart && hasEnd && (!Number.isFinite(s.startTime) || !Number.isFinite(s.endTime) || s.startTime! < 0 || s.endTime! <= s.startTime!)) {
      throw new ApiError({
        statusCode: 400,
        code: "BAD_REQUEST",
        message: `Câu ${s.order}: thời điểm kết thúc (endTime) phải lớn hơn thời điểm bắt đầu (startTime).`,
      });
    }
    const usesOwnAudio = Boolean(s.audioAssetId || s.audioPlaybackUrl);
    if (hasSharedAudio && !usesOwnAudio && sentences.length > 1 && (!hasStart || !hasEnd)) {
      throw new ApiError({
        statusCode: 400,
        code: "BAD_REQUEST",
        message: `Câu ${s.order}: bài nhiều câu dùng chung 1 tệp âm thanh bắt buộc nhập đầy đủ mốc startTime và endTime.`,
      });
    }
  }
}

export interface MockDictationState {
  exercises: StoredMockExercise[];
  progressByKey: Record<string, DictationProgress>;
}

export function createInitialMockDictationState(): MockDictationState {
  const now = new Date().toISOString();
  return {
    exercises: [
      {
        id: "dict-01",
        title: "IELTS Listening Part 1 — Campus Library Orientation",
        subtitle: "Luyện nghe chép thông tin đăng ký thẻ thư viện và giờ mở cửa",
        description: "Đoạn hướng dẫn ngắn cho sinh viên mới tại thư viện đại học.",
        difficulty: "FOUNDATION",
        tags: ["Listening Part 1", "Campus", "Library"],
        status: "PUBLISHED",
        contentVersion: 1,
        hasAudio: false,
        sentenceCount: 4,
        createdAt: now,
        updatedAt: now,
        publishedAt: now,
        sentences: [
          {
            id: "dict-01-s1",
            order: 1,
            text: "Welcome to the university library orientation desk.",
            translationVi: "Chào mừng bạn đến quầy hướng dẫn thư viện đại học.",
          },
          {
            id: "dict-01-s2",
            order: 2,
            text: "All new students need to activate their library cards before borrowing books.",
            translationVi: "Tất cả sinh viên mới cần kích hoạt thẻ thư viện trước khi mượn sách.",
          },
          {
            id: "dict-01-s3",
            order: 3,
            text: "The main reading room stays open until ten o'clock every evening.",
            translationVi: "Phòng đọc chính mở cửa đến mười giờ mỗi tối.",
          },
          {
            id: "dict-01-s4",
            order: 4,
            text: "You can reserve a quiet study booth online up to three days in advance.",
            translationVi: "Bạn có thể đặt phòng học yên tĩnh trực tuyến trước tối đa ba ngày.",
          },
        ],
      },
      {
        id: "dict-02",
        title: "IELTS Listening Part 4 — Urban Microclimates & Green Roofs",
        subtitle: "Nghe chép học thuật chủ đề kiến trúc xanh và biến đổi khí hậu đô thị",
        description: "Bài giảng học thuật chuẩn IELTS Part 4.",
        difficulty: "TARGET_65",
        tags: ["Listening Part 4", "Environment", "Academic"],
        status: "PUBLISHED",
        contentVersion: 1,
        hasAudio: false,
        sentenceCount: 3,
        createdAt: now,
        updatedAt: now,
        publishedAt: now,
        sentences: [
          {
            id: "dict-02-s1",
            order: 1,
            text: "Dense cities absorb more solar radiation than rural landscapes.",
            translationVi: "Các thành phố đông đúc hấp thụ bức xạ mặt trời nhiều hơn vùng nông thôn.",
          },
          {
            id: "dict-02-s2",
            order: 2,
            text: "Architects install vegetated rooftops to cool commercial buildings naturally.",
            translationVi: "Các kiến trúc sư lắp đặt mái nhà phủ cây xanh để làm mát tòa nhà thương mại tự nhiên.",
          },
          {
            id: "dict-02-s3",
            order: 3,
            text: "Green roofs also capture heavy seasonal rainfall.",
            translationVi: "Mái nhà xanh cũng giữ lại lượng mưa lớn theo mùa.",
          },
        ],
      },
    ],
    progressByKey: {},
  };
}

let mockDictationState: MockDictationState = createInitialMockDictationState();
let mockDictationIdSeq = 0;

export function resetMockDictationState(): void {
  mockDictationState = createInitialMockDictationState();
  mockDictationIdSeq = 0;
}

function emptyProgress(totalSentences: number, resetCount = 0, revision = 0): DictationProgress {
  return {
    currentSentenceIndex: 0,
    completedSentenceIds: [],
    completedSentenceIndices: [],
    completedCount: 0,
    totalSentences,
    sentenceStats: [],
    totalListens: 0,
    revision,
    resetCount,
    isCompleted: false,
  };
}

function reconcileProgress(
  raw: DictationProgress | undefined,
  sentences: DictationSentence[],
): DictationProgress {
  const totalSentences = sentences.length;
  if (!raw) return emptyProgress(totalSentences);

  const idToIndex = new Map<string, number>();
  sentences.forEach((s, idx) => idToIndex.set(s.id, idx));

  const hasIdTracking =
    (raw.completedSentenceIds?.length ?? 0) > 0 ||
    raw.sentenceStats.some((s) => Boolean(s.sentenceId));

  const completedSet = new Set<number>();
  if (hasIdTracking) {
    for (const sid of raw.completedSentenceIds ?? []) {
      const idx = idToIndex.get(sid);
      if (idx !== undefined) completedSet.add(idx);
    }
  } else {
    for (const idx of raw.completedSentenceIndices ?? []) {
      if (idx >= 0 && idx < totalSentences) completedSet.add(idx);
    }
  }

  const statsMap = new Map<number, DictationSentenceStat>();
  for (const st of raw.sentenceStats) {
    let idx: number | undefined;
    if (st.sentenceId && st.sentenceId.trim()) {
      idx = idToIndex.get(st.sentenceId.trim());
    } else if (!hasIdTracking && st.sentenceIndex >= 0 && st.sentenceIndex < totalSentences) {
      idx = st.sentenceIndex;
    }
    if (idx === undefined) continue;
    const completed = Boolean(st.completed) || completedSet.has(idx);
    if (completed) completedSet.add(idx);
    const prev = statsMap.get(idx);
    const resolvedUserText =
      prev?.completed && !st.completed
        ? prev.userText || st.userText
        : st.userText || prev?.userText;
    statsMap.set(idx, {
      sentenceId: sentences[idx]!.id,
      sentenceIndex: idx,
      listenCount: Math.min(50, Math.max(prev?.listenCount ?? 0, st.listenCount ?? 0)),
      attempts: Math.max(prev?.attempts ?? 0, st.attempts ?? 0),
      hintsUsed: Math.min(5, Math.max(prev?.hintsUsed ?? 0, st.hintsUsed ?? 0)),
      completed: Boolean(prev?.completed || completed),
      userText: resolvedUserText,
    });
  }

  const completedIndices = Array.from(completedSet).sort((a, b) => a - b);
  const completedIds = completedIndices.map((idx) => sentences[idx]!.id);
  const sentenceStats = Array.from(statsMap.values()).sort(
    (a, b) => a.sentenceIndex - b.sentenceIndex,
  );
  const totalListens = sentenceStats.reduce((sum, s) => sum + s.listenCount, 0);
  const isCompleted = totalSentences > 0 && completedIndices.length >= totalSentences;

  return {
    currentSentenceIndex: Math.min(
      Math.max(0, raw.currentSentenceIndex),
      Math.max(0, totalSentences - 1),
    ),
    completedSentenceIds: completedIds,
    completedSentenceIndices: completedIndices,
    completedCount: completedIndices.length,
    totalSentences,
    sentenceStats,
    totalListens,
    revision: raw.revision ?? 0,
    resetCount: raw.resetCount ?? 0,
    isCompleted,
    completedAt: isCompleted ? (raw.completedAt ?? new Date().toISOString()) : undefined,
  };
}

function toSummary(
  ex: StoredMockExercise,
  progress?: DictationProgress,
  useDraft = false,
): DictationExerciseSummary {
  const src = useDraft && ex.draft ? ex.draft : ex;
  return {
    id: ex.id,
    title: src.title,
    subtitle: src.subtitle,
    description: src.description,
    difficulty: src.difficulty,
    tags: src.tags,
    status: ex.status,
    contentVersion: ex.contentVersion ?? 1,
    editRevision: ex.editRevision ?? 1,
    hasUnpublishedDraft: Boolean(ex.draft),
    hasAudio: src.hasAudio,
    sentenceCount: src.sentences.length,
    createdAt: ex.createdAt,
    updatedAt: src.updatedAt ?? ex.updatedAt,
    publishedAt: ex.publishedAt,
    ...(progress ? { progress } : {}),
  };
}

function toDetail(
  ex: StoredMockExercise,
  progress?: DictationProgress,
  useDraft = false,
): DictationExerciseDetail {
  const src = useDraft && ex.draft ? ex.draft : ex;
  return {
    ...toSummary(ex, progress, useDraft),
    audioAssetId: src.audioAssetId,
    audioPlaybackUrl: src.audioAssetId ? undefined : src.audioPlaybackUrl,
    sentences: src.sentences,
  };
}

function paginate<T>(items: T[], sp: URLSearchParams): PaginatedResponse<T> {
  const page = Math.max(1, Number(sp.get("page") ?? 1));
  const limit = Math.max(1, Math.min(100, Number(sp.get("limit") ?? 20)));
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    page,
    limit,
    total: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / limit)),
  };
}

export function dispatchDictationMockRequest<T>({
  method,
  pathname,
  searchParams,
  body,
  userId,
}: {
  method: string;
  pathname: string;
  searchParams: URLSearchParams;
  body?: unknown;
  userId: string;
}): { handled: true; data: T } | { handled: false } {
  if (pathname === "/dictation" && method === "GET") {
    const difficulty = searchParams.get("difficulty");
    const search = (searchParams.get("search") ?? "").trim().toLowerCase();
    const list = mockDictationState.exercises
      .filter((ex) => ex.status === "PUBLISHED")
      .filter((ex) => !difficulty || ex.difficulty === difficulty)
      .filter(
        (ex) =>
          !search ||
          ex.title.toLowerCase().includes(search) ||
          (ex.subtitle ?? "").toLowerCase().includes(search) ||
          ex.tags.some((t) => t.toLowerCase().includes(search)),
      )
      .map((ex) => {
        const key = `${userId}:${ex.id}`;
        const progress = reconcileProgress(
          mockDictationState.progressByKey[key],
          ex.sentences,
        );
        return toSummary(ex, progress);
      });
    return { handled: true, data: paginate(list, searchParams) as T };
  }

  const studentDetailMatch = /^\/dictation\/([^/]+)$/.exec(pathname);
  if (studentDetailMatch && method === "GET") {
    const id = decodeURIComponent(studentDetailMatch[1]!);
    const ex = mockDictationState.exercises.find(
      (e) => e.id === id && e.status === "PUBLISHED",
    );
    if (!ex) {
      throw new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Không tìm thấy bài nghe chép chính tả.",
      });
    }
    const progress = reconcileProgress(
      mockDictationState.progressByKey[`${userId}:${ex.id}`],
      ex.sentences,
    );
    return { handled: true, data: toDetail(ex, progress) as T };
  }

  const progressMatch = /^\/dictation\/([^/]+)\/progress$/.exec(pathname);
  if (progressMatch && method === "PUT") {
    const id = decodeURIComponent(progressMatch[1]!);
    const ex = mockDictationState.exercises.find(
      (e) => e.id === id && e.status === "PUBLISHED",
    );
    if (!ex) {
      throw new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Không tìm thấy bài nghe chép chính tả.",
      });
    }
    const key = `${userId}:${ex.id}`;
    const existing = mockDictationState.progressByKey[key];
    const payload = (body ?? {}) as SaveDictationProgressRequest;
    const liveVersion = ex.contentVersion ?? 1;
    if (payload.contentVersion !== undefined && payload.contentVersion !== liveVersion) {
      throw new ApiError({
        statusCode: 409,
        code: "DICTATION_CONTENT_VERSION_MISMATCH",
        message: "Nội dung bài nghe chép đã được cập nhật phiên bản mới.",
      });
    }
    const currentResetCount = existing?.resetCount ?? 0;
    if (payload.resetCount !== undefined && payload.resetCount !== currentResetCount) {
      throw new ApiError({
        statusCode: 409,
        code: "DICTATION_STALE_RESET_SESSION",
        message: "Tiến độ bài luyện đã được đặt lại từ phiên khác.",
      });
    }

    const combinedStats: DictationSentenceStat[] = [
      ...(existing?.sentenceStats ?? []),
      ...(payload.sentenceStats ?? []),
    ];
    const payloadHasCompletedIds = Array.isArray(payload.completedSentenceIds);
    const completedIds = Array.from(
      new Set([
        ...(existing?.completedSentenceIds ?? []),
        ...(payloadHasCompletedIds
          ? payload.completedSentenceIds!
          : (payload.completedSentenceIndices ?? [])
              .map((idx) => ex.sentences[idx]?.id)
              .filter((sid): sid is string => Boolean(sid))),
      ]),
    );

    const reconciled = reconcileProgress(
      {
        currentSentenceIndex: payload.currentSentenceIndex ?? 0,
        completedSentenceIds: completedIds,
        completedSentenceIndices: payloadHasCompletedIds
          ? []
          : (payload.completedSentenceIndices ?? []),
        completedCount: completedIds.length,
        totalSentences: ex.sentences.length,
        sentenceStats: combinedStats,
        totalListens: 0,
        revision: (existing?.revision ?? 0) + 1,
        resetCount: currentResetCount,
        contentVersion: liveVersion,
        isCompleted: false,
        completedAt: existing?.completedAt,
      },
      ex.sentences,
    );

    mockDictationState.progressByKey[key] = reconciled;
    return { handled: true, data: reconciled as T };
  }

  const resetMatch = /^\/dictation\/([^/]+)\/reset$/.exec(pathname);
  if (resetMatch && method === "POST") {
    const id = decodeURIComponent(resetMatch[1]!);
    const ex = mockDictationState.exercises.find(
      (e) => e.id === id && e.status === "PUBLISHED",
    );
    if (!ex) {
      throw new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Không tìm thấy bài nghe chép chính tả.",
      });
    }
    const key = `${userId}:${ex.id}`;
    const prev = mockDictationState.progressByKey[key];
    const reset = emptyProgress(
      ex.sentences.length,
      (prev?.resetCount ?? 0) + 1,
      (prev?.revision ?? 0) + 1,
    );
    mockDictationState.progressByKey[key] = reset;
    return { handled: true, data: reset as T };
  }

  if (pathname === "/teacher/dictation" && method === "GET") {
    const status = searchParams.get("status");
    const difficulty = searchParams.get("difficulty");
    const search = (searchParams.get("search") ?? "").trim().toLowerCase();
    const list = mockDictationState.exercises
      .filter((ex) => !status || ex.status === status)
      .filter((ex) => !difficulty || ex.difficulty === difficulty)
      .filter(
        (ex) =>
          !search ||
          ex.title.toLowerCase().includes(search) ||
          (ex.subtitle ?? "").toLowerCase().includes(search),
      )
      .map((ex) => toSummary(ex, undefined, true));
    return { handled: true, data: paginate(list, searchParams) as T };
  }

  if (pathname === "/teacher/dictation" && method === "POST") {
    const req = (body ?? {}) as CreateDictationExerciseRequest;
    const now = new Date().toISOString();
    mockDictationIdSeq += 1;
    const id = `dict-${Date.now()}-${mockDictationIdSeq}`;
    const sentences: DictationSentence[] = (req.sentences ?? []).map((s, idx) => ({
      id: s.id || `${id}-s${idx + 1}`,
      order: idx + 1,
      text: s.text.trim(),
      startTime: s.startTime ?? undefined,
      endTime: s.endTime ?? undefined,
      audioAssetId: s.audioAssetId || undefined,
      audioPlaybackUrl: s.audioAssetId ? undefined : (s.audioPlaybackUrl || undefined),
      translationVi: s.translationVi?.trim() || undefined,
    }));
    const hasSharedAudio = Boolean(req.audioAssetId || req.audioPlaybackUrl);
    validateMockSharedAudioTimings(sentences, hasSharedAudio);
    const created: StoredMockExercise = {
      id,
      title: req.title.trim(),
      subtitle: req.subtitle?.trim() || undefined,
      description: req.description?.trim() || undefined,
      difficulty: req.difficulty ?? "INTERMEDIATE",
      tags: req.tags ?? [],
      status: "DRAFT",
      contentVersion: 1,
      editRevision: 1,
      audioAssetId: req.audioAssetId || undefined,
      audioPlaybackUrl: req.audioAssetId ? undefined : (req.audioPlaybackUrl || undefined),
      hasAudio: Boolean(
        req.audioAssetId ||
          req.audioPlaybackUrl ||
          sentences.some((s) => s.audioAssetId || s.audioPlaybackUrl),
      ),
      sentenceCount: sentences.length,
      sentences,
      createdAt: now,
      updatedAt: now,
    };
    mockDictationState.exercises.unshift(created);
    return { handled: true, data: toDetail(created) as T };
  }

  const teacherDetailMatch = /^\/teacher\/dictation\/([^/]+)$/.exec(pathname);
  if (teacherDetailMatch) {
    const id = decodeURIComponent(teacherDetailMatch[1]!);
    const idx = mockDictationState.exercises.findIndex((e) => e.id === id);
    if (idx === -1) {
      throw new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Không tìm thấy bài nghe chép chính tả.",
      });
    }
    const cur = mockDictationState.exercises[idx]!;
    if (method === "GET") {
      return { handled: true, data: toDetail(cur, undefined, true) as T };
    }
    if (method === "PATCH") {
      const req = (body ?? {}) as UpdateDictationExerciseRequest;
      const curEditRev = cur.editRevision ?? 1;
      if (
        req.expectedEditRevision !== undefined &&
        req.expectedEditRevision !== curEditRev
      ) {
        throw new ApiError({
          statusCode: 409,
          code: "DICTATION_EDIT_REVISION_CONFLICT",
          message: "Bài nghe chép đã được chỉnh sửa từ phiên khác.",
        });
      }
      const isolateInDraft = cur.status === "PUBLISHED" || Boolean(cur.draft);
      const base = isolateInDraft && cur.draft ? cur.draft : cur;
      const nextSentences: DictationSentence[] = req.sentences
        ? req.sentences.map((s, i) => ({
            id: s.id || `${id}-s${Date.now()}-${i + 1}`,
            order: i + 1,
            text: s.text.trim(),
            startTime: s.startTime ?? undefined,
            endTime: s.endTime ?? undefined,
            audioAssetId: s.audioAssetId || undefined,
            audioPlaybackUrl: s.audioAssetId ? undefined : (s.audioPlaybackUrl || undefined),
            translationVi: s.translationVi?.trim() || undefined,
          }))
        : base.sentences;

      const nextAudioAssetId =
        req.audioAssetId === undefined
          ? base.audioAssetId
          : req.audioAssetId || undefined;
      const nextAudioPlaybackUrl = nextAudioAssetId
        ? undefined
        : req.audioPlaybackUrl === undefined
          ? base.audioPlaybackUrl
          : req.audioPlaybackUrl?.trim() || undefined;

      validateMockSharedAudioTimings(
        nextSentences,
        Boolean(nextAudioAssetId || nextAudioPlaybackUrl),
      );

      const snapshot = {
        title: req.title !== undefined ? req.title.trim() : base.title,
        subtitle:
          req.subtitle !== undefined
            ? req.subtitle?.trim() || undefined
            : base.subtitle,
        description:
          req.description !== undefined
            ? req.description?.trim() || undefined
            : base.description,
        difficulty: req.difficulty ?? base.difficulty,
        tags: req.tags ?? base.tags,
        audioAssetId: nextAudioAssetId,
        audioPlaybackUrl: nextAudioPlaybackUrl,
        sentences: nextSentences,
        sentenceCount: nextSentences.length,
        hasAudio: Boolean(
          nextAudioAssetId ||
            nextAudioPlaybackUrl ||
            nextSentences.some((s) => s.audioAssetId || s.audioPlaybackUrl),
        ),
        createdAt: cur.createdAt,
        updatedAt: new Date().toISOString(),
        publishedAt: cur.publishedAt,
      };

      if (isolateInDraft) {
        mockDictationState.exercises[idx] = {
          ...cur,
          editRevision: curEditRev + 1,
          draft: snapshot,
        };
      } else {
        mockDictationState.exercises[idx] = {
          ...cur,
          ...snapshot,
          editRevision: curEditRev + 1,
        };
      }
      return {
        handled: true,
        data: toDetail(mockDictationState.exercises[idx]!, undefined, true) as T,
      };
    }
    if (method === "DELETE") {
      mockDictationState.exercises.splice(idx, 1);
      return { handled: true, data: { ok: true, id } as T };
    }
  }

  const teacherActionMatch = /^\/teacher\/dictation\/([^/]+)\/(publish|archive)$/.exec(
    pathname,
  );
  if (teacherActionMatch && method === "POST") {
    const id = decodeURIComponent(teacherActionMatch[1]!);
    const action = teacherActionMatch[2]!;
    const ex = mockDictationState.exercises.find((e) => e.id === id);
    if (!ex) {
      throw new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Không tìm thấy bài nghe chép chính tả.",
      });
    }
    if (action === "publish") {
      const target = ex.draft ?? ex;
      validateMockSharedAudioTimings(
        target.sentences,
        Boolean(target.audioAssetId || target.audioPlaybackUrl),
      );
      const nextSig = computeMockSentenceListSignature(target.sentences);
      const hadPriorPublish =
        ex.status === "PUBLISHED" ||
        Boolean(ex.publishedAt) ||
        Boolean(ex.lastPublishedSignature) ||
        Boolean(ex.draft);
      const prevSig =
        ex.lastPublishedSignature ??
        (hadPriorPublish ? computeMockSentenceListSignature(ex.sentences) : nextSig);
      if (hadPriorPublish && prevSig !== nextSig) {
        ex.contentVersion = (ex.contentVersion ?? 1) + 1;
      }
      if (ex.draft) {
        Object.assign(ex, ex.draft);
        ex.draft = undefined;
      }
      ex.lastPublishedSignature = nextSig;
      ex.status = "PUBLISHED";
      ex.publishedAt = ex.publishedAt ?? new Date().toISOString();
    } else {
      if ((ex.status === "PUBLISHED" || Boolean(ex.publishedAt)) && !ex.lastPublishedSignature) {
        ex.lastPublishedSignature = computeMockSentenceListSignature(ex.sentences);
      }
      ex.status = "ARCHIVED";
    }
    ex.editRevision = (ex.editRevision ?? 1) + 1;
    ex.updatedAt = new Date().toISOString();
    return { handled: true, data: toDetail(ex) as T };
  }

  return { handled: false };
}
