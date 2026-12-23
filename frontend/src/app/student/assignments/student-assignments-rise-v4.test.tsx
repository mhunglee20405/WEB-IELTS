import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentAssignmentsPage from "@/app/student/assignments/page";
import TeacherAssignmentsPage from "@/app/teacher/assignments/page";
import {
  assignmentsApi,
  coursesApi,
  dailyGoalsApi,
  dictationApi,
  teacherExamTestsApi,
} from "@/lib/api/endpoints";
import type {
  Course,
  DailyGoalItem,
  DailyGoalStudentTodayItem,
  ScheduleHealthResponse,
  StudentAssignmentSummary,
} from "@/lib/api/types";
import * as teacherDataHelpers from "@/lib/teacher/data-helpers";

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
      roles: ["student" as const, "teacher" as const],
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

const FIXED_NOW_ISO = "2026-12-19T08:00:00.000Z"; // 15:00 GMT+7 on 2026-12-19

function buildStudentAssignments(): StudentAssignmentSummary[] {
  return [
    {
      studentAssignmentId: "sa-today-done",
      assignmentId: "asg-today-done",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Reading Today Completed",
      exerciseType: "reading",
      assignedDate: "2026-12-19",
      openAt: "2026-12-18T23:00:00.000Z",
      dueAt: "2026-12-19T23:00:00.000Z",
      effectiveDueAt: "2026-12-19T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "passed",
      attemptsCount: 1,
      bestScore: 84,
      passThreshold: 70,
      passed: true,
      answerReviewUnlocked: true,
      translationAvailable: true,
      translationStatus: "not_started",
      penaltyApplied: false,
    },
    {
      studentAssignmentId: "sa-today-todo",
      assignmentId: "asg-today-todo",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Listening Today Active",
      exerciseType: "listening",
      assignedDate: "2026-12-19",
      openAt: "2026-12-18T23:00:00.000Z",
      dueAt: "2026-12-19T23:00:00.000Z",
      effectiveDueAt: "2026-12-19T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "in_progress",
      attemptsCount: 0,
      bestScore: null,
      passThreshold: 70,
      passed: false,
      answerReviewUnlocked: false,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: false,
    },
    {
      studentAssignmentId: "sa-overdue-retry",
      assignmentId: "asg-overdue-retry",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Reading Overdue Retryable",
      exerciseType: "reading",
      assignedDate: "2026-12-17",
      openAt: "2026-12-16T23:00:00.000Z",
      dueAt: "2026-12-17T23:00:00.000Z",
      effectiveDueAt: "2026-12-17T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "overdue",
      attemptsCount: 1,
      bestScore: 55,
      passThreshold: 70,
      passed: false,
      canAttempt: true,
      allowRetake: true,
      maxAttempts: 5,
      answerReviewUnlocked: false,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: true,
    },
    {
      studentAssignmentId: "sa-up-1",
      assignmentId: "asg-up-1",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Upcoming Reading Day 20",
      exerciseType: "reading",
      assignedDate: "2026-12-20",
      openAt: "2026-12-19T23:00:00.000Z",
      dueAt: "2026-12-20T23:00:00.000Z",
      effectiveDueAt: "2026-12-20T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "not_started",
      attemptsCount: 0,
      bestScore: null,
      passThreshold: 70,
      passed: false,
      answerReviewUnlocked: false,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: false,
    },
    {
      studentAssignmentId: "sa-up-2",
      assignmentId: "asg-up-2",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Upcoming Listening Day 22",
      exerciseType: "listening",
      assignedDate: "2026-12-22",
      openAt: "2026-12-21T23:00:00.000Z",
      dueAt: "2026-12-22T23:00:00.000Z",
      effectiveDueAt: "2026-12-22T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "not_started",
      attemptsCount: 0,
      bestScore: null,
      passThreshold: 70,
      passed: false,
      answerReviewUnlocked: false,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: false,
    },
    {
      studentAssignmentId: "sa-past-done",
      assignmentId: "asg-past-done",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Reading Past Archive Item",
      exerciseType: "reading",
      assignedDate: "2026-12-10",
      openAt: "2026-12-09T23:00:00.000Z",
      dueAt: "2026-12-10T23:00:00.000Z",
      effectiveDueAt: "2026-12-10T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "passed",
      attemptsCount: 1,
      bestScore: 90,
      passThreshold: 70,
      passed: true,
      answerReviewUnlocked: true,
      translationAvailable: true,
      translationStatus: "approved",
      penaltyApplied: false,
    },
  ];
}

const mockTodayGoals: DailyGoalStudentTodayItem[] = [
  {
    id: "dg-dict-1",
    courseId: "crs-01",
    courseTitle: "IELTS Academic 6.5 — K12",
    type: "DICTATION",
    title: "Nghe chép Cam 18 Section 1",
    skill: "listening",
    completed: true,
    progressValue: 10,
    targetValue: 10,
    dailyTargetCount: 10,
    dictationExerciseId: "dic-01",
    status: "ACTIVE",
  },
  {
    id: "dg-trans-1",
    courseId: "crs-01",
    courseTitle: "IELTS Academic 6.5 — K12",
    type: "RETRANSLATION",
    title: "Dịch lại Urban Microclimates",
    skill: "reading",
    completed: false,
    progressValue: 1,
    targetValue: 3,
    dailyTargetCount: 3,
    examTestId: "exam-read-full-01",
    passageId: "part-r1-p1",
    status: "ACTIVE",
  },
];

describe("RISE 4.0 Screen 4 (DanhSachBai) & Screen 17 (GVGiaoBai)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(FIXED_NOW_ISO));
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts dictation as the only assignment today", async () => {
    vi.spyOn(assignmentsApi, "listMine").mockResolvedValue({
      items: [], page: 1, limit: 100, total: 0, totalPages: 1,
      counts: { all: 0, today: 0, open: 0, upcoming: 0, passed: 0, failed: 0, overdue: 0 },
    });
    vi.spyOn(dailyGoalsApi, "getStudentToday").mockResolvedValue([mockTodayGoals[0]!]);
    renderWithQuery(<StudentAssignmentsPage />);
    expect(await screen.findByText(/1\/1 đã hoàn thành/)).toBeInTheDocument();
    expect(screen.queryByText(/Không có bài tập bắt buộc/)).not.toBeInTheDocument();
  });

  it("renders DanhSachBai hero card with segmented progress bar (X/Y đã hoàn thành), daily goals, Xin gia hạn cả ngày CTA, Quá hạn Làm lại (Cách A), Sắp tới grouped by date, and collapsible past items", async () => {
    const items = buildStudentAssignments();
    vi.spyOn(assignmentsApi, "listMine").mockResolvedValue({
      items,
      page: 1,
      limit: 100,
      total: items.length,
      totalPages: 1,
      counts: {
        all: items.length,
        today: 2,
        open: 2,
        upcoming: 2,
        passed: 2,
        failed: 1,
        overdue: 1,
      },
    });
    vi.spyOn(dailyGoalsApi, "getStudentToday").mockResolvedValue(mockTodayGoals);

    renderWithQuery(<StudentAssignmentsPage />);

    // Hero card: 2/4 completed (1 passed homework + 1 completed daily goal out of 2 today homework + 2 daily goals)
    expect(await screen.findByText(/Bài tập hôm nay/i)).toBeInTheDocument();
    expect(screen.getByText(/Hôm nay · 19\/12\/2026/i)).toBeInTheDocument();
    expect(screen.getByText(/Hôm nay còn 2 bài tập\./i)).toBeInTheDocument();
    expect(screen.getByText(/2\/4 đã hoàn thành/i)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "4");

    // Top-right Xin gia hạn cả ngày CTA
    expect(
      screen.getByRole("link", { name: /Xin gia hạn cả ngày/i }),
    ).toHaveAttribute("href", "/student/extensions");

    // Lilac Mục tiêu hôm nay banner with [Chép] and [Dịch]
    expect(screen.getByText(/Mục tiêu hôm nay/i)).toBeInTheDocument();
    expect(screen.getByText("[Chép]")).toBeInTheDocument();
    expect(screen.getByText(/10\/10 câu/i)).toBeInTheDocument();
    expect(screen.getByText("[Dịch]")).toBeInTheDocument();
    expect(screen.getByText(/1\/3 đoạn/i)).toBeInTheDocument();

    // Today checklist CTAs
    expect(screen.getByRole("link", { name: /Xem kết quả/i })).toHaveAttribute(
      "href",
      "/student/assignments/sa-today-done/review",
    );
    expect(screen.getByRole("link", { name: /Làm tiếp/i })).toHaveAttribute(
      "href",
      "/student/assignments/sa-today-todo",
    );

    // Quá hạn section (Cách A — still retryable with Làm lại CTA)
    const overdueSection = screen.getByRole("region", { name: /Quá hạn/i });
    expect(within(overdueSection).getByText("Reading Overdue Retryable")).toBeInTheDocument();
    expect(within(overdueSection).getByRole("link", { name: /Làm lại/i })).toHaveAttribute(
      "href",
      "/student/assignments/sa-overdue-retry",
    );

    // Sắp tới grouped by date
    const upcomingSection = screen.getByRole("region", { name: /Sắp tới/i });
    expect(within(upcomingSection).getByText("20/12/2026")).toBeInTheDocument();
    expect(within(upcomingSection).getByText("Upcoming Reading Day 20")).toBeInTheDocument();
    expect(within(upcomingSection).getByText("22/12/2026")).toBeInTheDocument();
    expect(within(upcomingSection).getByText("Upcoming Listening Day 22")).toBeInTheDocument();
    expect(within(upcomingSection).getAllByText(/Chưa mở/i).length).toBeGreaterThanOrEqual(2);

    // Collapsible Bài các ngày trước (1)
    const pastToggle = screen.getByRole("button", { name: /Bài các ngày trước \(1\)/i });
    expect(pastToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Reading Past Archive Item")).not.toBeInTheDocument();
    fireEvent.click(pastToggle);
    expect(screen.getByText("Reading Past Archive Item")).toBeInTheDocument();
  });

  it("uses contrast-safe checkbox foreground token, keeps extended earlier-day open items visible in today list, and fetches pages > 1 in overview", async () => {
    const extendedEarlierItem: StudentAssignmentSummary = {
      studentAssignmentId: "sa-ext-earlier",
      assignmentId: "asg-ext-earlier",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Extended Reading From Day 15",
      exerciseType: "reading",
      assignedDate: "2026-12-15",
      openAt: "2026-12-14T23:00:00.000Z",
      dueAt: "2026-12-15T23:00:00.000Z",
      effectiveDueAt: "2026-12-21T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "extended",
      attemptsCount: 0,
      bestScore: null,
      passThreshold: 70,
      passed: false,
      canAttempt: true,
      answerReviewUnlocked: false,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: false,
    };

    const page2Item: StudentAssignmentSummary = {
      studentAssignmentId: "sa-page-2",
      assignmentId: "asg-page-2",
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — K12",
      title: "Today Item On Page 2",
      exerciseType: "listening",
      assignedDate: "2026-12-19",
      openAt: "2026-12-18T23:00:00.000Z",
      dueAt: "2026-12-19T23:00:00.000Z",
      effectiveDueAt: "2026-12-19T23:00:00.000Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "passed",
      attemptsCount: 1,
      bestScore: 92,
      passThreshold: 70,
      passed: true,
      answerReviewUnlocked: true,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: false,
    };

    const listMineSpy = vi
      .spyOn(assignmentsApi, "listMine")
      .mockImplementation(async (params) => {
        if ((params?.page ?? 1) === 1) {
          return {
            items: [extendedEarlierItem],
            page: 1,
            limit: 100,
            total: 2,
            totalPages: 2,
            counts: {
              all: 2,
              today: 1,
              open: 1,
              upcoming: 0,
              passed: 1,
              failed: 0,
              overdue: 0,
            },
          };
        }
        return {
          items: [page2Item],
          page: 2,
          limit: 100,
          total: 2,
          totalPages: 2,
          counts: {
            all: 2,
            today: 1,
            open: 1,
            upcoming: 0,
            passed: 1,
            failed: 0,
            overdue: 0,
          },
        };
      });
    vi.spyOn(dailyGoalsApi, "getStudentToday").mockResolvedValue([mockTodayGoals[0]!]);

    const { container } = renderWithQuery(<StudentAssignmentsPage />);

    // Both extended earlier-day item AND page 2 item appear in active hero list
    expect(await screen.findByText("Extended Reading From Day 15")).toBeInTheDocument();
    expect(screen.getByText("Today Item On Page 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Bài các ngày trước/i })).not.toBeInTheDocument();
    expect(listMineSpy).toHaveBeenCalledWith(expect.objectContaining({ tab: "all", page: 2, limit: 100 }));

    // Completed checkboxes use contrast-safe text-[var(--surface-card)] instead of text-white
    const completedCheckboxes = container.querySelectorAll(
      '[class*="bg-[var(--semantic-pass)]"]',
    );
    expect(completedCheckboxes.length).toBeGreaterThanOrEqual(2);
    completedCheckboxes.forEach((el) => {
      expect(el.className).toContain("text-[var(--surface-card)]");
      expect(el.className).not.toContain("text-white");
    });
  });

  it("renders GVGiaoBai with next-week unscheduled warning banner, Mục tiêu mỗi ngày section + DailyGoalModal create flow, and 3 status groups", async () => {
    const mockCourses: Course[] = [
      {
        id: "crs-01",
        code: "IELTS-K12",
        title: "IELTS Academic 6.5 — K12",
        courseType: "group",
        teacherId: "tch-01",
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
    ];
    const mockHealth: ScheduleHealthResponse = {
      nextWeekStartVn: "2026-12-21",
      nextWeekEndVn: "2026-12-27",
      weekLabel: "21/12 - 27/12",
      courses: [
        {
          courseId: "crs-01",
          courseTitle: "IELTS Academic 6.5 — K12",
          code: "IELTS-K12",
          status: "active",
          nextWeekAssignmentsCount: 0,
          weekLabel: "21/12 - 27/12",
        },
      ],
      unscheduledCourses: [
        {
          courseId: "crs-01",
          courseTitle: "IELTS Academic 6.5 — K12",
          code: "IELTS-K12",
          status: "active",
          weekLabel: "21/12 - 27/12",
        },
      ],
    };
    const mockGoals: DailyGoalItem[] = [
      {
        id: "dg-1",
        courseId: "crs-01",
        courseTitle: "IELTS Academic 6.5 — K12",
        assignedBy: "tch-01",
        type: "DICTATION",
        title: "Chép chính tả Section 2",
        dictationExerciseId: "dic-01",
        dailyTargetCount: 5,
        startDateVn: "2026-12-19",
        endDateVn: "2026-12-26",
        penaltyOnMiss: true,
        status: "ACTIVE",
      },
    ];

    vi.spyOn(coursesApi, "list").mockResolvedValue({
      items: mockCourses,
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(assignmentsApi, "getScheduleHealth").mockResolvedValue(mockHealth);
    vi.spyOn(dailyGoalsApi, "listForTeacher").mockResolvedValue({ items: mockGoals });
    const createGoalSpy = vi.spyOn(dailyGoalsApi, "create").mockResolvedValue({
      ...mockGoals[0]!,
      id: "dg-new",
      title: "Chép chính tả bài mới",
    });
    const updateGoalSpy = vi.spyOn(dailyGoalsApi, "update").mockResolvedValue({
      ...mockGoals[0]!,
      status: "PAUSED",
    });
    vi.spyOn(dictationApi, "teacherList").mockResolvedValue({
      items: [
        {
          id: "dic-01",
          title: "Cam 18 Test 1 Part 1",
          difficulty: "INTERMEDIATE",
          tags: [],
          status: "PUBLISHED",
          hasAudio: true,
          sentenceCount: 12,
        },
      ],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(teacherExamTestsApi, "list").mockResolvedValue({
      items: [],
      page: 1,
      limit: 100,
      total: 0,
      totalPages: 0,
    });
    vi.spyOn(teacherDataHelpers, "fetchAllTeacherAssignments").mockResolvedValue([
      {
        id: "asg-open",
        courseId: "crs-01",
        courseTitle: "IELTS Academic 6.5 — K12",
        exerciseId: "ex-1",
        exerciseType: "reading",
        title: "Open Reading Assignment",
        assignedDate: "2026-12-19",
        openAt: "2026-12-18T23:00:00.000Z",
        dueAt: "2026-12-19T23:00:00.000Z",
        timezone: "Asia/Ho_Chi_Minh",
        status: "published",
        passThreshold: 70,
      },
      {
        id: "asg-sched",
        courseId: "crs-01",
        courseTitle: "IELTS Academic 6.5 — K12",
        exerciseId: "ex-2",
        exerciseType: "listening",
        title: "Scheduled Listening Assignment",
        assignedDate: "2026-12-22",
        openAt: "2026-12-21T23:00:00.000Z",
        dueAt: "2026-12-22T23:00:00.000Z",
        timezone: "Asia/Ho_Chi_Minh",
        status: "scheduled",
        passThreshold: 75,
      },
      {
        id: "asg-closed",
        courseId: "crs-01",
        courseTitle: "IELTS Academic 6.5 — K12",
        exerciseId: "ex-3",
        exerciseType: "reading",
        title: "Closed Reading Assignment",
        assignedDate: "2026-12-12",
        openAt: "2026-12-11T23:00:00.000Z",
        dueAt: "2026-12-12T23:00:00.000Z",
        timezone: "Asia/Ho_Chi_Minh",
        status: "expired",
        passThreshold: 70,
      },
    ]);

    renderWithQuery(<TeacherAssignmentsPage />);

    // Next-week unscheduled warning banner
    expect(await screen.findByText(/21\/12 - 27\/12/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Giao bài cho tuần này/i }),
    ).toHaveAttribute("href", "/teacher/assignments/new?courseId=crs-01");

    // 3 status groups
    expect(screen.getAllByRole("region", { name: /Đang mở/i })[0]).toHaveTextContent(
      "Open Reading Assignment",
    );
    expect(screen.getAllByRole("region", { name: /Đã lên lịch/i })[0]).toHaveTextContent(
      "Scheduled Listening Assignment",
    );
    expect(screen.getAllByRole("region", { name: /Đã đóng/i })[0]).toHaveTextContent(
      "Closed Reading Assignment",
    );

    // Mục tiêu mỗi ngày section & pause toggle
    expect(screen.getByText(/Mục tiêu mỗi ngày/i)).toBeInTheDocument();
    expect(screen.getByText("Chép chính tả Section 2")).toBeInTheDocument();
    expect(screen.getByText(/5 câu\/ngày/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Tạm dừng/i }));
    await waitFor(() => {
      expect(updateGoalSpy).toHaveBeenCalledWith("dg-1", { status: "PAUSED" });
    });

    // Open DailyGoalModal & create goal
    const goalBtns = screen.getAllByRole("button", { name: /Giao mục tiêu/i });
    fireEvent.click(goalBtns[0]!);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();

    expect(within(dialog).getByLabelText(/Số câu mỗi ngày/i)).toHaveValue("5");
    fireEvent.change(within(dialog).getByLabelText(/Thời gian/i), { target: { value: "all" } });
    fireEvent.change(within(dialog).getByLabelText(/Tiêu đề mục tiêu/i), {
      target: { value: "Chép chính tả bài mới" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Bài nghe chép/i), {
      target: { value: "dic-01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận giao mục tiêu/i }));

    await waitFor(() => {
      expect(createGoalSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          courseId: "crs-01",
          type: "DICTATION",
          title: "Chép chính tả bài mới",
          dailyTargetCount: 5,
          untilFinished: true,
          dictationExerciseId: "dic-01",
        }),
      );
    });
  });
});
