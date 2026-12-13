import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentAssignmentWorkspacePage from "@/app/student/assignments/[studentAssignmentId]/page";
import StudentAssignmentTranslationPage from "@/app/student/assignments/[studentAssignmentId]/translation/page";
import TeacherNewAssignmentPage from "@/app/teacher/assignments/new/page";
import TeacherProfilePage from "@/app/teacher/profile/page";
import { LessonModal } from "@/components/teacher/lesson-modal";
import {
  assignmentsApi,
  authApi,
  lessonsApi,
  studentAssignmentsApi,
  systemApi,
  usersApi,
} from "@/lib/api/endpoints";
import { resetMockStore } from "@/lib/api/mocks/router";
import { examKeys } from "@/lib/api/query-keys";
import type { Course, Lesson } from "@/lib/api/types";
import { getDocumentTitleForPathname, getPortalNavItems } from "@/lib/auth/roles";
import { getVnDailyWindowSync } from "@/lib/time/vn-time";

let mockRouteParams: Record<string, string> = {
  studentAssignmentId: "sa-01",
};
const mockPush = vi.fn();
const mockRefreshUser = vi.fn().mockResolvedValue(undefined);
const mockLogout = vi.fn().mockResolvedValue(undefined);

vi.mock("next/navigation", () => ({
  useParams: () => mockRouteParams,
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/teacher/profile",
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => true,
  };
});

let mockAuthUser = {
  id: "tch-01",
  email: "teacher@ielts.vn",
  fullName: "Lê Mạnh Hùng",
  phone: "0912345678",
  roles: ["teacher" as const],
  status: "active" as const,
  timezone: "Asia/Ho_Chi_Minh",
};

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "authenticated" as const,
    user: mockAuthUser,
    login: vi.fn(),
    logout: mockLogout,
    refreshUser: mockRefreshUser,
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

describe("Sprint 2 — Teacher Nav, /teacher/profile, Dynamic Policy Window & LessonModal", () => {
  beforeEach(() => {
    resetMockStore();
    mockPush.mockReset();
    mockRefreshUser.mockClear();
    mockLogout.mockClear();
    mockRouteParams = { studentAssignmentId: "sa-01" };
    mockAuthUser = {
      id: "tch-01",
      email: "teacher@ielts.vn",
      fullName: "Lê Mạnh Hùng",
      phone: "0912345678",
      roles: ["teacher"],
      status: "active",
      timezone: "Asia/Ho_Chi_Minh",
    };
    vi.restoreAllMocks();
  });

  it("includes Chấm bài dịch (languages) and Hồ sơ cá nhân (user) in teacher portal navigation", () => {
    const nav = getPortalNavItems("teacher");
    expect(nav).toContainEqual({
      label: "Chấm bài dịch",
      href: "/teacher/translations",
      icon: "languages",
    });
    expect(nav).toContainEqual({
      label: "Hồ sơ cá nhân",
      href: "/teacher/profile",
      icon: "user",
    });
    expect(getDocumentTitleForPathname("/teacher/profile")).toContain("Hồ sơ");
  });

  it("renders /teacher/profile and supports updating profile, email change, and password change", async () => {
    const updateProfileSpy = vi
      .spyOn(usersApi, "updateOwnProfile")
      .mockResolvedValueOnce({
        ...mockAuthUser,
        fullName: "Thầy Lê Mạnh Hùng",
        phone: "0988112233",
      });
    const changeEmailSpy = vi.spyOn(authApi, "changeEmail").mockResolvedValueOnce({
      success: true,
      message: "Đã đổi địa chỉ email đăng nhập thành công!",
      user: { ...mockAuthUser, email: "hung.le@ielts.vn" },
    });
    const changePassSpy = vi.spyOn(authApi, "changePassword").mockResolvedValueOnce({
      success: true,
      message: "Đổi mật khẩu thành công!",
    });

    renderWithQuery(<TeacherProfilePage />);

    expect(
      screen.getByRole("heading", { name: /Hồ sơ Giảng viên/i }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Họ và tên/i), {
      target: { value: "Thầy Lê Mạnh Hùng" },
    });
    fireEvent.change(screen.getByLabelText(/Số điện thoại/i), {
      target: { value: "0988112233" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(updateProfileSpy).toHaveBeenCalledWith({
        fullName: "Thầy Lê Mạnh Hùng",
        phone: "0988112233",
      });
      expect(mockRefreshUser).toHaveBeenCalled();
    });

    fireEvent.change(screen.getByLabelText(/Email đăng nhập mới/i), {
      target: { value: "hung.le@ielts.vn" },
    });
    fireEvent.change(screen.getByLabelText(/Mật khẩu xác nhận thay đổi email/i), {
      target: { value: "Teacher@2026!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Cập nhật Email/i }));

    await waitFor(() => {
      expect(changeEmailSpy).toHaveBeenCalledWith({
        newEmail: "hung.le@ielts.vn",
        currentPassword: "Teacher@2026!",
      });
    });

    fireEvent.change(screen.getByLabelText(/Mật khẩu đăng nhập hiện tại/i), {
      target: { value: "Teacher@2026!" },
    });
    fireEvent.change(screen.getByLabelText(/^Mật khẩu mới/i), {
      target: { value: "NewTeacher@2026!Pass" },
    });
    fireEvent.change(screen.getByLabelText(/^Xác nhận mật khẩu mới/i), {
      target: { value: "NewTeacher@2026!Pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đổi mật khẩu/i }));

    await waitFor(() => {
      expect(changePassSpy).toHaveBeenCalledWith({
        currentPassword: "Teacher@2026!",
        newPassword: "NewTeacher@2026!Pass",
      });
    });
  });

  it("uses dynamic openTimeHm and windowHours from academicSettingsQuery and examKeys.teacherTestDetail on TeacherNewAssignmentPage", async () => {
    const windowBounds = getVnDailyWindowSync("2026-12-10", {
      openTimeHm: "08:30",
      windowHours: 36,
    });
    expect(windowBounds.startUtcIso).toBe("2026-12-10T01:30:00.000Z");
    expect(windowBounds.endExclusiveUtcIso).toBe("2026-12-11T13:30:00.000Z");

    vi.spyOn(systemApi, "getSettings").mockResolvedValue({
      timezone: "Asia/Ho_Chi_Minh",
      dailyOpenTimeHm: "08:30",
      dailyWindowHours: 36,
      passScorePercent: 70,
      maxExtensionsPerMonth: 3,
      overduePenaltyPoints: 1,
      oneOnOneMaxStudents: 1,
    });
    const createSpy = vi.spyOn(assignmentsApi, "create");

    const { client } = renderWithQuery(<TeacherNewAssignmentPage />);

    expect(
      await screen.findByText(/08:30.*36 giờ/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    fireEvent.change(screen.getByLabelText(/Chọn đề đã xuất bản/i), {
      target: { value: "exam-read-full-01" },
    });
    fireEvent.change(screen.getByLabelText(/Ngày giao bài/i), {
      target: { value: "2026-12-10" },
    });

    await waitFor(() => {
      const cached = client.getQueryState(examKeys.teacherTestDetail("exam-read-full-01"));
      expect(cached?.status).toBe("success");
    });

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận giao bài/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });

    expect(createSpy.mock.calls[0]?.[0]).toMatchObject({
      assignedDate: "2026-12-10",
      openAt: "2026-12-10T01:30:00.000Z",
      dueAt: "2026-12-11T13:30:00.000Z",
    });
  });

  it("invalidates prefix ['student', 'assignments'] on student assignment and translation submissions", async () => {
    mockAuthUser = {
      id: "stu-01",
      email: "student@ielts.vn",
      fullName: "Khổng Phú Cường",
      phone: "0900000001",
      roles: ["teacher"],
      status: "active",
      timezone: "Asia/Ho_Chi_Minh",
    };
    mockRouteParams = { studentAssignmentId: "sa-01" };

    const { client: wsClient, unmount: unmountWs } = renderWithQuery(
      <StudentAssignmentWorkspacePage />,
    );
    const wsInvalidateSpy = vi.spyOn(wsClient, "invalidateQueries");

    expect(
      await screen.findByRole("heading", { name: "Urban Microclimates & Green Roofs" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Nộp bài$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Nộp bài ngay/i }));

    await waitFor(() => {
      expect(wsInvalidateSpy).toHaveBeenCalledWith({
        queryKey: ["student", "assignments"],
      });
    });
    unmountWs();

    vi.spyOn(studentAssignmentsApi, "getTranslation").mockResolvedValueOnce({
      translationId: "tr-test-01",
      studentAssignmentId: "sa-01",
      passageTitle: "Urban Microclimates",
      passageHtml: "<p>Urban roofs.</p>",
      draftText:
        "Mái nhà xanh trên các tòa nhà cao tầng giúp điều hòa vi khí hậu đô thị một cách bền vững và hiệu quả.",
      minTranslationWords: 5,
      status: "draft",
    });
    vi.spyOn(studentAssignmentsApi, "submitTranslation").mockResolvedValueOnce({
      translationId: "tr-test-01",
      studentAssignmentId: "sa-01",
      passageTitle: "Urban Microclimates",
      passageHtml: "<p>Urban roofs.</p>",
      draftText:
        "Mái nhà xanh trên các tòa nhà cao tầng giúp điều hòa vi khí hậu đô thị một cách bền vững và hiệu quả.",
      status: "submitted",
    });

    const { client: trClient } = renderWithQuery(<StudentAssignmentTranslationPage />);
    const trInvalidateSpy = vi.spyOn(trClient, "invalidateQueries");

    fireEvent.click(await screen.findByRole("button", { name: /^Nộp bản dịch$/i }));
    fireEvent.click(
      await screen.findByRole("button", { name: /^Hoàn thành bài dịch$/i }),
    );

    await waitFor(() => {
      expect(trInvalidateSpy).toHaveBeenCalledWith({
        queryKey: ["student", "assignments"],
      });
    });
  });

  it("preserves completed lessons on edit and allows cancellation only for unfinished lessons", async () => {
    const updateLessonSpy = vi.spyOn(lessonsApi, "update").mockImplementation(async (id, body) => ({
      id,
      courseId: "crs-01",
      title: body.title ?? "Lesson",
      type: body.type ?? "live_meet",
      status: body.status ?? "scheduled",
      startTime: body.startTime ?? "2026-11-01T12:30:00.000Z",
      endTime: body.endTime ?? "2026-11-01T14:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
    }));

    const sampleCourses: Course[] = [
      {
        id: "crs-01",
        code: "IELTS-65",
        title: "IELTS 6.5",
        teacherId: "tch-01",
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
    ];

    const completedLesson: Lesson = {
      id: "les-completed-01",
      courseId: "crs-01",
      title: "Buổi học đã hoàn thành",
      type: "live_meet",
      status: "completed",
      startTime: "2026-11-01T12:30:00.000Z",
      endTime: "2026-11-01T14:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      meetUrl: "https://meet.google.com/abc-defg-hij",
    };

    const { unmount } = renderWithQuery(
      <LessonModal
        open={true}
        courses={sampleCourses}
        initialLesson={completedLesson}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/Không thể hủy buổi học đã hoàn thành/i)).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Tiêu đề buổi học/i), {
      target: { value: "Buổi học đã hoàn thành — Đã cập nhật ghi chú" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu cập nhật/i }));

    await waitFor(() => {
      expect(updateLessonSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateLessonSpy.mock.calls[0]?.[1]?.status).toBe("completed");
    unmount();

    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const scheduledLesson: Lesson = {
      ...completedLesson,
      status: "scheduled",
      startTime: tomorrow + "T12:30:00.000Z",
      endTime: tomorrow + "T14:00:00.000Z",
    };
    renderWithQuery(
      <LessonModal
        open={true}
        courses={sampleCourses}
        initialLesson={scheduledLesson}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Đánh dấu hủy buổi học này/i));
    fireEvent.click(screen.getByRole("button", { name: /Lưu cập nhật/i }));

    await waitFor(() => {
      expect(updateLessonSpy).toHaveBeenCalledTimes(2);
    });
    expect(updateLessonSpy.mock.calls[1]?.[1]?.status).toBe("cancelled");
  });
});
