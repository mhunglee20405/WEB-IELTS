import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-col gap-3 border-b border-black/10 pb-3.5 sm:flex-row sm:items-end sm:justify-between dark:border-white/12",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[#0A0A0A] sm:text-3xl dark:text-white">
          {title}
        </h1>
        {subtitle ? (
          <p className="text-xs font-normal leading-relaxed text-[#525252] sm:text-sm dark:text-[#A3A3A3]">
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
