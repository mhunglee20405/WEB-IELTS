"use client";

import { usePortalSearch } from "./use-portal-search";

import Link from "next/link";
import {
  ArrowRight,
  Compass,
  Eye,
  Moon,
  PanelLeft,
  Search,
  Sun,
  X,
} from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { useTheme, type ResolvedTheme } from "@/components/theme/theme-provider";
import {
  isTopOpenDialog,
  pushOpenDialog,
  removeOpenDialog,
} from "@/components/ui/modal-dialog";
import type { NavItem } from "./sidebar";
import { cn } from "@/lib/utils/cn";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: readonly NavItem[];
  pathname: string;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

interface PaletteEntry {
  id: string;
  label: string;
  group: string;
  href?: string;
  onSelect?: () => void;
  isActive?: boolean;
  themeIcon?: ResolvedTheme;
  kind: "route" | "action";
}

export function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function CommandPalette({
  open,
  onClose,
  navItems,
  pathname,
  sidebarCollapsed = false,
  onToggleSidebar,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [prevOpen, setPrevOpen] = useState(open);
  const { resolvedTheme, setTheme } = useTheme();

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      dialog.returnValue = "";
      if (!dialog.open) {
        dialog.showModal();
      }
      pushOpenDialog(dialog);
      const focusTimer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => {
        window.clearTimeout(focusTimer);
        removeOpenDialog(dialog);
      };
    }

    removeOpenDialog(dialog);
    if (dialog.open) {
      dialog.close("programmatic");
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      const dialog = dialogRef.current;
      if (!dialog || !dialog.open || !isTopOpenDialog(dialog)) {
        return;
      }
      event.preventDefault();
      removeOpenDialog(dialog);
      onClose();
    };
    window.addEventListener("keydown", handleWindowKeyDown);
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  }, [open, onClose]);

  const matches = usePortalSearch(pathname, open && query.trim().length >= 2);
  const entries = useMemo<PaletteEntry[]>(() => {
    const cleanPath = pathname.replace(/\/+$/, "") || "/";
    const routeEntries: PaletteEntry[] = [...navItems, ...matches].map((item) => {
      const cleanHref = item.href.replace(/\/+$/, "") || "/";
      const isActive =
        cleanPath === cleanHref ||
        (cleanHref !== "/" && cleanPath.startsWith(`${cleanHref}/`));
      return {
        id: `route:${item.href}`,
        label: item.label,
        group: item.group ?? "Điều hướng trang",
        href: item.href,
        isActive,
        kind: "route",
      };
    });

    const themeActions: ReadonlyArray<{ value: ResolvedTheme; label: string }> = [
      { value: "light", label: "Chuyển sang giao diện Sáng" },
      { value: "dark", label: "Chuyển sang giao diện Tối" },
      { value: "eye", label: "Chuyển sang giao diện Bảo vệ mắt" },
    ];

    const actionEntries: PaletteEntry[] = themeActions.map((option) => ({
      id: `action:theme:${option.value}`,
      label: option.label,
      group: "Thao tác nhanh",
      isActive: resolvedTheme === option.value,
      themeIcon: option.value,
      kind: "action",
      onSelect: () => {
        setTheme(option.value);
        onClose();
      },
    }));

    if (onToggleSidebar) {
      actionEntries.push({
        id: "action:sidebar",
        label: sidebarCollapsed
          ? "Mở rộng thanh điều hướng bên (Ctrl+B)"
          : "Thu gọn thanh điều hướng bên (Ctrl+B)",
        group: "Thao tác nhanh",
        kind: "action",
        onSelect: () => {
          onToggleSidebar();
          onClose();
        },
      });
    }

    const q = normalizeSearchText(query);
    if (!q) {
      return [...routeEntries, ...actionEntries];
    }

    return [...routeEntries, ...actionEntries].filter((entry) => {
      const target = normalizeSearchText(`${entry.label} ${entry.group} ${entry.href ?? ""}`);
      return target.includes(q);
    });
  }, [matches, navItems, pathname, query, resolvedTheme, sidebarCollapsed, setTheme, onToggleSidebar, onClose]);

  const clampedIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : 0;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (entries.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (clampedIndex + 1) % entries.length;
      setActiveIndex(next);
      itemRefs.current[next]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = (clampedIndex - 1 + entries.length) % entries.length;
      setActiveIndex(prev);
      itemRefs.current[prev]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      const current = entries[clampedIndex];
      if (!current) return;
      event.preventDefault();
      if (current.onSelect) {
        current.onSelect();
      } else {
        itemRefs.current[clampedIndex]?.click();
      }
    }
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        const dialog = dialogRef.current;
        const reason = dialog?.returnValue ?? "";
        if (dialog) {
          removeOpenDialog(dialog);
          dialog.returnValue = "";
        }
        if (reason !== "programmatic") {
          onClose();
        }
      }}
      onClick={handleBackdropClick}
      className="lms-dialog max-w-lg overflow-hidden rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0 text-[var(--text-primary)] shadow-2xl"
    >
      {open ? (
        <div onKeyDown={handleKeyDown} className="flex max-h-[75dvh] flex-col">
          <h2 id={titleId} className="sr-only">
            Bảng điều hướng nhanh
          </h2>

          <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
            <Search className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              placeholder="Tìm trang hoặc thao tác nhanh (hỗ trợ tiếng Việt không dấu)..."
              aria-label="Nhập tên trang hoặc lệnh cần mở nhanh"
              className="w-full border-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng bảng tìm nhanh"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-none text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="lms-scroll-pane flex-1 overflow-y-auto p-2">
            {entries.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                Không tìm thấy mục nào khớp với &ldquo;{query}&rdquo;.
              </div>
            ) : (
              <ul className="space-y-0.5">
                {entries.map((entry, idx) => {
                  const isHighlighted = idx === clampedIndex;
                  const prevGroup = idx > 0 ? entries[idx - 1]?.group : undefined;
                  const showGroup = entry.group !== prevGroup;

                  return (
                    <li key={entry.id}>
                      {showGroup ? (
                        <div className="px-2.5 pt-2 pb-1 text-xs font-medium text-[var(--text-muted)] select-none">
                          {entry.group}
                        </div>
                      ) : null}

                      {entry.href ? (
                        <Link
                          href={entry.href}
                          ref={(el) => {
                            itemRefs.current[idx] = el;
                          }}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={onClose}
                          className={cn(
                            "flex items-center justify-between gap-3 rounded-none px-3 py-2 text-sm font-medium no-underline transition-colors",
                            isHighlighted
                              ? "bg-[var(--brand-primary)] text-white"
                              : "text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                          )}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <Compass
                              className="h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="truncate">{entry.label}</span>
                            {entry.isActive ? (
                              <span className="rounded-none border border-current px-1.5 py-0.5 text-[11px] font-medium">
                                Hiện tại
                              </span>
                            ) : null}
                          </span>
                          <ArrowRight
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 transition-transform",
                              isHighlighted && "translate-x-1",
                            )}
                            aria-hidden="true"
                          />
                        </Link>
                      ) : (
                        <button
                          type="button"
                          ref={(el) => {
                            itemRefs.current[idx] = el;
                          }}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => entry.onSelect?.()}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-none px-3 py-2 text-left text-sm font-medium transition-colors",
                            isHighlighted
                              ? "bg-[var(--brand-primary)] text-white"
                              : "text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                          )}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            {entry.themeIcon === "light" ? (
                              <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : entry.themeIcon === "dark" ? (
                              <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : entry.themeIcon === "eye" ? (
                              <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : (
                              <PanelLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate">{entry.label}</span>
                            {entry.isActive ? (
                              <span className="rounded-none border border-current px-1.5 py-0.5 text-[11px] font-medium">
                                Hiện tại
                              </span>
                            ) : null}
                          </span>
                          <ArrowRight
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 transition-transform",
                              isHighlighted && "translate-x-1",
                            )}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--surface-page)] px-4 py-2 text-xs text-[var(--text-muted)]">
            <span>↑↓ Di chuyển • Enter Mở nhanh • Esc Đóng</span>
            <span className="font-mono font-semibold">Ctrl+K</span>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
