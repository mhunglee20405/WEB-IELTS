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
    "bg-[#E2E0E8] text-[#47454F] dark:bg-[#2B2936] dark:text-[#C9C7D1]",
  code:
    "border border-[#C9C7D1] bg-[#F5F5F5] font-mono text-[#000000] dark:border-[#3E3B4D] dark:bg-[#22202B] dark:text-white",
  format:
    "bg-[#E2E0E8] text-[#47454F] dark:bg-[#2B2936] dark:text-[#C9C7D1]",
  info:
    "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]",
  accent:
    "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]",
  success:
    "bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6]",
  warning:
    "bg-[#FBF0D9] text-[#855400] dark:bg-[#855400]/28 dark:text-[#F2BD55]",
  danger:
    "bg-[#FCE9E7] text-[#B3261E] dark:bg-[#B3261E]/26 dark:text-[#FF9389]",
};

export interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

/**
 * RISE IELTS Brand Identity 2.0 Metadata Chip.
 * Compact rectangular badge in sentence case with WCAG-verified purple-tinted neutral or status fills.
 */
export function Badge({ children, variant = "neutral", className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 text-xs font-medium leading-[18px] whitespace-nowrap",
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
