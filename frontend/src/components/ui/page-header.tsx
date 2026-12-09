import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface PageHeaderProps {
  /** Optional Light-300 lead-in phrase rendered before the SemiBold-600 emphasis title (Brand 2.0 formula). */
  lead?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ lead, title, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-col gap-3 border-b border-[#E2E0E8] pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#2B2936]",
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-black dark:text-white">
          {lead ? (
            <>
              <span className="font-light">{lead}</span>{" "}
            </>
          ) : null}
          <span>{title}</span>
        </h1>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div> : null}
    </header>
  );
}
