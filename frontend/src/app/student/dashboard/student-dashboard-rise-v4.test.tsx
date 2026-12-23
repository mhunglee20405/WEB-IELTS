import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentCoursesPage from "@/app/student/courses/page";
import StudentDashboardPage from "@/app/student/dashboard/page";
import { StudyStreakHeatmapCard } from "@/components/dashboard/study-streak-heatmap-card";
import { coursesApi, dashboardApi, lessonsApi, studySessionsApi } from "@/lib/api/endpoints";
import type { StudentDashboardResponse, StudyStreakHeatmapResponse } from "@/lib/api/types";
import { getZonedDateParts } from "@/lib/time/vn-time";

function shiftMonth(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split("-");
  const shifted = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

function buildHeatmap(month: string): StudyStreakHeatmapResponse {
  const [yStr, mStr] = month.split("-");
  const daysInMonth = new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate();
  return {
    month,
    currentStreakDays: 7,
    recordStreakDays: 14,
    totalStudyDays: 32,
    monthStudyDays: 12,
    days: Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      return {
        dateVn: `${month}-${String(day).padStart(2, "0")}`,
        studySeconds: day % 3 === 0 ? 3000 : day % 2 === 0 ? 1200 : 0,
        intensity: (day % 3 === 0 ? 3 : day % 2 === 0 ? 2 : 0) as 0 | 1 | 2 | 3,
        hasMockExam: day === 10,
        hasCancelledLesson: day === 15,
        isToday: day === 19,
      };
    }),
  };
}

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

const mockHeatmapDec: StudyStreakHeatmapResponse = buildHeatmap("2026-12");

const baseStudentDashboard: StudentDashboardResponse = {
  todayExercises: [
    {
      studentAssignmentId: "sa-later",
      assignmentId: "asg-later",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — Khóa K12",
      title: "Listening Late Deadline Drill",
      exerciseType: "listening",
      assignedDate: "2026-12-19",
      openAt: "2026-12-18T23:00:00.000Z",
      dueAt: "2026-12-21T23:00:00.000Z",
      effectiveDueAt: "2026-12-21T23:00:00.000Z",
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
      studentAssignmentId: "sa-urgent",
      assignmentId: "asg-urgent",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — Khóa K12",
      title: "Reading Urgent Passage 1",
      exerciseType: "reading",
      assignedDate: "2026-12-19",
      openAt: "2026-12-18T23:00:00.000Z",
      dueAt: "2026-12-19T23:00:00.000Z",
      effectiveDueAt: "2026-12-19T23:00:00.000Z",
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
  upcomingLessons: [
    {
      id: "les-01",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — Khóa K12",
      teacherName: "Lê Mạnh Hùng",
      title: "Chiến lược Matching Headings nâng cao",
      type: "live_meet",
      status: "scheduled",
      startTime: "2026-12-19T12:30:00.000Z",
      endTime: "2026-12-19T14:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      meetUrl: "https://meet.google.com/abc-defg-hij",
    },
    {
      id: "les-02",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — Khóa K12",
      teacherName: "Lê Mạnh Hùng",
      title: "Workshop Listening Section 4",
      type: "workshop",
      status: "scheduled",
      startTime: "2026-12-21T12:30:00.000Z",
      endTime: "2026-12-21T14:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      meetUrl: "https://meet.google.com/xyz-uvwx-rst",
    },
  ],
  recentScores: [
    {
      studentAssignmentId: "sa-prev",
      title: "Reading Microclimates",
      exerciseType: "reading",
      score: 82,
      passThreshold: 70,
      passed: true,
      submittedAt: "2026-12-18T10:00:00.000Z",
    },
  ],
  bandRoadmap: {
    entryBand: 5.0,
    currentBand: 6.0,
    targetBand: 6.5,
    listeningBand: 5.5,
    readingBand: 6.5,
  },
  streakSummary: {
    currentStreakDays: 7,
    recordStreakDays: 14,
    totalStudyDays: 32,
  },
  dueTodayCount: 0, // Both assignments close tomorrow at 06:00.
  remainingExtensionQuota: 2,
  activeMonthPenaltyPoints: 1,
  nextLesson: {
    id: "les-01",
    courseId: "crs-01",
    courseTitle: "IELTS Academic 6.5 — Khóa K12",
    teacherName: "Lê Mạnh Hùng",
    title: "Chiến lược Matching Headings nâng cao",
    type: "live_meet",
    status: "scheduled",
    startTime: "2026-12-19T12:30:00.000Z",
    endTime: "2026-12-19T14:00:00.000Z",
    timezone: "Asia/Ho_Chi_Minh",
    meetUrl: "https://meet.google.com/abc-defg-hij",
    meetUnlocked: false,
    upcomingAfter: [
      {
        id: "les-02",
        courseId: "crs-01",
        courseTitle: "IELTS Academic 6.5 — Khóa K12",
        teacherName: "Lê Mạnh Hùng",
        title: "Workshop Listening Section 4",
        type: "workshop",
        status: "scheduled",
        startTime: "2026-12-21T12:30:00.000Z",
        endTime: "2026-12-21T14:00:00.000Z",
        timezone: "Asia/Ho_Chi_Minh",
        meetUrl: "https://meet.google.com/xyz-uvwx-rst",
      },
    ],
  },
  todayDailyGoals: [
    {
      id: "goal-1",
      title: "Hoàn thành 1 bài Reading Passage",
      completed: true,
      skill: "reading",
      targetValue: 1,
      progressValue: 1,
    },
    {
      id: "goal-2",
      title: "Nghe chép 10 câu Listening",
      completed: false,
      skill: "listening",
      targetValue: 10,
      progressValue: 4,
    },
  ],
  activePenaltiesCount: 1,
  extensionsUsedThisMonth: 1,
  maxExtensionsPerMonth: 3,
  unreadNotificationsCount: 2,
};

describe("RISE 4.0 Student Dashboard, Streak Heatmap & Courses", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders /student/dashboard with Dark Hero, Streak Heatmap month switcher, deadline-sorted tasks, daily goals, 15-min Meet lock, and Band Roadmap", async () => {
    const currentMonth = getZonedDateParts(Date.now()).dateKey.slice(0, 7);
    const expectedPrevMonth = shiftMonth(currentMonth, -1);

    vi.spyOn(dashboardApi, "getStudentDashboard").mockResolvedValue(baseStudentDashboard);
    const heatmapSpy = vi
      .spyOn(studySessionsApi, "getStreakHeatmap")
      .mockImplementation(async (month) => {
        if (month === expectedPrevMonth) return buildHeatmap(expectedPrevMonth);
        return buildHeatmap(currentMonth);
      });

    renderWithQuery(<StudentDashboardPage />);

    // Dark hero greeting & quick CTAs
    expect(
      await screen.findByRole("heading", { name: /Chào Cường, hôm nay còn 3 bài/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Làm bài tiếp/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Còn 2 \/ 3 lượt gia hạn/i })).toHaveAttribute(
      "href",
      "/student/extensions",
    );
    expect(screen.getByRole("link", { name: /1 điểm phạt/i })).toHaveAttribute(
      "href",
      "/student/penalties",
    );

    // StudyStreakHeatmapCard stats & month switcher
    expect(await screen.findByText(/ngày liên tiếp/i)).toBeInTheDocument();
    expect(screen.getByText(/ngày kỷ lục/i)).toBeInTheDocument();
    expect(screen.getByText(/ngày đã học/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Lịch học$/i })).toHaveAttribute(
      "href",
      "/student/calendar",
    );

    fireEvent.click(screen.getByRole("button", { name: /Tháng trước/i }));
    await waitFor(() => {
      expect(heatmapSpy).toHaveBeenCalledWith(expectedPrevMonth);
    });

    // Daily goals sub-block inside Việc cần làm
    expect(screen.getByText(/Mục tiêu hôm nay/i)).toBeInTheDocument();
    expect(screen.getByText(/Hoàn thành 1 bài Reading Passage/i)).toBeInTheDocument();
    expect(screen.getByText(/Nghe chép 10 câu Listening/i)).toBeInTheDocument();

    // Tasks sorted by nearest deadline (urgent before later)
    const urgentHeading = screen.getByRole("heading", { name: /Reading Urgent Passage 1/i });
    const laterHeading = screen.getByRole("heading", { name: /Listening Late Deadline Drill/i });
    expect(
      urgentHeading.compareDocumentPosition(laterHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // 15-minute Meet lock notice when meetUnlocked === false + upcomingAfter list
    expect(screen.getByText(/Mở trước giờ học 15 phút/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Vào lớp Google Meet/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Workshop Listening Section 4/i)).toBeInTheDocument();

    // Band roadmap card
    const roadmapHeading = screen.getByRole("heading", { name: /Lộ trình đến band/i });
    const roadmapSection = roadmapHeading.closest("section")!;
    expect(roadmapSection).toHaveTextContent("Đầu vào");
    expect(roadmapSection).toHaveTextContent("Hiện tại");
    expect(roadmapSection).toHaveTextContent("Mục tiêu");
    expect(roadmapSection).toHaveTextContent("Listening");
    expect(roadmapSection).toHaveTextContent("Reading");
  });

  it("keeps the placement result empty when current and target bands exist", async () => {
    vi.spyOn(dashboardApi, "getStudentDashboard").mockResolvedValue({
      ...baseStudentDashboard,
      bandRoadmap: { ...baseStudentDashboard.bandRoadmap!, entryBand: null },
    });
    vi.spyOn(studySessionsApi, "getStreakHeatmap").mockResolvedValue(mockHeatmapDec);
    renderWithQuery(<StudentDashboardPage />);
    const section = (await screen.findByRole("heading", { name: /Lộ trình đến band/i })).closest("section");
    expect(section).toHaveTextContent("Chưa có kết quả");
    expect(section).toHaveTextContent("6.0");
    expect(section).toHaveTextContent("6.5");
  });

  it.each([
    { completed: false, waivedToday: false, remaining: 1 },
    { completed: true, waivedToday: false, remaining: 0 },
    { completed: false, waivedToday: true, remaining: 0 },
  ])("counts a standalone dictation goal with $remaining left (completed=$completed, waived=$waivedToday)", async ({ completed, waivedToday, remaining }) => {
    vi.spyOn(dashboardApi, "getStudentDashboard").mockResolvedValue({
      ...baseStudentDashboard,
      todayExercises: [],
      todayDailyGoals: [{
        id: "goal", type: "DICTATION", title: "Nghe chép 5 câu", dictationExerciseId: "ex",
        completed, waivedToday, targetValue: 5, progressValue: completed ? 5 : 2,
      }],
    });
    vi.spyOn(studySessionsApi, "getStreakHeatmap").mockResolvedValue(mockHeatmapDec);
    renderWithQuery(<StudentDashboardPage />);
    expect(await screen.findByRole("heading", { name: new RegExp(`hôm nay còn ${remaining} bài`) })).toBeInTheDocument();
    expect(screen.queryByText(/Không có bài tập nào được giao/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Làm bài tiếp/i })).toHaveAttribute(
      "href", remaining ? "/student/dictation/ex" : "/student/practice",
    );
  });

  it("enables the Google Meet link when nextLesson.meetUnlocked is true", async () => {
    vi.spyOn(dashboardApi, "getStudentDashboard").mockResolvedValue({
      ...baseStudentDashboard,
      nextLesson: {
        ...baseStudentDashboard.nextLesson!,
        meetUnlocked: true,
      },
    });
    vi.spyOn(studySessionsApi, "getStreakHeatmap").mockResolvedValue(mockHeatmapDec);

    renderWithQuery(<StudentDashboardPage />);

    const joinLink = await screen.findByRole("link", { name: /Vào lớp Google Meet/i });
    expect(joinLink).toHaveAttribute("href", "https://meet.google.com/abc-defg-hij");
  });

  it("shows 'Chưa cập nhật liên kết Meet' when meetUnlocked is true but meetUrl is missing", async () => {
    vi.spyOn(dashboardApi, "getStudentDashboard").mockResolvedValue({
      ...baseStudentDashboard,
      nextLesson: {
        ...baseStudentDashboard.nextLesson!,
        meetUrl: undefined,
        meetUnlocked: true,
      },
    });
    vi.spyOn(studySessionsApi, "getStreakHeatmap").mockResolvedValue(mockHeatmapDec);

    renderWithQuery(<StudentDashboardPage />);

    expect(
      await screen.findByRole("button", { name: /Chưa cập nhật liên kết Meet/i }),
    ).toBeDisabled();
    expect(screen.queryByText(/Mở trước giờ học 15 phút/i)).not.toBeInTheDocument();
  });

  it("renders standalone <StudyStreakHeatmapCard /> with mock exam, cancelled lesson, and legend markers", async () => {
    vi.spyOn(studySessionsApi, "getStreakHeatmap").mockResolvedValue(mockHeatmapDec);

    renderWithQuery(<StudyStreakHeatmapCard initialMonth="2026-12" />);

    expect(await screen.findByText(/Tháng 12\/2026/i)).toBeInTheDocument();
    expect(screen.getByText(/Thi thử/i)).toBeInTheDocument();
    expect(screen.getByText(/Lớp nghỉ/i)).toBeInTheDocument();
    expect(screen.getByText(/Hôm nay/i)).toBeInTheDocument();
  });

  it("13: renders every course across the 50-item page boundary", async () => {
    const courses = Array.from({ length: 53 }, (_, i) => ({
      id: "crs" + i, code: "C" + i, title: "Course number " + (i + 1),
      courseType: "group" as const, startBand: 5, targetBand: 6, teacherId: "t1",
      status: "active" as const, timezone: "Asia/Ho_Chi_Minh",
    }));
    const load = vi.spyOn(coursesApi, "listMine").mockImplementation(async ({ page = 1 } = {}) => ({
      items: courses.slice((page - 1) * 50, page * 50), total: 53, page, limit: 50, totalPages: 2,
    }));
    vi.spyOn(lessonsApi, "list").mockResolvedValue({ items: [], page: 1, total: 0, limit: 100, totalPages: 0 });
    renderWithQuery(<StudentCoursesPage />);
    expect(await screen.findByText("Course number 53")).toBeInTheDocument();
    expect(screen.getAllByText(/^Course number /)).toHaveLength(53);
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }), expect.any(AbortSignal));
  });

  it("renders /student/courses grouped into Đang học, Sắp khai giảng, and Đã hoàn thành with X/Y buổi progress", async () => {
    vi.spyOn(coursesApi, "listMine").mockResolvedValue({
      items: [
        {
          id: "crs-act",
          code: "IELTS-ACT",
          title: "IELTS Academic 6.5 Active",
          courseType: "group",
          startBand: 5.0,
          targetBand: 6.5,
          teacherId: "tch-01",
          teacherName: "Lê Mạnh Hùng",
          status: "active",
          timezone: "Asia/Ho_Chi_Minh",
          weeklySchedule: [{ dayOfWeek: 2, startTimeHm: "19:30", endTimeHm: "21:00" }],
        },
        {
          id: "crs-up",
          code: "IELTS-UP",
          title: "IELTS Intensive Upcoming",
          courseType: "1:1",
          startBand: 6.0,
          targetBand: 7.5,
          teacherId: "tch-01",
          teacherName: "Huỳnh Khôi",
          status: "upcoming",
          timezone: "Asia/Ho_Chi_Minh",
          startDate: "2026-12-26",
        },
        {
          id: "crs-done",
          code: "IELTS-DONE",
          title: "IELTS Foundation Done",
          courseType: "group",
          startBand: 4.5,
          targetBand: 5.5,
          teacherId: "tch-01",
          teacherName: "Lê Mạnh Hùng",
          status: "completed",
          timezone: "Asia/Ho_Chi_Minh",
        },
      ],
      page: 1,
      limit: 50,
      total: 3,
      totalPages: 1,
    });
    const lessonsSpy = vi.spyOn(lessonsApi, "list").mockImplementation(async (query) => {
      if ((query?.page ?? 1) === 1) {
        return {
          items: [
            {
              id: "l1",
              courseId: "crs-act",
              title: "Buổi 1",
              type: "live_meet",
              status: "completed",
              startTime: "2026-12-10T12:30:00.000Z",
              endTime: "2026-12-10T14:00:00.000Z",
              timezone: "Asia/Ho_Chi_Minh",
            },
          ],
          page: 1,
          limit: 100,
          total: 2,
          totalPages: 2,
        };
      }
      return {
        items: [
          {
            id: "l2",
            courseId: "crs-act",
            title: "Buổi 2",
            type: "live_meet",
            status: "scheduled",
            startTime: "2026-12-22T12:30:00.000Z",
            endTime: "2026-12-22T14:00:00.000Z",
            timezone: "Asia/Ho_Chi_Minh",
          },
        ],
        page: 2,
        limit: 100,
        total: 2,
        totalPages: 2,
      };
    });

    renderWithQuery(<StudentCoursesPage />);

    expect(await screen.findByRole("heading", { name: /^Đang học$/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Sắp khai giảng$/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Đã hoàn thành$/i })).toBeInTheDocument();
    expect(await screen.findByText(/1\/2 buổi/i)).toBeInTheDocument();
    expect(lessonsSpy).toHaveBeenCalledWith({ page: 1, limit: 100 });
    expect(lessonsSpy).toHaveBeenCalledWith({ page: 2, limit: 100 });
    expect(
      screen.getAllByRole("link", { name: /Bài tập của khóa/i }).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole("link", { name: /Điểm danh|điểm phạt/i }).length).toBeGreaterThan(0);
  });
});
