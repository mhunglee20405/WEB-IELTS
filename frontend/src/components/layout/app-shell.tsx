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
import { X } from "lucide-react";
import { RiseLogo } from "@/components/ui/rise-logo";
import { CommandPalette } from "./command-palette";
import { Header } from "./header";
import { Sidebar, SidebarNav, type NavItem } from "./sidebar";
import { Footer } from "./footer";

export type { NavItem };

export interface AppShellProps {
  brandLabel?: string;
  roleLabel?: string;
  userName?: string;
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
 * Global App Shell / Dashboard Layout adhering to zero-layout-shift architecture:
 * 1. Root: `h-screen w-screen overflow-hidden flex flex-col`.
 * 2. Stationary Frosted Header with scroll-aware elevation & Ctrl+K Command Palette.
 * 3. Collapsible Desktop Sidebar (`w-56` <-> `w-16` icon rail, Ctrl+B).
 * 4. Exclusive Scroll Container `<main id="main-content">` with route transition.
 */
export function AppShell({
  brandLabel = "RISE IELTS",
  roleLabel = "Học tập",
  userName,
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

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#F5F5F5] text-black dark:bg-black dark:text-white">
      {/* Top Route Transition Sweep Bar — Rise Iris (#5538EE) */}
      <div
        key={`route-sweep-${pathname}`}
        aria-hidden="true"
        className="lms-route-bar lms-route-bar--sweep pointer-events-none fixed inset-x-0 top-0 z-50 h-[2.5px] origin-left"
      />

      {/* Accessible skip link */}
      <a href="#main-content" className="skip-link">
        Bỏ qua đến nội dung chính
      </a>

      {/* Stationary Top Header */}
      <Header
        brandLabel={brandLabel}
        roleLabel={roleLabel}
        userName={userName}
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

      {/* Main Body Wrapper */}
      <div className="flex flex-1 min-h-0 w-full max-w-none overflow-hidden px-0">
        {/* Desktop Collapsible Left Sidebar */}
        <Sidebar
          navItems={navItems}
          pathname={pathname}
          userName={userName}
          roleLabel={roleLabel}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapsed}
        />

        {/* Exclusive vertical scroll area */}
        <main
          id="main-content"
          tabIndex={-1}
          onScroll={handleMainScroll}
          className="flex flex-1 flex-col h-full min-w-0 overflow-y-auto scroll-smooth"
        >
          {/* Inner content with full-width balanced padding and smooth page enter animation */}
          <div
            key={pathname}
            className="lms-page-enter w-full flex-1 px-4 py-5 md:px-6 md:py-6 lg:px-8 lg:py-6"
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
        <div className="flex h-full flex-col bg-black text-white">
          <div className="flex h-14 items-center justify-between border-b border-[#22202B] px-4">
            <h2 id={drawerTitleId} className="flex items-center">
              <RiseLogo size="sm" tone="light" />
              <span className="sr-only">{brandLabel}</span>
            </h2>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Đóng menu điều hướng"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border border-[#2B2936] bg-[#17161C] text-white hover:border-[#A998FF]"
            >
              <X className="h-5 w-5" aria-hidden={true} />
            </button>
          </div>
          <nav aria-label="Điều hướng di động" className="flex-1 overflow-y-auto">
            <SidebarNav
              navItems={navItems}
              pathname={pathname}
              onNavigate={() => setDrawerOpen(false)}
            />
          </nav>
        </div>
      </dialog>
    </div>
  );
}

/** Export DashboardLayout as alias of AppShell */
export const DashboardLayout = AppShell;
