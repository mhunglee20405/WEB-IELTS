import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export type ButtonVariant = "primary" | "soft" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "rise-btn-diagonal border border-[#0A0A0A] bg-[#0A0A0A] text-white hover:bg-[#1F1F1F] dark:border-white dark:bg-white dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]",
  soft:
    "rounded-md border border-black/15 bg-[#F5F5F5] text-[#0A0A0A] hover:border-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white dark:border-white/15 dark:bg-[#1C1C1C] dark:text-white dark:hover:border-white dark:hover:bg-white dark:hover:text-[#0A0A0A]",
  secondary:
    "rounded-md border border-black/15 bg-white text-[#0A0A0A] hover:border-[#0A0A0A] hover:bg-[#EBEBEB] dark:border-white/15 dark:bg-[#141414] dark:text-white dark:hover:border-white/40 dark:hover:bg-[#1C1C1C]",
  ghost:
    "rounded-md border border-transparent bg-transparent text-[#0A0A0A] hover:bg-black/5 dark:text-white dark:hover:bg-white/10",
  danger:
    "rounded-md border border-[#DC2626] bg-white text-[#DC2626] hover:bg-[#DC2626] hover:text-white dark:bg-[#141414]",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-8 px-3 py-1 text-xs gap-1.5",
  md: "min-h-9 px-4 py-1.5 text-sm gap-1.5",
  lg: "min-h-11 px-5 py-2 text-sm gap-2",
};

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

export function buttonVariants({
  variant = "secondary",
  size = "md",
  fullWidth = false,
  className,
}: ButtonStyleOptions = {}): string {
  return cn(
    "inline-flex items-center justify-center font-semibold tracking-tight whitespace-nowrap select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A0A0A] dark:focus-visible:outline-[#CCFF00] disabled:cursor-not-allowed disabled:opacity-50",
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth && "w-full",
    className,
  );
}

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    ButtonStyleOptions {
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "secondary",
      size = "md",
      fullWidth = false,
      loading = false,
      disabled,
      className,
      type = "button",
      children,
      ...props
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={Boolean(disabled || loading)}
        aria-busy={loading || undefined}
        className={buttonVariants({ variant, size, fullWidth, className })}
        {...props}
      >
        {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);

Button.displayName = "Button";
