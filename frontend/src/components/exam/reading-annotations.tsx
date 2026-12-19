"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  BookmarkPlus,
  Check,
  Highlighter,
  RotateCcw,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { extractContextSentence } from "@/lib/exam/vocab-context";
import { cn } from "@/lib/utils/cn";

export const MAX_MARK_WORD_LENGTH = 160;

export type ReadingAnnotationKind = "highlight" | "note" | "marked";

export interface ReadingAnnotationItem {
  id: string;
  passageId: string;
  kind: ReadingAnnotationKind;
  text: string;
  note?: string;
  createdAt: string;
  startOffset: number;
  endOffset: number;
  isPending?: boolean;
}

export interface ReadingSelectionState {
  text: string;
  contextSentence: string;
  rect: { top: number; left: number };
  startOffset: number;
  endOffset: number;
}

export interface ActiveMarkPopoverState {
  id: string;
  passageId: string;
  kind: ReadingAnnotationKind;
  text: string;
  note: string;
  rect: { top: number; left: number };
  mode: "actions" | "note-editor";
  /** True when Note editor was just opened from selection/highlight and not yet saved (M8 & R10) */
  isDraftNew?: boolean;
  /** Previous kind if opened from an existing highlight/marked span so Cancel restores cleanly */
  previousKind?: ReadingAnnotationKind;
  startOffset?: number;
  endOffset?: number;
  /** Independent overlapping layer IDs at the clicked DOM <mark> */
  overlappingHighlightIds?: string[];
  overlappingNoteId?: string;
  overlappingMarkedId?: string;
}

interface DraftNoteOverlay {
  id: string;
  passageId: string;
  text: string;
  note: string;
  startOffset: number;
  endOffset: number;
}

function getCompositeMarkClassName(
  hasHighlight: boolean,
  hasNote: boolean,
  hasMarked: boolean,
): string {
  if (hasHighlight && hasNote && hasMarked) {
    return "cursor-pointer rounded-xs bg-amber-200/95 px-0.5 font-medium text-indigo-950 border-b-2 border-indigo-600 underline decoration-amber-700 decoration-dashed decoration-2 underline-offset-4 ring-1 ring-inset ring-indigo-500/40 hover:bg-amber-300/95 transition-colors";
  }
  if (hasHighlight && hasNote) {
    return "cursor-pointer rounded-xs bg-amber-200/95 px-0.5 text-slate-950 border-b-2 border-dashed border-amber-700 hover:bg-amber-300/95 transition-colors";
  }
  if (hasHighlight && hasMarked) {
    return "cursor-pointer rounded-xs bg-amber-200/90 px-0.5 font-medium text-indigo-950 border-b-2 border-indigo-600 ring-1 ring-inset ring-indigo-500/35 hover:bg-amber-300/95 transition-colors";
  }
  if (hasNote && hasMarked) {
    return "cursor-pointer rounded-xs bg-indigo-100/95 px-0.5 text-indigo-950 border-b-2 border-indigo-600 underline decoration-amber-600 decoration-dashed decoration-2 underline-offset-4 hover:bg-indigo-200/85 transition-colors";
  }
  if (hasNote) {
    return "cursor-pointer rounded-xs bg-amber-100/85 px-0.5 text-slate-950 border-b-2 border-dashed border-amber-600 hover:bg-amber-200/85 transition-colors";
  }
  if (hasMarked) {
    return "cursor-pointer rounded-xs bg-indigo-100 px-0.5 text-indigo-950 border-b-2 border-indigo-500 hover:bg-indigo-200/80 transition-colors";
  }
  return "cursor-pointer rounded-xs bg-amber-200/85 px-0.5 text-slate-950 hover:bg-amber-300/90 transition-colors";
}

interface ResolvedInterval {
  start: number;
  end: number;
  id: string;
  kind: ReadingAnnotationKind;
  note?: string;
  highlightIds: string[];
  noteId?: string;
  markedId?: string;
  layers: ReadingAnnotationKind[];
  layerSignature: string;
}

function applyMarkAttributes(
  mark: HTMLElement,
  passageId: string,
  interval: ResolvedInterval,
): void {
  const hasHighlight = interval.highlightIds.length > 0;
  const hasNote = Boolean(interval.noteId);
  const hasMarked = Boolean(interval.markedId);

  mark.setAttribute("data-ielts-ann-id", interval.id);
  mark.setAttribute("data-ielts-ann-passage", passageId);
  mark.setAttribute("data-ielts-ann-kind", interval.kind);
  mark.setAttribute("data-ielts-layers", interval.layers.join(","));

  if (hasHighlight) {
    mark.setAttribute("data-ielts-hl", "true");
    mark.setAttribute("data-ielts-hl-ids", interval.highlightIds.join(","));
  } else {
    mark.removeAttribute("data-ielts-hl");
    mark.removeAttribute("data-ielts-hl-ids");
  }

  if (interval.noteId) {
    mark.setAttribute("data-ielts-note-id", interval.noteId);
  } else {
    mark.removeAttribute("data-ielts-note-id");
  }

  if (interval.markedId) {
    mark.setAttribute("data-ielts-marked", "true");
    mark.setAttribute("data-ielts-marked-id", interval.markedId);
  } else {
    mark.removeAttribute("data-ielts-marked");
    mark.removeAttribute("data-ielts-marked-id");
  }

  mark.className = getCompositeMarkClassName(hasHighlight, hasNote, hasMarked);

  const tooltipParts: string[] = [];
  if (hasNote) {
    tooltipParts.push(
      interval.note ? `Ghi chú: ${interval.note}` : "Bấm để xem hoặc sửa ghi chú",
    );
  }
  if (hasMarked) {
    tooltipParts.push("Từ chưa biết đã đánh dấu vào Sổ từ vựng");
  }
  if (hasHighlight && !hasNote && !hasMarked) {
    tooltipParts.push("Bấm để thêm ghi chú hoặc xóa highlight");
  }
  mark.title = tooltipParts.join(" · ");
}

/**
 * L2: Safe attribute matching without relying on CSS.escape.
 */
function findMarksById(container: HTMLElement | null, id: string): HTMLElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>("mark[data-ielts-ann-id]"),
  ).filter(
    (el) =>
      el.getAttribute("data-ielts-ann-id") === id ||
      el.getAttribute("data-ielts-note-id") === id ||
      el.getAttribute("data-ielts-marked-id") === id ||
      (el.getAttribute("data-ielts-hl-ids") ?? "").split(",").includes(id),
  );
}

function resolvePassageScopeElement(
  container: HTMLElement | null,
  targetPassageId: string,
): HTMLElement | null {
  if (!container) return null;
  if (container.getAttribute("data-reading-passage-id") === targetPassageId) {
    return container;
  }
  const passageNodes = Array.from(
    container.querySelectorAll<HTMLElement>("[data-reading-passage-id]"),
  );
  if (passageNodes.length === 0) {
    return container;
  }
  return (
    passageNodes.find(
      (el) => el.getAttribute("data-reading-passage-id") === targetPassageId,
    ) ?? null
  );
}

function unwrapMarkElement(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  while (mark.firstChild) {
    parent.insertBefore(mark.firstChild, mark);
  }
  parent.removeChild(mark);
  parent.normalize();
}

const BLOCK_OR_BREAK_ELEMENT_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "BR",
  "CAPTION",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);

function isIgnoredSelectionNode(node: Node): boolean {
  const el =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
  return Boolean(el?.closest('[data-ielts-ignore-selection="true"]'));
}

function collectScopeTextEntries(scopeEl: HTMLElement | null): {
  entries: Array<{ node: Text; start: number; end: number }>;
  fullText: string;
} {
  if (!scopeEl) return { entries: [], fullText: "" };
  const entries: Array<{ node: Text; start: number; end: number }> = [];
  const walker = document.createTreeWalker(scopeEl, NodeFilter.SHOW_TEXT, null);
  let cursor = 0;
  let fullText = "";
  let curNode = walker.nextNode();
  while (curNode) {
    if (!isIgnoredSelectionNode(curNode)) {
      const text = curNode.textContent ?? "";
      const len = text.length;
      if (len > 0) {
        entries.push({
          node: curNode as Text,
          start: cursor,
          end: cursor + len,
        });
        fullText += text;
        cursor += len;
      }
    }
    curNode = walker.nextNode();
  }
  return { entries, fullText };
}

function computeRangeOffsetsInScope(
  scopeEl: HTMLElement,
  range: Range,
): { startOffset: number; endOffset: number; sliceText: string } | null {
  if (!scopeEl.contains(range.commonAncestorContainer)) {
    return null;
  }

  // FR-H5: Walk both ELEMENT and TEXT nodes so `<br>` and block boundaries (`</p><p>`)
  // insert a single space in `sliceText`, matching Backend `extractVisiblePassageText`!
  const walker = document.createTreeWalker(
    scopeEl,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    null,
  );
  let cursor = 0;
  let fullText = "";
  let firstStart = Number.POSITIVE_INFINITY;
  let lastEnd = -1;
  const displayChunks: string[] = [];
  let sawBreakSinceLastSelected = false;
  let prevSelectedBlock: Element | null = null;

  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as Element).tagName;
      if (displayChunks.length > 0 && BLOCK_OR_BREAK_ELEMENT_TAGS.has(tag)) {
        sawBreakSinceLastSelected = true;
      }
      node = walker.nextNode();
      continue;
    }

    if (isIgnoredSelectionNode(node)) {
      node = walker.nextNode();
      continue;
    }

    const text = node.textContent ?? "";
    const len = text.length;
    if (len > 0 && range.intersectsNode(node)) {
      const localStart = node === range.startContainer ? range.startOffset : 0;
      const localEnd = node === range.endContainer ? range.endOffset : len;
      if (localEnd > localStart) {
        firstStart = Math.min(firstStart, cursor + localStart);
        lastEnd = Math.max(lastEnd, cursor + localEnd);
        const curBlock =
          (node as Text).parentElement?.closest(
            "p,div,li,td,th,tr,blockquote,h1,h2,h3,h4,h5,h6,section,article,pre",
          ) ?? scopeEl;
        if (
          displayChunks.length > 0 &&
          (sawBreakSinceLastSelected ||
            (prevSelectedBlock !== null && prevSelectedBlock !== curBlock))
        ) {
          displayChunks.push(" ");
        }
        displayChunks.push(text.slice(localStart, localEnd));
        sawBreakSinceLastSelected = false;
        prevSelectedBlock = curBlock;
      }
    }
    fullText += text;
    cursor += len;
    node = walker.nextNode();
  }

  if (!Number.isFinite(firstStart) || lastEnd <= firstStart) {
    return null;
  }

  let trimmedStart = firstStart;
  let trimmedEnd = lastEnd;
  while (trimmedStart < trimmedEnd && /\s/.test(fullText[trimmedStart] ?? "")) {
    trimmedStart++;
  }
  while (trimmedEnd > trimmedStart && /\s/.test(fullText[trimmedEnd - 1] ?? "")) {
    trimmedEnd--;
  }

  if (trimmedEnd <= trimmedStart) {
    return null;
  }

  return {
    startOffset: trimmedStart,
    endOffset: trimmedEnd,
    sliceText: displayChunks.join("").replace(/\s+/g, " ").trim(),
  };
}

interface RenderableLayer {
  id: string;
  kind: ReadingAnnotationKind;
  note?: string;
  startOffset: number;
  endOffset: number;
  priority: number;
  order: number;
}

/**
 * R10 & R11: Deterministic, React-safe DOM `<mark>` synchronizer for a single passage scope.
 * Unwraps only `<mark data-ielts-ann-id>` wrappers (never mutating `<p>`, `<strong>`, `<em>`,
 * or event listeners) and re-applies disjoint character intervals by priority:
 *   draftNote (4) > saved note (3) > marked word (2) > highlight (1).
 * Cancelling a draft Note or rolling back a failed `createNotebookEntry` API call simply
 * removes the transient layer and re-runs `syncPassageDomMarks`, restoring every underlying
 * Highlight and Note (with its original ID, note content, and exact character span).
 */
function syncPassageDomMarks(
  scopeEl: HTMLElement | null,
  targetPassageId: string,
  committedItems: ReadingAnnotationItem[],
  draftNote: DraftNoteOverlay | null,
): void {
  if (!scopeEl) return;

  // 1. Unwrap existing annotation marks inside this passage scope
  const existingMarks = Array.from(
    scopeEl.querySelectorAll<HTMLElement>("mark[data-ielts-ann-id]"),
  );
  for (const m of existingMarks) {
    unwrapMarkElement(m);
  }

  // 2. Collect text nodes & total character length of invariant passage text stream
  const { entries: textEntries, fullText } = collectScopeTextEntries(scopeEl);
  const totalLen = fullText.length;
  if (totalLen === 0) return;

  // 3. Build active layers
  const layers: RenderableLayer[] = [];
  committedItems.forEach((item, idx) => {
    const s = Math.max(0, Math.min(totalLen, item.startOffset));
    const e = Math.max(0, Math.min(totalLen, item.endOffset));
    if (e <= s) return;
    const priority =
      item.kind === "note" ? 3 : item.kind === "marked" ? 2 : 1;
    layers.push({
      id: item.id,
      kind: item.kind,
      note: item.note,
      startOffset: s,
      endOffset: e,
      priority,
      order: idx,
    });
  });

  if (draftNote && draftNote.passageId === targetPassageId) {
    const s = Math.max(0, Math.min(totalLen, draftNote.startOffset));
    const e = Math.max(0, Math.min(totalLen, draftNote.endOffset));
    if (e > s) {
      layers.push({
        id: draftNote.id,
        kind: "note",
        note: draftNote.note,
        startOffset: s,
        endOffset: e,
        priority: 4,
        order: layers.length + 1000,
      });
    }
  }

  if (layers.length === 0) return;

  // 4. Partition character stream into disjoint elementary intervals
  const boundarySet = new Set<number>();
  for (const layer of layers) {
    boundarySet.add(layer.startOffset);
    boundarySet.add(layer.endOffset);
  }
  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);

  const intervals: ResolvedInterval[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const segStart = boundaries[i]!;
    const segEnd = boundaries[i + 1]!;
    if (segEnd <= segStart) continue;

    const covering = layers.filter(
      (l) => l.startOffset <= segStart && l.endOffset >= segEnd,
    );
    if (covering.length === 0) continue;

    covering.sort((a, b) =>
      b.priority !== a.priority ? b.priority - a.priority : b.order - a.order,
    );
    const winner = covering[0]!;
    const highlightIds = covering
      .filter((l) => l.kind === "highlight")
      .map((l) => l.id);
    const topNote = covering.find((l) => l.kind === "note");
    const topMarked = covering.find((l) => l.kind === "marked");

    const activeLayers: ReadingAnnotationKind[] = [];
    if (highlightIds.length > 0) activeLayers.push("highlight");
    if (topNote) activeLayers.push("note");
    if (topMarked) activeLayers.push("marked");

    const layerSignature = covering
      .map((l) => `${l.kind}:${l.id}:${l.note ?? ""}`)
      .join("|");

    const prev = intervals[intervals.length - 1];
    if (prev && prev.end === segStart && prev.layerSignature === layerSignature) {
      prev.end = segEnd;
    } else {
      intervals.push({
        start: segStart,
        end: segEnd,
        id: winner.id,
        kind: winner.kind,
        note: topNote?.note ?? winner.note,
        highlightIds,
        noteId: topNote?.id,
        markedId: topMarked?.id,
        layers: activeLayers,
        layerSignature,
      });
    }
  }

  if (intervals.length === 0) return;

  // 5. Wrap intervals per Text node in DESCENDING offset order so splitText keeps earlier offsets exact
  for (const entry of textEntries) {
    const nodeSlices: Array<{
      localStart: number;
      localEnd: number;
      interval: ResolvedInterval;
    }> = [];

    for (const interval of intervals) {
      if (interval.end <= entry.start || interval.start >= entry.end) continue;
      const localStart = Math.max(0, interval.start - entry.start);
      const localEnd = Math.min(entry.end - entry.start, interval.end - entry.start);
      if (localEnd <= localStart) continue;
      const textVal = entry.node.textContent ?? "";
      if (!textVal.slice(localStart, localEnd).trim()) continue;
      nodeSlices.push({ localStart, localEnd, interval });
    }

    if (nodeSlices.length === 0) continue;
    nodeSlices.sort((a, b) => b.localStart - a.localStart);

    for (const slice of nodeSlices) {
      const currentNode = entry.node;
      const currentText = currentNode.textContent ?? "";
      if (slice.localEnd > currentText.length || slice.localStart < 0) continue;

      if (slice.localEnd < currentText.length) {
        currentNode.splitText(slice.localEnd);
      }
      const targetNode =
        slice.localStart > 0 ? currentNode.splitText(slice.localStart) : currentNode;
      const parent = targetNode.parentNode;
      if (!parent) continue;

      const mark = document.createElement("mark");
      applyMarkAttributes(mark, targetPassageId, slice.interval);
      parent.insertBefore(mark, targetNode);
      mark.appendChild(targetNode);
    }
  }
}

function clampPopoverPosition(rect: DOMRect): { top: number; left: number } {
  if (typeof window === "undefined") {
    return { top: 64, left: 160 };
  }
  const left = Math.min(
    Math.max(130, rect.left + rect.width / 2),
    window.innerWidth - 130,
  );
  const top = Math.max(12, rect.top - 48);
  return { top, left };
}

export interface MarkWordFromPassagePayload {
  annotationId: string;
  passageId: string;
  word: string;
  contextSentence: string;
}

export interface UseReadingPassageAnnotationsOptions {
  passageId: string;
  enabled?: boolean;
  onMarkWord?: (payload: MarkWordFromPassagePayload) => void;
}

/**
 * Real IELTS CBT-style selection menu & annotation manager for Reading passages.
 * Supports Highlight -> Note -> Đánh dấu từ with per-passage isolation, non-destructive
 * draft-note layering (R10), and full rollback preserving underlying Notes/Highlights when
 * vocab API fails (R11).
 */
export function useReadingPassageAnnotations(
  containerRef: RefObject<HTMLElement | null>,
  { passageId, enabled = true, onMarkWord }: UseReadingPassageAnnotationsOptions,
) {
  const savedRangeRef = useRef<Range | null>(null);
  const annotationsRef = useRef<Record<string, ReadingAnnotationItem[]>>({});
  const draftNoteRef = useRef<DraftNoteOverlay | null>(null);

  const [selectionMenu, setSelectionMenu] = useState<ReadingSelectionState | null>(null);
  const [annotationsByPassage, setAnnotationsByPassage] = useState<
    Record<string, ReadingAnnotationItem[]>
  >({});
  const [activePopover, setActivePopover] = useState<ActiveMarkPopoverState | null>(null);

  const annotations = useMemo(
    () => annotationsByPassage[passageId] ?? [],
    [annotationsByPassage, passageId],
  );
  const notes = useMemo(
    () => annotations.filter((item) => item.kind === "note"),
    [annotations],
  );
  const highlightCount = useMemo(
    () => annotations.filter((item) => item.kind === "highlight").length,
    [annotations],
  );

  const syncPassage = useCallback(
    (targetPassageId: string) => {
      const scopeEl = resolvePassageScopeElement(
        containerRef.current,
        targetPassageId,
      );
      syncPassageDomMarks(
        scopeEl,
        targetPassageId,
        annotationsRef.current[targetPassageId] ?? [],
        draftNoteRef.current,
      );
    },
    [containerRef],
  );

  const commitAnnotationsForPassage = useCallback(
    (targetPassageId: string, nextItems: ReadingAnnotationItem[]) => {
      const nextMap = {
        ...annotationsRef.current,
        [targetPassageId]: nextItems,
      };
      annotationsRef.current = nextMap;
      setAnnotationsByPassage(nextMap);
      syncPassage(targetPassageId);
    },
    [syncPassage],
  );

  const clearSelectionMenu = useCallback(() => {
    setSelectionMenu(null);
    savedRangeRef.current = null;
  }, []);

  const clearDraftOverlayAndRestoreDom = useCallback(() => {
    const prevDraft = draftNoteRef.current;
    if (!prevDraft) return;
    draftNoteRef.current = null;
    syncPassage(prevDraft.passageId);
  }, [syncPassage]);

  const dismissPopover = useCallback(() => {
    clearDraftOverlayAndRestoreDom();
    setActivePopover(null);
  }, [clearDraftOverlayAndRestoreDom]);

  // Reset transient selection/draft-popover cleanly whenever active passage switches (M5 & R10)
  const prevPassageIdRef = useRef(passageId);
  useEffect(() => {
    if (prevPassageIdRef.current !== passageId) {
      prevPassageIdRef.current = passageId;
      clearDraftOverlayAndRestoreDom();
      clearSelectionMenu();
      setActivePopover((cur) => (cur && cur.passageId !== passageId ? null : cur));
    }
  }, [clearDraftOverlayAndRestoreDom, clearSelectionMenu, passageId]);

  const captureSelection = useCallback(() => {
    if (!enabled || typeof window === "undefined") {
      setSelectionMenu(null);
      savedRangeRef.current = null;
      return;
    }

    const scopeEl = resolvePassageScopeElement(containerRef.current, passageId);
    const selection = window.getSelection();
    if (!scopeEl || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
      setSelectionMenu(null);
      savedRangeRef.current = null;
      return;
    }

    const rawText = selection.toString().replace(/\s+/g, " ").trim();
    if (!rawText) {
      setSelectionMenu(null);
      savedRangeRef.current = null;
      return;
    }

    const range = selection.getRangeAt(0);
    const offsets = computeRangeOffsetsInScope(scopeEl, range);
    if (!offsets || !offsets.sliceText) {
      setSelectionMenu(null);
      savedRangeRef.current = null;
      return;
    }

    savedRangeRef.current = range.cloneRange();

    const startNode =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : (range.startContainer as HTMLElement | null);
    const blockEl = startNode?.closest("p, li, td, blockquote, div") ?? scopeEl;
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
    const domRect =
      typeof range.getBoundingClientRect === "function"
        ? range.getBoundingClientRect()
        : blockEl.getBoundingClientRect();

    dismissPopover();
    setSelectionMenu({
      text: offsets.sliceText,
      contextSentence,
      rect: clampPopoverPosition(domRect),
      startOffset: offsets.startOffset,
      endOffset: offsets.endOffset,
    });
  }, [containerRef, dismissPopover, enabled, passageId]);

  const applyHighlight = useCallback(() => {
    const scopeEl = resolvePassageScopeElement(containerRef.current, passageId);
    const currentSel = selectionMenu;
    if (!scopeEl || !currentSel) return;
    if (currentSel.endOffset <= currentSel.startOffset) return;

    window.getSelection()?.removeAllRanges();
    clearSelectionMenu();

    // Multi-layer support: coalesce overlapping `"highlight"` items ONLY while leaving
    // all `"note"` and `"marked"` annotations completely untouched!
    const currentList = annotationsRef.current[passageId] ?? [];
    const { fullText: fullScopeText } = collectScopeTextEntries(scopeEl);
    let mergedStart = currentSel.startOffset;
    let mergedEnd = currentSel.endOffset;
    let reusedId: string | null = null;
    let reusedCreatedAt: string | null = null;
    const remaining: ReadingAnnotationItem[] = [];

    for (const item of currentList) {
      if (
        item.kind === "highlight" &&
        item.startOffset <= mergedEnd &&
        item.endOffset >= mergedStart
      ) {
        if (reusedId === null) {
          reusedId = item.id;
          reusedCreatedAt = item.createdAt;
        }
        mergedStart = Math.min(mergedStart, item.startOffset);
        mergedEnd = Math.max(mergedEnd, item.endOffset);
      } else {
        remaining.push(item);
      }
    }

    const id =
      reusedId ?? `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const mergedText =
      fullScopeText.slice(mergedStart, mergedEnd).replace(/\s+/g, " ").trim() ||
      currentSel.text;

    const nextList: ReadingAnnotationItem[] = [
      ...remaining,
      {
        id,
        passageId,
        kind: "highlight",
        text: mergedText,
        createdAt: reusedCreatedAt ?? new Date().toISOString(),
        startOffset: mergedStart,
        endOffset: mergedEnd,
      },
    ];
    commitAnnotationsForPassage(passageId, nextList);
  }, [clearSelectionMenu, commitAnnotationsForPassage, containerRef, passageId, selectionMenu]);

  const startNoteFromSelection = useCallback(() => {
    const scopeEl = resolvePassageScopeElement(containerRef.current, passageId);
    const currentSel = selectionMenu;
    if (!scopeEl || !currentSel) return;
    if (currentSel.endOffset <= currentSel.startOffset) return;

    window.getSelection()?.removeAllRanges();
    clearSelectionMenu();

    // If selection exactly matches an existing saved Note, open that Note directly for editing!
    const currentList = annotationsRef.current[passageId] ?? [];
    const exactExistingNote = currentList.find(
      (item) =>
        item.kind === "note" &&
        item.startOffset === currentSel.startOffset &&
        item.endOffset === currentSel.endOffset,
    );
    if (exactExistingNote) {
      draftNoteRef.current = null;
      const overlappingHighlightIds = currentList
        .filter(
          (a) =>
            a.kind === "highlight" &&
            a.startOffset < exactExistingNote.endOffset &&
            a.endOffset > exactExistingNote.startOffset,
        )
        .map((a) => a.id);
      const overlappingMarked = currentList.find(
        (a) =>
          a.kind === "marked" &&
          !a.isPending &&
          a.startOffset < exactExistingNote.endOffset &&
          a.endOffset > exactExistingNote.startOffset,
      );
      setActivePopover({
        id: exactExistingNote.id,
        passageId,
        kind: "note",
        text: exactExistingNote.text,
        note: exactExistingNote.note ?? "",
        rect: currentSel.rect,
        mode: "note-editor",
        isDraftNew: false,
        startOffset: exactExistingNote.startOffset,
        endOffset: exactExistingNote.endOffset,
        overlappingHighlightIds,
        overlappingNoteId: exactExistingNote.id,
        overlappingMarkedId: overlappingMarked?.id,
      });
      return;
    }

    // R10 & M8: Render new Note as a non-destructive transient overlay WITHOUT mutating
    // committed highlights/notes! If user hits Cancel, Esc, clicks outside, or switches
    // Passage, clearing `draftNoteRef` restores every underlying Highlight 100% intact.
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    draftNoteRef.current = {
      id,
      passageId,
      text: currentSel.text,
      note: "",
      startOffset: currentSel.startOffset,
      endOffset: currentSel.endOffset,
    };
    syncPassage(passageId);

    setActivePopover({
      id,
      passageId,
      kind: "note",
      text: currentSel.text,
      note: "",
      rect: currentSel.rect,
      mode: "note-editor",
      isDraftNew: true,
      startOffset: currentSel.startOffset,
      endOffset: currentSel.endOffset,
    });
  }, [clearSelectionMenu, containerRef, passageId, selectionMenu, syncPassage]);

  const applyMarkWord = useCallback(() => {
    const scopeEl = resolvePassageScopeElement(containerRef.current, passageId);
    const currentSel = selectionMenu;
    if (!currentSel) return;

    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (scopeEl && currentSel.endOffset > currentSel.startOffset) {
      // R11: Add optimistic pending "marked" item WITHOUT removing underlying Note or Highlight!
      // If API fails, removing `id` restores the exact prior Note (content + ID) or Highlight.
      const currentList = annotationsRef.current[passageId] ?? [];
      const nextList: ReadingAnnotationItem[] = [
        ...currentList,
        {
          id,
          passageId,
          kind: "marked",
          text: currentSel.text,
          createdAt: new Date().toISOString(),
          startOffset: currentSel.startOffset,
          endOffset: currentSel.endOffset,
          isPending: true,
        },
      ];
      commitAnnotationsForPassage(passageId, nextList);
    }

    window.getSelection()?.removeAllRanges();
    clearSelectionMenu();
    onMarkWord?.({
      annotationId: id,
      passageId,
      word: currentSel.text,
      contextSentence: currentSel.contextSentence,
    });
  }, [clearSelectionMenu, commitAnnotationsForPassage, containerRef, onMarkWord, passageId, selectionMenu]);

  /**
   * R11 & Multi-layer: Confirm an optimistic "marked" word once server returns 2xx or 409 Conflict
   * WITHOUT deleting or splitting any underlying Highlight or Note layers!
   */
  const confirmMarkedAnnotation = useCallback(
    (annotationId: string, targetPassageId: string) => {
      const currentList = annotationsRef.current[targetPassageId] ?? [];
      const target = currentList.find((item) => item.id === annotationId);
      if (!target) return;

      const confirmedList = currentList
        .filter(
          (item) =>
            item.id === annotationId ||
            !(
              item.kind === "marked" &&
              !item.isPending &&
              item.startOffset === target.startOffset &&
              item.endOffset === target.endOffset
            ),
        )
        .map((item) =>
          item.id === annotationId ? { ...item, isPending: false } : item,
        );
      commitAnnotationsForPassage(targetPassageId, confirmedList);
    },
    [commitAnnotationsForPassage],
  );

  /**
   * M7 & R11: Roll back ONLY the specific failed optimistic "marked" annotation by `annotationId`
   * on `targetPassageId` (even after switching to another passage!), automatically restoring
   * any underlying Note (with its original ID and note text) or Highlight without touching newer marks.
   */
  const rollbackMarkedAnnotation = useCallback(
    (annotationId: string, targetPassageId: string) => {
      const currentList = annotationsRef.current[targetPassageId] ?? [];
      if (!currentList.some((item) => item.id === annotationId)) {
        return;
      }
      const nextList = currentList.filter((item) => item.id !== annotationId);
      commitAnnotationsForPassage(targetPassageId, nextList);
      setActivePopover((cur) => {
        if (!cur) return null;
        if (cur.id === annotationId) return null;
        if (cur.overlappingMarkedId === annotationId) {
          return { ...cur, overlappingMarkedId: undefined };
        }
        return cur;
      });
    },
    [commitAnnotationsForPassage],
  );

  const saveNote = useCallback(
    (id: string, noteText: string) => {
      const cleanNote = noteText.trim();
      const draft = draftNoteRef.current;
      const owningPassageFromStore = Object.keys(annotationsRef.current).find((pid) =>
        (annotationsRef.current[pid] ?? []).some((item) => item.id === id),
      );
      const targetPassage =
        (draft?.id === id ? draft.passageId : activePopover?.id === id ? activePopover.passageId : owningPassageFromStore) ??
        passageId;

      if (!cleanNote && (draft?.id === id || activePopover?.isDraftNew)) {
        clearDraftOverlayAndRestoreDom();
        setActivePopover(null);
        return;
      }

      const currentList = annotationsRef.current[targetPassage] ?? [];

      let nextList: ReadingAnnotationItem[];
      if (draft && draft.id === id) {
        draftNoteRef.current = null;
        // Multi-layer: add Note as an independent layer without splitting/deleting Highlights or Marked words!
        nextList = [
          ...currentList,
          {
            id,
            passageId: targetPassage,
            kind: "note",
            text: draft.text,
            note: cleanNote,
            createdAt: new Date().toISOString(),
            startOffset: draft.startOffset,
            endOffset: draft.endOffset,
          },
        ];
      } else {
        const exists = currentList.some((item) => item.id === id);
        nextList = exists
          ? currentList.map((item) =>
              item.id === id
                ? { ...item, kind: "note" as const, note: cleanNote }
                : item,
            )
          : currentList;
      }

      commitAnnotationsForPassage(targetPassage, nextList);
      setActivePopover(null);
    },
    [
      activePopover,
      clearDraftOverlayAndRestoreDom,
      commitAnnotationsForPassage,
      passageId,
    ],
  );

  const removeAnnotation = useCallback(
    (id: string) => {
      if (draftNoteRef.current?.id === id) {
        clearDraftOverlayAndRestoreDom();
        setActivePopover(null);
        return;
      }
      const targetPassage =
        Object.keys(annotationsRef.current).find((pid) =>
          (annotationsRef.current[pid] ?? []).some((item) => item.id === id),
        ) ?? passageId;
      const nextList = (annotationsRef.current[targetPassage] ?? []).filter(
        (item) => item.id !== id,
      );
      commitAnnotationsForPassage(targetPassage, nextList);
      setActivePopover((cur) => {
        if (!cur) return null;
        if (cur.id === id) return null;
        const nextHlIds = (cur.overlappingHighlightIds ?? []).filter(
          (hid) => hid !== id,
        );
        const nextNoteId = cur.overlappingNoteId === id ? undefined : cur.overlappingNoteId;
        const nextMarkedId =
          cur.overlappingMarkedId === id ? undefined : cur.overlappingMarkedId;
        if (!nextNoteId && !nextMarkedId && nextHlIds.length === 0) {
          return null;
        }
        return {
          ...cur,
          overlappingHighlightIds: nextHlIds,
          overlappingNoteId: nextNoteId,
          overlappingMarkedId: nextMarkedId,
        };
      });
    },
    [clearDraftOverlayAndRestoreDom, commitAnnotationsForPassage, passageId],
  );

  /**
   * M5, M8 & R11: Only clear pure "highlight" items belonging to the active passageId,
   * preserving Notes, Marked Words, and every other passage's DOM marks!
   */
  const clearHighlightsOnly = useCallback(() => {
    const nextList = (annotationsRef.current[passageId] ?? []).filter(
      (item) => item.kind !== "highlight",
    );
    commitAnnotationsForPassage(passageId, nextList);
    setActivePopover((cur) => {
      if (!cur) return null;
      if (cur.kind === "highlight") return null;
      return { ...cur, overlappingHighlightIds: [] };
    });
    clearSelectionMenu();
  }, [clearSelectionMenu, commitAnnotationsForPassage, passageId]);

  const handlePassageClick = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      const target = event.target as HTMLElement | null;
      const mark = target?.closest("mark[data-ielts-ann-id]") as HTMLElement | null;
      if (!mark) return;

      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) {
        return;
      }

      const id = mark.getAttribute("data-ielts-ann-id");
      if (!id) return;

      const markPassageId = mark.getAttribute("data-ielts-ann-passage") || passageId;
      const passageItems = annotationsRef.current[markPassageId] ?? [];
      const existing = passageItems.find((a) => a.id === id);
      const overlappingHighlightIds = (mark.getAttribute("data-ielts-hl-ids") ?? "")
        .split(",")
        .filter(Boolean);
      const overlappingNoteId = mark.getAttribute("data-ielts-note-id") || undefined;
      const overlappingMarkedId = mark.getAttribute("data-ielts-marked-id") || undefined;
      const kind =
        (existing?.kind ??
          (mark.getAttribute("data-ielts-ann-kind") as ReadingAnnotationKind | null)) ||
        "highlight";
      const text = existing?.text ?? mark.textContent ?? "";
      const note = existing?.note ?? "";
      const rect = clampPopoverPosition(mark.getBoundingClientRect());

      if (draftNoteRef.current && draftNoteRef.current.id !== id) {
        clearDraftOverlayAndRestoreDom();
      }

      setSelectionMenu(null);
      setActivePopover({
        id,
        passageId: markPassageId,
        kind,
        text,
        note,
        rect,
        mode: kind === "note" ? "note-editor" : "actions",
        isDraftNew: false,
        startOffset: existing?.startOffset,
        endOffset: existing?.endOffset,
        overlappingHighlightIds,
        overlappingNoteId,
        overlappingMarkedId,
      });
    },
    [clearDraftOverlayAndRestoreDom, passageId],
  );

  const openNoteEditorById = useCallback(
    (id: string) => {
      const allItems = annotationsRef.current[passageId] ?? [];
      const existing = allItems.find((a) => a.id === id);
      if (!existing) return;
      const scopeEl = resolvePassageScopeElement(containerRef.current, passageId);
      const marks = findMarksById(scopeEl, id);
      const mark = marks[0] ?? null;
      const rect = mark
        ? clampPopoverPosition(mark.getBoundingClientRect())
        : { top: 120, left: typeof window !== "undefined" ? window.innerWidth / 2 : 300 };
      if (mark && typeof mark.scrollIntoView === "function") {
        mark.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      if (draftNoteRef.current && draftNoteRef.current.id !== id) {
        clearDraftOverlayAndRestoreDom();
      }
      const overlappingHighlightIds = allItems
        .filter(
          (a) =>
            a.kind === "highlight" &&
            a.startOffset < existing.endOffset &&
            a.endOffset > existing.startOffset,
        )
        .map((a) => a.id);
      const overlappingMarked = allItems.find(
        (a) =>
          a.kind === "marked" &&
          !a.isPending &&
          a.startOffset < existing.endOffset &&
          a.endOffset > existing.startOffset,
      );
      setActivePopover({
        id: existing.id,
        passageId,
        kind: "note",
        text: existing.text,
        note: existing.note ?? "",
        rect,
        mode: "note-editor",
        isDraftNew: false,
        startOffset: existing.startOffset,
        endOffset: existing.endOffset,
        overlappingHighlightIds,
        overlappingNoteId: existing.id,
        overlappingMarkedId: overlappingMarked?.id,
      });
    },
    [clearDraftOverlayAndRestoreDom, containerRef, passageId],
  );

  useEffect(() => {
    if ((!selectionMenu && !activePopover) || typeof document === "undefined") return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        target instanceof Element &&
        (target.closest('[data-testid="reading-selection-menu"]') ||
          target.closest('[data-testid="reading-note-popover"]') ||
          target.closest('[data-testid="reading-highlight-actions"]'))
      ) {
        return;
      }
      if (selectionMenu && !containerRef.current?.contains(target)) {
        clearSelectionMenu();
      }
      if (
        activePopover &&
        !(target instanceof Element && target.closest("mark[data-ielts-ann-id]"))
      ) {
        dismissPopover();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        clearSelectionMenu();
        dismissPopover();
      }
    };

    const handleScroll = () => {
      if (selectionMenu) {
        clearSelectionMenu();
      }
    };

    window.addEventListener("scroll", handleScroll, true);
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("scroll", handleScroll, true);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activePopover, clearSelectionMenu, containerRef, dismissPopover, selectionMenu]);

  const handlePopoverChange = useCallback(
    (next: ActiveMarkPopoverState | null) => {
      if (next === null) {
        dismissPopover();
        return;
      }
      // Adding a new independent draft Note layer from "Thêm Note" on a Highlight/Marked span
      if (activePopover?.mode === "actions" && next.mode === "note-editor") {
        const existingItem = (annotationsRef.current[next.passageId] ?? []).find(
          (item) => item.id === activePopover.id,
        );
        const startOffset = activePopover.startOffset ?? existingItem?.startOffset;
        const endOffset = activePopover.endOffset ?? existingItem?.endOffset;
        const draftId = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        if (
          typeof startOffset === "number" &&
          typeof endOffset === "number" &&
          endOffset > startOffset
        ) {
          draftNoteRef.current = {
            id: draftId,
            passageId: next.passageId,
            text: existingItem?.text ?? activePopover.text,
            note: next.note ?? "",
            startOffset,
            endOffset,
          };
          syncPassage(next.passageId);
        }
        setActivePopover({
          ...next,
          id: draftId,
          kind: "note",
          text: existingItem?.text ?? activePopover.text,
          isDraftNew: true,
          previousKind: activePopover.kind,
          startOffset,
          endOffset,
        });
        return;
      }
      if (draftNoteRef.current && draftNoteRef.current.id === next.id) {
        draftNoteRef.current = {
          ...draftNoteRef.current,
          note: next.note,
        };
      }
      setActivePopover(next);
    },
    [activePopover, dismissPopover, syncPassage],
  );

  const scrollToAnnotation = useCallback(
    (id: string, targetPassageId?: string) => {
      const pid = targetPassageId ?? passageId;
      const scopeEl = resolvePassageScopeElement(containerRef.current, pid);
      const marks = findMarksById(scopeEl, id);
      const mark = marks[0] ?? null;
      if (mark && typeof mark.scrollIntoView === "function") {
        mark.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    },
    [containerRef, passageId],
  );

  return {
    selectionMenu,
    activePopover,
    setActivePopover: handlePopoverChange,
    annotations,
    annotationsByPassage,
    notes,
    highlightCount,
    captureSelection,
    clearSelectionMenu,
    applyHighlight,
    startNoteFromSelection,
    applyMarkWord,
    confirmMarkedAnnotation,
    rollbackMarkedAnnotation,
    saveNote,
    removeAnnotation,
    clearHighlightsOnly,
    handlePassageClick,
    openNoteEditorById,
    scrollToAnnotation,
  };
}

export interface ReadingSelectionMenuProps {
  selection: ReadingSelectionState | null;
  canMarkWord: boolean;
  onHighlight: () => void;
  onNote: () => void;
  onMarkWord: () => void;
}

/**
 * Floating IELTS CBT selection menu: Highlight -> Note -> Đánh dấu từ
 */
export function ReadingSelectionMenu({
  selection,
  canMarkWord,
  onHighlight,
  onNote,
  onMarkWord,
}: ReadingSelectionMenuProps) {
  if (!selection || typeof document === "undefined") {
    return null;
  }

  const isTooLongToMark = selection.text.length > MAX_MARK_WORD_LENGTH;

  return createPortal(
    <div
      role="toolbar"
      aria-label="Công cụ bôi đen bài đọc"
      data-testid="reading-selection-menu"
      style={{
        top: `${selection.rect.top}px`,
        left: `${selection.rect.left}px`,
        transform: "translateX(-50%)",
      }}
      className="fixed z-[95] flex items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-900 p-1 text-white shadow-xl"
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onHighlight}
        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-slate-800 hover:text-amber-100"
      >
        <Highlighter className="h-3.5 w-3.5" aria-hidden="true" />
        Highlight
      </button>

      <span className="h-4 w-px bg-slate-700" aria-hidden="true" />

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onNote}
        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:bg-slate-800 hover:text-sky-100"
      >
        <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
        Note
      </button>

      {canMarkWord && (
        <>
          <span className="h-4 w-px bg-slate-700" aria-hidden="true" />
          <button
            type="button"
            disabled={isTooLongToMark}
            title={
              isTooLongToMark
                ? `Chỉ đánh dấu tối đa ${MAX_MARK_WORD_LENGTH} ký tự cho một mục từ vựng`
                : "Đánh dấu từ chưa biết vào Sổ từ vựng"
            }
            onMouseDown={(e) => e.preventDefault()}
            onClick={onMarkWord}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#5538EE] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#462CD0] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Đánh dấu từ
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}

export interface ReadingAnnotationPopoverProps {
  popover: ActiveMarkPopoverState | null;
  onChangePopover: (next: ActiveMarkPopoverState | null) => void;
  onSaveNote: (id: string, note: string) => void;
  onRemove: (id: string) => void;
}

export function ReadingAnnotationPopover({
  popover,
  onChangePopover,
  onSaveNote,
  onRemove,
}: ReadingAnnotationPopoverProps) {
  if (!popover || typeof document === "undefined") {
    return null;
  }

  if (popover.mode === "actions") {
    const highlightIds =
      popover.overlappingHighlightIds && popover.overlappingHighlightIds.length > 0
        ? popover.overlappingHighlightIds
        : popover.kind === "highlight"
          ? [popover.id]
          : [];
    const markedId =
      popover.overlappingMarkedId ??
      (popover.kind === "marked" ? popover.id : undefined);

    return createPortal(
      <div
        data-testid="reading-highlight-actions"
        style={{
          top: `${popover.rect.top}px`,
          left: `${popover.rect.left}px`,
          transform: "translateX(-50%)",
        }}
        className="fixed z-[95] flex flex-wrap items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 p-1 text-white shadow-xl"
      >
        {markedId ? (
          <>
            <span className="px-2 py-1 text-[11px] font-medium text-indigo-200">
              Đã lưu vào Sổ từ
            </span>
            <span className="h-4 w-px bg-slate-700" aria-hidden="true" />
          </>
        ) : null}

        {!popover.overlappingNoteId ? (
          <button
            type="button"
            onClick={() =>
              onChangePopover({ ...popover, kind: "note", mode: "note-editor" })
            }
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold text-sky-200 hover:bg-slate-800"
          >
            <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
            Thêm Note
          </button>
        ) : null}

        {highlightIds.length > 0 ? (
          <>
            <span className="h-4 w-px bg-slate-700" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                highlightIds.forEach((hid) => onRemove(hid));
                onChangePopover(null);
              }}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-slate-800"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Xóa highlight
            </button>
          </>
        ) : null}

        {markedId ? (
          <>
            <span className="h-4 w-px bg-slate-700" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                onRemove(markedId);
                onChangePopover(null);
              }}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-slate-800"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Bỏ đánh dấu trên bài
            </button>
          </>
        ) : null}
      </div>,
      document.body,
    );
  }

  const safeTop =
    typeof window !== "undefined"
      ? Math.min(Math.max(16, popover.rect.top + 48), window.innerHeight - 230)
      : 120;
  const safeLeft =
    typeof window !== "undefined"
      ? Math.min(Math.max(170, popover.rect.left), window.innerWidth - 170)
      : 260;

  return createPortal(
    <div
      role="dialog"
      aria-label="Ghi chú bài đọc"
      data-testid="reading-note-popover"
      style={{
        top: `${safeTop}px`,
        left: `${safeLeft}px`,
        transform: "translateX(-50%)",
      }}
      className="fixed z-[96] w-80 rounded-xl border border-amber-300 bg-amber-50 p-3 text-slate-900 shadow-2xl"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
            <StickyNote className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
            <span>Ghi chú (Note)</span>
          </div>
          <p className="mt-0.5 line-clamp-1 text-[11px] italic text-amber-900/80">
            &ldquo;{popover.text}&rdquo;
          </p>
        </div>
        <button
          type="button"
          aria-label="Đóng ghi chú"
          onClick={() => onChangePopover(null)}
          className="rounded p-1 text-amber-900/70 hover:bg-amber-200/60"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <textarea
        rows={3}
        autoFocus
        value={popover.note}
        onChange={(e) => onChangePopover({ ...popover, note: e.target.value })}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            onSaveNote(popover.id, popover.note);
          }
        }}
        placeholder="Nhập ghi chú nhanh cho đoạn văn bản này..."
        className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs leading-relaxed text-slate-900 focus:border-amber-500 focus:outline-hidden"
      />

      {!popover.isDraftNew &&
      ((popover.overlappingHighlightIds?.length ?? 0) > 0 ||
        Boolean(popover.overlappingMarkedId)) ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-amber-200/80 pt-2">
          {(popover.overlappingHighlightIds?.length ?? 0) > 0 ? (
            <button
              type="button"
              data-testid="popover-remove-highlight-layer"
              onClick={() => {
                (popover.overlappingHighlightIds ?? []).forEach((hid) =>
                  onRemove(hid),
                );
              }}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
            >
              <Highlighter className="h-3 w-3" aria-hidden="true" />
              Bỏ lớp Highlight
            </button>
          ) : null}
          {popover.overlappingMarkedId ? (
            <button
              type="button"
              data-testid="popover-remove-marked-layer"
              onClick={() => {
                if (popover.overlappingMarkedId) {
                  onRemove(popover.overlappingMarkedId);
                }
              }}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800 hover:bg-indigo-100"
            >
              <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
              Bỏ đánh dấu trên bài
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (popover.isDraftNew) {
              onChangePopover(null);
            } else {
              onRemove(popover.id);
            }
          }}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100/80"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          {popover.isDraftNew ? "Hủy" : "Xóa"}
        </button>
        <button
          type="button"
          disabled={popover.isDraftNew && !popover.note.trim()}
          onClick={() => onSaveNote(popover.id, popover.note)}
          className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          Lưu ghi chú
        </button>
      </div>
    </div>,
    document.body,
  );
}

export interface ReadingNotesSummaryButtonProps {
  notes: ReadingAnnotationItem[];
  highlightCount: number;
  onOpenNote: (id: string) => void;
  onRemoveNote: (id: string) => void;
  onClearHighlights: () => void;
}

export function ReadingAnnotationToolbarControls({
  notes,
  highlightCount,
  onOpenNote,
  onRemoveNote,
  onClearHighlights,
}: ReadingNotesSummaryButtonProps) {
  const [notesPanelOpen, setNotesPanelOpen] = useState(false);

  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-testid="reading-notes-toggle-btn"
        onClick={() => setNotesPanelOpen((v) => !v)}
        className={cn(
          "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
          notes.length > 0
            ? "border-amber-300 bg-amber-50 font-semibold text-amber-950 hover:bg-amber-100"
            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
        )}
      >
        <StickyNote className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
        <span>Ghi chú</span>
        {notes.length > 0 && (
          <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
            {notes.length}
          </span>
        )}
      </button>

      {highlightCount > 0 && (
        <button
          type="button"
          onClick={() => {
            setNotesPanelOpen(false);
            onClearHighlights();
          }}
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Xóa highlight
        </button>
      )}

      {notesPanelOpen && (
        <div
          role="dialog"
          aria-label="Danh sách ghi chú bài đọc"
          data-testid="reading-notes-list"
          className="absolute right-0 top-11 z-50 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-bold text-slate-900">
              Ghi chú bài đọc ({notes.length})
            </span>
            <button
              type="button"
              onClick={() => setNotesPanelOpen(false)}
              className="rounded p-0.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {notes.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              Bôi đen đoạn văn trên bài đọc rồi chọn <strong>Note</strong> để tạo ghi chú.
            </p>
          ) : (
            <ul className="max-h-64 space-y-2 overflow-y-auto">
              {notes.map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-amber-200 bg-amber-50/70 p-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNotesPanelOpen(false);
                        onOpenNote(item.id);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="line-clamp-1 font-semibold text-amber-950">
                        &ldquo;{item.text}&rdquo;
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-slate-700">
                        {item.note || "(Chưa nhập nội dung ghi chú)"}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label="Xóa ghi chú"
                      onClick={() => onRemoveNote(item.id)}
                      className="rounded p-1 text-rose-600 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
