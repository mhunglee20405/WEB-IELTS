import { cn } from "@/lib/utils/cn";

export interface RiseLogoProps {
  size?: "sm" | "md" | "lg";
  showSubtext?: boolean;
  tone?: "light" | "dark" | "auto";
  className?: string;
}

const WORDMARK_HEIGHT: Record<"sm" | "md" | "lg", string> = {
  sm: "h-5",
  md: "h-6",
  lg: "h-8",
};

const SUBTEXT_SIZE: Record<"sm" | "md" | "lg", string> = {
  sm: "text-[9px] tracking-[0.42em]",
  md: "text-[10px] tracking-[0.48em]",
  lg: "text-xs tracking-[0.52em]",
};

/**
 * RISE IELTS Brand Identity 2.0 Wordmark.
 * Features the custom upward-right arrow integrated into the "R" letterform
 * and wide-tracked "I E L T S" sub-label (the only place wide tracking is permitted).
 */
export function RiseLogo({
  size = "md",
  showSubtext = false,
  tone = "light",
  className,
}: RiseLogoProps) {
  const colorClass =
    tone === "light"
      ? "text-white"
      : tone === "dark"
        ? "text-black"
        : "text-black dark:text-white";

  return (
    <span className={cn("inline-flex flex-col items-end select-none", colorClass, className)}>
      <svg
        viewBox="0 0 156 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={cn("w-auto", WORDMARK_HEIGHT[size])}
      >
        {/* Custom RISE "R" with rising diagonal arrow leg */}
        <path
          d="M4 3H28.5C35.2 3 39.5 6.8 39.5 12.6C39.5 17.2 36.6 20.6 31.8 21.8L40.5 34H30.8L23.4 22.8H16.2L9.2 34H1L13.4 15.2H26.4C29.1 15.2 30.8 14 30.8 12.1C30.8 10.2 29.1 9.1 26.4 9.1H4V3Z"
          fill="currentColor"
        />
        {/* I */}
        <rect x="48" y="3" width="8.5" height="31" fill="currentColor" />
        {/* S */}
        <path
          d="M65.5 24.4H73.8C74.3 27.1 76.9 28.4 81.2 28.4C85.1 28.4 87.6 27.1 87.6 25C87.6 23.1 86.1 22.1 82.1 21.5L76.3 20.6C69.7 19.6 66.2 16.6 66.2 11.7C66.2 5.9 71.5 2.4 79.9 2.4C88.3 2.4 93.8 6 94.6 12H86.4C85.8 9.5 83.4 8.2 79.7 8.2C76.2 8.2 74.1 9.5 74.1 11.4C74.1 13.2 75.7 14.1 79.4 14.7L85.3 15.6C92.3 16.7 95.6 19.6 95.6 24.7C95.6 30.8 90.1 34.6 81.1 34.6C71.5 34.6 66.1 30.8 65.5 24.4Z"
          fill="currentColor"
        />
        {/* E */}
        <path
          d="M104 3H134V9.4H112.5V15.3H131.5V21.5H112.5V27.6H134.8V34H104V3Z"
          fill="currentColor"
        />
        {/* Signature Rise Iris micro-accent dot */}
        <polygon points="142,24 152,24 148,34 138,34" fill="#5538EE" />
      </svg>
      {showSubtext ? (
        <span
          className={cn(
            "mt-1 pr-2 font-semibold leading-none uppercase",
            SUBTEXT_SIZE[size],
          )}
        >
          IELTS
        </span>
      ) : null}
    </span>
  );
}
