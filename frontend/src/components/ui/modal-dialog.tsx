"use client";

import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

const openDialogStack: HTMLDialogElement[] = [];

export function pushOpenDialog(dialog: HTMLDialogElement) {
  const existingIdx = openDialogStack.indexOf(dialog);
  if (existingIdx !== -1) {
    openDialogStack.splice(existingIdx, 1);
  }
  openDialogStack.push(dialog);
}

export function removeOpenDialog(dialog: HTMLDialogElement) {
  const idx = openDialogStack.indexOf(dialog);
  if (idx !== -1) {
    openDialogStack.splice(idx, 1);
  }
}

export function isTopOpenDialog(dialog: HTMLDialogElement): boolean {
  const topDialog = openDialogStack[openDialogStack.length - 1];
  return !topDialog || topDialog === dialog;
}

export type ModalDialogSize = "md" | "lg" | "drawer-right" | "fullscreen" | "bare";

export interface ModalDialogProps {
  open: boolean;
  title: string;
  description?: string;
  size?: ModalDialogSize;
  /**
   * Keep `false` on modals containing forms or unsaved edits so an accidental
   * click outside does not discard the user's input.
   */
  lightDismiss?: boolean;
  hideHeader?: boolean;
  className?: string;
  bodyClassName?: string;
  "data-testid"?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Native `<dialog>` modal wrapper per modern-web-guidance:
 * - Uses `showModal()` for top-layer inerting and focus management.
 * - Never adds redundant `role="dialog"` / `aria-modal` or unconditional `display`.
 * - Resets `returnValue` on open and on native `close`, and closes cleanly on `Escape`
 *   in chronological top-of-stack order.
 */
export function ModalDialog({
  open,
  title,
  description,
  size = "md",
  lightDismiss = false,
  hideHeader = false,
  className,
  bodyClassName,
  "data-testid": dataTestId,
  onClose,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();

  const restoreTriggerFocus = () => {
    const prev = previouslyFocusedRef.current;
    const dialog = dialogRef.current;
    if (!prev || !prev.isConnected) {
      return;
    }
    const active = document.activeElement;
    if (!active || active === document.body || (dialog && dialog.contains(active))) {
      prev.focus();
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    dialog.setAttribute("closedby", lightDismiss ? "any" : "closerequest");

    if (open) {
      dialog.returnValue = "";
      if (!dialog.open) {
        previouslyFocusedRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
      }
      pushOpenDialog(dialog);
    } else {
      removeOpenDialog(dialog);
      if (dialog.open) {
        dialog.close("programmatic");
      }
    }

    return () => {
      removeOpenDialog(dialog);
    };
  }, [open, lightDismiss]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      const dialog = dialogRef.current;
      if (!dialog || !dialog.open) {
        return;
      }
      const topDialog = openDialogStack[openDialogStack.length - 1];
      if (topDialog && topDialog !== dialog) {
        return;
      }
      event.preventDefault();
      dialog.close("escape");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  const handleClose = () => {
    const dialog = dialogRef.current;
    const reason = dialog?.returnValue ?? "";
    if (dialog) {
      removeOpenDialog(dialog);
      dialog.returnValue = "";
    }
    restoreTriggerFocus();
    if (reason !== "programmatic") {
      onClose();
    }
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (!lightDismiss) {
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog || ("closedBy" in HTMLDialogElement.prototype)) {
      return;
    }
    const rect = dialog.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      if (event.target === dialog) {
        dialog.close("dismiss");
      }
      return;
    }
    if (event.detail === 0) {
      return;
    }
    const clickedInside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!clickedInside) {
      dialog.close("dismiss");
    }
  };

  return (
    <dialog
      ref={dialogRef}
      data-testid={open ? dataTestId : undefined}
      aria-labelledby={!hideHeader ? titleId : undefined}
      aria-label={hideHeader ? title : undefined}
      aria-describedby={!hideHeader && description ? descId : undefined}
      onClose={handleClose}
      onClick={handleBackdropClick}
      className={cn(
        "lms-dialog",
        size !== "bare" &&
          "rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]",
        size === "lg" && "lms-dialog--lg",
        size === "drawer-right" && "lms-dialog--drawer-right",
        size === "fullscreen" && "lms-dialog--fullscreen",
        size === "bare" && "lms-dialog--bare",
        className,
      )}
    >
      {open ? (
        hideHeader ? (
          children
        ) : (
          <div
            className={cn(
              "flex flex-col",
              size === "drawer-right" ? "h-dvh max-h-dvh" : "max-h-[85dvh]",
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="text-lg font-semibold text-[var(--text-primary)]"
                >
                  {title}
                </h2>
                {description ? (
                  <p id={descId} className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {description}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dialogRef.current?.close("close-button")}
                aria-label="Đóng hộp thoại"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-none text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden={true} />
              </button>
            </div>

            <div className={cn("lms-scroll-pane flex-1 overflow-y-auto px-6 py-5", bodyClassName)}>
              {children}
            </div>
          </div>
        )
      ) : null}
    </dialog>
  );
}
