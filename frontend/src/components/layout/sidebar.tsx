"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface NavItem {
  href: string;
  label: string;
  icon?: ReactNode;
  group?: string;
}

export interface SidebarNavProps {
  navItems: readonly NavItem[];
  pathname: string;
  collapsed?: boolean;
  onNavigate?: () => void;
  className?: string;
}

/**
 * RISE IELTS Soft-Black (#0A0A0A) Sidebar Navigation with #CCFF00 Volt Active Indicator.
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

  return (
    <ul className={cn("space-y-0.5", collapsed ? "p-2" : "p-3", className)}>
      {navItems.map((item, idx) => {
        const cleanHref = item.href.replace(/\/+$/, "") || "/";
        const isActive =
          cleanPath === cleanHref ||
          (cleanHref !== "/" && cleanPath.startsWith(`${cleanHref}/`));
        const prevGroup = idx > 0 ? navItems[idx - 1]?.group : undefined;
        const showGroupBoundary = Boolean(item.group && item.group !== prevGroup);

        return (
          <li key={item.href}>
            {showGroupBoundary ? (
              collapsed ? (
                idx > 0 ? (
                  <div
                    aria-hidden="true"
                    className="mx-2 my-2 border-t border-white/12"
                  />
                ) : null
              ) : (
                <div
                  aria-hidden="true"
                  className={cn(
                    "overflow-hidden px-2.5 pb-1.5 text-[11px] font-semibold tracking-[0.15em] whitespace-nowrap text-[#A3A3A3] uppercase select-none",
                    idx > 0
                      ? "mt-3.5 border-t border-white/12 pt-3"
                      : "pt-1",
                  )}
                >
                  {item.group}
                </div>
              )
            ) : null}
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? "page" : undefined}
              aria-label={collapsed ? item.label : undefined}
              title={collapsed ? item.label : undefined}
              className={cn(
                "group flex min-h-[44px] lg:min-h-[38px] items-center rounded-md py-2 lg:py-1.5 text-[13px] font-medium no-underline select-none",
                collapsed ? "justify-center px-0" : "gap-2.5 px-2.5",
                isActive
                  ? "bg-[#141414] text-white shadow-[inset_3px_0_0_0_#CCFF00]"
                  : "text-[#A3A3A3] hover:bg-[#141414] hover:text-white",
              )}
            >
              {item.icon ? (
                <span
                  className={cn(
                    "shrink-0 transition-transform duration-150",
                    !collapsed && "group-hover:translate-x-0.5",
                    isActive ? "text-[#CCFF00]" : "text-[#A3A3A3] group-hover:text-white",
                  )}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
              ) : null}
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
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
  navItems: readonly NavItem[];
  pathname: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  className?: string;
}

export function Sidebar({
  navItems,
  pathname,
  collapsed = false,
  onToggleCollapse,
  className,
}: SidebarProps) {
  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "hidden h-full shrink-0 flex-col overflow-x-hidden border-r border-white/12 bg-[#0A0A0A] text-white transition-[width,min-width,max-width] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none lg:flex",
        collapsed
          ? "w-16 min-w-[4rem] max-w-[4rem]"
          : "w-56 min-w-[14rem] max-w-[14rem]",
        className,
      )}
    >
      <nav aria-label="Điều hướng chính" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <SidebarNav navItems={navItems} pathname={pathname} collapsed={collapsed} />
      </nav>

      {onToggleCollapse ? (
        <div className="shrink-0 border-t border-white/12 p-2">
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
              "flex h-9 w-full items-center rounded-md border border-transparent text-xs font-semibold tracking-wider text-[#A3A3A3] uppercase hover:border-white/12 hover:bg-[#141414] hover:text-white",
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
