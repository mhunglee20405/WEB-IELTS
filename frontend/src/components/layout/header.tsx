"use client";

import { usePortalSearch } from "./use-portal-search";

import Link from "next/link";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  Bell,
  Clock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from "lucide-react";
import { StudentThemeMenu, ThemeSwitcherSegmented, ThemeToggle } from "@/components/theme/theme-provider";
import { RiseLogo } from "@/components/ui/rise-logo";
import { formatVnHeaderClock } from "@/lib/time/vn-clock";
import { cn } from "@/lib/utils/cn";
import { normalizeSearchText } from "./command-palette";
import type { NavItem } from "./sidebar";

const emptySubscribe = () => () => { };
const CLOCK_REFRESH_INTERVAL_MS = 15_000;

export interface HeaderProps {
  brandLabel?: string;
  roleLabel?: string;
  userName?: string;
  navItems?: readonly NavItem[];
  pathname?: string;
  unreadNotificationsCount?: number;
  notificationsHref?: string;
  headerActions?: ReactNode;
  onOpenDrawer?: () => void;
  drawerOpen?: boolean;
  drawerId?: string;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onOpenCommandPalette?: () => void;
  scrolled?: boolean;
  className?: string;
}

/**
 * RISE IELTS 4.0 In-Main Topbar.
 * Sits inside the right-hand main column beside the full-height 232px sidebar.
 * Provides inline instant global search dropdown, 3-theme segmented switcher,
 * live VN clock, and notification bell with square Brand Primary unread badge.
 */
export function Header({
  brandLabel = "RISE IELTS",
  navItems = [],
  pathname = "",
  unreadNotificationsCount = 0,
  notificationsHref,
  headerActions,
  onOpenDrawer,
  drawerOpen = false,
  drawerId,
  sidebarCollapsed = false,
  onToggleSidebar,
  onOpenCommandPalette,
  scrolled = false,
  className,
}: HeaderProps) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const [now, setNow] = useState<Date>(() => new Date());
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [prevPath, setPrevPath] = useState(pathname);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const listboxId = useId();

  if (prevPath !== pathname) {
    setPrevPath(pathname);
    if (searchOpen) setSearchOpen(false);
    if (searchQuery) setSearchQuery("");
    if (activeIndex !== 0) setActiveIndex(0);
  }

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, CLOCK_REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [searchOpen]);

  const matches = usePortalSearch(pathname ?? "", searchOpen && searchQuery.trim().length >= 2);
  const filteredItems = useMemo(() => {
    const normalized = normalizeSearchText(searchQuery);
    if (!normalized) {
      return navItems;
    }
    return [...navItems, ...matches].filter((item) => {
      const target = normalizeSearchText(`${item.label} ${item.group ?? ""} ${item.href}`);
      return target.includes(normalized);
    });
  }, [matches, navItems, searchQuery]);

  const clampedIndex =
    filteredItems.length > 0 ? Math.min(activeIndex, filteredItems.length - 1) : 0;

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (searchOpen) {
        event.preventDefault();
        setSearchOpen(false);
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!searchOpen) {
        setSearchOpen(true);
        setActiveIndex(0);
        return;
      }
      if (filteredItems.length > 0) {
        const next = (clampedIndex + 1) % filteredItems.length;
        setActiveIndex(next);
      }
      return;
    }
    if (event.key === "ArrowUp" && searchOpen && filteredItems.length > 0) {
      event.preventDefault();
      const prev = (clampedIndex - 1 + filteredItems.length) % filteredItems.length;
      setActiveIndex(prev);
      return;
    }
    if (event.key === "Enter" && searchOpen && filteredItems.length > 0) {
      event.preventDefault();
      optionRefs.current[clampedIndex]?.click();
    }
  };

  const formattedClock = isClient ? formatVnHeaderClock(now) : null;

  return (
    <header
      data-scrolled={scrolled ? "true" : "false"}
      className={cn(
        "student-topbar sticky top-0 z-20 h-16 w-full shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]",
        className,
      )}
    >
      <div className="mx-auto flex h-full w-full max-w-[1640px] items-center justify-between gap-1 px-3 min-[360px]:gap-3 min-[360px]:px-4 md:px-6 lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-3.5">
          <Link href="/" aria-label={brandLabel} className="flex min-h-11 shrink-0 items-center lg:hidden">
            <RiseLogo decorative />
          </Link>
          {onOpenDrawer ? (
            <button
              type="button"
              onClick={onOpenDrawer}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              aria-label="Mở menu điều hướng"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--text-primary)] hover:bg-[var(--surface-muted)] lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden={true} />
            </button>
          ) : null}

          {onToggleSidebar ? (
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
              title={sidebarCollapsed ? "Mở rộng menu (Ctrl+B)" : "Thu gọn menu (Ctrl+B)"}
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden={true} />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden={true} />
              )}
            </button>
          ) : null}

          <div
            ref={searchContainerRef}
            className="relative hidden min-w-0 flex-1 max-w-[440px] sm:flex"
          >
            <div className="flex h-[44px] w-full items-center gap-2 rounded-none border border-[var(--border-input)] bg-[var(--surface-page)] px-3 transition-colors focus-within:border-[var(--focus-ring)] focus-within:bg-[var(--surface-card)]">
              <Search
                className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                aria-hidden={true}
              />
              <input
                ref={searchInputRef}
                type="text"
                inputMode="search"
                role="combobox"
                aria-expanded={searchOpen}
                aria-controls={searchOpen ? listboxId : undefined}
                aria-autocomplete="list"
                aria-activedescendant={
                  searchOpen && filteredItems[clampedIndex]
                    ? `${listboxId}-opt-${clampedIndex}`
                    : undefined
                }
                aria-label="Tìm nhanh trang, khóa học, bài tập"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setSearchOpen(true);
                  setActiveIndex(0);
                }}
                onFocus={() => {
                  if (searchQuery.trim().length > 0) {
                    setSearchOpen(true);
                  }
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder={pathname.startsWith("/student/") ? "Tìm bài tập, đề thi, trang" : "Tìm trang, khóa học, bài tập..."}
                className="w-full min-w-0 rounded-none border-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setActiveIndex(0);
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-none text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden={true} />
                </button>
              ) : null}
              {onOpenCommandPalette ? (
                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  title="Mở bảng tìm nhanh (Ctrl+K)"
                  className="hidden shrink-0 items-center gap-1 rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] md:inline-flex"
                >
                  <span className="sr-only">Tìm nhanh</span>{" "}
                  <kbd className="font-mono text-[10px] font-medium">Ctrl K</kbd>
                </button>
              ) : null}
            </div>

            {searchOpen ? (
              <div
                id={listboxId}
                role="listbox"
                aria-label="Kết quả tìm kiếm nhanh"
                className="absolute inset-x-0 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-1.5 shadow-lg"
              >
                {filteredItems.length === 0 ? (
                  <div
                    role="status"
                    className="px-3 py-6 text-center text-sm text-[var(--text-muted)]"
                  >
                    Không tìm thấy kết quả phù hợp
                  </div>
                ) : (
                  filteredItems.map((item, idx) => {
                    const isHighlighted = idx === clampedIndex;
                    return (
                      <Link
                        key={item.href}
                        id={`${listboxId}-opt-${idx}`}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        href={item.href}
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery("");
                        }}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-none px-3 py-2 text-sm font-medium no-underline transition-colors",
                          isHighlighted
                            ? "bg-[var(--brand-primary)] text-white"
                            : "text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2 truncate">
                          <span className="truncate">{item.label}</span>
                          {item.group ? (
                            <span
                              className={cn(
                                "shrink-0 text-xs font-normal",
                                isHighlighted ? "text-white/80" : "text-[var(--text-muted)]",
                              )}
                            >
                              {item.group}
                            </span>
                          ) : null}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                      </Link>
                    );
                  })
                )}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          {onOpenCommandPalette ? (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Mở tìm kiếm nhanh"
              className="inline-flex h-10 w-10 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] sm:hidden"
            >
              <Search className="h-4 w-4" aria-hidden={true} />
            </button>
          ) : null}

          {formattedClock ? (
            <span
              data-testid="vn-live-clock"
              aria-label={`Giờ Việt Nam: ${formattedClock}`}
              className="hidden items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums 2xl:inline-flex"
            >
              <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden={true} />
              <span>{formattedClock}</span>
            </span>
          ) : (
            <span
              aria-hidden={true}
              className="hidden h-8 w-48 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] 2xl:inline-flex"
            />
          )}

          {pathname.startsWith("/student/") ? <StudentThemeMenu /> : <ThemeSwitcherSegmented compact className="hidden sm:inline-flex" />}
          <ThemeToggle className="sm:hidden" />

          {notificationsHref ? (
            <Link
              href={notificationsHref}
              aria-label={
                unreadNotificationsCount > 0
                  ? `Thông báo, ${unreadNotificationsCount} chưa đọc`
                  : "Thông báo"
              }
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            >
              <Bell className="h-4 w-4" aria-hidden={true} />
              {unreadNotificationsCount > 0 ? (
                <span
                  data-testid="notification-unread-badge"
                  className="absolute -top-1.5 -right-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-none bg-[var(--brand-primary)] px-1 text-[10px] leading-none font-semibold text-white tabular-nums"
                >
                  {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                </span>
              ) : null}
            </Link>
          ) : null}

          {headerActions}
        </div>
      </div>
    </header>
  );
}
