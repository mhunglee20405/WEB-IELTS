"use client";

import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from "react";
import { AlertTriangle, HelpCircle, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { buttonVariants } from "./button";
import { isTopOpenDialog, pushOpenDialog, removeOpenDialog } from "./modal-dialog";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "danger";
  /**
   * High-risk confirmations (e.g., submitting graded attempts or deleting data)
   * should keep `lightDismiss` false.
   */
  lightDismiss?: boolean;
  isSubmitting?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

/**
 * Native top-layer modal confirmation dialog following modern-web-guidance:
 * - Uses `<dialog>.showModal()` and native Esc / top-layer inerting (no custom focus trap).
 * - Resets `returnValue` on open and reads `returnValue` on native close.
 * - Uses `closedby="any"` + bounding-rect fallback when `lightDismiss` is enabled.
 * - Moves initial focus to the safe cancel action for destructive variants.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Xác nhận",
  cancelLabel = "Hủy",
  variant = "default",
  lightDismiss = false,
  isSubmitting = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (lightDismiss) {
      dialog.setAttribute("closedby", "any");
    } else {
      dialog.setAttribute("closedby", "closerequest");
    }

    if (open) {
      dialog.returnValue = "";
      if (!dialog.open) {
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
    if (!open || isSubmitting) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      const dialog = dialogRef.current;
      if (!dialog || !dialog.open || !isTopOpenDialog(dialog)) {
        return;
      }
      event.preventDefault();
      dialog.close("cancel");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isSubmitting]);

  const handleDialogClose = () => {
    const dialog = dialogRef.current;
    if (!dialog) {
      onClose();
      return;
    }
    removeOpenDialog(dialog);
    const reason = dialog.returnValue;
    dialog.returnValue = "";
    if (reason === "programmatic") {
      return;
    }
    if (reason === "confirm") {
      void onConfirm();
    } else {
      onClose();
    }
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (!lightDismiss || isSubmitting) {
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    // Mandatory fallback when native closedBy attribute is unsupported
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      if (event.detail === 0) {
        return;
      }
      const rect = dialog.getBoundingClientRect();
      const clickedInside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!clickedInside) {
        dialog.close("dismiss");
      }
    }
  };

  const handleConfirmClick = () => {
    const dialog = dialogRef.current;
    if (!dialog || isSubmitting) {
      return;
    }
    dialog.close("confirm");
  };

  const handleCancelClick = () => {
    const dialog = dialogRef.current;
    if (!dialog || isSubmitting) {
      return;
    }
    dialog.close("cancel");
  };

  return (
    <dialog
      ref={dialogRef}
      className="lms-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClose={handleDialogClose}
      onClick={handleBackdropClick}
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={cn(
                "rise-chamfer-sm flex h-10 w-10 shrink-0 items-center justify-center",
                variant === "danger"
                  ? "bg-[#FCE9E7] text-[#B3261E] dark:bg-[#B3261E]/25 dark:text-[#FF9389]"
                  : "bg-[#ECE9FD] text-[#5538EE] dark:bg-[#5538EE]/25 dark:text-[#A998FF]",
              )}
            >
              {variant === "danger" ? (
                <AlertTriangle className="h-5 w-5" aria-hidden={true} />
              ) : (
                <HelpCircle className="h-5 w-5" aria-hidden={true} />
              )}
            </div>
            <div>
              <h2 id={titleId} className="text-lg font-semibold text-black dark:text-white">
                {title}
              </h2>
              <div id={descId} className="mt-2 text-sm leading-relaxed text-[#47454F] dark:text-[#C9C7D1]">
                {description}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancelClick}
            disabled={isSubmitting}
            aria-label="Đóng hộp thoại"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] text-[#47454F] transition-colors hover:bg-[#ECE9FD] hover:text-black disabled:opacity-50 dark:text-[#C9C7D1] dark:hover:bg-[#22202B] dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden={true} />
          </button>
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2.5 border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
          <button
            type="button"
            autoFocus={variant === "danger"}
            disabled={isSubmitting}
            onClick={handleCancelClick}
            className={buttonVariants({ variant: "secondary", size: "md" })}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirmClick}
            className={buttonVariants({
              variant: variant === "danger" ? "danger" : "primary",
              size: "md",
            })}
          >
            {isSubmitting ? "Đang xử lý..." : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

