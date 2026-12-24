import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeacherFullTestBuilderPage from "@/app/teacher/question-bank/full-test-builder/page";
import { ExamTestBuilder } from "@/components/teacher/exam-test-builder";
import { ListeningTestBuilder } from "@/components/teacher/listening-test-builder";
import {
  createEmptyDraftPart,
  toDraftPart,
  type DraftPart,
} from "@/components/teacher/exam-builder-types";
import * as clientModule from "@/lib/api/client";
import {
  buildAcceptedKeys,
  normalizeTeacherTestDetail,
  teacherExamTestsApi,
} from "@/lib/api/endpoints/teacher-exam-tests";
import { dispatchMockRequest, resetMockStore } from "@/lib/api/mocks/router";
import type { ExamTestDetailAuthoring } from "@/lib/api/types";

let mockModeFlag = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/teacher/question-bank",
  useParams: () => ({}),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => mockModeFlag,
  };
});

// Lightweight RichTextEditor mock for fast JSDOM component tests
vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return {
    ...actual,
    RichTextEditor: ({
      id,
      value,
      onChange,
      disabled,
    }: {
      id?: string;
      value: string;
      onChange: (val: string) => void;
      disabled?: boolean;
    }) => (
      <textarea
        data-testid={id ?? "mock-rte"}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    ),
  };
});

function renderWithQuery(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}

describe("Sprint 1 — Teacher Exam Builder Data Integrity & Atomic Save", () => {
  beforeEach(() => {
    mockModeFlag = true;
    resetMockStore();
    vi.restoreAllMocks();
  });

  it("updates published Listening timers without publishing a new version", async () => {
    const test = await teacherExamTestsApi.getById("exam-list-full-01");
    renderWithQuery(<ExamTestBuilder initialTest={test} />);
    fireEvent.change(screen.getByLabelText(/Lượt đầu khi làm riêng/), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Lượt đầu cả đề/), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText(/Thời gian từ lượt thứ hai/), { target: { value: "65" } });
    fireEvent.click(screen.getByRole("button", { name: /Áp dụng thời gian/ }));
    await screen.findByText(/Đã lưu thời gian/);
    const updated = await teacherExamTestsApi.getById(test.id);
    expect(updated.parts[0]?.durationSeconds).toBe(0);
    expect(updated).toMatchObject({
      version: test.version, retryDurationSeconds: 3900, totalDurationSeconds: 2400,
    });
  });

  it("buildAcceptedKeys preserves primary correctAnswer alongside acceptedAnswers, trimmed & deduplicated", () => {
    expect(buildAcceptedKeys("colour", ["color"])).toEqual(["colour", "color"]);
    expect(buildAcceptedKeys("  colour ", ["colour", " color ", ""])).toEqual([
      "colour",
      "color",
    ]);
    expect(buildAcceptedKeys([" A ", "C"], ["C", " D "])).toEqual(["A", "C", "D"]);
    expect(buildAcceptedKeys(undefined, [" fallback "])).toEqual(["fallback"]);
    expect(buildAcceptedKeys("", undefined)).toEqual([]);
  });

  it("preserves primary correctAnswer, explanation, maxSelections, diagramImageUrl, and translation fields across live API endpoints", async () => {
    mockModeFlag = false;
    const apiSpy = vi.spyOn(clientModule, "apiRequest").mockImplementation(async (opts) => {
      if (opts.method === "POST" && opts.path.endsWith("/parts")) {
        return { id: "srv-part-1", ordinal: 1 };
      }
      return { id: "srv-test-1", parts: [] };
    });

    await teacherExamTestsApi.createPart("test-live-1", {
      partNumber: 1,
      partType: "PASSAGE",
      title: "Passage 1",
      passageHtml: "<p>Content</p>",
      sampleTranslationHtml: "<p>Bản dịch mẫu</p>",
      minTranslationWords: 45,
      questionGroups: [
        {
          groupNumber: 1,
          title: "Diagram Group",
          instructionHtml: "<p>Label diagram</p>",
          questionType: "DIAGRAM_LABEL_COMPLETION",
          diagramImageUrl: "/media/diagram-1.png",
          maxWords: 2,
          questions: [
            {
              questionNumber: 1,
              prompt: "Pump",
              questionType: "DIAGRAM_LABEL_COMPLETION",
              correctAnswer: "colour",
              acceptedAnswers: ["color"],
              maxWords: 1,
              maxSelections: 2,
              explanation: "UK and US spelling accepted",
            },
          ],
        },
      ],
    });

    const createGroupCall = apiSpy.mock.calls.find((c) =>
      c[0].path.includes("/question-groups"),
    );
    expect(createGroupCall).toBeDefined();
    expect(createGroupCall?.[0].body).toMatchObject({
      diagramImageUrl: "/media/diagram-1.png",
      questions: [
        expect.objectContaining({
          maxSelections: 2,
          explanation: "UK and US spelling accepted",
          grading: expect.objectContaining({
            acceptedKeys: ["colour", "color"],
          }),
        }),
      ],
    });

    await teacherExamTestsApi.createQuestionGroup("test-live-1", "srv-part-1", {
      groupNumber: 2,
      instructionHtml: "<p>Choose TWO</p>",
      questionType: "MULTIPLE_CHOICE_MULTIPLE",
      diagramImageUrl: "/media/diagram-2.png",
      questions: [
        {
          questionNumber: 2,
          prompt: "Select two",
          questionType: "MULTIPLE_CHOICE_MULTIPLE",
          correctAnswer: ["A", "C"],
          acceptedAnswers: ["C", "E"],
          maxSelections: 2,
          explanation: "Both A and C are stated",
        },
      ],
    });

    const directGroupCall = apiSpy.mock.calls[apiSpy.mock.calls.length - 1];
    expect(directGroupCall?.[0].body).toMatchObject({
      diagramImageUrl: "/media/diagram-2.png",
      questions: [
        expect.objectContaining({
          maxSelections: 2,
          explanation: "Both A and C are stated",
          grading: expect.objectContaining({
            acceptedKeys: ["A", "C", "E"],
          }),
        }),
      ],
    });

    await teacherExamTestsApi.updateQuestionGroup("test-live-1", "grp-1", {
      diagramImageUrl: "/media/diagram-updated.png",
      questions: [
        {
          questionNumber: 1,
          prompt: "Updated prompt",
          questionType: "SHORT_ANSWER",
          correctAnswer: "theatre",
          acceptedAnswers: ["theater"],
          maxSelections: 1,
          explanation: "Paragraph B",
        },
      ],
    });

    const patchGroupCall = apiSpy.mock.calls[apiSpy.mock.calls.length - 1];
    expect(patchGroupCall?.[0].body).toMatchObject({
      diagramImageUrl: "/media/diagram-updated.png",
      questions: [
        expect.objectContaining({
          maxSelections: 1,
          explanation: "Paragraph B",
          grading: expect.objectContaining({
            acceptedKeys: ["theatre", "theater"],
          }),
        }),
      ],
    });

    await teacherExamTestsApi.replaceStructure("test-live-1", [
      {
        id: "existing-part-id",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Passage 1",
        passageHtml: "<p>Body</p>",
        sampleTranslationHtml: "<p>Dịch chuẩn</p>",
        minTranslationWords: 60,
        questionGroups: [
          {
            groupNumber: 1,
            instructionHtml: "<p>Fill</p>",
            questionType: "NOTE_COMPLETION",
            diagramImageUrl: "/media/chart.png",
            questions: [
              {
                questionNumber: 1,
                prompt: "Word",
                questionType: "NOTE_COMPLETION",
                correctAnswer: "centre",
                acceptedAnswers: ["center"],
                maxSelections: 1,
                explanation: "Audio 01:15",
              },
            ],
          },
        ],
      },
    ]);

    const replaceCall = apiSpy.mock.calls[apiSpy.mock.calls.length - 1];
    expect(replaceCall?.[0]).toMatchObject({
      method: "PUT",
      path: "/teacher/exam-tests/test-live-1/structure",
    });
    expect(replaceCall?.[0].body).toMatchObject({
      parts: [
        expect.objectContaining({
          id: "existing-part-id",
          sampleTranslationHtml: "<p>Dịch chuẩn</p>",
          minTranslationWords: 60,
          questionGroups: [
            expect.objectContaining({
              diagramImageUrl: "/media/chart.png",
              questions: [
                expect.objectContaining({
                  maxSelections: 1,
                  explanation: "Audio 01:15",
                  grading: expect.objectContaining({
                    acceptedKeys: ["centre", "center"],
                  }),
                }),
              ],
            }),
          ],
        }),
      ],
    });
  });

  it("normalizeTeacherTestDetail maps sampleTranslationHtml, minTranslationWords, diagramImageUrl, and flat audio restrictions", () => {
    const normalized = normalizeTeacherTestDetail({
      id: "test-norm-1",
      title: "Listening & Reading Normalized",
      skill: "LISTENING",
      status: "DRAFT",
      version: 1,
      parts: [
        {
          id: "part-flat-audio",
          ordinal: 1,
          type: "SECTION",
          title: "Section 1",
          sampleTranslationHtml: "<p>Mẫu dịch đoạn 1</p>",
          minTranslationWords: 55,
          audioAssetId: "aud-99",
          audioPlaybackUrl: "/media/aud-99.mp3",
          audioAllowPause: false,
          audioAllowSeek: false,
          audioMaxPlayCount: 2,
          durationSeconds: 310,
          questionGroups: [
            {
              id: "grp-flat-1",
              order: 1,
              type: "DIAGRAM_LABEL_COMPLETION",
              instruction: "<p>Label the map</p>",
              diagramImageUrl: "/media/map.png",
              questions: [
                {
                  id: "q-flat-1",
                  number: 1,
                  prompt: "Library",
                  type: "DIAGRAM_LABEL_COMPLETION",
                  maxSelections: 2,
                  explanation: "Opposite main gate",
                  grading: {
                    acceptedKeys: ["colour", "color"],
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    const part = normalized.parts[0]!;
    expect(part.sampleTranslationHtml).toBe("<p>Mẫu dịch đoạn 1</p>");
    expect(part.minTranslationWords).toBe(55);
    expect(part.audioAsset).toMatchObject({
      assetId: "aud-99",
      playbackUrl: "/media/aud-99.mp3",
      allowPause: false,
      allowSeek: false,
      maxPlayCount: 2,
      durationSeconds: 310,
    });
    expect(part.questionGroups[0]!.diagramImageUrl).toBe("/media/map.png");
    expect(part.questionGroups[0]!.questions[0]!.maxSelections).toBe(2);
    expect(part.questionGroups[0]!.questions[0]!.explanation).toBe("Opposite main gate");
    expect(part.questionGroups[0]!.questions[0]!.correctAnswer).toBe("colour");
    expect(part.questionGroups[0]!.questions[0]!.acceptedAnswers).toEqual([
      "colour",
      "color",
    ]);
  });

  it("uses atomic replaceStructure in ExamTestBuilder when editing an existing test and syncs returned server part IDs", async () => {
    const existing = await teacherExamTestsApi.getById("exam-read-full-01");
    const firstPartOriginalId = existing.parts[0]!.id;

    const replaceSpy = vi.spyOn(teacherExamTestsApi, "replaceStructure");
    const deletePartSpy = vi.spyOn(teacherExamTestsApi, "deletePart");
    const createPartSpy = vi.spyOn(teacherExamTestsApi, "createPart");

    renderWithQuery(<ExamTestBuilder initialTest={existing} />);

    // Add a new passage (initially without an id) and save draft
    fireEvent.click(screen.getByRole("button", { name: /Thêm Passage/i }));
    fireEvent.click(screen.getByRole("button", { name: /Lưu bản nháp/i }));

    expect(
      await screen.findByText(/Đã lưu bản nháp đề thi thành công/i),
    ).toBeInTheDocument();

    expect(deletePartSpy).not.toHaveBeenCalled();
    expect(createPartSpy).not.toHaveBeenCalled();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy.mock.calls[0]?.[0]).toBe("exam-read-full-01");
    expect(replaceSpy.mock.calls[0]?.[1]?.[0]?.id).toBe(firstPartOriginalId);
    expect(replaceSpy.mock.calls[0]?.[1]?.[3]?.id).toBeUndefined();

    // Save a second time: the newly created 4th part must now carry the synced server part.id!
    fireEvent.change(screen.getByLabelText(/Tiêu đề đề thi/i), {
      target: { value: "IELTS Reading Full Test 01 — Edited Twice" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu bản nháp/i }));

    await waitFor(() => {
      expect(replaceSpy).toHaveBeenCalledTimes(2);
    });
    const secondSaveParts = replaceSpy.mock.calls[1]?.[1] ?? [];
    expect(secondSaveParts[0]?.id).toBe(firstPartOriginalId);
    expect(secondSaveParts[3]?.id).toBeTruthy();

    // Also verify mock router supports DELETE question-group & POST archive
    const groupIdToDelete = existing.parts[0]!.questionGroups[0]!.id;
    const delRes = await dispatchMockRequest<{ ok: boolean }>({
      method: "DELETE",
      path: `/teacher/exam-tests/exam-read-full-01/question-groups/${groupIdToDelete}`,
    });
    expect(delRes.ok).toBe(true);

    const archived = await dispatchMockRequest<ExamTestDetailAuthoring>({
      method: "POST",
      path: "/teacher/exam-tests/exam-read-full-01/archive",
    });
    expect(archived.status).toBe("ARCHIVED");
  });

  it("preserves sampleTranslationHtml and minTranslationWords in TeacherFullTestBuilderPage assembly", async () => {
    const sourceTest = await teacherExamTestsApi.getById("exam-read-full-01");
    sourceTest.parts[0]!.sampleTranslationHtml = "<p>Bản dịch mẫu đoạn 1</p>";
    sourceTest.parts[0]!.minTranslationWords = 80;
    sourceTest.parts[0]!.questionGroups[0]!.diagramImageUrl = "/media/p1-diag.png";

    vi.spyOn(teacherExamTestsApi, "getById").mockResolvedValue(sourceTest);
    const createPartSpy = vi.spyOn(teacherExamTestsApi, "createPart");

    renderWithQuery(<TeacherFullTestBuilderPage />);

    const addButtons = await screen.findAllByRole("button", { name: /^Thêm$/i });
    fireEvent.click(addButtons[0]!);

    fireEvent.change(screen.getByLabelText(/Tiêu đề Full Test/i), {
      target: { value: "Assembled Full Reading Test" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Tạo bản nháp & Sửa tiếp/i }));

    await waitFor(() => {
      expect(createPartSpy).toHaveBeenCalledTimes(1);
    });

    const sentPart = createPartSpy.mock.calls[0]?.[1];
    expect(sentPart?.sampleTranslationHtml).toBe("<p>Bản dịch mẫu đoạn 1</p>");
    expect(sentPart?.minTranslationWords).toBe(80);
    expect(sentPart?.questionGroups?.[0]?.diagramImageUrl).toBe("/media/p1-diag.png");
  });

  it("escapes &, <, > in ListeningTestBuilder group instruction input and decodes entities cleanly", () => {
    let latestParts: DraftPart[] = [createEmptyDraftPart("LISTENING", 0)];
    const setParts: React.Dispatch<React.SetStateAction<DraftPart[]>> = (updater) => {
      latestParts = typeof updater === "function" ? updater(latestParts) : updater;
    };

    const { rerender } = render(
      <ListeningTestBuilder
        testTitle="Listening Escape Test"
        parts={latestParts}
        setParts={setParts}
        isPublishedLocked={false}
        uploadPercent={{}}
        previewAudioUrl={{}}
        onAudioFileChange={vi.fn()}
        onSetPreviewAudioUrl={vi.fn()}
        onError={vi.fn()}
        markDirty={vi.fn()}
      />,
    );

    const instructionInput = screen.getByPlaceholderText(
      /Complete the notes below\. Write ONE WORD ONLY/i,
    ) as HTMLInputElement;

    fireEvent.change(instructionInput, {
      target: { value: "Write < 3 words & > 0 numbers" },
    });

    expect(latestParts[0]!.groups[0]!.instructionHtml).toBe(
      "<p>Write &lt; 3 words &amp; &gt; 0 numbers</p>",
    );

    rerender(
      <ListeningTestBuilder
        testTitle="Listening Escape Test"
        parts={latestParts}
        setParts={setParts}
        isPublishedLocked={false}
        uploadPercent={{}}
        previewAudioUrl={{}}
        onAudioFileChange={vi.fn()}
        onSetPreviewAudioUrl={vi.fn()}
        onError={vi.fn()}
        markDirty={vi.fn()}
      />,
    );

    expect(instructionInput.value).toBe("Write < 3 words & > 0 numbers");
  });

  it("preserves MCQ-multi maxSelections/answers round-trip, audioPlaybackUrl-only parts, group.id in replaceStructure, and newVersion action", async () => {
    const normalized = normalizeTeacherTestDetail({
      id: "test-mc-multi",
      title: "MCQ Multi Test",
      skill: "LISTENING",
      status: "PUBLISHED",
      version: 2,
      parts: [
        {
          id: "507f1f77bcf86cd799439051",
          ordinal: 1,
          type: "SECTION",
          title: "Section 1",
          audioPlaybackUrl: "https://cdn.ielts.vn/section1.mp3",
          audioAllowPause: false,
          audioAllowSeek: false,
          audioMaxPlayCount: 1,
          questionGroups: [
            {
              id: "507f1f77bcf86cd799439052",
              order: 1,
              type: "MULTIPLE_CHOICE_MULTIPLE",
              maxSelections: 3,
              questions: [
                {
                  number: 1,
                  prompt: "Choose THREE letters A-F",
                  type: "MULTIPLE_CHOICE_MULTIPLE",
                  options: [
                    { key: "A", text: "Opt A" },
                    { key: "B", text: "Opt B" },
                    { key: "C", text: "Opt C" },
                    { key: "D", text: "Opt D" },
                  ],
                  correctAnswer: "A",
                  acceptedAnswers: ["A", "C", "D"],
                },
              ],
            },
          ],
        },
      ],
    });

    // q.maxSelections was omitted -> must NOT be forced to 1!
    expect(normalized.parts[0]!.questionGroups[0]!.questions[0]!.maxSelections).toBeUndefined();
    const draftPart = toDraftPart(normalized.parts[0]!);
    expect(draftPart.groups[0]!.questions[0]!.maxSelections).toBe(3);
    expect(draftPart.groups[0]!.questions[0]!.correctAnswerText).toBe("A, C, D");
    expect(draftPart.groups[0]!.questions[0]!.acceptedAnswersText).toBe("");

    mockModeFlag = false;
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    const fetchSpy = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ data: normalized }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    renderWithQuery(<ExamTestBuilder initialTest={normalized} />);

    // Renders "Tạo phiên bản nháp mới" button on PUBLISHED test and maxSelections input for MCQ-multi
    expect(screen.getByRole("button", { name: /Tạo phiên bản nháp mới/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Số đáp án cần chọn/i)).toHaveValue(3);

    fireEvent.click(screen.getByRole("button", { name: /Lưu bản nháp/i }));
    await waitFor(() => {
      const structCall = fetchSpy.mock.calls.find(([url, init]) =>
        String(url).includes("/structure") && init?.method === "PUT",
      );
      expect(structCall).toBeDefined();
      const parsedBody = JSON.parse(String(structCall?.[1]?.body));
      // Preserves group.id AND audioPlaybackUrl even when audioAssetId is ""!
      expect(parsedBody.parts[0].questionGroups[0].id).toBe("507f1f77bcf86cd799439052");
      expect(parsedBody.parts[0].audioPlaybackUrl).toBe("https://cdn.ielts.vn/section1.mp3");
      expect(parsedBody.parts[0].audioAllowPause).toBe(false);
      expect(parsedBody.parts[0].questionGroups[0].questions[0].maxSelections).toBe(3);
      expect(
        parsedBody.parts[0].questionGroups[0].questions[0].grading.acceptedKeys,
      ).toEqual(["A", "C", "D"]);
    });
    vi.unstubAllEnvs();
  });
});
