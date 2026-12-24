"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Headphones, RefreshCw } from "lucide-react";
import { resolveBackendMediaUrl } from "@/lib/api/client";
import { mediaApi } from "@/lib/api/endpoints/media";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { studentKeys } from "@/lib/api/query-keys";
import type {
  ExamQuestionReviewItem,
  ExamReviewPart,
} from "@/lib/api/types";
import { isMockApiMode } from "@/lib/env";
import {
  COMPLETION_QUESTION_TYPES,
  EXAM_QUESTION_TYPE_SHORT_LABELS,
  formatReviewChoiceDisplay,
  isAnsweredValue,
  parseListeningTranscriptSegments,
} from "@/lib/exam/question-meta";
import { isSafeAudioStreamUrl } from "@/lib/sanitize/html";
import { cn } from "@/lib/utils/cn";

export interface ExamListeningReviewSplitProps {
  parts: ExamReviewPart[];
  items: ExamQuestionReviewItem[];
  reviewFilter: "ALL" | "WRONG_ONLY";
  onFilterChange: (next: "ALL" | "WRONG_ONLY") => void;
  selectedQuestionNumber: number | null;
  selectedPartId: string;
  onSelectPartId: (partId: string) => void;
  onSelectQuestionNumber: (questionNumber: number, partId?: string) => void;
}

const CHAMFER_16 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-16px),calc(100%-16px)_100%,0_100%)]";
const CHAMFER_6 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-6px),calc(100%-6px)_100%,0_100%)]";

function formatMmSs(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function resolveQuestionNo(item: ExamQuestionReviewItem, fallback: number): number {
  const legacyNo = (item as { number?: number }).number;
  return item.questionNumber ?? legacyNo ?? fallback;
}

function resolveCorrectDisplay(item: ExamQuestionReviewItem): {
  primary: string;
  acceptedNote: string | null;
} {
  const isSingleCompletion =
    (Boolean(item.questionType) && COMPLETION_QUESTION_TYPES.has(item.questionType)) ||
    item.questionType === "SHORT_ANSWER";

  if (
    isSingleCompletion &&
    item.acceptedAnswers &&
    item.acceptedAnswers.length > 0
  ) {
    const primary = formatReviewChoiceDisplay(item.acceptedAnswers[0], item.options, "—");
    const acceptedNote =
      item.acceptedAnswers.length > 1
        ? item.acceptedAnswers
            .map((a) => (a === "NOT_GIVEN" ? "NOT GIVEN" : a))
            .join(" / ")
        : null;
    return { primary, acceptedNote };
  }

  if (Array.isArray(item.correctAnswer)) {
    if (item.questionType !== "MULTIPLE_CHOICE_MULTIPLE") {
      return {
        primary: formatReviewChoiceDisplay(item.correctAnswer[0] ?? null, item.options, "—"),
        acceptedNote: null,
      };
    }
    return {
      primary: formatReviewChoiceDisplay(item.correctAnswer, item.options, "—"),
      acceptedNote: null,
    };
  }

  return {
    primary: formatReviewChoiceDisplay(item.correctAnswer ?? null, item.options, "—"),
    acceptedNote: null,
  };
}

export function ExamListeningReviewSplit({
  parts,
  items,
  reviewFilter,
  onFilterChange,
  selectedQuestionNumber,
  selectedPartId,
  onSelectPartId,
  onSelectQuestionNumber,
}: ExamListeningReviewSplitProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const txBoxRef = useRef<HTMLDivElement>(null);
  const autoRetriedAssetRef = useRef<string | null>(null);
  const [pendingSeek, setPendingSeek] = useState<{
    partId: string;
    time: number;
    autoPlay: boolean;
  } | null>(null);

  const activePart = useMemo(
    () => parts.find((p) => p.id === selectedPartId) ?? parts[0],
    [parts, selectedPartId],
  );

  const activePartId = activePart?.id ?? "";
  const assetId = activePart?.audioAsset?.assetId ?? "";
  const directUrl = activePart?.audioAsset?.playbackUrl ?? "";
  const mediaKey = `${activePartId}:${assetId || directUrl}`;
  const needsSignedFetch = Boolean(assetId) && !directUrl;

  const [currentTime, setCurrentTime] = useState(0);
  const [measuredDuration, setMeasuredDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [streamErrorKey, setStreamErrorKey] = useState<string | null>(null);

  const playbackQuery = useQuery({
    queryKey: studentKeys.audioPlayback(assetId),
    queryFn: () => mediaApi.getAudioPlayback(assetId),
    enabled: needsSignedFetch,
    staleTime: 60_000,
  });

  const rawStreamUrl = resolveBackendMediaUrl(
    directUrl || playbackQuery.data?.streamUrl || "",
  );
  const safeStreamUrl =
    rawStreamUrl && isSafeAudioStreamUrl(rawStreamUrl, isMockApiMode())
      ? rawStreamUrl
      : "";

  const [prevPartKey, setPrevPartKey] = useState(activePartId);
  const [prevStreamUrl, setPrevStreamUrl] = useState(safeStreamUrl);
  if (activePartId !== prevPartKey) {
    setPrevPartKey(activePartId);
    setCurrentTime(
      pendingSeek && pendingSeek.partId === activePartId ? pendingSeek.time : 0,
    );
    setIsPlaying(false);
  }
  if (safeStreamUrl !== prevStreamUrl) {
    setPrevStreamUrl(safeStreamUrl);
    setMeasuredDuration(0);
  }

  useEffect(() => {
    const el = audioRef.current;
    return () => {
      el?.pause();
    };
  }, [activePartId, safeStreamUrl]);

  const parsedByPartId = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof parseListeningTranscriptSegments>
    >();
    for (const p of parts) {
      map.set(p.id, parseListeningTranscriptSegments(p.transcript));
    }
    return map;
  }, [parts]);

  // Map questionNumber -> { partId, timestampSeconds, timestampLabel }
  const questionCueMap = useMemo(() => {
    const map = new Map<
      number,
      {
        partId: string;
        timestampSeconds: number | null;
        timestampLabel: string | null;
      }
    >();
    for (const p of parts) {
      const segs = parsedByPartId.get(p.id) ?? [];
      for (const seg of segs) {
        for (const chunk of seg.chunks) {
          if (chunk.type === "answer" && !map.has(chunk.questionNumber)) {
            map.set(chunk.questionNumber, {
              partId: p.id,
              timestampSeconds: seg.timestampSeconds,
              timestampLabel: seg.timestampLabel,
            });
          }
        }
      }
    }
    return map;
  }, [parts, parsedByPartId]);

  const activeSegments = useMemo(
    () => (activePart ? (parsedByPartId.get(activePart.id) ?? []) : []),
    [activePart, parsedByPartId],
  );

  const hasTimestamps = useMemo(
    () => activeSegments.some((s) => s.timestampSeconds !== null),
    [activeSegments],
  );

  const maxSegmentSec = useMemo(() => {
    let max = 0;
    for (const s of activeSegments) {
      if (s.timestampSeconds !== null && s.timestampSeconds > max) {
        max = s.timestampSeconds;
      }
    }
    return max;
  }, [activeSegments]);

  const totalDuration =
    measuredDuration ||
    activePart?.audioAsset?.durationSeconds ||
    playbackQuery.data?.durationSeconds ||
    (maxSegmentSec > 0 ? maxSegmentSec + 30 : 0);

  const activeSegmentIndex = useMemo(() => {
    if (!hasTimestamps) return -1;
    let currentIdx = -1;
    for (let i = 0; i < activeSegments.length; i++) {
      const ts = activeSegments[i]?.timestampSeconds;
      if (ts !== null && ts !== undefined && currentTime >= ts) {
        currentIdx = i;
      }
    }
    return currentIdx;
  }, [activeSegments, currentTime, hasTimestamps]);

  useEffect(() => {
    if (!pendingSeek || pendingSeek.partId !== activePartId) return;
    const el = audioRef.current;
    if (!el || !safeStreamUrl) {
      return;
    }
    const { time, autoPlay } = pendingSeek;
    setPendingSeek(null);
    setCurrentTime(time);
    try {
      el.currentTime = time;
    } catch {
      // Ignore jsdom / pre-metadata seek errors; state still updates
    }
    if (autoPlay) {
      void el
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }, [activePartId, pendingSeek, safeStreamUrl]);

  const seekToTime = (nextSeconds: number, autoPlay = false) => {
    const upperBound = totalDuration > 0 ? totalDuration : Math.max(nextSeconds, 0);
    const clamped = Math.max(0, Math.min(upperBound, nextSeconds));
    setCurrentTime(clamped);
    const el = audioRef.current;
    if (el) {
      try {
        el.currentTime = clamped;
      } catch {
        // Ignore pre-metadata seek exception
      }
      if (autoPlay) {
        void el
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setIsPlaying(false));
      }
    }
  };

  const scrollTranscriptSpanIntoView = (questionNumber: number) => {
    setTimeout(() => {
      const box = txBoxRef.current;
      const span = document.getElementById(`tx-${questionNumber}`);
      if (box && span) {
        box.scrollTop = Math.max(0, span.offsetTop - 110);
      }
    }, 25);
  };

  const handleQuestionFocus = (
    item: ExamQuestionReviewItem,
    qNo: number,
    autoPlay: boolean,
  ) => {
    const cue = questionCueMap.get(qNo);
    const targetPartId = cue?.partId ?? item.partId ?? activePart?.id ?? "";
    onSelectQuestionNumber(qNo, targetPartId || undefined);

    const targetTimestamp = cue?.timestampSeconds ?? null;
    if (targetPartId && activePart && targetPartId !== activePart.id) {
      if (targetTimestamp !== null) {
        setPendingSeek({ partId: targetPartId, time: targetTimestamp, autoPlay });
        setCurrentTime(targetTimestamp);
      } else if (autoPlay) {
        setPendingSeek({ partId: targetPartId, time: 0, autoPlay: true });
      } else {
        setPendingSeek(null);
      }
      onSelectPartId(targetPartId);
    } else if (targetTimestamp !== null) {
      seekToTime(targetTimestamp, autoPlay);
    } else if (autoPlay) {
      seekToTime(currentTime, true);
    }

    scrollTranscriptSpanIntoView(qNo);
  };

  const handleTogglePlay = () => {
    const el = audioRef.current;
    if (isPlaying) {
      el?.pause();
      setIsPlaying(false);
      return;
    }
    if (!el || !safeStreamUrl) {
      return;
    }
    void el
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  };

  const handleManualAudioRetry = () => {
    setStreamErrorKey(null);
    autoRetriedAssetRef.current = null;
    if (needsSignedFetch) {
      void playbackQuery.refetch();
    } else {
      audioRef.current?.load();
    }
  };

  const wrongCount = useMemo(
    () => items.filter((i) => !i.isCorrect).length,
    [items],
  );
  const filteredItems = useMemo(
    () =>
      reviewFilter === "WRONG_ONLY"
        ? items.filter((i) => !i.isCorrect)
        : items,
    [items, reviewFilter],
  );

  const showAudioControls =
    Boolean(activePart?.audioAsset) || totalDuration > 0 || hasTimestamps;

  return (
    <section
      id="dap-an"
      aria-label="Đáp án và transcript"
      className={cn(
        "flex flex-col gap-5 bg-white p-6 text-black dark:border dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
        CHAMFER_16,
      )}
    >
      {/* Header & Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-[20px] leading-[28px] font-semibold tracking-[-0.025em]">
          Đáp án và transcript
        </h2>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onFilterChange("ALL")}
            className={cn(
              "min-h-10 cursor-pointer border px-4 py-2 text-sm font-medium transition-colors",
              reviewFilter === "ALL"
                ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                : "border-[#C9C7D1] bg-white text-black hover:border-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white",
            )}
          >
            Tất cả ({items.length})
          </button>
          <button
            type="button"
            onClick={() => onFilterChange("WRONG_ONLY")}
            className={cn(
              "min-h-10 cursor-pointer border px-4 py-2 text-sm font-medium transition-colors",
              reviewFilter === "WRONG_ONLY"
                ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black"
                : "border-[#C9C7D1] bg-white text-black hover:border-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-white",
            )}
          >
            Chỉ câu sai ({wrongCount})
          </button>
        </div>
      </div>

      {/* 2-Column Split: Questions (11fr) | Sticky Player + Transcript (9fr) */}
      <div className="grid grid-cols-1 items-start gap-6 [overflow-wrap:anywhere] lg:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
        {/* Left: Question Rows */}
        <div className="flex flex-col" data-testid="answer-review-list">
          {filteredItems.length === 0 ? (
            <div className="border border-dashed border-[#C9C7D1] bg-[#F5F5F5] px-5 py-8 text-center text-sm text-[#47454F] dark:border-[#3E3B4D] dark:bg-[#22202B] dark:text-[#C9C7D1]">
              Không có câu sai nào ở bộ lọc hiện tại.
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const qNo = resolveQuestionNo(item, idx + 1);
              const isBlank = !item.isCorrect && !isAnsweredValue(item.studentAnswer);
              const isSelected = selectedQuestionNumber === qNo;
              const mineText = formatReviewChoiceDisplay(
                item.studentAnswer,
                item.options,
                "(bỏ trống)",
              );
              const { primary: corrText, acceptedNote } = resolveCorrectDisplay(item);
              const cue = questionCueMap.get(qNo);
              const itemPart = parts.find((p) => p.id === item.partId) ?? activePart;
              const canPlayCue =
                Boolean(cue?.timestampLabel) || Boolean(itemPart?.audioAsset);

              return (
                <article
                  key={item.questionId}
                  id={`q-${qNo}`}
                  onClick={() => handleQuestionFocus(item, qNo, false)}
                  className={cn(
                    "cursor-pointer border-t border-[#E2E0E8] px-3 py-4 transition-colors hover:bg-[#F5F5F5] target:bg-[#ECE9FD] dark:border-[#2B2936] dark:hover:bg-[#22202B] dark:target:bg-[#5538EE]/20",
                    isSelected &&
                      "bg-[#F5F5F5] shadow-[inset_3px_0_0_#000000] dark:bg-[#22202B] dark:shadow-[inset_3px_0_0_#A998FF]",
                  )}
                >
                  <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[28px_minmax(0,1fr)_auto]">
                    <span
                      className={cn(
                        "inline-flex h-7 w-7 items-center justify-center text-[13px] font-bold tabular-nums",
                        isSelected
                          ? "bg-black text-white dark:bg-[#A998FF] dark:text-black"
                          : "bg-[#F5F5F5] text-black dark:bg-[#2B2936] dark:text-white",
                      )}
                    >
                      {qNo}
                    </span>

                    <div className="col-span-2 row-start-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1 sm:row-start-auto">
                      <div className="whitespace-pre-line text-[15px] leading-6 font-semibold">
                        {item.prompt}
                      </div>

                      <div className="text-xs text-[#66636F] dark:text-[#A5A2B2]">
                        {EXAM_QUESTION_TYPE_SHORT_LABELS[item.questionType] ??
                          item.questionType}
                      </div>

                      <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-y-0.5 text-sm leading-[22px]">
                        {!item.isCorrect && (
                          <>
                            <span className="text-[#66636F] dark:text-[#A5A2B2]">
                              Bạn chọn
                            </span>
                            <span
                              className={cn(
                                "font-semibold",
                                isBlank
                                  ? "text-[#66636F] dark:text-[#A5A2B2]"
                                  : "line-through",
                              )}
                            >
                              {mineText}
                            </span>
                          </>
                        )}
                        <span className="text-[#66636F] dark:text-[#A5A2B2]">Đáp án</span>
                        <span className="font-semibold">
                          {corrText}
                          {acceptedNote && (
                            <span className="ml-1.5 text-xs font-normal text-[#66636F] dark:text-[#A5A2B2]">
                              (Chấp nhận: {acceptedNote})
                            </span>
                          )}
                        </span>
                      </div>

                      {item.explanation && (
                        <div className="text-sm leading-[22px] text-[#47454F] dark:text-[#C9C7D1]">
                          {item.explanation}
                        </div>
                      )}

                      {canPlayCue && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuestionFocus(item, qNo, true);
                          }}
                          className="mt-1 inline-flex cursor-pointer items-center gap-1.5 self-start border border-black bg-white px-3 py-1.5 text-[13px] font-semibold text-black hover:bg-[#F5F5F5] dark:border-[#C9C7D1] dark:bg-[#17161C] dark:text-white dark:hover:bg-[#2B2936]"
                        >
                          <span aria-hidden="true">▸</span>
                          <span>Nghe lại đoạn này</span>
                          {cue?.timestampLabel && (
                            <span className="font-normal text-[#66636F] tabular-nums dark:text-[#A5A2B2]">
                              {cue.timestampLabel}
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <span
                      className={cn(
                        "justify-self-end px-2.5 py-1 text-[13px] font-medium whitespace-nowrap",
                        CHAMFER_6,
                        item.isCorrect
                          ? "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]"
                          : isBlank
                            ? "bg-[#E2E0E8] text-[#47454F] dark:bg-[#2B2936] dark:text-[#C9C7D1]"
                            : "bg-white text-black shadow-[inset_0_0_0_1px_#000000] dark:bg-[#17161C] dark:text-white dark:shadow-[inset_0_0_0_1px_#FFFFFF]",
                      )}
                    >
                      {item.isCorrect ? "✓ Đúng" : isBlank ? "– Bỏ trống" : "✕ Sai"}
                    </span>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Right: Sticky Audio Bar + Transcript */}
        <div className="flex min-w-0 max-h-[calc(100vh-48px)] flex-col border border-black bg-white lg:sticky lg:top-6 dark:border-[#3E3B4D] dark:bg-[#17161C]">
          {/* Section Switcher Tabs (when multiple sections exist) */}
          {parts.length > 1 && (
            <div
              role="tablist"
              aria-label="Danh sách section transcript"
              className="flex flex-wrap gap-1 border-b border-[#2C2B33] bg-[#17161C] px-3 py-2"
            >
              {parts.map((part) => {
                const isSelected = (activePart?.id ?? "") === part.id;
                return (
                  <button
                    key={part.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onSelectPartId(part.id)}
                    className={cn(
                      "inline-flex min-h-8 cursor-pointer items-center gap-1.5 px-2.5 py-1 text-xs font-semibold transition-colors",
                      CHAMFER_6,
                      isSelected
                        ? "bg-[#5538EE] text-white"
                        : "bg-transparent text-[#C9C7D1] hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Section {part.partNumber}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Black Control Bar */}
          <div className="flex shrink-0 flex-col gap-2.5 bg-black px-4 py-3 text-white">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <span className="truncate text-[15px] font-semibold">
                Transcript · {activePart?.title ?? "Listening"}
              </span>
              {showAudioControls && (
                <span className="shrink-0 text-[13px] text-[#C9C7D1] tabular-nums">
                  {formatMmSs(currentTime)} / {formatMmSs(totalDuration)}
                </span>
              )}
            </div>

            {showAudioControls && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => seekToTime(currentTime - 5, false)}
                  className="h-9 shrink-0 cursor-pointer border border-[#47454F] bg-transparent px-2.5 text-[13px] font-semibold text-white hover:border-white"
                >
                  <span>−5s</span>
                  <span className="sr-only"> (Lùi 5 giây)</span>
                </button>
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? "Tạm dừng" : "Phát"}
                  className="h-9 w-10 shrink-0 cursor-pointer border-0 bg-white text-sm font-bold text-black hover:bg-[#E2E0E8]"
                >
                  <span aria-hidden="true">{isPlaying ? "II" : "▶"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => seekToTime(currentTime + 5, false)}
                  className="h-9 shrink-0 cursor-pointer border border-[#47454F] bg-transparent px-2.5 text-[13px] font-semibold text-white hover:border-white"
                >
                  <span>+5s</span>
                  <span className="sr-only"> (Tới 5 giây)</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={totalDuration > 0 ? totalDuration : 100}
                  value={Math.min(totalDuration > 0 ? totalDuration : 100, currentTime)}
                  onChange={(e) => seekToTime(Number(e.target.value), false)}
                  aria-label="Tua audio"
                  className="min-w-16 flex-1 cursor-pointer accent-[#A998FF]"
                />
              </div>
            )}

            {/* Hidden Native HTML5 Audio Element */}
            {safeStreamUrl && !playbackQuery.isError && (
              <audio
                ref={audioRef}
                preload="metadata"
                src={safeStreamUrl}
                className="sr-only"
                onLoadedMetadata={(e) => {
                  const dur = e.currentTarget.duration;
                  if (Number.isFinite(dur) && dur > 0) {
                    setMeasuredDuration(dur);
                  }
                  if (currentTime > 0 && Number.isFinite(dur) && currentTime < dur) {
                    e.currentTarget.currentTime = currentTime;
                  }
                }}
                onPlay={() => {
                  setStreamErrorKey(null);
                  setIsPlaying(true);
                }}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onEnded={() => setIsPlaying(false)}
                onError={() => {
                  setIsPlaying(false);
                  if (needsSignedFetch && autoRetriedAssetRef.current !== assetId) {
                    autoRetriedAssetRef.current = assetId;
                    void playbackQuery.refetch();
                    return;
                  }
                  setStreamErrorKey(mediaKey);
                }}
              />
            )}

            {(playbackQuery.isError ||
              (Boolean(assetId || directUrl) && streamErrorKey === mediaKey)) && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 border border-[#FF9389]/40 bg-[#2B2936] px-2.5 py-1.5 text-xs text-[#FF9389]"
              >
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {playbackQuery.isError
                      ? getFriendlyErrorMessage(playbackQuery.error)
                      : "Không thể phát audio từ liên kết hiện tại."}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleManualAudioRetry}
                  className="inline-flex cursor-pointer items-center gap-1 border border-white/30 px-2 py-0.5 text-white hover:bg-white/10"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Thử tải lại
                </button>
              </div>
            )}
          </div>

          {/* Scrollable Transcript Box */}
          <div
            id="tx-box"
            ref={txBoxRef}
            className="relative min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-4"
          >
            {activeSegments.length === 0 ? (
              <p className="py-4 text-sm text-[#66636F] italic dark:text-[#A5A2B2]">
                Chưa có bản ghi âm lời thoại cho phần này.
              </p>
            ) : (
              activeSegments.map((seg, segIdx) => {
                const isCurrentSeg =
                  segIdx === activeSegmentIndex && (isPlaying || currentTime > 0);
                return (
                  <div
                    key={seg.index}
                    className={cn(
                      "border-l-[3px] py-2.5 pl-2",
                      seg.timestampLabel !== null &&
                        "grid grid-cols-[44px_minmax(0,1fr)] gap-2",
                      isCurrentSeg ? "border-[#5538EE]" : "border-transparent",
                    )}
                  >
                    {seg.timestampLabel !== null && seg.timestampSeconds !== null && (
                      <button
                        type="button"
                        onClick={() => seekToTime(seg.timestampSeconds!, true)}
                        aria-label={`Nghe từ ${seg.timestampLabel}`}
                        className="cursor-pointer self-start border-0 bg-transparent p-0 text-left text-xs leading-6 font-semibold text-[#66636F] tabular-nums hover:text-black hover:underline dark:text-[#A5A2B2] dark:hover:text-white"
                      >
                        {seg.timestampLabel}
                      </button>
                    )}

                    <p className="m-0 text-[15px] leading-[26px] whitespace-pre-line">
                      {seg.chunks.map((chunk, chunkIdx) => {
                        if (chunk.type === "text") {
                          return <span key={chunkIdx}>{chunk.text}</span>;
                        }
                        const isChunkSelected =
                          selectedQuestionNumber === chunk.questionNumber;
                        return (
                          <span
                            key={chunkIdx}
                            id={`tx-${chunk.questionNumber}`}
                            className={cn(
                              "px-0.5 py-0.5",
                              isChunkSelected
                                ? "bg-[#ECE9FD] font-semibold text-black ring-2 ring-[#5538EE] dark:bg-[#5538EE]/35 dark:text-white"
                                : "bg-[#A998FF]/22",
                            )}
                          >
                            <span
                              className={cn(
                                "mr-1.5 inline-block px-1.5 text-[11px] leading-4 font-bold align-[2px] text-white",
                                isChunkSelected ? "bg-[#3A22C4]" : "bg-black dark:bg-[#5538EE]",
                              )}
                            >
                              {chunk.questionNumber}
                            </span>
                            {chunk.text}
                          </span>
                        );
                      })}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
