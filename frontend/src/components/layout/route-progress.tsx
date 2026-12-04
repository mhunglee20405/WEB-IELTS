"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Top-edge GPU-composited route navigation progress bar.
 * Listens for internal anchor clicks to start a smooth progress sweep and
 * completes + fades out automatically as soon as `usePathname()` settles.
 */
export function RouteProgressBar() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<"idle" | "loading" | "completing">("idle");
  const [prevPath, setPrevPath] = useState(pathname);
  const timerRef = useRef<number | null>(null);
  const safetyRef = useRef<number | null>(null);

  if (prevPath !== pathname) {
    setPrevPath(pathname);
    if (phase === "loading") {
      setPhase("completing");
    }
  }

  useEffect(() => {
    if (phase !== "completing") return;
    const doneTimer = window.setTimeout(() => {
      setPhase("idle");
    }, 240);
    return () => window.clearTimeout(doneTimer);
  }, [phase]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      return;
    }

    const clearTimers = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (safetyRef.current !== null) {
        window.clearTimeout(safetyRef.current);
        safetyRef.current = null;
      }
    };

    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const originEl = event.target;
      if (!(originEl instanceof Element)) return;

      const anchor = originEl.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
        return;
      }

      try {
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;
        if (
          nextUrl.pathname === window.location.pathname &&
          nextUrl.search === window.location.search
        ) {
          return;
        }
        clearTimers();
        setPhase("loading");
        safetyRef.current = window.setTimeout(() => {
          setPhase("completing");
        }, 2800);
      } catch {
        // Ignore malformed URLs
      }
    };

    document.addEventListener("click", handleClick, { capture: true, passive: true });
    return () => {
      clearTimers();
      document.removeEventListener("click", handleClick, { capture: true });
    };
  }, []);

  if (phase === "idle") {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2.5px] overflow-hidden"
    >
      <div
        className={
          phase === "loading"
            ? "lms-route-bar lms-route-bar--loading h-full w-full origin-left"
            : "lms-route-bar lms-route-bar--done h-full w-full origin-left"
        }
      />
    </div>
  );
}
