import { apiRequest, buildQueryString } from "../client";
import type {
  CreateDailyGoalRequest,
  DailyGoalItem,
  DailyGoalStatus,
  DailyGoalStudentTodayItem,
  UpdateDailyGoalRequest,
} from "../types";

export interface TeacherDailyGoalsQuery {
  courseId?: string;
  status?: DailyGoalStatus;
}

export const dailyGoalsApi = {
  create(payload: CreateDailyGoalRequest): Promise<DailyGoalItem> {
    return apiRequest<DailyGoalItem, CreateDailyGoalRequest>({
      method: "POST",
      path: "/daily-goals",
      body: payload,
    });
  },

  listForTeacher(
    query: TeacherDailyGoalsQuery = {},
  ): Promise<{ items: DailyGoalItem[] }> {
    const qs = buildQueryString({ ...query });
    return apiRequest<{ items: DailyGoalItem[] }>({
      method: "GET",
      path: `/daily-goals/teacher${qs}`,
    });
  },

  update(id: string, payload: UpdateDailyGoalRequest): Promise<DailyGoalItem> {
    return apiRequest<DailyGoalItem, UpdateDailyGoalRequest>({
      method: "PATCH",
      path: `/daily-goals/${encodeURIComponent(id)}`,
      body: payload,
    });
  },

  getStudentToday(): Promise<DailyGoalStudentTodayItem[]> {
    return apiRequest<DailyGoalStudentTodayItem[]>({
      method: "GET",
      path: "/daily-goals/student/today",
    });
  },
};
