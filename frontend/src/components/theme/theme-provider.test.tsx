import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  THEME_STORAGE_KEY,
  ThemeProvider,
  ThemeSwitcherSegmented,
  ThemeToggle,
  useTheme,
} from "./theme-provider";

function ThemeInspector() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-pref">{theme}</span>
      <span data-testid="theme-resolved">{resolvedTheme}</span>
      <button type="button" onClick={() => setTheme("light")}>
        Đặt sáng
      </button>
      <button type="button" onClick={() => setTheme("dark")}>
        Đặt tối
      </button>
      <button type="button" onClick={() => setTheme("eye")}>
        Đặt bảo vệ mắt
      </button>
      <button type="button" onClick={() => setTheme("system")}>
        Theo hệ thống
      </button>
      <ThemeToggle />
      <ThemeSwitcherSegmented />
    </div>
  );
}

describe("ThemeProvider & ThemeToggle", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark", "eye");
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("defaults to light mode (Paper #F5F5F5 per Brand 2.0 LMS ratio) and cycles light -> dark -> eye -> light while persisting to localStorage", async () => {
    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme-pref")).toHaveTextContent("light");
    expect(screen.getByTestId("theme-resolved")).toHaveTextContent("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("eye")).toBe(false);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");

    const toggleBtn = screen.getByTestId("theme-toggle");
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(screen.getByTestId("theme-pref")).toHaveTextContent("dark");
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.classList.contains("eye")).toBe(false);
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.style.colorScheme).toBe("dark");
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    });

    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(screen.getByTestId("theme-pref")).toHaveTextContent("eye");
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("eye");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(document.documentElement.classList.contains("eye")).toBe(true);
      expect(document.documentElement.dataset.theme).toBe("eye");
      expect(document.documentElement.style.colorScheme).toBe("light");
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("eye");
    });

    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(screen.getByTestId("theme-pref")).toHaveTextContent("light");
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(document.documentElement.classList.contains("eye")).toBe(false);
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.documentElement.style.colorScheme).toBe("light");
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    });
  });

  it("switches cleanly across light -> dark -> eye, removing html.dark when entering eye sepia mode and persisting web_ielts_theme='eye'", async () => {
    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Đặt tối" }));

    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.classList.contains("eye")).toBe(false);
      expect(document.documentElement.dataset.theme).toBe("dark");
    });

    fireEvent.click(screen.getByRole("button", { name: "Đặt bảo vệ mắt" }));

    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(document.documentElement.classList.contains("eye")).toBe(true);
      expect(document.documentElement.dataset.theme).toBe("eye");
      expect(document.documentElement.style.colorScheme).toBe("light");
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("eye");
    });
  });

  it("falls back to 'light' when localStorage contains an invalid theme value", async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "sepia-invalid-value");

    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("theme-pref")).toHaveTextContent("light");
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(document.documentElement.classList.contains("eye")).toBe(false);
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.documentElement.style.colorScheme).toBe("light");
    });
  });

  it("ThemeSwitcherSegmented renders 'Sáng', 'Tối', and 'Bảo vệ mắt' with aria-pressed state", async () => {
    render(
      <ThemeProvider>
        <ThemeSwitcherSegmented />
      </ThemeProvider>,
    );

    const lightBtn = screen.getByRole("button", { name: "Sáng" });
    const darkBtn = screen.getByRole("button", { name: "Tối" });
    const eyeBtn = screen.getByRole("button", { name: "Bảo vệ mắt" });

    expect(lightBtn).toHaveAttribute("aria-pressed", "true");
    expect(darkBtn).toHaveAttribute("aria-pressed", "false");
    expect(eyeBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(darkBtn);
    await waitFor(() => {
      expect(lightBtn).toHaveAttribute("aria-pressed", "false");
      expect(darkBtn).toHaveAttribute("aria-pressed", "true");
      expect(eyeBtn).toHaveAttribute("aria-pressed", "false");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    fireEvent.click(eyeBtn);
    await waitFor(() => {
      expect(lightBtn).toHaveAttribute("aria-pressed", "false");
      expect(darkBtn).toHaveAttribute("aria-pressed", "false");
      expect(eyeBtn).toHaveAttribute("aria-pressed", "true");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(document.documentElement.classList.contains("eye")).toBe(true);
      expect(document.documentElement.dataset.theme).toBe("eye");
    });
  });

  it("restores 'dark' preference from localStorage on initial load", async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");

    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("theme-pref")).toHaveTextContent("dark");
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.style.colorScheme).toBe("dark");
    });
  });

  it("handles missing window.matchMedia safely and supports system preference when present", async () => {
    // Missing matchMedia in jsdom should not throw when theme is system
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: undefined,
    });

    window.localStorage.setItem(THEME_STORAGE_KEY, "system");
    const { unmount } = render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("theme-pref")).toHaveTextContent("system");
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("light");
    });
    unmount();

    // Mock dark OS preference via matchMedia
    const changeRef: { current: ((event: { matches: boolean }) => void) | null } = {
      current: null,
    };
    const matchMediaMock = vi.fn().mockImplementation(() => ({
      matches: true,
      media: "(prefers-color-scheme: dark)",
      addEventListener: (_event: string, cb: (event: { matches: boolean }) => void) => {
        changeRef.current = cb;
      },
      removeEventListener: vi.fn(),
    }));
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: matchMediaMock,
    });

    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    expect(changeRef.current).not.toBeNull();
    changeRef.current?.({ matches: false });
    await waitFor(() => {
      expect(screen.getByTestId("theme-resolved")).toHaveTextContent("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });
  });
});
