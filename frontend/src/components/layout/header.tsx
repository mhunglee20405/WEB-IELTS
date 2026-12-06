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
import { RiseLogo } from "@/components/ui/rise-logo";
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
 * RISE IELTS Brand Identity 2.0 Stationary Header.
 * Follows LMS ratio (Sáng 85 · Đen 10 · Iris 5): clean White surface on Light mode
 * (#17161C on Dark) with crisp #E2E0E8 divider and pure Ink left brand rail.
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
        "sticky top-0 z-20 h-14 w-full shrink-0 border-b border-[#E2E0E8] bg-white text-black dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border border-[#C9C7D1] bg-white text-black hover:border-black hover:bg-[#ECE9FD] lg:hidden dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white dark:hover:border-[#A998FF]"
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
              className="hidden h-9 w-9 items-center justify-center rounded-[2px] border border-[#C9C7D1] bg-white text-[#47454F] hover:border-black hover:bg-[#ECE9FD] hover:text-black lg:inline-flex dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-[#C9C7D1] dark:hover:border-[#A998FF] dark:hover:text-white"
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
            aria-label={brandLabel}
            className="flex items-center gap-2.5 text-black no-underline dark:text-white"
          >
            <RiseLogo size="sm" tone="auto" />
            {brandLabel !== "RISE IELTS" ? (
              <span className="hidden text-xs font-medium text-[#47454F] xl:inline dark:text-[#C9C7D1]">
                {brandLabel}
              </span>
            ) : null}
          </Link>

          {roleLabel ? (
            <span className="hidden rounded-[2px] bg-[#ECE9FD] px-2.5 py-0.5 text-xs font-medium text-[#3A22C4] sm:inline-flex dark:bg-[#5538EE]/25 dark:text-[#A998FF]">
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
              className="hidden h-9 items-center gap-2 rounded-[2px] border border-[#C9C7D1] bg-[#F5F5F5] px-2.5 text-xs font-medium text-[#47454F] hover:border-[#5538EE] hover:bg-[#ECE9FD] hover:text-black md:inline-flex dark:border-[#3E3B4D] dark:bg-[#22202B] dark:text-[#C9C7D1] dark:hover:border-[#A998FF] dark:hover:text-white"
            >
              <Search className="h-3.5 w-3.5" aria-hidden={true} />
              <span className="hidden xl:inline">Tìm nhanh</span>
              <kbd className="rounded-[2px] border border-[#C9C7D1] bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#47454F] dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-[#C9C7D1]">
                Ctrl K
              </kbd>
            </button>
          ) : null}

          {formattedClock ? (
            <span
              data-testid="vn-live-clock"
              aria-label={`Giờ Việt Nam: ${formattedClock}`}
              className="hidden items-center gap-1.5 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-2.5 py-1.5 text-xs font-medium text-[#47454F] tabular-nums sm:inline-flex dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]"
            >
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#66636F] dark:text-[#A5A2B2]" aria-hidden={true} />
              <span>{formattedClock}</span>
            </span>
          ) : (
            <span
              aria-hidden={true}
              className="hidden h-7 w-52 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] sm:inline-flex dark:border-[#2B2936] dark:bg-[#22202B]"
            />
          )}

          <ThemeToggle />

          {notificationsHref ? (
            <Link
              href={notificationsHref}
              aria-label={
                unreadNotificationsCount > 0
                  ? `Thông báo, ${unreadNotificationsCount} chưa đọc`
                  : "Thông báo"
              }
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-[2px] border border-[#C9C7D1] bg-white text-[#47454F] hover:border-black hover:bg-[#ECE9FD] hover:text-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-[#C9C7D1] dark:hover:border-[#A998FF] dark:hover:text-white"
            >
              <Bell className="h-4 w-4" aria-hidden={true} />
              {unreadNotificationsCount > 0 ? (
                <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[#B3261E] px-1 text-[10px] font-semibold text-white">
                  {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                </span>
              ) : null}
            </Link>
          ) : null}

          {userName ? (
            <span className="hidden max-w-[160px] truncate text-xs font-medium text-black sm:inline dark:text-white">
              {userName}
            </span>
          ) : null}

          {headerActions}
        </div>
      </div>
    </header>
  );
}
