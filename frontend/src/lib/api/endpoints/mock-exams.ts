import { apiRequest, buildQueryString } from "../client";
import {
  MockExamMonitorResponseSchema,
  StartMockExamResponseSchema,
  StudentMockExamItemSchema,
  TeacherMockExamItemSchema,
} from "../schemas";
import type {
  CreateMockExamRequest,
  MockExamMonitorResponse,
  StartMockExamResponse,
  StudentMockExamItem,
  TeacherMockExamItem,
} from "../types";

export const mockExamsApi = {
  async listStudent(): Promise<{ items: StudentMockExamItem[] }> {
    const raw = await apiRequest<{ items: unknown[] }>({
      method: "GET",
      path: "/mock-exams/student",
    });
    return {
      items: (raw?.items ?? []).map((item) => StudentMockExamItemSchema.parse(item)),
    };
  },

  async start(sessionId: string): Promise<StartMockExamResponse> {
    const raw = await apiRequest<unknown>({
      method: "POST",
      path: `/mock-exams/${encodeURIComponent(sessionId)}/start`,
    });
    return StartMockExamResponseSchema.parse(raw);
  },

  async advanceToReading(sessionId: string): Promise<StartMockExamResponse> {
    const raw = await apiRequest<unknown>({
      method: "POST",
      path: `/mock-exams/${encodeURIComponent(sessionId)}/advance-to-reading`,
    });
    return StartMockExamResponseSchema.parse(raw);
  },

  async create(payload: CreateMockExamRequest): Promise<TeacherMockExamItem> {
    const raw = await apiRequest<Record<string, unknown>, CreateMockExamRequest>({
      method: "POST",
      path: "/mock-exams",
      body: payload,
    });
    return TeacherMockExamItemSchema.parse({
      enrolledCount: 0,
      submittedCount: 0,
      inProgressCount: 0,
      notStartedCount: 0,
      averageOverallBand: null,
      ...raw,
    });
  },

  async listTeacher(courseId?: string): Promise<{ items: TeacherMockExamItem[] }> {
    const qs = buildQueryString(courseId ? { courseId } : {});
    const raw = await apiRequest<{ items: unknown[] }>({
      method: "GET",
      path: `/mock-exams/teacher${qs}`,
    });
    return {
      items: (raw?.items ?? []).map((item) => TeacherMockExamItemSchema.parse(item)),
    };
  },

  async getMonitor(sessionId: string): Promise<MockExamMonitorResponse> {
    const raw = await apiRequest<unknown>({
      method: "GET",
      path: `/mock-exams/${encodeURIComponent(sessionId)}/monitor`,
    });
    return MockExamMonitorResponseSchema.parse(raw);
  },
};
