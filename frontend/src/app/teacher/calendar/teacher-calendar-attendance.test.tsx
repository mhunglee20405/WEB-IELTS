import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeacherCalendarPage from "@/app/teacher/calendar/page";
import { coursesApi, lessonsApi } from "@/lib/api/endpoints";
import { ApiError, CODE_MESSAGES_VI } from "@/lib/api/error";
import * as teacherDataHelpers from "@/lib/teacher/data-helpers";
import type {
  Course,
  Lesson,
  LessonAttendanceSummary,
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

const mockCourse: Course = {
  id: "crs-01",
  code: "IELTS-K12",
  title: "IELTS Academic 6.5 — Khóa K12",
  courseType: "group",
  teacherId: "tch-01",
  teacherName: "Lê Mạnh Hùng",
  status: "active",
  timezone: "Asia/Ho_Chi_Minh",
};

const studentNames = [
  "Nguyễn Minh An",
  "Trần Thị Bình",
  "Lê Hoàng Cường",
  "Phạm Gia Dũng",
  "Võ Thu Hà",
  "Đặng Quốc Huy",
  "Bùi Ngọc Lan",
  "Hoàng Đức Long",
  "Đỗ Khánh Ly",
  "Ngô Quang Minh",
  "Phan Hải Nam",
  "Vũ Bảo Ngọc",
];

function makeAttendance(
  lessonId: string,
  title: string,
  absentIds: string[],
): LessonAttendanceSummary {
  const absentSet = new Set(absentIds);
  const students = studentNames.map((fullName, idx) => {
    const studentId = `stu-${String(idx + 1).padStart(2, "0")}`;
    return {
      studentId,
      fullName,
      isAbsent: absentSet.has(studentId),
    };
  });
  const absentCount = students.filter((s) => s.isAbsent).length;
  return {
    lessonId,
    courseId: "crs-01",
    title,
    status: "completed",
    presentCount: students.length - absentCount,
    absentCount,
    attendanceUpdatedAt: "2026-12-18T14:05:00.000Z",
    attendanceUpdatedBy: "tch-01",
    students,
  };
}

describe("RISE 4.0 Teacher Calendar — 1-Click Attendance & Cancel/Makeup Modal (Screen 14)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders Điểm danh buổi gần nhất with enrolled pills defaulting to Present, toggles Absent/Present via updateAttendance, and opens Báo nghỉ modal", async () => {
    const todayKey = getZonedDateParts(Date.now()).dateKey;
    const todayStart = getVnDailyWindowSync(todayKey, "19:30", 2).startUtcIso;
    const todayEnd = getVnDailyWindowSync(todayKey, "21:00", 2).startUtcIso;
    const pastDate = new Date(Date.now() - 2 * 86_400_000);
    const pastKey = getZonedDateParts(pastDate).dateKey;
    const pastStart = getVnDailyWindowSync(pastKey, "19:30", 2).startUtcIso;
    const pastEnd = getVnDailyWindowSync(pastKey, "21:00", 2).startUtcIso;
    const futureStart = new Date(Date.now() + 2 * 3600_000).toISOString();
    const futureEnd = new Date(Date.now() + 3.5 * 3600_000).toISOString();

    const upcomingLesson: Lesson = {
      id: "les-next",
      courseId: "crs-01",
      courseTitle: mockCourse.title,
      teacherName: "Lê Mạnh Hùng",
      title: "Chữa đề Reading Passage 3",
      type: "live_meet",
      status: "scheduled",
      startTime: futureStart,
      endTime: futureEnd,
      timezone: "Asia/Ho_Chi_Minh",
      meetUrl: "https://meet.google.com/abc-defg-hij",
    };

    const completedLesson: Lesson = {
      id: "les-recent-done",
      courseId: "crs-01",
      courseTitle: mockCourse.title,
      teacherName: "Lê Mạnh Hùng",
      title: "Tổng ôn Matching Headings buổi trước",
      type: "live_meet",
      status: "completed",
      startTime: pastStart,
      endTime: pastEnd,
      timezone: "Asia/Ho_Chi_Minh",
      meetUrl: "https://meet.google.com/old-meet-001",
      absentStudentIds: [],
    };

    const mockFeed: UnifiedCalendarFeedResponse = {
      from: todayStart,
      to: todayEnd,
      events: [
        {
          id: "lesson:les-next",
          kind: "LESSON",
          startAt: futureStart,
          endAt: futureEnd,
          courseId: "crs-01",
          courseTitle: mockCourse.title,
          title: upcomingLesson.title,
          status: "scheduled",
          meetUrl: upcomingLesson.meetUrl,
          meetUnlocked: false,
          attendanceState: "UPCOMING",
        },
        {
          id: "mock:mock-01",
          kind: "MOCK_EXAM",
          startAt: todayStart,
          courseId: "crs-01",
          courseTitle: mockCourse.title,
          title: "IELTS Full Mock Test T12",
          status: "scheduled",
          ctaHref: "/teacher/mock-exams",
          ctaLabel: "Xem đề thi",
        },
      ],
    };

    let currentAbsent: string[] = [];

    vi.spyOn(coursesApi, "list").mockResolvedValue({
      items: [mockCourse],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(teacherDataHelpers, "fetchAllTeacherAssignments").mockResolvedValue([]);
    vi.spyOn(lessonsApi, "list").mockResolvedValue({
      items: [upcomingLesson, completedLesson],
      page: 1,
      limit: 100,
      total: 2,
      totalPages: 1,
    });
    vi.spyOn(lessonsApi, "getCalendarFeed").mockResolvedValue(mockFeed);
    vi.spyOn(lessonsApi, "getAttendance").mockImplementation(async (lessonId) =>
      makeAttendance(lessonId, completedLesson.title, currentAbsent),
    );
    const updateAttendanceSpy = vi
      .spyOn(lessonsApi, "updateAttendance")
      .mockImplementation(async (lessonId, payload) => {
        currentAbsent = payload.absentStudentIds;
        return makeAttendance(lessonId, completedLesson.title, currentAbsent);
      });
    const cancelLessonSpy = vi.spyOn(lessonsApi, "cancelLesson").mockResolvedValue({
      ...upcomingLesson,
      status: "cancelled",
      cancelReason: "Giáo viên bận công tác",
      makeupLesson: {
        ...upcomingLesson,
        id: "les-makeup-01",
        title: "Học bù Reading Passage 3",
        isMakeup: true,
        makeupForLessonId: upcomingLesson.id,
      },
    });

    renderWithQuery(<TeacherCalendarPage />);

    // Dark Next Teaching Session card
    const nextCard = screen.getByRole("region", { name: /Buổi dạy tiếp theo/i });
    expect(await within(nextCard).findByText(/Chữa đề Reading Passage 3/i)).toBeInTheDocument();
    expect(within(nextCard).getByRole("link", { name: /Vào lớp/i })).toHaveAttribute(
      "href",
      "https://meet.google.com/abc-defg-hij",
    );

    // 1-Click Attendance card defaults all 12 students to Present
    const attendanceCard = await screen.findByRole("region", {
      name: /Điểm danh buổi gần nhất/i,
    });
    expect(
      await within(attendanceCard).findByText(/12 có mặt · 0 vắng/i),
    ).toBeInTheDocument();
    expect(
      within(attendanceCard).getByText(
        /Hết buổi, hệ thống tự ghi có mặt\. Bấm tên học viên vắng để đổi\./i,
      ),
    ).toBeInTheDocument();

    // Clicking a student pill marks them Absent -> 11 có mặt · 1 vắng
    const studentBtn = within(attendanceCard).getByRole("button", {
      name: /Nguyễn Minh An/i,
    });
    expect(studentBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(studentBtn);

    await waitFor(() => {
      expect(updateAttendanceSpy).toHaveBeenCalledWith("les-recent-done", {
        absentStudentIds: ["stu-01"],
      });
    });
    expect(
      await within(attendanceCard).findByText(/11 có mặt · 1 vắng/i),
    ).toBeInTheDocument();
    expect(studentBtn).toHaveAttribute("aria-pressed", "true");

    // Clicking again restores Present -> 12 có mặt · 0 vắng
    fireEvent.click(studentBtn);
    await waitFor(() => {
      expect(updateAttendanceSpy).toHaveBeenLastCalledWith("les-recent-done", {
        absentStudentIds: [],
      });
    });
    expect(
      await within(attendanceCard).findByText(/12 có mặt · 0 vắng/i),
    ).toBeInTheDocument();

    // Unified calendar renders mock exam event
    expect((await screen.findAllByText(/IELTS Full Mock Test T12/i)).length).toBeGreaterThanOrEqual(1);

    // Clicking "Báo nghỉ buổi này" opens the cancel + makeup modal
    fireEvent.click(within(nextCard).getByRole("button", { name: /Báo nghỉ buổi này/i }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: /Báo nghỉ & xếp lịch học bù/i }),
    ).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/Lý do nghỉ/i), {
      target: { value: "Giáo viên bận công tác" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Tiêu đề buổi học bù/i), {
      target: { value: "Học bù Reading Passage 3" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Ngày học bù/i), {
      target: { value: "2026-12-25" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Giờ bắt đầu học bù/i), {
      target: { value: "19:30" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Giờ kết thúc học bù/i), {
      target: { value: "21:00" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận báo nghỉ/i }));

    await waitFor(() => {
      expect(cancelLessonSpy).toHaveBeenCalledTimes(1);
    });
    expect(cancelLessonSpy.mock.calls[0]?.[0]).toBe("les-next");
    expect(cancelLessonSpy.mock.calls[0]?.[1]).toMatchObject({
      reason: "Giáo viên bận công tác",
      makeupTitle: "Học bù Reading Passage 3",
    });
    expect(cancelLessonSpy.mock.calls[0]?.[1]?.makeupStartAt).toBeTruthy();
    expect(cancelLessonSpy.mock.calls[0]?.[1]?.makeupEndAt).toBeTruthy();
  });

  it("paginates recentPast lessons so page-2 completed lessons populate Điểm danh buổi gần nhất, renders Đề thi thử trong tuần detail section, validates makeupTitle-only & start>=end synchronously, and maps ApiError via getFriendlyErrorMessage", async () => {
    const todayKey = getZonedDateParts(Date.now()).dateKey;
    const todayStart = getVnDailyWindowSync(todayKey, "19:30", 2).startUtcIso;
    const todayEnd = getVnDailyWindowSync(todayKey, "21:00", 2).startUtcIso;
    const olderPastKey = getZonedDateParts(new Date(Date.now() - 10 * 86_400_000)).dateKey;
    const newerPastKey = getZonedDateParts(new Date(Date.now() - 1 * 86_400_000)).dateKey;
    const futureStart = new Date(Date.now() + 2 * 3600_000).toISOString();
    const futureEnd = new Date(Date.now() + 3.5 * 3600_000).toISOString();

    const olderLesson: Lesson = {
      id: "les-page1",
      courseId: "crs-01",
      courseTitle: mockCourse.title,
      title: "Buổi cũ trang 1",
      type: "live_meet",
      status: "completed",
      startTime: getVnDailyWindowSync(olderPastKey, "19:30", 2).startUtcIso,
      endTime: getVnDailyWindowSync(olderPastKey, "21:00", 2).startUtcIso,
      timezone: "Asia/Ho_Chi_Minh",
    };

    const latestCompletedLesson: Lesson = {
      id: "les-page2-latest",
      courseId: "crs-01",
      courseTitle: mockCourse.title,
      title: "Buổi hoàn thành mới nhất trên trang 2",
      type: "live_meet",
      status: "completed",
      startTime: getVnDailyWindowSync(newerPastKey, "19:30", 2).startUtcIso,
      endTime: getVnDailyWindowSync(newerPastKey, "21:00", 2).startUtcIso,
      timezone: "Asia/Ho_Chi_Minh",
    };

    const upcomingLesson: Lesson = {
      id: "les-upcoming-fix",
      courseId: "crs-01",
      courseTitle: mockCourse.title,
      title: "Buổi sắp dạy kiểm tra lỗi API",
      type: "live_meet",
      status: "scheduled",
      startTime: futureStart,
      endTime: futureEnd,
      timezone: "Asia/Ho_Chi_Minh",
      meetUrl: "https://meet.google.com/abc-defg-hij",
    };

    vi.spyOn(coursesApi, "list").mockResolvedValue({
      items: [mockCourse],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(teacherDataHelpers, "fetchAllTeacherAssignments").mockResolvedValue([]);
    vi.spyOn(lessonsApi, "list").mockImplementation(async (query) => {
      const fromMs = query?.from ? Date.parse(query.from) : 0;
      const toMs = query?.to ? Date.parse(query.to) : 0;
      const isRecentPastQuery = fromMs < Date.now() - 5 * 86_400_000 && toMs <= Date.now() + 2 * 86_400_000;
      if (isRecentPastQuery) {
        if ((query?.page ?? 1) === 1) {
          return {
            items: [olderLesson],
            page: 1,
            limit: 100,
            total: 101,
            totalPages: 2,
          };
        }
        return {
          items: [latestCompletedLesson],
          page: 2,
          limit: 100,
          total: 101,
          totalPages: 2,
        };
      }
      return {
        items: [upcomingLesson],
        page: 1,
        limit: 100,
        total: 1,
        totalPages: 1,
      };
    });
    vi.spyOn(lessonsApi, "getAttendance").mockImplementation(async (lessonId) =>
      makeAttendance(lessonId, latestCompletedLesson.title, []),
    );
    vi.spyOn(lessonsApi, "getCalendarFeed").mockResolvedValue({
      from: todayStart,
      to: todayEnd,
      events: [
        {
          id: "mock:week-01",
          kind: "MOCK_EXAM",
          startAt: todayStart,
          courseId: "crs-01",
          courseTitle: mockCourse.title,
          title: "IELTS Full Mock Test Week Detail",
          status: "scheduled",
          ctaHref: "/teacher/mock-exams",
          ctaLabel: "Mở đề thi thử",
        },
      ],
    });
    const cancelSpy = vi.spyOn(lessonsApi, "cancelLesson").mockRejectedValue(
      new ApiError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "RAW_BACKEND_FORBIDDEN_SHOULD_NOT_APPEAR",
      }),
    );

    renderWithQuery(<TeacherCalendarPage />);

    // Important #1: page-2 completed lesson is picked for Điểm danh buổi gần nhất
    const attendanceCard = screen.getByRole("region", { name: /Điểm danh buổi gần nhất/i });
    expect(
      await within(attendanceCard).findByText(/Buổi hoàn thành mới nhất trên trang 2/i),
    ).toBeInTheDocument();

    // Important #3: clicking Đề thi thử filter shows Đề thi thử trong tuần detail section
    const layerGroup = screen.getByRole("group", { name: /Lọc loại lịch hiển thị/i });
    fireEvent.click(within(layerGroup).getByRole("button", { name: /Đề thi thử/i }));
    const mockSection = await screen.findByRole("region", {
      name: /Đề thi thử trong tuần/i,
    });
    expect(within(mockSection).getByText(/IELTS Full Mock Test Week Detail/i)).toBeInTheDocument();
    expect(within(mockSection).getByRole("link", { name: /Mở đề thi thử/i })).toHaveAttribute(
      "href",
      "/teacher/mock-exams",
    );
    expect(
      screen.queryByRole("region", { name: /Danh sách buổi học trong tuần/i }),
    ).not.toBeInTheDocument();

    // Important #2: makeupTitle-only & invalid time range validate synchronously without calling API
    const nextCard = screen.getByRole("region", { name: /Buổi dạy tiếp theo/i });
    fireEvent.click(within(nextCard).getByRole("button", { name: /Báo nghỉ buổi này/i }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText(/Tiêu đề buổi học bù/i), {
      target: { value: "Chỉ nhập tiêu đề" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận báo nghỉ/i }));
    expect(
      await within(dialog).findByText(/Vui lòng nhập đầy đủ ngày học bù/i),
    ).toBeInTheDocument();
    expect(cancelSpy).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Ngày học bù/i), {
      target: { value: "2026-12-25" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Giờ bắt đầu học bù/i), {
      target: { value: "21:00" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Giờ kết thúc học bù/i), {
      target: { value: "19:30" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận báo nghỉ/i }));
    expect(
      await within(dialog).findByText(/Giờ kết thúc buổi học bù phải sau giờ bắt đầu/i),
    ).toBeInTheDocument();
    expect(cancelSpy).not.toHaveBeenCalled();

    // Fix time order and trigger ApiError -> must show getFriendlyErrorMessage, not raw message
    fireEvent.change(within(dialog).getByLabelText(/Giờ bắt đầu học bù/i), {
      target: { value: "19:30" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Giờ kết thúc học bù/i), {
      target: { value: "21:00" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận báo nghỉ/i }));
    expect(
      await within(dialog).findByText(CODE_MESSAGES_VI.FORBIDDEN!),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText(/RAW_BACKEND_FORBIDDEN_SHOULD_NOT_APPEAR/i),
    ).not.toBeInTheDocument();
  });
});
