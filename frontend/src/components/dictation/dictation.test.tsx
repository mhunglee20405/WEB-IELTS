import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DictationWorkspace, resolveSentenceAudioSource } from "./dictation-workspace";
import { DictationExerciseEditor } from "@/components/teacher/dictation-exercise-editor";
import TeacherDictationListPage from "@/app/teacher/dictation/page";
import {
  compareDictationInput,
  computeDictationHint,
  MAX_DICTATION_LISTENS,
  splitTranscriptIntoSentences,
} from "@/lib/dictation/dictation-engine";
import { dictationApi, mediaApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/error";
import { dictationKeys } from "@/lib/api/query-keys";
import { resetMockStore } from "@/lib/api/mocks/router";
import type { DictationExerciseDetail } from "@/lib/api/types";

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => true,
  };
});

function renderWithQuery(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const SAMPLE_EXERCISE: DictationExerciseDetail = {
  id: "dict-01",
  title: "Campus Library Orientation",
  subtitle: "Keyboard dictation test",
  difficulty: "FOUNDATION",
  tags: ["Part 1"],
  status: "PUBLISHED",
  contentVersion: 1,
  hasAudio: false,
  sentenceCount: 2,
  sentences: [
    {
      id: "dict-01-s1",
      order: 1,
      text: "Welcome to the university library desk.",
      translationVi: "Chào mừng đến quầy thư viện đại học.",
    },
    {
      id: "dict-01-s2",
      order: 2,
      text: "Please activate your library card today.",
      translationVi: "Vui lòng kích hoạt thẻ thư viện hôm nay.",
    },
  ],
};

describe("Dictation Engine & Keyboard-First 2-Pane Workspace", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetMockStore();
    vi.restoreAllMocks();
  });

  it("compares typed input accurately, penalizing extra words in accuracyPercent (L1)", () => {
    const exact = compareDictationInput(
      "welcome to the university library desk",
      "Welcome to the university library desk.",
    );
    expect(exact.isExactMatch).toBe(true);
    expect(exact.accuracyPercent).toBe(100);

    const extraWord = compareDictationInput("hello there", "hello");
    expect(extraWord.isExactMatch).toBe(false);
    expect(extraWord.accuracyPercent).toBe(50);

    const partial = compareDictationInput(
      "Welcome to university libary desk",
      "Welcome to the university library desk.",
    );
    expect(partial.isExactMatch).toBe(false);
    expect(partial.tokens.some((t) => t.status === "missing")).toBe(true);
    expect(partial.tokens.some((t) => t.status === "wrong")).toBe(true);
  });

  it("unlocks strictly cumulative hints every 10 listens up to 50 and preserves outer punctuation (L1)", () => {
    // Leading quotation mark does NOT swallow the first letter H
    const quoted = computeDictationHint("“Hello,” world!", 10);
    expect(quoted.hintText).toBe("“H____,” w____!");

    // Strictly monotonic word reveals across levels 2 -> 3 -> 4 -> 5
    const fiveWords = "alpha bravo charlie delta echo";
    const h2 = computeDictationHint(fiveWords, 20).hintText!.split(" ");
    const h3 = computeDictationHint(fiveWords, 30).hintText!.split(" ");
    const h4 = computeDictationHint(fiveWords, 40).hintText!.split(" ");
    const orig = fiveWords.split(" ");

    for (let idx = 0; idx < orig.length; idx++) {
      if (h2[idx] === orig[idx]) {
        expect(h3[idx]).toBe(orig[idx]);
        expect(h4[idx]).toBe(orig[idx]);
      }
      if (h3[idx] === orig[idx]) {
        expect(h4[idx]).toBe(orig[idx]);
      }
    }

    const at50 = computeDictationHint(fiveWords, 50);
    expect(at50.level).toBe(5);
    expect(at50.isFullReveal).toBe(true);
    expect(at50.isMaxListensReached).toBe(true);
    expect(at50.hintText).toBe(fiveWords);

    const at75 = computeDictationHint(fiveWords, 75);
    expect(at75.listenCount).toBe(MAX_DICTATION_LISTENS);
  });

  it("splits multi-sentence transcript cleanly for teacher authoring", () => {
    const split = splitTranscriptIntoSentences(
      "Welcome to the campus. All students must register! Ready to begin?",
    );
    expect(split).toEqual([
      "Welcome to the campus.",
      "All students must register!",
      "Ready to begin?",
    ]);
  });

  it("persists every listen immediately (H3), preserves sentence 1 completed=true across autoplay (H4), and guards IME/repeat/Esc (M1)", async () => {
    const saveSpy = vi.spyOn(dictationApi, "saveProgress");
    const onAudioPlay = vi.fn();
    renderWithQuery(
      <DictationWorkspace exercise={SAMPLE_EXERCISE} onAudioPlay={onAudioPlay} />,
    );

    expect(screen.getByTestId("dictation-transcript-pane")).toBeInTheDocument();
    expect(screen.getByTestId("dictation-typing-pane")).toBeInTheDocument();

    const input = screen.getByTestId("dictation-input") as HTMLInputElement;

    // M1: Repeated Tab keydown (`repeat: true`) does NOT consume extra listens
    fireEvent.keyDown(input, { key: "Tab", repeat: true });
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("0 / 50");

    // Press Tab 10 times -> unlocks Hint level 1/5 AND persists listen count (H3)
    for (let i = 0; i < 10; i++) {
      fireEvent.keyDown(input, { key: "Tab" });
    }
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("10 / 50");
    expect(screen.getByTestId("dictation-hint-box")).toHaveTextContent(/Gợi ý cấp 1\/5/i);
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalled();
    });

    // M1: IME Enter (`isComposing: true`) does NOT submit check prematurely
    fireEvent.change(input, { target: { value: "Welcome to wrong desk" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(screen.queryByTestId("dictation-feedback-wrong")).not.toBeInTheDocument();

    // Real Enter checks wrong answer
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("dictation-feedback-wrong")).toBeInTheDocument();

    // Type correct answer + 1st Enter -> checked_correct
    fireEvent.change(input, {
      target: { value: "Welcome to the university library desk" },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("dictation-feedback-correct")).toBeInTheDocument();

    // M1: Key repeat on Enter (`repeat: true`) does NOT auto-advance sentence
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    expect(screen.getByText("Câu 1 / 2")).toBeInTheDocument();

    // M1: Escape in checked_correct does NOT blank out the readOnly input
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("Welcome to the university library desk");

    // 2nd Enter -> appends sentence 1 to top pane, moves to sentence 2, AND auto-plays sentence 2!
    onAudioPlay.mockClear();
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText("Câu 2 / 2")).toBeInTheDocument();
    });
    expect(screen.getByTestId("dictation-completed-paragraph")).toHaveTextContent(
      "Welcome to the university library desk.",
    );
    expect(onAudioPlay).toHaveBeenCalledWith(1, 1);

    // Complete sentence 2 and verify H4: final saved payload keeps sentence 0 completed=true AND sentence 1 completed=true!
    fireEvent.change(input, {
      target: { value: "Please activate your library card today" },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(
        screen.getByText(/Chúc mừng! Bạn đã hoàn thành toàn bộ 2 câu!/i),
      ).toBeInTheDocument();
    });

    const lastPayload = saveSpy.mock.calls[saveSpy.mock.calls.length - 1]?.[1];
    expect(lastPayload?.completedSentenceIndices).toEqual([0, 1]);
    const stat0 = lastPayload?.sentenceStats?.find((s) => s.sentenceIndex === 0);
    const stat1 = lastPayload?.sentenceStats?.find((s) => s.sentenceIndex === 1);
    expect(stat0?.completed).toBe(true);
    expect(stat0?.userText).toBe("Welcome to the university library desk");
    expect(stat1?.completed).toBe(true);
    expect(stat1?.listenCount).toBe(1);
  });

  it("never persists short-lived signed audioPlaybackUrl when uploading an AudioAsset in DictationExerciseEditor (H1)", async () => {
    vi.spyOn(mediaApi, "initAudioUpload").mockResolvedValue({
      assetId: "507f1f77bcf86cd799439011",
      uploadUrl: "http://localhost:3001/upload",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    vi.spyOn(mediaApi, "getAudioPlayback").mockResolvedValue({
      assetId: "507f1f77bcf86cd799439011",
      streamUrl:
        "http://localhost:3001/api/v1/media/audio/stream/sample.mp3?expires=999&sig=temp",
      mimeType: "audio/mpeg",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    const createSpy = vi.spyOn(dictationApi, "teacherCreate");

    const { container } = renderWithQuery(<DictationExerciseEditor />);

    fireEvent.change(
      screen.getByPlaceholderText(/IELTS Listening Part 1 — Hotel Reservation/i),
      { target: { value: "Uploaded Audio Exercise" } },
    );
    fireEvent.change(
      screen.getByPlaceholderText(/Welcome to the university library orientation desk/i),
      { target: { value: "First audio sentence." } },
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const fakeFile = new File(["audio"], "lesson.mp3", { type: "audio/mpeg" });
    fireEvent.change(fileInput, { target: { files: [fakeFile] } });

    await screen.findByText(/Đã tải lên tệp audio "lesson.mp3"/i);

    fireEvent.click(screen.getByRole("button", { name: /Lưu bản nháp/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    const sentPayload = createSpy.mock.calls[0]![0];
    expect(sentPayload.audioAssetId).toBe("507f1f77bcf86cd799439011");
    expect(sentPayload.audioPlaybackUrl).toBeNull();
  });

  it("caps accuracyPercent at 99% whenever any extra, missing, or wrong word exists and reserves 100% strictly for exact match (R14)", () => {
    const words199 = Array.from({ length: 199 }, (_, i) => `word${i + 1}`);
    const target199 = words199.join(" ");

    // 1. 199 exact words + 1 extra word -> isExactMatch=false, accuracyPercent=99 (NOT 100!)
    const withExtra = compareDictationInput(`${target199} extraword`, target199);
    expect(withExtra.isExactMatch).toBe(false);
    expect(withExtra.accuracyPercent).toBe(99);

    // 2. Long 200-word sentence missing 1 word -> 99%
    const target200 = [...words199, "word200"].join(" ");
    const missingOne = compareDictationInput(target199, target200);
    expect(missingOne.isExactMatch).toBe(false);
    expect(missingOne.accuracyPercent).toBe(99);

    // 3. Long 200-word sentence with 1 wrong word -> 99%
    const wrongOne = compareDictationInput(`${target199} typo200`, target200);
    expect(wrongOne.isExactMatch).toBe(false);
    expect(wrongOne.accuracyPercent).toBe(99);

    // 4. Absolute exact match (case & punctuation normalized) -> 100%
    const exactLong = compareDictationInput(target200.toUpperCase() + "!", target200 + ".");
    expect(exactLong.isExactMatch).toBe(true);
    expect(exactLong.accuracyPercent).toBe(100);

    // 5. Empty input -> 0%
    const emptyRes = compareDictationInput("   ", target200);
    expect(emptyRes.isExactMatch).toBe(false);
    expect(emptyRes.accuracyPercent).toBe(0);

    // 6. Hint milestones 10 -> 20 -> 30 -> 40 -> 50
    expect(computeDictationHint("Hello world", 0).level).toBe(0);
    expect(computeDictationHint("Hello world", 10).level).toBe(1);
    expect(computeDictationHint("Hello world", 20).level).toBe(2);
    expect(computeDictationHint("Hello world", 30).level).toBe(3);
    expect(computeDictationHint("Hello world", 40).level).toBe(4);
    expect(computeDictationHint("Hello world", 50).level).toBe(5);
  });

  it("enforces strict 5-tier audio priority: sentence.audioAssetId > sentence.audioPlaybackUrl > exercise.audioAssetId > exercise.audioPlaybackUrl > TTS (R8)", () => {
    const baseSentence = {
      id: "s1",
      order: 1,
      text: "Priority test sentence.",
      startTime: 10,
      endTime: 15,
    };

    // Tier 1 beats everything
    expect(
      resolveSentenceAudioSource(
        {
          ...baseSentence,
          audioAssetId: "sent-asset",
          audioPlaybackUrl: "/audio/sent-url.mp3",
        },
        { audioAssetId: "ex-asset", audioPlaybackUrl: "/audio/ex-url.mp3" },
      ),
    ).toEqual({
      kind: "asset",
      assetId: "sent-asset",
      useExerciseSegment: false,
    });

    // Tier 2 (sentence.audioPlaybackUrl) beats Tier 3 (exercise.audioAssetId)!
    expect(
      resolveSentenceAudioSource(
        {
          ...baseSentence,
          audioPlaybackUrl: "/audio/sent-url.mp3",
        },
        { audioAssetId: "ex-asset", audioPlaybackUrl: "/audio/ex-url.mp3" },
      ),
    ).toEqual({
      kind: "url",
      url: expect.stringContaining("/audio/sent-url.mp3"),
      useExerciseSegment: false,
    });

    // Tier 3 (exercise.audioAssetId) uses exercise segment startTime/endTime
    expect(
      resolveSentenceAudioSource(baseSentence, {
        audioAssetId: "ex-asset",
        audioPlaybackUrl: "/audio/ex-url.mp3",
      }),
    ).toEqual({
      kind: "asset",
      assetId: "ex-asset",
      useExerciseSegment: true,
    });

    // Tier 4 (exercise.audioPlaybackUrl) uses exercise segment startTime/endTime
    expect(
      resolveSentenceAudioSource(baseSentence, {
        audioPlaybackUrl: "/audio/ex-url.mp3",
      }),
    ).toEqual({
      kind: "url",
      url: expect.stringContaining("/audio/ex-url.mp3"),
      useExerciseSegment: true,
    });

    // Tier 5 (TTS)
    expect(resolveSentenceAudioSource(baseSentence, {})).toEqual({
      kind: "tts",
    });
  });

  it("retries expired signed audio URL at most once while preserving 35s-40s segment bounds, playbackRate (0.75x/1x/1.25x), and counting only 1 listen (R7)", async () => {
    const segExercise: DictationExerciseDetail = {
      ...SAMPLE_EXERCISE,
      id: "dict-seg-retry",
      hasAudio: true,
      audioAssetId: "507f1f77bcf86cd799439099",
      sentences: [
        {
          id: "seg-s1",
          order: 1,
          text: "Segment sentence from thirty five to forty.",
          startTime: 35,
          endTime: 40,
        },
      ],
    };

    for (const targetRate of [0.75, 1, 1.25] as const) {
      window.localStorage.clear();
      let playbackCall = 0;
      const getPlaybackSpy = vi
        .spyOn(mediaApi, "getAudioPlayback")
        .mockImplementation(async (assetId: string) => {
          playbackCall += 1;
          return {
            assetId,
            streamUrl:
              playbackCall === 1
                ? "http://localhost:3001/expired.mp3?expires=1&sig=old"
                : "http://localhost:3001/fresh.mp3?expires=999999&sig=new",
            mimeType: "audio/mpeg",
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          };
        });

      const playMock = vi
        .spyOn(window.HTMLMediaElement.prototype, "play")
        .mockImplementationOnce(async () => {
          throw new Error("Expired signed URL 403");
        })
        .mockImplementationOnce(async () => undefined);
      vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

      const { container, unmount } = renderWithQuery(
        <DictationWorkspace exercise={segExercise} />,
      );

      const audioEl = container.querySelector("audio") as HTMLAudioElement;
      const input = screen.getByTestId("dictation-input");

      // Cycle speed until matching targetRate
      if (targetRate === 1.25) {
        fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
      } else if (targetRate === 0.75) {
        fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
        fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
      }

      fireEvent.keyDown(input, { key: "Tab" });

      await waitFor(() => {
        expect(getPlaybackSpy).toHaveBeenCalledTimes(2);
        expect(playMock).toHaveBeenCalledTimes(2);
      });

      // Simulate loadedmetadata after fresh URL assignment -> seek must land on 35s (never 0s!) and preserve playbackRate
      fireEvent.loadedMetadata(audioEl);
      expect(audioEl.currentTime).toBe(35);
      expect(audioEl.playbackRate).toBe(targetRate);
      // Only 1 listen counted despite retry!
      expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("1 / 50");

      // Reaching 40s stops segment cleanly
      audioEl.currentTime = 40.1;
      fireEvent.timeUpdate(audioEl);

      unmount();
      getPlaybackSpy.mockRestore();
      playMock.mockRestore();
    }
  });

  it("re-syncs pending completion, attempts, failed saves, and 9/10/49/50 listen milestones across F5 reload without reviving after Reset (R1, R2, R5)", async () => {
    // 1. Complete final sentence while saveProgress is pending, then F5 reload immediately (totalListens unchanged = 0!)
    const oneSentenceEx: DictationExerciseDetail = {
      ...SAMPLE_EXERCISE,
      id: "dict-f5-sync",
      sentenceCount: 1,
      sentences: [SAMPLE_EXERCISE.sentences[0]!],
      progress: {
        currentSentenceIndex: 0,
        completedSentenceIds: [],
        completedSentenceIndices: [],
        completedCount: 0,
        totalSentences: 1,
        sentenceStats: [],
        totalListens: 0,
        revision: 0,
        resetCount: 0,
        isCompleted: false,
      },
    };

    let releasePendingSave!: () => void;
    const pendingSaveGate = new Promise<void>((res) => {
      releasePendingSave = res;
    });
    const saveSpy = vi
      .spyOn(dictationApi, "saveProgress")
      .mockImplementationOnce(async () => {
        await pendingSaveGate;
        throw new Error("Aborted by page reload");
      });

    const firstMount = renderWithQuery(<DictationWorkspace exercise={oneSentenceEx} />);
    const firstInput = screen.getByTestId("dictation-input");
    fireEvent.change(firstInput, {
      target: { value: "Welcome to the university library desk" },
    });
    fireEvent.keyDown(firstInput, { key: "Enter" });
    fireEvent.keyDown(firstInput, { key: "Enter" });

    expect(
      screen.getByText(/Chúc mừng! Bạn đã hoàn thành toàn bộ 1 câu!/i),
    ).toBeInTheDocument();

    // Simulate F5 before server ever acknowledged completion!
    firstMount.unmount();
    releasePendingSave();

    const syncedPayloads: unknown[] = [];
    saveSpy.mockImplementation(async (_id, payload) => {
      syncedPayloads.push(payload);
      return {
        currentSentenceIndex: payload.currentSentenceIndex,
        completedSentenceIds: payload.completedSentenceIds ?? [],
        completedSentenceIndices: payload.completedSentenceIndices,
        completedCount: (payload.completedSentenceIds ?? []).length,
        totalSentences: 1,
        sentenceStats: payload.sentenceStats ?? [],
        totalListens: payload.totalListens ?? 0,
        revision: 1,
        resetCount: 0,
        isCompleted: Boolean(payload.completed),
      };
    });

    // Reload with server still reporting 0 listens and isCompleted=false!
    const secondMount = renderWithQuery(<DictationWorkspace exercise={oneSentenceEx} />);
    await waitFor(() => {
      expect(syncedPayloads.length).toBeGreaterThanOrEqual(1);
    });
    const latestSynced = syncedPayloads[syncedPayloads.length - 1] as Record<string, unknown>;
    expect(latestSynced.completed).toBe(true);
    expect(latestSynced.completedSentenceIds).toEqual(["dict-01-s1"]);

    // Clicking Làm lại (Reset) clears localStorage so a subsequent F5 does NOT revive old completion!
    vi.spyOn(dictationApi, "resetProgress").mockResolvedValueOnce({
      currentSentenceIndex: 0,
      completedSentenceIds: [],
      completedSentenceIndices: [],
      completedCount: 0,
      totalSentences: 1,
      sentenceStats: [],
      totalListens: 0,
      revision: 2,
      resetCount: 1,
      isCompleted: false,
    });
    fireEvent.click(screen.getByRole("button", { name: /Làm lại/i }));
    await waitFor(() => {
      expect(screen.getByTestId("dictation-input")).toBeInTheDocument();
    });
    secondMount.unmount();

    const postResetEx: DictationExerciseDetail = {
      ...oneSentenceEx,
      progress: {
        ...oneSentenceEx.progress!,
        resetCount: 1,
        revision: 2,
      },
    };
    const thirdMount = renderWithQuery(
      <DictationWorkspace exercise={postResetEx} onAudioPlay={vi.fn()} />,
    );
    expect(screen.getByText("Câu 1 / 1")).toBeInTheDocument();

    // Verify F5 persistence across 9 -> 10 -> 49 -> 50 listens and 51st listen blocked
    const inp = screen.getByTestId("dictation-input");
    for (let i = 0; i < 9; i++) fireEvent.keyDown(inp, { key: "Tab" });
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("9 / 50");
    thirdMount.unmount();

    const m9 = renderWithQuery(
      <DictationWorkspace exercise={postResetEx} onAudioPlay={vi.fn()} />,
    );
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("9 / 50");
    fireEvent.keyDown(screen.getByTestId("dictation-input"), { key: "Tab" });
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("10 / 50");
    for (let i = 10; i < 50; i++) {
      fireEvent.keyDown(screen.getByTestId("dictation-input"), { key: "Tab" });
    }
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("50 / 50");
    m9.unmount();

    const m50 = renderWithQuery(
      <DictationWorkspace exercise={postResetEx} onAudioPlay={vi.fn()} />,
    );
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("50 / 50");
    // 51st listen is blocked!
    fireEvent.keyDown(screen.getByTestId("dictation-input"), { key: "Tab" });
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("50 / 50");
    expect(screen.getByText(/Đã đạt tối đa 50 lần nghe/i)).toBeInTheDocument();
    m50.unmount();
  });

  it("handles 409 contentVersion conflict by refetching once and remapping valid sentenceIds without infinite retries (R1 & R2)", async () => {
    const saveSpy = vi
      .spyOn(dictationApi, "saveProgress")
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: "DICTATION_CONTENT_VERSION_MISMATCH",
          message: "Phiên bản nội dung đã cập nhật.",
        }),
      )
      .mockResolvedValue({
        currentSentenceIndex: 0,
        completedSentenceIds: ["dict-01-s1"],
        completedSentenceIndices: [1],
        completedCount: 1,
        totalSentences: 3,
        sentenceStats: [],
        totalListens: 0,
        revision: 2,
        resetCount: 0,
        contentVersion: 2,
        isCompleted: false,
      });

    const getByIdSpy = vi.spyOn(dictationApi, "getById").mockResolvedValueOnce({
      ...SAMPLE_EXERCISE,
      contentVersion: 2,
      sentenceCount: 3,
      sentences: [
        { id: "dict-01-new-intro", order: 1, text: "New intro inserted by teacher." },
        SAMPLE_EXERCISE.sentences[0]!,
        SAMPLE_EXERCISE.sentences[1]!,
      ],
    });

    renderWithQuery(
      <DictationWorkspace exercise={SAMPLE_EXERCISE} onAudioPlay={vi.fn()} />,
    );

    const input = screen.getByTestId("dictation-input");
    fireEvent.change(input, {
      target: { value: "Welcome to the university library desk" },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(getByIdSpy).toHaveBeenCalledTimes(1);
    });
    // Remapped: dict-01-s1 is now sentence [2], while new intro [1] is active & incomplete!
    await waitFor(() => {
      expect(screen.getByTestId("dictation-completed-paragraph")).toHaveTextContent(
        "[2]Welcome to the university library desk.",
      );
      expect(screen.getByText("Câu 1 / 3")).toBeInTheDocument();
    });
    expect(saveSpy.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("blocks saving multi-sentence shared audio without startTime/endTime in DictationExerciseEditor (R9) and steps back from empty page 2 after deleting 16th item (R13)", async () => {
    // 1. R9: Multi-sentence shared audio missing timings shows clear Câu 1 error
    const editorView = renderWithQuery(
      <DictationExerciseEditor
        initialExercise={{
          ...SAMPLE_EXERCISE,
          audioAssetId: "507f1f77bcf86cd799439011",
          hasAudio: true,
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Lưu bản nháp/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Câu 1/i);
    editorView.unmount();

    // 2. R13: 16 exercises (15 per page) -> go to page 2 -> delete 16th item -> automatically returns to page 1!
    for (let i = 0; i < 14; i++) {
      await dictationApi.teacherCreate({
        title: `Extra Exercise ${i + 1}`,
        sentences: [{ text: `Sentence number ${i + 1}.` }],
      });
    }

    const listView = renderWithQuery(<TeacherDictationListPage />);
    expect(await screen.findByText(/Trang 1 \/ 2 \(16 bài\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Sau$/i }));
    expect(await screen.findByText(/Trang 2 \/ 2 \(16 bài\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Xóa$/i }));
    const confirmDialogBtn = await screen.findByRole("button", { name: /Xác nhận xóa/i });
    fireEvent.click(confirmDialogBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Chưa có bài nghe chép chính tả nào/i)).not.toBeInTheDocument();
      expect(screen.getAllByRole("article").length).toBe(15);
    });
    listView.unmount();
  });

  it("folds diacritics & Unicode dashes, enforces 1200-char input cap, updates studentDetail cache on save, and recovers cleanly from partial publish failure without duplicate creation (FR-H3, FR-H4, FR-M6, FR-L1)", async () => {
    // 1. FR-M6: Diacritics ("café." <-> "cafe") and Unicode en/em-dashes ("1990–2000" <-> "1990-2000")
    const unicodeCmp = compareDictationInput(
      "The cafe opened in 1990-2000",
      "The café opened in 1990–2000.",
    );
    expect(unicodeCmp.isExactMatch).toBe(true);
    expect(unicodeCmp.accuracyPercent).toBe(100);
    expect(computeDictationHint("café.", 10).hintText).toBe("c___.");

    // 2. FR-L1 & FR-H4: maxLength=1200 and studentDetail React Query cache synchronization on saveProgress
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    queryClient.setQueryData(dictationKeys.studentDetail(SAMPLE_EXERCISE.id), SAMPLE_EXERCISE);

    const wsView = render(
      <QueryClientProvider client={queryClient}>
        <DictationWorkspace exercise={SAMPLE_EXERCISE} onAudioPlay={vi.fn()} />
      </QueryClientProvider>,
    );
    const input = screen.getByTestId("dictation-input") as HTMLInputElement;
    expect(input.maxLength).toBe(1200);

    fireEvent.change(input, {
      target: { value: "Welcome to the university library desk" },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      const cached = queryClient.getQueryData<DictationExerciseDetail>(
        dictationKeys.studentDetail(SAMPLE_EXERCISE.id),
      );
      expect(cached?.progress?.completedCount).toBe(1);
    });
    wsView.unmount();

    // 3. FR-H3: Create + Publish partial failure (create succeeds, publish fails once -> retry updates existing exercise!)
    const createSpy = vi.spyOn(dictationApi, "teacherCreate");
    const updateSpy = vi.spyOn(dictationApi, "teacherUpdate");
    const origPublish = dictationApi.teacherPublish.bind(dictationApi);
    let publishCalls = 0;
    vi.spyOn(dictationApi, "teacherPublish").mockImplementation(async (id: string) => {
      publishCalls += 1;
      if (publishCalls === 1) {
        throw new ApiError({
          statusCode: 500,
          code: "PUBLISH_TEMP_FAIL",
          message: "Xuất bản tạm thời gián đoạn.",
        });
      }
      return origPublish(id);
    });

    const createEditor = renderWithQuery(<DictationExerciseEditor />);
    fireEvent.change(screen.getByPlaceholderText(/VD: IELTS Listening Part 1/i), {
      target: { value: "Partial Publish Recovery Exercise" },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/VD: Welcome to the university library/i),
      {
        target: { value: "Testing partial publish recovery without duplicates." },
      },
    );

    // 1st click: teacherCreate succeeds, teacherPublish fails
    fireEvent.click(screen.getByRole("button", { name: /Lưu & Xuất bản/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Xuất bản tạm thời gián đoạn/i);
    expect(createSpy).toHaveBeenCalledTimes(1);

    // 2nd click: MUST call teacherUpdate on persisted ID instead of teacherCreate again!
    fireEvent.click(screen.getByRole("button", { name: /Lưu & Xuất bản/i }));
    await waitFor(() => {
      expect(publishCalls).toBe(2);
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(createSpy).toHaveBeenCalledTimes(1);
    createEditor.unmount();
  });

  it("marks sentence as Chưa hoàn thành immediately on the 50th listen, advances + auto-plays next sentence on Enter, and finishes exercise as incomplete", async () => {
    const onAudioPlay = vi.fn();
    renderWithQuery(
      <DictationWorkspace exercise={SAMPLE_EXERCISE} onAudioPlay={onAudioPlay} />,
    );

    const input = screen.getByTestId("dictation-input") as HTMLInputElement;

    // Listen 50 times to Sentence 1 without completing it
    for (let i = 0; i < MAX_DICTATION_LISTENS; i++) {
      fireEvent.keyDown(input, { key: "Tab" });
    }

    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("50 / 50");
    // Immediately shows Chưa hoàn thành banner at 50th listen & locks input as readOnly
    const incompleteBanner = await screen.findByTestId("dictation-incomplete-banner");
    expect(incompleteBanner).toHaveTextContent(/Chưa hoàn thành/i);
    expect(input.readOnly).toBe(true);

    // Pressing Enter advances to Sentence 2, auto-plays Sentence 2 audio, and displays Sentence 1 as Chưa hoàn thành in top pane
    onAudioPlay.mockClear();
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Câu 2 / 2")).toBeInTheDocument();
    expect(onAudioPlay).toHaveBeenCalledWith(1, 1);
    expect(screen.getByTestId("dictation-completed-paragraph")).toHaveTextContent(
      /Chưa hoàn thành/i,
    );

    // Complete Sentence 2 normally (Enter x2) -> Summary shows 1/2 completed & 1 incomplete (NOT 100% completed!)
    const s2Input = screen.getByTestId("dictation-input");
    fireEvent.change(s2Input, {
      target: { value: "Please activate your library card today" },
    });
    fireEvent.keyDown(s2Input, { key: "Enter" });
    fireEvent.keyDown(s2Input, { key: "Enter" });

    expect(
      await screen.findByText(/Chưa hoàn thành toàn bộ bài nghe chép/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Chưa hoàn thành 1 câu/i).length).toBeGreaterThanOrEqual(1);

    // Pre-50 completed Sentence 2 replayed up to 50 listens later via Mock API MUST stay completed=true, incomplete=false on GET!
    await dictationApi.saveProgress("dict-01", {
      currentSentenceIndex: 1,
      completedSentenceIndices: [1],
      completedSentenceIds: ["dict-01-s2"],
      incompleteSentenceIds: ["dict-01-s1"],
      sentenceStats: [
        {
          sentenceId: "dict-01-s2",
          sentenceIndex: 1,
          listenCount: 50,
          attempts: 1,
          hintsUsed: 0,
          completed: true,
          incomplete: false,
          userText: "Please activate your library card today",
        },
      ],
      totalListens: 100,
      completed: false,
      contentVersion: 1,
    });
    const detailAfterReplay = await dictationApi.getById("dict-01");
    const s2AfterReplay = detailAfterReplay.progress?.sentenceStats.find(
      (s) => s.sentenceId === "dict-01-s2",
    );
    expect(s2AfterReplay?.completed).toBe(true);
    expect(s2AfterReplay?.incomplete).toBe(false);
    expect(detailAfterReplay.progress?.completedCount).toBe(1);
    expect(detailAfterReplay.progress?.incompleteCount).toBe(1);
  });

  it("preserves solved sentence on listen #49->#50 replay before 2nd Enter (I-2) and renders Tiếp tục chép when incompleteCount > 0 (M-3)", async () => {
    const view49 = renderWithQuery(
      <DictationWorkspace exercise={SAMPLE_EXERCISE} onAudioPlay={vi.fn()} />,
    );
    const input = screen.getByTestId("dictation-input") as HTMLInputElement;
    for (let i = 0; i < 49; i++) {
      fireEvent.keyDown(input, { key: "Tab" });
    }
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("49 / 50");

    fireEvent.change(input, {
      target: { value: "Welcome to the university library desk" },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText(/Chính xác 100%!/i)).toBeInTheDocument();

    // Replay audio for listen #50 BEFORE pressing 2nd Enter -> MUST stay checked_correct!
    fireEvent.keyDown(input, { key: "Tab" });
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("50 / 50");
    expect(screen.queryByTestId("dictation-incomplete-banner")).not.toBeInTheDocument();
    expect(screen.getByText(/Chính xác 100%!/i)).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Câu 2 / 2")).toBeInTheDocument();
    expect(screen.getByTestId("dictation-completed-paragraph")).not.toHaveTextContent(
      /Chưa hoàn thành/i,
    );
    view49.unmount();

    // M-3: When 0 completed and 1 incomplete, StudentDictationListPage CTA says "Tiếp tục chép"
    resetMockStore();
    const ex2 = await dictationApi.getById("dict-02");
    const ex2S1 = ex2.sentences[0]!.id;
    await dictationApi.saveProgress("dict-02", {
      currentSentenceIndex: 1,
      completedSentenceIndices: [0],
      completedSentenceIds: [ex2S1],
      sentenceStats: [
        {
          sentenceId: ex2S1,
          sentenceIndex: 0,
          listenCount: 50,
          attempts: 3,
          hintsUsed: 5,
          completed: true,
        },
      ],
      totalListens: 50,
      completed: false,
      contentVersion: ex2.contentVersion ?? 1,
    });
    const spoof2 = await dictationApi.saveProgress("dict-02", {
      currentSentenceIndex: 1,
      completedSentenceIndices: [0],
      completedSentenceIds: [ex2S1],
      sentenceStats: [],
      totalListens: 50,
      completed: false,
      contentVersion: ex2.contentVersion ?? 1,
    });
    expect(spoof2.completedCount).toBe(0);
    expect(spoof2.incompleteSentenceIds).toEqual([ex2S1]);

    const StudentDictationListPage = (await import("@/app/student/dictation/page")).default;
    const listView = renderWithQuery(<StudentDictationListPage />);
    const titleEl = await screen.findByText(ex2.title);
    const card = titleEl.closest("tr, article") as HTMLElement;
    expect(within(card).getByRole("link", { name: /Tiếp tục chép/i })).toBeInTheDocument();
    listView.unmount();
  });

  it("H-02 & H-03: rejects duplicate sentenceStats in Mock API and preserves solved sentence across 49 -> Enter -> Tab(50) -> Enter/F5 with deferred pending/failed saves, Reset races, and 409 contentVersion remap (Scenarios A–H)", async () => {
    resetMockStore();
    window.localStorage.clear();

    // H-02 Mock API parity: duplicate sentenceId or mixed sentenceId + legacy index in one request -> 400
    await expect(
      dictationApi.saveProgress("dict-01", {
        currentSentenceIndex: 0,
        completedSentenceIndices: [0],
        completedSentenceIds: ["dict-01-s1"],
        sentenceStats: [
          {
            sentenceId: "dict-01-s1",
            sentenceIndex: 0,
            listenCount: 1,
            attempts: 1,
            hintsUsed: 0,
            completed: true,
          },
          {
            sentenceId: "dict-01-s1",
            sentenceIndex: 0,
            listenCount: 50,
            attempts: 1,
            hintsUsed: 5,
            completed: false,
          },
        ],
        totalListens: 50,
        completed: false,
        contentVersion: 1,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      dictationApi.saveProgress("dict-01", {
        currentSentenceIndex: 0,
        completedSentenceIndices: [0],
        sentenceStats: [
          {
            sentenceIndex: 0,
            listenCount: 1,
            attempts: 1,
            hintsUsed: 0,
            completed: true,
          },
          {
            sentenceId: "dict-01-s1",
            sentenceIndex: 0,
            listenCount: 50,
            attempts: 1,
            hintsUsed: 5,
            completed: false,
          },
        ],
        totalListens: 50,
        completed: false,
        contentVersion: 1,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Scenario A: 49 listens -> 1st Enter (100% match) -> Tab (#50) -> 2nd Enter (advance) -> F5 while saveProgress is pending!
    resetMockStore();
    window.localStorage.clear();
    const realSave = dictationApi.saveProgress.bind(dictationApi);
    let holdSaves = true;
    const heldResolvers: Array<() => void> = [];
    const saveSpy = vi
      .spyOn(dictationApi, "saveProgress")
      .mockImplementation(async (id, payload) => {
        if (holdSaves) {
          await new Promise<void>((resolve) => {
            heldResolvers.push(resolve);
          });
        }
        return realSave(id, payload);
      });

    const initialExA = await dictationApi.getById("dict-01");
    const s1Text = initialExA.sentences[0]!.text;
    const viewA1 = renderWithQuery(<DictationWorkspace exercise={initialExA} />);
    const inputA1 = screen.getByTestId("dictation-input") as HTMLInputElement;
    for (let i = 0; i < 49; i++) {
      fireEvent.keyDown(inputA1, { key: "Tab" });
    }
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("49 / 50");

    fireEvent.change(inputA1, {
      target: { value: s1Text },
    });
    fireEvent.keyDown(inputA1, { key: "Enter" }); // 1st Enter: solved at 49!
    expect(screen.getByText(/Chính xác 100%!/i)).toBeInTheDocument();

    fireEvent.keyDown(inputA1, { key: "Tab" }); // Replay #50
    expect(screen.getByTestId("dictation-listen-count")).toHaveTextContent("50 / 50");
    fireEvent.keyDown(inputA1, { key: "Enter" }); // 2nd Enter: advance to Sentence 2 while Save is STILL pending!
    expect(await screen.findByText("Câu 2 / 4")).toBeInTheDocument();

    // Simulate F5 BEFORE server confirms save!
    viewA1.unmount();
    holdSaves = false;
    // Server still has 0 completed sentences right at F5 moment:
    const serverAtF5A = await dictationApi.getById("dict-01");
    expect(serverAtF5A.progress?.completedSentenceIds ?? []).toEqual([]);

    const viewA2 = renderWithQuery(<DictationWorkspace exercise={serverAtF5A} />);
    // Sentence 1 MUST remain completed (NOT "Chưa hoàn thành"!) in top pane AND sync cleanly to Mock Router!
    expect(screen.getByTestId("dictation-completed-paragraph")).toHaveTextContent(s1Text);
    expect(screen.getByTestId("dictation-completed-paragraph")).not.toHaveTextContent(
      /Chưa hoàn thành/i,
    );
    await waitFor(async () => {
      const syncedA = await dictationApi.getById("dict-01");
      const st1 = syncedA.progress?.sentenceStats.find((s) => s.sentenceId === "dict-01-s1");
      expect(syncedA.progress?.completedSentenceIds).toContain("dict-01-s1");
      expect(st1?.completed).toBe(true);
      expect(st1?.incomplete).toBe(false);
      expect(st1?.listenCount).toBe(50);
    });
    viewA2.unmount();
    heldResolvers.splice(0).forEach((r) => r());

    // Scenario B: 49 -> 1st Enter (correct) -> Tab (#50) -> F5 BEFORE 2nd Enter!
    resetMockStore();
    window.localStorage.clear();
    holdSaves = true;
    const initialExB = await dictationApi.getById("dict-01");
    const viewB1 = renderWithQuery(<DictationWorkspace exercise={initialExB} />);
    const inputB1 = screen.getByTestId("dictation-input") as HTMLInputElement;
    for (let i = 0; i < 49; i++) {
      fireEvent.keyDown(inputB1, { key: "Tab" });
    }
    fireEvent.change(inputB1, {
      target: { value: s1Text },
    });
    fireEvent.keyDown(inputB1, { key: "Enter" }); // 1st Enter at 49
    fireEvent.keyDown(inputB1, { key: "Tab" }); // Replay #50
    // F5 immediately BEFORE 2nd Enter!
    viewB1.unmount();
    holdSaves = false;
    const serverAtF5B = await dictationApi.getById("dict-01");
    const viewB2 = renderWithQuery(<DictationWorkspace exercise={serverAtF5B} />);
    expect(screen.getByTestId("dictation-completed-paragraph")).not.toHaveTextContent(
      /Chưa hoàn thành/i,
    );
    await waitFor(async () => {
      const syncedB = await dictationApi.getById("dict-01");
      expect(syncedB.progress?.completedSentenceIds).toContain("dict-01-s1");
      expect(syncedB.progress?.sentenceStats[0]?.listenCount).toBe(50);
      expect(syncedB.progress?.sentenceStats[0]?.completed).toBe(true);
    });
    viewB2.unmount();
    heldResolvers.splice(0).forEach((r) => r());

    // Scenario C: 49 -> 1st Enter (correct) -> Save fails (500) -> Tab (#50) -> F5 -> retry succeeds!
    resetMockStore();
    window.localStorage.clear();
    let failSaves = true;
    saveSpy.mockImplementation(async (id, payload) => {
      if (failSaves) {
        throw new Error("Simulated 500 Network Error");
      }
      return realSave(id, payload);
    });
    const initialExC = await dictationApi.getById("dict-01");
    const viewC1 = renderWithQuery(<DictationWorkspace exercise={initialExC} />);
    const inputC1 = screen.getByTestId("dictation-input") as HTMLInputElement;
    for (let i = 0; i < 49; i++) {
      fireEvent.keyDown(inputC1, { key: "Tab" });
    }
    fireEvent.change(inputC1, {
      target: { value: s1Text },
    });
    fireEvent.keyDown(inputC1, { key: "Enter" });
    fireEvent.keyDown(inputC1, { key: "Tab" }); // Replay #50 while save failed!
    viewC1.unmount();

    failSaves = false;
    const serverAtF5C = await dictationApi.getById("dict-01");
    expect(serverAtF5C.progress?.completedCount ?? 0).toBe(0);
    const viewC2 = renderWithQuery(<DictationWorkspace exercise={serverAtF5C} />);
    await waitFor(async () => {
      const syncedC = await dictationApi.getById("dict-01");
      expect(syncedC.progress?.completedSentenceIds).toContain("dict-01-s1");
      expect(syncedC.progress?.sentenceStats[0]?.completed).toBe(true);
      expect(syncedC.progress?.sentenceStats[0]?.listenCount).toBe(50);
    });
    viewC2.unmount();

    // Scenario D: Unsolved sentence -> listen 50 -> F5 while Save pending -> stays incomplete, readOnly, full answer revealed!
    resetMockStore();
    window.localStorage.clear();
    holdSaves = true;
    saveSpy.mockImplementation(async (id, payload) => {
      if (holdSaves) {
        await new Promise<void>((resolve) => {
          heldResolvers.push(resolve);
        });
      }
      return realSave(id, payload);
    });
    const initialExD = await dictationApi.getById("dict-01");
    const viewD1 = renderWithQuery(<DictationWorkspace exercise={initialExD} />);
    const inputD1 = screen.getByTestId("dictation-input") as HTMLInputElement;
    for (let i = 0; i < 50; i++) {
      fireEvent.keyDown(inputD1, { key: "Tab" });
    }
    expect(await screen.findByTestId("dictation-incomplete-banner")).toBeInTheDocument();
    viewD1.unmount();
    holdSaves = false;
    const serverAtF5D = await dictationApi.getById("dict-01");
    const viewD2 = renderWithQuery(<DictationWorkspace exercise={serverAtF5D} />);
    expect(await screen.findByTestId("dictation-incomplete-banner")).toHaveTextContent(s1Text);
    expect((screen.getByTestId("dictation-input") as HTMLInputElement).readOnly).toBe(true);
    await waitFor(async () => {
      const syncedD = await dictationApi.getById("dict-01");
      expect(syncedD.progress?.incompleteSentenceIds).toContain("dict-01-s1");
      expect(syncedD.progress?.completedSentenceIds).not.toContain("dict-01-s1");
    });
    viewD2.unmount();
    heldResolvers.splice(0).forEach((r) => r());

    // Scenarios E & F: Save pending -> Reset -> new work in new session -> old Save resolves (never revives old progress; saves new session!)
    resetMockStore();
    window.localStorage.clear();
    let releaseStaleSave!: () => void;
    let interceptFirst = true;
    saveSpy.mockImplementation(async (id, payload) => {
      if (interceptFirst) {
        interceptFirst = false;
        await new Promise<void>((resolve) => {
          releaseStaleSave = resolve;
        });
      }
      return realSave(id, payload);
    });
    const initialExEF = await dictationApi.getById("dict-01");
    const viewEF = renderWithQuery(<DictationWorkspace exercise={initialExEF} />);
    const inputEF = screen.getByTestId("dictation-input") as HTMLInputElement;
    fireEvent.change(inputEF, {
      target: { value: s1Text },
    });
    fireEvent.keyDown(inputEF, { key: "Enter" });
    fireEvent.keyDown(inputEF, { key: "Enter" }); // Sentence 1 completed in epoch 0, Save #1 is now suspended in flight!
    expect(await screen.findByText("Câu 2 / 4")).toBeInTheDocument();

    // Trigger Reset while Save #1 is still in flight
    fireEvent.click(screen.getByRole("button", { name: /^Làm lại$/i }));
    await waitFor(() => {
      expect(screen.getByText("Câu 1 / 4")).toBeInTheDocument();
    });

    // Scenario E check before new work: release stale Save #1 -> old progress does NOT revive!
    // First do Scenario F simultaneously: listen once (Tab) on Sentence 1 in the new resetCount=1 session while Save #1 is STILL blocked, THEN release Save #1!
    const freshInputEF = screen.getByTestId("dictation-input") as HTMLInputElement;
    fireEvent.keyDown(freshInputEF, { key: "Tab" }); // listenCount=1 in resetCount=1 session
    releaseStaleSave();

    await waitFor(async () => {
      const afterResetSync = await dictationApi.getById("dict-01");
      expect(afterResetSync.progress?.resetCount).toBe(1);
      expect(afterResetSync.progress?.completedSentenceIds).toEqual([]);
      expect(afterResetSync.progress?.totalListens).toBe(1);
    });
    viewEF.unmount();

    // Scenario G: Teacher inserts a new first sentence & publishes (contentVersion 1 -> 2) while student solved s1 at 49 & replayed #50!
    resetMockStore();
    window.localStorage.clear();
    holdSaves = true;
    saveSpy.mockImplementation(async (id, payload) => {
      if (holdSaves) {
        await new Promise<void>((resolve) => {
          heldResolvers.push(resolve);
        });
      }
      return realSave(id, payload);
    });
    const initialExG = await dictationApi.getById("dict-01");
    const viewG = renderWithQuery(<DictationWorkspace exercise={initialExG} />);
    const inputG = screen.getByTestId("dictation-input") as HTMLInputElement;
    for (let i = 0; i < 49; i++) {
      fireEvent.keyDown(inputG, { key: "Tab" });
    }
    fireEvent.change(inputG, {
      target: { value: s1Text },
    });
    fireEvent.keyDown(inputG, { key: "Enter" });
    fireEvent.keyDown(inputG, { key: "Tab" }); // Replay #50
    fireEvent.keyDown(inputG, { key: "Enter" }); // Advance

    // Teacher prepends a new sentence and drops s2..s4, bumping contentVersion 1 -> 2
    await dictationApi.teacherUpdate("dict-01", {
      sentences: [
        { text: "Brand new intro sentence.", startTime: 0, endTime: 4 },
        { id: "dict-01-s1", text: s1Text, startTime: 4, endTime: 9 },
      ],
    });
    await dictationApi.teacherPublish("dict-01");

    // Release pending save -> hits 409 DICTATION_CONTENT_VERSION_MISMATCH -> remaps dict-01-s1 to index 1 and flushes checkpoint + 50 listens!
    holdSaves = false;
    heldResolvers.splice(0).forEach((r) => r());

    await waitFor(async () => {
      const syncedG = await dictationApi.getById("dict-01");
      expect(syncedG.contentVersion).toBe(2);
      expect(syncedG.progress?.completedSentenceIds).toEqual(["dict-01-s1"]);
      expect(syncedG.progress?.completedSentenceIndices).toEqual([1]);
      const remappedS1 = syncedG.progress?.sentenceStats.find(
        (s) => s.sentenceId === "dict-01-s1",
      );
      expect(remappedS1?.completed).toBe(true);
      expect(remappedS1?.incomplete).toBe(false);
      expect(remappedS1?.listenCount).toBe(50);
    });
    viewG.unmount();
    saveSpy.mockRestore();
  });

  it("Alt+Shift skips the current sentence as skipped/incomplete and advances to the next sentence", async () => {
    const saveSpy = vi.spyOn(dictationApi, "saveProgress");
    const ex = await dictationApi.getById("dict-01");
    renderWithQuery(<DictationWorkspace exercise={ex} />);

    expect(screen.getByText("Câu 1 / 4")).toBeInTheDocument();
    const input = screen.getByTestId("dictation-input");
    fireEvent.keyDown(input, { key: "Shift", altKey: true, shiftKey: true });

    expect(await screen.findByText("Câu 2 / 4")).toBeInTheDocument();
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalled();
      const lastCall = saveSpy.mock.calls[saveSpy.mock.calls.length - 1]?.[1];
      const s1Stat = lastCall?.sentenceStats?.find(
        (st) => st.sentenceId === "dict-01-s1",
      );
      expect(s1Stat?.completed).toBe(false);
      expect(s1Stat?.incomplete).toBe(true);
      expect(s1Stat?.skipped).toBe(true);
    });
  });

  it("hides the upper Đoạn đã chép pane when kind === 'SHORT_DRILL'", () => {
    const shortDrill: DictationExerciseDetail = {
      ...SAMPLE_EXERCISE,
      id: "dict-short-1",
      kind: "SHORT_DRILL",
    };
    renderWithQuery(<DictationWorkspace exercise={shortDrill} />);
    expect(screen.queryByTestId("dictation-transcript-pane")).not.toBeInTheDocument();
    expect(screen.getByTestId("dictation-typing-pane")).toBeInTheDocument();
  });

  it("replays the new sentence twice on advance when autoplay '2 lần' is selected", async () => {
    const audioPlays: Array<{ index: number; rate: number }> = [];
    const speakMock = vi.fn((utter: { onstart?: () => void; onend?: () => void }) => {
      utter.onstart?.();
      window.setTimeout(() => {
        utter.onend?.();
      }, 20);
    });
    const originalSpeech = window.speechSynthesis;
    const originalUtter = window.SpeechSynthesisUtterance;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { speak: speakMock, cancel: vi.fn() },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class FakeUtterance {
        lang = "";
        rate = 1;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(public text: string) {}
      },
    });

    try {
      renderWithQuery(
        <DictationWorkspace
          exercise={SAMPLE_EXERCISE}
          onAudioPlay={(index, rate) => audioPlays.push({ index, rate })}
        />,
      );

      // Select autoplay "2 lần"
      fireEvent.click(screen.getByRole("button", { name: "2 lần" }));

      const input = screen.getByTestId("dictation-input");
      fireEvent.change(input, {
        target: { value: SAMPLE_EXERCISE.sentences[0]!.text },
      });
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.keyDown(input, { key: "Enter" });

      await waitFor(
        () => {
          expect(audioPlays.filter((p) => p.index === 1).length).toBe(2);
        },
        { timeout: 2000 },
      );
    } finally {
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: originalSpeech,
      });
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        configurable: true,
        value: originalUtter,
      });
    }
  });

  it("restores finished state after Alt+Shift skipping the final sentence (both local draft and server-only reload) and keeps SHORT_DRILL out of Từ bài Listening tab", async () => {
    resetMockStore();
    window.localStorage.clear();

    // Create a 5-sentence exercise so 4/5 completed + 1 skipped = 80% PASS!
    const fiveEx = await dictationApi.teacherCreate({
      title: "Five Sentence Skip Reload",
      sentences: [
        { text: "Sentence one." },
        { text: "Sentence two." },
        { text: "Sentence three." },
        { text: "Sentence four." },
        { text: "Sentence five." },
      ],
    });
    const published = await dictationApi.teacherPublish(fiveEx.id);

    const view1 = renderWithQuery(<DictationWorkspace exercise={published} />);
    const input = screen.getByTestId("dictation-input");
    for (let i = 0; i < 4; i++) {
      fireEvent.change(input, { target: { value: published.sentences[i]!.text } });
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.keyDown(input, { key: "Enter" });
    }
    expect(await screen.findByText("Câu 5 / 5")).toBeInTheDocument();

    // Skip final (5th) sentence via Alt+Shift -> finishes exercise (4/5 = 80%)
    fireEvent.keyDown(input, { key: "Shift", altKey: true, shiftKey: true });
    expect(await screen.findByText(/Hoàn thành bài! Đúng 4\/5 câu \(80%\)/i)).toBeInTheDocument();

    await waitFor(async () => {
      const synced = await dictationApi.getById(published.id);
      expect(synced.progress?.skippedCount).toBe(1);
      expect(synced.progress?.isCompleted).toBe(true);
    });
    view1.unmount();

    // Reload WITH local draft intact -> must stay finished!
    const serverAfterSkip = await dictationApi.getById(published.id);
    const view2 = renderWithQuery(<DictationWorkspace exercise={serverAfterSkip} />);
    expect(await screen.findByText(/Hoàn thành bài! Đúng 4\/5 câu \(80%\)/i)).toBeInTheDocument();
    expect(screen.queryByTestId("dictation-incomplete-banner")).not.toBeInTheDocument();
    view2.unmount();

    // Reload WITH cleared localStorage (server-only reload on another device) -> MUST still stay finished!
    window.localStorage.clear();
    const view3 = renderWithQuery(<DictationWorkspace exercise={serverAfterSkip} />);
    expect(await screen.findByText(/Hoàn thành bài! Đúng 4\/5 câu \(80%\)/i)).toBeInTheDocument();
    expect(screen.queryByTestId("dictation-incomplete-banner")).not.toBeInTheDocument();
    view3.unmount();

    // Screen 21: SHORT_DRILL appears only on 'Bài câu ngắn' tab, never in 'Từ bài Listening' tab; no duplicate button on SHORT_DRILL tab
    await dictationApi.teacherCreate({
      title: "Short Drill Only Exercise",
      kind: "SHORT_DRILL",
      sentences: [{ text: "Quick drill line." }],
    });
    const teacherView = renderWithQuery(<TeacherDictationListPage />);
    expect(await screen.findByText("Five Sentence Skip Reload")).toBeInTheDocument();
    expect(screen.queryByText("Short Drill Only Exercise")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Bài câu ngắn" }));
    expect(await screen.findByText("Short Drill Only Exercise")).toBeInTheDocument();
    expect(screen.queryByText("Five Sentence Skip Reload")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Tạo bài câu ngắn/i })).toHaveLength(1);
    teacherView.unmount();
  });
});
