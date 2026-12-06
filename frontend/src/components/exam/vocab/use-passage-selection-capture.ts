"use client";

import {
  createElement,
  useCallback,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { BookmarkPlus } from "lucide-react";
import { extractContextSentence } from "@/lib/exam/vocab-context";

export interface SelectedVocabCandidate {
  word: string;
  contextSentence: string;
  rect: { top: number; left: number };
}

/**
 * Shared selection detector for Reading passages. When enabled, captures non-empty
 * text selections inside `containerRef`, computes exact sentence context, and exposes
 * coordinates for rendering a floating "Lưu vào sổ từ" popover.
 */
export function usePassageSelectionCapture(
  containerRef: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const [candidate, setCandidate] = useState<SelectedVocabCandidate | null>(null);

  const captureSelection = useCallback(() => {
    if (!enabled || typeof window === "undefined") {
      setCandidate(null);
      return;
    }

    const container = containerRef.current;
    const selection = window.getSelection();
    if (!container || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
      setCandidate(null);
      return;
    }

    const rawText = selection.toString().replace(/\s+/g, " ").trim();
    if (!rawText || rawText.length > 140) {
      setCandidate(null);
      return;
    }

    const range = selection.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      setCandidate(null);
      return;
    }

    const startNode =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : (range.startContainer as HTMLElement | null);
    const blockEl = startNode?.closest("p, li, td, blockquote, div") ?? container;
    const blockText = blockEl.textContent ?? "";

    let offsetStart = 0;
    try {
      const prefixRange = document.createRange();
      prefixRange.setStart(blockEl, 0);
      prefixRange.setEnd(range.startContainer, range.startOffset);
      offsetStart = prefixRange.toString().length;
    } catch {
      offsetStart = Math.max(0, blockText.toLowerCase().indexOf(rawText.toLowerCase()));
    }

    const contextSentence = extractContextSentence(blockText, rawText, offsetStart);
    const rect =
      typeof range.getBoundingClientRect === "function"
        ? range.getBoundingClientRect()
        : blockEl.getBoundingClientRect();
    const centerLeft = Math.min(
      Math.max(96, rect.left + rect.width / 2),
      window.innerWidth - 110,
    );
    const topPos = Math.max(12, rect.top - 46);

    setCandidate({
      word: rawText,
      contextSentence,
      rect: { top: topPos, left: centerLeft },
    });
  }, [containerRef, enabled]);

  const clearCandidate = useCallback(() => {
    setCandidate(null);
  }, []);

  useEffect(() => {
    if (!candidate || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    const handleScroll = () => {
      setCandidate(null);
    };

    const handlePointerOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        target instanceof Element &&
        target.closest('[data-testid="vocab-selection-popover"]')
      ) {
        return;
      }
      if (containerRef.current?.contains(target)) {
        return;
      }
      setCandidate(null);
    };

    window.addEventListener("scroll", handleScroll, true);
    document.addEventListener("mousedown", handlePointerOutside);
    document.addEventListener("touchstart", handlePointerOutside);
    return () => {
      window.removeEventListener("scroll", handleScroll, true);
      document.removeEventListener("mousedown", handlePointerOutside);
      document.removeEventListener("touchstart", handlePointerOutside);
    };
  }, [candidate, containerRef]);

  return {
    candidate,
    captureSelection,
    clearCandidate,
  };
}

export interface VocabSelectionPopoverProps {
  candidate: SelectedVocabCandidate | null;
  hidden?: boolean;
  onQuickSave: () => void;
}

/**
 * Floating "Lưu vào sổ từ" action pill positioned directly above the selected passage text.
 */
export function VocabSelectionPopover({
  candidate,
  hidden = false,
  onQuickSave,
}: VocabSelectionPopoverProps) {
  if (!candidate || hidden || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    createElement(
      "div",
      {
        "data-testid": "vocab-selection-popover",
        style: {
          top: `${candidate.rect.top}px`,
          left: `${candidate.rect.left}px`,
          transform: "translateX(-50%)",
        },
        className:
          "fixed z-[90] flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 p-1 text-white shadow-xl",
      },
      createElement(
        "button",
        {
          type: "button",
          onMouseDown: (e: ReactMouseEvent<HTMLButtonElement>) => e.preventDefault(),
          onClick: onQuickSave,
          className:
            "inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-indigo-500",
        },
        createElement(BookmarkPlus, { className: "h-3.5 w-3.5" }),
        "Lưu vào sổ từ",
      ),
    ),
    document.body,
  );
}
