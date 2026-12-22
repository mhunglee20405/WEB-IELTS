import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export type ButtonVariant = "primary" | "soft" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "rise-chamfer-btn rise-chamfer-btn--primary rise-chamfer-8 rounded-none text-white",
  soft: "rise-chamfer-btn rise-chamfer-btn--dark rounded-none",
  secondary: "border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] rounded-none",
  ghost:
    "rounded-none border border-transparent bg-transparent text-[var(--accent-primary)] hover:bg-[var(--surface-muted)] hover:underline underline-offset-4",
  danger: "rise-chamfer-btn rise-chamfer-btn--danger rounded-none text-white",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-10 px-3.5 py-1.5 text-xs gap-1.5",
  md: "min-h-[44px] px-5 py-2.5 text-sm gap-2",
  lg: "min-h-12 px-6 py-2.5 text-sm gap-2",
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
    "inline-flex items-center justify-center rounded-none font-medium whitespace-nowrap select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed",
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
