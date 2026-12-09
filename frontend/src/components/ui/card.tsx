import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: "article" | "section" | "div";
  interactive?: boolean;
  tone?: "surface" | "ink";
  children: ReactNode;
}

/**
 * RISE IELTS Brand Identity 2.0 Container Card:
 * 16px bottom-right chamfer, zero drop shadow, White surface on Paper ground, 24px internal padding.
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
        "lms-card",
        tone === "ink" && "rise-chamfer-ink",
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
        "flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E0E8] pt-3.5 dark:border-[#2B2936]",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
