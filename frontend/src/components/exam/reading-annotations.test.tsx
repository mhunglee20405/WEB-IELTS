import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentVocabNotebookPage from "@/app/student/vocab-notebook/page";
import { ReadingExamView } from "./reading-exam-view";
import { ContextualPassageReader } from "./reading-vocab-workspace";
import { VocabQuickSaveModal, type VocabQuickSaveFormState } from "./vocab/vocab-quick-save-modal";
import { vocabularyApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/error";
import { resetMockStore } from "@/lib/api/mocks/router";
import type { ExamAnswerValue, ExamPartPublic } from "@/lib/api/types";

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
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

const SAMPLE_PARTS: ExamPartPublic[] = [
  {
    id: "part-r1-p1",
    partNumber: 1,
    partType: "PASSAGE",
    title: "Passage 1 — Urban Microclimates",
    passageTitle: "Vertical Farming and Urban Microclimates",
    passageHtml:
      "<p>Modern cities absorb solar radiation intensely and foster resilience in urban planning.</p>",
    questionCount: 1,
    questionNumberRange: { start: 1, end: 1 },
    questionGroups: [
      {
        id: "grp-1",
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
            groupId: "grp-1",
            questionNumber: 1,
            prompt: "Cities absorb solar radiation.",
            questionType: "TRUE_FALSE_NOT_GIVEN",
          },
        ],
      },
    ],
  },
  {
    id: "part-r1-p2",
    partNumber: 2,
    partType: "PASSAGE",
    title: "Passage 2 — Coastal Wetlands",
    passageTitle: "Coastal Wetlands and Carbon Capture",
    passageHtml:
      "<p>Mangrove forests store vast carbon reserves along tropical coastlines.</p>",
    questionCount: 0,
    questionNumberRange: { start: 2, end: 2 },
    questionGroups: [],
  },
];

function selectSubstringInElement(container: HTMLElement, targetWord: string) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent ?? "";
    const idx = text.indexOf(targetWord);
    if (idx >= 0) {
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, idx + targetWord.length);
      range.getBoundingClientRect = () =>
        ({
          top: 120,
          left: 220,
          width: 80,
          height: 20,
          bottom: 140,
          right: 300,
          x: 220,
          y: 120,
          toJSON: () => ({}),
        }) as DOMRect;
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      return node.parentElement ?? container;
    }
    node = walker.nextNode();
  }
  throw new Error(`Text "${targetWord}" not found in container`);
}

describe("Reading Real-Exam Selection Menu (Highlight -> Note -> Đánh dấu từ) & Regressions", () => {
  beforeEach(() => {
    resetMockStore();
    vi.restoreAllMocks();
  });

  function ReadingHarness({ enableVocab }: { enableVocab: boolean }) {
    const [partId, setPartId] = useState("part-r1-p1");
    const [answers, setAnswers] = useState<Record<string, ExamAnswerValue | undefined>>({});
    return (
      <ReadingExamView
        parts={SAMPLE_PARTS}
        activePartId={partId}
        onSelectPart={setPartId}
        answers={answers}
        flaggedIds={new Set()}
        activeQuestionId={null}
        enableVocabNotebook={enableVocab}
        onAnswerChange={(id, val) => setAnswers((p) => ({ ...p, [id]: val }))}
      />
    );
  }

  it("shows Highlight -> Note -> Đánh dấu từ, upgrades overlapping highlight to Note (M6), preserves Notes when clearing highlights (M8), and isolates passages (M5)", async () => {
    const { container } = renderWithQuery(<ReadingHarness enableVocab={true} />);

    const article = screen.getByRole("article", {
      name: /Vertical Farming and Urban Microclimates/i,
    });
    await within(article).findByText(/solar radiation/i);

    // 1. Select "solar radiation" -> verify menu order: Highlight -> Note -> Đánh dấu từ
    const pEl = selectSubstringInElement(article, "solar radiation");
    fireEvent.mouseUp(pEl);

    const menu = await screen.findByTestId("reading-selection-menu");
    const buttons = within(menu).getAllByRole("button");
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      "Highlight",
      "Note",
      "Đánh dấu từ",
    ]);

    // Click Highlight
    fireEvent.click(buttons[0]!);
    expect(article.querySelector('mark[data-ielts-ann-kind="highlight"]')).toHaveTextContent(
      "solar radiation",
    );

    // M6: Re-select the ALREADY highlighted "solar radiation" -> click Note -> upgrades DOM mark to kind="note"!
    const hlEl = selectSubstringInElement(article, "solar radiation");
    fireEvent.mouseUp(hlEl);
    const menuOverlap = await screen.findByTestId("reading-selection-menu");
    fireEvent.click(within(menuOverlap).getByRole("button", { name: /^Note$/i }));

    const notePopover = await screen.findByTestId("reading-note-popover");
    fireEvent.change(within(notePopover).getByPlaceholderText(/Nhập ghi chú nhanh/i), {
      target: { value: "Upgraded from highlight" },
    });
    fireEvent.click(within(notePopover).getByRole("button", { name: /Lưu ghi chú/i }));

    expect(article.querySelector('mark[data-ielts-ann-kind="note"]')).toHaveTextContent(
      "solar radiation",
    );
    expect(screen.getByTestId("reading-notes-toggle-btn")).toHaveTextContent("1");

    // M8: Start a brand-new Note on "urban planning" and press Escape without saving -> leaves 0 extra notes and unwraps mark!
    const draftEl = selectSubstringInElement(article, "urban planning");
    fireEvent.mouseUp(draftEl);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Note$/i,
      }),
    );
    await screen.findByTestId("reading-note-popover");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("reading-note-popover")).not.toBeInTheDocument();
    expect(screen.getByTestId("reading-notes-toggle-btn")).toHaveTextContent("1");
    expect(article.querySelectorAll('mark[data-ielts-ann-kind="note"]')).toHaveLength(1);

    // Add a pure highlight on "urban planning" in Passage 1, then click Xóa highlight -> removes highlight ONLY, keeps Note! (M8)
    const pureHlEl = selectSubstringInElement(article, "urban planning");
    fireEvent.mouseUp(pureHlEl);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );
    expect(article.querySelector('mark[data-ielts-ann-kind="highlight"]')).toHaveTextContent(
      "urban planning",
    );

    fireEvent.click(screen.getByRole("button", { name: /Xóa highlight/i }));
    expect(article.querySelector('mark[data-ielts-ann-kind="highlight"]')).toBeNull();
    expect(article.querySelector('mark[data-ielts-ann-kind="note"]')).toHaveTextContent(
      "solar radiation",
    );

    // M5: Add a highlight in Passage 1, switch to Passage 2, highlight & clear in Passage 2 -> Passage 1's highlight & note remain intact!
    const p1KeepEl = selectSubstringInElement(article, "foster");
    fireEvent.mouseUp(p1KeepEl);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );

    fireEvent.click(screen.getByRole("tab", { name: /Passage 2/i }));
    await screen.findByText(/Mangrove forests store/i);
    const p2Scope = container.querySelector('[data-reading-passage-id="part-r1-p2"]') as HTMLElement;
    const p2El = selectSubstringInElement(p2Scope, "carbon reserves");
    fireEvent.mouseUp(p2El);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Xóa highlight/i }));
    expect(p2Scope.querySelector("mark[data-ielts-hl]")).toBeNull();

    // Switch back to Passage 1 -> both Note ("solar radiation") and Highlight ("foster") are STILL there!
    fireEvent.click(screen.getByRole("tab", { name: /Passage 1/i }));
    const p1Scope = container.querySelector('[data-reading-passage-id="part-r1-p1"]') as HTMLElement;
    expect(p1Scope.querySelector('mark[data-ielts-ann-kind="highlight"]')).toHaveTextContent(
      "foster",
    );
    expect(p1Scope.querySelector('mark[data-ielts-ann-kind="note"]')).toHaveTextContent(
      "solar radiation",
    );
  });

  it("rolls back optimistic Đánh dấu từ DOM mark when API save fails (M7) and preserves ContextualPassageReader marks across switches (M5)", async () => {
    const createSpy = vi
      .spyOn(vocabularyApi, "createNotebookEntry")
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 500,
          code: "INTERNAL_ERROR",
          message: "Máy chủ tạm gián đoạn.",
        }),
      );

    const { container } = renderWithQuery(
      <ContextualPassageReader
        passages={[
          {
            passageId: "ctx-p1",
            partNumber: 1,
            title: "Passage 1",
            passageHtml: "<p>Biodiversity corridors connect habitats.</p>",
          },
          {
            passageId: "ctx-p2",
            partNumber: 2,
            title: "Passage 2",
            passageHtml: "<p>Glacial retreat alters river flows.</p>",
          },
        ]}
        enableVocab
      />,
    );

    const p1 = container.querySelector('[data-reading-passage-id="ctx-p1"]') as HTMLElement;
    await within(p1).findByText(/Biodiversity corridors/i);

    // 1. API failure rolls back data-ielts-marked!
    const wordEl = selectSubstringInElement(p1, "corridors");
    fireEvent.mouseUp(wordEl);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(p1.querySelector('mark[data-ielts-marked="true"]')).toBeNull();
    });

    // 2. Highlight in Passage 1 survives switching Passage 1 -> Passage 2 -> Passage 1
    const hlEl = selectSubstringInElement(p1, "Biodiversity");
    fireEvent.mouseUp(hlEl);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );
    expect(p1.querySelector("mark[data-ielts-hl]")).toHaveTextContent("Biodiversity");

    fireEvent.click(screen.getByRole("button", { name: "Passage 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Passage 1" }));
    expect(p1.querySelector("mark[data-ielts-hl]")).toHaveTextContent("Biodiversity");
  });

  it("keeps Highlight and Note while hiding Đánh dấu từ in timed Exam Mode (enableVocabNotebook=false)", async () => {
    renderWithQuery(<ReadingHarness enableVocab={false} />);

    const article = screen.getByRole("article", {
      name: /Vertical Farming and Urban Microclimates/i,
    });
    await within(article).findByText(/solar radiation/i);
    const pEl = selectSubstringInElement(article, "solar radiation");
    fireEvent.mouseUp(pEl);

    const menu = await screen.findByTestId("reading-selection-menu");
    const buttons = within(menu).getAllByRole("button");
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(["Highlight", "Note"]);
  });

  it("removes manual word creation and locks the word field as readOnly in /student/vocab-notebook Edit modal (H7)", async () => {
    const updateSpy = vi.spyOn(vocabularyApi, "updateNotebookEntry");
    renderWithQuery(<StudentVocabNotebookPage />);

    expect(await screen.findByText(/hiệu ứng đảo nhiệt đô thị/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Thêm từ mới/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Sửa urban heat island/i }));
    const modal = await screen.findByTestId("vocab-notebook-edit-modal");
    const wordInput = within(modal).getByDisplayValue("urban heat island") as HTMLInputElement;
    expect(wordInput.readOnly).toBe(true);

    const meaningInput = within(modal).getByDisplayValue("hiệu ứng đảo nhiệt đô thị");
    fireEvent.change(meaningInput, {
      target: { value: "hiệu ứng đảo nhiệt đô thị (cập nhật)" },
    });
    fireEvent.click(within(modal).getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect("word" in (updateSpy.mock.calls[0]![1] as Record<string, unknown>)).toBe(false);
  });

  it("restores underlying Highlight (exact ID, kind, and multi-node span) when a newly opened Note over it is cancelled or switched across Passages (R10)", async () => {
    const richParts: ExamPartPublic[] = [
      {
        ...SAMPLE_PARTS[0]!,
        passageHtml:
          "<p>Researchers study <strong>climate</strong> <em>adaptation</em> models in coastal cities.</p>",
      },
      SAMPLE_PARTS[1]!,
    ];

    function RichHarness() {
      const [partId, setPartId] = useState("part-r1-p1");
      return (
        <ReadingExamView
          parts={richParts}
          activePartId={partId}
          onSelectPart={setPartId}
          answers={{}}
          flaggedIds={new Set()}
          activeQuestionId={null}
          enableVocabNotebook={true}
          onAnswerChange={() => undefined}
        />
      );
    }

    const { container } = renderWithQuery(<RichHarness />);
    const p1 = container.querySelector('[data-reading-passage-id="part-r1-p1"]') as HTMLElement;
    await within(p1).findByText("climate");

    // Helper selecting across multiple inline tags ("climate adaptation")
    const strongText = p1.querySelector("strong")!.firstChild!;
    const emText = p1.querySelector("em")!.firstChild!;
    const multiRange = document.createRange();
    multiRange.setStart(strongText, 0);
    multiRange.setEnd(emText, (emText.textContent ?? "").length);
    multiRange.getBoundingClientRect = () =>
      ({ top: 120, left: 220, width: 100, height: 20, bottom: 140, right: 320, x: 220, y: 120, toJSON: () => ({}) }) as DOMRect;
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(multiRange);
    fireEvent.mouseUp(p1);

    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );

    const initialHlMarks = Array.from(
      p1.querySelectorAll<HTMLElement>('mark[data-ielts-ann-kind="highlight"]'),
    );
    expect(initialHlMarks.length).toBe(2); // inside <strong> and inside <em>, HTML tags preserved!
    expect(p1.querySelector("strong")).not.toBeNull();
    expect(p1.querySelector("em")).not.toBeNull();
    const originalHlId = initialHlMarks[0]!.getAttribute("data-ielts-ann-id");
    expect(originalHlId).toBeTruthy();

    // 1. Select partial "climate" inside the highlight -> click Note -> click Hủy -> full Highlight restored with original ID!
    const partialEl = selectSubstringInElement(p1, "climate");
    fireEvent.mouseUp(partialEl);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Note$/i,
      }),
    );
    const notePop = await screen.findByTestId("reading-note-popover");
    fireEvent.click(within(notePop).getByRole("button", { name: /^Hủy$/i }));

    expect(p1.querySelectorAll('mark[data-ielts-ann-kind="note"]')).toHaveLength(0);
    const restoredAfterCancel = Array.from(
      p1.querySelectorAll<HTMLElement>('mark[data-ielts-ann-kind="highlight"]'),
    );
    expect(restoredAfterCancel.map((m) => m.textContent).join(" ")).toBe("climate adaptation");
    expect(restoredAfterCancel[0]!.getAttribute("data-ielts-ann-id")).toBe(originalHlId);

    // 2. Open draft Note over "adaptation" and switch to Passage 2 -> switching back shows full Highlight intact!
    const secondPartial = selectSubstringInElement(p1, "adaptation");
    fireEvent.mouseUp(secondPartial);
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Note$/i,
      }),
    );
    await screen.findByTestId("reading-note-popover");
    fireEvent.click(screen.getByRole("tab", { name: /Passage 2/i }));
    fireEvent.click(screen.getByRole("tab", { name: /Passage 1/i }));

    expect(p1.querySelectorAll('mark[data-ielts-ann-kind="note"]')).toHaveLength(0);
    const restoredAfterSwitch = Array.from(
      p1.querySelectorAll<HTMLElement>('mark[data-ielts-ann-kind="highlight"]'),
    );
    expect(restoredAfterSwitch.map((m) => m.textContent).join(" ")).toBe("climate adaptation");
    expect(restoredAfterSwitch[0]!.getAttribute("data-ielts-ann-id")).toBe(originalHlId);
  });

  it("preserves saved Note (content & ID) and partial Highlight on Đánh dấu từ API 500/400 rollback, handles 409, and rolls back safely across Passage switch (R11)", async () => {
    let rejectPending500!: (err: unknown) => void;
    const createSpy = vi
      .spyOn(vocabularyApi, "createNotebookEntry")
      // Call 1: 500 on word overlapping saved Note
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 500,
          code: "INTERNAL_ERROR",
          message: "Lỗi máy chủ 500.",
        }),
      )
      // Call 2: 400 on partial Highlight
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 400,
          code: "BAD_REQUEST",
          message: "Từ không hợp lệ 400.",
        }),
      )
      // Call 3: 409 Conflict (already saved in notebook)
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Từ đã tồn tại.",
        }),
      )
      // Call 4: Pending promise resolved/rejected AFTER user switches to Passage 2
      .mockImplementationOnce(
        () =>
          new Promise((_, rej) => {
            rejectPending500 = rej;
          }),
      );

    const { container } = renderWithQuery(<ReadingHarness enableVocab={true} />);
    const p1 = container.querySelector('[data-reading-passage-id="part-r1-p1"]') as HTMLElement;
    await within(p1).findByText(/solar radiation/i);

    // A. Create & save Note on "solar radiation"
    fireEvent.mouseUp(selectSubstringInElement(p1, "solar radiation"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Note$/i,
      }),
    );
    const notePopover = await screen.findByTestId("reading-note-popover");
    fireEvent.change(within(notePopover).getByPlaceholderText(/Nhập ghi chú nhanh/i), {
      target: { value: "Important radiation note" },
    });
    fireEvent.click(within(notePopover).getByRole("button", { name: /Lưu ghi chú/i }));

    const savedNoteMark = p1.querySelector('mark[data-ielts-ann-kind="note"]') as HTMLElement;
    const savedNoteId = savedNoteMark.getAttribute("data-ielts-ann-id");
    expect(savedNoteId).toBeTruthy();

    // Select same "solar radiation" -> Đánh dấu từ -> API 500 -> rollback keeps saved Note ID & content!
    fireEvent.mouseUp(selectSubstringInElement(p1, "solar radiation"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(p1.querySelector('mark[data-ielts-marked="true"]')).toBeNull();
    });
    const noteAfter500 = p1.querySelector('mark[data-ielts-ann-kind="note"]') as HTMLElement;
    expect(noteAfter500).not.toBeNull();
    expect(noteAfter500.getAttribute("data-ielts-ann-id")).toBe(savedNoteId);
    expect(noteAfter500.title).toContain("Important radiation note");
    expect(screen.getByTestId("reading-notes-toggle-btn")).toHaveTextContent("1");

    // B. Highlight "urban planning", then mark partial "urban" -> API 400 -> full "urban planning" highlight restored!
    fireEvent.mouseUp(selectSubstringInElement(p1, "urban planning"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );
    const hlId = p1
      .querySelector('mark[data-ielts-ann-kind="highlight"]')!
      .getAttribute("data-ielts-ann-id");

    fireEvent.mouseUp(selectSubstringInElement(p1, "urban"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(2);
      expect(p1.querySelector('mark[data-ielts-marked="true"]')).toBeNull();
    });
    const restoredHl = p1.querySelector('mark[data-ielts-ann-kind="highlight"]') as HTMLElement;
    expect(restoredHl).toHaveTextContent("urban planning");
    expect(restoredHl.getAttribute("data-ielts-ann-id")).toBe(hlId);

    // C. API 409 Conflict on "resilience" keeps marked word & survives "Xóa highlight"!
    fireEvent.mouseUp(selectSubstringInElement(p1, "resilience"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(3);
    });
    expect(p1.querySelector('mark[data-ielts-marked="true"]')).toHaveTextContent("resilience");

    fireEvent.click(screen.getByRole("button", { name: /Xóa highlight/i }));
    expect(p1.querySelector('mark[data-ielts-ann-kind="highlight"]')).toBeNull();
    expect(p1.querySelector('mark[data-ielts-ann-kind="note"]')).toHaveTextContent(
      "solar radiation",
    );
    expect(p1.querySelector('mark[data-ielts-marked="true"]')).toHaveTextContent("resilience");

    // D. Mark "foster" in Passage 1, switch to Passage 2 while API pending, then API rejects 500 -> Passage 1 rolls back cleanly!
    fireEvent.mouseUp(selectSubstringInElement(p1, "foster"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(4);
    });
    expect(p1.querySelectorAll('mark[data-ielts-marked="true"]')).toHaveLength(2);

    fireEvent.click(screen.getByRole("tab", { name: /Passage 2/i }));
    rejectPending500(
      new ApiError({
        statusCode: 500,
        code: "INTERNAL_ERROR",
        message: "Delayed failure after passage switch.",
      }),
    );

    await waitFor(() => {
      expect(p1.querySelectorAll('mark[data-ielts-marked="true"]')).toHaveLength(1);
    });
    expect(p1.querySelector('mark[data-ielts-marked="true"]')).toHaveTextContent("resilience");
  });

  it("inserts spaces across <br/> and block boundaries when marking multi-node phrases (FR-H5) and clamps empty page 2 back to page 1 on StudentVocabNotebookPage (FR-M4)", async () => {
    // 1. FR-H5: Multi-node selection across <br/> sends "sustainable architecture" (NOT "sustainablearchitecture")
    const nowIso = new Date().toISOString();
    const createSpy = vi.spyOn(vocabularyApi, "createNotebookEntry").mockResolvedValueOnce({
      id: "nb-br-1",
      userId: "student-1",
      word: "sustainable architecture",
      partOfSpeech: "n",
      meaningVi: "",
      status: "learning",
      passageId: "part-br-1",
      testId: "test-reading-1",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const brParts: ExamPartPublic[] = [
      {
        ...SAMPLE_PARTS[0]!,
        id: "part-br-1",
        passageHtml:
          "<p>Modern <strong>sustainable</strong><br/><em>architecture</em> thrives.</p>",
      },
    ];

    const examView = renderWithQuery(
      <ReadingExamView
        parts={brParts}
        activePartId="part-br-1"
        onSelectPart={vi.fn()}
        answers={{}}
        flaggedIds={new Set()}
        activeQuestionId={null}
        enableVocabNotebook={true}
        onAnswerChange={vi.fn()}
      />,
    );

    const scope = examView.container.querySelector(
      '[data-reading-passage-id="part-br-1"]',
    ) as HTMLElement;
    await within(scope).findByText(/sustainable/i);
    const strongEl = scope.querySelector("strong")!;
    const emEl = scope.querySelector("em")!;
    const firstText = strongEl.firstChild!;
    const secondText = emEl.firstChild!;

    const range = document.createRange();
    range.setStart(firstText, 0);
    range.setEnd(secondText, "architecture".length);
    range.getBoundingClientRect = () =>
      ({
        top: 120,
        left: 200,
        width: 110,
        height: 20,
        bottom: 140,
        right: 310,
        x: 200,
        y: 120,
        toJSON: () => ({}),
      }) as DOMRect;
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    fireEvent.mouseUp(emEl);

    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          passageId: "part-br-1",
          word: "sustainable architecture",
        }),
      );
    });
    examView.unmount();

    // 2. FR-M4: StudentVocabNotebookPage clamps from empty Page 2 back to Page 1 when 16th entry is deleted
    const allItems = Array.from({ length: 16 }, (_, idx) => ({
      id: `nb-item-${idx + 1}`,
      userId: "student-1",
      word: `vocabword${idx + 1}`,
      partOfSpeech: "n" as const,
      meaningVi: `nghĩa ${idx + 1}`,
      status: "learning" as const,
      passageId: "part-r1-p1",
      sourcePassageTitle: "Passage 1",
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    vi.spyOn(vocabularyApi, "listNotebook").mockImplementation(async (params) => {
      const p = params?.page ?? 1;
      const lim = params?.limit ?? 15;
      const start = (p - 1) * lim;
      return {
        items: allItems.slice(start, start + lim),
        total: allItems.length,
        page: p,
        limit: lim,
        totalPages: Math.max(1, Math.ceil(allItems.length / lim)),
        stats: {
          total: allItems.length,
          learningCount: allItems.length,
          masteredCount: 0,
        },
        sources: [],
      };
    });
    vi.spyOn(vocabularyApi, "deleteNotebookEntry").mockImplementation(async (id: string) => {
      const idx = allItems.findIndex((x) => x.id === id);
      if (idx >= 0) allItems.splice(idx, 1);
      return { ok: true, id };
    });

    const nbView = renderWithQuery(<StudentVocabNotebookPage />);
    expect(await screen.findByText(/Trang 1 \/ 2/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Sau$/i }));
    expect(await screen.findByText(/Trang 2 \/ 2/i)).toBeInTheDocument();
    expect(screen.getByText("vocabword16")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Xóa vocabword16$/i }));
    const confirmDeleteBtn = await screen.findByRole("button", { name: /Xác nhận xóa/i });
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(screen.getByText("vocabword1")).toBeInTheDocument();
      expect(screen.queryByText(/Sổ từ vựng đang trống/i)).not.toBeInTheDocument();
    });
    nbView.unmount();
  });

  it("supports true overlapping layers (Highlight + Note + Đánh dấu từ) without cutting holes on removal and enforces mark-only vocabulary notebook inputs", async () => {
    const nowIso = new Date().toISOString();
    vi.spyOn(vocabularyApi, "createNotebookEntry").mockImplementation(async (payload) => ({
      id: `nb-${payload.word}`,
      userId: "student-1",
      word: payload.word,
      partOfSpeech: payload.partOfSpeech ?? "n",
      meaningVi: payload.meaningVi ?? "",
      status: "learning",
      passageId: payload.passageId,
      testId: payload.testId,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    const { container, unmount } = renderWithQuery(<ReadingHarness enableVocab={true} />);
    const p1 = container.querySelector('[data-reading-passage-id="part-r1-p1"]') as HTMLElement;
    await within(p1).findByText(/absorb solar radiation intensely/i);

    // 1. Highlight full phrase "absorb solar radiation intensely"
    fireEvent.mouseUp(selectSubstringInElement(p1, "absorb solar radiation intensely"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );

    // 2. Add Note on overlapping sub-phrase "solar radiation"
    fireEvent.mouseUp(selectSubstringInElement(p1, "solar radiation"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Note$/i,
      }),
    );
    const notePop1 = await screen.findByTestId("reading-note-popover");
    fireEvent.change(within(notePop1).getByPlaceholderText(/Nhập ghi chú nhanh/i), {
      target: { value: "Solar heat note" },
    });
    fireEvent.click(within(notePop1).getByRole("button", { name: /Lưu ghi chú/i }));

    // 3. Mark unknown word "solar" inside "solar radiation"
    fireEvent.mouseUp(selectSubstringInElement(p1, "solar"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );

    await waitFor(() => {
      const solarMark = Array.from(p1.querySelectorAll<HTMLElement>("mark")).find(
        (m) => m.textContent?.trim() === "solar",
      );
      expect(solarMark).toBeDefined();
      expect(solarMark?.getAttribute("data-ielts-marked")).toBe("true");
    });

    // 4. Also create Note on "urban planning" FIRST, then Highlight "urban" INSIDE that existing Note!
    fireEvent.mouseUp(selectSubstringInElement(p1, "urban planning"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Note$/i,
      }),
    );
    const notePop2 = await screen.findByTestId("reading-note-popover");
    fireEvent.change(within(notePop2).getByPlaceholderText(/Nhập ghi chú nhanh/i), {
      target: { value: "Planning note" },
    });
    fireEvent.click(within(notePop2).getByRole("button", { name: /Lưu ghi chú/i }));

    fireEvent.mouseUp(selectSubstringInElement(p1, "urban"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Highlight$/i,
      }),
    );

    const findMarkByExactText = (txt: string) =>
      Array.from(p1.querySelectorAll<HTMLElement>("mark")).find(
        (m) => m.textContent?.trim() === txt,
      );

    const solarTripleMark = findMarkByExactText("solar")!;
    expect(solarTripleMark.getAttribute("data-ielts-layers")).toBe("highlight,note,marked");
    expect(solarTripleMark.getAttribute("data-ielts-hl")).toBe("true");
    expect(solarTripleMark.getAttribute("data-ielts-note-id")).toBeTruthy();
    expect(solarTripleMark.getAttribute("data-ielts-marked")).toBe("true");

    const radiationDualMark = findMarkByExactText("radiation")!;
    expect(radiationDualMark.getAttribute("data-ielts-layers")).toBe("highlight,note");
    expect(radiationDualMark.getAttribute("data-ielts-hl")).toBe("true");

    const urbanDualMark = findMarkByExactText("urban")!;
    expect(urbanDualMark.getAttribute("data-ielts-layers")).toBe("highlight,note");
    expect(urbanDualMark.getAttribute("data-ielts-hl")).toBe("true");
    expect(urbanDualMark.getAttribute("data-ielts-note-id")).toBeTruthy();

    // 5. Delete the Note on "solar radiation" -> both Highlight ("absorb solar radiation intensely") and Marked ("solar") remain intact!
    fireEvent.click(solarTripleMark);
    const editNotePop = await screen.findByTestId("reading-note-popover");
    const deleteNoteBtn = within(editNotePop)
      .getAllByRole("button")
      .find((b) => /^Xóa(\s+Note)?$/i.test(b.textContent?.trim() ?? ""))!;
    fireEvent.click(deleteNoteBtn);

    const solarAfterNoteDelete = findMarkByExactText("solar")!;
    expect(solarAfterNoteDelete.getAttribute("data-ielts-layers")).toBe("highlight,marked");
    expect(solarAfterNoteDelete.getAttribute("data-ielts-hl")).toBe("true");
    expect(solarAfterNoteDelete.getAttribute("data-ielts-marked")).toBe("true");

    // 6. Unmark "solar" -> continuous Highlight "absorb solar radiation intensely" has ZERO unhighlighted hole!
    fireEvent.click(solarAfterNoteDelete);
    const actionsPop = await screen.findByTestId("reading-highlight-actions");
    fireEvent.click(within(actionsPop).getByRole("button", { name: /Bỏ đánh dấu trên bài/i }));

    const mergedFullHighlight = findMarkByExactText("absorb solar radiation intensely");
    expect(mergedFullHighlight).toBeDefined();
    expect(mergedFullHighlight?.getAttribute("data-ielts-hl")).toBe("true");
    expect(mergedFullHighlight?.getAttribute("data-ielts-layers")).toBe("highlight");

    // 7. Re-add Note on "solar radiation" and re-mark "solar", then click toolbar "Xóa highlight" -> removes ALL highlights while keeping Notes & Marked word!
    fireEvent.mouseUp(selectSubstringInElement(p1, "solar radiation"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /^Note$/i,
      }),
    );
    const notePop3 = await screen.findByTestId("reading-note-popover");
    fireEvent.change(within(notePop3).getByPlaceholderText(/Nhập ghi chú nhanh/i), {
      target: { value: "Solar heat note again" },
    });
    fireEvent.click(within(notePop3).getByRole("button", { name: /Lưu ghi chú/i }));

    fireEvent.mouseUp(selectSubstringInElement(p1, "solar"));
    fireEvent.click(
      within(await screen.findByTestId("reading-selection-menu")).getByRole("button", {
        name: /Đánh dấu từ/i,
      }),
    );
    await waitFor(() => {
      expect(findMarkByExactText("solar")?.getAttribute("data-ielts-marked")).toBe("true");
    });

    // Open Note popover on 3-layer mark BEFORE clicking toolbar "Xóa highlight" to verify popover highlight chip clears immediately (M-1)
    fireEvent.click(findMarkByExactText("solar")!);
    const openNoteBeforeClear = await screen.findByTestId("reading-note-popover");
    expect(
      within(openNoteBeforeClear).getByTestId("popover-remove-highlight-layer"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Xóa highlight$/i }));
    expect(p1.querySelector('mark[data-ielts-hl="true"]')).toBeNull();
    expect(findMarkByExactText("solar")?.getAttribute("data-ielts-layers")).toBe("note,marked");
    expect(findMarkByExactText("urban planning")?.getAttribute("data-ielts-layers")).toBe("note");
    expect(
      within(openNoteBeforeClear).queryByTestId("popover-remove-highlight-layer"),
    ).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    unmount();

    // 8. VocabQuickSaveModal word input is strictly readOnly and StudentVocabNotebookPage never displays "Tự thêm"
    const quickForm: VocabQuickSaveFormState = {
      word: "resilience",
      partOfSpeech: "n",
      meaningVi: "khả năng phục hồi",
      contextSentence: "Modern cities foster resilience.",
      personalNote: "",
    };
    const quickRender = render(
      <VocabQuickSaveModal
        open={true}
        passageTitle="Passage 1"
        form={quickForm}
        setForm={() => undefined}
        isSaving={false}
        onClose={() => undefined}
        onSubmit={() => undefined}
      />,
    );
    const quickWordInput = screen.getByDisplayValue("resilience") as HTMLInputElement;
    expect(quickWordInput.readOnly).toBe(true);
    quickRender.unmount();

    vi.spyOn(vocabularyApi, "listNotebook").mockResolvedValueOnce({
      items: [
        {
          id: "nb-no-title",
          userId: "student-1",
          word: "resilience",
          partOfSpeech: "n",
          meaningVi: "khả năng phục hồi",
          status: "learning",
          passageId: "part-r1-p1",
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      total: 1,
      page: 1,
      limit: 15,
      totalPages: 1,
      stats: { total: 1, learningCount: 1, masteredCount: 0 },
      sources: [],
    });

    renderWithQuery(<StudentVocabNotebookPage />);
    expect(await screen.findByText("Đánh dấu từ bài đọc")).toBeInTheDocument();
    expect(screen.queryByText("Tự thêm")).not.toBeInTheDocument();
  });
});
