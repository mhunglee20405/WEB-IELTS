import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentAssignmentTranslationPage from "@/app/student/assignments/[studentAssignmentId]/translation/page";
import StudentExamAttemptPage from "@/app/student/exam/[attemptId]/page";
import StudentExamResultPage from "@/app/student/exam/[attemptId]/result/page";
import StudentReadingTranslationWorkspacePage from "@/app/student/reading/[testId]/translate/[passageId]/page";
import { ExamListeningPlayer } from "./exam-listening-player";
import { ListeningExamView } from "./listening-exam-view";
import { ReadingExamView } from "./reading-exam-view";
import { ContextualPassageReader } from "./reading-vocab-workspace";
import {
  examAttemptsApi,
  mediaApi,
  readingTranslationsApi,
  studentAssignmentsApi,
} from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/error";
import type { ExamAttemptDetail, ExamPartPublic } from "@/lib/api/types";
import { serializeAttemptAnswers } from "@/lib/exam/question-meta";
import { useExamAutosave } from "@/lib/exam/use-exam-autosave";
import { useExamTimer } from "@/lib/exam/use-exam-timer";
import { splitSentenceByWord } from "@/lib/exam/vocab-context";

let mockParams: Record<string, string> = {};
let mockSearchParamsString = "";
const mockReplace = vi.fn();
const mockPush = vi.fn();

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
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("CBT Exam Room Reliability Fixes (Group 5)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    mockParams = {};
    mockSearchParamsString = "";
    mockReplace.mockReset();
    mockPush.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("does not lock out ExamListeningPlayer at 00:00 on play when maxPlayCount=1, increments on ended, persists sessionStorage, disables scrubber when !allowSeek, and auto-refetches once on audio error", async () => {
    const getPlaybackSpy = vi
      .spyOn(mediaApi, "getAudioPlayback")
      .mockResolvedValue({
        assetId: "aud-strict-1",
        streamUrl: "https://cdn.example.com/audio-1.mp3?sig=1",
        mimeType: "audio/mpeg",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        durationSeconds: 120,
      });

    const { container, unmount } = renderWithQuery(
      <ExamListeningPlayer
        attemptId="att-listen-01"
        sectionTitle="Section 1"
        audioAsset={{
          assetId: "aud-strict-1",
          allowPause: false,
          allowSeek: false,
          maxPlayCount: 1,
          durationSeconds: 120,
        }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector("audio")).not.toBeNull();
    });
    const slider = screen.getByRole("slider", { name: /Tiến độ phát Section 1/i });
    expect(slider).toBeDisabled();

    const audioEl = container.querySelector("audio")!;
    expect(audioEl).not.toBeNull();

    // Starting playback at 00:00 MUST NOT lock out when maxPlayCount = 1!
    fireEvent.play(audioEl);
    expect(
      screen.queryByText(/Đã sử dụng hết tối đa 1 lượt phát/i),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Lượt nghe: 0\/1/i)).toBeInTheDocument();

    // Simulate time progress
    Object.defineProperty(audioEl, "currentTime", { configurable: true, writable: true, value: 42 });
    fireEvent.timeUpdate(audioEl);

    // First audio error triggers automatic refetch once
    const callsBeforeError = getPlaybackSpy.mock.calls.length;
    fireEvent.error(audioEl);
    await waitFor(() => {
      expect(getPlaybackSpy.mock.calls.length).toBe(callsBeforeError + 1);
    });

    // Second audio error surfaces manual retry button
    fireEvent.error(audioEl);
    expect(await screen.findByRole("button", { name: /Thử tải lại audio/i })).toBeInTheDocument();

    // Completing playback (onEnded) increments playCount to 1 and locks out
    fireEvent.ended(audioEl);
    expect(
      await screen.findByText(/Đã sử dụng hết tối đa 1 lượt phát/i),
    ).toBeInTheDocument();

    unmount();

    // Remounting with same (attemptId, assetId) restores playCount = 1 from sessionStorage
    renderWithQuery(
      <ExamListeningPlayer
        attemptId="att-listen-01"
        sectionTitle="Section 1"
        audioAsset={{
          assetId: "aud-strict-1",
          allowPause: false,
          allowSeek: false,
          maxPlayCount: 1,
          durationSeconds: 120,
        }}
      />,
    );
    expect(
      await screen.findByText(/Đã sử dụng hết tối đa 1 lượt phát/i),
    ).toBeInTheDocument();
  });

  it("pauses non-active Recording audio in ListeningExamView when switching Recording tabs even if allowPause=false", () => {
    const pauseSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});
    const playSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "play")
      .mockImplementation(() => Promise.resolve());

    const parts: ExamPartPublic[] = [
      {
        id: "rec-1",
        partNumber: 1,
        partType: "SECTION",
        title: "Recording 1",
        audioAsset: {
          assetId: "aud-1",
          playbackUrl: "https://cdn.example.com/r1.mp3",
          allowPause: false,
          allowSeek: false,
        },
        questionCount: 1,
        questionNumberRange: { start: 1, end: 1 },
        questionGroups: [],
      },
      {
        id: "rec-2",
        partNumber: 2,
        partType: "SECTION",
        title: "Recording 2",
        audioAsset: {
          assetId: "aud-2",
          playbackUrl: "https://cdn.example.com/r2.mp3",
          allowPause: false,
          allowSeek: false,
        },
        questionCount: 1,
        questionNumberRange: { start: 2, end: 2 },
        questionGroups: [],
      },
    ];

    function Harness() {
      const [activeId, setActiveId] = useState("rec-1");
      return (
        <ListeningExamView
          parts={parts}
          activePartId={activeId}
          onSelectPart={setActiveId}
          answers={{}}
          flaggedIds={new Set()}
          activeQuestionId={null}
          onAnswerChange={vi.fn()}
        />
      );
    }

    const { container } = renderWithQuery(<Harness />);
    const audios = container.querySelectorAll("audio");
    const rec1Audio = audios[0]!;
    Object.defineProperty(rec1Audio, "paused", { configurable: true, get: () => false });

    fireEvent.play(rec1Audio);
    pauseSpy.mockClear();
    playSpy.mockClear();

    // Switch to Recording 2
    fireEvent.click(screen.getByRole("tab", { name: /Recording 2/i }));
    expect(pauseSpy).toHaveBeenCalled();
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("overlays cached dirtyQuestionIds on top of non-empty initialAnswers after F5 reload and serializes cleared answers", async () => {
    expect(
      serializeAttemptAnswers({ "q-1": "", "q-2": "B" }, new Set(["q-1"])),
    ).toEqual({ "q-1": "", "q-2": "B" });

    const saveSpy = vi.spyOn(examAttemptsApi, "saveAnswers").mockResolvedValue({
      attemptId: "att-f5",
      revision: 3,
      savedAt: new Date().toISOString(),
      serverTime: new Date().toISOString(),
      remainingSeconds: 1200,
      answeredCount: 2,
    });

    // Simulate pre-F5 sessionStorage where q-1 was already on server, and q-2 was typed right before F5
    window.sessionStorage.setItem(
      "ielts-exam-draft-v2:att-f5",
      JSON.stringify({
        answers: { "q-1": "TRUE", "q-2": "urban microclimates" },
        flaggedQuestionIds: ["q-2"],
        dirtyQuestionIds: ["q-2"],
        dirtyFlagged: true,
        revision: 2,
      }),
    );

    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useExamAutosave({
        attemptId: "att-f5",
        initialAnswers: { "q-1": "TRUE" },
        initialFlaggedIds: [],
        initialRevision: 2,
      }),
    );

    expect(result.current.answers).toEqual({
      "q-1": "TRUE",
      "q-2": "urban microclimates",
    });
    expect(result.current.flaggedIds).toEqual(["q-2"]);

    await act(async () => {
      vi.advanceTimersByTime(1200);
    });

    expect(saveSpy).toHaveBeenCalledWith("att-f5", {
      baseRevision: 2,
      answers: { "q-1": "TRUE", "q-2": "urban microclimates" },
      flaggedQuestionIds: ["q-2"],
    });
  });

  it("initializes useExamTimer from expiresAt on frame 1 when initialRemainingSeconds is undefined and snaps on visibilitychange", () => {
    const now = Date.now();
    const expiresAt = new Date(now + 600_000).toISOString();

    const { result } = renderHook(() =>
      useExamTimer({
        expiresAt,
        active: true,
      }),
    );

    // Frame 1 must NEVER flash 0 / isExpired=true!
    expect(result.current.remainingSeconds).toBeGreaterThanOrEqual(598);
    expect(result.current.isExpired).toBe(false);

    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(now + 7_200_000);
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 300_000);
    act(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.remainingSeconds).toBeLessThanOrEqual(301);
    expect(result.current.remainingSeconds).toBeGreaterThanOrEqual(299);
    dateNowSpy.mockRestore();
    elapsed.mockRestore();
  });

  it("does not expire on wall-clock jumps, blur, visibility changes or reconnect while time remains", () => {
    const now = Date.now();
    const onExpire = vi.fn();
    const { result } = renderHook(() => useExamTimer({
      expiresAt: new Date(now + 1200_000).toISOString(), serverTime: new Date(now).toISOString(),
      initialRemainingSeconds: 1200, active: true, onExpire,
    }));
    const clock = vi.spyOn(Date, "now");
    for (const offset of [7200_000, -7200_000, 0]) {
      clock.mockReturnValue(now + offset);
      act(() => {
        window.dispatchEvent(new Event("blur"));
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("online"));
      });
      expect(result.current.remainingSeconds).toBeGreaterThan(1195);
    }
    expect(onExpire).not.toHaveBeenCalled();
    clock.mockRestore();
  });

  it("uses only server expiry checks on timeout, including retries after a network failure", async () => {
    const now = Date.now();
    const mockAttempt: ExamAttemptDetail = {
      attemptId: "att-exp-1",
      testId: "test-1",
      testTitle: "Reading Test",
      skill: "READING",
      mode: "PART",
      status: "IN_PROGRESS",
      startedAt: new Date(now - 600_000).toISOString(),
      expiresAt: new Date(now).toISOString(),
      remainingSeconds: 0,
      durationSeconds: 600,
      serverTime: new Date(now).toISOString(),
      revision: 1,
      totalQuestions: 1,
      answeredCount: 1,
      answers: { "q-1": "TRUE" },
      flaggedQuestionIds: [],
      parts: [
        {
          id: "part-1",
          partNumber: 1,
          partType: "PASSAGE",
          title: "Passage 1",
          passageHtml: "<p>Sample text</p>",
          questionCount: 1,
          questionNumberRange: { start: 1, end: 1 },
          questionGroups: [
            {
              id: "g-1",
              partId: "part-1",
              groupNumber: 1,
              instructionHtml: "<p>TFNG</p>",
              questionType: "TRUE_FALSE_NOT_GIVEN",
              questionNumberStart: 1,
              questionNumberEnd: 1,
              questions: [
                {
                  id: "q-1",
                  groupId: "g-1",
                  questionNumber: 1,
                  prompt: "Q1",
                  questionType: "TRUE_FALSE_NOT_GIVEN",
                },
              ],
            },
          ],
        },
      ],
    };

    vi.spyOn(examAttemptsApi, "getById").mockResolvedValue(mockAttempt);
    const submitSpy = vi.spyOn(examAttemptsApi, "submit");
    const expireSpy = vi.spyOn(examAttemptsApi, "expire").mockRejectedValueOnce(
      new ApiError({
        statusCode: 503,
        code: "NETWORK_ERROR",
        message: "Mất kết nối mạng khi nộp bài.",
      }),
    ).mockRejectedValueOnce(new ApiError({
      statusCode: 409, code: "ATTEMPT_STILL_ACTIVE", message: "Còn giờ",
    }));

    mockParams = { attemptId: "att-exp-1" };
    renderWithQuery(<StudentExamAttemptPage />);
    expect(await screen.findByText("Sample text")).toBeInTheDocument();

    const retry = await screen.findByText(/Kiểm tra lại thời gian/i);
    expect(expireSpy).toHaveBeenCalledTimes(1);
    vi.mocked(examAttemptsApi.getById).mockResolvedValue({
      ...mockAttempt, remainingSeconds: 600, expiresAt: new Date(now + 600_000).toISOString(),
    });
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByTestId("exam-submit-open-btn")).toBeEnabled());
    expect(expireSpy).toHaveBeenCalledTimes(2);
    expect(submitSpy).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.queryByText(/Kiểm tra lại thời gian/i)).not.toBeInTheDocument();
  });

  it("guards reviewQuery until result loads with answerReviewAvailable=true, displays dynamic passThresholdPercent, falls back to item.number, and forwards studentAssignmentId", async () => {
    const getResultSpy = vi.spyOn(examAttemptsApi, "getResult");
    const getReviewSpy = vi.spyOn(examAttemptsApi, "getReview");
    const getEligSpy = vi.spyOn(readingTranslationsApi, "getEligibility").mockResolvedValue({
      testId: "test-r1",
      testTitle: "Reading Custom Threshold",
      passThresholdPercent: 80,
      fullTestPassed: false,
      passages: [],
    });

    // 1. Failed attempt (answerReviewAvailable = false, passThresholdPercent = 80) -> getReview NEVER called!
    getResultSpy.mockResolvedValueOnce({
      attemptId: "att-res-locked",
      testId: "test-r1",
      testTitle: "Reading Custom Threshold",
      skill: "READING",
      mode: "PART",
      status: "SUBMITTED",
      submittedAt: new Date().toISOString(),
      timeSpentSeconds: 300,
      correctCount: 7,
      totalQuestions: 10,
      scorePercent: 70,
      passed: false,
      passThresholdPercent: 80,
      studentAssignmentId: "sa-custom-80",
      partBreakdown: [
        {
          partId: "p-1",
          partNumber: 1,
          title: "Passage 1",
          correctCount: 7,
          totalCount: 10,
          percentage: 70,
        },
      ],
      answerReviewAvailable: false,
      translationEligible: false,
    });

    mockParams = { attemptId: "att-res-locked" };
    const lockedRender = renderWithQuery(<StudentExamResultPage />);
    expect(await screen.findByText("Dưới 80%")).toBeInTheDocument();
    expect(getReviewSpy).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(getEligSpy).toHaveBeenCalledWith("test-r1", "sa-custom-80");
    });
    lockedRender.unmount();

    // 2. Passed attempt where review item provides legacy `number` instead of `questionNumber`
    getResultSpy.mockResolvedValueOnce({
      attemptId: "att-res-open",
      testId: "test-r1",
      testTitle: "Reading Custom Threshold",
      skill: "READING",
      mode: "PART",
      status: "SUBMITTED",
      submittedAt: new Date().toISOString(),
      timeSpentSeconds: 300,
      correctCount: 9,
      totalQuestions: 10,
      scorePercent: 90,
      passed: true,
      passThresholdPercent: 80,
      partBreakdown: [
        {
          partId: "p-1",
          partNumber: 1,
          title: "Passage 1",
          correctCount: 9,
          totalCount: 10,
          percentage: 90,
        },
      ],
      answerReviewAvailable: true,
      translationEligible: true,
    });
    getReviewSpy.mockResolvedValueOnce({
      attemptId: "att-res-open",
      testId: "test-r1",
      testTitle: "Reading Custom Threshold",
      skill: "READING",
      answerReviewAvailable: true,
      parts: [],
      items: [
        {
          questionId: "q-legacy-num",
          partNumber: 1,
          questionType: "SHORT_ANSWER",
          prompt: "Legacy numbered prompt",
          studentAnswer: "solar",
          correctAnswer: "solar",
          isCorrect: true,
          number: 14,
        } as unknown as Awaited<ReturnType<typeof examAttemptsApi.getReview>>["items"][number],
      ],
    });

    mockParams = { attemptId: "att-res-open" };
    const openRender = renderWithQuery(<StudentExamResultPage />);
    expect(await screen.findByText("Đạt ≥ 80%")).toBeInTheDocument();
    expect(await screen.findByText("14")).toBeInTheDocument();
    openRender.unmount();
  });

  it("preserves ReadingExamView highlights across Passage tab switches, uses word boundaries in splitSentenceByWord, supports touch/scroll/outside-click selection popover, and persists translation drafts with beforeunload guard", async () => {
    // 1. Word boundary check: "rate" must NOT match inside "generated"
    const segments = splitSentenceByWord(
      "Solar turbines generated a higher rate of clean power.",
      "rate",
    );
    const highlighted = segments.filter((s) => s.highlight).map((s) => s.text);
    expect(highlighted).toEqual(["rate"]);

    // 2. ReadingExamView preserves <mark> highlights across Passage 1 <-> Passage 2 switches
    const twoParts: ExamPartPublic[] = [
      {
        id: "p-1",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Passage 1",
        passageHtml: "<p>First passage highlightable sentence.</p>",
        questionCount: 0,
        questionNumberRange: { start: 1, end: 1 },
        questionGroups: [],
      },
      {
        id: "p-2",
        partNumber: 2,
        partType: "PASSAGE",
        title: "Passage 2",
        passageHtml: "<p>Second passage content.</p>",
        questionCount: 0,
        questionNumberRange: { start: 2, end: 2 },
        questionGroups: [],
      },
    ];

    function ReadingHarness() {
      const [partId, setPartId] = useState("p-1");
      return (
        <ReadingExamView
          parts={twoParts}
          activePartId={partId}
          onSelectPart={setPartId}
          answers={{}}
          flaggedIds={new Set()}
          activeQuestionId={null}
          onAnswerChange={vi.fn()}
        />
      );
    }

    const readingRender = renderWithQuery(<ReadingHarness />);
    const p1Node = await screen.findByText("First passage highlightable sentence.");

    // Select "highlightable" and trigger mouseUp -> open real-exam selection menu -> click Highlight
    const textNode = p1Node.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 14);
    range.setEnd(textNode, 27);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    fireEvent.mouseUp(p1Node);

    const selMenu = await screen.findByTestId("reading-selection-menu");
    fireEvent.click(selMenu.querySelector("button")!);

    expect(readingRender.container.querySelector("mark[data-ielts-hl]")?.textContent).toBe(
      "highlightable",
    );

    // Switch to Passage 2 and back to Passage 1 -> <mark> is preserved!
    fireEvent.click(screen.getByRole("tab", { name: /Passage 2/i }));
    fireEvent.click(screen.getByRole("tab", { name: /Passage 1/i }));
    const preservedMark = readingRender.container.querySelector("mark[data-ielts-hl]");
    expect(preservedMark).not.toBeNull();
    expect(preservedMark?.textContent).toBe("highlightable");

    // Clicking <mark> opens highlight actions; clicking Xóa highlight calls parent.normalize()
    fireEvent.click(preservedMark!);
    const actionsPopover = await screen.findByTestId("reading-highlight-actions");
    const deleteBtn = Array.from(actionsPopover.querySelectorAll("button")).find((b) =>
      /Xóa highlight/i.test(b.textContent ?? ""),
    )!;
    fireEvent.click(deleteBtn);
    expect(p1Node.childNodes.length).toBe(1);
    readingRender.unmount();

    // 3. Touch selection & scroll/outside-click dismissal in ContextualPassageReader
    const readerRender = renderWithQuery(
      <ContextualPassageReader
        passages={[
          {
            passageId: "voc-p1",
            partNumber: 1,
            title: "Passage 1",
            passageHtml: "<p>Biodiversity corridors connect fragmented habitats.</p>",
          },
        ]}
        enableVocab
      />,
    );
    const bioPara = await screen.findByText(/Biodiversity corridors connect/i);
    const bioRange = document.createRange();
    bioRange.setStart(bioPara.firstChild!, 0);
    bioRange.setEnd(bioPara.firstChild!, 12);
    sel.removeAllRanges();
    sel.addRange(bioRange);

    // Touch selection opens floating selection menu (Highlight -> Note -> Đánh dấu từ)
    fireEvent.touchEnd(bioPara);
    expect(await screen.findByTestId("reading-selection-menu")).toBeInTheDocument();

    // Outside click dismisses menu
    fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(screen.queryByTestId("reading-selection-menu")).not.toBeInTheDocument();
    });

    // Re-open and dismiss on scroll
    sel.removeAllRanges();
    sel.addRange(bioRange);
    fireEvent.touchEnd(bioPara);
    expect(await screen.findByTestId("reading-selection-menu")).toBeInTheDocument();
    fireEvent.scroll(bioPara);
    await waitFor(() => {
      expect(screen.queryByTestId("reading-selection-menu")).not.toBeInTheDocument();
    });
    readerRender.unmount();

    // 4. Translation draft persistence in localStorage + beforeunload guard (both pages)
    vi.spyOn(readingTranslationsApi, "getEligibility").mockResolvedValue({
      testId: "test-tr-1",
      testTitle: "Test 1",
      passThresholdPercent: 70,
      fullTestPassed: true,
      passages: [
        {
          passageId: "p-tr-1",
          partNumber: 1,
          passageTitle: "Passage 1",
          eligible: true,
          status: "DRAFT",
        },
      ],
    });
    vi.spyOn(readingTranslationsApi, "getPassage").mockResolvedValue({
      passageId: "p-tr-1",
      testId: "test-tr-1",
      testTitle: "Test 1",
      partNumber: 1,
      passageTitle: "Passage 1",
      passageHtml: "<p>English source.</p>",
      unlocked: true,
      status: "DRAFT",
      textVi: "Bản lưu cũ trên máy chủ.",
      revision: 1,
      minTranslationWords: 10,
    });

    mockParams = { testId: "test-tr-1", passageId: "p-tr-1" };
    const trRender1 = renderWithQuery(<StudentReadingTranslationWorkspacePage />);
    const editor1 = await screen.findByLabelText(/Nội dung dịch tiếng Việt/i);
    fireEvent.change(editor1, {
      target: { value: "Bản nháp mới gõ chưa lưu lên máy chủ." },
    });

    const unloadEvt1 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unloadEvt1);
    expect(unloadEvt1.defaultPrevented).toBe(true);
    trRender1.unmount();

    // Remount -> restores unsaved draft from localStorage!
    const trRender2 = renderWithQuery(<StudentReadingTranslationWorkspacePage />);
    expect(
      await screen.findByDisplayValue("Bản nháp mới gõ chưa lưu lên máy chủ."),
    ).toBeInTheDocument();
    trRender2.unmount();

    // Verify studentAssignmentId query param is forwarded in saveDraft, submit, and passage links!
    window.history.replaceState({}, "", "/student/reading/test-tr-1/translate/p-tr-1?studentAssignmentId=sa-custom-60");
    vi.spyOn(readingTranslationsApi, "getEligibility").mockResolvedValueOnce({
      testId: "test-tr-1",
      testTitle: "Test 1",
      passThresholdPercent: 60,
      fullTestPassed: true,
      passages: [
        { passageId: "p-tr-1", partNumber: 1, passageTitle: "P1", eligible: true, status: "DRAFT" },
        { passageId: "p-tr-2", partNumber: 2, passageTitle: "P2", eligible: true, status: "DRAFT" },
      ],
    });
    const saveDraftSpy = vi.spyOn(readingTranslationsApi, "saveDraft").mockResolvedValueOnce({
      passageId: "p-tr-1",
      testId: "test-tr-1",
      testTitle: "Test 1",
      partNumber: 1,
      passageTitle: "Passage 1",
      passageHtml: "<p>English source.</p>",
      unlocked: true,
      status: "DRAFT",
      textVi: "Một hai ba bốn năm sáu bảy tám chín mười một hai.",
      revision: 2,
      minTranslationWords: 10,
    });
    const submitTrSpy = vi.spyOn(readingTranslationsApi, "submit").mockResolvedValueOnce({
      passageId: "p-tr-1",
      testId: "test-tr-1",
      testTitle: "Test 1",
      partNumber: 1,
      passageTitle: "Passage 1",
      passageHtml: "<p>English source.</p>",
      unlocked: true,
      status: "SUBMITTED",
      textVi: "Một hai ba bốn năm sáu bảy tám chín mười một hai.",
      revision: 3,
      minTranslationWords: 10,
    });

    const trRender3 = renderWithQuery(<StudentReadingTranslationWorkspacePage />);
    const editor3 = await screen.findByLabelText(/Nội dung dịch tiếng Việt/i);
    fireEvent.change(editor3, {
      target: { value: "Một hai ba bốn năm sáu bảy tám chín mười một hai." },
    });
    const p2Link = await screen.findByRole("link", { name: /Passage 2/i });
    expect(p2Link.getAttribute("href")).toContain("studentAssignmentId=sa-custom-60");

    fireEvent.click(screen.getByRole("button", { name: /Lưu nháp/i }));
    await waitFor(() => {
      expect(saveDraftSpy).toHaveBeenCalledWith(
        "p-tr-1",
        expect.objectContaining({ studentAssignmentId: "sa-custom-60" }),
      );
    });

    fireEvent.click(screen.getByTestId("translation-submit-btn"));
    await waitFor(() => {
      expect(submitTrSpy).toHaveBeenCalledWith(
        "p-tr-1",
        expect.objectContaining({ studentAssignmentId: "sa-custom-60" }),
      );
    });
    window.history.replaceState({}, "", "/");
    trRender3.unmount();

    // Assignment translation page localStorage + beforeunload guard
    vi.spyOn(studentAssignmentsApi, "getTranslation").mockResolvedValue({
      translationId: "tr-asg-1",
      studentAssignmentId: "sa-tr-1",
      passageId: "p-asg-1",
      passageTitle: "Assignment Passage",
      passageHtml: "<p>Source passage</p>",
      status: "draft",
      draftText: "Bản cũ",
      sampleTranslationUnlocked: false,
    });

    mockParams = { studentAssignmentId: "sa-tr-1" };
    const asgTr1 = renderWithQuery(<StudentAssignmentTranslationPage />);
    const asgTextarea = await screen.findByLabelText(/Bản dịch tiếng Việt của bạn/i);
    fireEvent.change(asgTextarea, {
      target: { value: "Bản dịch bài tập chưa kịp bấm lưu." },
    });

    const unloadEvt2 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unloadEvt2);
    expect(unloadEvt2.defaultPrevented).toBe(true);
    asgTr1.unmount();

    const asgTr2 = renderWithQuery(<StudentAssignmentTranslationPage />);
    expect(
      await screen.findByDisplayValue("Bản dịch bài tập chưa kịp bấm lưu."),
    ).toBeInTheDocument();
    asgTr2.unmount();
  });
});
