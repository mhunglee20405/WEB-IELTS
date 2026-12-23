"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatExamDurationSeconds } from "./question-meta";

export interface UseExamTimerOptions {
  expiresAt: string | null;
  serverTime?: string;
  initialRemainingSeconds?: number;
  active: boolean;
  onExpire?: () => void;
}

export interface UseExamTimerResult {
  remainingSeconds: number;
  formatted: string;
  isWarningLow: boolean;
  isCritical: boolean;
  isExpired: boolean;
  syncServerClock: (nextServerTime: string, nextRemainingSeconds?: number) => void;
}

// Anchor elapsed time to a monotonic clock. Wall-clock changes on the student's
// device must never shorten the attempt. Only use local time for legacy data.
function remainingMs(expiresMs: number, serverTime?: string, remaining?: number) {
  if (typeof remaining === "number" && Number.isFinite(remaining)) {
    return Math.max(0, remaining * 1000);
  }
  const serverMs = Date.parse(serverTime ?? "");
  return Number.isFinite(expiresMs)
    ? Math.max(0, expiresMs - (Number.isFinite(serverMs) ? serverMs : Date.now()))
    : 0;
}

export function useExamTimer({
  expiresAt,
  serverTime,
  initialRemainingSeconds,
  active,
  onExpire,
}: UseExamTimerOptions): UseExamTimerResult {
  const onExpireRef = useRef(onExpire);
  const expiresMs = useMemo(() => expiresAt ? Date.parse(expiresAt) : Number.NaN, [expiresAt]);
  const initialMs = remainingMs(expiresMs, serverTime, initialRemainingSeconds);
  const deadlineRef = useRef(0);
  const hasFiredExpireRef = useRef(false);
  const [remainingSeconds, setRemainingSeconds] = useState(() => Math.ceil(initialMs / 1000));

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  const tick = useCallback(() => {
    if (!active) return;
    const next = Math.max(0, Math.ceil((deadlineRef.current - performance.now()) / 1000));
    setRemainingSeconds(next);
    if (next === 0 && !hasFiredExpireRef.current) {
      hasFiredExpireRef.current = true;
      onExpireRef.current?.();
    }
  }, [active]);

  const syncServerClock = useCallback(
    (nextServerTime: string, nextRemainingSeconds?: number) => {
      const ms = remainingMs(expiresMs, nextServerTime, nextRemainingSeconds);
      deadlineRef.current = performance.now() + ms;
      if (ms > 0) hasFiredExpireRef.current = false;
      tick();
    },
    [expiresMs, tick],
  );

  useEffect(() => {
    if (!active) return;
    deadlineRef.current = performance.now() + remainingMs(expiresMs, serverTime, initialRemainingSeconds);
    hasFiredExpireRef.current = false;
    const wake = () => {
      if (document.visibilityState === "visible") tick();
    };
    const initTimer = window.setTimeout(tick, 0);
    const intervalId = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [active, expiresMs, initialRemainingSeconds, serverTime, tick]);

  return {
    remainingSeconds,
    formatted: formatExamDurationSeconds(remainingSeconds),
    isWarningLow: remainingSeconds > 0 && remainingSeconds <= 300,
    isCritical: remainingSeconds > 0 && remainingSeconds <= 60,
    isExpired: remainingSeconds <= 0,
    syncServerClock,
  };
}
