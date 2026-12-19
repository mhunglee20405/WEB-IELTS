import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export type BadgeVariant =
  | "neutral"
  | "code"
  | "format"
  | "info"
  | "accent"
  | "success"
  | "warning"
  | "danger";

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  neutral:
    "bg-[var(--surface-subtle)] text-[var(--text-secondary)]",
  code:
    "border border-[var(--border-input)] bg-[var(--surface-page)] font-mono text-[var(--text-primary)]",
  format:
    "bg-[var(--surface-subtle)] text-[var(--text-secondary)]",
  info:
    "bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]",
  accent:
    "bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]",
  success:
    "bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
  warning:
    "bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
  danger:
    "bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
};

export interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

/**
 * RISE IELTS 4.0 Metadata Chip.
 * Zero-radius square badge in sentence case with theme-aware WCAG semantic fills.
 */
export function Badge({ children, variant = "neutral", className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-none px-2 py-0.5 text-xs font-medium leading-[18px] whitespace-nowrap",
        BADGE_VARIANTS[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}

export const MetaTag = Badge;
export type MetaTagProps = BadgeProps;
