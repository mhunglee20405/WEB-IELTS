import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeacherCoursesPage from "@/app/teacher/courses/page";
import TeacherDashboardPage from "@/app/teacher/dashboard/page";
import TeacherStudentsPage from "@/app/teacher/students/page";
import {
  coursesApi,
  dashboardApi,
  penaltiesApi,
  studySessionsApi,
  usersApi,
} from "@/lib/api/endpoints";
import type { TeacherDashboardResponse, TeacherStudentRosterItem } from "@/lib/api/types";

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
      id: "tch-01",
      email: "teacher@ielts.vn",
      fullName: "Lê Mạnh Hùng",
      roles: ["teacher" as const],
      status: "active" as const,
      timezone: "Asia/Ho_Chi_Minh",
    },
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
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const mockTeacherDashboard: TeacherDashboardResponse = {
  activeCoursesCount: 3,
  pendingExtensionsCount: 0,
  pendingTranslationsCount: 4,
  overdueStudentsCount: 2,
  unreadNotificationsCount: 5,
  recentAssignments: [
    {
      id: "asg-1",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      exerciseId: "ex-1",
      exerciseType: "reading",
      title: "Reading Passage 2 Urban Cooling",
      assignedDate: "2026-12-19",
      openAt: "2026-12-18T23:00:00.000Z",
      dueAt: "2026-12-19T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "published",
      passThreshold: 70,
    },
  ],
  upcomingLessons: [
    {
      id: "les-t1",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      teacherName: "Lê Mạnh Hùng",
      title: "Chữa Reading Passage 2 & Paraphrase",
      type: "live_meet",
      status: "scheduled",
      startTime: "2026-12-19T12:30:00.000Z",
      endTime: "2026-12-19T14:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      meetUrl: "https://meet.google.com/abc-defg-hij",
    },
  ],
  atRiskStudents: [
    {
      studentId: "stu-01",
      fullName: "Khổng Phú Cường",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      flag: "OUT_OF_EXTENSIONS",
      detailLabel: "3/3 lượt gia hạn tháng này",
    },
    {
      studentId: "stu-02",
      fullName: "Trần Đức Minh",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      flag: "REPEATED_FAIL",
      detailLabel: "Chưa đạt 3 lần",
    },
    {
      studentId: "stu-03",
      fullName: "Phạm Bảo Ngọc",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      flag: "HIGH_ABSENCE",
      detailLabel: "Vắng 3 buổi",
    },
    {
      studentId: "stu-04",
      fullName: "Nguyễn Hải Nam",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      flag: "DUE_SOON",
      detailLabel: "Còn 6 giờ",
    },
  ],
  unscheduledNextWeekCourses: [
    {
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      weekLabel: "21/12 - 27/12",
    },
  ],
  classBandOverview: [
    {
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      entryAvg: 5.0,
      currentAvg: 6.0,
      targetAvg: 6.5,
      buckets: [
        { bandLabel: "< 5.0", count: 1 },
        { bandLabel: "5.0 - 5.5", count: 2 },
        { bandLabel: "6.0 - 6.5", count: 5 },
        { bandLabel: "7.0 - 7.5", count: 2 },
        { bandLabel: "8.0+", count: 0 },
      ],
    },
  ],
};

const mockRosterItems: TeacherStudentRosterItem[] = [
  {
    studentId: "stu-01",
    fullName: "Khổng Phú Cường",
    email: "student@ielts.vn",
    phone: "0901234567",
    status: "active",
    courses: [{ id: "crs-01", code: "IELTS-K12", title: "IELTS Academic 6.5 — K12" }],
    currentStreakDays: 7,
    entryBand: 5.0,
    currentBand: 6.0,
    targetBand: 6.5,
    monthPassedAssignments: 8,
    monthTotalAssignments: 10,
    courseAbsencesCount: 3,
    monthActivePenalties: 2,
    monthExtensionsUsed: 2,
    monthExtensionsLimit: 3,
  },
];

describe("RISE 4.0 Teacher Dashboard, Courses & Student Roster Drawer", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders /teacher/dashboard with Dark Hero, at-risk badges, next-week unscheduled warning, and Class Band distribution bars", async () => {
    vi.spyOn(dashboardApi, "getTeacherDashboard").mockResolvedValue(mockTeacherDashboard);

    renderWithQuery(<TeacherDashboardPage />);

    expect(
      await screen.findByRole("heading", { name: /Chào Hùng, hôm nay có/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: /Báo nghỉ buổi này/i }),
    ).toHaveAttribute("href", "/teacher/calendar");
    expect(screen.getByRole("link", { name: /Giao bài tập/i })).toHaveAttribute(
      "href",
      "/teacher/assignments/new",
    );

    // At-risk student badges
    expect(screen.getByText(/Hết lượt gia hạn/i)).toBeInTheDocument();
    expect(screen.getByText(/Chưa đạt 3 lần/i)).toBeInTheDocument();
    expect(screen.getByText(/Vắng 3 buổi/i)).toBeInTheDocument();
    expect(screen.getByText(/Còn 6 giờ/i)).toBeInTheDocument();

    // Unscheduled next week warning
    expect(screen.getByText(/21\/12 - 27\/12/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Lên lịch giao bài/i })).toHaveAttribute(
      "href",
      expect.stringContaining("/teacher/assignments/new"),
    );

    // Class Band overview distribution bars
    expect(screen.getByText(/5\.0.*→.*6\.0.*→.*6\.5/)).toBeInTheDocument();
    expect(screen.getByText("6.0 - 6.5")).toBeInTheDocument();

    // Preserves teacher-admin-portal negative assertions
    expect(screen.queryByText(/Gia hạn chờ duyệt/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bài dịch chờ chấm/i)).not.toBeInTheDocument();
  });

  it("shows 'Mở lịch dạy' instead of 'Báo nghỉ buổi này' when there is no nextLesson", async () => {
    vi.spyOn(dashboardApi, "getTeacherDashboard").mockResolvedValue({
      ...mockTeacherDashboard,
      upcomingLessons: [],
    });

    renderWithQuery(<TeacherDashboardPage />);

    expect(await screen.findByRole("link", { name: /Mở lịch dạy/i })).toHaveAttribute(
      "href",
      "/teacher/calendar",
    );
    expect(screen.queryByRole("link", { name: /Báo nghỉ buổi này/i })).not.toBeInTheDocument();
  });

  it("renders /teacher/courses with RISE 4.0 filter pills", async () => {
    vi.spyOn(coursesApi, "list").mockResolvedValue({
      items: [
        {
          id: "crs-01",
          code: "IELTS-K12",
          title: "IELTS Academic 6.5 — K12",
          courseType: "group",
          startBand: 5.0,
          targetBand: 6.5,
          teacherId: "tch-01",
          status: "active",
          timezone: "Asia/Ho_Chi_Minh",
          studentCount: 10,
        },
      ],
      page: 1,
      limit: 12,
      total: 1,
      totalPages: 1,
    });

    renderWithQuery(<TeacherCoursesPage />);

    expect(await screen.findByRole("tab", { name: /Tất cả/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Đang dạy/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Chờ phê duyệt/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Sắp khai giảng/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Đã kết thúc/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Tạo khóa học/i })).toBeInTheDocument();
  });

  it("renders /teacher/students 7-column table via listTeacherStudentRoster and opens Hồ sơ drawer with inline penalty reversal", async () => {
    const rosterSpy = vi
      .spyOn(usersApi, "listTeacherStudentRoster")
      .mockResolvedValue({
        items: mockRosterItems,
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
    vi.spyOn(coursesApi, "list").mockResolvedValue({
      items: [
        {
          id: "crs-01",
          code: "IELTS-K12",
          title: "IELTS Academic 6.5 — K12",
          courseType: "group",
          teacherId: "tch-01",
          status: "active",
          timezone: "Asia/Ho_Chi_Minh",
        },
      ],
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(penaltiesApi, "getByStudent").mockResolvedValue({
      totalActivePoints: 2,
      records: [
        {
          id: "pen-99",
          studentId: "stu-01",
          studentName: "Khổng Phú Cường",
          studentAssignmentId: "sa-01",
          assignmentTitle: "Reading Heat Island",
          courseTitle: "IELTS Academic 6.5 — K12",
          points: 2,
          reason: "Quá hạn nộp bài ngày 18/12",
          occurredAt: "2026-12-18T23:00:00.000Z",
          reversed: false,
        },
      ],
    });
    vi.spyOn(studySessionsApi, "getStudentDetail").mockResolvedValue({
      totalStudySeconds: 42600,
      todayStudySeconds: 1800,
      last7DaysStudySeconds: 14400,
      dailyBreakdown: [],
    });
    const reverseSpy = vi.spyOn(penaltiesApi, "reverse").mockResolvedValue({
      id: "pen-99",
      studentId: "stu-01",
      studentAssignmentId: "sa-01",
      assignmentTitle: "Reading Heat Island",
      points: 2,
      reason: "Quá hạn nộp bài ngày 18/12",
      occurredAt: "2026-12-18T23:00:00.000Z",
      reversed: true,
      reversalReason: "Xác nhận sự cố mất điện khu vực học viên.",
    });

    renderWithQuery(<TeacherStudentsPage />);

    // Verify 7 RISE 4.0 columns
    const headers = await screen.findAllByRole("columnheader");
    expect(headers).toHaveLength(7);
    expect(headers.map((h) => h.textContent?.trim())).toEqual([
      "Học viên",
      "Lớp",
      "Đầu vào → Hiện tại",
      "Bài tháng",
      "Vắng cả khóa",
      "Điểm phạt",
      "Gia hạn",
    ]);

    expect(rosterSpy).toHaveBeenCalled();
    expect(screen.getByText(/Chuỗi 7 ngày/i)).toBeInTheDocument();
    expect(screen.getByText(/5\.0.*→.*6\.0/)).toBeInTheDocument();
    expect(screen.getByText(/8\/10 đạt/i)).toBeInTheDocument();
    expect(screen.getByText(/3 buổi/i)).toBeInTheDocument();
    expect(screen.getByText(/2\/3/)).toBeInTheDocument();

    // Class filter pill aria-pressed check
    expect(screen.getByRole("button", { name: /^Tất cả lớp$/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Open Hồ sơ slide-over drawer
    fireEvent.click(screen.getByRole("button", { name: /Hồ sơ/i }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Reading Heat Island/i)).toBeInTheDocument();
    expect(await within(dialog).findByText(/11 giờ 50 phút/i)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Band đầu vào/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Lộ trình Band điểm/i)).toBeInTheDocument();
    expect(within(dialog).getByText("5.0")).toBeInTheDocument();
    expect(within(dialog).getByText("6.0")).toBeInTheDocument();
    expect(within(dialog).getByText("6.5")).toBeInTheDocument();

    // Trigger inline penalty reversal
    fireEvent.click(within(dialog).getByRole("button", { name: /Hoàn tác điểm phạt/i }));
    const reasonInput = within(dialog).getByLabelText(/Lý do hoàn tác/i);
    expect(reasonInput).toHaveAttribute("maxLength", "500");
    fireEvent.change(reasonInput, {
      target: { value: "Xác nhận sự cố mất điện khu vực học viên." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận hoàn tác/i }));

    await waitFor(() => {
      expect(reverseSpy).toHaveBeenCalledWith("pen-99", {
        reason: "Xác nhận sự cố mất điện khu vực học viên.",
      });
    });
  });
});
