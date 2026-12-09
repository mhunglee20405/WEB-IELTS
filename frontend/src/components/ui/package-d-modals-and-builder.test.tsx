import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudentVocabNotebookPage from "@/app/student/vocab-notebook/page";
import { ListeningExamView } from "@/components/exam/listening-exam-view";
import {
  ReadingVocabToolbarButton,
  ReadingVocabWorkspace,
  usePassageSelectionCapture,
} from "@/components/exam/reading-vocab-workspace";
import { ExamTestBuilder } from "@/components/teacher/exam-test-builder";
import { createEmptyDraftPart, type DraftPart } from "@/components/teacher/exam-builder-types";
import { ListeningTestBuilder } from "@/components/teacher/listening-test-builder";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { teacherExamTestsApi } from "@/lib/api/endpoints/teacher-exam-tests";
import { vocabularyApi } from "@/lib/api/endpoints/vocabulary";
import { resetMockStore } from "@/lib/api/mocks/router";
import type { ExamPartPublic } from "@/lib/api/types";

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  usePathname: () => "/teacher/question-bank",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => true,
  };
});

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
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

describe("Package D — ModalDialog Unification & God-Component Decomposition", () => {
  beforeEach(() => {
    resetMockStore();
    vi.restoreAllMocks();
  });

  it("enhances ModalDialog with data-testid, hideHeader, stacked Escape close, and focus restoration", async () => {
    function StackedHarness() {
      const [outerOpen, setOuterOpen] = useState(false);
      const [innerOpen, setInnerOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOuterOpen(true)}>
            Mở hộp thoại ngoài
          </button>
          <ModalDialog
            open={outerOpen}
            onClose={() => setOuterOpen(false)}
            title="Hộp thoại ngoài"
            data-testid="outer-modal-dialog"
          >
            <button type="button" onClick={() => setInnerOpen(true)}>
              Mở hộp thoại trong
            </button>
          </ModalDialog>
          <ModalDialog
            open={innerOpen}
            onClose={() => setInnerOpen(false)}
            title="Hộp thoại tùy chỉnh"
            hideHeader
            data-testid="inner-modal-dialog"
          >
            <p>Nội dung hộp thoại trong</p>
          </ModalDialog>
        </div>
      );
    }

    render(<StackedHarness />);
    expect(screen.queryByTestId("outer-modal-dialog")).not.toBeInTheDocument();

    const triggerBtn = screen.getByRole("button", { name: "Mở hộp thoại ngoài" });
    triggerBtn.focus();
    fireEvent.click(triggerBtn);

    const outerDialog = screen.getByTestId("outer-modal-dialog");
    expect(outerDialog.tagName).toBe("DIALOG");
    expect(outerDialog).not.toHaveAttribute("role");
    expect(outerDialog).not.toHaveAttribute("aria-modal");

    fireEvent.click(screen.getByRole("button", { name: "Mở hộp thoại trong" }));
    const innerDialog = screen.getByTestId("inner-modal-dialog");
    expect(innerDialog.tagName).toBe("DIALOG");
    expect(innerDialog).toHaveAttribute("aria-label", "Hộp thoại tùy chỉnh");

    // First Escape closes ONLY the topmost inner dialog
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("inner-modal-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("outer-modal-dialog")).toBeInTheDocument();

    // Second Escape closes the outer dialog and restores focus to trigger button
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("outer-modal-dialog")).not.toBeInTheDocument();
    expect(triggerBtn).toHaveFocus();
  });

  it("migrates StudentVocabNotebookPage create/edit modal onto native <dialog> ModalDialog with Escape close", async () => {
    renderWithQuery(<StudentVocabNotebookPage />);

    expect(await screen.findByText(/hiệu ứng đảo nhiệt đô thị/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Thêm từ mới/i }));

    const modal = await screen.findByTestId("vocab-notebook-edit-modal");
    expect(modal.tagName).toBe("DIALOG");
    expect(modal).not.toHaveAttribute("aria-modal");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("vocab-notebook-edit-modal")).not.toBeInTheDocument();
    });
  });

  it("migrates all 3 ReadingVocabWorkspace portals (Quick-Save, Drawer, Edit) onto native <dialog> ModalDialog with stacked Escape close", async () => {
    function VocabHarness() {
      const [drawerOpen, setDrawerOpen] = useState(false);
      const [candidate, setCandidate] = useState<{
        word: string;
        contextSentence: string;
        rect: { top: number; left: number };
      } | null>({
        word: "microclimate",
        contextSentence: "Urban microclimate shifts rapidly near green roofs.",
        rect: { top: 80, left: 160 },
      });

      return (
        <div>
          <ReadingVocabToolbarButton
            passageId="part-r1-p1"
            enabled={true}
            onClick={() => setDrawerOpen(true)}
          />
          <ReadingVocabWorkspace
            passageId="part-r1-p1"
            testId="exam-read-full-01"
            passageTitle="Passage 1 — Urban Microclimates"
            enabled={true}
            drawerOpen={drawerOpen}
            onOpenDrawerChange={setDrawerOpen}
            selectionCandidate={candidate}
            onClearSelection={() => setCandidate(null)}
          />
        </div>
      );
    }

    renderWithQuery(<VocabHarness />);

    // 1. Selection popover -> Quick-Save Modal (<dialog>)
    const popover = await screen.findByTestId("vocab-selection-popover");
    fireEvent.click(within(popover).getByRole("button", { name: /Lưu vào sổ từ/i }));

    const quickSaveModal = await screen.findByTestId("vocab-quick-save-modal");
    expect(quickSaveModal.tagName).toBe("DIALOG");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("vocab-quick-save-modal")).not.toBeInTheDocument();
    });

    // 2. Contextual Vocab Drawer (<dialog>) + nested Edit Modal (<dialog>)
    fireEvent.click(await screen.findByTestId("reading-vocab-drawer-btn"));
    const drawer = await screen.findByTestId("reading-vocab-drawer");
    expect(drawer.tagName).toBe("DIALOG");

    // Switch to "Đã lưu trong bài" tab and open Edit modal for seeded entry
    fireEvent.click(within(drawer).getByRole("tab", { name: /Đã lưu trong bài/i }));
    const editBtn = await within(drawer).findByRole("button", {
      name: /Sửa urban heat island/i,
    });
    fireEvent.click(editBtn);

    const editDialog = await screen.findByRole("dialog", {
      name: /Chỉnh sửa từ vựng/i,
    });
    expect(editDialog.tagName).toBe("DIALOG");

    // Pressing Escape once closes Edit modal while keeping Drawer open
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /Chỉnh sửa từ vựng/i }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("reading-vocab-drawer")).toBeInTheDocument();

    // Pressing Escape again closes Drawer
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("reading-vocab-drawer")).not.toBeInTheDocument();
    });
  });

  it("migrates ListeningExamView lightbox and ListeningTestBuilder Student Preview onto <ModalDialog> with Escape close", async () => {
    const sampleParts: ExamPartPublic[] = [
      {
        id: "rec-1",
        partNumber: 1,
        partType: "SECTION",
        title: "Recording 1",
        questionCount: 1,
        questionNumberRange: { start: 1, end: 1 },
        questionGroups: [
          {
            id: "grp-1",
            partId: "rec-1",
            groupNumber: 1,
            title: "Questions 1",
            instructionHtml: "<p>Label map.</p>",
            summaryTemplateHtml:
              '<p><img src="https://cdn.example.com/map.png" alt="Station Map" /></p><p>Gate: <span class="ielts-blank blank-uid-1">(1)_____</span></p>',
            questionType: "NOTE_COMPLETION",
            questionNumberStart: 1,
            questionNumberEnd: 1,
            maxWords: 1,
            questions: [
              {
                id: "q-1",
                groupId: "grp-1",
                questionNumber: 1,
                prompt: "Gate",
                questionType: "NOTE_COMPLETION",
                maxWords: 1,
              },
            ],
          },
        ],
      },
    ];

    const { unmount } = renderWithQuery(
      <ListeningExamView
        parts={sampleParts}
        activePartId="rec-1"
        onSelectPart={vi.fn()}
        answers={{}}
        flaggedIds={new Set()}
        activeQuestionId={null}
        onAnswerChange={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByAltText("Station Map"));
    const lightbox = screen.getByTestId("listening-image-lightbox");
    expect(lightbox.tagName).toBe("DIALOG");
    fireEvent.click(lightbox);
    expect(screen.queryByTestId("listening-image-lightbox")).not.toBeInTheDocument();
    unmount();

    // ListeningTestBuilder Student Preview modal now closes on Escape
    function BuilderHarness() {
      const [parts, setParts] = useState<DraftPart[]>([
        createEmptyDraftPart("LISTENING", 0),
      ]);
      return (
        <ListeningTestBuilder
          testTitle="Listening Preview Escape Check"
          parts={parts}
          setParts={setParts}
          isPublishedLocked={false}
          uploadPercent={{}}
          previewAudioUrl={{}}
          onAudioFileChange={vi.fn()}
          onSetPreviewAudioUrl={vi.fn()}
          onError={vi.fn()}
          markDirty={vi.fn()}
        />
      );
    }

    renderWithQuery(<BuilderHarness />);
    fireEvent.click(screen.getByTestId("listening-live-preview-btn"));

    const previewDialog = await screen.findByRole("dialog", {
      name: /Xem trước giao diện làm bài IELTS Listening/i,
    });
    expect(previewDialog.tagName).toBe("DIALOG");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", {
          name: /Xem trước giao diện làm bài IELTS Listening/i,
        }),
      ).not.toBeInTheDocument();
    });
  });

  it("displays vocabSyncWarning in ExamTestBuilder when syncTeacherPassageVocabs fails instead of swallowing the error", async () => {
    const existing = await teacherExamTestsApi.getById("exam-read-full-01");
    vi.spyOn(vocabularyApi, "syncTeacherPassageVocabs").mockRejectedValueOnce(
      new Error("Sync passage vocabs network failure"),
    );

    renderWithQuery(<ExamTestBuilder initialTest={existing} />);

    // Wait until initial teacher passage vocabs finish hydrating so parts[0].vocabs !== undefined
    await waitFor(() => {
      expect(screen.getByText(/Từ vựng Passage 1 \([1-9]\d* từ\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("teacher-save-draft-btn"));

    expect(
      await screen.findByText(
        "Đã lưu đề thi, nhưng đồng bộ danh sách từ vựng Passage gặp lỗi — vui lòng lưu lại phần từ vựng.",
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();

    // Retrying save when sync succeeds clears the warning banner
    fireEvent.click(screen.getByTestId("teacher-save-draft-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("vocab-sync-warning-banner")).not.toBeInTheDocument();
    });
  });

  it("exposes all extracted sub-modules and preserves public barrel exports", async () => {
    expect(typeof usePassageSelectionCapture).toBe("function");

    const requiredSubModulePaths = [
      "src/components/teacher/exam-builder/exam-metadata-section.tsx",
      "src/components/teacher/exam-builder/reading-passage-editor.tsx",
      "src/components/teacher/exam-builder/question-group-editor.tsx",
      "src/components/exam/vocab/use-passage-selection-capture.ts",
      "src/components/exam/vocab/vocab-quick-save-modal.tsx",
      "src/components/exam/vocab/vocab-passage-drawer.tsx",
      "src/components/teacher/listening-builder/listening-recording-panel.tsx",
      "src/components/teacher/listening-builder/listening-group-card.tsx",
      "src/components/teacher/listening-builder/listening-preview-modal.tsx",
    ];
    const { existsSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const missing = requiredSubModulePaths.filter(
      (relPath) => !existsSync(resolve(process.cwd(), relPath)),
    );

    expect(missing).toEqual([]);

    const [
      metadataMod,
      passageMod,
      groupMod,
      selectionMod,
      quickSaveMod,
      drawerMod,
      recPanelMod,
      listGroupMod,
      listPreviewMod,
    ] = await Promise.all([
      import("@/components/teacher/exam-builder/exam-metadata-section"),
      import("@/components/teacher/exam-builder/reading-passage-editor"),
      import("@/components/teacher/exam-builder/question-group-editor"),
      import("@/components/exam/vocab/use-passage-selection-capture"),
      import("@/components/exam/vocab/vocab-quick-save-modal"),
      import("@/components/exam/vocab/vocab-passage-drawer"),
      import("@/components/teacher/listening-builder/listening-recording-panel"),
      import("@/components/teacher/listening-builder/listening-group-card"),
      import("@/components/teacher/listening-builder/listening-preview-modal"),
    ]);

    expect(typeof metadataMod.ExamMetadataSection).toBe("function");
    expect(typeof passageMod.ReadingPassageEditor).toBe("function");
    expect(typeof groupMod.QuestionGroupEditor).toBe("function");
    expect(typeof selectionMod.usePassageSelectionCapture).toBe("function");
    expect(typeof selectionMod.VocabSelectionPopover).toBe("function");
    expect(typeof quickSaveMod.VocabQuickSaveModal).toBe("function");
    expect(typeof quickSaveMod.VocabEditModal).toBe("function");
    expect(typeof drawerMod.VocabPassageDrawer).toBe("function");
    expect(typeof recPanelMod.ListeningRecordingTabsCard).toBe("function");
    expect(typeof recPanelMod.ListeningRecordingAudioPanel).toBe("function");
    expect(typeof listGroupMod.ListeningGroupCard).toBe("function");
    expect(typeof listPreviewMod.ListeningPreviewModal).toBe("function");
  });

  it("closes ConfirmDialog first on Escape when stacked over ModalDialog, and preserves vocab item IDs across ExamTestBuilder saves", async () => {
    const { ConfirmDialog, ModalDialog } = await import("@/components/ui");
    const parentClose = vi.fn();
    const confirmClose = vi.fn();

    render(
      <>
        <ModalDialog open title="Parent Drawer" size="drawer-right" onClose={parentClose}>
          <p>Drawer body</p>
        </ModalDialog>
        <ConfirmDialog
          open
          title="Delete word?"
          description="Confirm removal"
          onConfirm={vi.fn()}
          onClose={confirmClose}
        />
      </>,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(confirmClose).toHaveBeenCalledTimes(1);
    expect(parentClose).not.toHaveBeenCalled();

    // Also verify ExamTestBuilder forwards existing vocab IDs & stores newly returned vocab IDs
    const { vocabularyApi } = await import("@/lib/api/endpoints");
    const { teacherExamTestsApi } = await import("@/lib/api/endpoints/teacher-exam-tests");
    const existingTest = await teacherExamTestsApi.getById("exam-read-full-01");

    vi.spyOn(vocabularyApi, "getTeacherPassageVocabs").mockResolvedValue({
      passageId: existingTest.parts[0]!.id,
      items: [
        {
          id: "507f1f77bcf86cd799439088",
          passageId: existingTest.parts[0]!.id,
          word: "corridor",
          partOfSpeech: "n",
          meaningVi: "hành lang sinh thái",
        },
      ],
    });
    const syncSpy = vi.spyOn(vocabularyApi, "syncTeacherPassageVocabs").mockResolvedValue({
      passageId: existingTest.parts[0]!.id,
      items: [
        {
          id: "507f1f77bcf86cd799439088",
          passageId: existingTest.parts[0]!.id,
          word: "corridor",
          partOfSpeech: "n",
          meaningVi: "hành lang sinh thái",
        },
      ],
    });

    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ExamTestBuilder initialTest={existingTest} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Từ vựng Passage 1 \(1 từ\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("teacher-save-draft-btn"));
    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalled();
    });
    expect(syncSpy.mock.calls[0]?.[1]?.items?.[0]?.id).toBe("507f1f77bcf86cd799439088");
  });
});
