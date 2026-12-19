"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ExamResultResponse } from "@/lib/api/types";
import { formatExamDurationSeconds } from "@/lib/exam/question-meta";
import { cn } from "@/lib/utils/cn";

export interface CbtScoreRingPopoverProps {
  result: ExamResultResponse;
  attemptOrdinal?: number;
}

export function CbtScoreRingPopover({
  result,
  attemptOrdinal,
}: CbtScoreRingPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const showBand =
    result.ieltsBandEstimate !== null &&
    result.ieltsBandEstimate !== undefined &&
    (result.skill === "READING" || result.skill === "LISTENING");

  const headlineValue = showBand
    ? `${result.ieltsBandEstimate!.toFixed(1)} Band`
    : `${result.correctCount}/${result.totalQuestions}`;

  const ringLabel = showBand
    ? result.ieltsBandEstimate!.toFixed(1)
    : `${Math.round(result.scorePercent)}%`;

  const blankFromCells = (result.questionCells ?? []).filter(
    (c) => c.status === "blank",
  ).length;
  const total = Math.max(0, result.totalQuestions);
  const correct = Math.max(0, result.correctCount);
  const blank = Math.min(Math.max(0, total - correct), blankFromCells);
  const wrong = Math.max(0, total - correct - blank);

  const clampedPercent = Math.min(100, Math.max(0, result.scorePercent));
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedPercent / 100);
  const displayAttemptNo = attemptOrdinal ?? result.attemptNumber ?? 1;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="cbt-score-ring-trigger"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className="rise-chamfer-6 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-none border border-white/25 bg-[#17161C] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:border-[#A998FF]"
      >
        <span className="font-mono tabular-nums">{headlineValue}</span>
        <span
          className={cn(
            "px-1.5 py-0.5 text-[11px] font-semibold",
            result.passed
              ? "bg-[#5538EE] text-white"
              : "bg-white/15 text-[#E2E0E8]",
          )}
        >
          {result.passed ? "Đạt" : "Chưa đạt"}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-[#C9C7D1] transition-transform",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Chi tiết kết quả bài làm"
          data-testid="cbt-score-ring-popover"
          className="rise-chamfer-16 absolute left-1/2 top-11 z-50 w-72 -translate-x-1/2 border border-[var(--border-strong)] bg-[var(--surface-card)] p-4 text-[var(--text-primary)] shadow-2xl"
        >
          <div className="flex items-center gap-4">
            <div className="relative h-24 w-24 shrink-0">
              <svg
                viewBox="0 0 96 96"
                className="h-24 w-24 -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="8"
                />
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  stroke="var(--brand-primary)"
                  strokeWidth="8"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono text-lg leading-none font-bold tabular-nums">
                  {ringLabel}
                </span>
                {showBand && (
                  <span className="mt-0.5 text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Band
                  </span>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-1 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {result.passed ? "Đạt yêu cầu" : "Chưa đạt yêu cầu"}
              </p>
              <p className="font-mono text-[var(--text-secondary)] tabular-nums">
                {Math.round(result.scorePercent)}% ({correct}/{total})
              </p>
              <p className="text-[var(--text-muted)]">Lần làm thứ {displayAttemptNo}</p>
            </div>
          </div>

          <div className="mt-4 space-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Kết quả đúng</span>
              <span className="font-semibold text-[var(--semantic-pass)] tabular-nums">
                Đúng {correct} câu
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Kết quả sai</span>
              <span className="font-semibold text-[var(--semantic-error)] tabular-nums">
                Sai {wrong} câu
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Chưa trả lời</span>
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                Bỏ trống {blank} câu
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
              <span className="text-[var(--text-secondary)]">Thời gian làm bài</span>
              <span className="font-mono font-semibold tabular-nums">
                {formatExamDurationSeconds(result.timeSpentSeconds)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
