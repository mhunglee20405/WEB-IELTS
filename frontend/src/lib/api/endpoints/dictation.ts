import { apiRequest, buildQueryString } from "../client";
import type {
  CreateDictationExerciseRequest,
  DictationExerciseDetail,
  DictationExerciseSummary,
  DictationKind,
  DictationProgress,
  ExamDifficulty,
  ExamTestStatus,
  ImportDictationFromListeningRequest,
  PaginatedResponse,
  SaveDictationProgressRequest,
  UpdateDictationExerciseRequest,
} from "../types";

export interface DictationListQuery {
  status?: ExamTestStatus;
  kind?: DictationKind;
  excludeKind?: DictationKind;
  sourceExamTestId?: string;
  fromCompletedTests?: boolean;
  difficulty?: ExamDifficulty;
  search?: string;
  page?: number;
  limit?: number;
}

export const dictationApi = {
  // Student endpoints
  list(query: DictationListQuery = {}): Promise<PaginatedResponse<DictationExerciseSummary>> {
    const qs = buildQueryString({
      kind: query.kind || undefined,
      sourceExamTestId: query.sourceExamTestId || undefined,
      fromCompletedTests: query.fromCompletedTests ? true : undefined,
      difficulty: query.difficulty || undefined,
      search: query.search?.trim() || undefined,
      page: query.page,
      limit: query.limit,
    });
    return apiRequest<PaginatedResponse<DictationExerciseSummary>>({
      method: "GET",
      path: `/dictation${qs}`,
    });
  },

  importFromListening(
    payload: ImportDictationFromListeningRequest,
  ): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail, ImportDictationFromListeningRequest>({
      method: "POST",
      path: "/dictation/from-listening",
      body: payload,
    });
  },

  splitSentence(
    exerciseId: string,
    sentenceId: string,
  ): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail>({
      method: "POST",
      path: `/dictation/${encodeURIComponent(exerciseId)}/sentences/${encodeURIComponent(sentenceId)}/split`,
    });
  },

  getById(id: string): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail>({
      method: "GET",
      path: `/dictation/${encodeURIComponent(id)}`,
    });
  },

  saveProgress(
    id: string,
    payload: SaveDictationProgressRequest,
  ): Promise<DictationProgress> {
    return apiRequest<DictationProgress, SaveDictationProgressRequest>({
      method: "PUT",
      path: `/dictation/${encodeURIComponent(id)}/progress`,
      body: payload,
    });
  },

  resetProgress(id: string): Promise<DictationProgress> {
    return apiRequest<DictationProgress>({
      method: "POST",
      path: `/dictation/${encodeURIComponent(id)}/reset`,
    });
  },

  // Teacher endpoints
  teacherList(
    query: DictationListQuery = {},
  ): Promise<PaginatedResponse<DictationExerciseSummary>> {
    const qs = buildQueryString({
      status: query.status || undefined,
      kind: query.kind || undefined,
      excludeKind: query.excludeKind || undefined,
      difficulty: query.difficulty || undefined,
      search: query.search?.trim() || undefined,
      page: query.page,
      limit: query.limit,
    });
    return apiRequest<PaginatedResponse<DictationExerciseSummary>>({
      method: "GET",
      path: `/teacher/dictation${qs}`,
    });
  },

  teacherGetById(id: string): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail>({
      method: "GET",
      path: `/teacher/dictation/${encodeURIComponent(id)}`,
    });
  },

  teacherCreate(
    payload: CreateDictationExerciseRequest,
  ): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail, CreateDictationExerciseRequest>({
      method: "POST",
      path: "/teacher/dictation",
      body: payload,
    });
  },

  teacherUpdate(
    id: string,
    payload: UpdateDictationExerciseRequest,
  ): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail, UpdateDictationExerciseRequest>({
      method: "PATCH",
      path: `/teacher/dictation/${encodeURIComponent(id)}`,
      body: payload,
    });
  },

  teacherPublish(id: string): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail>({
      method: "POST",
      path: `/teacher/dictation/${encodeURIComponent(id)}/publish`,
    });
  },

  teacherArchive(id: string): Promise<DictationExerciseDetail> {
    return apiRequest<DictationExerciseDetail>({
      method: "POST",
      path: `/teacher/dictation/${encodeURIComponent(id)}/archive`,
    });
  },

  teacherDelete(id: string): Promise<{ ok: boolean; id: string }> {
    return apiRequest<{ ok: boolean; id: string }>({
      method: "DELETE",
      path: `/teacher/dictation/${encodeURIComponent(id)}`,
    });
  },
};
