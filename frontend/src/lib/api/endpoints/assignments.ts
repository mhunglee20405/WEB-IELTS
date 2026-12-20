import { isMockApiMode } from "../../env";
import { apiRequest, buildQueryString } from "../client";
import type {
  Assignment,
  AssignmentFilterTab,
  CreateAssignmentRequest,
  PaginatedResponse,
  ScheduleHealthResponse,
  StudentAssignmentSummary,
  UpdateAssignmentRequest,
} from "../types";

export interface ListAssignmentsQuery {
  page?: number;
  limit?: number;
  status?: string;
  assignedDate?: string;
}

export const assignmentsApi = {
  create(payload: CreateAssignmentRequest): Promise<Assignment> {
    const rawPayload = payload as unknown as Record<string, unknown>;
    const exerciseId = (payload.exerciseId || payload.examTestId || rawPayload.exerciseId || rawPayload.examTestId) as string;
    const body: Record<string, unknown> = {
      courseId: payload.courseId,
      exerciseId,
      title: payload.title,
      assignedDate: payload.assignedDate,
    };
    if (payload.idempotencyKey) body.idempotencyKey = payload.idempotencyKey;
    if (payload.examTestId) body.examTestId = payload.examTestId;
    if (payload.openAt) body.openAt = payload.openAt;
    if (payload.dueAt) body.dueAt = payload.dueAt;
    if (payload.timezone) body.timezone = payload.timezone;
    if (payload.requiredScope) body.requiredScope = payload.requiredScope;
    if (payload.requiredScope === "PART" && payload.requiredPartId) {
      body.requiredPartId = payload.requiredPartId;
    }
    if (payload.allowedModes && payload.allowedModes.length > 0) {
      body.allowedModes = payload.allowedModes;
    }
    if (typeof payload.durationSecondsOverride === "number" && !isNaN(payload.durationSecondsOverride)) {
      body.durationSecondsOverride = payload.durationSecondsOverride;
    }
    if (typeof payload.maxAttempts === "number" && !isNaN(payload.maxAttempts)) {
      body.maxAttempts = payload.maxAttempts;
    }
    if (payload.allowRetake !== undefined) {
      body.allowRetake = payload.allowRetake;
    }
    if (payload.strictExamMode !== undefined) {
      body.strictExamMode = payload.strictExamMode;
    }
    return apiRequest<Assignment, typeof body>({
      method: "POST",
      path: "/assignments",
      body,
    });
  },

  listMine(
    query: ListAssignmentsQuery & { tab?: AssignmentFilterTab } = {},
  ): Promise<PaginatedResponse<StudentAssignmentSummary> & { counts?: Record<AssignmentFilterTab, number> }> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<StudentAssignmentSummary>>({
      method: "GET",
      path: `/assignments/mine${qs}`,
    });
  },

  async listAllMine() {
    const first = await assignmentsApi.listMine({ page: 1, limit: 100 });
    const items = [...first.items];
    for (let page = 2; page <= first.totalPages; page++) {
      const next = await assignmentsApi.listMine({ page, limit: 100 });
      items.push(...next.items);
    }
    return { items };
  },

  listByCourse(
    courseId: string,
    query: ListAssignmentsQuery = {},
  ): Promise<PaginatedResponse<Assignment>> {
    if (isMockApiMode()) {
      const qs = buildQueryString({ ...query });
      return apiRequest<PaginatedResponse<Assignment>>({
        method: "GET",
        path: `/assignments/course/${encodeURIComponent(courseId)}${qs}`,
      });
    }
    const qs = buildQueryString({ courseId, ...query });
    return apiRequest<PaginatedResponse<Assignment>>({
      method: "GET",
      path: `/assignments${qs}`,
    });
  },

  getById(id: string): Promise<Assignment> {
    return apiRequest<Assignment>({
      method: "GET",
      path: `/assignments/${encodeURIComponent(id)}`,
    });
  },

  update(id: string, payload: UpdateAssignmentRequest): Promise<Assignment> {
    const body: Record<string, unknown> = { ...payload };
    if (payload.dueAt && !body.deadlineAt) {
      body.deadlineAt = payload.dueAt;
    }
    return apiRequest<Assignment, typeof body>({
      method: "PATCH",
      path: `/assignments/${encodeURIComponent(id)}`,
      body,
    });
  },

  listStudents(
    assignmentId: string,
    query: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<StudentAssignmentSummary>> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<StudentAssignmentSummary>>({
      method: "GET",
      path: `/assignments/${encodeURIComponent(assignmentId)}/students${qs}`,
    });
  },

  async listByStudentForTeacher(
    studentId: string,
    query: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<StudentAssignmentSummary>> {
    const qs = buildQueryString({ ...query });
    const res = await apiRequest<
      PaginatedResponse<StudentAssignmentSummary> | StudentAssignmentSummary[]
    >({
      method: "GET",
      path: `/assignments/student-progress/${encodeURIComponent(studentId)}${qs}`,
    });
    if (Array.isArray(res)) {
      return {
        items: res,
        page: query.page ?? 1,
        limit: query.limit ?? (res.length || 20),
        total: res.length,
        totalPages: 1,
      };
    }
    return res;
  },

  getScheduleHealth(): Promise<ScheduleHealthResponse> {
    return apiRequest<ScheduleHealthResponse>({
      method: "GET",
      path: "/assignments/schedule-health",
    });
  },
};

