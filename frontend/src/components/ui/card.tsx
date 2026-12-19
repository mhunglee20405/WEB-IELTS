import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: "article" | "section" | "div";
  interactive?: boolean;
  tone?: "surface" | "ink";
  children: ReactNode;
}

/**
 * RISE IELTS 4.0 Container Card:
 * 16px bottom-right chamfer, zero drop shadow, square border tokens, CSS variable surface, 24px internal padding.
 */
export function Card({
  as = "div",
  interactive = false,
  tone = "surface",
  className,
  children,
  ...props
}: CardProps) {
  const Component = as;
  return (
    <Component
      className={cn(
        "lms-card rounded-none",
        tone === "ink"
          ? "rise-chamfer-ink bg-[var(--night-card)] text-white"
          : "border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]",
        interactive && "lms-card-interactive",
        className,
      )}
      {...props}
    >
      {children}
    </Component>
  );
}

export interface CardFooterProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function CardFooter({ className, children, ...props }: CardFooterProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3.5",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
