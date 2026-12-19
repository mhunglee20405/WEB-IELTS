import { apiRequest, buildQueryString } from "../client";
import { StudentPenaltyAndAttendanceSummarySchema } from "../schemas";
import type {
  PaginatedResponse,
  PenaltyQuery,
  PenaltyRecord,
  PenaltySummary,
  ReversePenaltyRequest,
  StudentPenaltyAndAttendanceSummary,
} from "../types";

export const penaltiesApi = {
  list(query: PenaltyQuery = {}): Promise<PaginatedResponse<PenaltyRecord>> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<PenaltyRecord>>({
      method: "GET",
      path: `/penalties${qs}`,
    });
  },

  getMine(): Promise<PenaltySummary> {
    return apiRequest<PenaltySummary>({
      method: "GET",
      path: "/penalties/mine",
    });
  },

  async getMySummary(month?: string): Promise<StudentPenaltyAndAttendanceSummary> {
    const qs = buildQueryString(month ? { month } : {});
    const res = await apiRequest<unknown>({
      method: "GET",
      path: `/penalties/my-summary${qs}`,
    });
    return StudentPenaltyAndAttendanceSummarySchema.parse(res);
  },

  getByStudent(studentId: string): Promise<PenaltySummary> {
    return apiRequest<PenaltySummary>({
      method: "GET",
      path: `/students/${encodeURIComponent(studentId)}/penalties`,
    });
  },

  reverse(penaltyId: string, payload: ReversePenaltyRequest): Promise<PenaltyRecord> {
    return apiRequest<PenaltyRecord, ReversePenaltyRequest>({
      method: "POST",
      path: `/penalties/${encodeURIComponent(penaltyId)}/reverse`,
      body: payload,
    });
  },
};

