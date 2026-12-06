"use client";

import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils/cn";

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  ariaLabel: string;
  items: readonly TabItem<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  idPrefix?: string;
  /** Set false when tabs act solely as filter controls without matching TabPanel nodes. */
  hasPanels?: boolean;
  className?: string;
}

export function getTabIds(idPrefix: string, value: string): {
  tabId: string;
  panelId: string;
} {
  return {
    tabId: `${idPrefix}-tab-${value}`,
    panelId: `${idPrefix}-panel-${value}`,
  };
}

interface TabRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Accessible horizontal tablist with FLIP GPU-composited sliding indicator
 * (`design-taste-frontend` `motion.md`, 240ms cubic-bezier(.65,0,.35,1)):
 * - Single non-wrapping scrollable strip (`overflow-x: auto`, never wraps rows).
 * - Roving `tabIndex` + ArrowLeft/ArrowRight/Home/End keyboard activation.
 * - Falls back cleanly to pure CSS indicator when layout rects are unavailable (SSR/JSDOM).
 */
export function Tabs<T extends string = string>({
  ariaLabel,
  items,
  value,
  onChange,
  idPrefix,
  hasPanels = true,
  className,
}: TabsProps<T>) {
  const autoId = useId();
  const resolvedPrefix = idPrefix ?? autoId;
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const prevRectRef = useRef<TabRect | null>(null);

  useEffect(() => {
    const tablist = tablistRef.current;
    const indicator = indicatorRef.current;
    const activeBtn = tabRefs.current[value] ?? null;
    if (!tablist || !indicator || !activeBtn) return;

    const positionIndicator = (animateFromPrevious: boolean) => {
      const w = activeBtn.offsetWidth;
      const h = activeBtn.offsetHeight;
      if (w <= 0 || h <= 0) {
        tablist.classList.remove("m-has-ind");
        return;
      }

      const nextRect: TabRect = {
        x: activeBtn.offsetLeft,
        y: activeBtn.offsetTop,
        w,
        h,
      };
      tablist.classList.add("m-has-ind");

      const reducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const prevRect = prevRectRef.current;
      indicator.style.setProperty("--w", `${nextRect.w}px`);
      indicator.style.setProperty("--h", `${nextRect.h}px`);

      if (animateFromPrevious && prevRect && !reducedMotion) {
        indicator.classList.add("is-jump");
        indicator.style.setProperty("--x", `${prevRect.x}px`);
        indicator.style.setProperty("--y", `${prevRect.y}px`);
        indicator.style.setProperty("--sx", String(prevRect.w / nextRect.w));
        indicator.style.setProperty("--sy", String(prevRect.h / nextRect.h));
        void indicator.offsetWidth;
        const rafId = window.requestAnimationFrame(() => {
          indicator.classList.remove("is-jump");
          indicator.style.setProperty("--x", `${nextRect.x}px`);
          indicator.style.setProperty("--y", `${nextRect.y}px`);
          indicator.style.setProperty("--sx", "1");
          indicator.style.setProperty("--sy", "1");
        });
        prevRectRef.current = nextRect;
        return () => window.cancelAnimationFrame(rafId);
      } else {
        indicator.classList.add("is-jump");
        indicator.style.setProperty("--x", `${nextRect.x}px`);
        indicator.style.setProperty("--y", `${nextRect.y}px`);
        indicator.style.setProperty("--sx", "1");
        indicator.style.setProperty("--sy", "1");
      }

      prevRectRef.current = nextRect;
      return undefined;
    };

    const cleanupRaf = positionIndicator(true);

    if (typeof ResizeObserver === "undefined") {
      return cleanupRaf;
    }
    const observer = new ResizeObserver(() => {
      positionIndicator(false);
    });
    observer.observe(tablist);
    observer.observe(activeBtn);
    return () => {
      cleanupRaf?.();
      observer.disconnect();
    };
  }, [value, items]);

  const scrollButtonIntoView = (button: HTMLButtonElement | null) => {
    if (!button || typeof button.scrollIntoView !== "function") {
      return;
    }
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    button.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "nearest",
      inline: "nearest",
    });
  };

  const activateTab = (item: TabItem<T>, focusElement: boolean) => {
    if (item.disabled) return;
    onChange(item.id);
    const targetButton = tabRefs.current[item.id] ?? null;
    if (focusElement && targetButton) {
      targetButton.focus();
    }
    scrollButtonIntoView(targetButton);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    const enabledItems = items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !item.disabled);
    if (enabledItems.length === 0) return;

    const currentEnabledPos = enabledItems.findIndex(({ idx }) => idx === currentIndex);
    if (currentEnabledPos === -1) return;

    let nextEntry: { item: TabItem<T>; idx: number } | undefined;
    if (event.key === "ArrowRight") {
      nextEntry = enabledItems[(currentEnabledPos + 1) % enabledItems.length];
    } else if (event.key === "ArrowLeft") {
      nextEntry =
        enabledItems[(currentEnabledPos - 1 + enabledItems.length) % enabledItems.length];
    } else if (event.key === "Home") {
      nextEntry = enabledItems[0];
    } else if (event.key === "End") {
      nextEntry = enabledItems[enabledItems.length - 1];
    }

    if (nextEntry) {
      event.preventDefault();
      activateTab(nextEntry.item, true);
    }
  };

  return (
    <div
      ref={tablistRef}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      className={cn("lms-tablist", className)}
    >
      <span ref={indicatorRef} aria-hidden="true" className="m-tab-ind" />
      {items.map((item, idx) => {
        const isSelected = item.id === value;
        const { tabId, panelId } = getTabIds(resolvedPrefix, item.id);
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[item.id] = el;
            }}
            id={tabId}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={hasPanels && isSelected ? panelId : undefined}
            tabIndex={isSelected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => activateTab(item, false)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className="lms-tab"
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span
                className={cn(
                  "rounded-[2px] px-1.5 py-0.5 text-xs font-medium tabular-nums",
                  isSelected
                    ? "bg-white/20 text-current"
                    : "bg-[#E2E0E8] text-[#47454F] dark:bg-[#2B2936] dark:text-[#C9C7D1]",
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps {
  idPrefix: string;
  value: string;
  activeValue: string;
  children: ReactNode;
  className?: string;
}

export function TabPanel({
  idPrefix,
  value,
  activeValue,
  children,
  className,
}: TabPanelProps) {
  if (value !== activeValue) {
    return null;
  }

  const { tabId, panelId } = getTabIds(idPrefix, value);

  return (
    <div
      id={panelId}
      role="tabpanel"
      aria-labelledby={tabId}
      tabIndex={0}
      className={cn(
        "lms-tabpanel-enter rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5538EE] dark:focus-visible:outline-[#A998FF]",
        className,
      )}
    >
      {children}
    </div>
  );
}
