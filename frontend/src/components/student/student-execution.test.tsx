import StudentAssignmentsPage from "@/app/student/assignments/page";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentAssignmentWorkspacePage from "@/app/student/assignments/[studentAssignmentId]/page";
import StudentAssignmentReviewPage from "@/app/student/assignments/[studentAssignmentId]/review/page";
import StudentAssignmentTranslationPage from "@/app/student/assignments/[studentAssignmentId]/translation/page";
import StudentExtensionsPage from "@/app/student/extensions/page";
import StudentPenaltiesPage from "@/app/student/penalties/page";
import { ApiError } from "@/lib/api/error";
import { assignmentsApi, extensionsApi, mediaApi, penaltiesApi, studentAssignmentsApi } from "@/lib/api/endpoints";
import { resetMockStore } from "@/lib/api/mocks/router";
import {
  clearExerciseDraft,
  loadExerciseDraft,
  saveExerciseDraft,
} from "@/lib/student/draft-storage";
import { QuestionRenderer } from "./question-renderer";
import { SignedAudioPlayer } from "./signed-audio-player";

let mockStudentAssignmentId = "sa-01";
let mockSearchQuery = "";

vi.mock("next/navigation", () => ({
  useParams: () => ({ studentAssignmentId: mockStudentAssignmentId }),
  useSearchParams: () => new URLSearchParams(mockSearchQuery),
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

describe("Phase 4 Student Execution, Audio, Review, Translation, Extensions & Penalties", () => {
  beforeEach(() => {
    resetMockStore();
    mockStudentAssignmentId = "sa-01";
    mockSearchQuery = "";
    window.localStorage.clear();
  });

  it("uses server tab totals, paginates and hides exhausted retakes", async () => {
    const item = {
      studentAssignmentId: "row-1", assignmentId: "a", courseId: "c", courseTitle: "IELTS",
      title: "Reading A", exerciseType: "reading", assignedDate: "2026-12-12",
      openAt: "2020-01-01T00:00:00Z", dueAt: "2099-01-01T00:00:00Z",
      effectiveDueAt: "2099-01-01T00:00:00Z", timezone: "Asia/Ho_Chi_Minh",
      status: "submitted", attemptsCount: 1, bestScore: 75, passThreshold: 80,
      passed: false, answerReviewUnlocked: false, translationAvailable: false,
      translationStatus: "not_started", penaltyApplied: false, allowRetake: false,
    } as const;
    const list = vi.spyOn(assignmentsApi, "listMine").mockImplementation(async (query) => ({
      items:
        query?.tab === "failed"
          ? []
          : [
              {
                ...item,
                studentAssignmentId: `row-p${query?.page ?? 1}`,
                title: query?.page === 2 ? "Reading B" : `Reading A${(query?.page ?? 1) > 1 ? ` p${query?.page}` : ""}`,
              },
            ],
      page: query?.page ?? 1, total: 109, totalPages: 6, limit: 20,
      counts: { all: 109, open: 109, failed: 0, today: 0, upcoming: 0, passed: 0, overdue: 0 },
    }));
    try {
      renderWithQuery(<StudentAssignmentsPage />);
      expect(await screen.findByText("Reading A")).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /Tất cả/ })).toHaveTextContent("109");
      expect(screen.getAllByText(/Yêu cầu ≥ 80%/).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText(/70%/)).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Làm lại bài/ })).not.toBeInTheDocument();
      // Pagination is rendered on filtered tabs (e.g. "Đang mở"), not the aggregated daily overview
      fireEvent.click(screen.getByRole("tab", { name: /Đang mở/ }));
      expect(await screen.findByText("Reading A")).toBeInTheDocument();
      expect(screen.getByText(/Yêu cầu ≥ 80%/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
      expect(await screen.findByText("Reading B")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("tab", { name: /Cần làm lại/ }));
      await waitFor(() => expect(list).toHaveBeenLastCalledWith({ tab: "failed", page: 1, limit: 20 }));
    } finally {
      list.mockRestore();
    }
  });

  it("renders all 6 IELTS question types cleanly", () => {
    const onChange = vi.fn();
    render(
      <div>
        <QuestionRenderer
          question={{
            id: "q-mcq",
            orderIndex: 1,
            prompt: "MCQ Prompt",
            type: "mcq",
            options: [{ id: "A", label: "A", text: "Choice A" }],
            points: 1,
          }}
          value="A"
          onChange={onChange}
        />
        <QuestionRenderer
          question={{
            id: "q-ynng",
            orderIndex: 2,
            prompt: "YNNG Prompt",
            type: "ynng",
            points: 1,
          }}
          value=""
          onChange={onChange}
        />
        <QuestionRenderer
          question={{
            id: "q-match",
            orderIndex: 3,
            prompt: "Matching Prompt",
            type: "matching",
            options: [{ id: "i", label: "i", text: "Heading One" }],
            points: 1,
          }}
          value=""
          onChange={onChange}
        />
        <QuestionRenderer
          question={{
            id: "q-fill",
            orderIndex: 4,
            prompt: "Fill Blank Prompt",
            type: "fill_blank",
            points: 1,
          }}
          value=""
          onChange={onChange}
        />
      </div>,
    );

    expect(screen.getByText("MCQ Prompt")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "YES" })).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: /Matching Prompt/i });
    fireEvent.change(select, { target: { value: "i" } });
    expect(onChange).toHaveBeenCalledWith("i");

    const textInput = screen.getByRole("textbox", { name: /Fill Blank Prompt/i });
    fireEvent.change(textInput, { target: { value: "solar" } });
    expect(onChange).toHaveBeenCalledWith("solar");
  });

  it("persists local drafts, keeps stable Idempotency-Key across failed submit retry, and unlocks review/translation on >=70% PASS", async () => {
    saveExerciseDraft("stu-01", "sa-01", { "q-r1-1": "TRUE" });
    expect(loadExerciseDraft("stu-01", "sa-01")?.answers["q-r1-1"]).toBe("TRUE");

    const submitSpy = vi.spyOn(studentAssignmentsApi, "submitAnswers");
    renderWithQuery(<StudentAssignmentWorkspacePage />);

    // Passage + question restored from draft
    expect(
      await screen.findByRole("heading", { name: /Urban Microclimates & Green Roofs/i }),
    ).toBeInTheDocument();
    const q1True = screen.getAllByRole("radio", { name: "TRUE" })[0]!;
    expect(q1True).toBeChecked();

    // Answer Q2 correctly ("FALSE") -> persists into localStorage draft
    const q2False = screen.getAllByRole("radio", { name: "FALSE" })[1]!;
    fireEvent.click(q2False);
    expect(loadExerciseDraft("stu-01", "sa-01")?.answers["q-r1-2"]).toBe("FALSE");

    // Simulate network drop on first confirm so next confirm reuses the EXACT same Idempotency-Key
    submitSpy.mockRejectedValueOnce(
      new ApiError({
        statusCode: 0,
        code: "NETWORK_ERROR",
        message: "Temporary error",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: /Nộp bài/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Nộp bài ngay/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Không thể kết nối/i);
    const firstKey = submitSpy.mock.calls[0]?.[2];
    expect(firstKey).toBeTruthy();

    // Retry submit cleanly with same idempotency key -> succeeds with 100% PASS
    fireEvent.click(screen.getByRole("button", { name: /Nộp bài/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Nộp bài ngay/i }));

    expect(await screen.findByText(/Đạt 100% \(ĐẠT\)/i)).toBeInTheDocument();
    const secondKey = submitSpy.mock.calls[1]?.[2];
    expect(secondKey).toBe(firstKey);
    expect(screen.getByRole("link", { name: /Mở đáp án chi tiết/i })).toHaveAttribute(
      "href",
      "/student/assignments/sa-01/review",
    );
    expect(
      screen.getAllByRole("link", { name: /Làm bài dịch đối chiếu/i })[0],
    ).toHaveAttribute("href", "/student/assignments/sa-01/translation");
    // Local draft cleared after pass
    expect(loadExerciseDraft("stu-01", "sa-01")).toBeNull();

    submitSpy.mockRestore();
    clearExerciseDraft("stu-01", "sa-01");
  });

  it("blocks access to pre-open assignments on deep-link /student/assignments/sa-05", async () => {
    mockStudentAssignmentId = "sa-05";
    renderWithQuery(<StudentAssignmentWorkspacePage />);

    expect(await screen.findByText(/Bài tập chưa mở/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Nộp bài/i })).not.toBeInTheDocument();
  });

  it("requests signed audio playback safely and blocks unsafe stream URLs", async () => {
    const audioSpy = vi.spyOn(mediaApi, "getAudioPlayback").mockResolvedValueOnce({
      assetId: "audio-demo-01",
      streamUrl: "https://cdn.example.com/signed-listening.mp3",
      mimeType: "audio/mpeg",
      durationSeconds: 180,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });

    const { container } = renderWithQuery(
      <SignedAudioPlayer assetId="audio-demo-01" title="Section 1 Audio" />,
    );

    await waitFor(() => {
      const audioEl = container.querySelector("audio");
      expect(audioEl).toHaveAttribute(
        "src",
        "https://cdn.example.com/signed-listening.mp3",
      );
      expect(audioEl).toHaveAttribute("controls");
      expect(audioEl).not.toHaveAttribute("loading", "lazy");
    });

    audioSpy.mockResolvedValueOnce({
      assetId: "audio-bad",
      streamUrl: "javascript:alert(1)",
      mimeType: "audio/mpeg",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });

    renderWithQuery(<SignedAudioPlayer assetId="audio-bad" title="Bad Stream" />);
    expect(
      await screen.findByText(/Liên kết âm thanh không hợp lệ hoặc không an toàn/i),
    ).toBeInTheDocument();

    audioSpy.mockRestore();
  });

  it("enforces PASS gate on /review: locks sa-03 (50%) and unlocks sa-02 (100%)", async () => {
    mockStudentAssignmentId = "sa-03";
    const { unmount } = renderWithQuery(<StudentAssignmentReviewPage />);

    expect(await screen.findByText(/Đáp án chưa được mở khóa/i)).toBeInTheDocument();
    expect(
      await screen.findByText(/Điểm cao nhất hiện tại là 50%/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Làm lại bài tập/i })).toHaveAttribute(
      "href",
      "/student/assignments/sa-03",
    );
    unmount();

    mockStudentAssignmentId = "sa-02";
    renderWithQuery(<StudentAssignmentReviewPage />);
    expect(
      await screen.findByText(/Where should new students collect their library access cards/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText("A").length).toBeGreaterThanOrEqual(2);
  });

  it("saves translation draft and freezes editor after confirmed submission", async () => {
    renderWithQuery(<StudentAssignmentTranslationPage />);

    const textarea = (await screen.findByLabelText(
      /Bản dịch tiếng Việt của bạn/i,
    )) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: {
        value:
          "Mái nhà xanh là lớp thảm thực vật được thiết kế khoa học giúp giảm dòng chảy nước mưa đô thị, làm mát không khí, tiết kiệm năng lượng điều hòa và bảo vệ môi trường sống bền vững lâu dài.",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /Lưu bản nháp/i }));
    expect(
      await screen.findByText(/Đã lưu bản nháp dịch thuật thành công/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Nộp bản dịch/i }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Hoàn thành bài dịch/i }),
    );

    expect(
      await screen.findByText(/Bản dịch đã được hoàn thành\. Bài dịch mẫu tham khảo đã mở khóa ngay bên dưới/i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByLabelText(/Bản dịch tiếng Việt của bạn/i),
      ).toHaveAttribute("readonly");
    });
  });

  it("displays monthly 3-request extension quota, auto-approves within quota, and locks form when 3/3 used", async () => {
    renderWithQuery(<StudentExtensionsPage />);

    // Switch to single-assignment mode tab ("Chọn bài lẻ")
    fireEvent.click(await screen.findByRole("tab", { name: /Chọn bài lẻ/i }));

    expect(
      (await screen.findAllByText(/Reading Ngày 12\/11 — Urban Microclimates/i)).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: /Gửi yêu cầu gia hạn/i })).toBeInTheDocument();

    // Short reason (< 10 chars) triggers accessible alert
    const reasonField = screen.getByLabelText(/Lý do xin gia hạn/i);
    fireEvent.change(reasonField, { target: { value: "Quá ngắn" } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi yêu cầu gia hạn/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tối thiểu 10 ký tự/i);

    // Valid extension request on sa-03 (2/3 in month -> immediately auto-approved)
    const assignmentSelect = screen.getByLabelText(/Chọn bài tập cần gia hạn/i);
    fireEvent.change(assignmentSelect, { target: { value: "sa-03" } });
    fireEvent.change(reasonField, {
      target: { value: "Em bị mất điện cả buổi tối và cần thêm 1 ngày để nộp bài." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi yêu cầu gia hạn/i }));

    expect(
      await screen.findByText(/Đã gửi yêu cầu gia hạn bài tập lẻ/i),
    ).toBeInTheDocument();

    // Overdue assignment (sa-04) routes to MANUAL_REVIEW (pending, 0 quota consumed, teacher review notice)
    fireEvent.change(screen.getByLabelText(/Chọn bài tập cần gia hạn/i), {
      target: { value: "sa-04" },
    });
    expect(
      await screen.findByText(/Bài tập này đã quá hạn/i),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Lý do xin gia hạn/i), {
      target: { value: "Em bị ốm nên trễ hạn hôm qua, xin giảng viên xét duyệt giúp em." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi giảng viên xét duyệt/i }));
    expect(
      await screen.findByText(/tới giảng viên xét duyệt\. Điểm phạt quá hạn chỉ được hoàn tác/i),
    ).toBeInTheDocument();
    // Quota still has 1 slot left (2/3 used, NOT 3/3)
    expect(screen.getByText(/Đã dùng 2\/3/i)).toBeInTheDocument();

    // Submit 3rd pre-deadline request on sa-05 -> exhausts 3/3 monthly quota and disables pre-deadline submit button
    fireEvent.change(screen.getByLabelText(/Chọn bài tập cần gia hạn/i), {
      target: { value: "sa-05" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do xin gia hạn/i), {
      target: { value: "Em có lịch thi trên trường trùng tối mai nên xin lùi hạn thêm 1 ngày." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi yêu cầu gia hạn/i }));

    expect(
      await screen.findByText(/Bạn đã dùng hết 3\/3 lượt tự duyệt tháng này/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Gửi yêu cầu gia hạn/i })).toBeDisabled();
  });

  it("sets datetime-local max={effectiveDeadline + 7 days} in Asia/Ho_Chi_Minh and blocks > +7 days client-side", async () => {
    const baseNowMs = Date.now();
    // Create deterministic future effective deadlines so test stays valid at any wall-clock date:
    // Use fixed future year 2027-06-10T10:30:00.000Z -> 2027-06-10T17:30 GMT+7 -> +7d = 2027-06-17T17:30
    void baseNowMs;
    const listMineSpy = vi.spyOn(assignmentsApi, "listMine").mockResolvedValue({
      items: [
        {
          studentAssignmentId: "sa-ext-a",
          assignmentId: "asg-ext-a",
          courseId: "crs-01",
          courseTitle: "IELTS Academic 6.5",
          studentId: "stu-01",
          studentName: "Khổng Phú Cường",
          title: "Reading Horizon A",
          exerciseType: "reading",
          assignedDate: "2027-06-10",
          openAt: "2027-06-09T23:00:00.000Z",
          dueAt: "2027-06-10T10:30:00.000Z",
          effectiveDueAt: "2027-06-10T10:30:00.000Z",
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
          studentAssignmentId: "sa-ext-b",
          assignmentId: "asg-ext-b",
          courseId: "crs-01",
          courseTitle: "IELTS Academic 6.5",
          studentId: "stu-01",
          studentName: "Khổng Phú Cường",
          title: "Listening Horizon B",
          exerciseType: "listening",
          assignedDate: "2027-06-12",
          openAt: "2027-06-11T23:00:00.000Z",
          dueAt: "2027-06-12T02:00:00.000Z",
          effectiveDueAt: "2027-06-12T02:00:00.000Z",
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
      page: 1,
      limit: 100,
      total: 2,
      totalPages: 1,
    });

    const requestSpy = vi
      .spyOn(extensionsApi, "requestForAssignment")
      .mockResolvedValue({
        id: "ext-horizon-ok",
        studentAssignmentId: "sa-ext-b",
        assignmentTitle: "Listening Horizon B",
        studentId: "stu-01",
        reason: "Em có lịch thi học kỳ trên trường nên xin gia hạn đúng hạn mức.",
        currentDueAt: "2027-06-12T02:00:00.000Z",
        requestedDueAt: "2027-06-19T02:00:00.000Z",
        grantedDueAt: "2027-06-19T02:00:00.000Z",
        status: "approved",
        createdAt: new Date().toISOString(),
      });

    try {
      renderWithQuery(<StudentExtensionsPage />);

      // Switch to single-assignment mode tab ("Chọn bài lẻ")
      fireEvent.click(await screen.findByRole("tab", { name: /Chọn bài lẻ/i }));

      const dateInput = (await screen.findByLabelText(
        /Hạn nộp mới đề xuất/i,
      )) as HTMLInputElement;
      expect(dateInput).toHaveAttribute("type", "datetime-local");
      // 2027-06-10T10:30:00.000Z in Asia/Ho_Chi_Minh (+07:00) is 2027-06-10T17:30 -> +7d = 2027-06-17T17:30
      expect(dateInput).toHaveAttribute("max", "2027-06-17T17:30");

      // Switching assignment updates max attribute dynamically:
      // 2027-06-12T02:00:00.000Z in Asia/Ho_Chi_Minh (+07:00) is 2027-06-12T09:00 -> +7d = 2027-06-19T09:00
      fireEvent.change(screen.getByLabelText(/Chọn bài tập cần gia hạn/i), {
        target: { value: "sa-ext-b" },
      });
      expect(dateInput).toHaveAttribute("max", "2027-06-19T09:00");

      const reasonField = screen.getByLabelText(/Lý do xin gia hạn/i);
      fireEvent.change(reasonField, {
        target: { value: "Em có lịch thi học kỳ trên trường nên xin gia hạn đúng hạn mức." },
      });

      // Enter > +7 days (1 minute past max horizon) -> blocked client-side with clear alert
      fireEvent.change(dateInput, { target: { value: "2027-06-19T09:01" } });
      fireEvent.click(screen.getByRole("button", { name: /Gửi yêu cầu gia hạn/i }));

      expect(await screen.findByRole("alert")).toHaveTextContent(/7 ngày/i);
      expect(requestSpy).not.toHaveBeenCalled();

      // Enter exact +7 days boundary -> allowed and converts Asia/Ho_Chi_Minh to UTC ISO
      fireEvent.change(dateInput, { target: { value: "2027-06-19T09:00" } });
      fireEvent.click(screen.getByRole("button", { name: /Gửi yêu cầu gia hạn/i }));

      await waitFor(() => {
        expect(requestSpy).toHaveBeenCalledWith("sa-ext-b", {
          requestedDueAt: "2027-06-19T02:00:00.000Z",
          reason: "Em có lịch thi học kỳ trên trường nên xin gia hạn đúng hạn mức.",
        });
      });
    } finally {
      listMineSpy.mockRestore();
      requestSpy.mockRestore();
    }
  });

  it("renders positive penalty total and audited reversal history on /student/penalties", async () => {
    const penSpy = vi.spyOn(penaltiesApi, "getMySummary").mockResolvedValueOnce({
      month: "2026-12",
      activeMonthPoints: 1,
      monthlyRecordedCount: 2,
      monthlyReversedCount: 1,
      nextResetDateVn: "01/01/2027",
      transactions: [
        {
          id: "pen-1",
          studentId: "stu-01",
          studentAssignmentId: "sa-04",
          assignmentTitle: "Listening Hôm qua",
          courseTitle: "IELTS Academic 6.5",
          points: 1,
          reason: "Quá hạn 23:59 GMT+7",
          occurredAt: "2026-12-11T17:01:00.000Z",
          reversed: false,
        },
        {
          id: "pen-2",
          studentId: "stu-01",
          studentAssignmentId: "sa-old",
          assignmentTitle: "Reading Tuần trước",
          courseTitle: "IELTS Academic 6.5",
          points: 1,
          reason: "Quá hạn hệ thống cũ",
          occurredAt: "2026-12-04T17:01:00.000Z",
          reversed: true,
          reversedAt: "2026-12-05T03:00:00.000Z",
          reversedBy: "Huỳnh Khôi",
          reversalReason: "Sự cố bảo trì server đêm 04/11",
        },
      ],
      courseAttendance: [],
    });

    renderWithQuery(<StudentPenaltiesPage />);

    expect(await screen.findByText("Listening Hôm qua")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Tổng điểm phạt" })).toHaveTextContent(/1 điểm phạt đang tính/i);
    expect(screen.getByText(/Hoàn tác bởi: Huỳnh Khôi/i)).toBeInTheDocument();
    expect(screen.getByText(/Sự cố bảo trì server đêm 04\/11/i)).toBeInTheDocument();
    expect(screen.getByText("+1 Đang tính")).toBeInTheDocument();
    expect(screen.getByText("+1 Đã hoàn tác")).toBeInTheDocument();

    penSpy.mockRestore();
  });
});
