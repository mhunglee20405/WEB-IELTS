"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Bell,
  Clock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme/theme-provider";
import { formatVnHeaderClock } from "@/lib/time/vn-clock";
import { cn } from "@/lib/utils/cn";

const emptySubscribe = () => () => {};
const CLOCK_REFRESH_INTERVAL_MS = 15_000;

export interface HeaderProps {
  brandLabel?: string;
  roleLabel?: string;
  userName?: string;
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
 * RISE IELTS Soft-Black (#0A0A0A) Stationary Navigation Header.
 * Prevents eye halation with #0A0A0A ground + 1px rgba(255,255,255,0.12) border.
 */
export function Header({
  brandLabel = "RISE IELTS",
  roleLabel,
  userName,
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

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, CLOCK_REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const formattedClock = isClient ? formatVnHeaderClock(now) : null;

  return (
    <header
      data-scrolled={scrolled ? "true" : "false"}
      className={cn(
        "sticky top-0 z-20 h-14 w-full shrink-0 border-b border-white/12 bg-[#0A0A0A] text-white",
        className,
      )}
    >
      <div className="flex h-full w-full items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          {onOpenDrawer ? (
            <button
              type="button"
              onClick={onOpenDrawer}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              aria-label="Mở menu điều hướng"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/12 bg-[#141414] text-white hover:border-white/40 lg:hidden"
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
              className="hidden h-8 w-8 items-center justify-center rounded-md border border-white/12 bg-[#141414] text-[#A3A3A3] hover:border-white/40 hover:text-white lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden={true} />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden={true} />
              )}
            </button>
          ) : null}

          <Link
            href="/"
            className="flex items-center gap-2.5 text-white no-underline"
          >
            <span
              aria-hidden={true}
              className="flex h-8 w-8 shrink-0 items-center justify-center bg-[#CCFF00] text-[#0A0A0A]"
              style={{ clipPath: "polygon(0 0, 100% 0, 88% 100%, 0% 100%)" }}
            >
              <span className="rise-emblem text-base font-bold tracking-tighter">R</span>
            </span>
            <span className="text-sm font-bold tracking-tight uppercase sm:text-base">
              {brandLabel}
            </span>
          </Link>

          {roleLabel ? (
            <span className="hidden rounded-sm border border-white/12 bg-[#141414] px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.15em] text-[#A3A3A3] uppercase sm:inline-flex">
              {roleLabel}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          {onOpenCommandPalette ? (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Tìm nhanh trang (Ctrl+K)"
              title="Tìm nhanh trang (Ctrl+K)"
              className="hidden h-8 items-center gap-2 rounded-md border border-white/12 bg-[#141414] px-2.5 text-xs font-medium text-[#A3A3A3] hover:border-white/35 hover:text-white md:inline-flex"
            >
              <Search className="h-3.5 w-3.5" aria-hidden={true} />
              <span className="hidden xl:inline">Tìm nhanh</span>
              <kbd className="rounded-xs border border-white/15 bg-[#0A0A0A] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                Ctrl K
              </kbd>
            </button>
          ) : null}

          {formattedClock ? (
            <span
              data-testid="vn-live-clock"
              aria-label={`Giờ Việt Nam: ${formattedClock}`}
              className="hidden items-center gap-1.5 rounded-md border border-white/12 bg-[#141414] px-2.5 py-1 text-xs font-medium text-[#A3A3A3] tabular-nums sm:inline-flex"
            >
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#A3A3A3]" aria-hidden={true} />
              <span>{formattedClock}</span>
            </span>
          ) : (
            <span
              aria-hidden={true}
              className="hidden h-7 w-52 rounded-md border border-white/10 bg-[#141414] sm:inline-flex"
            />
          )}

          <ThemeToggle className="h-9 w-9 rounded-md border-white/12 bg-[#141414] text-white hover:border-white/40 hover:bg-[#1C1C1C] hover:text-white dark:border-white/12 dark:bg-[#141414] dark:text-white dark:hover:border-white/40" />

          {notificationsHref ? (
            <Link
              href={notificationsHref}
              aria-label={
                unreadNotificationsCount > 0
                  ? `Thông báo, ${unreadNotificationsCount} chưa đọc`
                  : "Thông báo"
              }
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/12 bg-[#141414] text-white hover:border-white/40 hover:bg-[#1C1C1C]"
            >
              <Bell className="h-4 w-4" aria-hidden={true} />
              {unreadNotificationsCount > 0 ? (
                <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                  {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                </span>
              ) : null}
            </Link>
          ) : null}

          {userName ? (
            <span className="hidden max-w-[160px] truncate text-xs font-semibold text-white sm:inline">
              {userName}
            </span>
          ) : null}

          {headerActions}
        </div>
      </div>
    </header>
  );
}
