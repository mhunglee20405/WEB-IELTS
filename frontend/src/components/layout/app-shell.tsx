"use client";

import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
  type UIEvent,
} from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { RiseLogo } from "@/components/ui/rise-logo";
import { CommandPalette } from "./command-palette";
import { Header } from "./header";
import { getInitialsMonogram, Sidebar, SidebarNav, type NavItem } from "./sidebar";
import { Footer } from "./footer";

export type { NavItem };

export interface AppShellProps {
  brandLabel?: string;
  roleLabel?: string;
  userName?: string;
  profileHref?: string;
  sidebarFooterActions?: ReactNode;
  navItems: readonly NavItem[];
  unreadNotificationsCount?: number;
  notificationsHref?: string;
  headerActions?: ReactNode;
  showFooter?: boolean;
  children: ReactNode;
}

export const SIDEBAR_COLLAPSED_STORAGE_KEY = "web_ielts_sidebar_collapsed";

const sidebarListeners = new Set<() => void>();

function readSidebarCollapsedSnapshot(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function getSidebarCollapsedServerSnapshot(): boolean {
  return false;
}

function subscribeSidebarCollapsed(listener: () => void): () => void {
  sidebarListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      sidebarListeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_COLLAPSED_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    sidebarListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function writeSidebarCollapsed(next: boolean): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  }
  sidebarListeners.forEach((listener) => listener());
}

/**
 * RISE IELTS 4.0 App Shell architecture:
 * 1. Root: `h-screen w-screen overflow-hidden flex flex-row`.
 * 2. Full-height theme-aware Left Sidebar (`w-[232px]` <-> `w-16` icon rail, Ctrl+B)
 *    with `<RiseLogo tone="white" />` header and chamfered 2-letter monogram user footer.
 * 3. Right column: In-main Topbar (`max-w-[1640px]`) + Exclusive Scroll Container `<main id="main-content">`.
 */
export function AppShell({
  brandLabel = "RISE IELTS",
  roleLabel = "Học tập",
  userName,
  profileHref,
  sidebarFooterActions,
  navItems,
  unreadNotificationsCount = 0,
  notificationsHref,
  headerActions,
  showFooter = true,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [mainScrolled, setMainScrolled] = useState(false);
  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    readSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot,
  );
  const [prevPath, setPrevPath] = useState(pathname);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const drawerId = useId();
  const drawerTitleId = useId();

  const toggleSidebarCollapsed = useCallback(() => {
    writeSidebarCollapsed(!readSidebarCollapsedSnapshot());
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();

      if (key === "k") {
        event.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (key === "b") {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)
        ) {
          return;
        }
        event.preventDefault();
        toggleSidebarCollapsed();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleSidebarCollapsed]);

  // Close mobile drawer & command palette on route change without cascading effects
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    if (drawerOpen) {
      setDrawerOpen(false);
    }
    if (commandPaletteOpen) {
      setCommandPaletteOpen(false);
    }
    if (mainScrolled) {
      setMainScrolled(false);
    }
  }

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;

    if (drawerOpen) {
      if (!drawer.open) {
        drawer.showModal();
      }
    } else if (drawer.open) {
      drawer.close();
    }
  }, [drawerOpen]);

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === drawerRef.current) {
      setDrawerOpen(false);
    }
  };

  const handleMainScroll = useCallback((event: UIEvent<HTMLElement>) => {
    const nextScrolled = event.currentTarget.scrollTop > 6;
    setMainScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
  }, []);

  const drawerMonogram = getInitialsMonogram(userName);

  return (
    <div className="rise-app-shell relative flex h-screen w-screen flex-row overflow-hidden bg-[var(--surface-page)] text-[var(--text-primary)]">
      {/* Top Route Transition Sweep Bar */}
      <div
        key={`route-sweep-${pathname}`}
        aria-hidden="true"
        className="lms-route-bar lms-route-bar--sweep pointer-events-none fixed inset-x-0 top-0 z-50 h-[2.5px] origin-left"
      />

      {/* Accessible skip link */}
      <a href="#main-content" className="skip-link">
        Bỏ qua đến nội dung chính
      </a>

      {/* Full-height Desktop Collapsible Left Sidebar (232px) */}
      <Sidebar
        brandLabel={brandLabel}
        navItems={navItems}
        pathname={pathname}
        userName={userName}
        roleLabel={roleLabel}
        profileHref={profileHref}
        footerActions={sidebarFooterActions}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
      />

      {/* Right-hand Main Column: In-Main Topbar + Exclusive vertical scroll area */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <Header
          brandLabel={brandLabel}
          roleLabel={roleLabel}
          userName={userName}
          navItems={navItems}
          pathname={pathname}
          unreadNotificationsCount={unreadNotificationsCount}
          notificationsHref={notificationsHref}
          headerActions={headerActions}
          onOpenDrawer={() => setDrawerOpen(true)}
          drawerOpen={drawerOpen}
          drawerId={drawerId}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebarCollapsed}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          scrolled={mainScrolled}
        />

        <main
          id="main-content"
          tabIndex={-1}
          onScroll={handleMainScroll}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto scroll-smooth"
        >
          {/* Inner content capped at 1640px matching Topbar edges */}
          <div
            key={pathname}
            className="lms-page-enter mx-auto w-full max-w-[1640px] flex-1 px-4 py-5 md:px-6 md:py-6 lg:px-8 lg:py-6"
          >
            {children}
          </div>

          {/* Contextual Footer */}
          {showFooter ? <Footer /> : null}
        </main>
      </div>

      {/* Ctrl+K Quick Navigation Command Palette */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        navItems={navItems}
        pathname={pathname}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebarCollapsed}
      />

      {/* Responsive Slide-Over Mobile Drawer */}
      <dialog
        id={drawerId}
        ref={drawerRef}
        className="lms-drawer lg:hidden"
        aria-labelledby={drawerTitleId}
        onClose={() => setDrawerOpen(false)}
        onClick={handleBackdropClick}
      >
        <div className="flex h-full flex-col bg-[var(--sidebar-bg)] text-white">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-4">
            <h2 id={drawerTitleId} className="flex items-center">
              <Link href="/" className="inline-flex min-h-11 items-center" onClick={() => setDrawerOpen(false)}>
                <RiseLogo tone="white" decorative />
                <span className="sr-only">{brandLabel}</span>
              </Link>
            </h2>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Đóng menu điều hướng"
              className="inline-flex h-9 w-9 items-center justify-center rounded-none border border-white/20 bg-white/10 text-white hover:border-[var(--accent-primary)]"
            >
              <X className="h-5 w-5" aria-hidden={true} />
            </button>
          </div>
          <nav aria-label="Điều hướng di động" className="min-h-0 flex-1 overflow-y-auto">
            <SidebarNav
              navItems={navItems}
              pathname={pathname}
              onNavigate={() => setDrawerOpen(false)}
            />
          </nav>
          {userName || roleLabel || sidebarFooterActions ? (
            <div className="shrink-0 space-y-2 border-t border-white/10 px-4 py-3">
              {userName || roleLabel ? (
                profileHref ? (
                  <Link
                    href={profileHref}
                    onClick={() => setDrawerOpen(false)}
                    className="flex min-w-0 items-center gap-2.5 no-underline hover:opacity-90"
                  >
                    <span
                      aria-hidden="true"
                      className="rise-chamfer-8 inline-flex h-9 w-9 shrink-0 items-center justify-center bg-[var(--brand-primary)] text-xs font-semibold text-white"
                    >
                      {drawerMonogram}
                    </span>
                    <div className="min-w-0 flex-1">
                      {userName ? (
                        <p className="truncate text-sm font-medium text-white">{userName}</p>
                      ) : null}
                      {roleLabel ? (
                        <p className="truncate text-xs text-[#A5A2B2]">{roleLabel}</p>
                      ) : null}
                    </div>
                  </Link>
                ) : (
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="rise-chamfer-8 inline-flex h-9 w-9 shrink-0 items-center justify-center bg-[var(--brand-primary)] text-xs font-semibold text-white"
                    >
                      {drawerMonogram}
                    </span>
                    <div className="min-w-0 flex-1">
                      {userName ? (
                        <p className="truncate text-sm font-medium text-white">{userName}</p>
                      ) : null}
                      {roleLabel ? (
                        <p className="truncate text-xs text-[#A5A2B2]">{roleLabel}</p>
                      ) : null}
                    </div>
                  </div>
                )
              ) : null}
              {sidebarFooterActions ? <div>{sidebarFooterActions}</div> : null}
            </div>
          ) : null}
        </div>
      </dialog>
    </div>
  );
}

/** Export DashboardLayout as alias of AppShell */
export const DashboardLayout = AppShell;
