import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminAuditPage from "@/app/admin/audit/page";
import AdminCoursesPage from "@/app/admin/courses/page";
import AdminFeedbacksPage from "@/app/admin/feedbacks/page";
import AdminSettingsPage from "@/app/admin/settings/page";
import AdminUsersPage from "@/app/admin/users/page";
import LoginPage from "@/app/login/page";
import StudentFeedbackPage from "@/app/student/feedback/page";
import StudentNotificationsPage from "@/app/student/notifications/page";
import StudentProfilePage from "@/app/student/profile/page";
import TeacherNotificationsPage from "@/app/teacher/notifications/page";
import TeacherProfilePage from "@/app/teacher/profile/page";
import { coursesApi } from "@/lib/api/endpoints";
import { resetMockStore } from "@/lib/api/mocks/router";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/student/notifications",
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

let mockRole: "student" | "teacher" | "admin" = "student";

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "authenticated" as const,
    user: {
      id: mockRole === "admin" ? "adm-01" : mockRole === "teacher" ? "tch-01" : "stu-01",
      email:
        mockRole === "admin"
          ? "admin@ielts.vn"
          : mockRole === "teacher"
            ? "teacher@ielts.vn"
            : "student@ielts.vn",
      fullName:
        mockRole === "admin"
          ? "Huỳnh Khôi"
          : mockRole === "teacher"
            ? "Lê Mạnh Hùng"
            : "Khổng Phú Cường",
      roles: mockRole === "admin" ? ["admin", "teacher"] : [mockRole],
      status: "active" as const,
      timezone: "Asia/Ho_Chi_Minh",
      phone: "0901234567",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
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
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

function expectNoLegacyCardRounding(container: HTMLElement) {
  expect(container.querySelector(".rounded-lg")).toBeNull();
  expect(container.querySelector(".rounded-xl")).toBeNull();
  expect(container.querySelector(".rounded-2xl")).toBeNull();
}

describe("Secondary Pages RISE 4.0 Alignment (3-Theme Tokens & Zero-Radius Geometry)", () => {
  beforeEach(() => {
    resetMockStore();
    mockRole = "student";
  });

  it("renders LoginPage with Option 2 Monogram stage and zero-radius inputs", () => {
    const { container } = renderWithQuery(<LoginPage />);
    expect(container.querySelector(".opt2-stage")).not.toBeNull();
    expect(container.querySelector(".opt2-card")).not.toBeNull();
    expectNoLegacyCardRounding(container);
  });

  it("renders StudentNotificationsPage with RISE 4.0 CSS tokens and square geometry", async () => {
    mockRole = "student";
    const { container } = renderWithQuery(<StudentNotificationsPage />);
    const articles = await screen.findAllByRole("article");
    expect(articles.length).toBeGreaterThan(0);
    expect(articles[0]!.className).toContain("rounded-none");
    expect(articles[0]!.className).toContain("lms-card");
    expect(container.innerHTML).toContain("var(--semantic-");
    expect(container.querySelector(".rounded-full")).toBeNull();
    expectNoLegacyCardRounding(container);
  });

  it("renders TeacherNotificationsPage with RISE 4.0 CSS tokens and square geometry", async () => {
    mockRole = "teacher";
    const { container } = renderWithQuery(<TeacherNotificationsPage />);
    const articles = await screen.findAllByRole("article");
    expect(articles.length).toBeGreaterThan(0);
    expect(articles[0]!.className).toContain("rounded-none");
    expect(container.innerHTML).toContain("var(--semantic-");
    expect(container.querySelector(".rounded-full")).toBeNull();
    expectNoLegacyCardRounding(container);
  });

  it("renders StudentProfilePage with RISE 4.0 cards, chamfered icon boxes, and CSS tokens", async () => {
    mockRole = "student";
    const { container } = renderWithQuery(<StudentProfilePage />);
    expect(await screen.findByLabelText(/Email tài khoản/i)).toBeInTheDocument();
    expect(container.innerHTML).toContain("var(--surface-page)");
    expect(container.innerHTML).toContain("var(--text-primary)");
    expect(container.innerHTML).toContain("rise-chamfer-8");
    expectNoLegacyCardRounding(container);
  });

  it("renders TeacherProfilePage with RISE 4.0 cards, chamfered icon boxes, and CSS tokens", () => {
    mockRole = "teacher";
    const { container } = renderWithQuery(<TeacherProfilePage />);
    expect(screen.getByText("Tổng quan Tài khoản")).toBeInTheDocument();
    expect(container.innerHTML).toContain("var(--semantic-info-bg)");
    expect(container.innerHTML).toContain("var(--surface-page)");
    expect(container.innerHTML).toContain("rise-chamfer-8");
    expectNoLegacyCardRounding(container);
  });

  it("renders StudentFeedbackPage with chamfered anonymity banner and square star buttons", () => {
    mockRole = "student";
    const { container } = renderWithQuery(<StudentFeedbackPage />);
    const pledge = screen.getByLabelText("Cam kết bảo mật danh tính");
    expect(pledge.className).toContain("rise-chamfer-8");
    expect(pledge.className).toContain("rounded-none");
    expect(pledge.className).toContain("bg-[var(--semantic-info-bg)]");
    const starBtn = screen.getByRole("button", { name: "5 sao" });
    expect(starBtn.className).toContain("rounded-none");
    expectNoLegacyCardRounding(container);
  });

  it("renders AdminUsersPage, AdminCoursesPage, AdminFeedbacksPage, AdminAuditPage & AdminSettingsPage with RISE 4.0 tokens", async () => {
    mockRole = "admin";

    const users = renderWithQuery(<AdminUsersPage />);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(users.container.innerHTML).toContain("var(--text-primary)");
    expectNoLegacyCardRounding(users.container);
    users.unmount();

    const coursesListSpy = vi.spyOn(coursesApi, "list").mockResolvedValueOnce({
      items: [
        {
          id: "crs-pending-01",
          code: "CRS-PEND-01",
          title: "IELTS Pending Approval",
          courseType: "group",
          teacherId: "tch-01",
          teacherName: "Lê Mạnh Hùng",
          status: "pending_approval",
          timezone: "Asia/Ho_Chi_Minh",
          studentCount: 0,
        },
      ],
      page: 1,
      limit: 15,
      total: 1,
      totalPages: 1,
    });
    const courses = renderWithQuery(<AdminCoursesPage />);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    const approveBtn = await screen.findByRole("button", { name: "Phê duyệt khóa CRS-PEND-01" });
    expect(approveBtn.className).toContain("rise-chamfer-btn");
    expect(approveBtn.className).toContain("rise-chamfer-btn--pass");
    expect(approveBtn.className).toContain("rise-chamfer-8");
    for (const btn of courses.container.querySelectorAll("button.rise-chamfer-8")) {
      expect(btn.classList.contains("rise-chamfer-btn")).toBe(true);
    }
    expect(courses.container.innerHTML).toContain("var(--semantic-info)");
    expectNoLegacyCardRounding(courses.container);
    courses.unmount();
    coursesListSpy.mockRestore();

    const feedbacks = renderWithQuery(<AdminFeedbacksPage />);
    const feedbackArticles = await screen.findAllByRole("article");
    expect(feedbackArticles.length).toBeGreaterThan(0);
    expect(feedbackArticles[0]!.className).toContain("rounded-none");
    expectNoLegacyCardRounding(feedbacks.container);
    feedbacks.unmount();

    const audit = renderWithQuery(<AdminAuditPage />);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(audit.container.innerHTML).toContain("var(--semantic-error)");
    expect(audit.container.innerHTML).toContain("var(--semantic-pass)");
    expectNoLegacyCardRounding(audit.container);
    audit.unmount();

    const settings = renderWithQuery(<AdminSettingsPage />);
    expect(await screen.findByText(/Quy chế học vụ hệ thống/i)).toBeInTheDocument();
    expect(settings.container.innerHTML).toContain("var(--surface-page)");
    expect(settings.container.innerHTML).toContain("var(--semantic-info)");
    expectNoLegacyCardRounding(settings.container);
    settings.unmount();
  });
});
