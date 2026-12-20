"use client";

import { useEffect } from "react";

const INTERACTIVE_SELECTOR = [
  "button:not(:disabled)",
  "a[href]",
  "summary",
  "label:has(input[type='checkbox']:not(:disabled))",
  "label:has(input[type='radio']:not(:disabled))",
].join(", ");

/**
 * Lightweight event-delegated click ripple & tactile feedback listener.
 * Spawns a GPU-accelerated radial ripple at the exact pointer coordinates on any
 * interactive control across all portals and cleans up immediately on animationend.
 * Automatically disabled when `prefers-reduced-motion: reduce` is active.
 */
export function ClickRippleListener() {
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const origin = event.target;
      if (!(origin instanceof Element)) return;

      const target = origin.closest<HTMLElement>(INTERACTIVE_SELECTOR);
      if (!target || target.querySelector("[data-rise-logo]")) return;

      // Skip inline text links that have no box/padding so prose links stay clean
      const computed = window.getComputedStyle(target);
      if (computed.display === "inline") return;

      const rect = target.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const prevPos = computed.position;
      const prevOverflow = computed.overflow;
      const restorePosition = prevPos === "static";
      const restoreOverflow = prevOverflow === "visible";

      if (restorePosition) {
        target.style.position = "relative";
      }
      if (restoreOverflow) {
        target.style.overflow = "hidden";
      }

      const size = Math.min(Math.max(rect.width, rect.height) * 1.85, 280);
      const x = event.clientX - rect.left - size / 2;
      const y = event.clientY - rect.top - size / 2;

      const ripple = document.createElement("span");
      ripple.setAttribute("aria-hidden", "true");
      ripple.className = "lms-click-ripple";
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${x}px`;
      ripple.style.top = `${y}px`;

      const cleanup = () => {
        ripple.remove();
        if (!target.querySelector(".lms-click-ripple")) {
          if (restorePosition) target.style.position = "";
          if (restoreOverflow) target.style.overflow = "";
        }
      };

      ripple.addEventListener("animationend", cleanup, { once: true });
      window.setTimeout(cleanup, 520);
      target.appendChild(ripple);
    };

    document.addEventListener("pointerdown", handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, []);

  return null;
}
