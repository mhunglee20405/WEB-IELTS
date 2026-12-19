import { ApiError } from "../error";
import {
  countDictationWords,
  DICTATION_LONG_SENTENCE_WORD_LIMIT,
  DICTATION_PASS_RATIO,
  splitLongDictationSentence,
} from "@/lib/dictation/dictation-engine";
import type {
  CreateDictationExerciseRequest,
  DictationExerciseDetail,
  DictationExerciseSummary,
  DictationKind,
  DictationProgress,
  DictationSentence,
  DictationSentenceStat,
  ImportDictationFromListeningRequest,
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
        kind: "LISTENING_SECTION",
        difficulty: "FOUNDATION",
        tags: ["Listening Part 1", "Campus", "Library"],
        status: "PUBLISHED",
        contentVersion: 1,
        hasAudio: false,
        sentenceCount: 4,
        longSentenceCount: 0,
        createdAt: now,
        updatedAt: now,
        publishedAt: now,
        sentences: [
          {
            id: "dict-01-s1",
            order: 1,
            text: "Welcome to the university library orientation desk.",
            translationVi: "Chào mừng bạn đến quầy hướng dẫn thư viện đại học.",
            sectionOrdinal: 1,
            sectionTitle: "Section 1",
          },
          {
            id: "dict-01-s2",
            order: 2,
            text: "All new students need to activate their library cards before borrowing books.",
            translationVi: "Tất cả sinh viên mới cần kích hoạt thẻ thư viện trước khi mượn sách.",
            sectionOrdinal: 1,
            sectionTitle: "Section 1",
          },
          {
            id: "dict-01-s3",
            order: 3,
            text: "The main reading room stays open until ten o'clock every evening.",
            translationVi: "Phòng đọc chính mở cửa đến mười giờ mỗi tối.",
            sectionOrdinal: 1,
            sectionTitle: "Section 1",
          },
          {
            id: "dict-01-s4",
            order: 4,
            text: "You can reserve a quiet study booth online up to three days in advance.",
            translationVi: "Bạn có thể đặt phòng học yên tĩnh trực tuyến trước tối đa ba ngày.",
            sectionOrdinal: 1,
            sectionTitle: "Section 1",
          },
        ],
      },
      {
        id: "dict-02",
        title: "IELTS Listening Part 4 — Urban Microclimates & Green Roofs",
        subtitle: "Nghe chép học thuật chủ đề kiến trúc xanh và biến đổi khí hậu đô thị",
        description: "Bài giảng học thuật chuẩn IELTS Part 4.",
        kind: "LISTENING_SECTION",
        difficulty: "TARGET_65",
        tags: ["Listening Part 4", "Environment", "Academic"],
        status: "PUBLISHED",
        contentVersion: 1,
        hasAudio: false,
        sentenceCount: 3,
        longSentenceCount: 0,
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
    incompleteSentenceIds: [],
    incompleteSentenceIndices: [],
    skippedSentenceIds: [],
    completedCount: 0,
    incompleteCount: 0,
    skippedCount: 0,
    passThresholdCount: Math.ceil(totalSentences * DICTATION_PASS_RATIO),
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
  const passThresholdCount = Math.ceil(totalSentences * DICTATION_PASS_RATIO);
  if (!raw) return emptyProgress(totalSentences);

  const idToIndex = new Map<string, number>();
  sentences.forEach((s, idx) => idToIndex.set(s.id, idx));

  const hasIdTracking =
    (raw.completedSentenceIds?.length ?? 0) > 0 ||
    (raw.incompleteSentenceIds?.length ?? 0) > 0 ||
    (raw.skippedSentenceIds?.length ?? 0) > 0 ||
    raw.sentenceStats.some((s) => Boolean(s.sentenceId));

  const completedSet = new Set<number>();
  const incompleteSet = new Set<number>();
  const skippedSet = new Set<number>();
  if (hasIdTracking) {
    for (const sid of raw.completedSentenceIds ?? []) {
      const idx = idToIndex.get(sid);
      if (idx !== undefined) completedSet.add(idx);
    }
    for (const sid of raw.incompleteSentenceIds ?? []) {
      const idx = idToIndex.get(sid);
      if (idx !== undefined) incompleteSet.add(idx);
    }
    for (const sid of raw.skippedSentenceIds ?? []) {
      const idx = idToIndex.get(sid);
      if (idx !== undefined && !completedSet.has(idx)) {
        skippedSet.add(idx);
        incompleteSet.add(idx);
      }
    }
  } else {
    for (const idx of raw.completedSentenceIndices ?? []) {
      if (idx >= 0 && idx < totalSentences) completedSet.add(idx);
    }
    for (const idx of raw.incompleteSentenceIndices ?? []) {
      if (idx >= 0 && idx < totalSentences) incompleteSet.add(idx);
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
    const prev = statsMap.get(idx);
    const listenCount = Math.min(50, Math.max(prev?.listenCount ?? 0, st.listenCount ?? 0));
    const forcedIncomplete =
      !prev?.completed &&
      (Boolean(prev?.incomplete) ||
        Boolean(st.incomplete) ||
        Boolean(st.skipped) ||
        incompleteSet.has(idx) ||
        skippedSet.has(idx) ||
        (!st.completed && listenCount >= 50));

    const completed = forcedIncomplete
      ? false
      : Boolean(prev?.completed || st.completed || completedSet.has(idx));
    const incomplete = completed ? false : forcedIncomplete;
    const skipped = completed
      ? false
      : Boolean(prev?.skipped || st.skipped || skippedSet.has(idx));

    if (completed) {
      completedSet.add(idx);
      incompleteSet.delete(idx);
      skippedSet.delete(idx);
    } else if (incomplete) {
      completedSet.delete(idx);
      incompleteSet.add(idx);
      if (skipped) skippedSet.add(idx);
    }

    const resolvedUserText =
      prev?.completed && !st.completed
        ? prev.userText || st.userText
        : st.userText || prev?.userText;
    const completedAt = completed
      ? (prev?.completedAt ?? st.completedAt)
      : undefined;
    statsMap.set(idx, {
      sentenceId: sentences[idx]!.id,
      sentenceIndex: idx,
      listenCount,
      attempts: Math.max(prev?.attempts ?? 0, st.attempts ?? 0),
      hintsUsed: Math.min(5, Math.max(prev?.hintsUsed ?? 0, st.hintsUsed ?? 0)),
      completed,
      incomplete,
      ...(skipped ? { skipped: true } : {}),
      userText: resolvedUserText,
      ...(completedAt ? { completedAt } : {}),
    });
  }

  for (const idx of incompleteSet) {
    completedSet.delete(idx);
  }

  const completedIndices = Array.from(completedSet).sort((a, b) => a - b);
  const completedIds = completedIndices.map((idx) => sentences[idx]!.id);
  const incompleteIndices = Array.from(incompleteSet)
    .filter((idx) => !completedSet.has(idx))
    .sort((a, b) => a - b);
  const incompleteIds = incompleteIndices.map((idx) => sentences[idx]!.id);
  const skippedIndices = Array.from(skippedSet)
    .filter((idx) => !completedSet.has(idx))
    .sort((a, b) => a - b);
  const skippedIds = skippedIndices.map((idx) => sentences[idx]!.id);
  const sentenceStats = Array.from(statsMap.values()).sort(
    (a, b) => a.sentenceIndex - b.sentenceIndex,
  );
  const allIncompleteSet = new Set<number>(incompleteIndices);
  for (const st of sentenceStats) {
    if ((st.incomplete || st.skipped) && !completedSet.has(st.sentenceIndex)) {
      allIncompleteSet.add(st.sentenceIndex);
    }
  }
  const totalListens = sentenceStats.reduce((sum, s) => sum + s.listenCount, 0);
  const resolvedCount = new Set<number>([...completedSet, ...allIncompleteSet]).size;
  const isCompleted =
    totalSentences > 0 &&
    resolvedCount >= totalSentences &&
    completedIndices.length >= passThresholdCount;

  return {
    currentSentenceIndex: Math.min(
      Math.max(0, raw.currentSentenceIndex),
      Math.max(0, totalSentences - 1),
    ),
    completedSentenceIds: completedIds,
    completedSentenceIndices: completedIndices,
    incompleteSentenceIds: incompleteIds,
    incompleteSentenceIndices: incompleteIndices,
    skippedSentenceIds: skippedIds,
    completedCount: completedIndices.length,
    incompleteCount: allIncompleteSet.size,
    skippedCount: skippedIds.length,
    passThresholdCount,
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
  const longSentenceCount = src.sentences.filter(
    (s) => countDictationWords(s.text) > DICTATION_LONG_SENTENCE_WORD_LIMIT,
  ).length;
  const distinctSections = new Set(
    src.sentences
      .map((s) => s.sectionOrdinal)
      .filter((n): n is number => typeof n === "number" && n >= 1),
  );
  return {
    id: ex.id,
    title: src.title,
    subtitle: src.subtitle,
    description: src.description,
    kind: src.kind ?? ex.kind ?? "LISTENING_SECTION",
    sourceExamTestId: src.sourceExamTestId ?? ex.sourceExamTestId,
    sourcePartId: src.sourcePartId ?? ex.sourcePartId,
    difficulty: src.difficulty,
    tags: src.tags,
    status: ex.status,
    contentVersion: ex.contentVersion ?? 1,
    editRevision: ex.editRevision ?? 1,
    hasUnpublishedDraft: Boolean(ex.draft),
    hasAudio: src.hasAudio,
    sentenceCount: src.sentences.length,
    longSentenceCount,
    ...(distinctSections.size > 0 ? { sectionCount: distinctSections.size } : {}),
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
  if (pathname === "/dictation/from-listening" && method === "POST") {
    const req = (body ?? {}) as ImportDictationFromListeningRequest;
    const now = new Date().toISOString();
    mockDictationIdSeq += 1;
    const id = `dict-import-${Date.now()}-${mockDictationIdSeq}`;
    const kind: DictationKind = req.partId ? "LISTENING_SECTION" : "FULL_TEST";
    const sentences: DictationSentence[] = [
      {
        id: `${id}-s1`,
        order: 1,
        text: "Good morning, welcome to the Harbour Hotel reservation desk.",
        startTime: 0,
        endTime: 6,
        sectionOrdinal: 1,
        sectionTitle: "Section 1",
      },
      {
        id: `${id}-s2`,
        order: 2,
        text: "Although many regional commuters rely on the central railway station during busy mornings, the municipal bus network still serves most suburban students throughout the week.",
        startTime: 6,
        endTime: 18,
        sectionOrdinal: 1,
        sectionTitle: "Section 1",
      },
    ];
    const created: StoredMockExercise = {
      id,
      title: `Listening Import (${req.examTestId})`,
      subtitle: req.partId
        ? `Nhập tự động từ section ${req.partId}`
        : "Nhập tự động toàn bộ đề Listening",
      kind,
      sourceExamTestId: req.examTestId,
      sourcePartId: req.partId,
      difficulty: "TARGET_65",
      tags: ["Listening", kind === "FULL_TEST" ? "Full Test" : "Section 1"],
      status: "DRAFT",
      contentVersion: 1,
      editRevision: 1,
      hasAudio: false,
      sentenceCount: sentences.length,
      longSentenceCount: sentences.filter(
        (s) => countDictationWords(s.text) > DICTATION_LONG_SENTENCE_WORD_LIMIT,
      ).length,
      sentences,
      createdAt: now,
      updatedAt: now,
    };
    mockDictationState.exercises.unshift(created);
    return { handled: true, data: toDetail(created) as T };
  }

  const splitSentenceMatch = /^\/dictation\/([^/]+)\/sentences\/([^/]+)\/split$/.exec(
    pathname,
  );
  if (splitSentenceMatch && method === "POST") {
    const id = decodeURIComponent(splitSentenceMatch[1]!);
    const sentenceId = decodeURIComponent(splitSentenceMatch[2]!);
    const exIdx = mockDictationState.exercises.findIndex((e) => e.id === id);
    if (exIdx === -1) {
      throw new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Không tìm thấy bài nghe chép chính tả.",
      });
    }
    const cur = mockDictationState.exercises[exIdx]!;
    const isolateInDraft = cur.status === "PUBLISHED" || Boolean(cur.draft);
    const base = isolateInDraft && cur.draft ? cur.draft : cur;
    const sIdx = base.sentences.findIndex((s) => s.id === sentenceId);
    if (sIdx === -1) {
      throw new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Không tìm thấy câu cần tách.",
      });
    }
    const target = base.sentences[sIdx]!;
    const [p1, p2] = splitLongDictationSentence(target);
    mockDictationIdSeq += 1;
    const seq = `${Date.now()}-${mockDictationIdSeq}`;
    const shared = {
      audioAssetId: target.audioAssetId,
      audioPlaybackUrl: target.audioAssetId ? undefined : target.audioPlaybackUrl,
      sectionOrdinal: target.sectionOrdinal,
      sectionTitle: target.sectionTitle,
    };
    const nextSentences: DictationSentence[] = [
      ...base.sentences.slice(0, sIdx),
      {
        id: `${id}-split-${seq}-a`,
        order: sIdx + 1,
        text: p1.text,
        startTime: p1.startTime,
        endTime: p1.endTime,
        translationVi: target.translationVi,
        ...shared,
      },
      {
        id: `${id}-split-${seq}-b`,
        order: sIdx + 2,
        text: p2.text,
        startTime: p2.startTime,
        endTime: p2.endTime,
        ...shared,
      },
      ...base.sentences.slice(sIdx + 1),
    ].map((s, i) => ({ ...s, order: i + 1 }));

    const nextSnapshot = {
      ...base,
      sentences: nextSentences,
      sentenceCount: nextSentences.length,
      longSentenceCount: nextSentences.filter(
        (s) => countDictationWords(s.text) > DICTATION_LONG_SENTENCE_WORD_LIMIT,
      ).length,
      updatedAt: new Date().toISOString(),
    };
    if (isolateInDraft) {
      mockDictationState.exercises[exIdx] = {
        ...cur,
        editRevision: (cur.editRevision ?? 1) + 1,
        draft: nextSnapshot,
      };
    } else {
      mockDictationState.exercises[exIdx] = {
        ...cur,
        ...nextSnapshot,
        editRevision: (cur.editRevision ?? 1) + 1,
      };
    }
    return {
      handled: true,
      data: toDetail(mockDictationState.exercises[exIdx]!, undefined, true) as T,
    };
  }

  if (pathname === "/dictation" && method === "GET") {
    const difficulty = searchParams.get("difficulty");
    const kind = searchParams.get("kind");
    const sourceExamTestId = searchParams.get("sourceExamTestId");
    const fromCompletedTests = searchParams.get("fromCompletedTests") === "true";
    const search = (searchParams.get("search") ?? "").trim().toLowerCase();
    const list = mockDictationState.exercises
      .filter((ex) => ex.status === "PUBLISHED")
      .filter((ex) => !difficulty || ex.difficulty === difficulty)
      .filter((ex) => !kind || (ex.kind ?? "LISTENING_SECTION") === kind)
      .filter((ex) => {
        if (sourceExamTestId && fromCompletedTests) {
          return ex.sourceExamTestId === sourceExamTestId;
        }
        if (sourceExamTestId) {
          return ex.sourceExamTestId === sourceExamTestId;
        }
        if (fromCompletedTests) {
          return Boolean(ex.sourceExamTestId);
        }
        return true;
      })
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

    const sentenceCount = ex.sentences.length;
    const idToIndex = new Map<string, number>();
    ex.sentences.forEach((s, idx) => idToIndex.set(s.id, idx));

    const payloadHasCompletedIds = Array.isArray(payload.completedSentenceIds);
    const payloadHasIncompleteIds = Array.isArray(payload.incompleteSentenceIds);
    const payloadHasAnyStatId = (payload.sentenceStats ?? []).some(
      (st) => typeof st?.sentenceId === "string" && st.sentenceId.trim().length > 0,
    );
    const payloadUsesIdTracking =
      payloadHasCompletedIds || payloadHasIncompleteIds || payloadHasAnyStatId;

    // H-02: Canonicalize and reject duplicate or colliding sentenceStats entries (same rule as Backend DictationService)
    const seenRawStatIds = new Set<string>();
    const seenLegacyStatIndices = new Set<number>();
    const seenResolvedStatIndices = new Set<number>();
    for (const st of payload.sentenceStats ?? []) {
      const cleanStatId =
        typeof st?.sentenceId === "string" ? st.sentenceId.trim() : "";
      if (cleanStatId) {
        if (seenRawStatIds.has(cleanStatId)) {
          throw new ApiError({
            statusCode: 400,
            code: "BAD_REQUEST",
            message: "Duplicate sentenceId in sentenceStats payload.",
          });
        }
        seenRawStatIds.add(cleanStatId);
        const resolvedIdx = idToIndex.get(cleanStatId);
        if (resolvedIdx !== undefined) {
          if (seenResolvedStatIndices.has(resolvedIdx)) {
            throw new ApiError({
              statusCode: 400,
              code: "BAD_REQUEST",
              message: "Conflicting sentenceStats entries resolve to the same sentence.",
            });
          }
          seenResolvedStatIndices.add(resolvedIdx);
        }
      } else if (Number.isInteger(st?.sentenceIndex)) {
        if (seenLegacyStatIndices.has(st.sentenceIndex)) {
          throw new ApiError({
            statusCode: 400,
            code: "BAD_REQUEST",
            message: "Duplicate sentenceIndex in sentenceStats payload.",
          });
        }
        seenLegacyStatIndices.add(st.sentenceIndex);
        if (st.sentenceIndex >= 0 && st.sentenceIndex < sentenceCount) {
          if (seenResolvedStatIndices.has(st.sentenceIndex)) {
            throw new ApiError({
              statusCode: 400,
              code: "BAD_REQUEST",
              message: "Conflicting sentenceStats entries resolve to the same sentence.",
            });
          }
          seenResolvedStatIndices.add(st.sentenceIndex);
        }
      }
    }

    const reconciledExisting = reconcileProgress(existing, ex.sentences);
    const previouslyCompletedSet = new Set<number>(
      reconciledExisting.completedSentenceIndices ?? [],
    );
    const previouslyLockedIncompleteSet = new Set<number>();
    for (const idx of reconciledExisting.incompleteSentenceIndices ?? []) {
      if (!previouslyCompletedSet.has(idx)) {
        previouslyLockedIncompleteSet.add(idx);
      }
    }
    const mergedStatsByIndex = new Map<number, DictationSentenceStat>();
    for (const st of reconciledExisting.sentenceStats) {
      if (st.completed) {
        previouslyCompletedSet.add(st.sentenceIndex);
      } else if (
        (st.incomplete || st.listenCount >= 50) &&
        !previouslyCompletedSet.has(st.sentenceIndex)
      ) {
        previouslyLockedIncompleteSet.add(st.sentenceIndex);
      }
      mergedStatsByIndex.set(st.sentenceIndex, {
        ...st,
        incomplete: Boolean((st.incomplete || st.listenCount >= 50) && !st.completed),
      });
    }

    const completedIndexSet = new Set<number>(previouslyCompletedSet);
    const incompleteIndexSet = new Set<number>(previouslyLockedIncompleteSet);
    const skippedIndexSet = new Set<number>();
    for (const sid of reconciledExisting.skippedSentenceIds ?? []) {
      const idx = idToIndex.get(sid);
      if (idx !== undefined && !previouslyCompletedSet.has(idx)) {
        skippedIndexSet.add(idx);
      }
    }
    const canUseLegacyIndices = !payloadUsesIdTracking;

    if (payloadHasCompletedIds) {
      for (const sid of payload.completedSentenceIds!) {
        if (typeof sid !== "string" || !sid.trim()) continue;
        const idx = idToIndex.get(sid.trim());
        if (idx !== undefined && !previouslyLockedIncompleteSet.has(idx)) {
          completedIndexSet.add(idx);
        }
      }
    } else if (canUseLegacyIndices) {
      for (const rawIdx of payload.completedSentenceIndices ?? []) {
        if (
          Number.isInteger(rawIdx) &&
          rawIdx >= 0 &&
          rawIdx < sentenceCount &&
          !previouslyLockedIncompleteSet.has(rawIdx)
        ) {
          completedIndexSet.add(rawIdx);
        }
      }
    }

    if (payloadHasIncompleteIds) {
      for (const sid of payload.incompleteSentenceIds!) {
        if (typeof sid !== "string" || !sid.trim()) continue;
        const idx = idToIndex.get(sid.trim());
        if (idx !== undefined && !previouslyCompletedSet.has(idx)) {
          incompleteIndexSet.add(idx);
        }
      }
    } else if (canUseLegacyIndices) {
      for (const rawIdx of payload.incompleteSentenceIndices ?? []) {
        if (
          Number.isInteger(rawIdx) &&
          rawIdx >= 0 &&
          rawIdx < sentenceCount &&
          !previouslyCompletedSet.has(rawIdx)
        ) {
          incompleteIndexSet.add(rawIdx);
        }
      }
    }

    for (const st of payload.sentenceStats ?? []) {
      let idx: number | undefined;
      const cleanStatId =
        typeof st?.sentenceId === "string" ? st.sentenceId.trim() : "";
      if (cleanStatId) {
        // Never fall back to sentenceIndex when sentenceId is unknown/deleted
        idx = idToIndex.get(cleanStatId);
      } else if (
        canUseLegacyIndices &&
        Number.isInteger(st?.sentenceIndex) &&
        st.sentenceIndex >= 0 &&
        st.sentenceIndex < sentenceCount
      ) {
        idx = st.sentenceIndex;
      }
      if (idx === undefined) continue;

      const prev = mergedStatsByIndex.get(idx);
      const wasPreviouslyCompleted = previouslyCompletedSet.has(idx);
      const listenCount = Math.min(
        50,
        Math.max(prev?.listenCount ?? 0, Math.max(0, Number(st.listenCount) || 0)),
      );
      const attempts = Math.max(prev?.attempts ?? 0, Math.max(0, Number(st.attempts) || 0));
      const hintsUsed = Math.min(
        5,
        Math.max(prev?.hintsUsed ?? 0, Math.max(0, Number(st.hintsUsed) || 0)),
      );
      const incomingCompleted = Boolean(st.completed);

      const incomingSkipped = Boolean(st.skipped);
      const finalSkipped =
        !wasPreviouslyCompleted &&
        (skippedIndexSet.has(idx) || Boolean(prev?.skipped) || incomingSkipped);
      const lockedIncompleteAt50 =
        !wasPreviouslyCompleted &&
        (previouslyLockedIncompleteSet.has(idx) ||
          Boolean(prev?.incomplete) ||
          Boolean(st.incomplete) ||
          finalSkipped ||
          incompleteIndexSet.has(idx) ||
          listenCount >= 50);

      const finalCompleted = lockedIncompleteAt50
        ? false
        : Boolean(wasPreviouslyCompleted || incomingCompleted || completedIndexSet.has(idx));
      const finalIncomplete = finalCompleted ? false : lockedIncompleteAt50;

      if (finalCompleted) {
        completedIndexSet.add(idx);
        incompleteIndexSet.delete(idx);
        skippedIndexSet.delete(idx);
      } else if (finalIncomplete) {
        completedIndexSet.delete(idx);
        incompleteIndexSet.add(idx);
        if (finalSkipped) skippedIndexSet.add(idx);
      }

      const incomingUserText =
        typeof st.userText === "string" && st.userText.trim()
          ? st.userText.trim()
          : undefined;
      const resolvedUserText =
        prev?.completed && !incomingCompleted
          ? prev.userText ?? incomingUserText
          : incomingUserText ?? prev?.userText;
      const completedAt = finalCompleted
        ? (prev?.completedAt ?? new Date().toISOString())
        : undefined;

      mergedStatsByIndex.set(idx, {
        sentenceId: ex.sentences[idx]!.id,
        sentenceIndex: idx,
        listenCount,
        attempts,
        hintsUsed,
        completed: finalCompleted,
        incomplete: finalIncomplete,
        ...(finalSkipped && !finalCompleted ? { skipped: true } : {}),
        ...(resolvedUserText ? { userText: resolvedUserText } : {}),
        ...(completedAt ? { completedAt } : {}),
      });
    }

    for (const idx of incompleteIndexSet) {
      if (!previouslyCompletedSet.has(idx)) {
        completedIndexSet.delete(idx);
      }
    }
    for (const idx of completedIndexSet) {
      const prev = mergedStatsByIndex.get(idx);
      if (prev) {
        prev.completed = true;
        prev.incomplete = false;
      } else {
        mergedStatsByIndex.set(idx, {
          sentenceId: ex.sentences[idx]!.id,
          sentenceIndex: idx,
          listenCount: 0,
          attempts: 1,
          hintsUsed: 0,
          completed: true,
          incomplete: false,
        });
      }
    }

    const safeCompletedIndices = Array.from(completedIndexSet).sort((a, b) => a - b);
    const safeCompletedIds = safeCompletedIndices.map((idx) => ex.sentences[idx]!.id);
    const safeIncompleteIndices = Array.from(incompleteIndexSet)
      .filter((idx) => !completedIndexSet.has(idx))
      .sort((a, b) => a - b);
    const safeIncompleteIds = safeIncompleteIndices.map((idx) => ex.sentences[idx]!.id);
    const safeSkippedIds = Array.from(skippedIndexSet)
      .filter((idx) => !completedIndexSet.has(idx))
      .sort((a, b) => a - b)
      .map((idx) => ex.sentences[idx]!.id);
    const safeStats = Array.from(mergedStatsByIndex.values()).sort(
      (a, b) => a.sentenceIndex - b.sentenceIndex,
    );
    const totalListens = safeStats.reduce((sum, s) => sum + s.listenCount, 0);
    const passThresholdCount = Math.ceil(sentenceCount * DICTATION_PASS_RATIO);
    const resolvedCount = new Set<number>([...safeCompletedIndices, ...safeIncompleteIndices]).size;
    const isCompleted =
      sentenceCount > 0 &&
      resolvedCount >= sentenceCount &&
      safeCompletedIndices.length >= passThresholdCount;

    const reconciled: DictationProgress = {
      currentSentenceIndex: Math.min(
        Math.max(0, payload.currentSentenceIndex ?? 0),
        Math.max(0, sentenceCount - 1),
      ),
      completedSentenceIds: safeCompletedIds,
      completedSentenceIndices: safeCompletedIndices,
      incompleteSentenceIds: safeIncompleteIds,
      incompleteSentenceIndices: safeIncompleteIndices,
      skippedSentenceIds: safeSkippedIds,
      completedCount: safeCompletedIndices.length,
      incompleteCount: safeIncompleteIndices.length,
      skippedCount: safeSkippedIds.length,
      passThresholdCount,
      totalSentences: sentenceCount,
      sentenceStats: safeStats,
      totalListens,
      revision: (existing?.revision ?? 0) + 1,
      resetCount: currentResetCount,
      contentVersion: liveVersion,
      isCompleted,
      completedAt: isCompleted
        ? (existing?.completedAt ?? new Date().toISOString())
        : undefined,
    };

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
    const kind = searchParams.get("kind");
    const excludeKind = searchParams.get("excludeKind");
    const difficulty = searchParams.get("difficulty");
    const search = (searchParams.get("search") ?? "").trim().toLowerCase();
    const list = mockDictationState.exercises
      .filter((ex) => !status || ex.status === status)
      .filter((ex) => !kind || (ex.draft?.kind ?? ex.kind ?? "LISTENING_SECTION") === kind)
      .filter(
        (ex) => !excludeKind || (ex.draft?.kind ?? ex.kind ?? "LISTENING_SECTION") !== excludeKind,
      )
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
      sectionOrdinal: s.sectionOrdinal ?? undefined,
      sectionTitle: s.sectionTitle?.trim() || undefined,
    }));
    const hasSharedAudio = Boolean(req.audioAssetId || req.audioPlaybackUrl);
    validateMockSharedAudioTimings(sentences, hasSharedAudio);
    const created: StoredMockExercise = {
      id,
      title: req.title.trim(),
      subtitle: req.subtitle?.trim() || undefined,
      description: req.description?.trim() || undefined,
      kind: req.kind ?? "LISTENING_SECTION",
      sourceExamTestId: req.sourceExamTestId || undefined,
      sourcePartId: req.sourcePartId || undefined,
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
      longSentenceCount: sentences.filter(
        (s) => countDictationWords(s.text) > DICTATION_LONG_SENTENCE_WORD_LIMIT,
      ).length,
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
            sectionOrdinal: s.sectionOrdinal ?? undefined,
            sectionTitle: s.sectionTitle?.trim() || undefined,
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
        kind: req.kind ?? base.kind ?? cur.kind ?? "LISTENING_SECTION",
        sourceExamTestId:
          req.sourceExamTestId !== undefined
            ? req.sourceExamTestId || undefined
            : (base.sourceExamTestId ?? cur.sourceExamTestId),
        sourcePartId:
          req.sourcePartId !== undefined
            ? req.sourcePartId || undefined
            : (base.sourcePartId ?? cur.sourcePartId),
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
