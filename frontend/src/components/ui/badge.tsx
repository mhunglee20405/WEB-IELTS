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
    "border-black/10 bg-[#F5F5F5] text-[#525252] dark:border-white/12 dark:bg-[#1C1C1C] dark:text-[#A3A3A3]",
  code:
    "border-black/15 bg-white font-mono text-[#0A0A0A] dark:border-white/15 dark:bg-[#141414] dark:text-white",
  format:
    "border-black/15 bg-white text-[#0A0A0A] dark:border-white/15 dark:bg-[#141414] dark:text-white",
  info:
    "border-black/15 bg-white text-[#0A0A0A] dark:border-white/15 dark:bg-[#141414] dark:text-white",
  accent:
    "border-[#0A0A0A] bg-[#0A0A0A] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]",
  success:
    "border-black/10 bg-white text-[#0A0A0A] shadow-[inset_3px_0_0_0_#16A34A] dark:border-white/12 dark:bg-[#141414] dark:text-white",
  warning:
    "border-black/10 bg-white text-[#0A0A0A] shadow-[inset_3px_0_0_0_#D97706] dark:border-white/12 dark:bg-[#141414] dark:text-white",
  danger:
    "border-black/10 bg-white text-[#0A0A0A] shadow-[inset_3px_0_0_0_#DC2626] dark:border-white/12 dark:bg-[#141414] dark:text-white",
};

export interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

export function Badge({ children, variant = "neutral", className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[12px] font-semibold tracking-[0.15em] uppercase leading-5 whitespace-nowrap",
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
