import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentAssignmentsPage from "@/app/student/assignments/page";
import StudentCalendarPage from "@/app/student/calendar/page";
import StudentCoursesPage from "@/app/student/courses/page";
import StudentDashboardPage from "@/app/student/dashboard/page";
import StudentNotificationsPage from "@/app/student/notifications/page";
import StudentProfilePage from "@/app/student/profile/page";
import { ApiError } from "@/lib/api/error";
import { dashboardApi, usersApi } from "@/lib/api/endpoints";
import { resetMockStore } from "@/lib/api/mocks/router";
import type { ExerciseType } from "@/lib/api/types";
import { AssignmentCard } from "./assignment-card";
import { LessonCard } from "./lesson-card";

const mockRefreshUser = vi.fn().mockResolvedValue(null);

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
    user: {
      id: "stu-01",
      email: "student@ielts.vn",
      fullName: "Khổng Phú Cường",
      roles: ["student" as const],
      status: "active" as const,
      timezone: "Asia/Ho_Chi_Minh",
    },
    login: vi.fn(),
    logout: vi.fn(),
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
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("Phase 3 Student Portal pages & domain safety", () => {
  beforeEach(() => {
    resetMockStore();
    mockRefreshUser.mockClear();
  });

  it("renders /student/dashboard with today exercises, extension quota, penalties & upcoming Meet lesson", async () => {
    renderWithQuery(<StudentDashboardPage />);

    expect(
      await screen.findByRole("heading", {
        name: /Reading Luyện lại — Heat Island Mitigation/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Còn \d+ \/ 3 lượt/i)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/điểm phạt đang hiệu lực/i);
    const meetLinks = screen.queryAllByRole("link", { name: /Vào lớp Google Meet/i });
    if (meetLinks.length > 0) {
      expect(meetLinks[0]).toHaveAttribute(
        "href",
        expect.stringMatching(/^https:\/\/meet\.google\.com\//),
      );
    } else {
      expect(screen.getByText(/Mở trước giờ học 15 phút/i)).toBeInTheDocument();
    }
  });

  it("enforces strict pre-open lock on upcoming assignments in /student/assignments", async () => {
    renderWithQuery(<StudentAssignmentsPage />);

    const upcomingTab = await screen.findByRole("tab", { name: /Sắp mở/i });
    fireEvent.click(upcomingTab);

    expect(
      await screen.findByRole("heading", {
        name: /Reading Ngày mai — Geothermal Architecture/i,
      }),
    ).toBeInTheDocument();

    const lockedBtn = screen.getByRole("button", { name: /Chưa đến giờ mở bài/i });
    expect(lockedBtn).toBeDisabled();
    expect(screen.queryByRole("link", { name: /Bắt đầu làm bài/i })).not.toBeInTheDocument();
  });

  it("renders VN-timezone week & month agenda in /student/calendar and blocks unsafe Meet URLs", async () => {
    renderWithQuery(<StudentCalendarPage />);

    expect(
      await screen.findByRole("heading", {
        name: /Chiến lược True \/ False \/ Not Given nâng cao/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Lịch tháng/i }));
    expect(await screen.findByText(/Buổi học ngày/i)).toBeInTheDocument();

    // Verify LessonCard refuses javascript: Meet links (XSS / open redirect defense)
    render(
      <LessonCard
        lesson={{
          id: "les-unsafe",
          courseId: "crs-1",
          title: "Unsafe Link Test",
          type: "live_meet",
          status: "scheduled",
          startTime: "2026-11-12T12:30:00.000Z",
          endTime: "2026-11-12T14:00:00.000Z",
          timezone: "Asia/Ho_Chi_Minh",
          meetUrl: "javascript:alert(1)",
        }}
      />,
    );
    expect(
      screen.getByText(/bị chặn do không đúng định dạng HTTPS an toàn/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Unsafe Link Test/i })).not.toBeInTheDocument();
  });

  it("renders 1:1 and group courses with band targets in /student/courses", async () => {
    renderWithQuery(<StudentCoursesPage />);

    expect(
      await screen.findByRole("heading", { name: /IELTS Academic 6\.5 — Khóa K12/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        name: /Coaching 1:1 Reading & Listening — Band 7\.5/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Lớp nhóm")).toBeInTheDocument();
    expect(screen.getByText("Lớp 1:1 Cá nhân")).toBeInTheDocument();
    expect(screen.getByText(/5\s*→\s*6\.5/)).toBeInTheDocument();
    expect(screen.getByText(/6\s*→\s*7\.5/)).toBeInTheDocument();
  });

  it("filters unread notifications and marks an item as read in /student/notifications", async () => {
    renderWithQuery(<StudentNotificationsPage />);

    fireEvent.click(await screen.findByRole("tab", { name: /Chưa đọc/i }));

    expect(
      await screen.findByRole("heading", { name: /Bài tập mới hôm nay/i }),
    ).toBeInTheDocument();
    const markBtn = screen.getByRole("button", {
      name: /Đánh dấu đã đọc: Bài tập mới hôm nay/i,
    });
    fireEvent.click(markBtn);

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: /Bài tập mới hôm nay/i }),
      ).not.toBeInTheDocument();
    });
  });

  it("updates safe fields via PATCH /users/me and surfaces 403 cleanly in /student/profile", async () => {
    const updateOwnSpy = vi.spyOn(usersApi, "updateOwnProfile");
    const updateByIdSpy = vi.spyOn(usersApi, "update");
    renderWithQuery(<StudentProfilePage />);

    const nameInput = await screen.findByLabelText(/Họ và tên/i);
    expect(nameInput).toHaveValue("Khổng Phú Cường");

    const emailField = screen.getByLabelText(/Email tài khoản/i);
    expect(emailField).toHaveAttribute("readonly");
    expect(screen.queryByLabelText(/Múi giờ/i)).not.toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: "Khổng Phú Cường Updated" } });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    expect(
      await screen.findByText(/Đã cập nhật thông tin cá nhân thành công/i),
    ).toBeInTheDocument();
    expect(updateOwnSpy).toHaveBeenCalledWith({
      fullName: "Khổng Phú Cường Updated",
    });
    expect(updateByIdSpy).not.toHaveBeenCalled();
    expect(mockRefreshUser).toHaveBeenCalled();

    updateOwnSpy.mockRejectedValueOnce(
      new ApiError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Forbidden",
      }),
    );

    fireEvent.change(nameInput, { target: { value: "Blocked Update" } });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    expect(
      await screen.findByText(/chỉ được xem thông tin hồ sơ|không có quyền cập nhật/i),
    ).toBeInTheDocument();

    updateOwnSpy.mockRestore();
    updateByIdSpy.mockRestore();
  });

  it("keeps review locked at a rounded threshold and hides actions when attempts run out", () => {
    const nowMs = Date.parse("2026-12-05T10:00:00.000Z");
    render(<AssignmentCard nowMs={nowMs} item={{
      studentAssignmentId: "rounded", assignmentId: "a1", courseId: "c1", courseTitle: "IELTS",
      title: "Reading", exerciseType: "reading", assignedDate: "2026-12-05",
      openAt: new Date(nowMs - 60000).toISOString(), dueAt: new Date(nowMs + 60000).toISOString(),
      effectiveDueAt: new Date(nowMs + 60000).toISOString(), timezone: "Asia/Ho_Chi_Minh",
      status: "submitted", attemptsCount: 1, maxAttempts: 1, allowRetake: true, canAttempt: false,
      bestScore: 66.67, passThreshold: 66.67, passed: false, answerReviewUnlocked: false,
      translationAvailable: false, translationStatus: "not_started", penaltyApplied: false,
    }} />);
    expect(screen.getByText("Không còn lượt làm bài")).toBeInTheDocument();
    expect(screen.queryByText("Đã đạt")).not.toBeInTheDocument();
    expect(screen.queryByText(/Xin gia hạn/i)).not.toBeInTheDocument();
  });

  it("renders accurate Vocabulary and Grammar labels on AssignmentCard and StudentDashboardPage without mislabeling as Listening", async () => {
    const dashboardSpy = vi.spyOn(dashboardApi, "getStudentDashboard").mockResolvedValueOnce({
      todayExercises: [
        {
          studentAssignmentId: "sa-vocab-1",
          assignmentId: "asg-vocab-1",
          courseId: "crs-01",
          courseTitle: "IELTS 6.5",
          title: "Academic Vocabulary Set 1",
          exerciseType: "vocabulary" as ExerciseType,
          assignedDate: "2026-12-05",
          openAt: "2026-12-04T23:00:00.000Z",
          dueAt: "2026-12-06T23:00:00.000Z",
          effectiveDueAt: "2026-12-06T23:00:00.000Z",
          timezone: "Asia/Ho_Chi_Minh",
          status: "not_started",
          attemptsCount: 0,
          bestScore: null,
          passed: false,
          answerReviewUnlocked: false,
          translationAvailable: false,
          translationStatus: "not_started",
          penaltyApplied: false,
        },
        {
          studentAssignmentId: "sa-gram-1",
          assignmentId: "asg-gram-1",
          courseId: "crs-01",
          courseTitle: "IELTS 6.5",
          title: "Complex Clauses Grammar Drill",
          exerciseType: "grammar" as ExerciseType,
          assignedDate: "2026-12-05",
          openAt: "2026-12-04T23:00:00.000Z",
          dueAt: "2026-12-06T23:00:00.000Z",
          effectiveDueAt: "2026-12-06T23:00:00.000Z",
          timezone: "Asia/Ho_Chi_Minh",
          status: "not_started",
          attemptsCount: 0,
          bestScore: null,
          passed: false,
          answerReviewUnlocked: false,
          translationAvailable: false,
          translationStatus: "not_started",
          penaltyApplied: false,
        },
      ],
      upcomingDeadlines: [],
      upcomingLessons: [],
      recentScores: [
        {
          studentAssignmentId: "sa-vocab-done",
          title: "Vocab Quiz 0",
          exerciseType: "vocabulary" as ExerciseType,
          score: 85,
          passed: true,
        },
        {
          studentAssignmentId: "sa-gram-done",
          title: "Grammar Quiz 0",
          exerciseType: "grammar" as ExerciseType,
          score: 80,
          passed: true,
        },
      ],
      activePenaltiesCount: 0,
      extensionsUsedThisMonth: 0,
      maxExtensionsPerMonth: 3,
      unreadNotificationsCount: 0,
    });

    try {
      const dash = renderWithQuery(<StudentDashboardPage />);

      expect(await screen.findByText("Vocabulary")).toBeInTheDocument();
      expect(screen.getByText("Grammar")).toBeInTheDocument();
      expect(screen.getByText("VOCABULARY")).toBeInTheDocument();
      expect(screen.getByText("GRAMMAR")).toBeInTheDocument();
      expect(screen.queryByText("Listening")).not.toBeInTheDocument();
      expect(screen.queryByText("LISTENING")).not.toBeInTheDocument();
      dash.unmount();
    } finally {
      dashboardSpy.mockRestore();
    }

    // Direct AssignmentCard check as well
    const { unmount } = render(
      <AssignmentCard
        nowMs={Date.parse("2026-12-05T10:00:00.000Z")}
        item={{
          studentAssignmentId: "sa-v2",
          assignmentId: "asg-v2",
          courseId: "crs-01",
          courseTitle: "IELTS",
          title: "Lexical Resource Quiz",
          exerciseType: "vocabulary" as ExerciseType,
          assignedDate: "2026-12-05",
          openAt: "2026-12-05T00:00:00.000Z",
          dueAt: "2026-12-05T23:59:00.000Z",
          effectiveDueAt: "2026-12-05T23:59:00.000Z",
          timezone: "Asia/Ho_Chi_Minh",
          status: "not_started",
          attemptsCount: 0,
          bestScore: null,
          passed: false,
          answerReviewUnlocked: false,
          translationAvailable: false,
          translationStatus: "not_started",
          penaltyApplied: false,
        }}
      />,
    );
    expect(screen.getByText("Vocabulary")).toBeInTheDocument();
    expect(screen.getByText("Đang mở")).toBeInTheDocument();
    expect(screen.queryByText("Chưa mở")).not.toBeInTheDocument();
    unmount();
  });
});
