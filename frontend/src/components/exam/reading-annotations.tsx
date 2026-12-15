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
  /** Previous kind if upgraded from an existing highlight so Cancel can restore it cleanly */
  previousKind?: ReadingAnnotationKind;
  startOffset?: number;
  endOffset?: number;
}

interface DraftNoteOverlay {
  id: string;
  passageId: string;
  text: string;
  note: string;
  startOffset: number;
  endOffset: number;
  upgradedHighlightId?: string;
}

function getMarkClassName(kind: ReadingAnnotationKind): string {
  if (kind === "note") {
    return "cursor-pointer rounded-xs bg-amber-200/90 px-0.5 text-slate-950 border-b-2 border-amber-600 hover:bg-amber-300/90 transition-colors";
  }
  if (kind === "marked") {
    return "cursor-pointer rounded-xs bg-indigo-100 px-0.5 text-indigo-950 border-b-2 border-indigo-500 hover:bg-indigo-200/80 transition-colors";
  }
  return "cursor-pointer rounded-xs bg-amber-200/85 px-0.5 text-slate-950 hover:bg-amber-300/90 transition-colors";
}

function applyMarkAttributes(
  mark: HTMLElement,
  id: string,
  passageId: string,
  kind: ReadingAnnotationKind,
  note?: string,
  alsoMarked = false,
): void {
  mark.setAttribute("data-ielts-hl", "true");
  mark.setAttribute("data-ielts-ann-id", id);
  mark.setAttribute("data-ielts-ann-passage", passageId);
  mark.setAttribute("data-ielts-ann-kind", kind);
  if (kind === "marked" || alsoMarked) {
    mark.setAttribute("data-ielts-marked", "true");
  } else {
    mark.removeAttribute("data-ielts-marked");
  }
  mark.className = getMarkClassName(kind);
  mark.title =
    kind === "note" && note
      ? `Ghi chú: ${note}`
      : kind === "note"
        ? "Bấm để xem hoặc sửa ghi chú"
        : kind === "marked"
          ? "Từ đã đánh dấu vào Sổ từ vựng"
          : "Bấm để thêm ghi chú hoặc xóa highlight";
}

/**
 * L2: Safe attribute matching without relying on CSS.escape.
 */
function findMarksById(container: HTMLElement | null, id: string): HTMLElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>("mark[data-ielts-ann-id]"),
  ).filter((el) => el.getAttribute("data-ielts-ann-id") === id);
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

  interface ResolvedInterval {
    start: number;
    end: number;
    id: string;
    kind: ReadingAnnotationKind;
    note?: string;
    alsoMarked: boolean;
  }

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
    const alsoMarked = covering.some((l) => l.kind === "marked");

    const prev = intervals[intervals.length - 1];
    if (
      prev &&
      prev.end === segStart &&
      prev.id === winner.id &&
      prev.kind === winner.kind &&
      prev.note === winner.note &&
      prev.alsoMarked === alsoMarked
    ) {
      prev.end = segEnd;
    } else {
      intervals.push({
        start: segStart,
        end: segEnd,
        id: winner.id,
        kind: winner.kind,
        note: winner.note,
        alsoMarked,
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
      applyMarkAttributes(
        mark,
        slice.interval.id,
        targetPassageId,
        slice.interval.kind,
        slice.interval.note,
        slice.interval.alsoMarked,
      );
      parent.insertBefore(mark, targetNode);
      mark.appendChild(targetNode);
    }
  }
}

/**
 * Trims or splits pure `"highlight"` annotations when a confirmed `"note"` or `"marked"`
 * annotation permanently supersedes part or all of their range, while NEVER touching saved Notes!
 */
function absorbCoveredHighlights(
  items: ReadingAnnotationItem[],
  coverStart: number,
  coverEnd: number,
  fullScopeText: string,
  excludeId?: string,
): ReadingAnnotationItem[] {
  const next: ReadingAnnotationItem[] = [];
  for (const item of items) {
    if (
      item.id === excludeId ||
      item.kind !== "highlight" ||
      item.endOffset <= coverStart ||
      item.startOffset >= coverEnd
    ) {
      next.push(item);
      continue;
    }

    // Completely covered highlight -> absorbed cleanly
    if (item.startOffset >= coverStart && item.endOffset <= coverEnd) {
      continue;
    }

    // Left remainder
    if (item.startOffset < coverStart) {
      let lEnd = coverStart;
      while (lEnd > item.startOffset && /\s/.test(fullScopeText[lEnd - 1] ?? "")) {
        lEnd--;
      }
      if (lEnd > item.startOffset) {
        next.push({
          ...item,
          endOffset: lEnd,
          text: fullScopeText.slice(item.startOffset, lEnd).replace(/\s+/g, " ").trim(),
        });
      }
    }

    // Right remainder
    if (item.endOffset > coverEnd) {
      let rStart = coverEnd;
      while (rStart < item.endOffset && /\s/.test(fullScopeText[rStart] ?? "")) {
        rStart++;
      }
      if (rStart < item.endOffset) {
        const suffixId =
          item.startOffset < coverStart ? `${item.id}-tail` : item.id;
        next.push({
          ...item,
          id: suffixId,
          startOffset: rStart,
          text: fullScopeText.slice(rStart, item.endOffset).replace(/\s+/g, " ").trim(),
        });
      }
    }
  }
  return next;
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
  const highlightCount = useMemo(() => {
    const higherLayers = annotations.filter(
      (item) => item.kind === "note" || (item.kind === "marked" && !item.isPending),
    );
    return annotations.filter((item) => {
      if (item.kind !== "highlight") return false;
      const shadowed = higherLayers.some(
        (h) => h.startOffset <= item.startOffset && h.endOffset >= item.endOffset,
      );
      return !shadowed;
    }).length;
  }, [annotations]);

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

    const currentList = annotationsRef.current[passageId] ?? [];
    // R11: Never overwrite or delete an existing saved Note! If the entire selection is already inside a Note, keep the Note untouched.
    const fullyInsideNote = currentList.some(
      (item) =>
        item.kind === "note" &&
        item.startOffset <= currentSel.startOffset &&
        item.endOffset >= currentSel.endOffset,
    );
    if (fullyInsideNote) {
      syncPassage(passageId);
      return;
    }

    const { fullText: fullScopeText } = collectScopeTextEntries(scopeEl);
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const trimmedExisting = absorbCoveredHighlights(
      currentList,
      currentSel.startOffset,
      currentSel.endOffset,
      fullScopeText,
    );
    const nextList: ReadingAnnotationItem[] = [
      ...trimmedExisting,
      {
        id,
        passageId,
        kind: "highlight",
        text: currentSel.text,
        createdAt: new Date().toISOString(),
        startOffset: currentSel.startOffset,
        endOffset: currentSel.endOffset,
      },
    ];
    commitAnnotationsForPassage(passageId, nextList);
  }, [clearSelectionMenu, commitAnnotationsForPassage, containerRef, passageId, selectionMenu, syncPassage]);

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
   * R11: Confirm an optimistic "marked" word once server returns 2xx or 409 Conflict.
   * Absorbs only completely-covered pure Highlights while preserving all saved Notes!
   */
  const confirmMarkedAnnotation = useCallback(
    (annotationId: string, targetPassageId: string) => {
      const currentList = annotationsRef.current[targetPassageId] ?? [];
      const target = currentList.find((item) => item.id === annotationId);
      if (!target) return;

      const scopeEl = resolvePassageScopeElement(
        containerRef.current,
        targetPassageId,
      );
      const { fullText: fullScopeText } = collectScopeTextEntries(scopeEl);
      const confirmedList = currentList.map((item) =>
        item.id === annotationId ? { ...item, isPending: false } : item,
      );
      const cleaned = absorbCoveredHighlights(
        confirmedList,
        target.startOffset,
        target.endOffset,
        fullScopeText,
        annotationId,
      );
      commitAnnotationsForPassage(targetPassageId, cleaned);
    },
    [commitAnnotationsForPassage, containerRef],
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
      setActivePopover((cur) => (cur?.id === annotationId ? null : cur));
    },
    [commitAnnotationsForPassage],
  );

  const saveNote = useCallback(
    (id: string, noteText: string) => {
      const cleanNote = noteText.trim();
      const draft = draftNoteRef.current;
      const targetPassage =
        (draft?.id === id ? draft.passageId : activePopover?.passageId) ?? passageId;

      if (!cleanNote && (draft?.id === id || activePopover?.isDraftNew)) {
        clearDraftOverlayAndRestoreDom();
        setActivePopover(null);
        return;
      }

      const scopeEl = resolvePassageScopeElement(
        containerRef.current,
        targetPassage,
      );
      const { fullText: fullScopeText } = collectScopeTextEntries(scopeEl);
      const currentList = annotationsRef.current[targetPassage] ?? [];

      let nextList: ReadingAnnotationItem[];
      if (draft && draft.id === id) {
        draftNoteRef.current = null;
        if (draft.upgradedHighlightId) {
          nextList = currentList.map((item) =>
            item.id === draft.upgradedHighlightId
              ? { ...item, kind: "note" as const, note: cleanNote }
              : item,
          );
        } else {
          const withoutCoveredHighlights = absorbCoveredHighlights(
            currentList,
            draft.startOffset,
            draft.endOffset,
            fullScopeText,
          );
          nextList = [
            ...withoutCoveredHighlights,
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
        }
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
      activePopover?.isDraftNew,
      activePopover?.passageId,
      clearDraftOverlayAndRestoreDom,
      commitAnnotationsForPassage,
      containerRef,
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
      setActivePopover((cur) => (cur?.id === id ? null : cur));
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
    setActivePopover((cur) => (cur?.kind === "highlight" ? null : cur));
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
      const existing = (annotationsRef.current[markPassageId] ?? []).find(
        (a) => a.id === id,
      );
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
      });
    },
    [clearDraftOverlayAndRestoreDom, passageId],
  );

  const openNoteEditorById = useCallback(
    (id: string) => {
      const existing = (annotationsRef.current[passageId] ?? []).find(
        (a) => a.id === id,
      );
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
      // Converting an existing highlight to a draft note from "Thêm Note"
      if (
        activePopover?.mode === "actions" &&
        activePopover.kind === "highlight" &&
        next.mode === "note-editor"
      ) {
        const existingHl = (annotationsRef.current[next.passageId] ?? []).find(
          (item) => item.id === next.id,
        );
        if (existingHl) {
          draftNoteRef.current = {
            id: existingHl.id,
            passageId: next.passageId,
            text: existingHl.text,
            note: next.note ?? "",
            startOffset: existingHl.startOffset,
            endOffset: existingHl.endOffset,
            upgradedHighlightId: existingHl.id,
          };
          syncPassage(next.passageId);
        }
        setActivePopover({
          ...next,
          isDraftNew: true,
          previousKind: "highlight",
          startOffset: existingHl?.startOffset,
          endOffset: existingHl?.endOffset,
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

  return {
    selectionMenu,
    activePopover,
    setActivePopover: handlePopoverChange,
    annotations,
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
                : undefined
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
    return createPortal(
      <div
        data-testid="reading-highlight-actions"
        style={{
          top: `${popover.rect.top}px`,
          left: `${popover.rect.left}px`,
          transform: "translateX(-50%)",
        }}
        className="fixed z-[95] flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 p-1 text-white shadow-xl"
      >
        {popover.kind === "marked" ? (
          <span className="px-2 py-1 text-[11px] font-medium text-indigo-200">
            Đã lưu vào Sổ từ
          </span>
        ) : (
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
        )}
        <span className="h-4 w-px bg-slate-700" aria-hidden="true" />
        <button
          type="button"
          onClick={() => onRemove(popover.id)}
          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-slate-800"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          {popover.kind === "marked" ? "Bỏ đánh dấu trên bài" : "Xóa highlight"}
        </button>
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
