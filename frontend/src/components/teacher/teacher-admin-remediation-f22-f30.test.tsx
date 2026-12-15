import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminCoursesPage from "@/app/admin/courses/page";
import AdminFeedbacksPage from "@/app/admin/feedbacks/page";
import AdminProfilePage from "@/app/admin/profile/page";
import AdminUsersPage from "@/app/admin/users/page";
import TeacherAssignmentsPage from "@/app/teacher/assignments/page";
import TeacherNewAssignmentPage from "@/app/teacher/assignments/new/page";
import TeacherCalendarPage from "@/app/teacher/calendar/page";
import TeacherCoursesPage from "@/app/teacher/courses/page";
import TeacherCourseStudentsPage from "@/app/teacher/courses/[id]/students/page";
import TeacherDashboardPage from "@/app/teacher/dashboard/page";
import TeacherExercisesPage from "@/app/teacher/exercises/page";
import TeacherNewExercisePage from "@/app/teacher/exercises/new/page";
import TeacherExtensionsPage from "@/app/teacher/extensions/page";
import TeacherNotificationsPage from "@/app/teacher/notifications/page";
import TeacherQuestionBankPage from "@/app/teacher/question-bank/page";
import TeacherFullTestBuilderPage from "@/app/teacher/question-bank/full-test-builder/page";
import TeacherStudentDetailPage from "@/app/teacher/students/[id]/page";
import TeacherTranslationsPage from "@/app/teacher/translations/page";
import { CommandPalette } from "@/components/layout/command-palette";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { ExamTestBuilder } from "@/components/teacher/exam-test-builder";
import { PassageVocabAuthoring } from "@/components/teacher/passage-vocab-authoring";
import { ModalDialog } from "@/components/ui/modal-dialog";
import * as clientModule from "@/lib/api/client";
import {
  assignmentsApi,
  coursesApi,
  dashboardApi,
  exercisesApi,
  feedbacksApi,
  readingTranslationsApi,
  systemApi,
  teacherExamTestsApi,
  usersApi,
  vocabularyApi,
} from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/error";
import { resetMockStore } from "@/lib/api/mocks/router";
import * as teacherDataHelpers from "@/lib/teacher/data-helpers";

let mockModeFlag = true;
let mockRouteParams: Record<string, string> = { id: "stu-01" };
const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => mockRouteParams,
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    refresh: mockRefresh,
  }),
  usePathname: () => "/teacher/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    isMockApiMode: () => mockModeFlag,
  };
});

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "authenticated" as const,
    user: {
      id: "tch-01",
      email: "teacher@ielts.vn",
      fullName: "Lê Mạnh Hùng",
      roles: ["teacher" as const, "admin" as const],
      status: "active" as const,
      phone: "0901234567",
      timezone: "Asia/Ho_Chi_Minh",
    },
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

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

describe("Remediation F-22..F-30 — Teacher/Admin Portals, Modals & Accessibility", () => {
  beforeEach(() => {
    mockModeFlag = true;
    mockRouteParams = { id: "stu-01" };
    resetMockStore();
    vi.restoreAllMocks();
    mockPush.mockReset();
    mockReplace.mockReset();
    mockRefresh.mockReset();
  });

  it("F-22a: Full Test Builder renumbers summaryTemplateHtml blanks via normalizeGroupBlanks and copies PassageVocab items", async () => {
    const baseTest = await teacherExamTestsApi.getById("exam-read-full-01");
    const partA = structuredClone(baseTest.parts[0]!);
    partA.id = "src-part-a";
    partA.passageTitle = "Source Passage A";
    partA.questionCount = 2;
    partA.questionGroups = [
      {
        ...partA.questionGroups[0]!,
        questions: partA.questionGroups[0]!.questions.slice(0, 2),
      },
    ];

    const partB = structuredClone(baseTest.parts[1] ?? baseTest.parts[0]!);
    partB.id = "src-part-b";
    partB.passageTitle = "Source Passage B";
    partB.questionCount = 1;
    partB.questionGroups = [
      {
        id: "grp-summary-b",
        partId: "src-part-b",
        groupNumber: 1,
        title: "Summary Completion",
        instructionHtml: "<p>Complete summary</p>",
        questionType: "SUMMARY_COMPLETION",
        summaryTemplateHtml:
          '<p>Key factor is <span class="ielts-blank" data-blank-number="1">(1)_____</span>.</p>',
        questionNumberStart: 1,
        questionNumberEnd: 1,
        questions: [
          {
            id: "q-sum-1",
            groupId: "grp-summary-b",
            questionNumber: 1,
            prompt: "Key factor",
            questionType: "SUMMARY_COMPLETION",
            correctAnswer: "canopy",
            acceptedAnswers: ["canopy"],
          },
        ],
      },
    ];

    vi.spyOn(teacherExamTestsApi, "list").mockResolvedValue({
      items: [{ ...baseTest, id: "src-test-1", parts: [] }],
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(teacherExamTestsApi, "getById").mockImplementation(async (id: string) => {
      if (id === "src-test-1") {
        return { ...baseTest, id: "src-test-1", parts: [partA, partB] };
      }
      return {
        ...baseTest,
        id,
        parts: [
          { ...partA, id: "created-part-1", partNumber: 1 },
          { ...partB, id: "created-part-2", partNumber: 2 },
        ],
      };
    });

    const createPartSpy = vi
      .spyOn(teacherExamTestsApi, "createPart")
      .mockResolvedValue(partA);
    vi.spyOn(vocabularyApi, "getTeacherPassageVocabs").mockImplementation(async (pId) => ({
      passageId: pId,
      items:
        pId === "src-part-a"
          ? [
              {
                id: "voc-1",
                passageId: "src-part-a",
                word: "albedo",
                partOfSpeech: "n",
                meaningVi: "suất phản chiếu",
              },
            ]
          : [],
    }));
    const syncVocabSpy = vi
      .spyOn(vocabularyApi, "syncTeacherPassageVocabs")
      .mockResolvedValue({ passageId: "created-part-1", items: [] });

    renderWithQuery(<TeacherFullTestBuilderPage />);

    const addBtns = await screen.findAllByRole("button", { name: /^Thêm$/i });
    fireEvent.click(addBtns[0]!);
    fireEvent.click(addBtns[1]!);

    fireEvent.change(screen.getByLabelText(/Tiêu đề Full Test/i), {
      target: { value: "Full Reading Renumbered & Vocab Copied" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Tạo bản nháp & Sửa tiếp/i }));

    await waitFor(() => {
      expect(createPartSpy).toHaveBeenCalledTimes(2);
    });

    const secondPartPayload = createPartSpy.mock.calls[1]?.[1];
      expect(secondPartPayload?.questionGroups?.[0]?.summaryTemplateHtml).toContain(
      "(3)_____",
    );
    expect(secondPartPayload?.questionGroups?.[0]?.summaryTemplateHtml).toContain(
      "ielts-blank",
    );
    expect(syncVocabSpy).toHaveBeenCalledWith(
      "created-part-1",
      expect.objectContaining({
        partNumber: 1,
        items: [expect.objectContaining({ word: "albedo", meaningVi: "suất phản chiếu" })],
      }),
    );
  });

  it("F-22b: ExamTestBuilder confirms/saves dirty edits before calling newVersion()", async () => {
    const publishedTest = await teacherExamTestsApi.getById("exam-read-full-01");
    publishedTest.status = "PUBLISHED";

    const updateSpy = vi.spyOn(teacherExamTestsApi, "update");
    const newVersionSpy = vi.spyOn(teacherExamTestsApi, "newVersion");

    renderWithQuery(<ExamTestBuilder initialTest={publishedTest} />);

    fireEvent.change(screen.getByLabelText(/Tiêu đề đề thi/i), {
      target: { value: "Edited Before New Version" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Tạo phiên bản nháp mới/i }));

    // Must NOT immediately discard dirty changes by calling newVersion directly
    expect(newVersionSpy).not.toHaveBeenCalled();

    const confirmBtn = await screen.findByRole("button", {
      name: /Lưu & tạo bản nháp mới/i,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalled();
      expect(newVersionSpy).toHaveBeenCalledWith(publishedTest.id);
    });
  });

  it("F-23: assignmentsApi.listByStudentForTeacher uses GET /assignments/student-progress/:studentId and TeacherStudentDetailPage eliminates N+1 & surfaces errors", async () => {
    // 1. Live mode contract
    mockModeFlag = false;
    const reqSpy = vi.spyOn(clientModule, "apiRequest").mockResolvedValueOnce({
      items: [],
      page: 1,
      limit: 100,
      total: 0,
      totalPages: 1,
    });
    await assignmentsApi.listByStudentForTeacher("stu-99", { limit: 100 });
    expect(reqSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/assignments/student-progress/stu-99?limit=100",
      }),
    );
    reqSpy.mockRestore();

    // 2. Mock mode filters by studentId
    mockModeFlag = true;
    const mockRes = await assignmentsApi.listByStudentForTeacher("stu-01");
    expect(mockRes.items.length).toBeGreaterThan(0);
    expect(mockRes.items.every((item) => (item.studentId ?? "stu-01") === "stu-01")).toBe(
      true,
    );

    // 3. Page uses listByStudentForTeacher (0 calls to listStudents) and surfaces API error in QueryState
    const listStudentsSpy = vi.spyOn(assignmentsApi, "listStudents");
    const progressSpy = vi
      .spyOn(assignmentsApi, "listByStudentForTeacher")
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 500,
          code: "INTERNAL_ERROR",
          message: "Lỗi tải tiến độ học viên từ máy chủ",
          requestId: "req-f23",
          timestamp: new Date().toISOString(),
        }),
      );

    mockRouteParams = { id: "stu-01" };
    renderWithQuery(<TeacherStudentDetailPage />);

    expect(
      await screen.findByText(/Lỗi tải tiến độ học viên từ máy chủ/i),
    ).toBeInTheDocument();
    expect(listStudentsSpy).not.toHaveBeenCalled();
    expect(progressSpy).toHaveBeenCalledWith("stu-01", expect.any(Object));
  });

  it("F-24: TeacherTranslationsPage auto-switches to passage tab when v1 queue is empty, binds badge count to active tab, and renders NEEDS_REVISION as 'Cần sửa lại'", async () => {
    vi.spyOn(teacherDataHelpers, "fetchTeacherTranslationQueue").mockResolvedValue([]);
    vi.spyOn(readingTranslationsApi, "listTeacherQueue").mockResolvedValue({
      items: [
        {
          translationId: "v2-tr-1",
          passageId: "part-r1-p1",
          testId: "exam-read-full-01",
          testTitle: "Urban Microclimates",
          partNumber: 1,
          passageTitle: "Passage 1",
          passageHtml: "<p>Passage 1 html</p>",
          studentId: "stu-01",
          studentName: "Nguyễn Minh Anh",
          status: "NEEDS_REVISION",
          textVi: "Bản dịch cần sửa lại thuật ngữ.",
          submittedAt: "2026-12-08T08:00:00.000Z",
        },
        {
          translationId: "v2-tr-2",
          passageId: "part-r1-p2",
          testId: "exam-read-full-01",
          testTitle: "Urban Microclimates",
          partNumber: 2,
          passageTitle: "Passage 2",
          passageHtml: "<p>Passage 2 html</p>",
          studentId: "stu-02",
          studentName: "Khổng Phú Cường",
          status: "SUBMITTED",
          textVi: "Bản dịch mới nộp.",
          submittedAt: "2026-12-08T09:00:00.000Z",
        },
      ],
      page: 1,
      limit: 50,
      total: 2,
      totalPages: 1,
    });

    renderWithQuery(<TeacherTranslationsPage />);

    // Auto-switched to passage tab & displays active tab count (2)
    expect(await screen.findByText("Hàng chờ: 2 bài dịch")).toBeInTheDocument();
    expect(screen.getAllByText("Cần sửa lại").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId("switch-v2-passage-translations")).toBeInTheDocument();
  });

  it("F-25: preserves trailing spaces in SearchInput across all 5 admin/teacher pages while trimming API search params", async () => {
    const usersSpy = vi.spyOn(usersApi, "list");
    const coursesSpy = vi.spyOn(coursesApi, "list");
    const feedbacksSpy = vi.spyOn(feedbacksApi, "list");
    const exercisesSpy = vi.spyOn(exercisesApi, "list");

    const cases: Array<{
      label: RegExp;
      ui: ReactNode;
      spy: ReturnType<typeof vi.spyOn>;
    }> = [
      {
        label: /Tìm tài khoản theo tên hoặc email/i,
        ui: <AdminUsersPage />,
        spy: usersSpy,
      },
      {
        label: /Tìm khóa học hoặc giảng viên/i,
        ui: <AdminCoursesPage />,
        spy: coursesSpy,
      },
      {
        label: /Tìm kiếm theo nội dung góp ý/i,
        ui: <AdminFeedbacksPage />,
        spy: feedbacksSpy,
      },
      {
        label: /Tìm kiếm khóa học/i,
        ui: <TeacherCoursesPage />,
        spy: coursesSpy,
      },
      {
        label: /Tìm kiếm bài tập/i,
        ui: <TeacherExercisesPage />,
        spy: exercisesSpy,
      },
    ];

    for (const c of cases) {
      c.spy.mockClear();
      const { unmount } = renderWithQuery(c.ui);
      const input = (await screen.findByLabelText(c.label, {
        selector: "input",
      })) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "ielts " } });
      expect(input.value).toBe("ielts ");
      await waitFor(() => {
        expect(c.spy).toHaveBeenCalledWith(expect.objectContaining({ search: "ielts" }));
      });
      unmount();
    }
  });

  it("F-26: renders Vocabulary and Grammar labels via getExerciseTypeLabel on teacher assignments, dashboard, and calendar", async () => {
    const todayDateKey = new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
    });
    const openIso = new Date(Date.now() - 3600_000).toISOString();
    const dueIso = new Date(Date.now() + 86_400_000).toISOString();

    vi.spyOn(teacherDataHelpers, "fetchAllTeacherAssignments").mockResolvedValue([
      {
        id: "asg-vocab-1",
        courseId: "crs-01",
        courseTitle: "IELTS K12",
        exerciseId: "ex-voc-1",
        exerciseType: "vocabulary",
        title: "Academic Collocations Drill",
        assignedDate: todayDateKey,
        openAt: openIso,
        dueAt: dueIso,
        timezone: "Asia/Ho_Chi_Minh",
        passThreshold: 70,
        status: "published",
      },
      {
        id: "asg-gram-1",
        courseId: "crs-01",
        courseTitle: "IELTS K12",
        exerciseId: "ex-gram-1",
        exerciseType: "grammar",
        title: "Inversion & Cleft Sentences",
        assignedDate: todayDateKey,
        openAt: openIso,
        dueAt: dueIso,
        timezone: "Asia/Ho_Chi_Minh",
        passThreshold: 70,
        status: "published",
      },
    ]);

    const { unmount: u1 } = renderWithQuery(<TeacherAssignmentsPage />);
    expect(await screen.findByText("Vocabulary")).toBeInTheDocument();
    expect(screen.getByText("Grammar")).toBeInTheDocument();
    u1();

    vi.spyOn(dashboardApi, "getTeacherDashboard").mockResolvedValue({
      activeCoursesCount: 2,
      pendingExtensionsCount: 0,
      pendingTranslationsCount: 0,
      overdueStudentsCount: 0,
      recentAssignments: [
        {
          id: "asg-vocab-1",
          courseId: "crs-01",
          courseTitle: "IELTS K12",
          exerciseId: "ex-voc-1",
          exerciseType: "vocabulary",
          title: "Academic Collocations Drill",
          assignedDate: "2026-12-10",
          openAt: "2026-12-09T23:00:00.000Z",
          dueAt: "2026-12-10T23:00:00.000Z",
          timezone: "Asia/Ho_Chi_Minh",
          passThreshold: 70,
          status: "published",
        },
        {
          id: "asg-gram-1",
          courseId: "crs-01",
          courseTitle: "IELTS K12",
          exerciseId: "ex-gram-1",
          exerciseType: "grammar",
          title: "Inversion & Cleft Sentences",
          assignedDate: "2026-12-10",
          openAt: "2026-12-09T23:00:00.000Z",
          dueAt: "2026-12-10T23:00:00.000Z",
          timezone: "Asia/Ho_Chi_Minh",
          passThreshold: 70,
          status: "published",
        },
      ],
      upcomingLessons: [],
    });

    const { unmount: u2 } = renderWithQuery(<TeacherDashboardPage />);
    expect(await screen.findByText("Vocabulary")).toBeInTheDocument();
    expect(screen.getByText("Grammar")).toBeInTheDocument();
    u2();

    const { unmount: u3 } = renderWithQuery(<TeacherCalendarPage />);
    expect(
      (await screen.findAllByText(/Vocabulary/i)).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Grammar/i).length).toBeGreaterThanOrEqual(1);
    u3();
  });

  it("F-27: adds pagination to question-bank, student search to course students (preserving enroll label), and examTestsQuery error handling to new assignment", async () => {
    // (a) Question bank pagination
    const bankListSpy = vi
      .spyOn(teacherExamTestsApi, "list")
      .mockImplementation(async (params) => ({
        items: [
          {
            id: `test-p-${params?.page ?? 1}`,
            title: `Test On Page ${params?.page ?? 1}`,
            skill: "READING",
            status: "PUBLISHED",
            version: 1,
            partCount: 1,
            totalQuestions: 13,
            totalDurationSeconds: 1200,
            tags: [],
            allowedModes: ["FULL"],
            parts: [],
            updatedAt: "2026-12-10T00:00:00.000Z",
          },
        ],
        page: params?.page ?? 1,
        limit: 20,
        total: 35,
        totalPages: 2,
      }));

    const { unmount: uBank } = renderWithQuery(<TeacherQuestionBankPage />);
    expect(await screen.findByText("Test On Page 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Trang sau/i }));
    expect(await screen.findByText("Test On Page 2")).toBeInTheDocument();
    expect(bankListSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
    bankListSpy.mockRestore();
    uBank();

    // (b) Course students search preserving "Chọn học viên cần ghi danh"
    mockRouteParams = { id: "crs-01" };
    const usersListSpy = vi.spyOn(usersApi, "list");
    const { unmount: uCourseStudents } = renderWithQuery(<TeacherCourseStudentsPage />);
    expect(await screen.findByLabelText(/Chọn học viên cần ghi danh/i)).toBeInTheDocument();
    const studentSearchInput = screen.getByLabelText(/Tìm kiếm học viên/i, {
      selector: "input",
    });
    fireEvent.change(studentSearchInput, { target: { value: "Cường " } });
    expect((studentSearchInput as HTMLInputElement).value).toBe("Cường ");
    await waitFor(() => {
      expect(usersListSpy).toHaveBeenCalledWith(
        expect.objectContaining({ role: "student", search: "Cường" }),
      );
    });
    expect(screen.getByLabelText(/Chọn học viên cần ghi danh/i)).toBeInTheDocument();
    uCourseStudents();

    // (c) TeacherNewAssignmentPage surfaces examTestsQuery error
    const examErrSpy = vi
      .spyOn(teacherExamTestsApi, "list")
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 503,
          code: "UPSTREAM_UNAVAILABLE",
          message: "Không thể tải kho đề IELTS v2",
          requestId: "req-f27",
          timestamp: new Date().toISOString(),
        }),
      );
    const { unmount: uNewAsg } = renderWithQuery(<TeacherNewAssignmentPage />);
    expect(
      await screen.findByText(/Không thể tải kho đề IELTS v2/i),
    ).toBeInTheDocument();
    examErrSpy.mockRestore();
    uNewAsg();
  });

  it("F-28: auto-commits pending non-empty vocab form on save and registers CommandPalette on ModalDialog openDialogStack", async () => {
    // (a) PassageVocabAuthoring auto-commit on save
    const syncSpy = vi
      .spyOn(vocabularyApi, "syncTeacherPassageVocabs")
      .mockImplementation(async (passageId, payload) => ({
        passageId,
        items: payload.items.map((it, idx) => ({
          id: `saved-voc-${idx}`,
          passageId,
          word: it.word,
          partOfSpeech: it.partOfSpeech,
          meaningVi: it.meaningVi,
        })),
      }));
    const handleChange = vi.fn();

    const { unmount: uVocab } = renderWithQuery(
      <PassageVocabAuthoring
        passageId="part-r1-p1"
        testId="exam-read-full-01"
        partNumber={1}
        vocabs={[]}
        onChange={handleChange}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/^Ví dụ: bioluminescence$/i), {
      target: { value: "evapotranspiration" },
    });
    fireEvent.change(screen.getByPlaceholderText(/hiện tượng phát quang sinh học/i), {
      target: { value: "sự bốc thoát hơi nước" },
    });

    // Click "Lưu nhanh từ vựng Passage" directly WITHOUT clicking "Thêm từ vựng" first
    fireEvent.click(screen.getByRole("button", { name: /Lưu nhanh từ vựng Passage/i }));

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledWith(
        "part-r1-p1",
        expect.objectContaining({
          items: [
            expect.objectContaining({
              word: "evapotranspiration",
              meaningVi: "sự bốc thoát hơi nước",
            }),
          ],
        }),
      );
    });
    uVocab();

    // (b) CommandPalette stacked over ModalDialog: Escape closes only CommandPalette
    const modalClose = vi.fn();
    const paletteClose = vi.fn();

    const { rerender } = render(
      <ThemeProvider>
        <ModalDialog open title="Modal nền" onClose={modalClose}>
          <p>Nội dung modal nền</p>
        </ModalDialog>
        <CommandPalette
          open
          onClose={paletteClose}
          navItems={[{ label: "Tổng quan", href: "/teacher/dashboard", icon: "dashboard" }]}
          pathname="/teacher/dashboard"
        />
      </ThemeProvider>,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(paletteClose).toHaveBeenCalledTimes(1);
    expect(modalClose).not.toHaveBeenCalled();

    rerender(
      <ThemeProvider>
        <ModalDialog open title="Modal nền" onClose={modalClose}>
          <p>Nội dung modal nền</p>
        </ModalDialog>
        <CommandPalette
          open={false}
          onClose={paletteClose}
          navItems={[{ label: "Tổng quan", href: "/teacher/dashboard", icon: "dashboard" }]}
          pathname="/teacher/dashboard"
        />
      </ThemeProvider>,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(modalClose).toHaveBeenCalledTimes(1);
  });

  it("F-29 & F-30: adds aria-label/aria-hidden on all 4 AdminProfile password toggles and fixes stale copy & dynamic policy strings", async () => {
    // 1. AdminProfilePage: 4 password toggle buttons + 128 ký tự copy
    const { unmount: uAdminProfile } = renderWithQuery(<AdminProfilePage />);
    const toggleBtns = screen.getAllByRole("button", { name: "Hiện mật khẩu" });
    expect(toggleBtns).toHaveLength(4);
    toggleBtns.forEach((btn) => {
      const svg = btn.querySelector("svg");
      expect(svg).toHaveAttribute("aria-hidden", "true");
    });
    fireEvent.click(toggleBtns[0]!);
    expect(screen.getByRole("button", { name: "Ẩn mật khẩu" })).toBeInTheDocument();
    expect(screen.getByText(/tối đa 128 ký tự/i)).toBeInTheDocument();
    expect(screen.queryByText(/tối đa 64 ký tự/i)).not.toBeInTheDocument();
    uAdminProfile();

    // 2. ExerciseAuthoringForm: 50 MB audio limit copy
    const { unmount: uExercise } = renderWithQuery(<TeacherNewExercisePage />);
    fireEvent.change(screen.getByLabelText(/Kỹ năng/i), {
      target: { value: "listening" },
    });
    expect(screen.getByText(/tối đa 50 MB/i)).toBeInTheDocument();
    expect(screen.queryByText(/tối đa 100 MB/i)).not.toBeInTheDocument();
    uExercise();

    // 3. Dynamic policy values from systemApi.getSettings()
    vi.spyOn(systemApi, "getSettings").mockResolvedValue({
      timezone: "Asia/Ho_Chi_Minh",
      dailyOpenTimeHm: "07:30",
      dailyWindowHours: 12,
      passScorePercent: 85,
      maxExtensionsPerMonth: 6,
      overduePenaltyPoints: 2,
      oneOnOneMaxStudents: 1,
    });

    const { unmount: uExt } = renderWithQuery(<TeacherExtensionsPage />);
    expect(await screen.findByText(/6 lượt gia hạn\/tháng/i)).toBeInTheDocument();
    uExt();

    const { unmount: uNotif } = renderWithQuery(<TeacherNotificationsPage />);
    expect(await screen.findByText(/6 lượt\/tháng/i)).toBeInTheDocument();
    uNotif();

    const { unmount: uAsgNew } = renderWithQuery(<TeacherNewAssignmentPage />);
    expect(await screen.findByText(/07:30.*12 giờ/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Chọn đề đã xuất bản/i), {
      target: { value: "exam-read-full-01" },
    });
    expect(await screen.findByText(/85%/)).toBeInTheDocument();
    uAsgNew();
  });
});
