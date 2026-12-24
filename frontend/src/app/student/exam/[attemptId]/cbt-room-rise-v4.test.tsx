import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentExamAttemptPage from "./page";
import StudentExamResultPage from "./result/page";
import TeacherQuestionBankPage from "@/app/teacher/question-bank/page";
import TeacherNewExamTestPage from "@/app/teacher/question-bank/new/page";
import { examAttemptsApi, teacherExamTestsApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/error";
import type {
  ExamAttemptDetail,
  ExamResultResponse,
  ExamReviewResponse,
  ExamTestSummary,
} from "@/lib/api/types";

let mockParams: Record<string, string> = {};
let mockSearchParamsString = "";
const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => mockParams,
  useSearchParams: () => new URLSearchParams(mockSearchParamsString),
  useRouter: () => ({ push: mockPush, replace: mockReplace, refresh: vi.fn() }),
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

const HEADING_OPTIONS = [
  { key: "i", text: "Ancient canal construction" },
  { key: "ii", text: "Urban pollinator habitats" },
  { key: "iii", text: "Thermal glass design" },
  { key: "iv", text: "Hydroponic nutrient cycles" },
  { key: "v", text: "Solar storage limits" },
  { key: "vi", text: "Community rooftop gardens" },
];

function buildMatchingHeadingsAttempt(overrides?: Partial<ExamAttemptDetail>): ExamAttemptDetail {
  const now = Date.now();
  return {
    attemptId: "att-mh-1",
    testId: "test-mh-1",
    testTitle: "Reading Headings Test",
    skill: "READING",
    mode: "PART",
    partId: "part-mh-1",
    status: "IN_PROGRESS",
    revision: 1,
    startedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 1_800_000).toISOString(),
    serverTime: new Date(now).toISOString(),
    remainingSeconds: 1800,
    durationSeconds: 1800,
    attemptOrdinal: 1,
    answers: {},
    flaggedQuestionIds: [],
    lockedCorrectQuestionIds: [],
    totalQuestions: 6,
    answeredCount: 0,
    parts: [
      {
        id: "part-mh-1",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Passage 1",
        passageTitle: "Passage 1: Green Cities",
        passageHtml: "",
        paragraphs: [
          { label: "A", text: "Cities across Europe have dug new water channels for cooling." },
          { label: "B", text: "Bees increasingly settle on flower strips along balconies." },
          { label: "C", text: "Triple-glazed panes trap winter heat indoors." },
          { label: "D", text: "Indoor towers circulate mineral-rich water to roots." },
          { label: "E", text: "Large battery farms struggle during multi-day clouds." },
          { label: "F", text: "Neighbors cultivate vegetables above apartment blocks." },
        ],
        questionCount: 6,
        questionNumberRange: { start: 1, end: 6 },
        questionGroups: [
          {
            id: "grp-mh-1",
            partId: "part-mh-1",
            groupNumber: 1,
            title: "Questions 1–6",
            instructionHtml: "<p>Choose the correct heading for each paragraph A–F.</p>",
            questionType: "MATCHING_HEADINGS",
            questionNumberStart: 1,
            questionNumberEnd: 6,
            sharedOptions: HEADING_OPTIONS,
            questions: ["A", "B", "C", "D", "E", "F"].map((letter, idx) => ({
              id: `q-mh-${idx + 1}`,
              groupId: "grp-mh-1",
              questionNumber: idx + 1,
              prompt: `Paragraph ${letter}`,
              questionType: "MATCHING_HEADINGS" as const,
            })),
          },
        ],
      },
    ],
    ...overrides,
  };
}

function buildListeningAttempt(overrides?: Partial<ExamAttemptDetail>): ExamAttemptDetail {
  const now = Date.now();
  return {
    attemptId: "att-list-ord",
    testId: "test-list-ord",
    testTitle: "Listening Section 1",
    skill: "LISTENING",
    mode: "PART",
    partId: "sec-1",
    studentAssignmentId: "sa-strict-1",
    strictExamMode: true,
    status: "IN_PROGRESS",
    revision: 1,
    startedAt: new Date(now - 30_000).toISOString(),
    expiresAt: new Date(now + 1_200_000).toISOString(),
    serverTime: new Date(now).toISOString(),
    remainingSeconds: 1200,
    durationSeconds: 1200,
    attemptOrdinal: 1,
    answers: {},
    flaggedQuestionIds: [],
    lockedCorrectQuestionIds: [],
    totalQuestions: 1,
    answeredCount: 0,
    parts: [
      {
        id: "sec-1",
        partNumber: 1,
        partType: "SECTION",
        title: "Section 1",
        audioAsset: {
          assetId: "aud-1",
          playbackUrl: "https://cdn.example.com/section1.mp3",
          durationSeconds: 300,
          allowPause: true,
          allowSeek: false,
        },
        questionCount: 1,
        questionNumberRange: { start: 1, end: 1 },
        questionGroups: [
          {
            id: "grp-l-1",
            partId: "sec-1",
            groupNumber: 1,
            title: "Questions 1",
            instructionHtml: "<p>Write one word.</p>",
            questionType: "NOTE_COMPLETION",
            questionNumberStart: 1,
            questionNumberEnd: 1,
            questions: [
              {
                id: "q-l-1",
                groupId: "grp-l-1",
                questionNumber: 1,
                prompt: "Meeting room:",
                questionType: "NOTE_COMPLETION",
                maxWords: 2,
              },
            ],
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("RISE 4.0 CBT Room 2.0 (PhongThi) & Screen 20 (GVKhoDe)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    mockParams = {};
    mockSearchParamsString = "";
    mockPush.mockReset();
    mockReplace.mockReset();
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(() =>
      Promise.resolve(),
    );
    vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. Wrong-Only Retry renders lockedCorrectQuestionIds disabled with 'Đã đúng ở lần trước', leaving wrong/blank questions editable", async () => {
    const now = Date.now();
    const attempt: ExamAttemptDetail = {
      attemptId: "att-retry-1",
      testId: "test-r-retry",
      testTitle: "Reading Retry Test",
      skill: "READING",
      mode: "PART",
      partId: "p-retry",
      status: "IN_PROGRESS",
      revision: 1,
      startedAt: new Date(now - 30_000).toISOString(),
      expiresAt: new Date(now + 1_200_000).toISOString(),
      serverTime: new Date(now).toISOString(),
      remainingSeconds: 1200,
      durationSeconds: 1200,
      attemptOrdinal: 2,
      retryFromAttemptId: "att-prev-1",
      lockedCorrectQuestionIds: ["q-r-1"],
      answers: { "q-r-1": "TRUE", "q-r-2": "" },
      flaggedQuestionIds: [],
      totalQuestions: 2,
      answeredCount: 1,
      parts: [
        {
          id: "p-retry",
          partNumber: 1,
          partType: "PASSAGE",
          title: "Passage 1",
          passageTitle: "Passage 1: Solar Tiles",
          passageHtml: "<p>Solar tiles generate clean power across roofs.</p>",
          questionCount: 2,
          questionNumberRange: { start: 1, end: 2 },
          questionGroups: [
            {
              id: "grp-r",
              partId: "p-retry",
              groupNumber: 1,
              instructionHtml: "<p>TRUE / FALSE / NOT GIVEN</p>",
              questionType: "TRUE_FALSE_NOT_GIVEN",
              questionNumberStart: 1,
              questionNumberEnd: 2,
              questions: [
                {
                  id: "q-r-1",
                  groupId: "grp-r",
                  questionNumber: 1,
                  prompt: "Solar tiles produce electricity.",
                  questionType: "TRUE_FALSE_NOT_GIVEN",
                },
                {
                  id: "q-r-2",
                  groupId: "grp-r",
                  questionNumber: 2,
                  prompt: "Tiles are free for homeowners.",
                  questionType: "TRUE_FALSE_NOT_GIVEN",
                },
              ],
            },
          ],
        },
      ],
    };

    vi.spyOn(examAttemptsApi, "getById").mockResolvedValue(attempt);
    mockParams = { attemptId: "att-retry-1" };

    renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByText("Solar tiles produce electricity.")).toBeInTheDocument();

    const q1Card = screen.getByTestId("exam-question-1");
    const q2Card = screen.getByTestId("exam-question-2");

    expect(within(q1Card).getByText("Đã đúng ở lần trước")).toBeInTheDocument();
    within(q1Card)
      .getAllByRole("radio")
      .forEach((radio) => expect(radio).toBeDisabled());

    within(q2Card)
      .getAllByRole("radio")
      .forEach((radio) => expect(radio).not.toBeDisabled());

    const lockedNavBtn = screen.getByRole("button", { name: /Đi tới câu 1.*đã đúng/i });
    expect(lockedNavBtn).toHaveAttribute("data-locked-correct", "true");
    expect(screen.getByText(/Lần 2/i)).toBeInTheDocument();

    // 3-way Exam Room Theme Switcher (Sáng | Tối | Bảo vệ mắt)
    const themeGroup = screen.getByTestId("exam-theme-switcher");
    fireEvent.click(within(themeGroup).getByRole("button", { name: "Tối" }));
    expect(document.querySelector(".exam-dark-room")).not.toBeNull();
    fireEvent.click(within(themeGroup).getByRole("button", { name: "Bảo vệ mắt" }));
    expect(document.querySelector(".exam-eye-room")).not.toBeNull();
    fireEvent.click(within(themeGroup).getByRole("button", { name: "Sáng" }));
    expect(document.querySelector(".exam-light-room")).not.toBeNull();
  });

  it("2. ?view=review renders header <CbtScoreRingPopover /> (7.0 Band), inline wrong strikethrough + [Sai] + correct answer, expandable Giải thích ▾, and gates locked 403 reviews", async () => {
    const attempt = buildMatchingHeadingsAttempt({
      attemptId: "att-review-open",
      status: "SUBMITTED",
      attemptOrdinal: 1,
      totalQuestions: 2,
      answeredCount: 2,
      answers: { "q-r-1": "TRUE", "q-r-2": "FALSE" },
      parts: [
        {
          id: "p-rev",
          partNumber: 1,
          partType: "PASSAGE",
          title: "Passage 1",
          passageTitle: "Passage 1: Night Trains",
          passageHtml: "<p>Sleeper trains connect Vienna and Paris.</p>",
          questionCount: 2,
          questionNumberRange: { start: 1, end: 2 },
          questionGroups: [
            {
              id: "grp-rev",
              partId: "p-rev",
              groupNumber: 1,
              instructionHtml: "<p>TFNG</p>",
              questionType: "TRUE_FALSE_NOT_GIVEN",
              questionNumberStart: 1,
              questionNumberEnd: 2,
              questions: [
                {
                  id: "q-r-1",
                  groupId: "grp-rev",
                  questionNumber: 1,
                  prompt: "Trains run overnight.",
                  questionType: "TRUE_FALSE_NOT_GIVEN",
                },
                {
                  id: "q-r-2",
                  groupId: "grp-rev",
                  questionNumber: 2,
                  prompt: "Tickets are subsidized by rail unions.",
                  questionType: "TRUE_FALSE_NOT_GIVEN",
                },
              ],
            },
          ],
        },
      ],
    });

    const result: ExamResultResponse = {
      attemptId: "att-review-open",
      testId: "test-mh-1",
      testTitle: "Reading Headings Test",
      skill: "READING",
      mode: "FULL",
      status: "SUBMITTED",
      totalQuestions: 40,
      correctCount: 30,
      scorePercent: 75,
      passed: true,
      passThresholdPercent: 70,
      ieltsBandEstimate: 7.0,
      answerReviewAvailable: true,
      translationEligible: true,
      attemptNumber: 1,
      partBreakdown: [],
      questionCells: [
        {
          questionId: "q-r-1",
          questionNumber: 1,
          partId: "p-rev",
          partNumber: 1,
          questionType: "TRUE_FALSE_NOT_GIVEN",
          status: "correct",
        },
        {
          questionId: "q-r-2",
          questionNumber: 2,
          partId: "p-rev",
          partNumber: 1,
          questionType: "TRUE_FALSE_NOT_GIVEN",
          status: "wrong",
        },
      ],
      timeSpentSeconds: 2100,
      submittedAt: "2026-12-19T08:00:00.000Z",
    };

    const review: ExamReviewResponse = {
      attemptId: "att-review-open",
      testId: "test-mh-1",
      testTitle: "Reading Headings Test",
      skill: "READING",
      answerReviewAvailable: true,
      parts: [
        {
          id: "p-rev",
          partNumber: 1,
          title: "Passage 1",
          passageTitle: "Passage 1: Night Trains",
          passageHtml: "<p>Sleeper trains connect Vienna and Paris.</p>",
        },
      ],
      items: [
        {
          questionId: "q-r-1",
          partId: "p-rev",
          partNumber: 1,
          questionNumber: 1,
          questionType: "TRUE_FALSE_NOT_GIVEN",
          prompt: "Trains run overnight.",
          studentAnswer: "TRUE",
          correctAnswer: "TRUE",
          isCorrect: true,
          explanation: "Đoạn 1 nêu rõ tàu chạy ban đêm.",
        },
        {
          questionId: "q-r-2",
          partId: "p-rev",
          partNumber: 1,
          questionNumber: 2,
          questionType: "TRUE_FALSE_NOT_GIVEN",
          prompt: "Tickets are subsidized by rail unions.",
          studentAnswer: "FALSE",
          correctAnswer: "NOT_GIVEN",
          isCorrect: false,
          explanation: "Bài đọc không đề cập đến trợ giá từ công đoàn đường sắt.",
        },
      ],
    };

    vi.spyOn(examAttemptsApi, "getById").mockResolvedValue(attempt);
    vi.spyOn(examAttemptsApi, "getResult").mockResolvedValue(result);
    vi.spyOn(examAttemptsApi, "getReview").mockResolvedValue(review);

    mockParams = { attemptId: "att-review-open" };
    mockSearchParamsString = "view=review";

    const firstRender = renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByText("Xem lại bài đã đạt")).toBeInTheDocument();
    expect(screen.queryByTestId("exam-submit-open-btn")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Về trang kết quả/i })).toHaveAttribute(
      "href",
      "/student/exam/att-review-open/result",
    );

    // Header score ring popover
    const trigger = await screen.findByTestId("cbt-score-ring-trigger");
    expect(trigger).toHaveTextContent(/7\.0/);
    expect(trigger).toHaveTextContent(/Đạt/);
    fireEvent.click(trigger);

    const popover = await screen.findByTestId("cbt-score-ring-popover");
    expect(within(popover).getByText(/7\.0/)).toBeInTheDocument();
    expect(within(popover).getByText(/Đúng 30 câu|Đúng 1 câu/i)).toBeInTheDocument();

    // Inline wrong strikethrough + [Sai] + bold correct answer + collapsible Giải thích ▾
    const q2Card = screen.getByTestId("exam-question-2");
    const reviewBar = within(q2Card).getByTestId("inline-review-2");
    expect(within(reviewBar).getByText("Sai")).toBeInTheDocument();
    const wrongStrike = within(reviewBar).getByText("FALSE");
    expect(wrongStrike.className).toContain("line-through");
    expect(within(reviewBar).getByText("NOT GIVEN")).toBeInTheDocument();

    expect(
      within(q2Card).queryByText(/công đoàn đường sắt/i),
    ).not.toBeInTheDocument();
    fireEvent.click(within(q2Card).getByRole("button", { name: /Giải thích/i }));
    expect(
      await within(q2Card).findByText(/công đoàn đường sắt/i),
    ).toBeInTheDocument();

    firstRender.unmount();

    // Test 3-way locked review when server returns 403 ANSWER_LOCKED
    vi.spyOn(examAttemptsApi, "getReview").mockRejectedValueOnce(
      new ApiError({
        statusCode: 403,
        code: "ANSWER_LOCKED",
        message: "Đáp án đang khóa.",
      }),
    );
    mockParams = { attemptId: "att-review-locked" };
    const lockedRender = renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByText(/Chưa mở khóa xem lại bài làm/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Về trang kết quả/i })).toHaveAttribute(
      "href",
      "/student/exam/att-review-locked/result",
    );
    lockedRender.unmount();

    // Non-403 review error (e.g. 500) must render retry state instead of locked card
    const retryReviewSpy = vi.spyOn(examAttemptsApi, "getReview");
    retryReviewSpy.mockClear();
    retryReviewSpy
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 500,
          code: "INTERNAL_ERROR",
          message: "Lỗi máy chủ tạm thời.",
        }),
      )
      .mockResolvedValueOnce(review);
    mockParams = { attemptId: "att-review-500" };
    renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByText(/Lỗi máy chủ tạm thời/i)).toBeInTheDocument();
    expect(screen.queryByText(/Chưa mở khóa xem lại bài làm/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Thử lại/i }));
    await waitFor(() => {
      expect(retryReviewSpy).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText("Xem lại bài đã đạt")).toBeInTheDocument();
  });

  it("3. Ghi chú [N] toggle opens <CbtNotesDrawer /> listing passage notes with jump-to-quote, inline edit, and delete", async () => {
    const attempt = buildMatchingHeadingsAttempt({
      attemptId: "att-notes-1",
      parts: [
        {
          id: "part-n-1",
          partNumber: 1,
          partType: "PASSAGE",
          title: "Passage 1",
          passageTitle: "Passage 1: Solar Cities",
          passageHtml: "<p>Urban rooftops absorb substantial solar radiation daily.</p>",
          questionCount: 1,
          questionNumberRange: { start: 1, end: 1 },
          questionGroups: [],
        },
      ],
    });
    vi.spyOn(examAttemptsApi, "getById").mockResolvedValue(attempt);
    mockParams = { attemptId: "att-notes-1" };

    renderWithQuery(<StudentExamAttemptPage />);
    const passagePara = await screen.findByText(/Urban rooftops absorb substantial/i);

    // Select "solar radiation" and save a Note
    const textNode = passagePara.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 34);
    range.setEnd(textNode, 49);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    fireEvent.mouseUp(passagePara);

    const selMenu = await screen.findByTestId("reading-selection-menu");
    fireEvent.click(within(selMenu).getByRole("button", { name: /^Note$/i }));

    const notePopover = await screen.findByTestId("reading-note-popover");
    fireEvent.change(within(notePopover).getByRole("textbox"), {
      target: { value: "Key phrase about heat islands" },
    });
    fireEvent.click(within(notePopover).getByRole("button", { name: /Lưu ghi chú/i }));

    // Open collapsible right-side CbtNotesDrawer from black header Ghi chú [1]
    const drawerBtn = await screen.findByTestId("cbt-notes-drawer-toggle");
    expect(drawerBtn).toHaveTextContent(/Ghi chú\s*\[?1\]?/);
    fireEvent.click(drawerBtn);

    const drawer = await screen.findByTestId("cbt-notes-drawer");
    expect(within(drawer).getByText(/solar radiation/i)).toBeInTheDocument();
    expect(within(drawer).getByText("Key phrase about heat islands")).toBeInTheDocument();

    // Jump to quote
    fireEvent.click(within(drawer).getByRole("button", { name: /solar radiation/i }));

    // Inline Edit note
    fireEvent.click(within(drawer).getByRole("button", { name: /^Sửa$/i }));
    const editBox = within(drawer).getByRole("textbox");
    fireEvent.change(editBox, { target: { value: "Updated heat island note" } });
    fireEvent.click(within(drawer).getByRole("button", { name: /^Lưu$/i }));
    expect(await within(drawer).findByText("Updated heat island note")).toBeInTheDocument();

    // Delete note
    fireEvent.click(within(drawer).getByRole("button", { name: /^Xóa$/i }));
    await waitFor(() => {
      expect(within(drawer).queryByText("Updated heat island note")).not.toBeInTheDocument();
    });
  });

  it("4. MATCHING_HEADINGS paragraphs A..F accept heading assignment via click-picker and drag-drop, syncing bidirectionally with right-pane answers", async () => {
    vi.spyOn(examAttemptsApi, "getById").mockResolvedValue(buildMatchingHeadingsAttempt());
    mockParams = { attemptId: "att-mh-1" };

    renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByTestId("matching-headings-passage")).toBeInTheDocument();

    // Click-to-assign on Paragraph A dropzone (non-interactive wrapper with sibling buttons — no nested button!)
    const dropzoneA = screen.getByTestId("heading-dropzone-A");
    expect(dropzoneA.getAttribute("role")).toBeNull();
    expect(dropzoneA).toHaveTextContent(/Kéo hoặc chọn tiêu đề vào đây/i);
    fireEvent.click(
      within(dropzoneA).getByRole("button", {
        name: /Chọn hoặc thả tiêu đề cho đoạn A/i,
      }),
    );
    fireEvent.click(
      await screen.findByTestId("heading-picker-option-A-i"),
    );

    expect(dropzoneA).toHaveTextContent(/i\s*—\s*Ancient canal construction/i);
    // Clear button is a sibling inside dropzoneA, never nested inside another button
    expect(dropzoneA.querySelector("button button")).toBeNull();
    const clearBtnA = within(dropzoneA).getByRole("button", {
      name: /Bỏ tiêu đề câu 1/i,
    });
    expect(clearBtnA).toBeInTheDocument();
    fireEvent.click(clearBtnA);
    expect(dropzoneA).toHaveTextContent(/Kéo hoặc chọn tiêu đề vào đây/i);
    fireEvent.click(
      within(dropzoneA).getByRole("button", {
        name: /Chọn hoặc thả tiêu đề cho đoạn A/i,
      }),
    );
    fireEvent.click(await screen.findByTestId("heading-picker-option-A-i"));
    expect(dropzoneA).toHaveTextContent(/i\s*—\s*Ancient canal construction/i);

    // Synced to right-pane select for Question 1
    const q1Card = screen.getByTestId("exam-question-1");
    expect(within(q1Card).getByRole("combobox")).toHaveValue("i");

    // Drag-and-drop heading ii onto Paragraph B dropzone
    const chipIi = screen.getByTestId("heading-bank-chip-ii");
    const dropzoneB = screen.getByTestId("heading-dropzone-B");
    const dt = {
      data: {} as Record<string, string>,
      setData(type: string, val: string) {
        this.data[type] = val;
      },
      getData(type: string) {
        return this.data[type] ?? "";
      },
    };
    fireEvent.dragStart(chipIi, { dataTransfer: dt });
    fireEvent.dragOver(dropzoneB, { dataTransfer: dt });
    fireEvent.drop(dropzoneB, { dataTransfer: dt });

    expect(dropzoneB).toHaveTextContent(/ii\s*—\s*Urban pollinator habitats/i);
    const q2Card = screen.getByTestId("exam-question-2");
    expect(within(q2Card).getByRole("combobox")).toHaveValue("ii");

    // Reverse sync: changing right-pane Q3 select updates Paragraph C dropzone
    const q3Card = screen.getByTestId("exam-question-3");
    fireEvent.change(within(q3Card).getByRole("combobox"), {
      target: { value: "iii" },
    });
    expect(screen.getByTestId("heading-dropzone-C")).toHaveTextContent(
      /iii\s*—\s*Thermal glass design/i,
    );
  });

  it("refreshes a stale tab after a rejected submit and waits for confirmation again", async () => {
    const attempt = buildListeningAttempt({ attemptId: "att-stale-submit" });
    mockParams = { attemptId: attempt.attemptId };
    vi.spyOn(examAttemptsApi, "getById").mockResolvedValueOnce(attempt)
      .mockResolvedValue({ ...attempt, revision: 2, answers: { "q-l-1": "SH7492" } });
    const submit = vi.spyOn(examAttemptsApi, "submit").mockRejectedValue(
      new ApiError({ statusCode: 409, code: "ANSWERS_REVISION_CONFLICT", message: "Conflict" }),
    );
    renderWithQuery(<StudentExamAttemptPage />);
    fireEvent.click(await screen.findByTestId("exam-submit-open-btn"));
    fireEvent.click(await screen.findByRole("button", { name: /Xác nhận nộp bài/i }));
    expect(await screen.findByText(/Bài đã thay đổi ở tab khác/)).toBeVisible();
    expect(screen.getByRole("textbox")).toHaveValue("SH7492");
    expect(submit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("exam-submit-open-btn"));
    fireEvent.click(await screen.findByRole("button", { name: /Xác nhận nộp bài/i }));
    await waitFor(() => expect(submit.mock.calls[1]?.[1]).toMatchObject({
      expectedRevision: 2, answers: { "q-l-1": "SH7492" },
    }));
  });

  it("stays in the room after a failed save, syncs on reconnect and returns to assignments", async () => {
    const attempt = buildListeningAttempt({ attemptOrdinal: 1 });
    mockParams = { attemptId: attempt.attemptId };
    vi.spyOn(examAttemptsApi, "getById").mockResolvedValue(attempt);
    const save = vi.spyOn(examAttemptsApi, "saveAnswers")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({
        attemptId: attempt.attemptId, revision: 2, answeredCount: 1,
        savedAt: attempt.serverTime, serverTime: attempt.serverTime, remainingSeconds: 1100,
      });
    renderWithQuery(<StudentExamAttemptPage />);
    const answer = within(await screen.findByTestId("exam-question-1")).getByRole("textbox");
    fireEvent.change(answer, { target: { value: "SH7492" } });
    const exit = screen.getByRole("button", { name: "Lưu và thoát" });
    fireEvent.click(exit);
    expect(await screen.findByText(/Bạn vẫn đang ở trong bài/)).toBeVisible();
    expect(mockPush).not.toHaveBeenCalled();
    expect(answer).toHaveValue("SH7492");
    fireEvent(window, new Event("online"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[1].answers).toEqual(save.mock.calls[0]?.[1].answers);
    fireEvent.click(exit);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/student/assignments"));
  });

  it("5. Listening attemptOrdinal === 1 hides seek/±5s in strict mode, while attemptOrdinal === 2 exposes -5s, +5s, and range scrubber", async () => {
    vi.spyOn(examAttemptsApi, "getById").mockResolvedValueOnce(
      buildListeningAttempt({ attemptOrdinal: 1, strictExamMode: true }),
    );
    mockParams = { attemptId: "att-list-ord-1" };

    const firstRender = renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByTestId("exam-listening-player")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Lùi 5 giây/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tới 5 giây/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("slider", { name: /Tiến độ phát Section 1/i }),
    ).not.toBeInTheDocument();
    firstRender.unmount();

    vi.spyOn(examAttemptsApi, "getById").mockResolvedValueOnce(
      buildListeningAttempt({ attemptOrdinal: 2, strictExamMode: true }),
    );
    mockParams = { attemptId: "att-list-ord-2" };

    renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByTestId("exam-listening-player")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Lùi 5 giây/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tới 5 giây/i })).toBeInTheDocument();
    // Switch to Tối theme and verify Listening surfaces use semantic CSS variables & rounded-none
    const themeGroup = screen.getByTestId("exam-theme-switcher");
    fireEvent.click(within(themeGroup).getByRole("button", { name: "Tối" }));
    const darkRoom = document.querySelector(".exam-dark-room")!;
    expect(darkRoom).not.toBeNull();
    expect(darkRoom.querySelector("main .bg-white")).toBeNull();
    expect(darkRoom.querySelector("main .rounded-xl")).toBeNull();
    expect(darkRoom.querySelector("main .rounded-2xl")).toBeNull();

    const scrubber = screen.getByRole("slider", { name: /Tiến độ phát Section 1/i });
    expect(scrubber).not.toBeDisabled();
  });

  it("6. Screen 20 (GVKhoDe) supports Purpose + Skill dual filters, version badges ('vX đang dùng · có nháp vY'), and FORECAST fields on create", async () => {
    const items: ExamTestSummary[] = [
      {
        id: "t-forecast-1",
        title: "Forecast Reading Q1 2026",
        skill: "READING",
        status: "PUBLISHED",
        purpose: "FORECAST",
        forecastQuarter: "Q1 2026",
        version: 2,
        activeVersion: 2,
        hasDraft: true,
        draftVersion: 3,
        partCount: 3,
        totalQuestions: 40,
        totalDurationSeconds: 3600,
        tags: [],
        allowedModes: ["FULL"],
        parts: [],
        updatedAt: "2026-12-19T00:00:00.000Z",
      },
      {
        id: "t-assign-1",
        title: "Homework Listening Set",
        skill: "LISTENING",
        status: "PUBLISHED",
        purpose: "ASSIGNMENT",
        version: 1,
        activeVersion: 1,
        hasDraft: false,
        draftVersion: null,
        partCount: 4,
        totalQuestions: 40,
        totalDurationSeconds: 1800,
        tags: [],
        allowedModes: ["FULL"],
        parts: [],
        updatedAt: "2026-12-19T00:00:00.000Z",
      },
    ];

    const listSpy = vi.spyOn(teacherExamTestsApi, "list").mockResolvedValue({
      items,
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });

    const bankRender = renderWithQuery(<TeacherQuestionBankPage />);
    expect(await screen.findByText("Forecast Reading Q1 2026")).toBeInTheDocument();
    expect(screen.getByText(/v2 đang dùng · có nháp v3/i)).toBeInTheDocument();
    expect(screen.getByText(/v1 đang dùng/i)).toBeInTheDocument();

    // Purpose filter bar
    fireEvent.click(screen.getByRole("tab", { name: "Đề dự đoán" }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ purpose: "FORECAST" }),
      );
    });
    bankRender.unmount();

    // Create form sends purpose, forecastQuarter, forecastImageUrls
    const createSpy = vi.spyOn(teacherExamTestsApi, "create").mockResolvedValue({
      ...items[0]!,
      id: "t-new-fc",
      status: "DRAFT",
      parts: [],
    });
    vi.spyOn(teacherExamTestsApi, "createPart").mockResolvedValue({
      id: "p-1",
      partNumber: 1,
      partType: "PASSAGE",
      title: "Passage 1",
      questionCount: 0,
      questionNumberRange: { start: 1, end: 1 },
      questionGroups: [],
    });
    vi.spyOn(teacherExamTestsApi, "getById").mockResolvedValue({
      ...items[0]!,
      id: "t-new-fc",
      status: "DRAFT",
      parts: [],
    });

    renderWithQuery(<TeacherNewExamTestPage />);
    fireEvent.change(screen.getByLabelText(/Tiêu đề đề thi/i), {
      target: { value: "New Forecast Test Q2" },
    });
    fireEvent.change(screen.getByLabelText(/Mục đích đề thi/i), {
      target: { value: "FORECAST" },
    });
    fireEvent.change(screen.getByLabelText(/Quý dự đoán/i), {
      target: { value: "Q2 2026" },
    });
    fireEvent.change(screen.getByLabelText(/Ảnh đề dự đoán/i), {
      target: { value: "https://cdn.example.com/fc1.png\nhttps://cdn.example.com/fc2.png" },
    });
    fireEvent.click(screen.getByTestId("teacher-save-draft-btn"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          purpose: "FORECAST",
          forecastQuarter: "Q2 2026",
          forecastImageUrls: [
            "https://cdn.example.com/fc1.png",
            "https://cdn.example.com/fc2.png",
          ],
        }),
      );
    });
  });

  it("7. Screen 1 result page wires 'Làm lại câu sai' (retryWrongOnly: true) and 'Xem lại bài làm' (?view=review)", async () => {
    const startSpy = vi.spyOn(examAttemptsApi, "start").mockResolvedValue(
      buildMatchingHeadingsAttempt({ attemptId: "att-new-wrong-only" }),
    );
    vi.spyOn(examAttemptsApi, "getResult").mockResolvedValueOnce({
      attemptId: "att-fail-1",
      testId: "test-r-1",
      testTitle: "Reading Fail Test",
      skill: "READING",
      mode: "PART",
      partId: "p-1",
      studentAssignmentId: "sa-1",
      status: "SUBMITTED",
      totalQuestions: 10,
      correctCount: 5,
      scorePercent: 50,
      passed: false,
      passThresholdPercent: 70,
      answerReviewAvailable: false,
      translationEligible: false,
      partBreakdown: [],
      timeSpentSeconds: 600,
      submittedAt: "2026-12-19T08:00:00.000Z",
    });

    mockParams = { attemptId: "att-fail-1" };
    const failView = renderWithQuery(<StudentExamResultPage />);
    const retryBtn = await screen.findByTestId("result-retry-wrong-only-btn");
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith({
        testId: "test-r-1",
        mode: "PART",
        partId: "p-1",
        studentAssignmentId: "sa-1",
        retryWrongOnly: true,
      });
      expect(mockPush).toHaveBeenCalledWith("/student/exam/att-new-wrong-only");
    });
    failView.unmount();

    vi.spyOn(examAttemptsApi, "getResult").mockResolvedValueOnce({
      attemptId: "att-pass-1",
      testId: "test-r-1",
      testTitle: "Reading Pass Test",
      skill: "READING",
      mode: "PART",
      partId: "p-1",
      status: "SUBMITTED",
      totalQuestions: 10,
      correctCount: 9,
      scorePercent: 90,
      passed: true,
      passThresholdPercent: 70,
      answerReviewAvailable: true,
      translationEligible: true,
      partBreakdown: [],
      timeSpentSeconds: 600,
      submittedAt: "2026-12-19T08:00:00.000Z",
    });
    vi.spyOn(examAttemptsApi, "getReview").mockResolvedValueOnce({
      attemptId: "att-pass-1",
      testId: "test-r-1",
      testTitle: "Reading Pass Test",
      skill: "READING",
      answerReviewAvailable: true,
      parts: [],
      items: [],
    });

    mockParams = { attemptId: "att-pass-1" };
    renderWithQuery(<StudentExamResultPage />);
    const reviewLink = await screen.findByTestId("result-review-in-room-link");
    expect(reviewLink).toHaveAttribute("href", "/student/exam/att-pass-1?view=review");
  });
});
