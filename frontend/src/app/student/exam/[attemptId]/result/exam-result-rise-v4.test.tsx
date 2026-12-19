import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentExamResultPage from "./page";
import { ExamResultHero } from "@/components/exam/result/exam-result-hero";
import { ExamResultBreakdowns } from "@/components/exam/result/exam-result-breakdowns";
import { examAttemptsApi, mediaApi, readingTranslationsApi } from "@/lib/api/endpoints";
import { dispatchMockRequest, resetMockStore } from "@/lib/api/mocks/router";
import type {
  ExamAttemptDetail,
  ExamResultQuestionCell,
  ExamResultResponse,
  ExamReviewResponse,
} from "@/lib/api/types";

let mockAttemptId = "att-1";

vi.mock("next/navigation", () => ({
  useParams: () => ({ attemptId: mockAttemptId }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function renderPage(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function buildFullCells(): ExamResultQuestionCell[] {
  const cells: ExamResultQuestionCell[] = [];
  for (let q = 1; q <= 40; q++) {
    const partNumber = q <= 13 ? 1 : q <= 26 ? 2 : 3;
    const partId = `p-${partNumber}`;
    const status =
      q <= 18 ? "correct" : q === 27 || q === 38 ? "blank" : "wrong";
    cells.push({
      questionId: String(q),
      questionNumber: q,
      partId,
      partNumber,
      questionType: q <= 6 ? "MATCHING_HEADINGS" : "TRUE_FALSE_NOT_GIVEN",
      status,
    });
  }
  return cells;
}

describe("RISE 4.0 ExamResultHero & ExamResultBreakdowns", () => {
  it("renders failed FULL homework attempt with Dark Band card, gap bar, +4 delta, urgent deadline chip, extension link, and locked 40x40 matrix without AuthProvider", () => {
    const nowMs = Date.parse("2026-12-18T12:00:00.000Z");
    const deadlineIso = "2026-12-18T14:00:00.000Z"; // 2 hours left

    const failedResult: ExamResultResponse = {
      attemptId: "att-fail-full",
      testId: "exam-read-3",
      testTitle: "Reading Full Test 3",
      skill: "READING",
      mode: "FULL",
      studentAssignmentId: "sa-urgent-1",
      status: "SUBMITTED",
      totalQuestions: 40,
      correctCount: 18,
      scorePercent: 45,
      passed: false,
      passThresholdPercent: 70,
      ieltsBandEstimate: 5.0,
      answerReviewAvailable: false,
      translationEligible: false,
      attemptNumber: 3,
      previousCorrectCount: 14,
      assignmentInfo: {
        assignmentId: "asg-1",
        studentAssignmentId: "sa-urgent-1",
        effectiveDeadlineAt: deadlineIso,
        allowRetake: true,
        maxAttempts: 5,
        attemptsCount: 3,
        canRetake: true,
      },
      partBreakdown: [
        {
          partId: "p-1",
          partNumber: 1,
          title: "Passage 1",
          correctCount: 7,
          totalCount: 13,
          percentage: 54,
          questionNumberRange: { start: 1, end: 13 },
        },
        {
          partId: "p-2",
          partNumber: 2,
          title: "Passage 2",
          correctCount: 6,
          totalCount: 13,
          percentage: 46,
          questionNumberRange: { start: 14, end: 26 },
        },
        {
          partId: "p-3",
          partNumber: 3,
          title: "Passage 3",
          correctCount: 5,
          totalCount: 14,
          percentage: 36,
          questionNumberRange: { start: 27, end: 40 },
        },
      ],
      questionTypeBreakdown: [
        {
          questionType: "MATCHING_HEADINGS",
          correctCount: 3,
          totalCount: 6,
        },
        {
          questionType: "TRUE_FALSE_NOT_GIVEN",
          correctCount: 15,
          totalCount: 34,
        },
      ],
      questionCells: buildFullCells(),
      timeSpentSeconds: 3120,
      submittedAt: "2026-12-18T11:14:00.000Z",
    };

    render(
      <div>
        <ExamResultHero
          result={failedResult}
          retakeHref="/student/practice/exam-read-3"
          backHref="/student/assignments"
          assignmentHref="/student/assignments/sa-urgent-1"
          extensionHref="/student/extensions?studentAssignmentId=sa-urgent-1"
          nowMs={nowMs}
        />
        <ExamResultBreakdowns result={failedResult} />
      </div>,
    );

    // Header & Dark Score Card
    expect(screen.getByRole("heading", { name: "Reading Full Test 3" })).toBeInTheDocument();
    expect(screen.getByText(/Lần làm thứ 3/i)).toBeInTheDocument();
    expect(screen.getByText("5.0")).toBeInTheDocument();
    expect(screen.getByText("Band")).toBeInTheDocument();
    expect(screen.getByText("18/40")).toBeInTheDocument();
    expect(screen.getByTestId("result-score-percent")).toHaveTextContent("45%");

    // Action & Gap Card
    expect(screen.getByText(/Chưa đạt/i)).toBeInTheDocument();
    expect(screen.getByText("Dưới 70%")).toBeInTheDocument();
    expect(screen.getByText(/Cần đúng thêm 10 câu/i)).toBeInTheDocument();
    expect(screen.getByText(/Hơn lần trước 4 câu đúng/i)).toBeInTheDocument();
    expect(screen.getByText(/! Còn 2 giờ/i)).toBeInTheDocument();
    const extLink = screen.getByRole("link", { name: /Xin gia hạn/i });
    expect(extLink).toHaveAttribute(
      "href",
      "/student/extensions?studentAssignmentId=sa-urgent-1",
    );

    // Breakdowns & Locked 40x40 Matrix
    expect(screen.getByText("Theo dạng câu hỏi")).toBeInTheDocument();
    expect(screen.getByText("Matching Headings")).toBeInTheDocument();
    expect(screen.getByText("3/6")).toBeInTheDocument();
    expect(screen.getByText("Theo từng passage")).toBeInTheDocument();
    expect(screen.getAllByText("Câu 1–13").length).toBeGreaterThanOrEqual(2);

    expect(screen.getByText(/Đúng 18/i)).toBeInTheDocument();
    expect(screen.getByText(/Sai 20/i)).toBeInTheDocument();
    expect(screen.getByText(/Bỏ trống 2/i)).toBeInTheDocument();

    const blankCell = screen.getByLabelText("Câu 27 bỏ trống");
    expect(blankCell.tagName).toBe("SPAN");
    expect(screen.getByTestId("answer-review-locked-box")).toBeInTheDocument();
  });

  it("renders passed PART attempt with c/n big score, translation primary CTA, hides multi-part section card, and renders clickable #q-N anchor cells", () => {
    const passedPart: ExamResultResponse = {
      attemptId: "att-pass-part",
      testId: "exam-read-part",
      testTitle: "Reading Passage 2: Water Use",
      skill: "READING",
      mode: "PART",
      partId: "p-2",
      status: "SUBMITTED",
      totalQuestions: 13,
      correctCount: 10,
      scorePercent: 77,
      passed: true,
      passThresholdPercent: 70,
      ieltsBandEstimate: 7.5,
      answerReviewAvailable: true,
      translationEligible: true,
      attemptNumber: 1,
      previousCorrectCount: null,
      partBreakdown: [
        {
          partId: "p-2",
          partNumber: 2,
          title: "Passage 2",
          correctCount: 10,
          totalCount: 13,
          percentage: 77,
          questionNumberRange: { start: 1, end: 13 },
        },
      ],
      questionTypeBreakdown: [
        {
          questionType: "SUMMARY_COMPLETION",
          correctCount: 10,
          totalCount: 13,
        },
      ],
      questionCells: Array.from({ length: 13 }, (_, idx) => ({
        questionId: String(idx + 1),
        questionNumber: idx + 1,
        partId: "p-2",
        partNumber: 2,
        questionType: "SUMMARY_COMPLETION" as const,
        status: idx < 10 ? ("correct" as const) : ("wrong" as const),
      })),
      timeSpentSeconds: 1080,
      submittedAt: "2026-12-18T11:14:00.000Z",
    };

    render(
      <div>
        <ExamResultHero
          result={passedPart}
          studentName="Nguyễn Minh Anh"
          primaryTranslateHref="/student/reading/exam-read-part/translate/p-2"
          retakeHref="/student/practice/exam-read-part"
          backHref="/student/practice/exam-read-part"
        />
        <ExamResultBreakdowns result={passedPart} />
      </div>,
    );

    const scoreCard = screen.getByLabelText("Thẻ điểm");
    expect(within(scoreCard).getByText("10/13")).toBeInTheDocument();
    expect(within(scoreCard).getByText("câu đúng")).toBeInTheDocument();
    expect(screen.getByTestId("result-score-percent")).toHaveTextContent("77%");
    expect(screen.getByText("Đạt ≥ 70%")).toBeInTheDocument();
    expect(screen.getByText("Nguyễn Minh Anh")).toBeInTheDocument();

    const translateCta = screen.getByTestId("result-translate-cta");
    expect(translateCta).toHaveAttribute(
      "href",
      "/student/reading/exam-read-part/translate/p-2",
    );

    // Single-part PART mode hides multi-part "Theo từng passage" card
    expect(screen.queryByText("Theo từng passage")).not.toBeInTheDocument();

    // Unlocked cells are clickable anchors pointing to #q-1
    const q1Link = screen.getByRole("link", { name: "Câu 1 đúng" });
    expect(q1Link).toHaveAttribute("href", "#q-1");
    expect(screen.queryByTestId("answer-review-locked-box")).not.toBeInTheDocument();
  });

  it("renders zero fabricated matrix cells when both questionCells and reviewItems are omitted, showing only the locked notice", () => {
    const lockedWithoutCells: ExamResultResponse = {
      attemptId: "att-no-cells",
      testId: "exam-read-no-cells",
      testTitle: "Reading Without Cells",
      skill: "READING",
      mode: "FULL",
      status: "SUBMITTED",
      totalQuestions: 13,
      correctCount: 5,
      scorePercent: 38,
      passed: false,
      passThresholdPercent: 70,
      ieltsBandEstimate: 4.5,
      answerReviewAvailable: false,
      translationEligible: false,
      partBreakdown: [
        {
          partId: "p-1",
          partNumber: 1,
          title: "Passage 1",
          correctCount: 5,
          totalCount: 13,
          percentage: 38,
          questionNumberRange: { start: 1, end: 13 },
        },
      ],
      timeSpentSeconds: 900,
      submittedAt: "2026-12-18T11:14:00.000Z",
    };

    render(<ExamResultBreakdowns result={lockedWithoutCells} />);

    expect(screen.queryByLabelText("Ma trận kết quả từng câu")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Câu \d+ (đúng|sai|bỏ trống)/)).not.toBeInTheDocument();
    expect(screen.getByTestId("answer-review-locked-box")).toBeInTheDocument();
  });
});

describe("Mock ExamResultResponse assignmentInfo & homework review lock parity", () => {
  beforeEach(() => {
    resetMockStore();
  });

  it("populates assignmentInfo and locks answerReviewAvailable + /review (403 ANSWER_LOCKED) on failed homework attempts, unlocking on pass", async () => {
    const failedAttempt = await dispatchMockRequest<ExamAttemptDetail>({
      method: "POST",
      path: "/exam-attempts",
      body: {
        testId: "exam-read-full-01",
        mode: "PART",
        partId: "part-r1-p1",
        studentAssignmentId: "sa-01",
      },
    });

    const failResult = await dispatchMockRequest<ExamResultResponse>({
      method: "POST",
      path: `/exam-attempts/${failedAttempt.attemptId}/submit`,
      body: {
        expectedRevision: 1,
        answers: { "q-r1-1": "WRONG" },
      },
    });

    expect(failResult.passed).toBe(false);
    expect(failResult.answerReviewAvailable).toBe(false);
    expect(failResult.answerReviewLockedReason).toBeTruthy();
    expect(failResult.assignmentInfo).toMatchObject({
      assignmentId: "asg-01",
      studentAssignmentId: "sa-01",
      allowRetake: true,
      maxAttempts: null,
      attemptsCount: 1,
      canRetake: true,
    });
    expect(failResult.assignmentInfo?.effectiveDeadlineAt).toBeTruthy();

    await expect(
      dispatchMockRequest({
        method: "GET",
        path: `/exam-attempts/${failedAttempt.attemptId}/review`,
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "ANSWER_LOCKED",
    });

    const passedAttempt = await dispatchMockRequest<ExamAttemptDetail>({
      method: "POST",
      path: "/exam-attempts",
      body: {
        testId: "exam-read-full-01",
        mode: "PART",
        partId: "part-r1-p1",
        studentAssignmentId: "sa-01",
      },
    });

    const passResult = await dispatchMockRequest<ExamResultResponse>({
      method: "POST",
      path: `/exam-attempts/${passedAttempt.attemptId}/submit`,
      body: {
        expectedRevision: 1,
        answers: {
          "q-r1-1": "TRUE",
          "q-r1-2": "FALSE",
          "q-r1-3": "NOT_GIVEN",
          "q-r1-4": "B",
          "q-r1-5": ["A", "C"],
        },
      },
    });

    expect(passResult.passed).toBe(true);
    expect(passResult.answerReviewAvailable).toBe(true);
    expect(passResult.attemptNumber).toBe(2);
    expect(passResult.previousCorrectCount).toBe(0);
    expect(passResult.assignmentInfo?.attemptsCount).toBe(2);

    const review = await dispatchMockRequest<ExamReviewResponse>({
      method: "GET",
      path: `/exam-attempts/${passedAttempt.attemptId}/review`,
    });
    expect(review.answerReviewAvailable).toBe(true);
    expect(review.items.length).toBeGreaterThan(0);
  });
});

describe("StudentExamResultPage RISE 4.0 Full Integration (Listening Split & Reading Passage Focus)", () => {
  beforeEach(() => {
    mockAttemptId = "att-listen-pass";
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(() =>
      Promise.resolve(),
    );
    vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders 2-column Listening 'Đáp án và transcript' workspace with wrong-only filter, timestamp seeking (±5s), answer span highlight, and plain-text fallback", async () => {
    mockAttemptId = "att-listen-pass";
    vi.spyOn(examAttemptsApi, "getResult").mockResolvedValue({
      attemptId: "att-listen-pass",
      testId: "test-l-campus",
      testTitle: "Listening Section 2: Campus Tour",
      skill: "LISTENING",
      mode: "FULL",
      status: "SUBMITTED",
      totalQuestions: 2,
      correctCount: 2,
      scorePercent: 75,
      passed: true,
      passThresholdPercent: 70,
      ieltsBandEstimate: 7.0,
      answerReviewAvailable: true,
      translationEligible: false,
      partBreakdown: [
        {
          partId: "part-l-2",
          partNumber: 2,
          title: "Section 2",
          correctCount: 1,
          totalCount: 2,
          percentage: 50,
          questionNumberRange: { start: 11, end: 12 },
        },
        {
          partId: "part-l-3",
          partNumber: 3,
          title: "Section 3",
          correctCount: 1,
          totalCount: 1,
          percentage: 100,
          questionNumberRange: { start: 21, end: 21 },
        },
      ],
      timeSpentSeconds: 540,
      submittedAt: "2026-12-18T11:14:00.000Z",
    });

    vi.spyOn(examAttemptsApi, "getReview").mockResolvedValue({
      attemptId: "att-listen-pass",
      testId: "test-l-campus",
      testTitle: "Listening Section 2: Campus Tour",
      skill: "LISTENING",
      answerReviewAvailable: true,
      parts: [
        {
          id: "part-l-2",
          partNumber: 2,
          title: "Section 2: Campus Tour",
          audioAsset: {
            assetId: "aud-campus-2",
            playbackUrl: "/audio/ielts-listening-section2.wav",
            durationSeconds: 460,
            allowPause: true,
            allowSeek: true,
          },
          transcript:
            "[00:00] Welcome everyone, [Q11]we'll begin right here at the student centre[/Q11].\n[00:42] About ID cards: [Q12]collect them from the library desk[/Q12].",
        },
        {
          id: "part-l-3",
          partNumber: 3,
          title: "Section 3: Research Tutorial",
          transcript:
            "[Teacher Only Transcript] Professor Hall proposed recruiting local volunteers.",
        },
      ],
      items: [
        {
          questionId: "11",
          partId: "part-l-2",
          partNumber: 2,
          questionNumber: 11,
          questionType: "MULTIPLE_CHOICE_SINGLE",
          prompt: "The campus tour begins at",
          options: [
            { key: "A", text: "the main library" },
            { key: "B", text: "the student centre" },
          ],
          studentAnswer: "B",
          correctAnswer: "B",
          isCorrect: true,
          explanation: "Buổi tham quan bắt đầu ở student centre.",
        },
        {
          questionId: "12",
          partId: "part-l-2",
          partNumber: 2,
          questionNumber: 12,
          questionType: "MULTIPLE_CHOICE_SINGLE",
          prompt: "New students can collect their ID cards",
          options: [
            { key: "A", text: "on the first day" },
            { key: "C", text: "from the library desk" },
          ],
          studentAnswer: "A",
          correctAnswer: "C",
          isCorrect: false,
          explanation: "Thẻ nhận ở quầy thư viện.",
        },
      ],
    });

    renderPage(<StudentExamResultPage />);

    expect(
      await screen.findByRole("heading", { name: "Đáp án và transcript" }),
    ).toBeInTheDocument();

    const reviewList = screen.getByTestId("answer-review-list");
    const q11Row = document.getElementById("q-11")!;
    const q12Row = document.getElementById("q-12")!;
    expect(q11Row).not.toBeNull();
    expect(q12Row).not.toBeNull();

    // Already-correct Q11 hides "Bạn chọn" noise, while wrong Q12 shows "Bạn chọn" + full option labels
    expect(within(q11Row).queryByText("Bạn chọn")).not.toBeInTheDocument();
    expect(within(q11Row).getByText("B the student centre")).toBeInTheDocument();
    expect(within(q12Row).getByText("Bạn chọn")).toBeInTheDocument();
    expect(within(q12Row).getByText("A on the first day")).toBeInTheDocument();
    expect(within(q12Row).getByText("C from the library desk")).toBeInTheDocument();

    // Clicking "Nghe lại đoạn này" on Q12 seeks player to 00:42 and highlights #tx-12
    fireEvent.click(within(q12Row).getByRole("button", { name: /Nghe lại đoạn này/i }));
    expect(await screen.findByText("00:42 / 07:40")).toBeInTheDocument();
    expect(document.getElementById("tx-12")).not.toBeNull();

    // +5s and -5s controls update playback position cleanly
    fireEvent.click(screen.getByRole("button", { name: /Tới 5 giây/i }));
    expect(screen.getByText("00:47 / 07:40")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Lùi 5 giây/i }));
    expect(screen.getByText("00:42 / 07:40")).toBeInTheDocument();

    // Wrong-only filter hides Q11 and keeps Q12
    fireEvent.click(screen.getByRole("button", { name: /Chỉ câu sai \(1\)/i }));
    expect(within(reviewList).queryByText("The campus tour begins at")).not.toBeInTheDocument();
    expect(
      within(reviewList).getByText("New students can collect their ID cards"),
    ).toBeInTheDocument();

    // Switching to Section 3 renders plain-text transcript fallback cleanly
    fireEvent.click(screen.getByRole("tab", { name: /Section 3/i }));
    expect(
      await screen.findByText(/Professor Hall proposed recruiting local volunteers/i),
    ).toBeInTheDocument();
  });

  it("renders RISE 4.0 Reading 'Đáp án và giải thích' with Matching Headings option labels and switches Passage tab on 'Xem trong bài đọc'", async () => {
    mockAttemptId = "att-read-multi";
    vi.spyOn(examAttemptsApi, "getResult").mockResolvedValue({
      attemptId: "att-read-multi",
      testId: "test-r-full",
      testTitle: "Reading Full Test 3",
      skill: "READING",
      mode: "FULL",
      status: "SUBMITTED",
      totalQuestions: 2,
      correctCount: 1,
      scorePercent: 75,
      passed: true,
      passThresholdPercent: 70,
      ieltsBandEstimate: 7.0,
      answerReviewAvailable: true,
      translationEligible: true,
      partBreakdown: [
        {
          partId: "part-r-1",
          partNumber: 1,
          title: "Passage 1",
          correctCount: 1,
          totalCount: 1,
          percentage: 100,
          questionNumberRange: { start: 1, end: 1 },
        },
        {
          partId: "part-r-2",
          partNumber: 2,
          title: "Passage 2",
          correctCount: 0,
          totalCount: 1,
          percentage: 0,
          questionNumberRange: { start: 14, end: 14 },
        },
      ],
      timeSpentSeconds: 3300,
      submittedAt: "2026-12-18T11:14:00.000Z",
    });

    vi.spyOn(examAttemptsApi, "getReview").mockResolvedValue({
      attemptId: "att-read-multi",
      testId: "test-r-full",
      testTitle: "Reading Full Test 3",
      skill: "READING",
      answerReviewAvailable: true,
      parts: [
        {
          id: "part-r-1",
          partNumber: 1,
          title: "Passage 1: Urban Bees",
          passageTitle: "Passage 1: Urban Bees",
          passageHtml: "<p>Bees thrive on city rooftops.</p>",
        },
        {
          id: "part-r-2",
          partNumber: 2,
          title: "Passage 2: Night Trains",
          passageTitle: "Passage 2: Night Trains",
          passageHtml: "<p>European sleeper trains returned.</p>",
        },
      ],
      items: [
        {
          questionId: "1",
          partId: "part-r-1",
          partNumber: 1,
          questionNumber: 1,
          questionType: "MATCHING_HEADINGS",
          prompt: "Paragraph A",
          options: [
            { key: "i", text: "A lesson in where food comes from" },
            { key: "v", text: "A hobby moves to the city" },
          ],
          studentAnswer: "v",
          correctAnswer: ["v"],
          isCorrect: true,
          explanation: "Đoạn A kể việc nuôi ong chuyển lên mái nhà thành phố.",
        },
        {
          questionId: "14",
          partId: "part-r-2",
          partNumber: 2,
          questionNumber: 14,
          questionType: "TRUE_FALSE_NOT_GIVEN",
          prompt: "Most sleeper trains lowered track fees.",
          studentAnswer: "TRUE",
          correctAnswer: "NOT_GIVEN",
          isCorrect: false,
          explanation: "Bài không nêu việc giảm phí đường ray.",
        },
      ],
    });

    vi.spyOn(readingTranslationsApi, "getEligibility").mockResolvedValue({
      testId: "test-r-full",
      testTitle: "Reading Full Test 3",
      passThresholdPercent: 70,
      fullTestPassed: true,
      passages: [
        {
          passageId: "part-r-1",
          partNumber: 1,
          passageTitle: "Passage 1: Urban Bees",
          eligible: true,
          status: "UNLOCKED",
        },
      ],
    });

    const { container } = renderPage(<StudentExamResultPage />);

    expect(
      await screen.findByRole("heading", { name: "Đáp án và giải thích" }),
    ).toBeInTheDocument();

    // Shared option key+text formatted cleanly ("v  A hobby moves to the city") and NOT_GIVEN -> "NOT GIVEN"
    expect(
      (await screen.findAllByText("v A hobby moves to the city")).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("NOT GIVEN")).toBeInTheDocument();

    // Initially Passage 1 is active (block) and Passage 2 is hidden
    const p2Container = container.querySelector('[data-reading-passage-id="part-r-2"]')!;
    expect(p2Container.className).toContain("hidden");

    // Clicking "Xem trong bài đọc" on Q14 switches active passage to Passage 2!
    const q14Article = document.getElementById("q-14")!;
    fireEvent.click(within(q14Article).getByRole("button", { name: /Xem trong bài đọc/i }));

    await waitFor(() => {
      expect(p2Container.className).toContain("block");
    });
  });

  it("handles async cross-section signed audio pendingSeek autoplay, pauses shared audio on tab switch, shows direct-URL error alerts, and omits 0-question parts", async () => {
    mockAttemptId = "att-listen-cross";
    let resolveS2Playback!: (val: {
      assetId: string;
      streamUrl: string;
      mimeType: string;
      expiresAt: string;
      durationSeconds: number;
    }) => void;

    vi.spyOn(mediaApi, "getAudioPlayback").mockImplementation(
      (assetId: string) => {
        if (assetId === "aud-signed-2") {
          return new Promise((resolve) => {
            resolveS2Playback = resolve;
          });
        }
        return Promise.resolve({
          assetId,
          streamUrl: "/audio/ielts-listening-section1.wav",
          mimeType: "audio/wav",
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          durationSeconds: 300,
        });
      },
    );

    const playSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "play")
      .mockImplementation(() => Promise.resolve());
    const pauseSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});

    vi.spyOn(examAttemptsApi, "getResult").mockResolvedValue({
      attemptId: "att-listen-cross",
      testId: "test-l-cross",
      testTitle: "Listening Multi-Section Async",
      skill: "LISTENING",
      mode: "FULL",
      status: "SUBMITTED",
      totalQuestions: 2,
      correctCount: 2,
      scorePercent: 100,
      passed: true,
      passThresholdPercent: 70,
      ieltsBandEstimate: 8.5,
      answerReviewAvailable: true,
      translationEligible: false,
      partBreakdown: [
        {
          partId: "sec-1",
          partNumber: 1,
          title: "Section 1",
          correctCount: 1,
          totalCount: 1,
          percentage: 100,
          questionNumberRange: { start: 1, end: 1 },
        },
        {
          partId: "sec-2",
          partNumber: 2,
          title: "Section 2",
          correctCount: 1,
          totalCount: 1,
          percentage: 100,
          questionNumberRange: { start: 11, end: 11 },
        },
        {
          partId: "sec-empty",
          partNumber: 3,
          title: "Section 3 Empty",
          correctCount: 0,
          totalCount: 0,
          percentage: 0,
          questionNumberRange: { start: 1, end: 1 },
        },
      ],
      timeSpentSeconds: 400,
      submittedAt: "2026-12-18T11:14:00.000Z",
    });

    vi.spyOn(examAttemptsApi, "getReview").mockResolvedValue({
      attemptId: "att-listen-cross",
      testId: "test-l-cross",
      testTitle: "Listening Multi-Section Async",
      skill: "LISTENING",
      answerReviewAvailable: true,
      parts: [
        {
          id: "sec-1",
          partNumber: 1,
          title: "Section 1",
          audioAsset: {
            assetId: "",
            playbackUrl: "/audio/shared.wav",
            durationSeconds: 300,
          },
          transcript: "[00:10] Intro [Q1]desk[/Q1].",
        },
        {
          id: "sec-2",
          partNumber: 2,
          title: "Section 2",
          audioAsset: {
            assetId: "aud-signed-2",
            durationSeconds: 400,
          },
          transcript: "[01:05] Tour [Q11]atrium[/Q11].",
        },
      ],
      items: [
        {
          questionId: "1",
          partId: "sec-1",
          partNumber: 1,
          questionNumber: 1,
          questionType: "SHORT_ANSWER",
          prompt: "Where?",
          studentAnswer: "desk",
          correctAnswer: "desk",
          isCorrect: true,
        },
        {
          questionId: "11",
          partId: "sec-2",
          partNumber: 2,
          questionNumber: 11,
          questionType: "SHORT_ANSWER",
          prompt: "Start?",
          studentAnswer: "atrium",
          correctAnswer: "atrium",
          isCorrect: true,
        },
      ],
    });

    const { container } = renderPage(<StudentExamResultPage />);
    await screen.findByRole("heading", { name: "Đáp án và transcript" });

    // 0-question Section 3 Empty is omitted from Breakdowns
    expect(screen.queryByText("Section 3 Empty")).not.toBeInTheDocument();

    // Direct-URL audio error with empty assetId surfaces alert
    const sec1Audio = container.querySelector("audio")!;
    fireEvent.error(sec1Audio);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Không thể phát audio/i,
    );

    // Click "Nghe lại đoạn này" on Q11 (Section 2) while signed URL is still loading
    playSpy.mockClear();
    pauseSpy.mockClear();
    const q11Row = document.getElementById("q-11")!;
    fireEvent.click(
      within(q11Row).getByRole("button", { name: /Nghe lại đoạn này/i }),
    );

    // Switching away from Section 1 paused previous audio element
    expect(pauseSpy).toHaveBeenCalled();

    // Before signed URL resolves, clicking Play does NOT fake-flip button to "Tạm dừng"
    const playBtnWhileLoading = screen.getByRole("button", { name: "Phát" });
    fireEvent.click(playBtnWhileLoading);
    expect(screen.getByRole("button", { name: "Phát" })).toBeInTheDocument();

    // Now resolve signed URL for Section 2 -> deferred pendingSeek applies 01:05 and autoPlays!
    resolveS2Playback({
      assetId: "aud-signed-2",
      streamUrl: "/audio/ielts-listening-section2.wav",
      mimeType: "audio/wav",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      durationSeconds: 400,
    });

    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText("01:05 / 06:40")).toBeInTheDocument();
  });
});
