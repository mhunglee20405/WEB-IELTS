"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { RiseLogo } from "@/components/ui/rise-logo";
import { cn } from "@/lib/utils/cn";

export interface NavItem {
  href: string;
  label: string;
  icon?: ReactNode;
  group?: string;
}

export function getInitialsMonogram(fullName?: string | null): string {
  const cleaned = (fullName ?? "").trim();
  if (!cleaned) return "RI";
  const normalizeChar = (ch: string) =>
    ch
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "D")
      .toUpperCase();

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return Array.from(parts[0]!.slice(0, 2)).map(normalizeChar).join("");
  }
  const secondLast = parts[parts.length - 2] ?? "";
  const last = parts[parts.length - 1] ?? "";
  return `${normalizeChar(secondLast.charAt(0))}${normalizeChar(last.charAt(0))}`;
}

export interface SidebarNavProps {
  navItems: readonly NavItem[];
  pathname: string;
  collapsed?: boolean;
  onNavigate?: () => void;
  className?: string;
}

/**
 * RISE IELTS 4.0 Theme-Aware Sidebar Navigation (`var(--sidebar-bg)`).
 * Active item uses solid Brand Primary (`var(--brand-primary)`) with 8px bottom-right chamfer.
 * Active and inactive links maintain identical font-weight and dimensions for zero layout shift.
 */
export function SidebarNav({
  navItems,
  pathname,
  collapsed = false,
  onNavigate,
  className,
}: SidebarNavProps) {
  const cleanPath = pathname.replace(/\/+$/, "") || "/";
  const listRef = useRef<HTMLUListElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const prevTopRef = useRef<{ top: number; height: number; left: number; width: number } | null>(null);

  const activeHref =
    navItems.find((item) => {
      const cleanHref = item.href.replace(/\/+$/, "") || "/";
      return cleanPath === cleanHref || (cleanHref !== "/" && cleanPath.startsWith(`${cleanHref}/`));
    })?.href ?? null;

  useEffect(() => {
    const list = listRef.current;
    const indicator = indicatorRef.current;
    const activeEl = activeHref ? linkRefs.current[activeHref] ?? null : null;
    if (!list || !indicator || !activeEl) {
      list?.classList.remove("rise-nav-has-ind");
      return;
    }

    const place = (animate: boolean) => {
      const w = activeEl.offsetWidth;
      const h = activeEl.offsetHeight;
      if (w <= 0 || h <= 0) {
        list.classList.remove("rise-nav-has-ind");
        return undefined;
      }

      const listRect = list.getBoundingClientRect();
      const itemRect = activeEl.getBoundingClientRect();
      const next = {
        top: itemRect.top - listRect.top + list.scrollTop,
        left: itemRect.left - listRect.left,
        width: w,
        height: h,
      };
      list.classList.add("rise-nav-has-ind");

      const reducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const prev = prevTopRef.current;
      indicator.style.setProperty("--nav-w", `${next.width}px`);
      indicator.style.setProperty("--nav-h", `${next.height}px`);
      indicator.style.setProperty("--nav-x", `${next.left}px`);

      if (animate && prev && !reducedMotion) {
        indicator.classList.add("is-jump");
        indicator.style.setProperty("--nav-y", `${prev.top}px`);
        void indicator.offsetWidth;
        const rafId = window.requestAnimationFrame(() => {
          indicator.classList.remove("is-jump");
          indicator.style.setProperty("--nav-y", `${next.top}px`);
        });
        prevTopRef.current = next;
        return () => window.cancelAnimationFrame(rafId);
      }

      indicator.classList.add("is-jump");
      indicator.style.setProperty("--nav-y", `${next.top}px`);
      prevTopRef.current = next;
      return undefined;
    };

    const cleanupRaf = place(true);
    if (typeof ResizeObserver === "undefined") {
      return cleanupRaf;
    }
    const observer = new ResizeObserver(() => {
      place(false);
    });
    observer.observe(list);
    observer.observe(activeEl);
    return () => {
      cleanupRaf?.();
      observer.disconnect();
    };
  }, [activeHref, collapsed, navItems]);

  return (
    <ul
      ref={listRef}
      className={cn("rise-sidebar-nav relative space-y-1", collapsed ? "p-2" : "p-3", className)}
    >
      <span
        ref={indicatorRef}
        aria-hidden="true"
        className="rise-sidebar-ind rise-chamfer-8"
      />
      {navItems.map((item, idx) => {
        const isActive = item.href === activeHref;
        const prevGroup = idx > 0 ? navItems[idx - 1]?.group : undefined;
        const showGroupBoundary = Boolean(item.group && item.group !== prevGroup);

        return (
          <li key={item.href} className="relative z-[1]">
            {showGroupBoundary ? (
              collapsed ? (
                idx > 0 ? (
                  <div
                    aria-hidden="true"
                    className="mx-2 my-2 border-t border-white/10"
                  />
                ) : null
              ) : (
                <div
                  aria-hidden="true"
                  className={cn(
                    "overflow-hidden px-3 pb-1.5 text-xs font-medium whitespace-nowrap text-[#A5A2B2] select-none",
                    idx > 0
                      ? "mt-3.5 border-t border-white/10 pt-3"
                      : "pt-1",
                  )}
                >
                  {item.group}
                </div>
              )
            ) : null}
            <Link
              ref={(el) => {
                linkRefs.current[item.href] = el;
              }}
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? "page" : undefined}
              aria-label={collapsed ? item.label : undefined}
              title={collapsed ? item.label : undefined}
              className={cn(
                "rise-sidebar-link group flex min-h-[44px] lg:min-h-[40px] items-center py-2 text-sm font-medium no-underline select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A998FF]",
                collapsed ? "justify-center px-0" : "gap-2.5 px-3",
                isActive
                  ? "rise-sidebar-link--active rise-chamfer-8 bg-[var(--brand-primary)] text-white"
                  : "text-[#C9C7D1] hover:bg-white/10 hover:text-white",
              )}
            >
              {item.icon ? (
                <span
                  className={cn(
                    "shrink-0 transition-transform duration-200",
                    !collapsed && "group-hover:translate-x-1",
                    isActive ? "text-white" : "text-[#A5A2B2] group-hover:text-white",
                  )}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
              ) : null}
              <span
                className={cn(
                  "min-w-0 flex-1 truncate transition-transform duration-200",
                  !collapsed && !isActive && "group-hover:translate-x-0.5",
                  collapsed && "sr-only",
                )}
              >
                {item.label}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export interface SidebarProps {
  brandLabel?: string;
  navItems: readonly NavItem[];
  pathname: string;
  userName?: string;
  roleLabel?: string;
  profileHref?: string;
  footerActions?: ReactNode;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  className?: string;
}

export function Sidebar({
  brandLabel = "RISE IELTS",
  navItems,
  pathname,
  userName,
  roleLabel,
  profileHref,
  footerActions,
  collapsed = false,
  onToggleCollapse,
  className,
}: SidebarProps) {
  const monogram = getInitialsMonogram(userName);

  const identityContent = (
    <div className={cn("flex min-w-0 items-center", collapsed ? "justify-center" : "gap-2.5")}>
      <span
        data-testid="sidebar-user-monogram"
        aria-hidden="true"
        className="rise-chamfer-8 inline-flex h-9 w-9 shrink-0 items-center justify-center bg-[var(--brand-primary)] text-xs font-semibold tracking-wide text-white"
      >
        {monogram}
      </span>
      {!collapsed ? (
        <div className="min-w-0 flex-1">
          {userName ? (
            <p className="truncate text-sm font-medium text-white">{userName}</p>
          ) : null}
          {roleLabel ? (
            <p className="truncate text-xs text-[#A5A2B2]">{roleLabel}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "group/sidebar hidden h-full shrink-0 flex-col overflow-x-hidden border-r border-white/10 bg-[var(--sidebar-bg)] text-white transition-[width,min-width,max-width] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none lg:flex",
        collapsed
          ? "w-16 min-w-[4rem] max-w-[4rem]"
          : "w-[232px] min-w-[232px] max-w-[232px]",
        className,
      )}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-white/10",
          collapsed ? "justify-center px-2" : "px-5",
        )}
      >
        <Link
          href="/"
          aria-label={brandLabel}
          className="inline-flex min-w-0 items-center gap-2 text-white no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A998FF]"
        >
          {collapsed ? (
            <span className="rise-chamfer-8 inline-flex h-8 w-8 items-center justify-center bg-white text-sm font-bold text-black">
              R
            </span>
          ) : (
            <RiseLogo size="sm" tone="light" />
          )}
          <span className="sr-only">{brandLabel}</span>
        </Link>
      </div>

      <nav aria-label="Điều hướng chính" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <SidebarNav navItems={navItems} pathname={pathname} collapsed={collapsed} />
      </nav>

      {userName || roleLabel || footerActions ? (
        <div
          className={cn(
            "shrink-0 border-t border-white/10",
            collapsed ? "flex flex-col items-center gap-2 p-2" : "space-y-2 px-4 py-3",
          )}
        >
          {userName || roleLabel ? (
            profileHref ? (
              <Link
                href={profileHref}
                title={collapsed ? userName ?? roleLabel : "Xem hồ sơ cá nhân"}
                className="block rounded-none no-underline hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A998FF]"
              >
                {identityContent}
              </Link>
            ) : (
              identityContent
            )
          ) : null}

          {footerActions ? (
            <div className={cn(collapsed ? "flex justify-center" : "w-full")}>{footerActions}</div>
          ) : null}
        </div>
      ) : null}

      {onToggleCollapse ? (
        <div className="shrink-0 border-t border-white/10 p-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Mở rộng thanh menu bên" : "Thu gọn thanh menu bên"}
            title={
              collapsed
                ? "Mở rộng menu bên (Ctrl+B)"
                : "Thu gọn menu bên (Ctrl+B)"
            }
            className={cn(
              "flex h-9 w-full items-center rounded-none border border-transparent text-xs font-medium text-[#C9C7D1] hover:border-white/20 hover:bg-white/10 hover:text-white",
              collapsed ? "justify-center px-0" : "justify-between px-2.5",
            )}
          >
            {!collapsed ? <span className="truncate">Thu gọn</span> : null}
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>
      ) : null}
    </aside>
  );
}
