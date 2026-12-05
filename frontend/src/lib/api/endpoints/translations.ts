import { apiRequest, buildQueryString } from "../client";
import type {
  ListTeacherTranslationQueueQuery,
  PaginatedResponse,
  TranslationQueueItem,
} from "../types";

export type { ListTeacherTranslationQueueQuery };

export const translationsApi = {
  getTeacherQueue(
    query: ListTeacherTranslationQueueQuery = {},
  ): Promise<PaginatedResponse<TranslationQueueItem>> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<TranslationQueueItem>>({
      method: "GET",
      path: `/translations/teacher-queue${qs}`,
    });
  },
};
