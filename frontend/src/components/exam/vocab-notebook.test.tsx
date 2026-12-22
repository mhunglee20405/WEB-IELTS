import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentAssignmentWorkspacePage from "@/app/student/assignments/[studentAssignmentId]/page";
import StudentAssignmentReviewPage from "@/app/student/assignments/[studentAssignmentId]/review/page";
import StudentAssignmentTranslationPage from "@/app/student/assignments/[studentAssignmentId]/translation/page";
import StudentExamAttemptPage from "@/app/student/exam/[attemptId]/page";
import StudentVocabNotebookPage from "@/app/student/vocab-notebook/page";
import { assignmentsApi, examAttemptsApi, teacherExamTestsApi, vocabularyApi } from "@/lib/api/endpoints";
import { dispatchMockRequest, resetMockStore } from "@/lib/api/mocks/router";
import { ReadingExamView } from "./reading-exam-view";
import type { ExamAnswerValue, ExamPartPublic } from "@/lib/api/types";
import { extractContextSentence, splitSentenceByWord } from "@/lib/exam/vocab-context";

const mockReplace = vi.fn();
let mockParams: Record<string, string> = {};

vi.mock("next/navigation", () => ({
  useParams: () => mockParams,
  useRouter: () => ({ push: vi.fn(), replace: mockReplace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/auth/auth-provider", async () => {
  const { createContext } = await import("react");
  const mockAuthValue = {
    status: "authenticated" as const,
    user: {
      id: "stu-01",
      email: "student@ielts.vn",
      fullName: "Khổng Phú Cường",
      roles: ["student"],
      status: "active" as const,
      timezone: "Asia/Ho_Chi_Minh",
    },
  };
  return {
    AuthContext: createContext(mockAuthValue),
    useAuth: () => mockAuthValue,
  };
});

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => true,
  };
});

function renderWithQuery(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

const SAMPLE_READING_PARTS: ExamPartPublic[] = [
  {
    id: "part-r1-p1",
    partNumber: 1,
    partType: "PASSAGE",
    title: "Passage 1 — Urban Microclimates",
    passageTitle: "Vertical Farming and Urban Microclimates",
    passageHtml:
      "<p>Modern cities absorb solar radiation far more intensely than surrounding rural landscapes, generating urban heat islands that drive up summer cooling demand. Dr. Smith noted a 2.5 percent drop in surface heat near green facades.</p>",
    questionCount: 1,
    questionNumberRange: { start: 1, end: 1 },
    questionGroups: [
      {
        id: "grp-r-1",
        partId: "part-r1-p1",
        groupNumber: 1,
        title: "Question 1",
        instructionHtml: "<p>Choose TRUE, FALSE or NOT GIVEN.</p>",
        questionType: "TRUE_FALSE_NOT_GIVEN",
        questionNumberStart: 1,
        questionNumberEnd: 1,
        questions: [
          {
            id: "1",
            groupId: "grp-r-1",
            questionNumber: 1,
            prompt: "Urban surfaces absorb less heat than rural fields.",
            questionType: "TRUE_FALSE_NOT_GIVEN",
          },
        ],
      },
    ],
  },
];

describe("Contextual Vocabulary Notebook — Context Extraction, Reading Modes & Student Page", () => {
  beforeEach(() => {
    resetMockStore();
    mockReplace.mockClear();
    mockParams = {};
  });
  it("extracts exact sentence containing selected text while preserving decimals and abbreviations", () => {
    const paragraph =
      "Dr. Smith reported a 2.5 percent cooling shift. Meanwhile, urban heat islands intensify summer electricity peaks in dense megacities.";
    const selected = "urban heat islands";
    const offset = paragraph.indexOf(selected);

    const extracted = extractContextSentence(paragraph, selected, offset);
    expect(extracted).toBe(
      "Meanwhile, urban heat islands intensify summer electricity peaks in dense megacities.",
    );

    const segments = splitSentenceByWord(extracted, "urban heat islands");
    expect(segments.some((s) => s.highlight && s.text.toLowerCase() === "urban heat islands")).toBe(
      true,
    );
  });

  it("hides Contextual Vocab Drawer in Exam Mode (enableVocabNotebook=false) and activates it in Review/Practice Mode", async () => {
    function Harness({ enableVocab }: { enableVocab: boolean }) {
      const [answers, setAnswers] = useState<Record<string, ExamAnswerValue | undefined>>({});
      return (
        <ReadingExamView
          parts={SAMPLE_READING_PARTS}
          activePartId="part-r1-p1"
          onSelectPart={vi.fn()}
          answers={answers}
          flaggedIds={new Set()}
          activeQuestionId={null}
          enableVocabNotebook={enableVocab}
          onAnswerChange={(id, v) => setAnswers((p) => ({ ...p, [id]: v }))}
        />
      );
    }

    const { rerender } = renderWithQuery(<Harness enableVocab={false} />);
    expect(screen.getByTestId("reading-notes-toggle-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("reading-vocab-drawer-btn")).not.toBeInTheDocument();

    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Harness enableVocab={true} />
      </QueryClientProvider>,
    );

    const drawerBtn = await screen.findByTestId("reading-vocab-drawer-btn");
    expect(drawerBtn).toBeInTheDocument();

    fireEvent.click(drawerBtn);
    const drawer = await screen.findByTestId("reading-vocab-drawer");
    expect(drawer).toBeInTheDocument();
    expect(
      await within(drawer).findByText(/vi khí hậu \(khí hậu cục bộ trong khu vực nhỏ\)/i),
    ).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: /Lưu tất cả/i })).toBeInTheDocument();
  });

  it("supports listing, toggling status, editing, and deleting vocabulary in /student/vocab-notebook", async () => {
    renderWithQuery(<StudentVocabNotebookPage />);

    // Seeded vocab entry appears
    expect(await screen.findByText(/hiệu ứng đảo nhiệt đô thị/i)).toBeInTheDocument();
    expect(screen.getAllByText("urban heat island").length).toBeGreaterThanOrEqual(1);

    // Quick status toggle: Đang học -> Đã thuộc
    const statusPill = screen.getByTitle(/Bấm để chuyển nhanh trạng thái/i);
    expect(statusPill).toHaveTextContent("Đang học");
    fireEvent.click(statusPill);
    await waitFor(() => {
      expect(screen.getByTitle(/Bấm để chuyển nhanh trạng thái/i)).toHaveTextContent("Đã thuộc");
    });

    // Edit entry modal
    fireEvent.click(screen.getByRole("button", { name: /Sửa urban heat island/i }));
    const editModal = await screen.findByTestId("vocab-notebook-edit-modal");
    expect(editModal).toBeInTheDocument();
    const meaningInput = within(editModal).getByDisplayValue("hiệu ứng đảo nhiệt đô thị");
    fireEvent.change(meaningInput, {
      target: { value: "hiệu ứng đảo nhiệt tại khu vực đô thị" },
    });
    fireEvent.click(within(editModal).getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(screen.queryByTestId("vocab-notebook-edit-modal")).not.toBeInTheDocument();
      expect(screen.getByText("hiệu ứng đảo nhiệt tại khu vực đô thị")).toBeInTheDocument();
    });

    // Delete confirmation & removal
    fireEvent.click(screen.getByRole("button", { name: /Xóa urban heat island/i }));
    expect(
      await screen.findByText(/Xóa từ "urban heat island" khỏi sổ từ vựng\?/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận xóa/i }));

    await waitFor(() => {
      expect(screen.queryByText("hiệu ứng đảo nhiệt tại khu vực đô thị")).not.toBeInTheDocument();
    });
  });

  it("shows Contextual Vocab Drawer in Reading Assignment workspace, CBT assignment mode, and Review/Translation when not strictExamMode, while hiding during strictExamMode", async () => {
    // 1. Create a standard homework Reading assignment from ExamTest exam-read-full-01 (PART part-r1-p1)
    const todayIso = new Date().toISOString().slice(0, 10);
    await assignmentsApi.create({
      courseId: "crs-01",
      exerciseId: "exam-read-full-01",
      examTestId: "exam-read-full-01",
      title: "Homework Reading Passage 1",
      assignedDate: todayIso,
      openAt: new Date(Date.now() - 60_000).toISOString(),
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      requiredScope: "PART",
      requiredPartId: "part-r1-p1",
      allowRetake: true,
      strictExamMode: false,
    });

    const listRes = await assignmentsApi.listMine({ page: 1, limit: 20 });
    const hwSa = listRes.items.find((i) => i.title === "Homework Reading Passage 1");
    expect(hwSa).toBeDefined();

    mockParams = { studentAssignmentId: hwSa!.studentAssignmentId };
    const { unmount: unmountAsg } = renderWithQuery(<StudentAssignmentWorkspacePage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/student\/exam\//)));
    expect(screen.queryByText(/Tiến độ trả lời|Mở Phòng thi CBT/i)).not.toBeInTheDocument();
    unmountAsg();
    const attemptId = mockReplace.mock.calls[0]![0].split("/").pop();
    expect(await examAttemptsApi.getById(attemptId)).toMatchObject({
      studentAssignmentId: hwSa!.studentAssignmentId, mode: "PART", partId: "part-r1-p1",
    });
    mockReplace.mockClear();
    const resumed = renderWithQuery(<StudentAssignmentWorkspacePage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/student/exam/${attemptId}`));
    resumed.unmount();

    mockParams = { attemptId };
    const { unmount: unmountCbtHw } = renderWithQuery(<StudentExamAttemptPage />);
    const vocabBtn = await screen.findByTestId("reading-vocab-drawer-btn");
    expect(vocabBtn).toBeInTheDocument();

    fireEvent.click(vocabBtn);
    const drawer = await screen.findByTestId("reading-vocab-drawer");
    expect(
      await within(drawer).findByText(/vi khí hậu \(khí hậu cục bộ trong khu vực nhỏ\)/i),
    ).toBeInTheDocument();
    unmountCbtHw();

    // 2. Strict timed exam assignment hides Sổ từ vựng during active doing, while Translation screen allows it
    await assignmentsApi.create({
      courseId: "crs-02",
      exerciseId: "exam-read-full-01",
      examTestId: "exam-read-full-01",
      title: "Strict Exam Reading Passage 1",
      assignedDate: todayIso,
      openAt: new Date(Date.now() - 60_000).toISOString(),
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      requiredScope: "FULL",
      allowRetake: false,
      strictExamMode: true,
    });
    const listRes2 = await assignmentsApi.listMine({ page: 1, limit: 20 });
    const strictSa = listRes2.items.find((i) => i.title === "Strict Exam Reading Passage 1");
    expect(strictSa).toBeDefined();

    mockParams = { studentAssignmentId: strictSa!.studentAssignmentId };
    mockReplace.mockClear();
    const strictEntry = renderWithQuery(<StudentAssignmentWorkspacePage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/student\/exam\//)));
    strictEntry.unmount();
    const strictId = mockReplace.mock.calls[0]![0].split("/").pop();
    expect(await examAttemptsApi.getById(strictId)).toMatchObject({
      studentAssignmentId: strictSa!.studentAssignmentId, mode: "FULL", partId: null,
    });
    mockParams = { attemptId: strictId };
    const { unmount: unmountStrict } = renderWithQuery(<StudentExamAttemptPage />);
    await screen.findByTestId("exam-timer");
    expect(screen.queryByTestId("reading-vocab-drawer-btn")).not.toBeInTheDocument();
    unmountStrict();

    // 3. Passed assignment review & translation screens show Sổ từ vựng with linked passageId
    mockParams = { studentAssignmentId: "sa-06" };
    const { unmount: unmountRev } = renderWithQuery(<StudentAssignmentReviewPage />);
    expect(await screen.findByTestId("reading-vocab-drawer-btn")).toBeInTheDocument();
    unmountRev();

    const { unmount: unmountTrans } = renderWithQuery(<StudentAssignmentTranslationPage />);
    expect(await screen.findByTestId("reading-vocab-drawer-btn")).toBeInTheDocument();
    unmountTrans();
  });

  it("M-05: Mock Vocabulary enforces passage existence, Reading skill, published status, unopened/strictExamMode locks, inline HTML visible-word matching, duplicate 409, immutable word, and PATCH field whitelisting", async () => {
    // 1. Non-existent passageId -> 404
    await expect(
      vocabularyApi.createNotebookEntry({
        passageId: "non-existent-passage-999",
        word: "solar",
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      vocabularyApi.bulkSaveFromPassage({ passageId: "non-existent-passage-999" }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // 2. Listening section or Vocab quiz part -> 400
    await expect(
      vocabularyApi.createNotebookEntry({
        passageId: "part-l1-s1",
        word: "library",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // 3. Author a Reading test with inline HTML `micro<em>scope</em>` + ghost PassageVocab `telescope`
    const createdDraft = await teacherExamTestsApi.create({
      title: "Optics Inline Mock Reading",
      skill: "READING",
      allowedModes: ["PART"],
    });
    const addedPart = await dispatchMockRequest<{ id: string }>({
      method: "POST",
      path: `/teacher/exam-tests/${createdDraft.id}/parts`,
      body: {
        id: "part-optics-01",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Passage 1: Cleanroom Optics",
        passageTitle: "Cleanroom Microscopy",
        durationSeconds: 1200,
        passageHtml:
          "<p>Engineers calibrated a micro<em>scope</em> and analyzed John&rsquo;s R&amp;D&#160;samples.</p>",
        questionGroups: [
          {
            id: "grp-opt-1",
            groupNumber: 1,
            title: "Question 1",
            instructionHtml: "<p>Choose TRUE or FALSE.</p>",
            questionType: "TRUE_FALSE_NOT_GIVEN",
            questions: [
              {
                id: "q-opt-1",
                questionNumber: 1,
                prompt: "Engineers calibrated an optical device.",
                questionType: "TRUE_FALSE_NOT_GIVEN",
                correctAnswer: "TRUE",
              },
            ],
          },
        ],
      },
    });
    const opticsPartId = addedPart.id;

    // Add both valid "microscope" and ghost "telescope" to teacher passageVocabs
    await vocabularyApi.syncTeacherPassageVocabs(opticsPartId, {
      testId: createdDraft.id,
      items: [
        { word: "microscope", partOfSpeech: "n", meaningVi: "kính hiển vi" },
        { word: "telescope", partOfSpeech: "n", meaningVi: "kính thiên văn" },
      ],
    });

    // 4. DRAFT test -> 403 Forbidden for student vocabulary marking & bulk save
    await expect(
      vocabularyApi.createNotebookEntry({
        passageId: opticsPartId,
        word: "microscope",
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Publish the test
    await teacherExamTestsApi.publish(createdDraft.id);

    // 5. Inline `micro<em>scope</em>` succeeds, derives verified server metadata, and duplicate returns 409
    const savedMicroscope = await vocabularyApi.createNotebookEntry({
      passageId: opticsPartId,
      sourcePassageTitle: "SPOOFED TITLE",
      sourceTestTitle: "SPOOFED TEST",
      word: "microscope",
    });
    expect(savedMicroscope.word).toBe("microscope");
    expect(savedMicroscope.meaningVi).toBe("kính hiển vi");
    expect(savedMicroscope.testId).toBe(createdDraft.id);
    expect(savedMicroscope.sourceTestTitle).toBe("Optics Inline Mock Reading");

    await expect(
      vocabularyApi.createNotebookEntry({
        passageId: opticsPartId,
        word: "microscope",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // 6. Word outside visible passage ("telescope") MUST fail with 400 even though it exists in teacher passageVocabs!
    await expect(
      vocabularyApi.createNotebookEntry({
        passageId: opticsPartId,
        word: "telescope",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Bulk save skips "microscope" (already saved) AND skips ghost "telescope" (not in visible passage)!
    const bulkOptics = await vocabularyApi.bulkSaveFromPassage({
      passageId: opticsPartId,
    });
    expect(bulkOptics.savedCount).toBe(0);
    expect(bulkOptics.skippedCount).toBe(2);

    // 7. PATCH rejects mutating `word` AND rejects non-whitelisted fields (`userId`, `passageId`, `testId`)
    await expect(
      dispatchMockRequest({
        method: "PATCH",
        path: `/vocabulary/notebook/${savedMicroscope.id}`,
        body: { word: "hacked" },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    for (const forbiddenField of [
      { userId: "stu-other" },
      { passageId: "part-r1-p1" },
      { testId: "exam-read-full-01" },
      { unknownField: "x" },
    ]) {
      await expect(
        dispatchMockRequest({
          method: "PATCH",
          path: `/vocabulary/notebook/${savedMicroscope.id}`,
          body: forbiddenField,
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
    }

    // 8a. Active unpassed strictExamMode assignment locks vocabulary marking with 403
    await assignmentsApi.create({
      courseId: "crs-02",
      exerciseId: createdDraft.id,
      examTestId: createdDraft.id,
      title: "Active Strict Optics Exam",
      assignedDate: new Date().toISOString().slice(0, 10),
      openAt: new Date(Date.now() - 60_000).toISOString(),
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      requiredScope: "PART",
      requiredPartId: opticsPartId,
      allowRetake: false,
      strictExamMode: true,
    });
    await expect(
      vocabularyApi.createNotebookEntry({
        passageId: opticsPartId,
        word: "R&D samples",
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // 8b. Unopened scheduled assignment ALSO locks vocabulary marking with 403
    const tomorrowIso = new Date(Date.now() + 86_400_000).toISOString();
    const afterTomorrowIso = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await assignmentsApi.create({
      courseId: "crs-01",
      exerciseId: createdDraft.id,
      examTestId: createdDraft.id,
      title: "Future Scheduled Optics Homework",
      assignedDate: tomorrowIso.slice(0, 10),
      openAt: tomorrowIso,
      dueAt: afterTomorrowIso,
      requiredScope: "PART",
      requiredPartId: opticsPartId,
      allowRetake: true,
      strictExamMode: false,
    });

    await expect(
      vocabularyApi.createNotebookEntry({
        passageId: opticsPartId,
        word: "John's",
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
