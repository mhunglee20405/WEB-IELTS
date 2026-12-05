import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminAuditPage from "@/app/admin/audit/page";
import AdminUsersPage from "@/app/admin/users/page";
import * as clientModule from "@/lib/api/client";
import * as endpointsIndex from "@/lib/api/endpoints";
import { assignmentsApi, coursesApi, studentAssignmentsApi, usersApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/error";
import { resetMockStore } from "@/lib/api/mocks/router";
import type {
  Assignment,
  AuthUser,
  Course,
  PaginatedResponse,
  StudentAssignmentSummary,
} from "@/lib/api/types";
import { fetchTeacherTranslationQueue } from "@/lib/teacher/data-helpers";

let mockCurrentUser: AuthUser = {
  id: "adm-01",
  email: "admin@ielts.vn",
  fullName: "Huỳnh Khôi",
  roles: ["admin", "teacher"],
  status: "active",
  timezone: "Asia/Ho_Chi_Minh",
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/admin/users",
  useParams: () => ({}),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => true,
  };
});

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "authenticated" as const,
    user: mockCurrentUser,
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

function renderWithQuery(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}

describe("Sprint 3 — Admin Multi-Role, Self-Lockout Guard, Audit Logs & Queue Concurrency", () => {
  beforeEach(() => {
    resetMockStore();
    mockCurrentUser = {
      id: "adm-01",
      email: "admin@ielts.vn",
      fullName: "Huỳnh Khôi",
      roles: ["admin", "teacher"],
      status: "active",
      timezone: "Asia/Ho_Chi_Minh",
    };
    vi.restoreAllMocks();
  });

  it("preserves secondary roles in EditUserForm and usersApi.update for multi-role accounts", async () => {
    // Log in as another admin so adm-01 is not self-locked
    mockCurrentUser = {
      id: "adm-root",
      email: "root@ielts.vn",
      fullName: "Root Admin",
      roles: ["admin"],
      status: "active",
      timezone: "Asia/Ho_Chi_Minh",
    };

    const apiSpy = vi.spyOn(clientModule, "apiRequest");
    const updateSpy = vi.spyOn(usersApi, "update");

    renderWithQuery(<AdminUsersPage />);

    expect(await screen.findByText("Huỳnh Khôi")).toBeInTheDocument();

    // Open Edit modal for Huỳnh Khôi (adm-01: ["admin", "teacher"], last row in mock store)
    const editButtons = screen.getAllByRole("button", {
      name: /Sửa quyền \/ Trạng thái/i,
    });
    fireEvent.click(editButtons[editButtons.length - 1]!);

    const adminCheckbox = await screen.findByRole("checkbox", { name: /Quản trị viên/i });
    const teacherCheckbox = screen.getByRole("checkbox", { name: /Giảng viên/i });
    const studentCheckbox = screen.getByRole("checkbox", { name: /Học viên/i });

    expect(adminCheckbox).toBeChecked();
    expect(teacherCheckbox).toBeChecked();
    expect(studentCheckbox).not.toBeChecked();

    // Update name without touching role checkboxes -> must preserve ["admin", "teacher"]!
    fireEvent.change(screen.getByDisplayValue("Huỳnh Khôi"), {
      target: { value: "Huỳnh Khôi Updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy.mock.calls[0]?.[0]).toBe("adm-01");
    expect(updateSpy.mock.calls[0]?.[1]?.roles).toEqual(
      expect.arrayContaining(["admin", "teacher"]),
    );

    const patchCall = apiSpy.mock.calls.find(
      (c) => c[0].method === "PATCH" && c[0].path === "/users/adm-01",
    );
    expect((patchCall?.[0].body as { roles?: string[] })?.roles).toEqual([
      "admin",
      "teacher",
    ]);
  });

  it("enforces Self-Lockout Guard when editing own admin account", async () => {
    mockCurrentUser = {
      id: "adm-01",
      email: "admin@ielts.vn",
      fullName: "Huỳnh Khôi",
      roles: ["admin", "teacher"],
      status: "active",
      timezone: "Asia/Ho_Chi_Minh",
    };

    renderWithQuery(<AdminUsersPage />);
    expect(await screen.findByText("Huỳnh Khôi")).toBeInTheDocument();

    const editButtons = screen.getAllByRole("button", {
      name: /Sửa quyền \/ Trạng thái/i,
    });
    fireEvent.click(editButtons[editButtons.length - 1]!);

    const statusSelect = await screen.findByLabelText(/^Trạng thái tài khoản$/i);
    const adminCheckbox = screen.getByRole("checkbox", { name: /Quản trị viên/i });
    const teacherCheckbox = screen.getByRole("checkbox", { name: /Giảng viên/i });

    expect(statusSelect).toBeDisabled();
    expect(adminCheckbox).toBeChecked();
    expect(adminCheckbox).toBeDisabled();
    expect(teacherCheckbox).not.toBeDisabled();
  });

  it("fetches GET /audit-logs via auditApi.list and renders Nhật ký hệ thống alongside Điểm phạt & Hoàn tác", async () => {
    const auditApi = (
      endpointsIndex as unknown as {
        auditApi?: {
          list: (params?: { page?: number; limit?: number }) => Promise<PaginatedResponse<{
            id: string;
            action: string;
            actor: string;
            entityType: string;
            createdAt: string;
          }>>;
        };
      }
    ).auditApi;

    expect(auditApi).toBeDefined();
    const listRes = await auditApi!.list({ page: 1, limit: 10 });
    expect(listRes.items.length).toBeGreaterThan(0);
    expect(listRes.items[0]).toEqual(
      expect.objectContaining({
        action: expect.any(String),
        actor: expect.any(String),
        entityType: expect.any(String),
        createdAt: expect.any(String),
      }),
    );

    renderWithQuery(<AdminAuditPage />);

    // Default section shows Điểm phạt & Hoàn tác
    expect(await screen.findByText("Khổng Phú Cường")).toBeInTheDocument();

    // Switch to Nhật ký hệ thống
    const sysLogsTab = screen.getByRole("tab", { name: /Nhật ký hệ thống/i });
    fireEvent.click(sysLogsTab);

    expect(await screen.findByText(listRes.items[0]!.action)).toBeInTheDocument();
    expect(screen.getAllByText(listRes.items[0]!.actor).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(listRes.items[0]!.entityType).length).toBeGreaterThanOrEqual(1);
  });

  it("fetches teacher translation queue in a single GET /translations/teacher-queue call and rethrows non-404 errors without legacy fallback", async () => {
    const translationsApi = (
      endpointsIndex as unknown as {
        translationsApi?: {
          getTeacherQueue: (query?: {
            status?: string;
            courseId?: string;
            assignmentId?: string;
            page?: number;
            limit?: number;
          }) => Promise<PaginatedResponse<{
            summary: StudentAssignmentSummary;
            workspace: {
              translationId: string;
              studentAssignmentId: string;
              passageTitle: string;
              passageHtml: string;
              draftText: string;
              status: string;
            };
          }>>;
        };
      }
    ).translationsApi;

    expect(translationsApi).toBeDefined();

    const coursesSpy = vi.spyOn(coursesApi, "list");
    const listStudentsSpy = vi.spyOn(assignmentsApi, "listStudents");
    const getTransSpy = vi.spyOn(studentAssignmentsApi, "getTranslation");
    const queueSpy = vi.spyOn(translationsApi!, "getTeacherQueue");

    // Verify mock router handles GET /translations/teacher-queue in 1 call
    const queue = await fetchTeacherTranslationQueue();
    expect(queueSpy).toHaveBeenCalledTimes(1);
    expect(queueSpy).toHaveBeenCalledWith({ limit: 100 });
    expect(coursesSpy).not.toHaveBeenCalled();
    expect(listStudentsSpy).not.toHaveBeenCalled();
    expect(getTransSpy).not.toHaveBeenCalled();
    expect(queue.length).toBeGreaterThanOrEqual(1);
    expect(queue[0]?.workspace.translationId).toBe("tr-06");

    // Non-404 errors (e.g. 429) must be rethrown immediately without triggering N+1 fallback
    queueSpy.mockRejectedValueOnce(
      new ApiError({
        statusCode: 429,
        code: "TOO_MANY_REQUESTS",
        message: "Rate limited",
      }),
    );
    await expect(fetchTeacherTranslationQueue()).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(coursesSpy).not.toHaveBeenCalled();
  });

  it("falls back to bounded-concurrency (<= 5) multi-call path ONLY when GET /translations/teacher-queue returns 404, ignoring per-item 404/403 and rethrowing 429", async () => {
    const translationsApi = (
      endpointsIndex as unknown as {
        translationsApi?: {
          getTeacherQueue: () => Promise<unknown>;
        };
      }
    ).translationsApi;

    expect(translationsApi).toBeDefined();
    vi.spyOn(translationsApi!, "getTeacherQueue").mockRejectedValue(
      new ApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Endpoint not deployed yet",
      }),
    );

    vi.spyOn(coursesApi, "list").mockResolvedValue({
      items: [
        {
          id: "crs-1",
          code: "C1",
          title: "Course 1",
          teacherId: "tch-01",
          status: "active",
          timezone: "Asia/Ho_Chi_Minh",
        } as Course,
      ],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });

    vi.spyOn(assignmentsApi, "listByCourse").mockResolvedValue({
      items: [
        {
          id: "asg-1",
          courseId: "crs-1",
          exerciseId: "ex-1",
          exerciseType: "reading",
          title: "Reading 1",
          assignedDate: "2026-12-01",
          openAt: "2026-12-01T00:00:00Z",
          dueAt: "2026-12-02T00:00:00Z",
          timezone: "Asia/Ho_Chi_Minh",
          status: "published",
          passThreshold: 70,
        } as Assignment,
      ],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });

    const twelveCandidates: StudentAssignmentSummary[] = Array.from({ length: 12 }, (_, idx) => ({
      studentAssignmentId: `sa-cand-${idx + 1}`,
      assignmentId: "asg-1",
      courseId: "crs-1",
      courseTitle: "Course 1",
      studentId: `stu-${idx + 1}`,
      studentName: `Student ${idx + 1}`,
      title: "Reading 1",
      exerciseType: "reading",
      assignedDate: "2026-12-01",
      openAt: "2026-12-01T00:00:00Z",
      dueAt: "2026-12-02T00:00:00Z",
      effectiveDueAt: "2026-12-02T00:00:00Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "passed",
      attemptsCount: 1,
      bestScore: 80,
      passed: true,
      answerReviewUnlocked: true,
      translationAvailable: true,
      translationStatus: "submitted",
      penaltyApplied: false,
    }));

    vi.spyOn(assignmentsApi, "listStudents").mockResolvedValue({
      items: twelveCandidates,
      page: 1,
      limit: 100,
      total: 12,
      totalPages: 1,
    });

    let activeCount = 0;
    let peakConcurrency = 0;

    const getTransSpy = vi
      .spyOn(studentAssignmentsApi, "getTranslation")
      .mockImplementation(async (saId) => {
        activeCount += 1;
        peakConcurrency = Math.max(peakConcurrency, activeCount);
        await new Promise((r) => setTimeout(r, 15));
        activeCount -= 1;

        if (saId === "sa-cand-2") {
          throw new ApiError({ statusCode: 404, code: "NOT_FOUND", message: "Not found" });
        }
        if (saId === "sa-cand-3") {
          throw new ApiError({ statusCode: 403, code: "FORBIDDEN", message: "Locked" });
        }

        return {
          translationId: `tr-${saId}`,
          studentAssignmentId: saId,
          passageTitle: "Passage",
          passageHtml: "<p>Text</p>",
          draftText: "Dịch bài",
          status: "submitted",
        };
      });

    const queue = await fetchTeacherTranslationQueue();
    expect(peakConcurrency).toBeLessThanOrEqual(5);
    expect(queue).toHaveLength(10); // 12 minus 404 and 403

    // Now verify 429 rate-limit error is rethrown instead of swallowed!
    getTransSpy.mockRejectedValueOnce(
      new ApiError({
        statusCode: 429,
        code: "TOO_MANY_REQUESTS",
        message: "Quá nhiều yêu cầu.",
      }),
    );

    await expect(fetchTeacherTranslationQueue()).rejects.toMatchObject({
      statusCode: 429,
    });
  });
});
