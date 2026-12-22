import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentPracticeLibraryPage from "./page";
import { examAttemptsApi, examTestsApi, mockExamsApi } from "@/lib/api/endpoints";
import type { ExamAttemptSummaryItem, ExamTestSummary, StudentMockExamItem } from "@/lib/api/types";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => false,
  };
});

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const PRACTICE_LISTENING: ExamTestSummary = {
  id: "test-l-1",
  title: "Cambridge 19 Listening Test 1",
  skill: "LISTENING",
  status: "PUBLISHED",
  purpose: "PRACTICE",
  version: 1,
  partCount: 4,
  totalQuestions: 40,
  totalDurationSeconds: 1800,
  difficulty: "TARGET_65",
  tags: ["cam19"],
  allowedModes: ["PART", "FULL"],
  parts: [
    {
      id: "part-l-1",
      partNumber: 1,
      partType: "SECTION",
      title: "Section 1: Hotel Booking",
      questionCount: 10,
      questionNumberRange: { start: 1, end: 10 },
      durationSeconds: 450,
      available: true,
    },
  ],
  updatedAt: "2026-12-19T00:00:00.000Z",
};

const PRACTICE_READING: ExamTestSummary = {
  id: "test-r-1",
  title: "Cambridge 19 Reading Test 1",
  skill: "READING",
  status: "PUBLISHED",
  purpose: "PRACTICE",
  version: 1,
  partCount: 3,
  totalQuestions: 40,
  totalDurationSeconds: 3600,
  difficulty: "TARGET_65",
  tags: ["cam19"],
  allowedModes: ["PART", "FULL"],
  parts: [
    {
      id: "part-r-1",
      partNumber: 1,
      partType: "PASSAGE",
      title: "Passage 1: Urban Forests",
      questionCount: 13,
      questionNumberRange: { start: 1, end: 13 },
      durationSeconds: 1200,
      available: true,
    },
  ],
  updatedAt: "2026-12-19T00:00:00.000Z",
};

const FORECAST_TEST: ExamTestSummary = {
  id: "test-fc-1",
  title: "Dự đoán Reading Q4 — Deep Ocean",
  skill: "READING",
  status: "PUBLISHED",
  purpose: "FORECAST",
  forecastQuarter: "Q4/2026",
  forecastImageUrls: [
    "https://cdn.riseielts.test/forecast/q4-ocean.png",
    "javascript:alert(1)",
  ],
  version: 1,
  partCount: 1,
  totalQuestions: 13,
  totalDurationSeconds: 1200,
  difficulty: "TARGET_75_PLUS",
  tags: ["forecast"],
  allowedModes: ["PART", "FULL"],
  parts: [],
  updatedAt: "2026-12-19T00:00:00.000Z",
};

const IN_PROGRESS_ATTEMPT: ExamAttemptSummaryItem = {
  attemptId: "att-resume-1",
  testId: "test-r-1",
  testTitle: "Cambridge 19 Reading Test 1",
  skill: "READING",
  mode: "FULL",
  status: "IN_PROGRESS",
  startedAt: "2026-12-19T13:00:00.000Z",
  expiresAt: "2026-12-19T16:00:00.000Z",
};

const MOCK_EXAMS: StudentMockExamItem[] = [
  {
    id: "mock-placement-1",
    title: "Test đầu vào IELTS",
    courseId: "course-1",
    courseTitle: "IELTS Intensive 6.5",
    milestoneType: "PLACEMENT",
    milestoneOrder: 0,
    listeningTestId: "ml-1",
    listeningTestTitle: "Placement Listening",
    readingTestId: "mr-1",
    readingTestTitle: "Placement Reading",
    listeningDurationSeconds: 1800,
    readingDurationSeconds: 3600,
    opensAt: null,
    closesAt: null,
    answersUnlockAt: null,
    requiresPlacement: false,
    status: "LIVE",
    effectiveStatus: "LIVE",
    answersUnlocked: true,
    placementRequired: false,
    placementSessionId: null,
    placementSessionTitle: null,
    participation: null,
  },
  {
    id: "mock-periodic-1",
    title: "Thi thử định kỳ 1",
    courseId: "course-1",
    courseTitle: "IELTS Intensive 6.5",
    milestoneType: "PERIODIC",
    milestoneOrder: 1,
    listeningTestId: "ml-2",
    listeningTestTitle: "Periodic Listening 1",
    readingTestId: "mr-2",
    readingTestTitle: "Periodic Reading 1",
    listeningDurationSeconds: 1800,
    readingDurationSeconds: 3600,
    opensAt: "2026-12-18T00:00:00.000Z",
    closesAt: "2026-12-25T00:00:00.000Z",
    answersUnlockAt: "2026-12-26T00:00:00.000Z",
    requiresPlacement: true,
    status: "LIVE",
    effectiveStatus: "LIVE",
    answersUnlocked: false,
    placementRequired: true,
    placementSessionId: "mock-placement-1",
    placementSessionTitle: "Test đầu vào IELTS",
    participation: null,
  },
  {
    id: "mock-submitted-unlocked-1",
    title: "Thi thử đã mở đáp án",
    courseId: "course-1",
    courseTitle: "IELTS Intensive 6.5",
    milestoneType: "PERIODIC",
    milestoneOrder: 2,
    listeningTestId: "ml-3",
    listeningTestTitle: "Unlocked Listening",
    readingTestId: "mr-3",
    readingTestTitle: "Unlocked Reading",
    listeningDurationSeconds: 1800,
    readingDurationSeconds: 3600,
    opensAt: "2026-12-10T00:00:00.000Z",
    closesAt: "2026-12-12T00:00:00.000Z",
    answersUnlockAt: "2026-12-12T08:00:00.000Z",
    requiresPlacement: false,
    status: "CLOSED",
    effectiveStatus: "CLOSED",
    answersUnlocked: true,
    placementRequired: false,
    placementSessionId: null,
    placementSessionTitle: null,
    participation: {
      id: "mep-unlocked-1",
      sessionId: "mock-submitted-unlocked-1",
      studentId: "stu-01",
      phase: "SUBMITTED",
      listeningAttemptId: "att-mock-l-unlocked",
      readingAttemptId: "att-mock-r-unlocked",
      startedAt: "2026-12-10T01:00:00.000Z",
      completedAt: "2026-12-10T02:30:00.000Z",
      listeningCorrectCount: 30,
      readingCorrectCount: 32,
      listeningTotalQuestions: 40,
      readingTotalQuestions: 40,
      listeningBand: 7.5,
      readingBand: 7.5,
      overallBand: 7.5,
    },
  },
];

describe("Screen 6 LuyenThi — Practice, Forecast & Mock Exam Hub", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(examTestsApi, "list").mockResolvedValue({
      items: [PRACTICE_LISTENING, PRACTICE_READING, FORECAST_TEST],
      page: 1,
      limit: 50,
      total: 3,
      totalPages: 1,
    });
    vi.spyOn(examAttemptsApi, "list").mockResolvedValue({
      items: [IN_PROGRESS_ATTEMPT],
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(mockExamsApi, "listStudent").mockResolvedValue({
      items: MOCK_EXAMS,
    });
    vi.spyOn(examAttemptsApi, "start").mockResolvedValue({
      attemptId: "att-new-untimed",
      testId: "test-r-1",
      testTitle: PRACTICE_READING.title,
      skill: "READING",
      mode: "PART",
      partId: "part-r-1",
      status: "IN_PROGRESS",
      revision: 0,
      startedAt: new Date().toISOString(),
      expiresAt: null,
      serverTime: new Date().toISOString(),
      remainingSeconds: 0,
      durationSeconds: 0,
      parts: [],
      answers: {},
      totalQuestions: 13,
      answeredCount: 0,
    });
  });

  it("renders Đang làm dở banner, 3 tabs, Chi tiết đề Full/Part + Timed/Untimed drawer, Forecast image modal with safe URLs, and Mock Exam Placement gate", async () => {
    renderWithQuery(<StudentPracticeLibraryPage />);

    // Resume banner
    expect(await screen.findByText(/Đang làm dở/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Làm tiếp/i })).toHaveAttribute(
      "href",
      "/student/exam/att-resume-1",
    );

    // 3 Tabs
    const practiceTab = screen.getByRole("tab", { name: "Đề luyện tập" });
    const forecastTab = screen.getByRole("tab", { name: "Đề dự đoán" });
    const mockTab = screen.getByRole("tab", { name: "Đề thi thử" });
    expect(practiceTab).toBeInTheDocument();
    expect(forecastTab).toBeInTheDocument();
    expect(mockTab).toBeInTheDocument();

    // Listening quick Nghe chép link
    expect(screen.getByRole("link", { name: /Nghe chép/i })).toHaveAttribute(
      "href",
      "/student/dictation?sourceTestId=test-l-1",
    );

    // Open Chi tiết đề drawer for Reading test
    const detailBtns = screen.getAllByRole("button", { name: /Chi tiết đề/i });
    fireEvent.click(detailBtns[1]!);

    expect(await screen.findByLabelText(/Từng Part/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Full đề/i)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Từng Part/i));
    fireEvent.click(screen.getByLabelText(/Không tính thời gian/i));
    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu làm bài/i }));

    await waitFor(() => {
      expect(examAttemptsApi.start).toHaveBeenCalledWith({
        testId: "test-r-1",
        mode: "PART",
        partId: "part-r-1",
        untimed: true,
      });
    });

    // Switch to Đề dự đoán tab & inspect image modal filtering unsafe URL
    fireEvent.click(forecastTab);
    expect((await screen.findAllByText(/Q4\/2026/)).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: /Xem ảnh dự đoán/i }));
    const imgs = await screen.findAllByRole("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toHaveAttribute("src", "https://cdn.riseielts.test/forecast/q4-ocean.png");

    // Close modal & switch to Đề thi thử tab
    fireEvent.click(screen.getByRole("button", { name: /Đóng hộp thoại/i }));
    fireEvent.click(mockTab);
    expect(
      await screen.findByRole("heading", { name: /Test đầu vào IELTS/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cần hoàn thành Test đầu vào/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Làm Test đầu vào ngay/i })).toBeInTheDocument();
    expect(screen.getAllByText("Đang mở").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("link", { name: "Đáp án Listening" })).toHaveAttribute(
      "href",
      "/student/exam/att-mock-l-unlocked/result",
    );
    expect(screen.getByRole("link", { name: "Đáp án Reading" })).toHaveAttribute(
      "href",
      "/student/exam/att-mock-r-unlocked/result",
    );
  });
});
