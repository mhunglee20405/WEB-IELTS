import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentAssignmentTranslationPage from "@/app/student/assignments/[studentAssignmentId]/translation/page";
import StudentExamResultPage from "@/app/student/exam/[attemptId]/result/page";
import StudentNotificationsPage from "@/app/student/notifications/page";
import StudentReadingTranslationWorkspacePage from "@/app/student/reading/[testId]/translate/[passageId]/page";
import { QuestionNavigator } from "@/components/exam/exam-shell";
import { ListeningExamView } from "@/components/exam/listening-exam-view";
import { ReadingVocabToolbarButton } from "@/components/exam/reading-vocab-workspace";
import { SignedAudioPlayer } from "@/components/student/signed-audio-player";
import {
  examAttemptsApi,
  mediaApi,
  notificationsApi,
  readingTranslationsApi,
  studentAssignmentsApi,
} from "@/lib/api/endpoints";
import { vocabularyApi } from "@/lib/api/endpoints/vocabulary";
import { resetMockStore } from "@/lib/api/mocks/router";
import { tokenStore } from "@/lib/api/token-store";
import type { ExamPartPublic } from "@/lib/api/types";

let mockParams: Record<string, string> = {};
let mockSearchString = "";
const mockReplace = vi.fn();
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => mockParams,
  useSearchParams: () => new URLSearchParams(mockSearchString),
  useRouter: () => ({ replace: mockReplace, push: mockPush, refresh: vi.fn() }),
  usePathname: () => "/student/practice",
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("CBT Exam Room, SignedAudioPlayer, Translations & Student UX (F-15..F-21)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
    window.localStorage.clear();
    window.sessionStorage.clear();
    tokenStore.clear();
    resetMockStore();
    mockParams = {};
    mockSearchString = "";
    mockReplace.mockReset();
    mockPush.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    tokenStore.clear();
  });

  it("filters review.parts to attempt.partId in PART mode, formats NOT_GIVEN as 'NOT GIVEN', and shows primary acceptedAnswers[0] on completion questions (F-15, F-20)", async () => {
    mockParams = { attemptId: "att-part-2" };

    vi.spyOn(examAttemptsApi, "getResult").mockResolvedValue({
      attemptId: "att-part-2",
      testId: "test-r-1",
      testTitle: "Academic Reading Test 1",
      skill: "READING",
      mode: "PART",
      partId: "part-2",
      status: "SUBMITTED",
      submittedAt: new Date().toISOString(),
      timeSpentSeconds: 900,
      correctCount: 2,
      totalQuestions: 2,
      scorePercent: 100,
      passThresholdPercent: 70,
      passed: true,
      ieltsBandEstimate: 8.0,
      answerReviewAvailable: true,
      translationEligible: true,
      partBreakdown: [
        {
          partId: "part-2",
          partNumber: 2,
          title: "Passage 2 — Deep Sea Vents",
          correctCount: 2,
          totalCount: 2,
          percentage: 100,
        },
      ],
    });

    vi.spyOn(examAttemptsApi, "getReview").mockResolvedValue({
      attemptId: "att-part-2",
      testId: "test-r-1",
      testTitle: "Academic Reading Test 1",
      skill: "READING",
      answerReviewAvailable: true,
      parts: [
        {
          id: "part-1",
          partNumber: 1,
          title: "Passage 1 — Secret Leak",
          passageTitle: "Passage 1 — Secret Leak",
          passageHtml: "<p>LEAKED PASSAGE ONE CONTENT</p>",
        },
        {
          id: "part-2",
          partNumber: 2,
          title: "Passage 2 — Deep Sea Vents",
          passageTitle: "Passage 2 — Deep Sea Vents",
          passageHtml: "<p>AUTHORIZED PASSAGE TWO CONTENT</p>",
        },
      ],
      items: [
        {
          questionId: "q-tfng",
          partId: "part-2",
          partNumber: 2,
          questionNumber: 14,
          questionType: "TRUE_FALSE_NOT_GIVEN",
          prompt: "Hydrothermal vents were discovered in the 18th century.",
          studentAnswer: "NOT_GIVEN",
          correctAnswer: "NOT_GIVEN",
          isCorrect: true,
        },
        {
          questionId: "q-comp",
          partId: "part-2",
          partNumber: 2,
          questionNumber: 15,
          questionType: "SUMMARY_COMPLETION",
          prompt: "Minerals change the water ______.",
          studentAnswer: "color",
          correctAnswer: ["colour", "color"],
          acceptedAnswers: ["colour", "color"],
          isCorrect: true,
        },
      ],
    });

    vi.spyOn(readingTranslationsApi, "getEligibility").mockResolvedValue({
      testId: "test-r-1",
      testTitle: "Academic Reading Test 1",
      passThresholdPercent: 70,
      fullTestPassed: false,
      passages: [],
    });

    renderWithQuery(<StudentExamResultPage />);

    expect(await screen.findByText(/AUTHORIZED PASSAGE TWO CONTENT/i)).toBeInTheDocument();
    expect(screen.queryByText(/LEAKED PASSAGE ONE CONTENT/i)).not.toBeInTheDocument();

    // NOT_GIVEN formatted as NOT GIVEN (never raw underscore)
    expect(screen.queryByText("NOT_GIVEN")).not.toBeInTheDocument();
    expect(screen.getAllByText("NOT GIVEN").length).toBeGreaterThanOrEqual(2);

    // Primary acceptedAnswers[0] shown instead of comma-joined "colour, color"
    expect(screen.queryByText("colour, color")).not.toBeInTheDocument();
    expect(screen.getByText("colour")).toBeInTheDocument();
  });

  it("renders id='exam-question-${question.id}' on Listening targets and scrolls & focuses even when clicking the already-active question in QuestionNavigator (F-16)", async () => {
    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollSpy,
    });

    const parts: ExamPartPublic[] = [
      {
        id: "sec-1",
        partNumber: 1,
        partType: "SECTION",
        title: "Section 1",
        questionCount: 1,
        questionNumberRange: { start: 1, end: 1 },
        questionGroups: [
          {
            id: "grp-l-1",
            partId: "sec-1",
            groupNumber: 1,
            instructionHtml: "<p>Write ONE WORD.</p>",
            questionType: "NOTE_COMPLETION",
            questionNumberStart: 1,
            questionNumberEnd: 1,
            questions: [
              {
                id: "q-listen-1",
                groupId: "grp-l-1",
                questionNumber: 1,
                prompt: "Surname:",
                questionType: "NOTE_COMPLETION",
              },
            ],
          },
        ],
      },
    ];

    function Harness() {
      const [activePartId, setActivePartId] = useState("sec-1");
      const [activeQId, setActiveQId] = useState<string | null>("q-listen-1");
      return (
        <div>
          <ListeningExamView
            parts={parts}
            activePartId={activePartId}
            onSelectPart={setActivePartId}
            answers={{}}
            flaggedIds={new Set()}
            activeQuestionId={activeQId}
            onAnswerChange={vi.fn()}
          />
          <QuestionNavigator
            parts={parts}
            activePartId={activePartId}
            answers={{}}
            flaggedIds={new Set()}
            activeQuestionId={activeQId}
            onSelectQuestion={(pId, qId) => {
              setActivePartId(pId);
              setActiveQId(qId);
            }}
          />
        </div>
      );
    }

    renderWithQuery(<Harness />);

    const targetEl = document.getElementById("exam-question-q-listen-1");
    expect(targetEl).not.toBeNull();

    scrollSpy.mockClear();
    const navBtn = screen.getByRole("button", { name: /Đi tới câu 1/i });

    // Click when q-listen-1 is ALREADY activeQuestionId -> must still scroll & focus!
    fireEvent.click(navBtn);
    await waitFor(() => {
      expect(scrollSpy).toHaveBeenCalledTimes(1);
    });
    expect(targetEl?.contains(document.activeElement)).toBe(true);

    // Click a second time on the already-active question -> scrolls again!
    fireEvent.click(navBtn);
    await waitFor(() => {
      expect(scrollSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("caps SignedAudioPlayer <audio onError> auto-refetch to 1 retry per assetId and shows manual retry error state (F-17)", async () => {
    const playbackSpy = vi.spyOn(mediaApi, "getAudioPlayback").mockResolvedValue({
      assetId: "aud-cap-1",
      streamUrl: "https://cdn.example.com/broken-stream.mp3",
      mimeType: "audio/mpeg",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      durationSeconds: 90,
    });

    const { container } = renderWithQuery(
      <SignedAudioPlayer assetId="aud-cap-1" title="Listening Section 2" />,
    );

    await waitFor(() => {
      expect(container.querySelector("audio")).toHaveAttribute(
        "src",
        "https://cdn.example.com/broken-stream.mp3",
      );
    });
    expect(playbackSpy).toHaveBeenCalledTimes(1);

    // 1st error -> 1 automatic retry
    fireEvent.error(container.querySelector("audio")!);
    await waitFor(() => {
      expect(playbackSpy).toHaveBeenCalledTimes(2);
    });

    // 2nd error -> NO further automatic refetch; shows alert + manual retry button
    fireEvent.error(container.querySelector("audio")!);
    const retryBtn = await screen.findByRole("button", { name: /Thử tải lại/i });
    expect(retryBtn).toBeInTheDocument();
    expect(playbackSpy).toHaveBeenCalledTimes(2);

    // Manual click triggers refetch #3
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(playbackSpy).toHaveBeenCalledTimes(3);
    });
  });

  it("routes multi-passage v2 examTestId Reading assignments on /student/assignments/[id]/translation to per-passage v2 translation workspace (F-18)", async () => {
    mockParams = { studentAssignmentId: "sa-v2-multi" };
    vi.spyOn(studentAssignmentsApi, "getTranslation").mockResolvedValue({
      translationId: "tr-multi-1",
      studentAssignmentId: "sa-v2-multi",
      testId: "exam-read-full-1",
      passageId: "p-full-1",
      passageTitle: "Full Reading Test",
      passageHtml: "<p>Passage 1</p>",
      passages: [
        {
          passageId: "p-full-1",
          partNumber: 1,
          title: "Passage 1",
          passageHtml: "<p>Passage 1</p>",
        },
        {
          passageId: "p-full-2",
          partNumber: 2,
          title: "Passage 2",
          passageHtml: "<p>Passage 2</p>",
        },
      ],
      status: "not_started",
      draftText: "",
      sampleTranslationUnlocked: false,
    });

    renderWithQuery(<StudentAssignmentTranslationPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        "/student/reading/exam-read-full-1/translate/p-full-1?studentAssignmentId=sa-v2-multi",
      );
    });
  });

  it("scopes reading translation localStorage draft key by user?.id ?? 'anon' and reads studentAssignmentId via useSearchParams (F-19)", async () => {
    mockParams = { testId: "test-scope-1", passageId: "p-scope-1" };
    mockSearchString = "studentAssignmentId=sa-search-99";

    vi.spyOn(readingTranslationsApi, "getEligibility").mockResolvedValue({
      testId: "test-scope-1",
      testTitle: "Scoped Test",
      passThresholdPercent: 70,
      fullTestPassed: true,
      passages: [
        {
          passageId: "p-scope-1",
          partNumber: 1,
          passageTitle: "Scoped Passage",
          eligible: true,
          status: "DRAFT",
        },
      ],
    });
    const getPassageSpy = vi.spyOn(readingTranslationsApi, "getPassage").mockResolvedValue({
      passageId: "p-scope-1",
      testId: "test-scope-1",
      testTitle: "Scoped Test",
      partNumber: 1,
      passageTitle: "Scoped Passage",
      passageHtml: "<p>English source</p>",
      unlocked: true,
      status: "DRAFT",
      textVi: "",
      revision: 1,
      minTranslationWords: 10,
    });

    // User A types an unsaved draft
    tokenStore.setSession({
      user: {
        id: "stu-user-A",
        email: "a@ielts.vn",
        fullName: "Student A",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: { accessToken: "acc-a", refreshToken: "ref-a" },
    });

    const viewA = renderWithQuery(<StudentReadingTranslationWorkspacePage />);
    const editorA = await screen.findByLabelText(/Nội dung dịch tiếng Việt/i);
    expect(getPassageSpy).toHaveBeenCalledWith("p-scope-1", "test-scope-1", "sa-search-99");

    fireEvent.change(editorA, { target: { value: "Bản nháp riêng của Học viên A" } });
    viewA.unmount();

    // User B logs in on the same browser -> MUST NOT see User A's unsaved draft!
    tokenStore.setSession({
      user: {
        id: "stu-user-B",
        email: "b@ielts.vn",
        fullName: "Student B",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: { accessToken: "acc-b", refreshToken: "ref-b" },
    });

    const viewB = renderWithQuery(<StudentReadingTranslationWorkspacePage />);
    const editorB = (await screen.findByLabelText(
      /Nội dung dịch tiếng Việt/i,
    )) as HTMLTextAreaElement;
    expect(editorB.value).toBe("");
    viewB.unmount();
  });

  it("deduplicates ReadingVocabToolbarButton badgeCount and renders 'Đánh dấu tất cả đã đọc' on StudentNotificationsPage (F-21)", async () => {
    vi.spyOn(vocabularyApi, "getPassageVocabs").mockResolvedValue({
      passageId: "p-dedup-1",
      items: [
        {
          id: "pv-1",
          passageId: "p-dedup-1",
          word: "Mitigation",
          partOfSpeech: "n",
          meaningVi: "Sự giảm nhẹ",
        },
        {
          id: "pv-2",
          passageId: "p-dedup-1",
          word: "Albedo",
          partOfSpeech: "n",
          meaningVi: "Suất phản chiếu",
        },
      ],
    });

    vi.spyOn(vocabularyApi, "listNotebook").mockResolvedValue({
      items: [
        {
          id: "nb-1",
          userId: "stu-01",
          word: "mitigation",
          partOfSpeech: "n",
          meaningVi: "Sự giảm nhẹ",
          status: "learning",
          passageId: "p-dedup-1",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: "nb-2",
          userId: "stu-01",
          word: "canopy",
          partOfSpeech: "n",
          meaningVi: "Tán cây",
          status: "learning",
          passageId: "p-dedup-1",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      page: 1,
      limit: 100,
      total: 2,
      totalPages: 1,
      stats: { total: 2, learningCount: 2, masteredCount: 0 },
      sources: [],
    });

    const { unmount } = renderWithQuery(
      <ReadingVocabToolbarButton passageId="p-dedup-1" enabled onClick={vi.fn()} />,
    );

    const vocabBtn = await screen.findByTestId("reading-vocab-drawer-btn");
    // 2 teacher words ("Mitigation", "Albedo") + 2 saved ("mitigation" duplicate + "canopy") = 3 unique words (NOT 4)
    await waitFor(() => {
      expect(vocabBtn).toHaveTextContent("3");
    });
    unmount();

    const markAllSpy = vi.spyOn(notificationsApi, "markAllAsRead");
    renderWithQuery(<StudentNotificationsPage />);

    const markAllBtn = await screen.findByRole("button", { name: /Đánh dấu tất cả đã đọc/i });
    await waitFor(() => {
      expect(markAllBtn).not.toBeDisabled();
    });
    fireEvent.click(markAllBtn);

    await waitFor(() => {
      expect(markAllSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("Fix Round 1 (Important #1 & #3): marks bilingual UI controls/right column with data-ielts-ignore-selection and unlocks RETRANSLATION Daily Goal in mock mode", async () => {
    const { dispatchExamV2MockRequest } = await import("@/lib/api/mocks/exam-v2");
    const mockState = {
      tests: [
        {
          id: "t-goal-1",
          title: "Goal Reading Test",
          skill: "READING" as const,
          status: "PUBLISHED" as const,
          version: 1,
          partCount: 1,
          totalQuestions: 1,
          totalDurationSeconds: 1200,
          tags: [],
          allowedModes: ["PART" as const],
          updatedAt: new Date().toISOString(),
          parts: [
            {
              id: "p-goal-1",
              partNumber: 1,
              partType: "PASSAGE" as const,
              title: "Passage Goal",
              passageHtml: "<p>Alpha sentence one.</p><p>Beta sentence two.</p>",
              sampleTranslationHtml: "<p>Mẫu A.</p><p>Mẫu B.</p>",
              minTranslationWords: 10,
              questionCount: 1,
              questionNumberRange: { start: 1, end: 1 },
              questionGroups: [],
            },
          ],
        },
      ],
      attempts: {},
      unlockedPassagesByStudent: {},
      passageTranslations: {},
      passageVocabs: {},
      userVocabNotebooks: [],
    };

    const eligRes = dispatchExamV2MockRequest<{ passages: Array<{ eligible: boolean; isRetranslationGoal?: boolean }> }>(
      mockState,
      {
        method: "GET",
        pathname: "/reading-translations/eligibility",
        sp: new URLSearchParams("testId=t-goal-1"),
        body: undefined,
        currentUser: { id: "stu-01", fullName: "Student", email: "s@test.vn", roles: ["student"] },
        enrolledCourseIds: ["crs-01"],
        dailyGoals: [
          {
            id: "dg-1",
            courseId: "crs-01",
            type: "RETRANSLATION",
            status: "ACTIVE",
            examTestId: "t-goal-1",
            passageId: "p-goal-1",
          },
        ],
      },
    );
    expect(eligRes.data?.passages[0]?.eligible).toBe(true);
    expect(eligRes.data?.passages[0]?.isRetranslationGoal).toBe(true);

    // Fix Round 2 (Important #3): Unenrolled student (enrolledCourseIds: []) MUST get eligible=false & 403 TRANSLATION_LOCKED
    const unenrolledElig = dispatchExamV2MockRequest<{ passages: Array<{ eligible: boolean }> }>(
      mockState,
      {
        method: "GET",
        pathname: "/reading-translations/eligibility",
        sp: new URLSearchParams("testId=t-goal-1"),
        body: undefined,
        currentUser: { id: "stu-unenrolled", fullName: "Outsider", email: "o@test.vn", roles: ["student"] },
        enrolledCourseIds: [],
        dailyGoals: [
          {
            id: "dg-1",
            courseId: "crs-01",
            type: "RETRANSLATION",
            status: "ACTIVE",
            examTestId: "t-goal-1",
            passageId: "p-goal-1",
          },
        ],
      },
    );
    expect(unenrolledElig.data?.passages[0]?.eligible).toBe(false);

    expect(() =>
      dispatchExamV2MockRequest(mockState, {
        method: "GET",
        pathname: "/reading-translations/p-goal-1",
        sp: new URLSearchParams("testId=t-goal-1"),
        body: undefined,
        currentUser: { id: "stu-unenrolled", fullName: "Outsider", email: "o@test.vn", roles: ["student"] },
        enrolledCourseIds: [],
        dailyGoals: [
          {
            id: "dg-1",
            courseId: "crs-01",
            type: "RETRANSLATION",
            status: "ACTIVE",
            examTestId: "t-goal-1",
            passageId: "p-goal-1",
          },
        ],
      }),
    ).toThrow(/chưa được mở khóa dịch/i);

    // Check data-ielts-ignore-selection wraps right-hand translation column and headers inside passageRef
    mockParams = { testId: "t-goal-1", passageId: "p-goal-1" };
    vi.spyOn(readingTranslationsApi, "getEligibility").mockResolvedValue({
      testId: "t-goal-1",
      testTitle: "Goal Reading Test",
      passThresholdPercent: 70,
      fullTestPassed: false,
      passages: [
        {
          passageId: "p-goal-1",
          partNumber: 1,
          passageTitle: "Passage Goal",
          eligible: true,
          isRetranslationGoal: true,
          status: "DRAFT",
        },
      ],
    });
    vi.spyOn(readingTranslationsApi, "getPassage").mockResolvedValue({
      passageId: "p-goal-1",
      testId: "t-goal-1",
      testTitle: "Goal Reading Test",
      partNumber: 1,
      passageTitle: "Passage Goal",
      passageHtml: "<p>Alpha sentence one.</p><p>Beta sentence two.</p>",
      segments: [
        {
          key: "A",
          sourceHtml: "<p>Alpha sentence one.</p>",
          translatedText: "Câu alpha cũ.",
          sampleHtml: "<p>Mẫu A đã mở.</p>",
          status: "DRAFT",
          submittedAt: "2026-12-18T05:00:00.000Z",
        },
        { key: "B", sourceHtml: "<p>Beta sentence two.</p>", translatedText: "", status: "DRAFT" },
      ],
      unlocked: true,
      isRetranslationGoal: true,
      status: "DRAFT",
      verdict: "NEEDS_REVISION",
      sampleTranslationUnlocked: true,
      sampleTranslationHtml: "<p>Mẫu A đã mở.</p><p>Mẫu B.</p>",
      revision: 1,
      textVi: "",
      minTranslationWords: 10,
    });

    renderWithQuery(<StudentReadingTranslationWorkspacePage />);
    const segAInput = await screen.findByLabelText(/Bản dịch đoạn A/i);
    expect(segAInput.closest('[data-ielts-ignore-selection="true"]')).not.toBeNull();
    const alphaSource = screen.getByText(/Alpha sentence one/i);
    expect(alphaSource.closest('[data-ielts-ignore-selection="true"]')).toBeNull();
    // Fix Round 2: Sample for segment A remains visible after NEEDS_REVISION resets status to DRAFT
    expect(screen.getAllByText(/Mẫu A đã mở\./i).length).toBeGreaterThanOrEqual(1);
  });
});
