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

function deriveOffsetMs(
  expiresMs: number,
  srvTime?: string,
  remSeconds?: number,
): number {
  if (typeof remSeconds === "number" && Number.isFinite(remSeconds) && Number.isFinite(expiresMs)) {
    return expiresMs - remSeconds * 1000 - Date.now();
  }
  if (srvTime) {
    const parsedSrv = Date.parse(srvTime);
    if (Number.isFinite(parsedSrv)) {
      return parsedSrv - Date.now();
    }
  }
  return 0;
}

function computeRemainingSeconds(
  expiresMs: number,
  srvTime?: string,
  initRemaining?: number,
): number {
  if (typeof initRemaining === "number" && Number.isFinite(initRemaining)) {
    return Math.max(0, Math.floor(initRemaining));
  }
  if (Number.isFinite(expiresMs)) {
    const offsetMs = deriveOffsetMs(expiresMs, srvTime, undefined);
    return Math.max(0, Math.floor((expiresMs - (Date.now() + offsetMs)) / 1000));
  }
  return 0;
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
  const offsetMsRef = useRef<number>(
    deriveOffsetMs(expiresMs, serverTime, initialRemainingSeconds),
  );
  const hasFiredExpireRef = useRef(false);

  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    computeRemainingSeconds(expiresMs, serverTime, initialRemainingSeconds),
  );

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    offsetMsRef.current = deriveOffsetMs(expiresMs, serverTime, initialRemainingSeconds);
    hasFiredExpireRef.current = false;
  }, [expiresMs, serverTime, initialRemainingSeconds]);

  useEffect(() => {
    if (!active) return;

    const tick = () => {
      const next = Number.isFinite(expiresMs)
        ? Math.max(0, Math.floor((expiresMs - (Date.now() + offsetMsRef.current)) / 1000))
        : Math.max(0, initialRemainingSeconds ?? 0);
      setRemainingSeconds(next);
      if (next <= 0 && !hasFiredExpireRef.current) {
        hasFiredExpireRef.current = true;
        onExpireRef.current?.();
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        tick();
      }
    };

    const initTimer = window.setTimeout(tick, 0);
    const intervalId = window.setInterval(tick, 1000);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(intervalId);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [active, expiresMs, initialRemainingSeconds]);

  const syncServerClock = useCallback(
    (nextServerTime: string, nextRemainingSeconds?: number) => {
      offsetMsRef.current = deriveOffsetMs(expiresMs, nextServerTime, nextRemainingSeconds);
      const updated = Number.isFinite(expiresMs)
        ? Math.max(0, Math.floor((expiresMs - (Date.now() + offsetMsRef.current)) / 1000))
        : Math.max(0, nextRemainingSeconds ?? 0);
      setRemainingSeconds(updated);
      if (updated <= 0 && active && !hasFiredExpireRef.current) {
        hasFiredExpireRef.current = true;
        onExpireRef.current?.();
      }
    },
    [active, expiresMs],
  );

  return {
    remainingSeconds,
    formatted: formatExamDurationSeconds(remainingSeconds),
    isWarningLow: remainingSeconds > 0 && remainingSeconds <= 300,
    isCritical: remainingSeconds > 0 && remainingSeconds <= 60,
    isExpired: remainingSeconds <= 0,
    syncServerClock,
  };
}
