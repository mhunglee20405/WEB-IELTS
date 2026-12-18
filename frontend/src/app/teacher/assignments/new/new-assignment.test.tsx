import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import TeacherNewAssignmentPage from "./page";
import TeacherEditCoursePage from "../../courses/[id]/page";
import {
  assignmentsApi,
  coursesApi,
  exercisesApi,
  systemApi,
  teacherExamTestsApi,
} from "@/lib/api/endpoints";
import type {
  Assignment,
  Course,
  ExamTestDetailAuthoring,
  ExamTestSummary,
} from "@/lib/api/types";

let mockCourseRouteId = "crs-01";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ id: mockCourseRouteId }),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    user: {
      id: "tch-01",
      fullName: "Teacher Test",
      email: "teacher@ielts.vn",
      roles: ["teacher"],
    },
  }),
}));

vi.mock("@/components/teacher/course-students-panel", () => ({
  CourseStudentsPanel: () => <div data-testid="course-students-panel" />,
}));

vi.mock("@/lib/api/endpoints", () => ({
  coursesApi: { list: vi.fn(), getById: vi.fn(), update: vi.fn() },
  exercisesApi: { list: vi.fn() },
  teacherExamTestsApi: { list: vi.fn(), getById: vi.fn() },
  assignmentsApi: { create: vi.fn() },
  systemApi: { getSettings: vi.fn() },
}));

const mockCourses = [
  { id: "crs-01", code: "IELTS-65", title: "IELTS 6.5 Intensive", status: "active" },
  { id: "crs-02", code: "IELTS-75", title: "IELTS 7.5 Master", status: "active" },
];

const mockExamTests = [
  {
    id: "test-v2-reading",
    title: "Cambridge 18 Reading Test 1",
    skill: "READING",
    status: "PUBLISHED",
    version: 1,
    allowedModes: ["FULL", "PART"],
    totalQuestions: 13,
    partCount: 1,
    parts: [
      {
        id: "part-01",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Urban Microclimates",
        questionCount: 13,
      },
    ],
  },
];

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TeacherNewAssignmentPage />
    </QueryClientProvider>,
  );
}

describe("TeacherNewAssignmentPage — IELTS v2 Scope & Payload Contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(coursesApi.list).mockResolvedValue({
      items: mockCourses as unknown as Course[],
      total: 1,
      totalPages: 1,
      page: 1,
      limit: 100,
    });
    vi.mocked(exercisesApi.list).mockResolvedValue({
      items: [],
      total: 0,
      totalPages: 0,
      page: 1,
      limit: 100,
    });
    vi.mocked(teacherExamTestsApi.list).mockResolvedValue({
      items: mockExamTests as unknown as ExamTestSummary[],
      total: 1,
      totalPages: 1,
      page: 1,
      limit: 100,
    });
    vi.mocked(teacherExamTestsApi.getById).mockResolvedValue(
      mockExamTests[0] as unknown as ExamTestDetailAuthoring,
    );
    vi.mocked(systemApi.getSettings).mockResolvedValue({
      timezone: "Asia/Ho_Chi_Minh",
      dailyOpenTimeHm: "06:00",
      dailyWindowHours: 24,
      passScorePercent: 70,
      maxExtensionsPerMonth: 3,
      overduePenaltyPoints: 1,
      oneOnOneMaxStudents: 1,
    });
  });

  it("renders correctly without 'undefined phần' when selecting an IELTS v2 test", async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Cambridge 18 Reading Test 1/i)).toBeInTheDocument();
    });

    const exSelect = screen.getByLabelText(/Chọn đề đã xuất bản/i);
    fireEvent.change(exSelect, { target: { value: "test-v2-reading" } });

    await waitFor(() => {
      expect(
        screen.getByText(/Cấu hình phạm vi đề thi IELTS v2 \(READING\)/i),
      ).toBeInTheDocument();
    });

    // Verify no 'undefined phần'
    expect(screen.queryByText(/undefined phần/i)).toBeNull();
    // Verify badge shows '1 phần · 13 câu'
    expect(screen.getByText(/1 phần · 13 câu/i)).toBeInTheDocument();
    // Verify summary shows 'toàn bộ 1 phần (13 câu)'
    expect(screen.getByText(/toàn bộ 1 phần \(13 câu\)/i)).toBeInTheDocument();
  });

  it("allows selecting a specific PART and submits clean payload to assignmentsApi.create", async () => {
    vi.mocked(assignmentsApi.create).mockResolvedValue({
      id: "asg-new-01",
    } as unknown as Assignment);

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/IELTS-65 — IELTS 6.5 Intensive/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText(/IELTS-65 — IELTS 6.5 Intensive/i));
    fireEvent.change(screen.getByLabelText(/Chọn đề đã xuất bản/i), {
      target: { value: "test-v2-reading" },
    });

    await waitFor(() => {
      expect(screen.getByLabelText("1 Part cụ thể")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText("1 Part cụ thể"));

    await waitFor(() => {
      expect(screen.getByLabelText(/Chọn Passage bắt buộc/i)).toBeInTheDocument();
    });

    const partSelect = screen.getByLabelText(/Chọn Passage bắt buộc/i);
    expect(partSelect).toBeInTheDocument();
    expect(screen.getByText(/Passage 1: Urban Microclimates \(13 câu\)/i)).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: /Xác nhận giao bài/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(assignmentsApi.create).toHaveBeenCalled();
    });

    const payload = vi.mocked(assignmentsApi.create).mock.calls[0]?.[0];
    expect(payload).toBeDefined();
    expect(payload?.courseId).toBe("crs-01");
    expect(payload?.exerciseId).toBe("test-v2-reading");
    expect(payload?.requiredScope).toBe("PART");
    expect(payload?.requiredPartId).toBe("part-01");
  });

  it("allows selecting multiple courses at once and dispatches assignmentsApi.create for each course", async () => {
    vi.mocked(assignmentsApi.create)
      .mockResolvedValueOnce({ id: "asg-multi-01" } as unknown as Assignment)
      .mockResolvedValueOnce({ id: "asg-multi-02" } as unknown as Assignment);

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/IELTS-75 — IELTS 7.5 Master/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Chọn tất cả/i }));
    fireEvent.change(screen.getByLabelText(/Chọn đề đã xuất bản/i), {
      target: { value: "test-v2-reading" },
    });

    const submitBtn = screen.getByRole("button", { name: /Xác nhận giao bài cho 2 lớp/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(assignmentsApi.create).toHaveBeenCalledTimes(2);
    });

    const calledCourseIds = vi
      .mocked(assignmentsApi.create)
      .mock.calls.map((c) => c[0]?.courseId);
    expect(calledCourseIds).toEqual(["crs-01", "crs-02"]);
  });

  it("lists upcoming ('Sắp mở') courses alongside active courses (excluding pending/archived) and allows scheduling homework before course startDate", async () => {
    const allTeacherCourses = [
      { id: "crs-01", code: "IELTS-65", title: "IELTS 6.5 Intensive", status: "active" },
      {
        id: "crs-upcoming-01",
        code: "IELTS-UP-01",
        title: "Lớp IELTS Sắp Mở",
        status: "upcoming",
        startDate: "2027-02-15T00:00:00.000Z",
        studentCount: 8,
      },
      {
        id: "crs-pending-01",
        code: "IELTS-PEND",
        title: "Lớp Chờ Duyệt",
        status: "pending_approval",
      },
      {
        id: "crs-arch-01",
        code: "IELTS-ARCH",
        title: "Lớp Lưu Trữ",
        status: "archived",
      },
    ];

    // Simulate real Backend/Mock behavior where ?status=active filters out upcoming courses
    vi.mocked(coursesApi.list).mockImplementation(async (query) => {
      const items = query?.status
        ? allTeacherCourses.filter((c) => c.status === query.status)
        : allTeacherCourses.filter((c) => c.status !== "archived");
      return {
        items: items as unknown as Course[],
        total: items.length,
        totalPages: 1,
        page: 1,
        limit: 100,
      };
    });
    vi.mocked(assignmentsApi.create).mockResolvedValue({
      id: "asg-preopen-01",
      status: "scheduled",
    } as unknown as Assignment);

    renderPage();

    // Upcoming course MUST appear with "Sắp mở" badge & opening date, while pending/archived are excluded
    expect(await screen.findByText(/IELTS-UP-01 — Lớp IELTS Sắp Mở/i)).toBeInTheDocument();
    expect(screen.getByText("Sắp mở")).toBeInTheDocument();
    expect(screen.getByText(/Khai giảng 15\/02\/2027/i)).toBeInTheDocument();
    expect(screen.queryByText(/IELTS-PEND/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/IELTS-ARCH/i)).not.toBeInTheDocument();

    // Select upcoming course and schedule assignment on 2027-02-10 (5 days BEFORE course startDate 2027-02-15)
    fireEvent.click(screen.getByLabelText(/IELTS-UP-01 — Lớp IELTS Sắp Mở/i));
    fireEvent.change(screen.getByLabelText(/Chọn đề đã xuất bản/i), {
      target: { value: "test-v2-reading" },
    });
    fireEvent.change(screen.getByLabelText(/Ngày giao bài/i), {
      target: { value: "2027-02-10" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận giao bài/i }));

    await waitFor(() => {
      expect(assignmentsApi.create).toHaveBeenCalledTimes(1);
    });

    const payload = vi.mocked(assignmentsApi.create).mock.calls[0]?.[0];
    expect(payload?.courseId).toBe("crs-upcoming-01");
    expect(payload?.assignedDate).toBe("2027-02-10");
  });

  it("pre-selects an upcoming course automatically when opened with ?courseId=crs-upcoming-01", async () => {
    window.history.pushState({}, "", "/teacher/assignments/new?courseId=crs-upcoming-01");
    try {
      vi.mocked(coursesApi.list).mockResolvedValue({
        items: [
          {
            id: "crs-upcoming-01",
            code: "IELTS-UP-01",
            title: "Lớp IELTS Sắp Mở",
            status: "upcoming",
            startDate: "2027-02-15T00:00:00.000Z",
          },
        ] as unknown as Course[],
        total: 1,
        totalPages: 1,
        page: 1,
        limit: 100,
      });

      renderPage();

      const checkbox = (await screen.findByLabelText(
        /IELTS-UP-01 — Lớp IELTS Sắp Mở/i,
      )) as HTMLInputElement;
      expect(checkbox.checked).toBe(true);
    } finally {
      window.history.pushState({}, "", "/");
    }
  });

  it("M-02 & L-01: paginates >100 courses across active/upcoming enum queries, deduplicates & filters invalid statuses, preselects courseId on page 3, and renders Giao bài tập link on active/upcoming course detail page only", async () => {
    // Build 135 courses across pages (limit=100 -> 2 active pages + 1 upcoming page), interleaved with invalid/archived/pending & duplicate IDs
    const activeCourses: Array<Record<string, unknown>> = Array.from({ length: 105 }, (_, i) => ({
      id: `crs-act-${i + 1}`,
      code: `ACT-${i + 1}`,
      title: `Active Class ${i + 1}`,
      status: "active",
    }));
    const upcomingCourses: Array<Record<string, unknown>> = Array.from({ length: 25 }, (_, i) => ({
      id: `crs-up-${i + 1}`,
      code: `UP-${i + 1}`,
      title: `Upcoming Class ${i + 1}`,
      status: "upcoming",
      startDate: "2027-04-01T00:00:00.000Z",
    }));
    const nonAssignable: Array<Record<string, unknown>> = [
      { id: "crs-pend-x", code: "PEND-X", title: "Pending X", status: "pending_approval" },
      { id: "crs-comp-x", code: "COMP-X", title: "Completed X", status: "completed" },
      { id: "crs-arch-x", code: "ARCH-X", title: "Archived X", status: "archived" },
      { id: "crs-nostatus-x", code: "NOSTAT-X", title: "Missing Status X" },
      // Duplicate ID also appearing in upcoming query (e.g. midnight boundary)
      { id: "crs-act-1", code: "ACT-1", title: "Active Class 1", status: "active" },
    ];
    const fullPool = [...activeCourses, ...upcomingCourses, ...nonAssignable];

    const seenQueries: Array<{ status?: string; page?: number; limit?: number }> = [];
    vi.mocked(coursesApi.list).mockImplementation(async (query) => {
      seenQueries.push({ status: query?.status, page: query?.page, limit: query?.limit });
      // Strictly reject invalid multi-enum strings like "active,upcoming" or limit > 100 just like Backend DTO!
      if (query?.status && query.status !== "active" && query.status !== "upcoming") {
        throw new Error(`Invalid status enum: ${query.status}`);
      }
      if ((query?.limit ?? 20) > 100) {
        throw new Error(`Limit exceeds Backend @Max(100): ${query?.limit}`);
      }
      const filtered = query?.status
        ? fullPool.filter((c) => c.status === query.status)
        : fullPool;
      const page = query?.page ?? 1;
      const limit = query?.limit ?? 100;
      const slice = filtered.slice((page - 1) * limit, page * limit);
      return {
        items: slice as unknown as Course[],
        total: filtered.length,
        totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
        page,
        limit,
      };
    });

    // Preselect course crs-act-105 (which sits on Page 2 of active courses!)
    window.history.pushState({}, "", "/teacher/assignments/new?courseId=crs-act-105");
    try {
      const pageView = renderPage();

      // Wait for page 2 course ACT-105 and upcoming course UP-25 to both render (total 105 + 25 = 130 deduplicated assignable courses!)
      const page2Checkbox = (await screen.findByLabelText(
        /ACT-105 — Active Class 105/i,
      )) as HTMLInputElement;
      expect(page2Checkbox.checked).toBe(true);
      expect(screen.getByLabelText(/UP-25 — Upcoming Class 25/i)).toBeInTheDocument();
      expect(screen.queryByText(/PEND-X/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/COMP-X/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/ARCH-X/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/NOSTAT-X/i)).not.toBeInTheDocument();
      expect(seenQueries.every((q) => (q.limit ?? 100) <= 100)).toBe(true);

      // Select all selects all 130 valid deduplicated courses
      fireEvent.click(screen.getByRole("button", { name: /Chọn tất cả/i }));
      expect(screen.getByRole("button", { name: /Bỏ chọn tất cả/i })).toBeInTheDocument();
      pageView.unmount();
    } finally {
      window.history.pushState({}, "", "/");
    }

    // Invalid / archived courseId in URL is stripped safely and cannot be submitted
    window.history.pushState({}, "", "/teacher/assignments/new?courseId=crs-arch-x");
    try {
      const invalidPreselectView = renderPage();
      await screen.findByLabelText(/ACT-105 — Active Class 105/i);
      fireEvent.change(screen.getByLabelText(/Chọn đề đã xuất bản/i), {
        target: { value: "test-v2-reading" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Xác nhận giao bài/i }));
      expect(await screen.findByText(/Vui lòng chọn ít nhất 1 khóa học/i)).toBeInTheDocument();
      expect(assignmentsApi.create).not.toHaveBeenCalled();
      invalidPreselectView.unmount();
    } finally {
      window.history.pushState({}, "", "/");
    }

    // L-01: TeacherEditCoursePage shows "Giao bài tập" link for active & upcoming, hides for non-assignable statuses
    for (const status of ["active", "upcoming"] as const) {
      mockCourseRouteId = encodeURIComponent(`crs/${status} 01`);
      vi.mocked(coursesApi.getById).mockResolvedValueOnce({
        id: `crs/${status} 01`,
        code: "IELTS-L01",
        title: `Course ${status}`,
        status,
        courseType: "group",
        startBand: 5.5,
        targetBand: 6.5,
        timezone: "Asia/Ho_Chi_Minh",
        weeklySchedule: [],
      } as unknown as Course);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = render(
        <QueryClientProvider client={queryClient}>
          <TeacherEditCoursePage />
        </QueryClientProvider>,
      );
      const assignLink = await screen.findByRole("link", { name: /Giao bài tập/i });
      expect(assignLink).toHaveAttribute(
        "href",
        `/teacher/assignments/new?courseId=${encodeURIComponent(`crs/${status} 01`)}`,
      );
      view.unmount();
    }

    for (const status of ["pending_approval", "completed", "archived"] as const) {
      mockCourseRouteId = `crs-${status}`;
      vi.mocked(coursesApi.getById).mockResolvedValueOnce({
        id: `crs-${status}`,
        code: "IELTS-NO",
        title: `Course ${status}`,
        status,
        courseType: "group",
        startBand: 5.5,
        targetBand: 6.5,
        timezone: "Asia/Ho_Chi_Minh",
        weeklySchedule: [],
      } as unknown as Course);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = render(
        <QueryClientProvider client={queryClient}>
          <TeacherEditCoursePage />
        </QueryClientProvider>,
      );
      await screen.findByText(/Thông tin & lịch dạy khóa học/i);
      expect(screen.queryByRole("link", { name: /Giao bài tập/i })).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
