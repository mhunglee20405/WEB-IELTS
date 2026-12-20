import { isMockApiMode } from "../../env";
import { apiRequest, buildQueryString } from "../client";
import type {
  BatchExtensionReviewRequest,
  BatchExtensionReviewResult,
  CreateDayExtensionRequest,
  CreateExtensionRequest,
  DayExtensionResult,
  ExtendableDayOption,
  ExtensionDecisionRequest,
  ExtensionRequestItem,
  PaginatedResponse,
} from "../types";

export const extensionsApi = {
  requestForAssignment(
    studentAssignmentId: string,
    payload: CreateExtensionRequest,
  ): Promise<ExtensionRequestItem> {
    if (isMockApiMode()) {
      return apiRequest<ExtensionRequestItem, CreateExtensionRequest>({
        method: "POST",
        path: `/student-assignments/${encodeURIComponent(studentAssignmentId)}/extensions`,
        body: payload,
      });
    }

    return apiRequest<ExtensionRequestItem, Record<string, unknown>>({
      method: "POST",
      path: "/extension-requests",
      body: {
        studentAssignmentId,
        reason: payload.reason,
        requestedDeadlineAt: payload.requestedDueAt,
      },
    });
  },

  getQuota(): Promise<{ month: string; used: number; limit: number; remaining: number }> {
    return apiRequest<{ month: string; used: number; limit: number; remaining: number }>({
      method: "GET",
      path: "/extension-requests/quota",
    });
  },

  listMine(
    query: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<ExtensionRequestItem>> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<ExtensionRequestItem>>({
      method: "GET",
      path: isMockApiMode() ? `/extensions/mine${qs}` : `/extension-requests/mine${qs}`,
    });
  },

  listPending(
    query: { page?: number; limit?: number } = {},
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<ExtensionRequestItem>> {
    const qs = buildQueryString({ ...query });
    if (isMockApiMode()) {
      return apiRequest<PaginatedResponse<ExtensionRequestItem>>({
        method: "GET",
        path: `/extensions/pending${qs}`,
        signal,
      });
    }

    const liveQuery = buildQueryString({ status: "pending", ...query });
    return apiRequest<PaginatedResponse<ExtensionRequestItem>>({
      method: "GET",
      path: `/extension-requests${liveQuery}`,
      signal,
    });
  },

  listAll(
    query: { page?: number; limit?: number; status?: string } = {},
  ): Promise<PaginatedResponse<ExtensionRequestItem>> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<ExtensionRequestItem>>({
      method: "GET",
      path: isMockApiMode() ? `/extensions${qs}` : `/extension-requests${qs}`,
    });
  },

  decide(id: string, payload: ExtensionDecisionRequest): Promise<ExtensionRequestItem> {
    if (isMockApiMode()) {
      return apiRequest<ExtensionRequestItem, ExtensionDecisionRequest>({
        method: "POST",
        path: `/extensions/${encodeURIComponent(id)}/decision`,
        body: payload,
      });
    }

    const status = payload.decision === "approved" ? "approved" : "rejected";
    return apiRequest<ExtensionRequestItem, Record<string, unknown>>({
      method: "PATCH",
      path: `/extension-requests/${encodeURIComponent(id)}/review`,
      body: {
        status,
        decision: status,
        reviewNote: payload.decisionNote,
        decisionNote: payload.decisionNote,
      },
    });
  },

  getExtendableDays(): Promise<ExtendableDayOption[]> {
    return apiRequest<ExtendableDayOption[]>({
      method: "GET",
      path: "/extensions/extendable-days",
    });
  },

  requestFullDay(payload: CreateDayExtensionRequest): Promise<DayExtensionResult> {
    return apiRequest<DayExtensionResult, CreateDayExtensionRequest>({
      method: "POST",
      path: "/extensions/day",
      body: payload,
    });
  },

  reviewBatch(
    batchGroupId: string,
    payload: BatchExtensionReviewRequest,
  ): Promise<BatchExtensionReviewResult> {
    return apiRequest<BatchExtensionReviewResult, BatchExtensionReviewRequest>({
      method: "PATCH",
      path: `/extensions/batch/${encodeURIComponent(batchGroupId)}/review`,
      body: payload,
    });
  },
};

