import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentExtensionsPage from "@/app/student/extensions/page";
import TeacherExtensionsPage from "@/app/teacher/extensions/page";
import { assignmentsApi, authApi, extensionsApi, systemApi } from "@/lib/api/endpoints";
import type { ExtendableDayOption, ExtensionRequestItem } from "@/lib/api/types";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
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

const FIXED_NOW_ISO = "2026-12-19T08:00:00.000Z";

const mockExtendableDays: ExtendableDayOption[] = [
  {
    dateVn: "2026-12-19",
    homeworkItems: [
      {
        studentAssignmentId: "sa-1",
        assignmentId: "asg-1",
        courseId: "crs-01",
        courseTitle: "IELTS Academic 6.5 — K12",
        title: "Reading Heat Island Mitigation",
        effectiveDeadlineAt: "2026-12-19T23:00:00.000Z", // 06:00 20/12/2026 VN
      },
    ],
    dailyGoalItems: [
      {
        dailyGoalId: "dg-1",
        courseId: "crs-01",
        courseTitle: "IELTS Academic 6.5 — K12",
        title: "Nghe chép 10 câu Section 1",
        type: "DICTATION",
      },
    ],
  },
];

describe("RISE 4.0 Screen 9 (XinGiaHan Parallel Flow) & Teacher Batch Review", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(FIXED_NOW_ISO));
    vi.restoreAllMocks();
    vi.spyOn(assignmentsApi, "listAllMine").mockResolvedValue({ items: [] });
    vi.spyOn(authApi, "getStudentProfile").mockResolvedValue({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      enrolledCoursesCount: 1,
      activePenaltiesCount: 0,
      extensionsUsedThisMonth: 1,
      maxExtensionsPerMonth: 3,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders 3-step Xin gia hạn cả ngày, previews old -> new deadlines, and submits auto-approved quota when remaining > 0", async () => {
    vi.spyOn(extensionsApi, "getQuota").mockResolvedValue({
      month: "2026-12",
      used: 1,
      limit: 3,
      remaining: 2,
    });
    vi.spyOn(extensionsApi, "getExtendableDays").mockResolvedValue(mockExtendableDays);
    vi.spyOn(extensionsApi, "listMine").mockResolvedValue({
      items: [
        {
          id: "ext-auto-1",
          batchGroupId: "batch-prev",
          targetDateVn: "2026-12-12",
          approvalMode: "AUTO_QUOTA",
          assignmentTitle: "Reading Past Passage",
          courseTitle: "IELTS Academic 6.5 — K12",
          studentId: "stu-01",
          reason: "Em bận thi học kỳ",
          currentDueAt: "2026-12-12T23:00:00.000Z",
          requestedDueAt: "2026-12-14T23:00:00.000Z",
          grantedDueAt: "2026-12-14T23:00:00.000Z",
          status: "approved",
          createdAt: "2026-12-12T05:00:00.000Z",
        },
      ],
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    const fullDaySpy = vi.spyOn(extensionsApi, "requestFullDay").mockResolvedValue({
      approvalMode: "AUTO_QUOTA",
      status: "approved",
      batchGroupId: "batch-new-1",
      updatedAssignmentsCount: 1,
      waivedDailyGoalsCount: 1,
      remainingAutoQuota: 1,
    });

    renderWithQuery(<StudentExtensionsPage />);

    // Quota card
    expect(await screen.findByText(/2 lượt còn lại · tháng 12/i)).toBeInTheDocument();
    expect(screen.getByText(/Đã dùng 1\/3 · lượt mới từ 01\/01\/2027/i)).toBeInTheDocument();

    // Auto-quota notice & CTA
    expect(screen.getByText(/Hệ thống duyệt ngay khi còn lượt\./i)).toBeInTheDocument();
    expect(screen.getByText(/Reading Heat Island Mitigation/i)).toBeInTheDocument();
    expect(screen.getByText(/Nghe chép 10 câu Section 1/i)).toBeInTheDocument();

    // Click +3 ngày -> verify live old -> new deadline preview (20/12/2026 -> 23/12/2026)
    fireEvent.click(screen.getByRole("button", { name: /\+3 ngày/i }));
    expect(screen.getByText(/20\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/23\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/Miễn trừ ngày này/i)).toBeInTheDocument();

    // Submit with optional blank reason
    fireEvent.click(screen.getByRole("button", { name: /Gửi yêu cầu · dùng 1 lượt/i }));

    await waitFor(() => {
      expect(fullDaySpy).toHaveBeenCalledWith({
        dateVn: "2026-12-19",
        extendDays: 3,
        reason: undefined,
        requestManualReview: false,
      });
    });

    // History monthly header & badge
    expect(screen.getByText("Tháng 12/2026 · 1 lần")).toBeInTheDocument();
    expect(screen.getByText("Tự duyệt")).toBeInTheDocument();
  });

  it("switches to Gửi giảng viên xét duyệt (requestManualReview: true) requiring reason when 0/3 auto-quotas remain", async () => {
    vi.spyOn(extensionsApi, "getQuota").mockResolvedValue({
      month: "2026-12",
      used: 3,
      limit: 3,
      remaining: 0,
    });
    vi.spyOn(extensionsApi, "getExtendableDays").mockResolvedValue(mockExtendableDays);
    vi.spyOn(extensionsApi, "listMine").mockResolvedValue({
      items: [],
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
    const fullDaySpy = vi.spyOn(extensionsApi, "requestFullDay").mockResolvedValue({
      approvalMode: "MANUAL_REVIEW",
      status: "pending",
      batchGroupId: "batch-manual-1",
      updatedAssignmentsCount: 0,
      waivedDailyGoalsCount: 0,
      remainingAutoQuota: 0,
    });

    renderWithQuery(<StudentExtensionsPage />);

    expect(await screen.findByText(/0 lượt còn lại · tháng 12/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        /Bạn đã dùng hết lượt tự duyệt tháng này\. Yêu cầu sẽ được gửi tới giảng viên xét duyệt\./i,
      ),
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: /Gửi giảng viên xét duyệt/i });
    fireEvent.click(submitBtn);

    // Reason is required in manual review mode
    expect(await screen.findByRole("alert")).toHaveTextContent(/lý do/i);
    expect(fullDaySpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Lý do/i), {
      target: { value: "Em bị sốt xuất huyết phải nằm viện 2 ngày." },
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(fullDaySpy).toHaveBeenCalledWith({
        dateVn: "2026-12-19",
        extendDays: 1,
        reason: "Em bị sốt xuất huyết phải nằm viện 2 ngày.",
        requestManualReview: true,
      });
    });
  });

  it("renders a clean empty state instead of an error alert when student has 0 active courses, and groups history by VN month", async () => {
    vi.spyOn(extensionsApi, "getQuota").mockResolvedValue({
      month: "2026-12",
      used: 0,
      limit: 3,
      remaining: 3,
    });
    vi.spyOn(extensionsApi, "getExtendableDays").mockResolvedValue([]);
    vi.spyOn(extensionsApi, "listMine").mockResolvedValue({
      items: [
        {
          id: "ext-nov-1",
          approvalMode: "AUTO_QUOTA",
          assignmentTitle: "Reading November Item",
          courseTitle: "IELTS 6.5 — K12",
          studentId: "stu-01",
          reason: "Lý do tháng 11",
          currentDueAt: "2026-11-28T23:00:00.000Z",
          requestedDueAt: "2026-11-30T23:00:00.000Z",
          grantedDueAt: "2026-11-30T23:00:00.000Z",
          status: "approved",
          createdAt: "2026-11-28T05:00:00.000Z",
        },
        {
          id: "ext-dec-1",
          approvalMode: "AUTO_QUOTA",
          assignmentTitle: "Reading December Item 1",
          courseTitle: "IELTS 6.5 — K12",
          studentId: "stu-01",
          reason: "Lý do tháng 12 lần 1",
          currentDueAt: "2026-12-05T23:00:00.000Z",
          requestedDueAt: "2026-12-07T23:00:00.000Z",
          grantedDueAt: "2026-12-07T23:00:00.000Z",
          status: "approved",
          createdAt: "2026-12-05T05:00:00.000Z",
        },
        {
          id: "ext-dec-2",
          approvalMode: "MANUAL_REVIEW",
          assignmentTitle: "Reading December Item 2",
          courseTitle: "IELTS 6.5 — K12",
          studentId: "stu-01",
          reason: "Lý do tháng 12 lần 2",
          currentDueAt: "2026-12-10T23:00:00.000Z",
          requestedDueAt: "2026-12-12T23:00:00.000Z",
          status: "pending",
          createdAt: "2026-12-10T05:00:00.000Z",
        },
      ],
      page: 1,
      limit: 20,
      total: 3,
      totalPages: 1,
    });

    renderWithQuery(<StudentExtensionsPage />);

    expect(
      await screen.findByText(/Hiện chưa có ngày nào có bài tập hoặc mục tiêu cần gia hạn/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Tháng 12/2026 · 2 lần")).toBeInTheDocument();
    expect(screen.getByText("Tháng 11/2026 · 1 lần")).toBeInTheDocument();
  });

  it("groups pending full-day requests by batchGroupId on /teacher/extensions and supports Duyệt cả ngày + single manual decide", async () => {
    vi.spyOn(systemApi, "getSettings").mockResolvedValue({
      timezone: "Asia/Ho_Chi_Minh",
      dailyOpenTimeHm: "06:00",
      dailyWindowHours: 24,
      passScorePercent: 70,
      maxExtensionsPerMonth: 3,
      overduePenaltyPoints: 1,
      oneOnOneMaxStudents: 1,
    });

    const pendingItems: ExtensionRequestItem[] = [
      {
        id: "ext-b1",
        batchGroupId: "batch-day-99",
        targetDateVn: "2026-12-19",
        approvalMode: "MANUAL_REVIEW",
        studentAssignmentId: "sa-1",
        assignmentTitle: "Reading Heat Island",
        courseTitle: "IELTS 6.5 — K12",
        studentId: "stu-01",
        studentName: "Khổng Phú Cường",
        reason: "Em bị ốm cần dời cả ngày 19/12.",
        currentDueAt: "2026-12-19T23:00:00.000Z",
        requestedDueAt: "2026-12-21T23:00:00.000Z",
        status: "pending",
        createdAt: "2026-12-19T06:00:00.000Z",
      },
      {
        id: "ext-b2",
        batchGroupId: "batch-day-99",
        targetDateVn: "2026-12-19",
        approvalMode: "MANUAL_REVIEW",
        dailyGoalId: "dg-1",
        assignmentTitle: "Nghe chép 10 câu",
        courseTitle: "IELTS 6.5 — K12",
        studentId: "stu-01",
        studentName: "Khổng Phú Cường",
        reason: "Em bị ốm cần dời cả ngày 19/12.",
        currentDueAt: "2026-12-19T16:59:59.000Z",
        requestedDueAt: "2026-12-19T16:59:59.000Z",
        status: "pending",
        createdAt: "2026-12-19T06:00:00.000Z",
      },
      {
        id: "ext-single-1",
        approvalMode: "MANUAL_REVIEW",
        studentAssignmentId: "sa-single",
        assignmentTitle: "Listening Section 4 Single",
        courseTitle: "IELTS 6.5 — K12",
        studentId: "stu-02",
        studentName: "Trần Đức Minh",
        reason: "Mất mạng đột xuất khi sắp nộp bài.",
        currentDueAt: "2026-12-18T23:00:00.000Z",
        requestedDueAt: "2026-12-20T23:00:00.000Z",
        status: "pending",
        createdAt: "2026-12-19T07:00:00.000Z",
      },
    ];

    vi.spyOn(extensionsApi, "listPending").mockImplementation(async ({ page = 1 } = {}) => ({
      items: page === 1 ? pendingItems.slice(0, 1) : pendingItems.slice(1),
      page,
      limit: 50,
      total: pendingItems.length,
      totalPages: 2,
    }));
    vi.spyOn(extensionsApi, "listAll").mockResolvedValue({
      items: pendingItems,
      page: 1,
      limit: 20,
      total: pendingItems.length,
      totalPages: 1,
    });

    const batchSpy = vi.spyOn(extensionsApi, "reviewBatch").mockResolvedValue({
      batchGroupId: "batch-day-99",
      status: "approved",
      reviewedCount: 2,
      updatedAssignmentsCount: 1,
      waivedDailyGoalsCount: 1,
    });
    const decideSpy = vi.spyOn(extensionsApi, "decide").mockResolvedValue({
      ...pendingItems[2]!,
      status: "approved",
    });

    renderWithQuery(<TeacherExtensionsPage />);

    const pendingRegion = await screen.findByRole("region", { name: /Cần xét duyệt/i });
    expect(within(pendingRegion).getByText("Cả ngày 19/12/2026")).toBeInTheDocument();
    expect(within(pendingRegion).getByText("Reading Heat Island")).toBeInTheDocument();
    expect(within(pendingRegion).getByText("Nghe chép 10 câu")).toBeInTheDocument();

    fireEvent.click(within(pendingRegion).getByRole("button", { name: /Duyệt cả ngày/i }));
    await waitFor(() => {
      expect(batchSpy).toHaveBeenCalledWith("batch-day-99", {
        expectedItems: ["ext-b1", "ext-b2"],
        status: "approved",
        reviewNote: undefined,
      });
    });

    fireEvent.click(within(pendingRegion).getByRole("button", { name: /Phê duyệt/i }));
    await waitFor(() => {
      expect(decideSpy).toHaveBeenCalledWith("ext-single-1", {
        decision: "approved",
        decisionNote: "",
      });
    });
  });
});
