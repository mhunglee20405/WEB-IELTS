"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Headphones,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings,
  Square,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { resolveBackendMediaUrl } from "@/lib/api/client";
import { mediaApi } from "@/lib/api/endpoints/media";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { studentKeys } from "@/lib/api/query-keys";
import { isMockApiMode } from "@/lib/env";
import { isSafeAudioStreamUrl } from "@/lib/sanitize/html";
import type { ExamAudioAssetPublic } from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";

export interface ExamListeningPlayerProps {
  attemptId?: string;
  sectionTitle: string;
  audioAsset?: ExamAudioAssetPublic;
  disabled?: boolean;
  compact?: boolean;
  isActive?: boolean;
  attemptOrdinal?: number;
  strictExamMode?: boolean;
  isReviewMode?: boolean;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;
const LISTENING_PROGRESS_PREFIX = "ielts-listening-progress-v1:";

interface PersistedListeningProgress {
  playCount: number;
  currentTime: number;
}

function getListeningStorageKey(attemptId: string | undefined, assetId: string): string {
  return `${LISTENING_PROGRESS_PREFIX}${attemptId || "preview"}:${assetId}`;
}

function readListeningProgress(
  attemptId: string | undefined,
  assetId: string,
): PersistedListeningProgress | null {
  if (!assetId || typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(getListeningStorageKey(attemptId, assetId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedListeningProgress>;
    return {
      playCount:
        typeof parsed.playCount === "number" && Number.isFinite(parsed.playCount)
          ? Math.max(0, Math.floor(parsed.playCount))
          : 0,
      currentTime:
        typeof parsed.currentTime === "number" && Number.isFinite(parsed.currentTime)
          ? Math.max(0, parsed.currentTime)
          : 0,
    };
  } catch {
    return null;
  }
}

function writeListeningProgress(
  attemptId: string | undefined,
  assetId: string,
  state: PersistedListeningProgress,
): void {
  if (!assetId || typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(
      getListeningStorageKey(attemptId, assetId),
      JSON.stringify(state),
    );
  } catch {
    // Ignore sessionStorage quota errors
  }
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export function ExamListeningPlayer({
  attemptId,
  sectionTitle,
  audioAsset,
  disabled = false,
  compact = false,
  isActive = true,
  attemptOrdinal,
  strictExamMode,
  isReviewMode = false,
}: ExamListeningPlayerProps) {
  const assetId = audioAsset?.assetId ?? "";
  const scopeKey = `${attemptId || "preview"}:${assetId}`;

  const audioRef = useRef<HTMLAudioElement>(null);
  const soundCheckRef = useRef<HTMLAudioElement | null>(null);
  const initialSaved = readListeningProgress(attemptId, assetId);
  const lastAllowedTimeRef = useRef(initialSaved?.currentTime ?? 0);
  const autoRetriedScopeRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playCount, setPlayCount] = useState(() => initialSaved?.playCount ?? 0);
  const [noticeEntry, setNoticeEntry] = useState<{ assetId: string; text: string } | null>(null);
  const [streamErrorScope, setStreamErrorScope] = useState<string | null>(null);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isPlayingSoundCheck, setIsPlayingSoundCheck] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => initialSaved?.currentTime ?? 0);
  const [duration, setDuration] = useState(0);

  const [prevScopeKey, setPrevScopeKey] = useState(scopeKey);
  if (prevScopeKey !== scopeKey) {
    const hydrated = readListeningProgress(attemptId, assetId);
    setPrevScopeKey(scopeKey);
    setPlayCount(hydrated?.playCount ?? 0);
    setCurrentTime(hydrated?.currentTime ?? 0);
    setDuration(0);
    setIsPlaying(false);
  }

  const playbackNotice = noticeEntry?.assetId === assetId ? noticeEntry.text : null;
  const setPlaybackNotice = (text: string) => setNoticeEntry({ assetId, text });
  const needsSignedFetch = Boolean(assetId) && !audioAsset?.playbackUrl;

  const playbackQuery = useQuery({
    queryKey: studentKeys.audioPlayback(assetId),
    queryFn: () => mediaApi.getAudioPlayback(assetId),
    enabled: needsSignedFetch,
    staleTime: 60_000,
  });

  const rawStreamUrl = resolveBackendMediaUrl(
    audioAsset?.playbackUrl || playbackQuery.data?.streamUrl || "",
  );
  const resolvedUrl =
    rawStreamUrl && isSafeAudioStreamUrl(rawStreamUrl, isMockApiMode()) ? rawStreamUrl : "";
  const hasUnsafeUrl = Boolean(rawStreamUrl && !resolvedUrl);
  const hasStreamElementError = streamErrorScope === scopeKey;
  const hasAttemptPolicy =
    attemptOrdinal !== undefined || strictExamMode !== undefined || isReviewMode;
  const isStrictFirstAttempt =
    hasAttemptPolicy &&
    !isReviewMode &&
    (attemptOrdinal ?? 1) === 1 &&
    (Boolean(strictExamMode) || audioAsset?.allowSeek === false);
  const canSeekAndSkip = hasAttemptPolicy
    ? !isStrictFirstAttempt
    : audioAsset?.allowSeek ?? true;
  const showSkipControls = hasAttemptPolicy && canSeekAndSkip;
  const hideScrubSlider = isStrictFirstAttempt;
  const allowPause = audioAsset?.allowPause ?? true;
  const allowSeek = canSeekAndSkip;
  const maxPlayCount =
    hasAttemptPolicy && ((attemptOrdinal ?? 1) >= 2 || isReviewMode)
      ? null
      : audioAsset?.maxPlayCount ?? null;
  const isPlayLimitReached =
    maxPlayCount !== null && maxPlayCount > 0 && playCount >= maxPlayCount;

  const totalDuration =
    duration || audioAsset?.durationSeconds || playbackQuery.data?.durationSeconds || 0;
  const progressPercent =
    totalDuration > 0 ? Math.min(100, Math.max(0, (currentTime / totalDuration) * 100)) : 0;

  useEffect(() => {
    const hydrated = readListeningProgress(attemptId, assetId);
    lastAllowedTimeRef.current = hydrated?.currentTime ?? 0;
    autoRetriedScopeRef.current = null;
  }, [attemptId, assetId]);

  useEffect(() => {
    if (!isActive && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setIsPlaying(false);
    }
  }, [isActive]);

  useEffect(() => {
    return () => {
      if (soundCheckRef.current) {
        soundCheckRef.current.pause();
        soundCheckRef.current = null;
      }
    };
  }, []);

  const handleTogglePlay = () => {
    const el = audioRef.current;
    if (!el || disabled || isPlayLimitReached) return;

    if (isPlaying) {
      if (!allowPause) {
        setPlaybackNotice("Bài thi quy định không tạm dừng giữa chừng.");
        return;
      }
      el.pause();
    } else {
      if (isPlayingSoundCheck) {
        soundCheckRef.current?.pause();
        setIsPlayingSoundCheck(false);
      }
      void el.play().catch(() => {
        setPlaybackNotice(
          "Không thể tự động phát âm thanh trên trình duyệt này. Vui lòng thử lại.",
        );
      });
    }
  };

  const handleScrub = (nextTime: number) => {
    const el = audioRef.current;
    if (!el || disabled || isPlayLimitReached) return;
    if (!allowSeek) {
      setPlaybackNotice("Phần thi này không cho phép tua audio.");
      return;
    }
    const clamped =
      totalDuration > 0 ? Math.min(totalDuration, Math.max(0, nextTime)) : Math.max(0, nextTime);
    el.currentTime = clamped;
    lastAllowedTimeRef.current = clamped;
    setCurrentTime(clamped);
    writeListeningProgress(attemptId, assetId, { playCount, currentTime: clamped });
  };

  const handleVolumeChange = (newVal: number) => {
    setVolume(newVal);
    const muted = newVal === 0;
    setIsMuted(muted);
    if (audioRef.current) {
      audioRef.current.volume = newVal;
      audioRef.current.muted = muted;
    }
    if (soundCheckRef.current) {
      soundCheckRef.current.volume = newVal;
      soundCheckRef.current.muted = muted;
    }
  };

  const toggleMute = () => {
    if (isMuted) {
      const restored = volume === 0 ? 0.8 : volume;
      setIsMuted(false);
      setVolume(restored);
      if (audioRef.current) {
        audioRef.current.muted = false;
        audioRef.current.volume = restored;
      }
      if (soundCheckRef.current) {
        soundCheckRef.current.muted = false;
        soundCheckRef.current.volume = restored;
      }
    } else {
      setIsMuted(true);
      if (audioRef.current) audioRef.current.muted = true;
      if (soundCheckRef.current) soundCheckRef.current.muted = true;
    }
  };

  const handleSpeedChange = (speed: number) => {
    setPlaybackRate(speed);
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
    setSettingsOpen(false);
  };

  const handleSoundCheck = () => {
    if (isPlayingSoundCheck) {
      soundCheckRef.current?.pause();
      if (soundCheckRef.current) soundCheckRef.current.currentTime = 0;
      setIsPlayingSoundCheck(false);
    } else {
      audioRef.current?.pause();
      if (!soundCheckRef.current) {
        soundCheckRef.current = new Audio("/audio/sound-check.wav");
        soundCheckRef.current.onended = () => setIsPlayingSoundCheck(false);
        soundCheckRef.current.onerror = () => setIsPlayingSoundCheck(false);
      }
      soundCheckRef.current.volume = isMuted ? 0 : volume;
      soundCheckRef.current.currentTime = 0;
      void soundCheckRef.current
        .play()
        .then(() => setIsPlayingSoundCheck(true))
        .catch(() => setIsPlayingSoundCheck(false));
    }
  };

  const handleManualAudioRetry = () => {
    setStreamErrorScope(null);
    autoRetriedScopeRef.current = null;
    if (needsSignedFetch) {
      void playbackQuery.refetch();
    } else {
      audioRef.current?.load();
    }
  };

  if (!assetId) {
    return (
      <div className="rounded-none border border-[var(--semantic-warn)]/30 bg-[var(--semantic-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--semantic-warn)]">
        Phần nghe này chưa được gắn tệp âm thanh.
      </div>
    );
  }

  return (
    <div
      data-testid="exam-listening-player"
      className={cn(
        "w-full",
        compact
          ? "space-y-2"
          : "rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-4 py-3 space-y-2",
      )}
    >
      {/* Hidden native audio element driving playback cleanly */}
      {resolvedUrl && !playbackQuery.isError && !isPlayLimitReached && (
        <audio
          ref={audioRef}
          preload="metadata"
          controlsList={!allowSeek ? "nodownload noplaybackrate" : "nodownload"}
          src={resolvedUrl}
          className="sr-only"
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration);
            if (audioRef.current) {
              audioRef.current.volume = isMuted ? 0 : volume;
              audioRef.current.playbackRate = playbackRate;
              if (
                lastAllowedTimeRef.current > 0 &&
                Number.isFinite(e.currentTarget.duration) &&
                lastAllowedTimeRef.current < e.currentTarget.duration
              ) {
                audioRef.current.currentTime = lastAllowedTimeRef.current;
              }
            }
          }}
          onPlay={() => {
            if (disabled || isPlayLimitReached || !isActive) {
              audioRef.current?.pause();
              return;
            }
            setStreamErrorScope(null);
            setIsPlaying(true);
          }}
          onPause={(e) => {
            const el = e.currentTarget;
            if (!allowPause && !el.ended && !disabled && isActive) {
              setPlaybackNotice("Bài thi quy định không tạm dừng giữa chừng.");
              void el.play().catch(() => {
                setIsPlaying(false);
              });
              return;
            }
            setIsPlaying(false);
          }}
          onTimeUpdate={(e) => {
            const nextTime = e.currentTarget.currentTime;
            lastAllowedTimeRef.current = nextTime;
            setCurrentTime(nextTime);
            writeListeningProgress(attemptId, assetId, {
              playCount,
              currentTime: nextTime,
            });
          }}
          onSeeking={(e) => {
            const el = e.currentTarget;
            if (!allowSeek && Math.abs(el.currentTime - lastAllowedTimeRef.current) > 1.2) {
              el.currentTime = lastAllowedTimeRef.current;
              setPlaybackNotice("Phần thi này không cho phép tua audio.");
            }
          }}
          onEnded={() => {
            lastAllowedTimeRef.current = 0;
            setCurrentTime(0);
            setIsPlaying(false);
            setPlayCount((prev) => {
              const next = prev + 1;
              writeListeningProgress(attemptId, assetId, {
                playCount: next,
                currentTime: 0,
              });
              return next;
            });
          }}
          onError={() => {
            setIsPlaying(false);
            if (needsSignedFetch && autoRetriedScopeRef.current !== scopeKey) {
              autoRetriedScopeRef.current = scopeKey;
              void playbackQuery.refetch();
              return;
            }
            setStreamErrorScope(scopeKey);
          }}
        >
          Trình duyệt của bạn không hỗ trợ phát audio HTML5.
        </audio>
      )}

      {/* Status & Error Alerts */}
      {playbackQuery.isLoading && (
        <div className="rounded-none bg-[var(--surface-page)] px-3 py-2 text-xs text-[var(--text-secondary)]">
          Đang cấp đường dẫn phát âm thanh an toàn...
        </div>
      )}

      {(playbackQuery.isError || hasStreamElementError) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] px-3 py-2 text-xs text-[var(--semantic-error)]">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {playbackQuery.isError
                ? getFriendlyErrorMessage(playbackQuery.error)
                : "Đường truyền âm thanh bị gián đoạn hoặc đã hết hạn phiên nghe."}
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={handleManualAudioRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            Thử tải lại audio
          </Button>
        </div>
      )}

      {hasUnsafeUrl && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] px-3 py-2 text-xs text-[var(--semantic-error)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Liên kết âm thanh không hợp lệ hoặc không an toàn để phát.</span>
        </div>
      )}

      {isPlayingSoundCheck && (
        <div className="flex items-center justify-between gap-2 rounded-none border border-[var(--brand-primary)]/30 bg-[var(--semantic-info-bg)] px-3 py-1.5 text-xs text-[var(--semantic-info)]">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-600" />
            </span>
            <span>Đang phát âm thanh kiểm tra tai nghe (Sound Check)...</span>
          </div>
          <button
            type="button"
            onClick={handleSoundCheck}
            className="font-semibold text-rose-700 hover:underline"
          >
            Dừng
          </button>
        </div>
      )}

      {/* Main 100% Width CBT Audio Bar */}
      {isPlayLimitReached ? (
        <div className="flex items-center gap-2 rounded-none border border-[var(--semantic-warn)]/30 bg-[var(--semantic-warn-bg)] px-3 py-2.5 text-xs font-medium text-[var(--semantic-warn)]">
          <Lock className="h-4 w-4 shrink-0" />
          Đã sử dụng hết tối đa {maxPlayCount} lượt phát cho phần thi này.
        </div>
      ) : (
        <div className="flex w-full items-center gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-[var(--text-primary)]">
          {/* -5s Skip Back (2nd+ attempt / practice / review only) */}
          {showSkipControls && (
            <button
              type="button"
              onClick={() => handleScrub(currentTime - 5)}
              disabled={disabled || !resolvedUrl || playbackQuery.isError}
              className="rise-chamfer-6 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 border border-[var(--border-input)] bg-[var(--surface-card)] px-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>-5s</span>
              <span className="sr-only"> (Lùi 5 giây)</span>
            </button>
          )}

          {/* Play / Pause Button */}
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={disabled || !resolvedUrl || playbackQuery.isError}
            aria-label={isPlaying ? "Tạm dừng audio" : "Phát audio"}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          {/* +5s Skip Forward (2nd+ attempt / practice / review only) */}
          {showSkipControls && (
            <button
              type="button"
              onClick={() => handleScrub(currentTime + 5)}
              disabled={disabled || !resolvedUrl || playbackQuery.isError}
              className="rise-chamfer-6 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 border border-[var(--border-input)] bg-[var(--surface-card)] px-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <span>+5s</span>
              <span className="sr-only"> (Tới 5 giây)</span>
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          {/* Progress Bar / Slider occupying majority of horizontal width */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="relative flex flex-1 items-center">
              {hideScrubSlider ? (
                <div
                  aria-label={`Tiến độ phát ${sectionTitle} (phát liên tục)`}
                  className="h-1.5 w-full overflow-hidden bg-[var(--border-subtle)]"
                >
                  <div
                    style={{ width: `${progressPercent}%` }}
                    className="h-full bg-[var(--brand-primary)] transition-[width] duration-150"
                  />
                </div>
              ) : (
                <input
                  type="range"
                  min={0}
                  max={totalDuration > 0 ? totalDuration : 100}
                  step={0.5}
                  value={totalDuration > 0 ? currentTime : 0}
                  disabled={disabled || !resolvedUrl || !allowSeek}
                  onChange={(e) => handleScrub(parseFloat(e.target.value))}
                  aria-label={`Tiến độ phát ${sectionTitle}`}
                  style={{
                    background: `linear-gradient(to right, #2563eb ${progressPercent}%, #e2e8f0 ${progressPercent}%)`,
                  }}
                  className={cn(
                    "h-1.5 w-full appearance-none rounded-full accent-blue-600 focus:outline-hidden",
                    allowSeek ? "cursor-pointer" : "cursor-not-allowed opacity-85",
                  )}
                />
              )}
            </div>

            {/* Time Display */}
            <span className="shrink-0 text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
              {formatAudioTime(currentTime)} / {formatAudioTime(totalDuration)}
            </span>
          </div>

          {/* Volume Control Cluster */}
          <div className="hidden items-center gap-1.5 border-l border-[var(--border-subtle)] pl-3 sm:flex">
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-none p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-page)] hover:text-[var(--text-primary)] focus:outline-hidden"
              aria-label={isMuted ? "Bật âm thanh" : "Tắt tiếng"}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-4 w-4 text-[var(--semantic-error)]" />
              ) : volume < 0.5 ? (
                <Volume1 className="h-4 w-4 text-[var(--text-primary)]" />
              ) : (
                <Volume2 className="h-4 w-4 text-[var(--text-primary)]" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={isMuted ? 0 : volume}
              onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
              aria-label="Điều chỉnh âm lượng"
              className="h-1.5 w-16 cursor-pointer accent-[var(--brand-primary)]"
            />
          </div>

          {/* Speed & Audio Settings Popover */}
          <div className="relative shrink-0 border-l border-[var(--border-subtle)] pl-2">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Cài đặt tốc độ phát và kiểm tra tai nghe"
              aria-expanded={settingsOpen}
              className="inline-flex h-8 items-center gap-1 rounded-none px-2 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-page)] hover:text-[var(--text-primary)]"
            >
              <Settings className="h-4 w-4" />
              {playbackRate !== 1 && <span className="tabular-nums">{playbackRate}x</span>}
            </button>

            {settingsOpen && (
              <div
                role="dialog"
                aria-label="Cài đặt phát âm thanh"
                className="rise-chamfer-8 absolute right-0 top-10 z-40 w-56 rounded-none border border-[var(--border-strong)] bg-[var(--surface-card)] p-3 text-[var(--text-primary)] shadow-lg space-y-3"
              >
                <div>
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                    Tốc độ phát
                  </p>
                  <div className="grid grid-cols-4 gap-1">
                    {SPEED_OPTIONS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        disabled={!allowSeek && spd !== 1}
                        onClick={() => handleSpeedChange(spd)}
                        className={cn(
                          "rounded-none py-1 text-xs font-semibold transition-colors",
                          playbackRate === spd
                            ? "bg-[var(--brand-primary)] text-white"
                            : "bg-[var(--surface-page)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] disabled:opacity-40",
                        )}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[var(--border-subtle)] pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleSoundCheck();
                      setSettingsOpen(false);
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-none border border-[var(--border-input)] bg-[var(--surface-page)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    {isPlayingSoundCheck ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current text-[var(--semantic-error)]" />
                        <span>Dừng kiểm tra tai nghe</span>
                      </>
                    ) : (
                      <>
                        <Headphones className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                        <span>Kiểm tra tai nghe</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subtle CBT Rules Metadata Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[var(--text-muted)]">
        <span>
          <strong className="font-semibold text-[var(--text-primary)]">{sectionTitle}</strong> ·{" "}
          {allowSeek ? "Cho phép tua" : "Không cho phép tua"} ·{" "}
          {allowPause ? "Cho phép tạm dừng" : "Chạy liên tục không tạm dừng"}
          {maxPlayCount !== null && ` · Lượt nghe: ${playCount}/${maxPlayCount}`}
        </span>
        {playbackNotice && (
          <span role="status" aria-live="polite" className="font-semibold text-amber-700">
            {playbackNotice}
          </span>
        )}
      </div>
    </div>
  );
}
