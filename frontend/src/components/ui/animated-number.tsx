"use client";

import { useEffect, useState } from "react";

export interface AnimatedCountProps {
  value: number;
  durationMs?: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  className?: string;
}

function shouldSkipNumberAnimation(): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) {
    return true;
  }
  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return true;
  }
  return false;
}

/**
 * Smooth 60fps ease-out-expo numeric counter for KPI & score metrics.
 * Renders the exact target value immediately on SSR, jsdom tests, and
 * `prefers-reduced-motion` so automated tests and screen readers never flake.
 */
export function AnimatedCount({
  value,
  durationMs = 520,
  prefix = "",
  suffix = "",
  decimals = 0,
  className,
}: AnimatedCountProps) {
  const [displayValue, setDisplayValue] = useState<number>(() =>
    shouldSkipNumberAnimation() ? value : 0,
  );

  useEffect(() => {
    if (shouldSkipNumberAnimation()) {
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const target = Number.isFinite(value) ? value : 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / Math.max(120, durationMs));
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setDisplayValue(target * eased);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplayValue(target);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [value, durationMs]);

  const effective = shouldSkipNumberAnimation() ? value : displayValue;
  const formatted =
    decimals > 0 ? effective.toFixed(decimals) : String(Math.round(effective));

  return (
    <span className={className}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
