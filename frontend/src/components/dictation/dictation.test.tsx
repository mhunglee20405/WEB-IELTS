import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
});
