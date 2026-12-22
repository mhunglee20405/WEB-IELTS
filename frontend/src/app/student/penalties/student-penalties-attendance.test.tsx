import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentCalendarPage from "@/app/student/calendar/page";
import StudentPenaltiesPage from "@/app/student/penalties/page";
import { lessonsApi, penaltiesApi, studySessionsApi } from "@/lib/api/endpoints";
import type {
  StudentPenaltyAndAttendanceSummary,
  StudyStreakHeatmapResponse,
  UnifiedCalendarFeedResponse,
} from "@/lib/api/types";
import { getZonedDateParts, getVnDailyWindowSync } from "@/lib/time/vn-time";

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

function buildHeatmap(month: string): StudyStreakHeatmapResponse {
  const [yStr, mStr] = month.split("-");
  const daysInMonth = new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate();
  return {
    month,
    currentStreakDays: 5,
    recordStreakDays: 12,
    totalStudyDays: 28,
    monthStudyDays: 10,
    days: Array.from({ length: daysInMonth }, (_, i) => ({
      dateVn: `${month}-${String(i + 1).padStart(2, "0")}`,
      studySeconds: i % 2 === 0 ? 1800 : 0,
      intensity: (i % 2 === 0 ? 2 : 0) as 0 | 1 | 2 | 3,
      hasMockExam: i === 9,
      hasCancelledLesson: i === 14,
      isToday: i === 18,
    })),
  };
}

const sampleSummary: StudentPenaltyAndAttendanceSummary = {
  month: "2026-12",
  activeMonthPoints: 1,
  monthlyRecordedCount: 2,
  monthlyReversedCount: 1,
  nextResetDateVn: "01/01/2027",
  transactions: [
    {
      id: "pen-active-01",
      studentId: "stu-01",
      studentAssignmentId: "sa-overdue-01",
      canAttempt: true,
      assignmentTitle: "Reading Passage 2 — Geothermal Energy",
      courseTitle: "IELTS Academic 6.5 — Khóa K12",
      points: 1,
      reason: "Trễ deadline",
      occurredAt: "2026-12-10T23:05:00.000Z",
      reversed: false,
      isReversed: false,
      createdAtVn: "11/12/2026, 06:05",
    },
    {
      id: "pen-rev-01",
      studentId: "stu-01",
      studentAssignmentId: "sa-excused-01",
      assignmentTitle: "Listening Section 4 — Urban Transit",
      courseTitle: "IELTS Academic 6.5 — Khóa K12",
      points: 1,
      reason: "Trễ deadline",
      occurredAt: "2026-12-05T23:05:00.000Z",
      reversed: true,
      isReversed: true,
      reversedAt: "2026-12-06T03:00:00.000Z",
      reversedBy: "tch-01",
      reversedByName: "Lê Mạnh Hùng",
      reversalReason: "Sự cố mạng có xác nhận",
      createdAtVn: "06/12/2026, 06:05",
    },
  ],
  courseAttendance: [
    {
      courseId: "crs-01",
      courseTitle: "IELTS Academic 6.5 — Khóa K12",
      attendedCount: 7,
      completedLessonsCount: 8,
      absentCount: 1,
      cancelledCount: 1,
      recentSessions: [
        {
          lessonId: "les-a1",
          title: "Chữa Reading Passage 1",
          dateVn: "2026-12-17",
          state: "ABSENT",
        },
        {
          lessonId: "les-c1",
          title: "Buổi chữa Writing Task 1",
          dateVn: "2026-12-15",
          state: "CANCELLED",
        },
        {
          lessonId: "les-p1",
          title: "Chiến lược TFNG nâng cao",
          dateVn: "2026-12-12",
          state: "PRESENT",
        },
      ],
    },
  ],
};

describe("RISE 4.0 Student Penalties & Attendance (Screen 10)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("12: opens details without inviting another attempt when attempts are exhausted", async () => {
    vi.spyOn(penaltiesApi, "getMySummary").mockResolvedValue({
      ...sampleSummary,
      transactions: sampleSummary.transactions.map(row => ({ ...row, canAttempt: false })),
    });
    renderWithQuery(<StudentPenaltiesPage />);
    expect(await screen.findByRole("link", { name: /Xem chi tiết/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Làm lại/i })).toBeNull();
  });

  it("renders monthly headline, reset date 01/..., active +1 Đang tính with Làm lại CTA, reversed row with teacher & reason, and Điểm danh rule notice", async () => {
    const summarySpy = vi
      .spyOn(penaltiesApi, "getMySummary")
      .mockResolvedValue(sampleSummary);

    renderWithQuery(<StudentPenaltiesPage />);

    expect(await screen.findByRole("region", { name: "Tổng điểm phạt" })).toHaveTextContent(/1 điểm phạt đang tính · tháng 12/i);
    expect(
      screen.getByText(/2 lần ghi nhận · 1 lần đã được hoàn tác\. Tháng mới tính lại từ 0, ngày 01\/01\/2027\./i),
    ).toBeInTheDocument();

    // Active penalty row with Làm lại CTA
    expect(screen.getByText(/\+1 Đang tính/i)).toBeInTheDocument();
    expect(screen.getByText(/Reading Passage 2 — Geothermal Energy/i)).toBeInTheDocument();
    const redoLink = screen.getByRole("link", { name: /Làm lại/i });
    expect(redoLink).toHaveAttribute("href", "/student/assignments/sa-overdue-01");

    // Reversed penalty row with teacher name & reason
    expect(screen.getByText(/\+1 Đã hoàn tác/i)).toBeInTheDocument();
    expect(screen.getByText(/Hoàn tác bởi: Lê Mạnh Hùng/i)).toBeInTheDocument();
    expect(screen.getByText(/Lý do: Sự cố mạng có xác nhận/i)).toBeInTheDocument();

    // Attendance card and rule notice
    const attendanceSection = screen.getByRole("region", { name: /Điểm danh/i });
    expect(
      within(attendanceSection).getByText(
        /Buổi vắng không tính điểm phạt\. Buổi giảng viên cho nghỉ không tính vắng\./i,
      ),
    ).toBeInTheDocument();
    expect(
      within(attendanceSection).getByText(/Có mặt 7\/8 buổi · 1 buổi vắng/i),
    ).toBeInTheDocument();
    expect(within(attendanceSection).getByText(/\+1 buổi vắng/i)).toBeInTheDocument();
    expect(within(attendanceSection).getByText(/^Nghỉ$/i)).toBeInTheDocument();

    // Month switcher calls getMySummary with previous month
    fireEvent.click(screen.getByRole("button", { name: /Tháng trước/i }));
    await waitFor(() => {
      expect(summarySpy).toHaveBeenCalledTimes(2);
    });
  });
});

describe("RISE 4.0 Unified Student Calendar (Screen 11)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders Next Lesson 15-min Meet gate, Streak Heatmap, and merges Buổi học, Đề thi thử, Hạn nộp bài with day filter", async () => {
    const todayKey = getZonedDateParts(Date.now()).dateKey;
    const currentMonth = todayKey.slice(0, 7);
    const windowToday = getVnDailyWindowSync(todayKey, "19:30", 2);
    const futureStart = new Date(Date.now() + 2 * 3600_000).toISOString();
    const futureEnd = new Date(Date.now() + 3.5 * 3600_000).toISOString();

    const feed: UnifiedCalendarFeedResponse = {
      from: windowToday.startUtcIso,
      to: windowToday.endExclusiveUtcIso,
      events: [
        {
          id: "lesson:les-01",
          kind: "LESSON",
          startAt: futureStart,
          endAt: futureEnd,
          courseId: "crs-01",
          courseTitle: "IELTS Academic 6.5 — Khóa K12",
          title: "Chiến lược TFNG nâng cao",
          status: "scheduled",
          meetUrl: "https://meet.google.com/abc-defg-hij",
          meetUnlocked: false,
          attendanceState: "UPCOMING",
        },
        {
          id: "mock:mock-01",
          kind: "MOCK_EXAM",
          startAt: windowToday.startUtcIso,
          courseId: "crs-01",
          title: "Thi thử IELTS Reading Full Test",
          status: "available",
          ctaHref: "/student/exam/mock-01",
          ctaLabel: "Vào thi",
        },
        {
          id: "assignment:asg-01",
          kind: "ASSIGNMENT_DEADLINE",
          startAt: windowToday.startUtcIso,
          courseId: "crs-01",
          title: "Bài tập Listening Section 2",
          status: "not_started",
          ctaHref: "/assignments/sa-01",
          ctaLabel: "Làm bài",
        },
      ],
    };

    vi.spyOn(lessonsApi, "getCalendarFeed").mockResolvedValue(feed);
    vi.spyOn(studySessionsApi, "getStreakHeatmap").mockResolvedValue(
      buildHeatmap(currentMonth),
    );
    vi.spyOn(penaltiesApi, "getMySummary").mockResolvedValue(sampleSummary);

    renderWithQuery(<StudentCalendarPage />);

    // Dark Next Lesson card with 15-min locked gate
    const nextCard = screen.getByRole("region", { name: /Buổi học tiếp theo/i });
    expect(await within(nextCard).findByText(/Chiến lược TFNG nâng cao/i)).toBeInTheDocument();
    expect(
      within(nextCard).getByRole("button", { name: /Mở trước giờ học 15 phút/i }),
    ).toBeDisabled();

    // Streak heatmap rendered
    expect(await screen.findByText(/ngày liên tiếp/i)).toBeInTheDocument();

    // Merged 3 event kinds visible
    expect(
      (await screen.findAllByText(/Chiến lược TFNG nâng cao/i)).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText(/Thi thử IELTS Reading Full Test/i).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText(/Bài tập Listening Section 2/i).length,
    ).toBeGreaterThanOrEqual(1);

    // Normalized action links
    expect(screen.getByRole("link", { name: /Vào thi/i })).toHaveAttribute(
      "href",
      "/student/exam/mock-01",
    );
    expect(screen.getByRole("link", { name: /Làm bài/i })).toHaveAttribute(
      "href",
      "/student/assignments/sa-01",
    );

    // Clicking a day with no events filters the Week list and allows resetting
    const [y, m, d] = todayKey.split("-").map(Number);
    const otherDate = new Date(Date.UTC(y!, m! - 1, d!));
    const otherOffset = otherDate.getUTCDay() === 1 ? 1 : -1;
    otherDate.setUTCDate(otherDate.getUTCDate() + otherOffset);
    const otherDayLabel = `${String(otherDate.getUTCDate()).padStart(2, "0")}/${String(otherDate.getUTCMonth() + 1).padStart(2, "0")}/${otherDate.getUTCFullYear()}`;
    fireEvent.click(screen.getByRole("button", { name: new RegExp(otherDayLabel) }));
    expect(await screen.findByRole("button", { name: /Xem cả tuần/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Vào thi/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Xem cả tuần/i }));
    expect(await screen.findByRole("link", { name: /Vào thi/i })).toBeInTheDocument();
  });

  it("handles meetUnlocked true with HTTPS URL, missing URL, and blocks unsafe javascript: Meet URL", async () => {
    const todayKey = getZonedDateParts(Date.now()).dateKey;
    const windowToday = getVnDailyWindowSync(todayKey, "19:30", 2);
    const futureStart = new Date(Date.now() + 10 * 60_000).toISOString();
    const futureEnd = new Date(Date.now() + 100 * 60_000).toISOString();

    vi.spyOn(studySessionsApi, "getStreakHeatmap").mockResolvedValue(
      buildHeatmap(todayKey.slice(0, 7)),
    );
    vi.spyOn(penaltiesApi, "getMySummary").mockResolvedValue(sampleSummary);

    // 1) Unlocked + HTTPS URL
    const feedSpy = vi.spyOn(lessonsApi, "getCalendarFeed").mockResolvedValue({
      from: windowToday.startUtcIso,
      to: windowToday.endExclusiveUtcIso,
      events: [
        {
          id: "lesson:ok",
          kind: "LESSON",
          startAt: futureStart,
          endAt: futureEnd,
          title: "Unlocked Safe Lesson",
          status: "scheduled",
          meetUrl: "https://meet.google.com/safe-room-123",
          meetUnlocked: true,
        },
      ],
    });
    const { unmount: u1 } = renderWithQuery(<StudentCalendarPage />);
    const card1 = screen.getByRole("region", { name: /Buổi học tiếp theo/i });
    expect(await within(card1).findByRole("link", { name: /Vào lớp/i })).toHaveAttribute(
      "href",
      "https://meet.google.com/safe-room-123",
    );
    u1();

    // 2) Unlocked + missing meetUrl
    feedSpy.mockResolvedValue({
      from: windowToday.startUtcIso,
      to: windowToday.endExclusiveUtcIso,
      events: [
        {
          id: "lesson:missing-url",
          kind: "LESSON",
          startAt: futureStart,
          endAt: futureEnd,
          title: "Unlocked Missing URL",
          status: "scheduled",
          meetUrl: null,
          meetUnlocked: true,
        },
      ],
    });
    const { unmount: u2 } = renderWithQuery(<StudentCalendarPage />);
    const card2 = screen.getByRole("region", { name: /Buổi học tiếp theo/i });
    expect(
      await within(card2).findByRole("button", { name: /Chưa cập nhật liên kết Meet/i }),
    ).toBeDisabled();
    u2();

    // 3) Unsafe javascript: URL blocked
    feedSpy.mockResolvedValue({
      from: windowToday.startUtcIso,
      to: windowToday.endExclusiveUtcIso,
      events: [
        {
          id: "lesson:xss",
          kind: "LESSON",
          startAt: futureStart,
          endAt: futureEnd,
          title: "Unsafe Meet Lesson",
          status: "scheduled",
          meetUrl: "javascript:alert(1)",
          meetUnlocked: true,
        },
      ],
    });
    renderWithQuery(<StudentCalendarPage />);
    const card3 = screen.getByRole("region", { name: /Buổi học tiếp theo/i });
    expect(
      await within(card3).findByText(/bị chặn do không đúng định dạng HTTPS an toàn/i),
    ).toBeInTheDocument();
    expect(within(card3).queryByRole("link", { name: /Vào lớp/i })).not.toBeInTheDocument();
  });
});
