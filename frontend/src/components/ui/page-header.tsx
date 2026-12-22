import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface PageHeaderProps {
  /** Optional Light-300 lead-in phrase rendered before the SemiBold-600 emphasis title (Brand 2.0 formula). */
  lead?: string;
  title: string;
  subtitle?: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ lead, title, description, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="text-[28px] leading-[38px] sm:text-4xl sm:leading-[44px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          {lead ? (
            <>
              <span className="font-light">{lead}</span>{" "}
            </>
          ) : null}
          <span>{title}</span>
        </h1>
        {description && <p className="mt-2 text-sm text-[var(--text-secondary)]">{description}</p>}
      </div>
      {actions ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5">{actions}</div> : null}
    </header>
  );
}
