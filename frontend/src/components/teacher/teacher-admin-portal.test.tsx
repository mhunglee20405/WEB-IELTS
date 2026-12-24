import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminAuditPage from "@/app/admin/audit/page";
import AdminCoursesPage from "@/app/admin/courses/page";
import AdminSettingsPage from "@/app/admin/settings/page";
import AdminUsersPage from "@/app/admin/users/page";
import TeacherAssignmentResultsPage from "@/app/teacher/assignments/[id]/results/page";
import TeacherNewAssignmentPage from "@/app/teacher/assignments/new/page";
import TeacherCalendarPage from "@/app/teacher/calendar/page";
import TeacherCourseStudentsPage from "@/app/teacher/courses/[id]/students/page";
import TeacherNewCoursePage from "@/app/teacher/courses/new/page";
import TeacherDashboardPage from "@/app/teacher/dashboard/page";
import TeacherEditExercisePage from "@/app/teacher/exercises/[id]/edit/page";
import TeacherNewExercisePage from "@/app/teacher/exercises/new/page";
import {
  normalizeBackendQuestionTypeToUi,
  normalizeUiQuestionTypeToBackend,
} from "./exercise-authoring-form";
import TeacherExtensionsPage from "@/app/teacher/extensions/page";
import TeacherNotificationsPage from "@/app/teacher/notifications/page";
import TeacherTranslationsPage from "@/app/teacher/translations/page";
import { getPortalNavItems } from "@/lib/auth/roles";
import {
  coursesApi,
  exercisesApi,
  extensionsApi,
  mediaApi,
  notificationsApi,
  penaltiesApi,
  studentAssignmentsApi,
  systemApi,
  usersApi,
} from "@/lib/api/endpoints";
import { resetMockStore } from "@/lib/api/mocks/router";

let mockRouteParams: Record<string, string> = { id: "crs-02" };
const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => mockRouteParams,
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    refresh: mockRefresh,
  }),
  usePathname: () => "/teacher/dashboard",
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
    user: {
      id: "tch-01",
      email: "teacher@ielts.vn",
      fullName: "Lê Mạnh Hùng",
      roles: ["teacher" as const, "admin" as const],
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

describe("Phase 5 Teacher & Admin Portals", () => {
  beforeEach(() => {
    resetMockStore();
    mockRouteParams = { id: "crs-02" };
    mockPush.mockReset();
    mockRefresh.mockReset();
  });

  it("renders /teacher/dashboard with KPI counters, notification link, and upcoming lessons while exposing /teacher/extensions in teacher nav", async () => {
    expect(
      getPortalNavItems("teacher").some((item) => item.href === "/teacher/extensions"),
    ).toBe(true);

    renderWithQuery(<TeacherDashboardPage />);

    expect(
      screen.getByRole("heading", { name: /Tổng quan Giảng viên/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Khóa học hoạt động/i)).toBeInTheDocument();
    expect(screen.getByText(/Thông báo chưa đọc/i)).toBeInTheDocument();
    expect(screen.queryByText(/Gia hạn chờ duyệt/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bài dịch chờ chấm/i)).not.toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        name: /Chiến lược True \/ False \/ Not Given nâng cao/i,
      }),
    ).toBeInTheDocument();
  });

  it("validates startBand <= targetBand on /teacher/courses/new and enforces 1:1 limit on /teacher/courses/[id]/students", async () => {
    const createSpy = vi.spyOn(coursesApi, "create");
    const { unmount } = renderWithQuery(<TeacherNewCoursePage />);

    fireEvent.change(screen.getByLabelText(/Mã khóa học/i), {
      target: { value: "IELTS-BAND-CHECK" },
    });
    fireEvent.change(screen.getByLabelText(/Tên khóa học/i), {
      target: { value: "Khóa test band" },
    });
    fireEvent.change(screen.getByLabelText(/Band xuất phát/i), {
      target: { value: "7.5" },
    });
    fireEvent.change(screen.getByLabelText(/Band mục tiêu/i), {
      target: { value: "6.0" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Tạo khóa học$/i }));

    expect(
      await screen.findByText(/Band mục tiêu phải lớn hơn hoặc bằng band xuất phát/i),
    ).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
    createSpy.mockRestore();
    unmount();

    mockRouteParams = { id: "crs-02" };
    renderWithQuery(<TeacherCourseStudentsPage />);

    expect(
      await screen.findByText(/Khóa học 1:1 đã đủ 1 học viên đang theo học/i),
    ).toBeInTheDocument();

    expect(screen.getByLabelText(/Chọn học viên cần ghi danh/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: /Thêm vào lớp/i })).toBeDisabled();
  });

  it("does not allow enrollment until a pending course is approved", async () => {
    const course = await coursesApi.getById("crs-01");
    mockRouteParams = { id: course.id };
    vi.spyOn(coursesApi, "getById").mockResolvedValueOnce({ ...course, status: "pending_approval" });
    const add = vi.spyOn(coursesApi, "addStudent");
    try {
      renderWithQuery(<TeacherCourseStudentsPage />);
      expect(await screen.findByText(/Lớp đang chờ duyệt/)).toBeVisible();
      expect(screen.getByRole("button", { name: /Thêm vào lớp/i })).toBeDisabled();
      expect(add).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("validates start < end time and HTTPS Meet URL in /teacher/calendar lesson modal", async () => {
    renderWithQuery(<TeacherCalendarPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Lên lịch buổi học/i }));

    const titleInput = await screen.findByLabelText(/Tiêu đề buổi học/i);
    fireEvent.change(titleInput, { target: { value: "Chữa đề Listening Section 3" } });
    fireEvent.change(screen.getByLabelText(/Giờ bắt đầu/i), { target: { value: "20:00" } });
    fireEvent.change(screen.getByLabelText(/Giờ kết thúc/i), { target: { value: "19:00" } });
    fireEvent.change(screen.getByLabelText(/Liên kết Google Meet/i), {
      target: { value: "http://insecure.example.com" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Tạo buổi học/i }));

    expect(
      await screen.findByText(/Giờ kết thúc phải sau giờ bắt đầu/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Liên kết Google Meet phải sử dụng giao thức HTTPS hợp lệ/i),
    ).toBeInTheDocument();
  });

  it("validates audio MIME in /teacher/exercises/new and enforces published immutability -> new version in /edit", async () => {
    const initSpy = vi.spyOn(mediaApi, "initAudioUpload");
    const completeSpy = vi.spyOn(mediaApi, "completeAudioUpload");
    const versionSpy = vi.spyOn(exercisesApi, "createVersion");

    const { unmount } = renderWithQuery(<TeacherNewExercisePage />);

    fireEvent.change(screen.getByLabelText(/Kỹ năng/i), {
      target: { value: "listening" },
    });

    const fileInput = document.querySelector("#audio-upload") as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const badFile = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Định dạng âm thanh chưa được hỗ trợ/i,
    );
    expect(initSpy).not.toHaveBeenCalled();

    const goodFile = new File(["audio-bytes"], "part1.mp3", { type: "audio/mpeg" });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    expect(await screen.findByText(/Đã tải lên thành công/i)).toBeInTheDocument();
    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(completeSpy).toHaveBeenCalledTimes(1);
    unmount();

    mockRouteParams = { id: "ex-read-01" };
    renderWithQuery(<TeacherEditExercisePage />);

    expect(
      await screen.findByText(/Đề đã xuất bản được khóa bảo toàn lịch sử chấm điểm/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Tiêu đề bài tập/i)).toHaveAttribute("readonly");

    fireEvent.click(screen.getByRole("button", { name: /Tạo phiên bản nháp mới/i }));
    await waitFor(() => {
      expect(versionSpy).toHaveBeenCalledWith("ex-read-01");
      expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/\/teacher\/exercises\/ex-read-01-v2\/edit/));
    });

    initSpy.mockRestore();
    completeSpy.mockRestore();
    versionSpy.mockRestore();
  });

  it("creates assignment with VN daily window, displays results, decides extensions, and reviews translations", async () => {
    const decideSpy = vi.spyOn(extensionsApi, "decide");
    const reviewSpy = vi.spyOn(studentAssignmentsApi, "reviewTranslation");

    const { unmount: unmountNew } = renderWithQuery(<TeacherNewAssignmentPage />);
    expect(await screen.findByText(/Khung mở\/đóng bài tự động theo giờ Việt Nam/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    fireEvent.change(screen.getByLabelText(/Chọn đề đã xuất bản/i), { target: { value: "ex-read-01" } });
    fireEvent.change(screen.getByLabelText(/Tiêu đề bài giao cho học viên/i), {
      target: { value: "Reading Bài Tập Mới K12" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận giao bài/i }));
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/\/teacher\/assignments\/asg-/));
    });
    unmountNew();

    mockRouteParams = { id: "asg-01" };
    const { unmount: unmountRes } = renderWithQuery(<TeacherAssignmentResultsPage />);
    expect(await screen.findByText("Khổng Phú Cường")).toBeInTheDocument();
    expect(screen.getByText("Trần Đức Minh")).toBeInTheDocument();
    unmountRes();

    const { unmount: unmountExt } = renderWithQuery(<TeacherExtensionsPage />);
    expect(await screen.findByText("Khổng Phú Cường")).toBeInTheDocument();
    expect(
      screen.getByText(/Hệ thống tự động duyệt \(1\/3 lượt trong tháng\)/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Phê duyệt/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Từ chối/i })).not.toBeInTheDocument();
    expect(decideSpy).not.toHaveBeenCalled();
    unmountExt();

    renderWithQuery(<TeacherTranslationsPage />);
    expect(await screen.findByText(/Các thành phố trên khắp châu Á/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Nhận xét sửa lỗi/i), {
      target: { value: "Bản dịch mạch lạc, đúng thuật ngữ 'thoát hơi nước'." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi kết quả chấm dịch/i }));
    expect(await screen.findByText(/Đã chấm Đạt cho bản dịch/i)).toBeInTheDocument();
    expect(reviewSpy).toHaveBeenCalledWith("tr-06", {
      decision: "approved",
      feedback: "Bản dịch mạch lạc, đúng thuật ngữ 'thoát hơi nước'.",
    });

    decideSpy.mockRestore();
    reviewSpy.mockRestore();
  });

  it("supports Admin users creation, courses oversight, audited penalty reversal, and health settings", async () => {
    const createUserSpy = vi.spyOn(usersApi, "create");
    const reverseSpy = vi.spyOn(penaltiesApi, "reverse");

    const { unmount: unmountUsers } = renderWithQuery(<AdminUsersPage />);
    expect(await screen.findByText("Lê Mạnh Hùng")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Tạo tài khoản mới/i }));
    fireEvent.change(await screen.findByLabelText(/Họ và tên/i), {
      target: { value: "Đỗ Gia Bảo" },
    });
    fireEvent.change(screen.getByLabelText(/Email đăng nhập/i), {
      target: { value: "baodo@ielts.vn" },
    });
    fireEvent.change(screen.getByLabelText(/Mật khẩu ban đầu/i), {
      target: { value: "Secret123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Tạo tài khoản$/i }));
    expect(await screen.findByText(/Đã tạo tài khoản "Đỗ Gia Bảo"/i)).toBeInTheDocument();
    expect(createUserSpy).toHaveBeenCalledTimes(1);
    unmountUsers();

    const { unmount: unmountCourses } = renderWithQuery(<AdminCoursesPage />);
    expect(await screen.findByText(/IELTS Academic 6\.5 — Khóa K12/i)).toBeInTheDocument();
    unmountCourses();

    const { unmount: unmountAudit } = renderWithQuery(<AdminAuditPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Hoàn tác phạt/i }));
    fireEvent.change(await screen.findByLabelText(/Lý do hoàn tác bắt buộc/i), {
      target: { value: "Ngắn" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận hoàn tác phạt/i }));
    expect(await screen.findByText(/tối thiểu 10 ký tự/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Lý do hoàn tác bắt buộc/i), {
      target: { value: "Xác nhận sự cố mất điện diện rộng tại khu vực học viên." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận hoàn tác phạt/i }));
    expect(await screen.findByText(/Đã hoàn tác điểm phạt/i)).toBeInTheDocument();
    expect(reverseSpy).toHaveBeenCalledWith("pen-01", {
      reason: "Xác nhận sự cố mất điện diện rộng tại khu vực học viên.",
    });
    unmountAudit();

    renderWithQuery(<AdminSettingsPage />);
    expect(await screen.findByText(/Hoạt động \(OK\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Sẵn sàng \(READY\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Từ 70% trở lên/i)).toBeInTheDocument();

    createUserSpy.mockRestore();
    reverseSpy.mockRestore();
  });

  it("maps frontend UI question types to backend snake_case enums and back", () => {
    expect(normalizeUiQuestionTypeToBackend("mcq")).toBe("multiple_choice");
    expect(normalizeUiQuestionTypeToBackend("tfng")).toBe("true_false_not_given");
    expect(normalizeUiQuestionTypeToBackend("ynng")).toBe("yes_no_not_given");
    expect(normalizeUiQuestionTypeToBackend("matching")).toBe("matching");
    expect(normalizeUiQuestionTypeToBackend("fill_blank")).toBe("fill_blank");
    expect(normalizeUiQuestionTypeToBackend("short_answer")).toBe("short_answer");

    expect(normalizeBackendQuestionTypeToUi("multiple_choice")).toBe("mcq");
    expect(normalizeBackendQuestionTypeToUi("true_false_not_given")).toBe("tfng");
    expect(normalizeBackendQuestionTypeToUi("yes_no_not_given")).toBe("ynng");
    expect(normalizeBackendQuestionTypeToUi("matching")).toBe("matching");
    expect(normalizeBackendQuestionTypeToUi("fill_blank")).toBe("fill_blank");
    expect(normalizeBackendQuestionTypeToUi("short_answer")).toBe("short_answer");
  });

  it("renders TeacherNotificationsPage with extension notifications, marks as read, and strips cross-portal/external targetUrls", async () => {
    const listSpy = vi.spyOn(notificationsApi, "list").mockResolvedValueOnce({
      items: [
        {
          id: "tn-1",
          type: "extension_reviewed",
          title: "Học viên tự gia hạn bài tập (2/3 lượt tháng)",
          message:
            'Khổng Phú Cường đã gia hạn bài "Reading Urban Microclimates". Lý do: "Em bị cảm sốt"',
          read: false,
          targetUrl: "/teacher/assignments/asg-01/results",
          createdAt: "2026-12-04T07:00:00.000Z",
        },
        {
          id: "tn-2",
          type: "other",
          title: "Thông báo có link ngoài cổng",
          message: "Link không thuộc cổng giảng viên sẽ bị lọc bỏ.",
          read: false,
          targetUrl: "/admin/users",
          createdAt: "2026-12-04T06:00:00.000Z",
        },
      ],
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
    const markReadSpy = vi.spyOn(notificationsApi, "markAsRead").mockResolvedValueOnce({
      id: "tn-1",
      type: "extension_reviewed",
      title: "Học viên tự gia hạn bài tập (2/3 lượt tháng)",
      message: "Đã đọc",
      read: true,
      createdAt: "2026-12-04T07:00:00.000Z",
    });

    renderWithQuery(<TeacherNotificationsPage />);

    expect(
      await screen.findByRole("heading", {
        name: /Học viên tự gia hạn bài tập \(2\/3 lượt tháng\)/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Khổng Phú Cường đã gia hạn bài/i)).toBeInTheDocument();

    const detailLinks = screen.getAllByRole("link", { name: /Xem chi tiết/i });
    expect(detailLinks).toHaveLength(1);
    expect(detailLinks[0]).toHaveAttribute("href", "/teacher/assignments/asg-01/results");

    fireEvent.click(
      screen.getByRole("button", {
        name: /Đánh dấu đã đọc: Học viên tự gia hạn bài tập/i,
      }),
    );
    await waitFor(() => {
      expect(markReadSpy).toHaveBeenCalledWith("tn-1");
    });

    listSpy.mockRestore();
    markReadSpy.mockRestore();
  });

  it("allows Teacher to create a pending_approval course with weekly schedule and Admin to approve it in 1 click", async () => {
    const createCourseSpy = vi.spyOn(coursesApi, "create");
    const approveCourseSpy = vi.spyOn(coursesApi, "approve");

    const { unmount: unmountTeacherCreate } = renderWithQuery(<TeacherNewCoursePage />);
    expect(await screen.findByText("Lê Mạnh Hùng")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Mã khóa học/i), {
      target: { value: "IELTS-PEND-K18" },
    });
    fireEvent.change(screen.getByLabelText(/Tên khóa học/i), {
      target: { value: "Lớp IELTS 6.5 Chờ Duyệt K18" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Thêm buổi dạy trong tuần/i }));
    fireEvent.click(screen.getByRole("button", { name: /Tạo khóa học/i }));

    await waitFor(() => {
      expect(createCourseSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "IELTS-PEND-K18",
          status: "pending_approval",
          teacherId: "tch-01",
          weeklySchedule: expect.arrayContaining([
            expect.objectContaining({
              startTimeHm: "19:30",
              endTimeHm: "21:00",
            }),
          ]),
        }),
      );
    });
    unmountTeacherCreate();

    renderWithQuery(<AdminCoursesPage />);
    expect(await screen.findByText("Lớp IELTS 6.5 Chờ Duyệt K18")).toBeInTheDocument();
    expect(screen.getAllByText(/Chờ quản trị phê duyệt/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: /Phê duyệt khóa IELTS-PEND-K18/i }));
    expect(await screen.findByText(/Đã phê duyệt khóa học/i)).toBeInTheDocument();
    expect(approveCourseSpy).toHaveBeenCalledTimes(1);

    createCourseSpy.mockRestore();
    approveCourseSpy.mockRestore();
  });

  it("allows Admin to edit and save the 4 core academic policy settings on /admin/settings", async () => {
    renderWithQuery(<AdminSettingsPage />);

    expect(await screen.findByLabelText(/Giờ mở bài hằng ngày/i)).toHaveValue("06:00");
    expect(screen.getByLabelText(/Thời lượng làm bài \(giờ\)/i)).toHaveValue(24);
    expect(screen.getByLabelText(/Ngưỡng qua bài & mở đáp án \(%\)/i)).toHaveValue(70);
    expect(screen.getByLabelText(/Hạn mức xin gia hạn \(lượt\/tháng\)/i)).toHaveValue(3);
    expect(screen.getByLabelText(/Điểm phạt quá hạn/i)).toHaveValue(1);

    // Read-only invariants remain displayed
    expect(screen.getByText(/Asia\/Ho_Chi_Minh \(GMT\+7\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Tối đa 1 học viên hoạt động/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Giờ mở bài hằng ngày/i), {
      target: { value: "08:00" },
    });
    fireEvent.change(screen.getByLabelText(/Ngưỡng qua bài & mở đáp án \(%\)/i), {
      target: { value: "80" },
    });
    fireEvent.change(screen.getByLabelText(/Hạn mức xin gia hạn \(lượt\/tháng\)/i), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText(/Điểm phạt quá hạn/i), {
      target: { value: "2" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Lưu quy chế học vụ/i }));

    expect(
      await screen.findByText(/Đã lưu cấu hình quy chế học vụ thành công/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Từ 80% trở lên/i)).toBeInTheDocument();

    const persisted = await (systemApi as unknown as { getSettings: () => Promise<Record<string, unknown>> }).getSettings();
    expect(persisted).toMatchObject({
      dailyOpenTimeHm: "08:00",
      passScorePercent: 80,
      maxExtensionsPerMonth: 5,
      overduePenaltyPoints: 2,
    });
  });
});
