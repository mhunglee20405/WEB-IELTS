"use client";

import { Eye, Moon, Sun } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils/cn";

export const THEME_STORAGE_KEY = "rise-theme";

export type ThemePreference = "light" | "dark" | "eye" | "system";
export type ResolvedTheme = "light" | "dark" | "eye";

export interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setTheme: (nextTheme: ThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const themeListeners = new Set<() => void>();
const systemListeners = new Set<() => void>();
let fallbackStoredTheme: ThemePreference = "light";
let activeMediaQueryMatch: boolean | null = null;
let teardownSystemMedia: (() => void) | null = null;

function isValidThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "eye" || value === "system";
}

function readStoredTheme(): ThemePreference {
  if (typeof window === "undefined") {
    return "light";
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY) ?? window.localStorage.getItem("web_ielts_theme");
    if (isValidThemePreference(raw)) {
      fallbackStoredTheme = raw;
      return raw;
    }
    return "light";
  } catch {
    return fallbackStoredTheme;
  }
}

function writeStoredTheme(nextTheme: ThemePreference): void {
  fallbackStoredTheme = nextTheme;
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  } catch {
    // Ignore storage write failures (e.g. private browsing restrictions)
  }
}

function readSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return Boolean(window.matchMedia("(prefers-color-scheme: dark)")?.matches);
  } catch {
    return false;
  }
}

function applyResolvedThemeToDocument(resolvedTheme: ResolvedTheme): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  root.setAttribute("data-theme-switching", "true");
  root.classList.toggle("dark", resolvedTheme === "dark");
  root.classList.toggle("eye", resolvedTheme === "eye");
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme === "dark" ? "dark" : "light";
  if (typeof window !== "undefined") {
    void window.getComputedStyle(root).backgroundColor;
  }
  void root.offsetHeight;
  root.removeAttribute("data-theme-switching");
}

function notifyThemeListeners(): void {
  themeListeners.forEach((listener) => listener());
}

function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);

  if (typeof window === "undefined") {
    return () => {
      themeListeners.delete(listener);
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      listener();
    }
  };

  window.addEventListener("storage", handleStorage);
  return () => {
    themeListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getThemeSnapshot(): ThemePreference {
  return readStoredTheme();
}

function getThemeServerSnapshot(): ThemePreference {
  return "light";
}

function subscribeSystemTheme(listener: () => void): () => void {
  systemListeners.add(listener);

  if (
    !teardownSystemMedia &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
  ) {
    try {
      const mql = window.matchMedia("(prefers-color-scheme: dark)");
      if (mql) {
        activeMediaQueryMatch = Boolean(mql.matches);
        const handleChange = (event: MediaQueryListEvent | { matches: boolean }) => {
          activeMediaQueryMatch = Boolean(event.matches);
          systemListeners.forEach((cb) => cb());
        };

        if (typeof mql.addEventListener === "function") {
          mql.addEventListener("change", handleChange);
          teardownSystemMedia = () => {
            mql.removeEventListener("change", handleChange);
          };
        } else if (typeof mql.addListener === "function") {
          mql.addListener(handleChange);
          teardownSystemMedia = () => {
            mql.removeListener(handleChange);
          };
        }
      }
    } catch {
      // Ignore matchMedia errors in restricted environments
    }
  }

  return () => {
    systemListeners.delete(listener);
    if (systemListeners.size === 0) {
      teardownSystemMedia?.();
      teardownSystemMedia = null;
      activeMediaQueryMatch = null;
    }
  };
}

function getSystemThemeSnapshot(): ResolvedTheme {
  const prefersDark =
    activeMediaQueryMatch !== null ? activeMediaQueryMatch : readSystemPrefersDark();
  return prefersDark ? "dark" : "light";
}

function getSystemThemeServerSnapshot(): ResolvedTheme {
  return "light";
}

function useThemeStoreValue(): ThemeContextValue {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeServerSnapshot,
  );
  const systemTheme = useSyncExternalStore(
    subscribeSystemTheme,
    getSystemThemeSnapshot,
    getSystemThemeServerSnapshot,
  );

  const resolvedTheme: ResolvedTheme = theme === "system" ? systemTheme : theme;

  const setTheme = useCallback((nextTheme: ThemePreference) => {
    const safeTheme: ThemePreference = isValidThemePreference(nextTheme) ? nextTheme : "light";
    writeStoredTheme(safeTheme);
    const nextResolved: ResolvedTheme =
      safeTheme === "system" ? (readSystemPrefersDark() ? "dark" : "light") : safeTheme;
    applyResolvedThemeToDocument(nextResolved);
    notifyThemeListeners();
  }, []);

  const toggleTheme = useCallback(() => {
    const nextTheme: ThemePreference =
      resolvedTheme === "light" ? "dark" : resolvedTheme === "dark" ? "eye" : "light";
    setTheme(nextTheme);
  }, [resolvedTheme, setTheme]);

  return useMemo<ThemeContextValue>(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      toggleTheme,
    }),
    [theme, resolvedTheme, setTheme, toggleTheme],
  );
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const value = useThemeStoreValue();

  useEffect(() => {
    applyResolvedThemeToDocument(value.resolvedTheme);
  }, [value.resolvedTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  const fallbackValue = useThemeStoreValue();
  return context ?? fallbackValue;
}

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const label =
    resolvedTheme === "light"
      ? "Chuyển sang chế độ tối"
      : resolvedTheme === "dark"
        ? "Chuyển sang chế độ bảo vệ mắt"
        : "Chuyển sang chế độ sáng";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={resolvedTheme !== "light"}
      title={label}
      data-testid="theme-toggle"
      data-theme-mode={resolvedTheme}
      className={cn(
        "inline-flex h-9 w-9 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] transition-colors hover:border-[var(--text-primary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
        className,
      )}
    >
      {resolvedTheme === "dark" ? (
        <Moon className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden={true} />
      ) : resolvedTheme === "eye" ? (
        <Eye className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden={true} />
      ) : (
        <Sun className="h-4 w-4" aria-hidden={true} />
      )}
    </button>
  );
}

export interface ThemeSwitcherSegmentedProps {
  className?: string;
  compact?: boolean;
}

const THEME_OPTIONS: ReadonlyArray<{
  value: ResolvedTheme;
  label: string;
  Icon: typeof Sun;
}> = [
  { value: "light", label: "Sáng", Icon: Sun },
  { value: "dark", label: "Tối", Icon: Moon },
  { value: "eye", label: "Bảo vệ mắt", Icon: Eye },
];

export function StudentThemeMenu() {
  const { resolvedTheme } = useTheme();
  const { label, Icon } = THEME_OPTIONS.find(item => item.value === resolvedTheme) ?? THEME_OPTIONS[0]!;
  return (
    <details className="relative hidden sm:block"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}>
      <summary className="flex h-11 cursor-pointer list-none items-center gap-2 border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 text-sm font-semibold" aria-label={"Giao diện " + label}>
        <Icon className="size-4" aria-hidden />{label}
      </summary>
      <ThemeSwitcherSegmented className="absolute top-full right-0 z-40 mt-2 shadow-md" />
    </details>
  );
}

export function ThemeSwitcherSegmented({
  className,
  compact = false,
}: ThemeSwitcherSegmentedProps) {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <div
      role="group"
      aria-label="Chế độ hiển thị"
      data-testid="theme-switcher-segmented"
      className={cn(
        "inline-flex items-stretch border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0.5 rounded-none",
        className,
      )}
    >
      {THEME_OPTIONS.map(({ value, label, Icon }) => {
        const isActive = resolvedTheme === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setTheme(value)}
            aria-pressed={isActive}
            data-theme-option={value}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-none font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
              compact ? "min-h-7 px-2 py-1 text-[11px]" : "min-h-8 px-2.5 py-1.5 text-xs",
              isActive
                ? "bg-[var(--brand-primary)] text-white"
                : "text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            <Icon className={compact ? "h-3 w-3 shrink-0" : "h-3.5 w-3.5 shrink-0"} aria-hidden={true} />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
