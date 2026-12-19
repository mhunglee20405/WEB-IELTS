import { apiRequest, buildQueryString } from "../client";
import {
  AdminResetPasswordResponseSchema,
  TeacherStudentRosterResponseSchema,
} from "../schemas";
import type {
  AdminResetPasswordRequest,
  AdminResetPasswordResponse,
  AuthUser,
  CreateUserRequest,
  PaginatedResponse,
  TeacherStudentRosterItem,
  UpdateUserRequest,
  UpdateProfileRequest,
  UserRole,
} from "../types";

export interface ListUsersQuery {
  page?: number;
  limit?: number;
  role?: string;
  search?: string;
  status?: string;
}

export interface ListTeacherStudentRosterQuery {
  courseId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export const usersApi = {
  list(query: ListUsersQuery = {}): Promise<PaginatedResponse<AuthUser>> {
    const qs = buildQueryString({ ...query });
    return apiRequest<PaginatedResponse<AuthUser>>({
      method: "GET",
      path: `/users${qs}`,
    });
  },

  listTeachers(search?: string): Promise<PaginatedResponse<AuthUser>> {
    const qs = buildQueryString({ search });
    return apiRequest<PaginatedResponse<AuthUser>>({
      method: "GET",
      path: `/users/teachers${qs}`,
    });
  },

  async listTeacherStudentRoster(
    query: ListTeacherStudentRosterQuery = {},
  ): Promise<PaginatedResponse<TeacherStudentRosterItem>> {
    const qs = buildQueryString({ ...query });
    const raw = await apiRequest<unknown>({
      method: "GET",
      path: `/users/students/roster${qs}`,
    });
    return TeacherStudentRosterResponseSchema.parse(raw);
  },

  create(payload: CreateUserRequest): Promise<AuthUser> {
    const rawPayload = payload as unknown as Record<string, unknown>;
    const normalizedRoles =
      Array.isArray(payload.roles) && payload.roles.length > 0
        ? Array.from(new Set(payload.roles))
        : rawPayload.role
          ? [rawPayload.role as UserRole]
          : (["student"] as UserRole[]);
    const role = (rawPayload.role as UserRole | undefined) || normalizedRoles[0] || "student";
    const body = {
      fullName: payload.fullName,
      email: payload.email,
      password: payload.password,
      role,
      roles: normalizedRoles,
      timezone: payload.timezone,
    };
    return apiRequest<AuthUser, typeof body>({
      method: "POST",
      path: "/users",
      body,
    });
  },

  getById(id: string): Promise<AuthUser> {
    return apiRequest<AuthUser>({
      method: "GET",
      path: `/users/${encodeURIComponent(id)}`,
    });
  },

  update(id: string, payload: UpdateUserRequest): Promise<AuthUser> {
    const rawPayload = payload as unknown as Record<string, unknown>;
    const normalizedRoles =
      Array.isArray(payload.roles) && payload.roles.length > 0
        ? Array.from(new Set(payload.roles))
        : rawPayload.role
          ? [rawPayload.role as UserRole]
          : undefined;
    const body: Record<string, unknown> = {
      fullName: payload.fullName,
      status: payload.status,
      timezone: payload.timezone,
    };
    if (payload.entryBand !== undefined) {
      body.entryBand = payload.entryBand;
    }
    if (normalizedRoles && normalizedRoles.length > 0) {
      body.role = normalizedRoles[0];
      body.roles = normalizedRoles;
    }
    return apiRequest<AuthUser, typeof body>({
      method: "PATCH",
      path: `/users/${encodeURIComponent(id)}`,
      body,
    });
  },

  updateOwnProfile(payload: UpdateProfileRequest): Promise<AuthUser> {
    return apiRequest<AuthUser, UpdateProfileRequest>({
      method: "PATCH",
      path: "/users/me",
      body: payload,
    });
  },

  async resetUserPassword(
    id: string,
    payload: AdminResetPasswordRequest = {},
  ): Promise<AdminResetPasswordResponse> {
    const body: AdminResetPasswordRequest = {};
    const trimmedPassword = payload.newPassword?.trim();
    if (trimmedPassword) {
      body.newPassword = trimmedPassword;
    }
    if (payload.requirePasswordChange !== undefined) {
      body.requirePasswordChange = payload.requirePasswordChange;
    }
    const trimmedReason = payload.reason?.trim();
    if (trimmedReason) {
      body.reason = trimmedReason;
    }
    const raw = await apiRequest<unknown, AdminResetPasswordRequest>({
      method: "POST",
      path: `/users/${encodeURIComponent(id)}/reset-password`,
      body,
    });
    return AdminResetPasswordResponseSchema.parse(raw);
  },

  resetStudentPassword(
    id: string,
    payload: AdminResetPasswordRequest = {},
  ): Promise<AdminResetPasswordResponse> {
    return this.resetUserPassword(id, payload);
  },
};

