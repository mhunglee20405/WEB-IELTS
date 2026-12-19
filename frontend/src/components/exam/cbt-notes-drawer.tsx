"use client";

import { useState } from "react";
import { Check, Highlighter, MapPin, Pencil, StickyNote, Trash2, X } from "lucide-react";
import type { ReadingAnnotationItem } from "./reading-annotations";
import { cn } from "@/lib/utils/cn";

export interface CbtNoteDrawerItem extends ReadingAnnotationItem {
  passageLabel?: string;
}

export interface CbtNotesDrawerProps {
  open: boolean;
  onClose: () => void;
  items: CbtNoteDrawerItem[];
  onJumpTo: (item: CbtNoteDrawerItem) => void;
  onSaveEdit: (id: string, note: string) => void;
  onDelete: (id: string) => void;
}

export function CbtNotesDrawer({
  open,
  onClose,
  items,
  onJumpTo,
  onSaveEdit,
  onDelete,
}: CbtNotesDrawerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");

  if (!open) return null;

  const sortedItems = [...items].sort((a, b) => {
    const rank = (k: ReadingAnnotationItem["kind"]) =>
      k === "note" ? 0 : k === "marked" ? 1 : 2;
    const diff = rank(a.kind) - rank(b.kind);
    if (diff !== 0) return diff;
    return b.createdAt.localeCompare(a.createdAt);
  });

  return (
    <aside
      aria-label="Ghi chú và highlight bài đọc"
      data-testid="cbt-notes-drawer"
      className="flex h-full w-full max-w-[340px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex items-center gap-2">
          <StickyNote className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          <h2 className="m-0 text-sm font-semibold tracking-tight">
            Ghi chú &amp; Highlight ({items.length})
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng ngăn ghi chú"
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {sortedItems.length === 0 ? (
          <div className="border border-dashed border-[var(--border-input)] bg-[var(--surface-page)] p-4 text-center text-xs leading-relaxed text-[var(--text-secondary)]">
            Bôi đen đoạn văn trên bài đọc rồi chọn <strong>Highlight</strong> hoặc{" "}
            <strong>Note</strong> để lưu vào đây.
          </div>
        ) : (
          <ul className="space-y-2.5">
            {sortedItems.map((item) => {
              const isEditing = editingId === item.id;
              const isNote = item.kind === "note";
              const isHighlight = item.kind === "highlight";

              return (
                <li
                  key={item.id}
                  data-testid={`cbt-drawer-item-${item.id}`}
                  className="rise-chamfer-6 border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3 text-xs"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold",
                          isNote
                            ? "bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]"
                            : "bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
                        )}
                      >
                        {isNote ? (
                          <StickyNote className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Highlighter className="h-3 w-3" aria-hidden="true" />
                        )}
                        {isNote ? "Ghi chú" : isHighlight ? "Highlight" : "Đánh dấu"}
                      </span>
                      {item.passageLabel && (
                        <span className="text-[11px] font-medium text-[var(--text-muted)]">
                          {item.passageLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJumpTo(item)}
                    className="group flex w-full cursor-pointer items-start gap-1.5 border-0 bg-transparent p-0 text-left text-[var(--text-primary)] hover:text-[var(--brand-primary)]"
                  >
                    <MapPin
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--brand-primary)]"
                      aria-hidden="true"
                    />
                    <span className="line-clamp-2 font-medium italic">
                      &ldquo;{item.text}&rdquo;
                    </span>
                  </button>

                  {isEditing ? (
                    <div className="mt-2 space-y-2">
                      <textarea
                        rows={3}
                        value={draftNote}
                        autoFocus
                        onChange={(e) => setDraftNote(e.target.value)}
                        aria-label="Nội dung ghi chú"
                        className="w-full rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--text-primary)] focus:border-[var(--focus-ring)] focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setDraftNote("");
                          }}
                          className="min-h-7 cursor-pointer rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={!draftNote.trim()}
                          onClick={() => {
                            const cleaned = draftNote.trim();
                            if (!cleaned) return;
                            onSaveEdit(item.id, cleaned);
                            setEditingId(null);
                            setDraftNote("");
                          }}
                          className="rise-chamfer-6 inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-none border-0 bg-[var(--brand-primary)] px-2.5 text-[11px] font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Lưu
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {item.note && (
                        <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[var(--text-secondary)]">
                          {item.note}
                        </p>
                      )}

                      <div className="mt-2.5 flex items-center justify-end gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                        {isNote && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(item.id);
                              setDraftNote(item.note ?? "");
                            }}
                            className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Sửa
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDelete(item.id)}
                          className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2 text-[11px] font-semibold text-[var(--semantic-error)] hover:border-[var(--semantic-error)] hover:bg-[var(--semantic-error-bg)]"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Xóa
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
