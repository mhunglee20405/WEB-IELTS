import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDocumentTitleForPathname,
  getPortalNavItems,
  resolveNavGroup,
} from "@/lib/auth/roles";
import { AppShell, SIDEBAR_COLLAPSED_STORAGE_KEY } from "./app-shell";
import { Header } from "./header";
import { Footer } from "./footer";
import { getInitialsMonogram, SidebarNav, type NavItem } from "./sidebar";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: () => "/teacher/dashboard",
}));

describe("LMS Layout Architecture & Responsive App Shell", () => {
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.removeItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
    window.localStorage.removeItem("web_ielts_theme");
    document.documentElement.classList.remove("dark", "eye");
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
  });

  const sampleNavItems: NavItem[] = [
    { href: "/teacher/dashboard", label: "Tổng quan" },
    { href: "/teacher/courses", label: "Khóa học" },
  ];

  it("renders stationary Header, desktop Sidebar, single main container, and Footer by default", () => {
    render(
      <AppShell
        brandLabel="IELTS Academic LMS"
        roleLabel="Cổng Giảng viên"
        userName="Thầy Hoàng Nam"
        navItems={sampleNavItems}
        showFooter={true}
      >
        <div data-testid="page-content">Nội dung trang</div>
      </AppShell>,
    );

    const main = screen.getByRole("main");
    const footer = screen.getByRole("contentinfo");
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(main).toHaveAttribute("id", "main-content");
    expect(screen.getByTestId("page-content")).toBeInTheDocument();
    expect(footer).toBeInTheDocument();
    expect(main.contains(footer)).toBe(false);
    expect(
      screen.getByText(/© 2026 RISE IELTS/i),
    ).toBeInTheDocument();
  });

  it("omits Footer completely when showFooter is false", () => {
    render(
      <AppShell
        brandLabel="IELTS Academic LMS"
        roleLabel="Cổng Quản trị"
        navItems={sampleNavItems}
        showFooter={false}
      >
        <div>Trang quản trị</div>
      </AppShell>,
    );

    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });

  it("renders Header with live VN clock (without static GMT+7), theme toggle, and hamburger trigger", () => {
    const onOpenDrawer = vi.fn();
    render(
      <Header
        brandLabel="IELTS Academic LMS"
        roleLabel="Học tập"
        onOpenDrawer={onOpenDrawer}
      />,
    );

    expect(screen.queryByText(/GMT\+7/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/\d{2}:\d{2} • (Thứ [2-7]|Chủ nhật) • \d{2}\/\d{2}\/\d{4}/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /chế độ|giao diện/i }),
    ).toBeInTheDocument();

    const hamburger = screen.getByRole("button", { name: "Mở menu điều hướng" });
    expect(hamburger).toBeInTheDocument();
    fireEvent.click(hamburger);
    expect(onOpenDrawer).toHaveBeenCalledTimes(1);
  });

  it("updates live VN clock automatically on 15s timer tick", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-27T06:45:00.000Z")); // 13:45 VN

    render(<Header brandLabel="IELTS Academic LMS" roleLabel="Học tập" />);
    expect(screen.getByText("13:45 • Thứ 6 • 27/11/2026")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByText("13:46 • Thứ 6 • 27/11/2026")).toBeInTheDocument();
  });

  it("renders SidebarNav where active and inactive items share identical font-weight and dimensions", () => {
    render(<SidebarNav navItems={sampleNavItems} pathname="/teacher/dashboard" />);

    const activeLink = screen.getByRole("link", { name: "Tổng quan" });
    const inactiveLink = screen.getByRole("link", { name: "Khóa học" });

    expect(activeLink).toHaveAttribute("aria-current", "page");
    expect(inactiveLink).not.toHaveAttribute("aria-current");

    // Both have font-medium and identical min-h-[44px] to prevent layout shifts
    expect(activeLink.className).toContain("font-medium");
    expect(inactiveLink.className).toContain("font-medium");
    expect(activeLink.className).toContain("min-h-[44px]");
    expect(inactiveLink.className).toContain("min-h-[44px]");
    // Active uses RISE 4.0 Brand Primary chamfered highlight (8px) on sidebar
    expect(activeLink.className).toContain("bg-[var(--brand-primary)]");
    expect(activeLink.className).toContain("rise-chamfer-8");
  });

  it("renders Footer with copyright and accessible contextual documentation links", () => {
    render(<Footer />);
    expect(screen.getByRole("contentinfo").querySelector("img")).toHaveAttribute("src", "/brand/main-white.svg");

    expect(
      screen.getByText(/© 2026 RISE IELTS/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hướng dẫn sử dụng" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hỗ trợ kỹ thuật" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Điều khoản dịch vụ" })).toBeInTheDocument();
  });

  it("collapses and expands the desktop sidebar via buttons and Ctrl+B while persisting to localStorage", () => {
    const { container } = render(
      <AppShell
        brandLabel="IELTS Academic LMS"
        roleLabel="Cổng Giảng viên"
        navItems={sampleNavItems}
      >
        <input aria-label="Ô tìm kiếm" />
      </AppShell>,
    );

    const aside = container.querySelector("aside");
    expect(aside).not.toBeNull();
    expect(aside).toHaveAttribute("data-collapsed", "false");
    expect(aside?.className).toContain("w-[232px]");
    expect(aside?.querySelector('a[href="/"] img')).toHaveAttribute("src", "/brand/wordmark-white.svg");

    // Collapse via Header button
    const headerCollapseBtn = screen.getByRole("button", {
      name: "Thu gọn thanh điều hướng",
    });
    fireEvent.click(headerCollapseBtn);

    expect(aside).toHaveAttribute("data-collapsed", "true");
    expect(aside?.className).toContain("w-16");
    expect(aside?.querySelector('a[href="/"] img')).toHaveAttribute("src", "/brand/monogram-white.svg");
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe("1");

    // Nav links remain accessible by name when collapsed
    expect(
      screen.getAllByRole("link", { name: "Tổng quan" }).length,
    ).toBeGreaterThanOrEqual(1);

    // Expand back via Sidebar bottom button
    const sidebarExpandBtn = screen.getByRole("button", {
      name: "Mở rộng thanh menu bên",
    });
    fireEvent.click(sidebarExpandBtn);

    expect(aside).toHaveAttribute("data-collapsed", "false");
    expect(aside?.className).toContain("w-[232px]");
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe("0");

    // Ctrl+B toggles collapse when focus is outside input
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(aside).toHaveAttribute("data-collapsed", "true");

    // Ctrl+B inside input is ignored so text editing isn't hijacked
    const searchInput = screen.getByLabelText("Ô tìm kiếm");
    fireEvent.keyDown(searchInput, { key: "b", ctrlKey: true });
    expect(aside).toHaveAttribute("data-collapsed", "true");
  });

  it("opens Ctrl+K Command Palette and filters portal routes without accent sensitivity", () => {
    render(
      <AppShell
        brandLabel="IELTS Academic LMS"
        roleLabel="Cổng Giảng viên"
        navItems={sampleNavItems}
      >
        <div>Nội dung</div>
      </AppShell>,
    );

    // WCAG 2.1 SC 2.5.3 (Label in Name): accessible name must include visible text "Tìm nhanh" and "Ctrl K"
    const quickSearchBtn = screen.getByRole("button", { name: "Tìm nhanh Ctrl K" });
    expect(quickSearchBtn).toHaveTextContent("Tìm nhanh");
    expect(quickSearchBtn).toHaveTextContent("Ctrl K");

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const paletteInput = screen.getByLabelText("Nhập tên trang hoặc lệnh cần mở nhanh");
    expect(paletteInput).toBeInTheDocument();

    fireEvent.change(paletteInput, { target: { value: "khoa hoc" } });
    expect(screen.getAllByRole("link", { name: /Khóa học/i }).length).toBeGreaterThanOrEqual(2);
  });

  it("exposes direct 3-theme actions (Sáng, Tối, Bảo vệ mắt) in CommandPalette and clears html.dark on eye mode", () => {
    document.documentElement.classList.add("dark");
    window.localStorage.setItem("web_ielts_theme", "dark");

    render(
      <AppShell
        brandLabel="IELTS Academic LMS"
        roleLabel="Cổng Giảng viên"
        navItems={sampleNavItems}
      >
        <div>Nội dung</div>
      </AppShell>,
    );

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    expect(
      screen.getByRole("button", { name: /Chuyển sang giao diện Sáng/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Chuyển sang giao diện Tối/i }),
    ).toBeInTheDocument();
    const eyeBtn = screen.getByRole("button", {
      name: /Chuyển sang giao diện Bảo vệ mắt/i,
    });
    fireEvent.click(eyeBtn);

    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("eye")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("eye");
    expect(window.localStorage.getItem("web_ielts_theme")).toBe("eye");
  });

  it("renders RISE 4.0 Student & Teacher group labels, routes, 232px theme-aware sidebar, and chamfered 2-letter monogram footer", () => {
    const studentItems: NavItem[] = getPortalNavItems("student").map((item) => ({
      href: item.href,
      label: item.label,
      group: resolveNavGroup("student", item.href),
    }));
    const teacherItems: NavItem[] = getPortalNavItems("teacher").map((item) => ({
      href: item.href,
      label: item.label,
      group: resolveNavGroup("teacher", item.href),
    }));

    expect(getInitialsMonogram("Nguyễn Minh Anh")).toBe("MA");
    expect(getInitialsMonogram("Trần Đức Minh")).toBe("DM");
    expect(getInitialsMonogram("Anh Khoa")).toBe("AK");
    expect(getInitialsMonogram("Admin")).toBe("AD");
    expect(getInitialsMonogram(undefined)).toBe("RI");

    expect(getDocumentTitleForPathname("/teacher/mock-exams")).toContain("Đề thi thử IELTS");

    const { container, unmount } = render(
      <AppShell
        brandLabel="RISE IELTS"
        roleLabel="Cổng Học viên"
        userName="Nguyễn Minh Anh"
        navItems={studentItems}
      >
        <div>Student Content</div>
      </AppShell>,
    );

    const aside = container.querySelector("aside");
    expect(aside?.className).toContain("w-[232px]");
    expect(aside?.className).toContain("bg-[var(--sidebar-bg)]");

    const desktopNav = screen.getByRole("navigation", { name: "Điều hướng chính" });
    expect(within(desktopNav).getByText("Lớp học")).toBeInTheDocument();
    expect(within(desktopNav).getByText("Luyện tập")).toBeInTheDocument();
    expect(within(desktopNav).getByText("Hạn nộp")).toBeInTheDocument();
    expect(within(desktopNav).getByText("Khác")).toBeInTheDocument();
    expect(within(desktopNav).getByRole("link", { name: "Nghe chép" })).toHaveAttribute(
      "href",
      "/student/dictation",
    );

    const monogram = screen.getByTestId("sidebar-user-monogram");
    expect(monogram).toHaveTextContent("MA");
    expect(monogram.className).toContain("rise-chamfer-8");
    unmount();

    render(
      <AppShell
        brandLabel="RISE IELTS"
        roleLabel="Cổng Giảng viên"
        userName="Lê Mạnh Hùng"
        navItems={teacherItems}
      >
        <div>Teacher Content</div>
      </AppShell>,
    );

    const teacherNav = screen.getByRole("navigation", { name: "Điều hướng chính" });
    expect(within(teacherNav).getByText("Lớp học")).toBeInTheDocument();
    expect(within(teacherNav).getByText("Bài tập")).toBeInTheDocument();
    expect(within(teacherNav).getByText("Ngân hàng đề")).toBeInTheDocument();
    expect(within(teacherNav).getByRole("link", { name: "Đề thi thử" })).toHaveAttribute(
      "href",
      "/teacher/mock-exams",
    );
    expect(within(teacherNav).getByRole("link", { name: "Duyệt gia hạn" })).toHaveAttribute(
      "href",
      "/teacher/extensions",
    );
    expect(within(teacherNav).getByRole("link", { name: "Đề Reading, Listening" })).toHaveAttribute(
      "href",
      "/teacher/question-bank",
    );
    expect(within(teacherNav).getByRole("link", { name: "Bài nghe chép" })).toHaveAttribute(
      "href",
      "/teacher/dictation",
    );
    expect(screen.getByTestId("sidebar-user-monogram")).toHaveTextContent("MH");
  });

  it("filters navigation destinations immediately in the Topbar inline search dropdown and displays empty state when unmatched", () => {
    const teacherItems: NavItem[] = getPortalNavItems("teacher").map((item) => ({
      href: item.href,
      label: item.label,
      group: resolveNavGroup("teacher", item.href),
    }));

    render(
      <Header
        brandLabel="RISE IELTS"
        roleLabel="Cổng Giảng viên"
        navItems={teacherItems}
        pathname="/teacher/dashboard"
        onOpenCommandPalette={vi.fn()}
      />,
    );

    const searchInput = screen.getByRole("combobox");
    expect(searchInput.className).toContain("rounded-none");
    expect(searchInput).toHaveAttribute("type", "text");
    expect(searchInput).toHaveAttribute("inputMode", "search");

    fireEvent.change(searchInput, { target: { value: "thi thu" } });
    const listbox = screen.getByRole("listbox", { name: /Kết quả tìm kiếm/i });
    expect(within(listbox).getByRole("option", { name: /Đề thi thử/i })).toHaveAttribute(
      "href",
      "/teacher/mock-exams",
    );

    const clearBtn = screen.getByRole("button", { name: "Xóa từ khóa tìm kiếm" });
    fireEvent.click(clearBtn);
    expect(searchInput).toHaveValue("");
    expect(searchInput).toHaveFocus();

    fireEvent.change(searchInput, { target: { value: "khong-ton-tai-xyz" } });
    expect(screen.getByText("Không tìm thấy kết quả phù hợp")).toBeInTheDocument();

    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(screen.queryByRole("listbox", { name: /Kết quả tìm kiếm/i })).not.toBeInTheDocument();
  });

  it("renders 3-theme segmented switcher (Sáng, Tối, Bảo vệ mắt) and square brand unread notification badge in Topbar", () => {
    render(
      <Header
        brandLabel="RISE IELTS"
        roleLabel="Cổng Học viên"
        unreadNotificationsCount={5}
        notificationsHref="/student/notifications"
        navItems={sampleNavItems}
      />,
    );

    const switcher = screen.getByTestId("theme-switcher-segmented");
    expect(within(switcher).getByRole("button", { name: "Sáng" })).toBeInTheDocument();
    expect(within(switcher).getByRole("button", { name: "Tối" })).toBeInTheDocument();
    const eyeOption = within(switcher).getByRole("button", { name: "Bảo vệ mắt" });
    expect(eyeOption).toBeInTheDocument();

    fireEvent.click(eyeOption);
    expect(document.documentElement.dataset.theme).toBe("eye");
    expect(document.documentElement.classList.contains("eye")).toBe(true);

    const badge = screen.getByTestId("notification-unread-badge");
    expect(badge).toHaveTextContent("5");
    expect(badge.className).toContain("rounded-none");
    expect(badge.className).toContain("bg-[var(--brand-primary)]");
    expect(screen.getByRole("link", { name: "Thông báo, 5 chưa đọc" })).toHaveAttribute(
      "href",
      "/student/notifications",
    );
  });
});

