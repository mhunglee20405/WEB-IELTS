"use client";

import { RiseLogo } from "@/components/ui/rise-logo";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CornerDownLeft,
  Gauge,
  Headphones,
  Keyboard,
  Languages,
  Lightbulb,
  Play,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Square,
  Target,
  Volume2,
  XCircle,
} from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { resolveBackendMediaUrl } from "@/lib/api/client";
import { dictationApi, mediaApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage, normalizeApiError } from "@/lib/api/error";
import { dictationKeys } from "@/lib/api/query-keys";
import { tokenStore } from "@/lib/api/token-store";
import type {
  DailyGoalStudentTodayItem,
  DictationExerciseDetail,
  DictationSentence,
  DictationSentenceStat,
} from "@/lib/api/types";
import {
  compareDictationInput,
  computeDictationHint,
  DICTATION_HINT_STEP,
  DICTATION_PASS_RATIO,
  MAX_DICTATION_LISTENS,
  type DictationComparisonResult,
} from "@/lib/dictation/dictation-engine";
import { isMockApiMode } from "@/lib/env";
import { cn } from "@/lib/utils/cn";

type DictationPhase =
  | "typing"
  | "checked_wrong"
  | "checked_correct"
  | "checked_incomplete"
  | "finished";

const SPEED_OPTIONS = [0.75, 1, 1.25] as const;
const AUTOPLAY_OPTIONS = [
  { value: 0, label: "Tắt" },
  { value: 1, label: "1 lần" },
  { value: 2, label: "2 lần" },
  { value: 3, label: "3 lần" },
] as const;
const HINT_MILESTONES = [10, 20, 30, 40, 50] as const;
const LOCAL_DRAFT_PREFIX = "ielts-dictation-progress-v2";

const DIFFICULTY_LABELS: Record<string, string> = {
  FOUNDATION: "Nền tảng (5.0–5.5)",
  INTERMEDIATE: "Trung cấp (6.0)",
  TARGET_65: "Mục tiêu 6.5",
  TARGET_75_PLUS: "Nâng cao 7.5+",
};

interface SessionSnapshot {
  currentIndex: number;
  completedIndices: number[];
  incompleteIndices: number[];
  statsByIndex: Record<number, DictationSentenceStat>;
  resetCount: number;
}

interface PendingCompletionCheckpoint {
  sentenceId: string;
  listenCount: number;
  attempts: number;
  hintsUsed: number;
  userText: string;
}

interface StoredLocalDictationDraft extends SessionSnapshot {
  contentVersion?: number;
  completedSentenceIds?: string[];
  incompleteSentenceIds?: string[];
  ackedSignature?: string;
  pendingCompletionCheckpoints?: Record<string, PendingCompletionCheckpoint>;
}

function isValidPre50Checkpoint(
  cp: PendingCompletionCheckpoint | undefined,
): cp is PendingCompletionCheckpoint {
  return Boolean(
    cp &&
      typeof cp.sentenceId === "string" &&
      cp.sentenceId.trim().length > 0 &&
      Number.isFinite(cp.listenCount) &&
      cp.listenCount >= 0 &&
      cp.listenCount < MAX_DICTATION_LISTENS,
  );
}

interface SignedAudioCacheEntry {
  url: string;
  expiresAtMs: number;
}

export type ResolvedDictationAudioSource =
  | { kind: "asset"; assetId: string; useExerciseSegment: boolean }
  | { kind: "url"; url: string; useExerciseSegment: boolean }
  | { kind: "tts" };

/**
 * R8: Strict 5-tier audio resolution order:
 *   1. sentence.audioAssetId
 *   2. sentence.audioPlaybackUrl
 *   3. exercise.audioAssetId (with exercise segment startTime/endTime)
 *   4. exercise.audioPlaybackUrl (with exercise segment startTime/endTime)
 *   5. Browser TTS fallback
 */
export function resolveSentenceAudioSource(
  sentence: DictationSentence,
  exercise: Pick<DictationExerciseDetail, "audioAssetId" | "audioPlaybackUrl">,
): ResolvedDictationAudioSource {
  if (sentence.audioAssetId) {
    return {
      kind: "asset",
      assetId: sentence.audioAssetId,
      useExerciseSegment: false,
    };
  }
  if (sentence.audioPlaybackUrl) {
    return {
      kind: "url",
      url: resolveBackendMediaUrl(sentence.audioPlaybackUrl),
      useExerciseSegment: false,
    };
  }
  if (exercise.audioAssetId) {
    return {
      kind: "asset",
      assetId: exercise.audioAssetId,
      useExerciseSegment: true,
    };
  }
  if (exercise.audioPlaybackUrl) {
    return {
      kind: "url",
      url: resolveBackendMediaUrl(exercise.audioPlaybackUrl),
      useExerciseSegment: true,
    };
  }
  return { kind: "tts" };
}

function areSameMediaUrls(currentSrc: string, targetUrl: string): boolean {
  if (!currentSrc || !targetUrl) return false;
  if (currentSrc === targetUrl) return true;
  if (typeof window === "undefined") return false;
  try {
    return (
      new URL(currentSrc, window.location.href).href ===
      new URL(targetUrl, window.location.href).href
    );
  } catch {
    return currentSrc === targetUrl;
  }
}

interface ActiveAudioMeta {
  requestId: number;
  sentenceIndex: number;
  rate: number;
  source: Exclude<ResolvedDictationAudioSource, { kind: "tts" }>;
  targetStart: number;
  targetEnd: number | null;
  retried: boolean;
  retryInProgress: boolean;
}

function buildLocalDraftKey(
  exerciseId: string,
  contentVersion: number,
  resetCount: number,
): string {
  const userId = tokenStore.getSession()?.user.id ?? "anon";
  return `${LOCAL_DRAFT_PREFIX}:${userId}:${exerciseId}:v${contentVersion}:r${resetCount}`;
}

function readLocalDraft(key: string): Partial<StoredLocalDictationDraft> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<StoredLocalDictationDraft>;
  } catch {
    return null;
  }
}

function writeLocalDraft(
  key: string,
  snapshot: SessionSnapshot,
  sentences: DictationSentence[],
  contentVersion: number,
  ackedSignature?: string,
  pendingCompletionCheckpoints?: Record<string, PendingCompletionCheckpoint>,
): void {
  if (typeof window === "undefined") return;
  try {
    const completedSentenceIds = snapshot.completedIndices
      .map((idx) => sentences[idx]?.id)
      .filter((id): id is string => Boolean(id));
    const incompleteSentenceIds = snapshot.incompleteIndices
      .map((idx) => sentences[idx]?.id)
      .filter((id): id is string => Boolean(id));
    const hasCheckpoints =
      pendingCompletionCheckpoints &&
      Object.keys(pendingCompletionCheckpoints).length > 0;
    const payload: StoredLocalDictationDraft = {
      ...snapshot,
      contentVersion,
      completedSentenceIds,
      incompleteSentenceIds,
      ...(ackedSignature !== undefined ? { ackedSignature } : {}),
      ...(hasCheckpoints ? { pendingCompletionCheckpoints } : {}),
    };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore localStorage quota errors
  }
}

function removeLocalDraft(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

function computeCanonicalSessionSignature(
  sentences: DictationSentence[],
  snap: SessionSnapshot,
  contentVersion: number,
): string {
  const totalSentences = sentences.length;
  const completedSet = new Set(
    snap.completedIndices.filter((idx) => idx >= 0 && idx < totalSentences),
  );
  const incompleteSet = new Set(
    (snap.incompleteIndices ?? []).filter((idx) => idx >= 0 && idx < totalSentences),
  );
  for (const st of Object.values(snap.statsByIndex)) {
    if (!st || st.sentenceIndex < 0 || st.sentenceIndex >= totalSentences) continue;
    if (st.completed && !st.incomplete) {
      completedSet.add(st.sentenceIndex);
      incompleteSet.delete(st.sentenceIndex);
    } else if (st.incomplete || (!st.completed && st.listenCount >= MAX_DICTATION_LISTENS)) {
      completedSet.delete(st.sentenceIndex);
    }
  }
  for (const idx of incompleteSet) {
    completedSet.delete(idx);
  }
  const sortedCompletedIndices = Array.from(completedSet).sort((a, b) => a - b);
  const completedSentenceIds = sortedCompletedIndices
    .map((idx) => sentences[idx]?.id)
    .filter((id): id is string => Boolean(id));
  const sortedIncompleteIndices = Array.from(incompleteSet)
    .filter((idx) => !completedSet.has(idx))
    .sort((a, b) => a - b);
  const incompleteSentenceIds = sortedIncompleteIndices
    .map((idx) => sentences[idx]?.id)
    .filter((id): id is string => Boolean(id));

  const normalizedStats = Object.values(snap.statsByIndex)
    .filter(
      (st) =>
        Boolean(st) &&
        st.sentenceIndex >= 0 &&
        st.sentenceIndex < totalSentences &&
        (st.listenCount > 0 ||
          st.attempts > 0 ||
          st.hintsUsed > 0 ||
          st.completed ||
          Boolean(st.incomplete) ||
          completedSet.has(st.sentenceIndex) ||
          incompleteSet.has(st.sentenceIndex) ||
          Boolean(st.userText?.trim())),
    )
    .map((st) => {
      const isIncomplete =
        !completedSet.has(st.sentenceIndex) &&
        (Boolean(st.incomplete) ||
          incompleteSet.has(st.sentenceIndex) ||
          (!st.completed && (st.listenCount || 0) >= MAX_DICTATION_LISTENS));
      const isDone = !isIncomplete && (Boolean(st.completed) || completedSet.has(st.sentenceIndex));
      return {
        sentenceId: sentences[st.sentenceIndex]?.id ?? st.sentenceId ?? "",
        sentenceIndex: st.sentenceIndex,
        listenCount: Math.min(MAX_DICTATION_LISTENS, Math.max(0, st.listenCount || 0)),
        attempts: Math.max(isDone ? 1 : 0, st.attempts || 0),
        hintsUsed: Math.min(5, Math.max(0, st.hintsUsed || 0)),
        completed: isDone,
        incomplete: isIncomplete,
        skipped: !isDone && Boolean(st.skipped),
        userText: (st.userText ?? "").trim(),
      };
    })
    .sort((a, b) => a.sentenceIndex - b.sentenceIndex);

  const resolvedCount = new Set<number>([...sortedCompletedIndices, ...sortedIncompleteIndices]).size;
  return JSON.stringify({
    contentVersion,
    resetCount: snap.resetCount,
    currentSentenceIndex: snap.currentIndex,
    completed:
      totalSentences > 0 &&
      resolvedCount >= totalSentences &&
      completedSentenceIds.length >= Math.ceil(totalSentences * DICTATION_PASS_RATIO),
    completedSentenceIds,
    incompleteSentenceIds,
    sentenceStats: normalizedStats,
  });
}

function resolveInitialPhase(
  snap: SessionSnapshot,
  totalSentences: number,
): DictationPhase {
  if (
    totalSentences > 0 &&
    snap.completedIndices.length + snap.incompleteIndices.length >= totalSentences
  ) {
    return "finished";
  }
  const activeStat = snap.statsByIndex[snap.currentIndex];
  if (
    activeStat &&
    !activeStat.completed &&
    (activeStat.incomplete || activeStat.listenCount >= MAX_DICTATION_LISTENS)
  ) {
    return "checked_incomplete";
  }
  return "typing";
}

function buildServerOnlySession(exercise: DictationExerciseDetail): SessionSnapshot {
  const sentences = exercise.sentences;
  const totalSentences = sentences.length;
  const resetCount = Math.max(0, exercise.progress?.resetCount ?? 0);
  const contentVersion = exercise.contentVersion ?? 1;
  const idToIndex = new Map<string, number>();
  sentences.forEach((s, idx) => idToIndex.set(s.id, idx));

  const completedSet = new Set<number>();
  const incompleteSet = new Set<number>();
  const statsByIndex: Record<number, DictationSentenceStat> = {};

  const serverProgress = exercise.progress;
  if (serverProgress) {
    const hasIdTracking =
      Array.isArray(serverProgress.completedSentenceIds) ||
      Array.isArray(serverProgress.incompleteSentenceIds)
        ? (serverProgress.completedSentenceIds?.length ?? 0) > 0 ||
          (serverProgress.incompleteSentenceIds?.length ?? 0) > 0 ||
          (serverProgress.sentenceStats ?? []).some((st) => Boolean(st.sentenceId)) ||
          serverProgress.contentVersion !== undefined
        : (serverProgress.sentenceStats ?? []).some((st) => Boolean(st.sentenceId));
    const canFallbackIndex =
      (serverProgress.contentVersion ?? contentVersion) === contentVersion;

    if (hasIdTracking) {
      for (const sid of serverProgress.completedSentenceIds ?? []) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined) completedSet.add(idx);
      }
      for (const sid of serverProgress.incompleteSentenceIds ?? []) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined) incompleteSet.add(idx);
      }
      for (const sid of serverProgress.skippedSentenceIds ?? []) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined && !completedSet.has(idx)) {
          incompleteSet.add(idx);
        }
      }
    } else if (canFallbackIndex) {
      for (const idx of serverProgress.completedSentenceIndices ?? []) {
        if (idx >= 0 && idx < totalSentences) completedSet.add(idx);
      }
      for (const idx of serverProgress.incompleteSentenceIndices ?? []) {
        if (idx >= 0 && idx < totalSentences) incompleteSet.add(idx);
      }
    }

    for (const st of serverProgress.sentenceStats ?? []) {
      let idx: number | undefined;
      if (st.sentenceId && st.sentenceId.trim()) {
        idx = idToIndex.get(st.sentenceId.trim());
      } else if (!hasIdTracking && canFallbackIndex && st.sentenceIndex >= 0 && st.sentenceIndex < totalSentences) {
        idx = st.sentenceIndex;
      }
      if (idx === undefined) continue;
      const listenCount = Math.min(MAX_DICTATION_LISTENS, Math.max(0, st.listenCount));
      const forcedIncomplete =
        !st.completed && (Boolean(st.incomplete) || incompleteSet.has(idx) || listenCount >= MAX_DICTATION_LISTENS);
      const completed = forcedIncomplete ? false : Boolean(st.completed) || completedSet.has(idx);
      const incomplete = completed ? false : forcedIncomplete;
      const skipped = completed ? false : Boolean(st.skipped);
      if (completed) {
        completedSet.add(idx);
        incompleteSet.delete(idx);
      } else if (incomplete) {
        completedSet.delete(idx);
      }
      statsByIndex[idx] = {
        sentenceId: sentences[idx]!.id,
        sentenceIndex: idx,
        listenCount,
        attempts: Math.max(completed ? 1 : 0, st.attempts),
        hintsUsed: Math.min(5, Math.max(0, st.hintsUsed)),
        completed,
        incomplete,
        ...(skipped ? { skipped: true } : {}),
        userText: st.userText,
      };
    }

    for (const idx of incompleteSet) {
      completedSet.delete(idx);
    }

    for (const idx of completedSet) {
      if (!statsByIndex[idx]) {
        statsByIndex[idx] = {
          sentenceId: sentences[idx]!.id,
          sentenceIndex: idx,
          listenCount: 0,
          attempts: 1,
          hintsUsed: 0,
          completed: true,
          incomplete: false,
        };
      }
    }
  }

  const completedIndices = Array.from(completedSet).sort((a, b) => a - b);
  const candidateIdx = serverProgress?.currentSentenceIndex ?? 0;
  const serverSkippedIds = new Set(serverProgress?.skippedSentenceIds ?? []);
  for (const st of Object.values(statsByIndex)) {
    const isSkipped = Boolean(
      st?.skipped || (st?.sentenceId && serverSkippedIds.has(st.sentenceId)),
    );
    if (
      st?.incomplete &&
      !completedSet.has(st.sentenceIndex) &&
      (st.sentenceIndex !== candidateIdx || isSkipped)
    ) {
      incompleteSet.add(st.sentenceIndex);
    }
  }
  const incompleteIndices = Array.from(incompleteSet)
    .filter((idx) => {
      if (completedSet.has(idx)) return false;
      if (idx !== candidateIdx) return true;
      const st = statsByIndex[idx];
      const sid = sentences[idx]?.id;
      return Boolean(st?.skipped || (sid && serverSkippedIds.has(sid)));
    })
    .sort((a, b) => a - b);
  const resolvedSet = new Set<number>([...completedIndices, ...incompleteIndices]);
  const isFinished = totalSentences > 0 && resolvedSet.size >= totalSentences;

  let currentIndex = 0;
  if (isFinished) {
    currentIndex = Math.max(0, totalSentences - 1);
  } else if (
    candidateIdx >= 0 &&
    candidateIdx < totalSentences &&
    !resolvedSet.has(candidateIdx)
  ) {
    currentIndex = candidateIdx;
  } else {
    const firstUnresolved = sentences.findIndex((_s, idx) => !resolvedSet.has(idx));
    currentIndex = firstUnresolved >= 0 ? firstUnresolved : 0;
  }

  return {
    currentIndex,
    completedIndices,
    incompleteIndices,
    statsByIndex,
    resetCount,
  };
}

function buildInitialSession(exercise: DictationExerciseDetail): SessionSnapshot {
  const sentences = exercise.sentences;
  const totalSentences = sentences.length;
  const resetCount = Math.max(0, exercise.progress?.resetCount ?? 0);
  const contentVersion = exercise.contentVersion ?? 1;
  const idToIndex = new Map<string, number>();
  sentences.forEach((s, idx) => idToIndex.set(s.id, idx));

  const serverSession = buildServerOnlySession(exercise);
  const serverCompletedSet = new Set<number>(serverSession.completedIndices);
  const serverIncompleteSet = new Set<number>(serverSession.incompleteIndices);
  const completedSet = new Set<number>(serverSession.completedIndices);
  const incompleteSet = new Set<number>(serverSession.incompleteIndices);
  const statsByIndex: Record<number, DictationSentenceStat> = {
    ...serverSession.statsByIndex,
  };

  // Merge local draft monotonically when resetCount & contentVersion match (H3, R5 & H-03)
  const local = readLocalDraft(buildLocalDraftKey(exercise.id, contentVersion, resetCount));
  const localMatchesSession =
    local &&
    (local.resetCount ?? resetCount) === resetCount &&
    (local.contentVersion ?? contentVersion) === contentVersion;

  if (localMatchesSession) {
    if (Array.isArray(local.completedSentenceIds)) {
      for (const sid of local.completedSentenceIds) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined && !serverIncompleteSet.has(idx)) {
          completedSet.add(idx);
        }
      }
    } else {
      for (const idx of local.completedIndices ?? []) {
        if (idx >= 0 && idx < totalSentences && !serverIncompleteSet.has(idx)) {
          completedSet.add(idx);
        }
      }
    }

    if (Array.isArray(local.incompleteSentenceIds)) {
      for (const sid of local.incompleteSentenceIds) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined && !completedSet.has(idx)) incompleteSet.add(idx);
      }
    } else {
      for (const idx of local.incompleteIndices ?? []) {
        if (idx >= 0 && idx < totalSentences && !completedSet.has(idx)) incompleteSet.add(idx);
      }
    }

    for (const st of Object.values(local.statsByIndex ?? {})) {
      if (!st) continue;
      let idx: number | undefined;
      if (st.sentenceId && st.sentenceId.trim()) {
        // R1: Never fall back to sentenceIndex when sentenceId is unknown
        idx = idToIndex.get(st.sentenceId.trim());
      } else if (st.sentenceIndex >= 0 && st.sentenceIndex < totalSentences) {
        idx = st.sentenceIndex;
      }
      if (idx === undefined) continue;
      const sid = sentences[idx]!.id;
      const prev = statsByIndex[idx];
      const listenCount = Math.min(
        MAX_DICTATION_LISTENS,
        Math.max(prev?.listenCount ?? 0, st.listenCount ?? 0),
      );
      const localCheckpoint = local.pendingCompletionCheckpoints?.[sid];
      const hasValidPre50Checkpoint =
        !serverIncompleteSet.has(idx) && isValidPre50Checkpoint(localCheckpoint);
      const wasCompletedBefore50 =
        serverCompletedSet.has(idx) ||
        Boolean(prev?.completed) ||
        hasValidPre50Checkpoint ||
        (!serverIncompleteSet.has(idx) &&
          Boolean(st.completed) &&
          !st.incomplete &&
          listenCount < MAX_DICTATION_LISTENS);
      const forcedIncomplete =
        !wasCompletedBefore50 &&
        (Boolean(prev?.incomplete) ||
          Boolean(st.incomplete) ||
          Boolean(st.skipped) ||
          incompleteSet.has(idx) ||
          listenCount >= MAX_DICTATION_LISTENS);
      const completed = forcedIncomplete
        ? false
        : Boolean(st.completed || prev?.completed || completedSet.has(idx));
      const incomplete = completed ? false : forcedIncomplete;
      const skipped = completed ? false : Boolean(prev?.skipped || st.skipped);
      if (completed) {
        completedSet.add(idx);
        incompleteSet.delete(idx);
      } else if (incomplete) {
        completedSet.delete(idx);
      }
      const resolvedUserText =
        prev?.completed && !st.completed
          ? prev.userText || st.userText
          : st.userText || prev?.userText;
      statsByIndex[idx] = {
        sentenceId: sentences[idx]!.id,
        sentenceIndex: idx,
        listenCount,
        attempts: Math.max(completed ? 1 : 0, prev?.attempts ?? 0, st.attempts ?? 0),
        hintsUsed: Math.min(5, Math.max(prev?.hintsUsed ?? 0, st.hintsUsed ?? 0)),
        completed,
        incomplete,
        ...(skipped ? { skipped: true } : {}),
        userText: resolvedUserText,
      };
    }

    for (const idx of incompleteSet) {
      completedSet.delete(idx);
    }

    for (const idx of completedSet) {
      const existingStat = statsByIndex[idx];
      if (!existingStat) {
        statsByIndex[idx] = {
          sentenceId: sentences[idx]!.id,
          sentenceIndex: idx,
          listenCount: 0,
          attempts: 1,
          hintsUsed: 0,
          completed: true,
          incomplete: false,
        };
      } else if (!existingStat.completed) {
        statsByIndex[idx] = {
          ...existingStat,
          completed: true,
          incomplete: false,
          attempts: Math.max(1, existingStat.attempts),
        };
      }
    }
  }

  const completedIndices = Array.from(completedSet).sort((a, b) => a - b);
  const candidateIdx =
    (localMatchesSession ? local?.currentIndex : undefined) ??
    exercise.progress?.currentSentenceIndex ??
    0;
  const localDismissedIncomplete =
    localMatchesSession && Array.isArray(local?.incompleteIndices)
      ? local.incompleteIndices.includes(candidateIdx)
      : false;
  for (const st of Object.values(statsByIndex)) {
    const isSkipped = Boolean(st?.skipped);
    if (
      st?.incomplete &&
      !completedSet.has(st.sentenceIndex) &&
      (st.sentenceIndex !== candidateIdx || localDismissedIncomplete || isSkipped)
    ) {
      incompleteSet.add(st.sentenceIndex);
    }
  }
  const incompleteIndices = Array.from(incompleteSet)
    .filter((idx) => {
      if (completedSet.has(idx)) return false;
      if (idx !== candidateIdx || localDismissedIncomplete) return true;
      return Boolean(statsByIndex[idx]?.skipped);
    })
    .sort((a, b) => a - b);
  const resolvedSet = new Set<number>([...completedIndices, ...incompleteIndices]);
  const isFinished = totalSentences > 0 && resolvedSet.size >= totalSentences;

  let currentIndex = 0;
  if (isFinished) {
    currentIndex = Math.max(0, totalSentences - 1);
  } else if (
    candidateIdx >= 0 &&
    candidateIdx < totalSentences &&
    !resolvedSet.has(candidateIdx)
  ) {
    currentIndex = candidateIdx;
  } else {
    const firstUnresolved = sentences.findIndex((_s, idx) => !resolvedSet.has(idx));
    currentIndex = firstUnresolved >= 0 ? firstUnresolved : 0;
  }

  return {
    currentIndex,
    completedIndices,
    incompleteIndices,
    statsByIndex,
    resetCount,
  };
}

function extractInitialPendingCheckpoints(
  exercise: DictationExerciseDetail,
): Record<string, PendingCompletionCheckpoint> {
  const resetCount = Math.max(0, exercise.progress?.resetCount ?? 0);
  const contentVersion = exercise.contentVersion ?? 1;
  const local = readLocalDraft(buildLocalDraftKey(exercise.id, contentVersion, resetCount));
  if (
    !local ||
    (local.resetCount ?? resetCount) !== resetCount ||
    (local.contentVersion ?? contentVersion) !== contentVersion ||
    !local.pendingCompletionCheckpoints
  ) {
    return {};
  }
  const serverSession = buildServerOnlySession(exercise);
  const validSentenceIds = new Set(exercise.sentences.map((s) => s.id));
  const serverCompletedIds = new Set(
    serverSession.completedIndices
      .map((idx) => exercise.sentences[idx]?.id)
      .filter((id): id is string => Boolean(id)),
  );
  const serverIncompleteIds = new Set(
    serverSession.incompleteIndices
      .map((idx) => exercise.sentences[idx]?.id)
      .filter((id): id is string => Boolean(id)),
  );
  const restored: Record<string, PendingCompletionCheckpoint> = {};
  for (const [sid, cp] of Object.entries(local.pendingCompletionCheckpoints)) {
    if (
      validSentenceIds.has(sid) &&
      !serverCompletedIds.has(sid) &&
      !serverIncompleteIds.has(sid) &&
      isValidPre50Checkpoint(cp)
    ) {
      restored[sid] = cp;
    }
  }
  return restored;
}

function remapLocalSnapshotAcrossContentVersion(
  prevSnap: SessionSnapshot,
  prevSentences: DictationSentence[],
  freshExercise: DictationExerciseDetail,
  pendingCheckpoints?: Record<string, PendingCompletionCheckpoint>,
): SessionSnapshot {
  const serverBase = buildServerOnlySession(freshExercise);
  const serverCompletedSet = new Set<number>(serverBase.completedIndices);
  const serverIncompleteSet = new Set<number>(serverBase.incompleteIndices);
  const nextSentences = freshExercise.sentences;
  const totalSentences = nextSentences.length;
  const idToNewIndex = new Map<string, number>();
  nextSentences.forEach((s, idx) => idToNewIndex.set(s.id, idx));

  const completedSet = new Set<number>(serverBase.completedIndices);
  const incompleteSet = new Set<number>(serverBase.incompleteIndices);
  const statsByIndex: Record<number, DictationSentenceStat> = {
    ...serverBase.statsByIndex,
  };

  for (const oldIdx of prevSnap.completedIndices) {
    const oldSentenceId = prevSentences[oldIdx]?.id;
    if (!oldSentenceId) continue;
    const newIdx = idToNewIndex.get(oldSentenceId);
    if (newIdx !== undefined && !serverIncompleteSet.has(newIdx)) {
      completedSet.add(newIdx);
    }
  }

  for (const oldIdx of prevSnap.incompleteIndices ?? []) {
    const oldSentenceId = prevSentences[oldIdx]?.id;
    if (!oldSentenceId) continue;
    const newIdx = idToNewIndex.get(oldSentenceId);
    if (newIdx !== undefined && !completedSet.has(newIdx)) {
      incompleteSet.add(newIdx);
    }
  }

  for (const st of Object.values(prevSnap.statsByIndex)) {
    if (!st) continue;
    const oldSentenceId = st.sentenceId || prevSentences[st.sentenceIndex]?.id;
    if (!oldSentenceId) continue;
    const newIdx = idToNewIndex.get(oldSentenceId);
    if (newIdx === undefined) continue;

    const prev = statsByIndex[newIdx];
    const listenCount = Math.min(
      MAX_DICTATION_LISTENS,
      Math.max(prev?.listenCount ?? 0, st.listenCount ?? 0),
    );
    const hasValidPre50Checkpoint =
      !serverIncompleteSet.has(newIdx) &&
      isValidPre50Checkpoint(pendingCheckpoints?.[oldSentenceId]);
    const wasCompleted =
      serverCompletedSet.has(newIdx) ||
      Boolean(prev?.completed) ||
      hasValidPre50Checkpoint ||
      (!serverIncompleteSet.has(newIdx) &&
        Boolean(st.completed) &&
        !st.incomplete &&
        listenCount < MAX_DICTATION_LISTENS);
    const forcedIncomplete =
      !wasCompleted &&
      (Boolean(prev?.incomplete) ||
        Boolean(st.incomplete) ||
        incompleteSet.has(newIdx) ||
        listenCount >= MAX_DICTATION_LISTENS);
    const completed = forcedIncomplete
      ? false
      : Boolean(st.completed || prev?.completed || completedSet.has(newIdx));
    const incomplete = completed ? false : forcedIncomplete;
    const skipped = completed ? false : Boolean(prev?.skipped || st.skipped);
    if (completed) {
      completedSet.add(newIdx);
      incompleteSet.delete(newIdx);
    } else if (incomplete) {
      completedSet.delete(newIdx);
      incompleteSet.add(newIdx);
    }
    statsByIndex[newIdx] = {
      sentenceId: nextSentences[newIdx]!.id,
      sentenceIndex: newIdx,
      listenCount,
      attempts: Math.max(completed ? 1 : 0, prev?.attempts ?? 0, st.attempts ?? 0),
      hintsUsed: Math.min(5, Math.max(prev?.hintsUsed ?? 0, st.hintsUsed ?? 0)),
      completed,
      incomplete,
      ...(skipped ? { skipped: true } : {}),
      userText:
        prev?.completed && !st.completed
          ? prev.userText || st.userText
          : st.userText || prev?.userText,
    };
  }

  for (const idx of incompleteSet) {
    completedSet.delete(idx);
  }

  const completedIndices = Array.from(completedSet).sort((a, b) => a - b);
  const incompleteIndices = Array.from(incompleteSet)
    .filter((idx) => !completedSet.has(idx))
    .sort((a, b) => a - b);
  const resolvedSet = new Set<number>([...completedIndices, ...incompleteIndices]);
  const isFinished = totalSentences > 0 && resolvedSet.size >= totalSentences;
  const firstUnresolved = nextSentences.findIndex((_s, idx) => !resolvedSet.has(idx));
  const currentIndex = isFinished
    ? Math.max(0, totalSentences - 1)
    : firstUnresolved >= 0
      ? firstUnresolved
      : 0;

  return {
    currentIndex,
    completedIndices,
    incompleteIndices,
    statsByIndex,
    resetCount: Math.max(0, freshExercise.progress?.resetCount ?? prevSnap.resetCount),
  };
}

export interface DictationWorkspaceProps {
  exercise: DictationExerciseDetail;
  /** Optional active DICTATION daily goal for progress strip */
  dailyGoal?: DailyGoalStudentTodayItem | null;
  /** Optional test hook called whenever audio playback starts for a sentence */
  onAudioPlay?: (sentenceIndex: number, playbackRate: number) => void;
}

export function DictationWorkspace({
  exercise: exerciseProp,
  dailyGoal,
  onAudioPlay,
}: DictationWorkspaceProps) {
  const queryClient = useQueryClient();
  const [exercise, setExercise] = useState<DictationExerciseDetail>(exerciseProp);
  const liveExerciseRef = useRef<DictationExerciseDetail>(exerciseProp);

  const totalSentences = exercise.sentences.length;

  const initialServerSession = useMemo(
    () => buildServerOnlySession(exerciseProp),
    [exerciseProp],
  );
  const initialSession = useMemo(
    () => buildInitialSession(exerciseProp),
    [exerciseProp],
  );
  const initialServerSignature = useMemo(
    () =>
      computeCanonicalSessionSignature(
        exerciseProp.sentences,
        initialServerSession,
        exerciseProp.contentVersion ?? 1,
      ),
    [exerciseProp.contentVersion, exerciseProp.sentences, initialServerSession],
  );
  const initialHydratedSignature = useMemo(
    () =>
      computeCanonicalSessionSignature(
        exerciseProp.sentences,
        initialSession,
        exerciseProp.contentVersion ?? 1,
      ),
    [exerciseProp.contentVersion, exerciseProp.sentences, initialSession],
  );

  const initialPendingCheckpoints = useMemo(
    () => extractInitialPendingCheckpoints(exerciseProp),
    [exerciseProp],
  );
  const sessionRef = useRef<SessionSnapshot>(initialSession);
  const pendingCheckpointsRef = useRef<Record<string, PendingCompletionCheckpoint>>(
    initialPendingCheckpoints,
  );
  const ackedSignatureRef = useRef<string>(initialServerSignature);
  const serverRevisionRef = useRef<number>(exerciseProp.progress?.revision ?? 0);
  const localMutationSeqRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const conflictSyncInFlightRef = useRef<boolean>(false);

  const [currentIndex, setCurrentIndex] = useState<number>(initialSession.currentIndex);
  const [completedIndices, setCompletedIndices] = useState<number[]>(
    initialSession.completedIndices,
  );
  const [incompleteIndices, setIncompleteIndices] = useState<number[]>(
    initialSession.incompleteIndices,
  );
  const [statsByIndex, setStatsByIndex] = useState<
    Record<number, DictationSentenceStat>
  >(initialSession.statsByIndex);

  const [inputValue, setInputValue] = useState("");
  const [phase, setPhase] = useState<DictationPhase>(() =>
    resolveInitialPhase(initialSession, totalSentences),
  );
  const [comparison, setComparison] = useState<DictationComparisonResult | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [autoplayCount, setAutoplayCount] = useState<0 | 1 | 2 | 3>(1);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [showTranslations, setShowTranslations] = useState(true);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const segmentEndRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const signedAudioCacheRef = useRef<Record<string, SignedAudioCacheEntry>>({});
  const playRequestIdRef = useRef<number>(0);
  const countedPlayRequestIdRef = useRef<number>(0);
  const activeAudioMetaRef = useRef<ActiveAudioMeta | null>(null);
  const autoplayRemainingRef = useRef<number>(0);
  const autoplayTargetIndexRef = useRef<number | null>(null);
  const autoplayTimerRef = useRef<number | null>(null);
  const autoplayCountRef = useRef<0 | 1 | 2 | 3>(1);
  useEffect(() => {
    autoplayCountRef.current = autoplayCount;
  }, [autoplayCount]);

  // Serialized save queue refs (prevents M3 & R2 concurrent save races)
  const resetEpochRef = useRef<number>(0);
  const saveInFlightRef = useRef<boolean>(false);
  const saveDirtyRef = useRef<boolean>(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const currentSentence: DictationSentence | undefined =
    exercise.sentences[currentIndex];
  const currentStat: DictationSentenceStat = statsByIndex[currentIndex] ?? {
    sentenceId: currentSentence?.id,
    sentenceIndex: currentIndex,
    listenCount: 0,
    attempts: 0,
    hintsUsed: 0,
    completed: completedIndices.includes(currentIndex),
  };

  const hint = useMemo(
    () =>
      computeDictationHint(
        currentSentence?.text ?? "",
        currentStat.listenCount,
      ),
    [currentSentence?.text, currentStat.listenCount],
  );

  const completedSentences = useMemo(() => {
    const completedSet = new Set(completedIndices);
    const incompleteSet = new Set(incompleteIndices);
    const processed = Array.from(new Set([...completedIndices, ...incompleteIndices])).sort(
      (a, b) => a - b,
    );
    return processed
      .map((idx) => ({
        index: idx,
        sentence: exercise.sentences[idx],
        isIncomplete: !completedSet.has(idx) && incompleteSet.has(idx),
      }))
      .filter(
        (
          entry,
        ): entry is {
          index: number;
          sentence: DictationSentence;
          isIncomplete: boolean;
        } => Boolean(entry.sentence),
      );
  }, [completedIndices, incompleteIndices, exercise.sentences]);

  const totalIncompleteCount = useMemo(() => {
    const set = new Set<number>(incompleteIndices);
    for (const st of Object.values(statsByIndex)) {
      if (st && !st.completed && (st.incomplete || st.skipped || st.listenCount >= MAX_DICTATION_LISTENS)) {
        set.add(st.sentenceIndex);
      }
    }
    return set.size;
  }, [incompleteIndices, statsByIndex]);

  const sections = useMemo(() => {
    const map = new Map<
      number,
      { ordinal: number; title: string; indices: number[]; completedCount: number }
    >();
    const completedSet = new Set(completedIndices);
    exercise.sentences.forEach((s, idx) => {
      if (!s.sectionOrdinal) return;
      const existing = map.get(s.sectionOrdinal);
      if (existing) {
        existing.indices.push(idx);
        if (completedSet.has(idx)) existing.completedCount += 1;
      } else {
        map.set(s.sectionOrdinal, {
          ordinal: s.sectionOrdinal,
          title: s.sectionTitle || `Section ${s.sectionOrdinal}`,
          indices: [idx],
          completedCount: completedSet.has(idx) ? 1 : 0,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.ordinal - b.ordinal);
  }, [completedIndices, exercise.sentences]);

  const passThresholdCount = Math.ceil(totalSentences * DICTATION_PASS_RATIO);
  const isExercisePassed =
    totalSentences > 0 && completedIndices.length >= passThresholdCount;
  const isShortDrill = exercise.kind === "SHORT_DRILL";

  const progressPercent =
    totalSentences > 0
      ? Math.round((completedIndices.length / totalSentences) * 100)
      : 0;

  const focusInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (phase !== "finished") {
      focusInput();
    }
  }, [currentIndex, phase, focusInput]);

  useEffect(() => {
    if (completedSentences.length > 0 && transcriptEndRef.current) {
      if (typeof transcriptEndRef.current.scrollIntoView === "function") {
        transcriptEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
      }
    }
  }, [completedSentences.length]);

  const cancelAutoplayQueue = useCallback(() => {
    autoplayRemainingRef.current = 0;
    autoplayTargetIndexRef.current = null;
    if (autoplayTimerRef.current !== null) {
      window.clearTimeout(autoplayTimerRef.current);
      autoplayTimerRef.current = null;
    }
  }, []);

  const stopAudio = useCallback(
    (preserveAutoplayQueue = false) => {
      if (!preserveAutoplayQueue) {
        cancelAutoplayQueue();
      }
      playRequestIdRef.current += 1;
      activeAudioMetaRef.current = null;
      pendingSeekRef.current = null;
      segmentEndRef.current = null;

      if (audioRef.current && audioRef.current.src && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
      setIsPlayingAudio(false);
    },
    [cancelAutoplayQueue],
  );

  const applyFreshServerExercise = useCallback(
    (freshExercise: DictationExerciseDetail): boolean => {
      const prevExercise = liveExerciseRef.current;
      const prevVersion = prevExercise.contentVersion ?? 1;
      const prevSnap = sessionRef.current;

      const freshVersion = freshExercise.contentVersion ?? 1;
      const freshResetCount = Math.max(0, freshExercise.progress?.resetCount ?? 0);
      const freshServerSnap = buildServerOnlySession(freshExercise);
      const freshServerSig = computeCanonicalSessionSignature(
        freshExercise.sentences,
        freshServerSnap,
        freshVersion,
      );

      stopAudio();
      removeLocalDraft(
        buildLocalDraftKey(prevExercise.id, prevVersion, prevSnap.resetCount),
      );

      let nextSnap: SessionSnapshot;
      let needsFollowUpSync = false;

      if (freshResetCount !== prevSnap.resetCount) {
        // R2 & R5: Server Reset occurred -> discard stale session & checkpoints completely, never revive old progress
        pendingCheckpointsRef.current = {};
        removeLocalDraft(
          buildLocalDraftKey(freshExercise.id, freshVersion, freshResetCount),
        );
        nextSnap = freshServerSnap;
      } else {
        // R1 & H-03: Content version changed or revision conflict -> prune checkpoints & remap strictly by valid sentenceId only
        const freshValidIds = new Set(freshExercise.sentences.map((s) => s.id));
        const freshServerCompletedIds = new Set(
          freshServerSnap.completedIndices
            .map((idx) => freshExercise.sentences[idx]?.id)
            .filter((id): id is string => Boolean(id)),
        );
        const freshServerIncompleteIds = new Set(
          freshServerSnap.incompleteIndices
            .map((idx) => freshExercise.sentences[idx]?.id)
            .filter((id): id is string => Boolean(id)),
        );
        const prunedCheckpoints: Record<string, PendingCompletionCheckpoint> = {};
        for (const [sid, cp] of Object.entries(pendingCheckpointsRef.current)) {
          if (
            freshValidIds.has(sid) &&
            !freshServerCompletedIds.has(sid) &&
            !freshServerIncompleteIds.has(sid) &&
            isValidPre50Checkpoint(cp)
          ) {
            prunedCheckpoints[sid] = cp;
          }
        }
        pendingCheckpointsRef.current = prunedCheckpoints;
        nextSnap = remapLocalSnapshotAcrossContentVersion(
          prevSnap,
          prevExercise.sentences,
          freshExercise,
          pendingCheckpointsRef.current,
        );
        const remappedSig = computeCanonicalSessionSignature(
          freshExercise.sentences,
          nextSnap,
          freshVersion,
        );
        needsFollowUpSync =
          remappedSig !== freshServerSig ||
          Object.keys(pendingCheckpointsRef.current).length > 0;
      }

      liveExerciseRef.current = freshExercise;
      ackedSignatureRef.current = freshServerSig;
      serverRevisionRef.current = freshExercise.progress?.revision ?? 0;
      sessionRef.current = nextSnap;

      writeLocalDraft(
        buildLocalDraftKey(freshExercise.id, freshVersion, nextSnap.resetCount),
        nextSnap,
        freshExercise.sentences,
        freshVersion,
        freshServerSig,
        pendingCheckpointsRef.current,
      );

      if (isMountedRef.current) {
        setExercise(freshExercise);
        setCurrentIndex(nextSnap.currentIndex);
        setCompletedIndices(nextSnap.completedIndices);
        setIncompleteIndices(nextSnap.incompleteIndices);
        setStatsByIndex(nextSnap.statsByIndex);
        setInputValue("");
        setComparison(null);
        setPhase(resolveInitialPhase(nextSnap, freshExercise.sentences.length));
        setSaveError(null);
      }

      queryClient.setQueryData(
        dictationKeys.studentDetail(freshExercise.id),
        freshExercise,
      );
      void queryClient.invalidateQueries({
        queryKey: [...dictationKeys.root, "student", "list"],
      });

      return needsFollowUpSync;
    },
    [queryClient, stopAudio],
  );

  const flushSaveQueue = useCallback(async () => {
    if (saveInFlightRef.current || !saveDirtyRef.current || conflictSyncInFlightRef.current) {
      return;
    }
    saveInFlightRef.current = true;

    while (saveDirtyRef.current && !conflictSyncInFlightRef.current) {
      saveDirtyRef.current = false;
      const epoch = resetEpochRef.current;
      const activeEx = liveExerciseRef.current;
      const activeVersion = activeEx.contentVersion ?? 1;
      const activeSentences = activeEx.sentences;
      const activeTotalSentences = activeSentences.length;
      const snap = sessionRef.current;
      const sentSeq = localMutationSeqRef.current;
      const sentSignature = computeCanonicalSessionSignature(
        activeSentences,
        snap,
        activeVersion,
      );

      const hasPendingCheckpoints =
        Object.keys(pendingCheckpointsRef.current).length > 0;
      if (sentSignature === ackedSignatureRef.current && !hasPendingCheckpoints) {
        continue;
      }

      let isCheckpointBarrierFlush = false;
      const statsList = Object.values(snap.statsByIndex)
        .filter((st) => st.sentenceIndex >= 0 && st.sentenceIndex < activeTotalSentences)
        .map((st) => {
          const sid = activeSentences[st.sentenceIndex]?.id ?? st.sentenceId;
          const cp = sid ? pendingCheckpointsRef.current[sid] : undefined;
          if (
            st.completed &&
            !st.incomplete &&
            st.listenCount >= MAX_DICTATION_LISTENS &&
            isValidPre50Checkpoint(cp)
          ) {
            // H-03: Flush the pre-50 exact-match completion checkpoint BEFORE sending the 50-listen replay count
            // so the server records legitimate pre-50 completion without trusting arbitrary client flags!
            isCheckpointBarrierFlush = true;
            return {
              ...st,
              sentenceId: sid,
              listenCount: cp.listenCount,
              attempts: Math.max(1, cp.attempts, st.attempts),
              hintsUsed: Math.min(5, Math.max(0, cp.hintsUsed)),
              completed: true,
              incomplete: false,
              ...(cp.userText || st.userText
                ? { userText: (cp.userText || st.userText || "").slice(0, 1200) }
                : {}),
            };
          }
          return {
            ...st,
            sentenceId: sid,
            ...(st.userText ? { userText: st.userText.slice(0, 1200) } : {}),
          };
        });
      const totalListens = statsList.reduce((acc, s) => acc + s.listenCount, 0);
      const completedSet = new Set<number>(
        snap.completedIndices.filter((idx) => idx >= 0 && idx < activeTotalSentences),
      );
      const incompleteSet = new Set<number>(
        (snap.incompleteIndices ?? []).filter(
          (idx) => idx >= 0 && idx < activeTotalSentences,
        ),
      );
      for (const st of statsList) {
        if (st.completed && !st.incomplete) {
          completedSet.add(st.sentenceIndex);
          incompleteSet.delete(st.sentenceIndex);
        } else if (
          st.incomplete ||
          (!st.completed && st.listenCount >= MAX_DICTATION_LISTENS)
        ) {
          completedSet.delete(st.sentenceIndex);
        }
      }
      for (const idx of incompleteSet) {
        completedSet.delete(idx);
      }
      const effectiveCompletedIndices = Array.from(completedSet).sort(
        (a, b) => a - b,
      );
      const effectiveIncompleteIndices = Array.from(incompleteSet)
        .filter((idx) => !completedSet.has(idx))
        .sort((a, b) => a - b);
      const completedSentenceIds = effectiveCompletedIndices
        .map((idx) => activeSentences[idx]?.id)
        .filter((id): id is string => Boolean(id));
      const incompleteSentenceIds = effectiveIncompleteIndices
        .map((idx) => activeSentences[idx]?.id)
        .filter((id): id is string => Boolean(id));
      const resolvedCount = new Set<number>([
        ...effectiveCompletedIndices,
        ...effectiveIncompleteIndices,
      ]).size;
      const isFinished =
        activeTotalSentences > 0 &&
        resolvedCount >= activeTotalSentences &&
        completedSentenceIds.length >= Math.ceil(activeTotalSentences * DICTATION_PASS_RATIO);

      try {
        const savedProgress = await dictationApi.saveProgress(activeEx.id, {
          currentSentenceIndex: snap.currentIndex,
          completedSentenceIndices: effectiveCompletedIndices,
          completedSentenceIds,
          incompleteSentenceIndices: effectiveIncompleteIndices,
          incompleteSentenceIds,
          sentenceStats: statsList,
          totalListens,
          completed: isFinished,
          resetCount: snap.resetCount,
          contentVersion: activeVersion,
          expectedRevision: serverRevisionRef.current,
        });

        // FR-M1: If a Reset epoch occurred while this old save was in flight, do NOT break — continue loop for the new epoch!
        if (epoch !== resetEpochRef.current) {
          continue;
        }

        // H-03: Clear any pre-50 completion checkpoints now confirmed by the server
        if (Object.keys(pendingCheckpointsRef.current).length > 0) {
          const confirmedIds = new Set<string>([
            ...(savedProgress.completedSentenceIds ?? []),
            ...(savedProgress.incompleteSentenceIds ?? []),
          ]);
          if (confirmedIds.size > 0) {
            const nextCheckpoints = { ...pendingCheckpointsRef.current };
            for (const sid of confirmedIds) {
              delete nextCheckpoints[sid];
            }
            pendingCheckpointsRef.current = nextCheckpoints;
          }
        }

        if (!isCheckpointBarrierFlush) {
          ackedSignatureRef.current = sentSignature;
        }
        serverRevisionRef.current = Math.max(
          serverRevisionRef.current,
          savedProgress.revision ?? 0,
        );
        writeLocalDraft(
          buildLocalDraftKey(
            liveExerciseRef.current.id,
            liveExerciseRef.current.contentVersion ?? 1,
            sessionRef.current.resetCount,
          ),
          sessionRef.current,
          liveExerciseRef.current.sentences,
          liveExerciseRef.current.contentVersion ?? 1,
          ackedSignatureRef.current,
          pendingCheckpointsRef.current,
        );

        // FR-H4: Always update studentDetail cache AND invalidate studentList EVEN IF user just navigated away!
        queryClient.setQueryData(dictationKeys.studentDetail(activeEx.id), {
          ...liveExerciseRef.current,
          progress: savedProgress,
        });
        void queryClient.invalidateQueries({
          queryKey: [...dictationKeys.root, "student", "list"],
        });
        void queryClient.invalidateQueries({
          queryKey: ["student", "daily-goals", "today"],
        });

        if (isCheckpointBarrierFlush) {
          // Always follow up immediately with the post-checkpoint (e.g. 50-listen replay) snapshot!
          saveDirtyRef.current = true;
          continue;
        }

        if (!isMountedRef.current) {
          break;
        }

        setSaveError(null);

        const latestSig = computeCanonicalSessionSignature(
          liveExerciseRef.current.sentences,
          sessionRef.current,
          liveExerciseRef.current.contentVersion ?? 1,
        );
        if (
          localMutationSeqRef.current !== sentSeq ||
          latestSig !== ackedSignatureRef.current
        ) {
          saveDirtyRef.current = true;
        }
      } catch (err) {
        if (!isMountedRef.current) {
          break;
        }
        if (epoch !== resetEpochRef.current) {
          // FR-M1: Ignore failure of pre-reset request and continue flushing any post-reset dirty state
          continue;
        }
        const normalized = normalizeApiError(err);
        if (normalized.statusCode === 409) {
          // R1 & R2: Handle 409 Conflict cleanly by fetching latest server state once (no infinite retry!)
          conflictSyncInFlightRef.current = true;
          saveDirtyRef.current = false;
          let shouldFlushRemapped = false;
          try {
            const fresh = await dictationApi.getById(activeEx.id);
            if (isMountedRef.current && epoch === resetEpochRef.current) {
              shouldFlushRemapped = applyFreshServerExercise(fresh);
            }
          } catch (refetchErr) {
            if (isMountedRef.current && epoch === resetEpochRef.current) {
              setSaveError(getFriendlyErrorMessage(refetchErr));
            }
          } finally {
            conflictSyncInFlightRef.current = false;
          }
          if (shouldFlushRemapped && isMountedRef.current) {
            saveDirtyRef.current = true;
            continue;
          }
          break;
        }

        setSaveError(getFriendlyErrorMessage(err));
        break;
      }
    }

    saveInFlightRef.current = false;
  }, [applyFreshServerExercise, queryClient]);

  // R1, R5 & FR-H4: Sync workspace cleanly if parent prop delivers a newer contentVersion, resetCount, or server revision
  useEffect(() => {
    const curEx = liveExerciseRef.current;
    const propVersion = exerciseProp.contentVersion ?? 1;
    const curVersion = curEx.contentVersion ?? 1;
    const propResetCount = Math.max(0, exerciseProp.progress?.resetCount ?? 0);
    const curResetCount = sessionRef.current.resetCount;
    const propRevision = exerciseProp.progress?.revision ?? 0;

    if (
      exerciseProp.id === curEx.id &&
      propVersion === curVersion &&
      propResetCount === curResetCount &&
      propRevision <= serverRevisionRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      resetEpochRef.current += 1;
      saveDirtyRef.current = false;
      const needsFollowUp = applyFreshServerExercise(exerciseProp);
      if (needsFollowUp && isMountedRef.current) {
        saveDirtyRef.current = true;
        void flushSaveQueue();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [applyFreshServerExercise, exerciseProp, flushSaveQueue]);

  /**
   * Single atomic session state transition so rapid actions (e.g. 2nd Enter + autoplay)
   * NEVER overwrite previous updates with stale render closures (H3, H4, R5).
   */
  const commitSessionUpdate = useCallback(
    (
      updater: (prev: SessionSnapshot) => SessionSnapshot,
      options: { persistServer?: boolean } = {},
    ): SessionSnapshot => {
      const activeEx = liveExerciseRef.current;
      const activeVersion = activeEx.contentVersion ?? 1;
      const next = updater(sessionRef.current);
      sessionRef.current = next;
      localMutationSeqRef.current += 1;
      setCurrentIndex(next.currentIndex);
      setCompletedIndices(next.completedIndices);
      setIncompleteIndices(next.incompleteIndices);
      setStatsByIndex(next.statsByIndex);
      writeLocalDraft(
        buildLocalDraftKey(activeEx.id, activeVersion, next.resetCount),
        next,
        activeEx.sentences,
        activeVersion,
        ackedSignatureRef.current,
        pendingCheckpointsRef.current,
      );

      if (options.persistServer !== false) {
        saveDirtyRef.current = true;
        void flushSaveQueue();
      }
      return next;
    },
    [flushSaveQueue],
  );

  // R5 & H-03: Sync local draft on mount whenever ANY persisted field or pre-50 checkpoint differs from server-acknowledged state
  useEffect(() => {
    if (
      initialHydratedSignature === initialServerSignature &&
      Object.keys(pendingCheckpointsRef.current).length === 0
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!isMountedRef.current) return;
      const curSig = computeCanonicalSessionSignature(
        liveExerciseRef.current.sentences,
        sessionRef.current,
        liveExerciseRef.current.contentVersion ?? 1,
      );
      if (
        curSig !== ackedSignatureRef.current ||
        Object.keys(pendingCheckpointsRef.current).length > 0
      ) {
        saveDirtyRef.current = true;
        void flushSaveQueue();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [flushSaveQueue, initialHydratedSignature, initialServerSignature]);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  const resolveFreshAssetUrl = useCallback(
    async (assetId: string, forceRefresh = false): Promise<string> => {
      const cached = signedAudioCacheRef.current[assetId];
      if (!forceRefresh && cached && Date.now() < cached.expiresAtMs - 60_000) {
        return cached.url;
      }
      const res = await mediaApi.getAudioPlayback(assetId);
      const url = resolveBackendMediaUrl(res.streamUrl || "");
      const parsedExp = res.expiresAt ? Date.parse(res.expiresAt) : NaN;
      const expiresAtMs = Number.isFinite(parsedExp)
        ? parsedExp
        : Date.now() + 50 * 60_000;
      signedAudioCacheRef.current[assetId] = { url, expiresAtMs };
      return url;
    },
    [],
  );

  const recordSuccessfulListen = useCallback(
    (requestId: number, targetIndex: number, activeRate: number) => {
      if (countedPlayRequestIdRef.current === requestId) return;
      countedPlayRequestIdRef.current = requestId;

      const sentence = exercise.sentences[targetIndex];
      if (!sentence) return;

      let reachedIncompleteAt50 = false;
      commitSessionUpdate(
        (prev) => {
          const prevStat = prev.statsByIndex[targetIndex];
          const existingCount = prevStat?.listenCount ?? 0;
          const nextCount = Math.min(MAX_DICTATION_LISTENS, existingCount + 1);
          const nextHintLevel = Math.min(5, Math.floor(nextCount / DICTATION_HINT_STEP));
          const wasCompleted =
            Boolean(prevStat?.completed) || prev.completedIndices.includes(targetIndex);
          const isNowIncomplete =
            !wasCompleted &&
            (Boolean(prevStat?.incomplete) || nextCount >= MAX_DICTATION_LISTENS);
          if (isNowIncomplete && targetIndex === prev.currentIndex) {
            reachedIncompleteAt50 = true;
          }
          return {
            ...prev,
            statsByIndex: {
              ...prev.statsByIndex,
              [targetIndex]: {
                sentenceId: sentence.id,
                sentenceIndex: targetIndex,
                listenCount: nextCount,
                attempts: prevStat?.attempts ?? 0,
                hintsUsed: Math.max(prevStat?.hintsUsed ?? 0, nextHintLevel),
                completed: wasCompleted,
                incomplete: isNowIncomplete,
                userText: prevStat?.userText,
              },
            },
          };
        },
        { persistServer: true },
      );

      if (reachedIncompleteAt50) {
        setComparison(null);
        setPhase("checked_incomplete");
      }

      onAudioPlay?.(targetIndex, activeRate);
    },
    [commitSessionUpdate, exercise.sentences, onAudioPlay],
  );

  const attemptHtmlPlayback = useCallback(
    async (meta: ActiveAudioMeta, initialForceRefresh: boolean): Promise<void> => {
      const executeOnce = async (forceRefresh: boolean): Promise<void> => {
        if (!isMountedRef.current || playRequestIdRef.current !== meta.requestId) {
          return;
        }

        const resolvedUrl =
          meta.source.kind === "asset"
            ? await resolveFreshAssetUrl(meta.source.assetId, forceRefresh)
            : meta.source.url;

        if (!isMountedRef.current || playRequestIdRef.current !== meta.requestId) {
          return;
        }

        const el = audioRef.current;
        if (!el || !resolvedUrl) {
          throw new Error("Không tải được đường dẫn âm thanh.");
        }

        // R7: Always restore exact segment bounds and playbackRate on both initial play and retry
        segmentEndRef.current = meta.targetEnd;
        pendingSeekRef.current = meta.targetStart;

        if (!areSameMediaUrls(el.src, resolvedUrl)) {
          el.src = resolvedUrl;
        }
        el.defaultPlaybackRate = meta.rate;
        el.playbackRate = meta.rate;

        try {
          el.currentTime = meta.targetStart;
          if (el.readyState >= 1 && Math.abs(el.currentTime - meta.targetStart) < 0.25) {
            pendingSeekRef.current = null;
          }
        } catch {
          // Will complete seek inside onLoadedMetadata
        }

        await el.play();

        if (!isMountedRef.current || playRequestIdRef.current !== meta.requestId) {
          if (!el.paused) {
            el.pause();
          }
          return;
        }

        el.defaultPlaybackRate = meta.rate;
        el.playbackRate = meta.rate;
        if (
          meta.targetStart > 0 &&
          Math.abs(el.currentTime - meta.targetStart) >= 0.5 &&
          el.currentTime < meta.targetStart
        ) {
          try {
            el.currentTime = meta.targetStart;
          } catch {
            // onLoadedMetadata handles deferred seek
          }
        }

        setIsPlayingAudio(true);
        recordSuccessfulListen(meta.requestId, meta.sentenceIndex, meta.rate);
      };

      try {
        await executeOnce(initialForceRefresh);
      } catch {
        if (!isMountedRef.current || playRequestIdRef.current !== meta.requestId) {
          return;
        }
        if (meta.source.kind === "asset" && !meta.retried && !meta.retryInProgress) {
          meta.retried = true;
          meta.retryInProgress = true;
          try {
            await executeOnce(true);
            return;
          } catch {
            // Fall through to failure notice after single retry
          } finally {
            meta.retryInProgress = false;
          }
        } else if (meta.retryInProgress) {
          return;
        }
        if (!isMountedRef.current || playRequestIdRef.current !== meta.requestId) {
          return;
        }
        setIsPlayingAudio(false);
        setAudioNotice(
          "Không thể phát tệp âm thanh. Vui lòng bấm Nghe lại (Tab) để thử lại.",
        );
      }
    },
    [recordSuccessfulListen, resolveFreshAssetUrl],
  );

  const handleAudioElementError = useCallback(() => {
    if (!isMountedRef.current) return;
    setIsPlayingAudio(false);
    const meta = activeAudioMetaRef.current;
    if (!meta || playRequestIdRef.current !== meta.requestId) return;

    // R7: Unified single retry path so onError and play().catch never issue two concurrent retries
    if (meta.source.kind === "asset" && !meta.retried && !meta.retryInProgress) {
      meta.retried = true;
      meta.retryInProgress = true;
      void attemptHtmlPlayback(meta, true).finally(() => {
        meta.retryInProgress = false;
      });
      return;
    }
    if (meta.retryInProgress) {
      return;
    }
    setAudioNotice("Đường dẫn âm thanh đã hết hạn. Vui lòng bấm Nghe lại.");
  }, [attemptHtmlPlayback]);

  const scheduleNextAutoplayRepeat = useCallback(
    (
      finishedRequestId: number,
      targetIndex: number,
      activeRate: number,
      triggerPlay: (
        idx: number,
        rate?: number,
        opts?: { isAutoplayContinuation?: boolean },
      ) => void,
    ) => {
      if (playRequestIdRef.current !== finishedRequestId) return;
      if (
        autoplayRemainingRef.current <= 0 ||
        autoplayTargetIndexRef.current !== targetIndex ||
        !isMountedRef.current ||
        sessionRef.current.currentIndex !== targetIndex
      ) {
        return;
      }
      autoplayRemainingRef.current -= 1;
      if (autoplayTimerRef.current !== null) {
        window.clearTimeout(autoplayTimerRef.current);
      }
      autoplayTimerRef.current = window.setTimeout(() => {
        autoplayTimerRef.current = null;
        if (
          !isMountedRef.current ||
          sessionRef.current.currentIndex !== targetIndex ||
          autoplayTargetIndexRef.current !== targetIndex
        ) {
          return;
        }
        triggerPlay(targetIndex, activeRate, { isAutoplayContinuation: true });
      }, 80);
    },
    [],
  );

  const playSentenceAudioRef = useRef<
    (
      targetIndex: number,
      rateOverride?: number,
      options?: { isAutoplaySequenceStart?: boolean; autoplayRepeats?: number; isAutoplayContinuation?: boolean },
    ) => void
  >(() => {});

  const playSentenceAudio = useCallback(
    (
      targetIndex: number,
      rateOverride?: number,
      options?: {
        isAutoplaySequenceStart?: boolean;
        autoplayRepeats?: number;
        isAutoplayContinuation?: boolean;
      },
    ) => {
      const activeEx = liveExerciseRef.current;
      const sentence = activeEx.sentences[targetIndex];
      if (!sentence) return;

      if (options?.isAutoplaySequenceStart) {
        const repeats = Math.max(0, options.autoplayRepeats ?? autoplayCountRef.current);
        if (repeats <= 0) {
          cancelAutoplayQueue();
          return;
        }
        autoplayTargetIndexRef.current = targetIndex;
        autoplayRemainingRef.current = repeats - 1;
      } else if (!options?.isAutoplayContinuation) {
        cancelAutoplayQueue();
      }

      const existingCount =
        sessionRef.current.statsByIndex[targetIndex]?.listenCount ?? 0;
      if (existingCount >= MAX_DICTATION_LISTENS) {
        cancelAutoplayQueue();
        setAudioNotice(
          `Đã đạt tối đa ${MAX_DICTATION_LISTENS} lần nghe cho câu này — đáp án đầy đủ đã được mở ở khung gợi ý.`,
        );
        return;
      }

      stopAudio(Boolean(options?.isAutoplaySequenceStart || options?.isAutoplayContinuation));
      const requestId = playRequestIdRef.current + 1;
      playRequestIdRef.current = requestId;
      setAudioNotice(null);

      const activeRate = rateOverride ?? playbackRate;
      const resolvedSource = resolveSentenceAudioSource(sentence, activeEx);

      if (resolvedSource.kind !== "tts") {
        const useSegment =
          resolvedSource.useExerciseSegment &&
          sentence.startTime !== undefined &&
          sentence.endTime !== undefined;
        const targetStart = useSegment ? sentence.startTime! : 0;
        const targetEnd = useSegment ? sentence.endTime! : null;

        const meta: ActiveAudioMeta = {
          requestId,
          sentenceIndex: targetIndex,
          rate: activeRate,
          source: resolvedSource,
          targetStart,
          targetEnd,
          retried: false,
          retryInProgress: false,
        };
        activeAudioMetaRef.current = meta;
        void attemptHtmlPlayback(meta, false);
        return;
      }

      // Priority 5: Browser Web Speech API (TTS) when neither sentence nor exercise has an audio file
      if (
        typeof window !== "undefined" &&
        "speechSynthesis" in window &&
        typeof window.SpeechSynthesisUtterance !== "undefined"
      ) {
        try {
          const utter = new window.SpeechSynthesisUtterance(sentence.text);
          utter.lang = "en-US";
          utter.rate = activeRate;
          utter.onstart = () => {
            if (!isMountedRef.current || playRequestIdRef.current !== requestId) return;
            setIsPlayingAudio(true);
            recordSuccessfulListen(requestId, targetIndex, activeRate);
          };
          utter.onend = () => {
            if (isMountedRef.current && playRequestIdRef.current === requestId) {
              setIsPlayingAudio(false);
              scheduleNextAutoplayRepeat(
                requestId,
                targetIndex,
                activeRate,
                (idx, rate, opts) => playSentenceAudioRef.current(idx, rate, opts),
              );
            }
          };
          utter.onerror = () => {
            if (isMountedRef.current && playRequestIdRef.current === requestId) {
              setIsPlayingAudio(false);
              cancelAutoplayQueue();
              setAudioNotice("Không thể phát giọng đọc tự động. Vui lòng thử lại.");
            }
          };
          window.speechSynthesis.speak(utter);
          return;
        } catch {
          setIsPlayingAudio(false);
          cancelAutoplayQueue();
          setAudioNotice("Không thể phát giọng đọc tự động trên trình duyệt này.");
          return;
        }
      }

      // Headless / unit-test environment fallback when mock mode or test callback is active
      if (onAudioPlay || isMockApiMode()) {
        recordSuccessfulListen(requestId, targetIndex, activeRate);
        scheduleNextAutoplayRepeat(
          requestId,
          targetIndex,
          activeRate,
          (idx, rate, opts) => playSentenceAudioRef.current(idx, rate, opts),
        );
        return;
      }

      cancelAutoplayQueue();
      setAudioNotice("Trình duyệt này không hỗ trợ phát giọng đọc tự động (TTS).");
    },
    [
      attemptHtmlPlayback,
      cancelAutoplayQueue,
      onAudioPlay,
      playbackRate,
      recordSuccessfulListen,
      scheduleNextAutoplayRepeat,
      stopAudio,
    ],
  );

  useEffect(() => {
    playSentenceAudioRef.current = playSentenceAudio;
  }, [playSentenceAudio]);

  const handleResetProgress = useCallback(async () => {
    if (isResetting) return;
    setIsResetting(true);
    resetEpochRef.current += 1;
    pendingCheckpointsRef.current = {};
    saveDirtyRef.current = false;
    stopAudio();

    const activeEx = liveExerciseRef.current;
    const activeVersion = activeEx.contentVersion ?? 1;
    const prevResetCount = sessionRef.current.resetCount;
    try {
      const resetRes = await dictationApi.resetProgress(activeEx.id);
      removeLocalDraft(
        buildLocalDraftKey(activeEx.id, activeVersion, prevResetCount),
      );
      const nextResetCount =
        resetRes.resetCount !== undefined ? resetRes.resetCount : prevResetCount + 1;
      removeLocalDraft(
        buildLocalDraftKey(activeEx.id, activeVersion, nextResetCount),
      );
      const freshSnap: SessionSnapshot = {
        currentIndex: 0,
        completedIndices: [],
        incompleteIndices: [],
        statsByIndex: {},
        resetCount: nextResetCount,
      };
      const freshSig = computeCanonicalSessionSignature(
        activeEx.sentences,
        freshSnap,
        activeVersion,
      );
      ackedSignatureRef.current = freshSig;
      serverRevisionRef.current = resetRes.revision ?? serverRevisionRef.current + 1;
      localMutationSeqRef.current += 1;
      sessionRef.current = freshSnap;
      setCurrentIndex(0);
      setCompletedIndices([]);
      setIncompleteIndices([]);
      setStatsByIndex({});
      setInputValue("");
      setComparison(null);
      setPhase("typing");
      setAudioNotice(null);
      setSaveError(null);
      queryClient.setQueryData(dictationKeys.studentDetail(activeEx.id), {
        ...activeEx,
        progress: resetRes,
      });
      void queryClient.invalidateQueries({
        queryKey: [...dictationKeys.root, "student", "list"],
      });
      focusInput();
    } catch (err) {
      setSaveError(getFriendlyErrorMessage(err));
    } finally {
      setIsResetting(false);
    }
  }, [focusInput, isResetting, queryClient, stopAudio]);

  const advanceToNextSentence = useCallback(() => {
    const activeIdx = sessionRef.current.currentIndex;
    const sentence = exercise.sentences[activeIdx];
    if (!sentence) return;

    const typedAnswer = (inputValue.trim() || sentence.text).slice(0, 1200);

    let nextIdxForPlay: number | null = null;
    let finishedNow = false;
    let nextSentenceLockedIncomplete = false;

    commitSessionUpdate(
      (prev) => {
        const prevStat = prev.statsByIndex[activeIdx];
        const wasAlreadyCompleted =
          Boolean(prevStat?.completed) || prev.completedIndices.includes(activeIdx);
        const isLockedIncomplete =
          !wasAlreadyCompleted &&
          (phase === "checked_incomplete" ||
            Boolean(prevStat?.incomplete) ||
            (prevStat?.listenCount ?? 0) >= MAX_DICTATION_LISTENS);

        const nextCompleted = isLockedIncomplete
          ? prev.completedIndices.filter((idx) => idx !== activeIdx)
          : prev.completedIndices.includes(activeIdx)
            ? prev.completedIndices
            : [...prev.completedIndices, activeIdx].sort((a, b) => a - b);

        const nextIncomplete = isLockedIncomplete
          ? prev.incompleteIndices.includes(activeIdx)
            ? prev.incompleteIndices
            : [...prev.incompleteIndices, activeIdx].sort((a, b) => a - b)
          : prev.incompleteIndices.filter((idx) => idx !== activeIdx);

        const updatedCurrentStat: DictationSentenceStat = isLockedIncomplete
          ? {
              sentenceId: sentence.id,
              sentenceIndex: activeIdx,
              listenCount: prevStat?.listenCount ?? MAX_DICTATION_LISTENS,
              attempts: prevStat?.attempts ?? 0,
              hintsUsed: Math.max(5, prevStat?.hintsUsed ?? 5),
              completed: false,
              incomplete: true,
              userText: prevStat?.userText,
            }
          : {
              sentenceId: sentence.id,
              sentenceIndex: activeIdx,
              listenCount: prevStat?.listenCount ?? 0,
              attempts: Math.max(1, prevStat?.attempts ?? 1),
              hintsUsed: prevStat?.hintsUsed ?? 0,
              completed: true,
              incomplete: false,
              userText: typedAnswer,
            };

        const resolvedSet = new Set<number>([...nextCompleted, ...nextIncomplete]);
        const nextUnresolvedAfter = exercise.sentences.findIndex(
          (_s, idx) => idx > activeIdx && !resolvedSet.has(idx),
        );
        const fallbackUnresolved =
          nextUnresolvedAfter >= 0
            ? nextUnresolvedAfter
            : exercise.sentences.findIndex((_s, idx) => !resolvedSet.has(idx));

        const isFinished =
          resolvedSet.size >= totalSentences || fallbackUnresolved === -1;
        const resolvedNextIndex = isFinished ? activeIdx : fallbackUnresolved;

        finishedNow = isFinished;
        nextIdxForPlay = isFinished ? null : resolvedNextIndex;
        if (!isFinished) {
          const nextSt = prev.statsByIndex[resolvedNextIndex];
          nextSentenceLockedIncomplete = Boolean(
            nextSt &&
              !nextSt.completed &&
              (nextSt.incomplete || nextSt.listenCount >= MAX_DICTATION_LISTENS),
          );
        }

        return {
          ...prev,
          currentIndex: resolvedNextIndex,
          completedIndices: nextCompleted,
          incompleteIndices: nextIncomplete,
          statsByIndex: {
            ...prev.statsByIndex,
            [activeIdx]: updatedCurrentStat,
          },
        };
      },
      { persistServer: true },
    );

    setInputValue("");
    setComparison(null);
    setAudioNotice(null);

    if (finishedNow) {
      stopAudio();
      setPhase("finished");
      return;
    }

    setPhase(nextSentenceLockedIncomplete ? "checked_incomplete" : "typing");
    if (nextIdxForPlay !== null && !nextSentenceLockedIncomplete && autoplayCountRef.current > 0) {
      // Uses sessionRef.current which ALREADY holds sentence 1's state (fixes H4!)
      playSentenceAudio(nextIdxForPlay, undefined, {
        isAutoplaySequenceStart: true,
        autoplayRepeats: autoplayCountRef.current,
      });
    }
    focusInput();
  }, [
    commitSessionUpdate,
    exercise.sentences,
    focusInput,
    inputValue,
    phase,
    playSentenceAudio,
    stopAudio,
    totalSentences,
  ]);

  const skipCurrentSentence = useCallback(() => {
    const activeIdx = sessionRef.current.currentIndex;
    const sentence = exercise.sentences[activeIdx];
    if (!sentence) return;

    cancelAutoplayQueue();
    let nextIdxForPlay: number | null = null;
    let finishedNow = false;
    let nextSentenceLockedIncomplete = false;

    commitSessionUpdate(
      (prev) => {
        const prevStat = prev.statsByIndex[activeIdx];
        const wasAlreadyCompleted =
          Boolean(prevStat?.completed) || prev.completedIndices.includes(activeIdx);

        const nextCompleted = wasAlreadyCompleted
          ? prev.completedIndices
          : prev.completedIndices.filter((idx) => idx !== activeIdx);
        const nextIncomplete = wasAlreadyCompleted
          ? prev.incompleteIndices
          : prev.incompleteIndices.includes(activeIdx)
            ? prev.incompleteIndices
            : [...prev.incompleteIndices, activeIdx].sort((a, b) => a - b);

        const updatedCurrentStat: DictationSentenceStat = wasAlreadyCompleted
          ? {
              sentenceId: sentence.id,
              sentenceIndex: activeIdx,
              listenCount: prevStat?.listenCount ?? 0,
              attempts: Math.max(1, prevStat?.attempts ?? 1),
              hintsUsed: prevStat?.hintsUsed ?? 0,
              completed: true,
              incomplete: false,
              userText: prevStat?.userText,
            }
          : {
              sentenceId: sentence.id,
              sentenceIndex: activeIdx,
              listenCount: prevStat?.listenCount ?? 0,
              attempts: prevStat?.attempts ?? 0,
              hintsUsed: prevStat?.hintsUsed ?? 0,
              completed: false,
              incomplete: true,
              skipped: true,
              userText: prevStat?.userText,
            };

        const resolvedSet = new Set<number>([...nextCompleted, ...nextIncomplete]);
        const nextUnresolvedAfter = exercise.sentences.findIndex(
          (_s, idx) => idx > activeIdx && !resolvedSet.has(idx),
        );
        const fallbackUnresolved =
          nextUnresolvedAfter >= 0
            ? nextUnresolvedAfter
            : exercise.sentences.findIndex((_s, idx) => !resolvedSet.has(idx));

        const isFinished =
          resolvedSet.size >= totalSentences || fallbackUnresolved === -1;
        const resolvedNextIndex = isFinished ? activeIdx : fallbackUnresolved;

        finishedNow = isFinished;
        nextIdxForPlay = isFinished ? null : resolvedNextIndex;
        if (!isFinished) {
          const nextSt = prev.statsByIndex[resolvedNextIndex];
          nextSentenceLockedIncomplete = Boolean(
            nextSt &&
              !nextSt.completed &&
              (nextSt.incomplete || nextSt.listenCount >= MAX_DICTATION_LISTENS),
          );
        }

        return {
          ...prev,
          currentIndex: resolvedNextIndex,
          completedIndices: nextCompleted,
          incompleteIndices: nextIncomplete,
          statsByIndex: {
            ...prev.statsByIndex,
            [activeIdx]: updatedCurrentStat,
          },
        };
      },
      { persistServer: true },
    );

    setInputValue("");
    setComparison(null);
    setAudioNotice(null);

    if (finishedNow) {
      stopAudio();
      setPhase("finished");
      return;
    }

    setPhase(nextSentenceLockedIncomplete ? "checked_incomplete" : "typing");
    if (nextIdxForPlay !== null && !nextSentenceLockedIncomplete && autoplayCountRef.current > 0) {
      playSentenceAudio(nextIdxForPlay, undefined, {
        isAutoplaySequenceStart: true,
        autoplayRepeats: autoplayCountRef.current,
      });
    }
    focusInput();
  }, [
    cancelAutoplayQueue,
    commitSessionUpdate,
    exercise.sentences,
    focusInput,
    playSentenceAudio,
    stopAudio,
    totalSentences,
  ]);

  const jumpToSection = useCallback(
    (sectionIndices: number[]) => {
      if (sectionIndices.length === 0) return;
      stopAudio();
      const resolvedSet = new Set<number>([...completedIndices, ...incompleteIndices]);
      const targetIdx =
        sectionIndices.find((idx) => !resolvedSet.has(idx)) ?? sectionIndices[0]!;
      const st = sessionRef.current.statsByIndex[targetIdx];
      sessionRef.current = {
        ...sessionRef.current,
        currentIndex: targetIdx,
      };
      setCurrentIndex(targetIdx);
      setInputValue("");
      setComparison(null);
      setAudioNotice(null);
      setPhase(
        st && !st.completed && (st.incomplete || st.listenCount >= MAX_DICTATION_LISTENS)
          ? "checked_incomplete"
          : "typing",
      );
      focusInput();
    },
    [completedIndices, focusInput, incompleteIndices, stopAudio],
  );

  const handleCheckCurrentInput = useCallback(() => {
    const activeIdx = sessionRef.current.currentIndex;
    const sentence = exercise.sentences[activeIdx];
    if (!sentence) return;

    const existingStat = sessionRef.current.statsByIndex[activeIdx];
    if (
      existingStat &&
      !existingStat.completed &&
      (existingStat.incomplete || existingStat.listenCount >= MAX_DICTATION_LISTENS)
    ) {
      setComparison(null);
      setPhase("checked_incomplete");
      focusInput();
      return;
    }

    if (!inputValue.trim()) {
      playSentenceAudio(activeIdx);
      return;
    }

    const result = compareDictationInput(inputValue, sentence.text);
    setComparison(result);

    if (result.isExactMatch) {
      const preCheckStat = sessionRef.current.statsByIndex[activeIdx];
      const preCheckListens = preCheckStat?.listenCount ?? 0;
      const serverAlreadyCompleted = (
        liveExerciseRef.current.progress?.completedSentenceIds ?? []
      ).includes(sentence.id);
      if (
        !serverAlreadyCompleted &&
        !preCheckStat?.incomplete &&
        preCheckListens < MAX_DICTATION_LISTENS &&
        !pendingCheckpointsRef.current[sentence.id]
      ) {
        pendingCheckpointsRef.current = {
          ...pendingCheckpointsRef.current,
          [sentence.id]: {
            sentenceId: sentence.id,
            listenCount: preCheckListens,
            attempts: (preCheckStat?.attempts ?? 0) + 1,
            hintsUsed: preCheckStat?.hintsUsed ?? 0,
            userText: inputValue.trim().slice(0, 1200),
          },
        };
      }
    }

    commitSessionUpdate(
      (prev) => {
        const prevStat = prev.statsByIndex[activeIdx];
        const nextCompleted = Boolean(prevStat?.completed || result.isExactMatch);
        return {
          ...prev,
          statsByIndex: {
            ...prev.statsByIndex,
            [activeIdx]: {
              sentenceId: sentence.id,
              sentenceIndex: activeIdx,
              listenCount: prevStat?.listenCount ?? 0,
              attempts: (prevStat?.attempts ?? 0) + 1,
              hintsUsed: prevStat?.hintsUsed ?? 0,
              completed: nextCompleted,
              incomplete: nextCompleted ? false : (prevStat?.incomplete ?? false),
              userText: inputValue.trim().slice(0, 1200),
            },
          },
        };
      },
      { persistServer: true },
    );

    if (result.isExactMatch) {
      setPhase("checked_correct");
    } else {
      setPhase("checked_wrong");
    }
    focusInput();
  }, [
    commitSessionUpdate,
    exercise.sentences,
    focusInput,
    inputValue,
    playSentenceAudio,
  ]);

  const cycleSpeed = useCallback(() => {
    setPlaybackRate((prev) => {
      const idx = SPEED_OPTIONS.indexOf(prev as (typeof SPEED_OPTIONS)[number]);
      const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1;
      if (activeAudioMetaRef.current) {
        activeAudioMetaRef.current.rate = next;
      }
      if (audioRef.current) {
        audioRef.current.defaultPlaybackRate = next;
        audioRef.current.playbackRate = next;
      }
      return next;
    });
  }, []);

  const handleKeyAction = useCallback(
    (e: KeyboardEvent | React.KeyboardEvent) => {
      if (phase === "finished") return;

      // M1: Ignore IME composition keystrokes (Vietnamese Telex/VNI)
      const isComposing =
        ("nativeEvent" in e && e.nativeEvent.isComposing) ||
        ("isComposing" in e && Boolean(e.isComposing)) ||
        ("keyCode" in e && e.keyCode === 229);
      if (isComposing) return;

      // Alt+Shift => Skip current sentence as skipped/incomplete and advance
      if (e.altKey && e.shiftKey && (e.key === "Shift" || e.key === "Alt")) {
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        skipCurrentSentence();
        return;
      }

      const isActionShortcut =
        e.key === "Enter" ||
        e.key === "Tab" ||
        e.key === "F2" ||
        e.key === "Escape" ||
        (e.ctrlKey && e.code === "Space");

      // M1: Block auto-repeat when holding down action keys
      if (isActionShortcut && e.repeat) {
        e.preventDefault();
        return;
      }

      // Tab / Ctrl+Space / F2 => Replay current sentence audio
      if (
        (e.key === "Tab" && !e.shiftKey) ||
        (e.ctrlKey && e.code === "Space") ||
        e.key === "F2"
      ) {
        e.preventDefault();
        playSentenceAudio(sessionRef.current.currentIndex);
        focusInput();
        return;
      }

      // Shift+Tab => Cycle speed
      if (e.key === "Tab" && e.shiftKey) {
        e.preventDefault();
        cycleSpeed();
        focusInput();
        return;
      }

      // Escape => Stop audio in checked_correct/checked_incomplete; clear input in typing/wrong; blur when empty to allow Tab navigation (M1, L3)
      if (e.key === "Escape") {
        e.preventDefault();
        if (phase === "checked_correct" || phase === "checked_incomplete") {
          stopAudio();
          if (!inputValue) {
            inputRef.current?.blur();
          } else {
            focusInput();
          }
          return;
        }
        if (inputValue) {
          setInputValue("");
          setComparison(null);
          setPhase("typing");
          focusInput();
        } else {
          stopAudio();
          inputRef.current?.blur();
        }
        return;
      }

      // Enter => 1st Enter checks, 2nd Enter (or Enter when locked incomplete at 50 listens) advances to next sentence & auto-plays audio
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (phase === "checked_correct" || phase === "checked_incomplete") {
          advanceToNextSentence();
        } else {
          handleCheckCurrentInput();
        }
      }
    },
    [
      advanceToNextSentence,
      cycleSpeed,
      focusInput,
      handleCheckCurrentInput,
      inputValue,
      phase,
      playSentenceAudio,
      skipCurrentSentence,
      stopAudio,
    ],
  );

  // Window-level shortcut handler only for Enter/F2/Ctrl+Space when focus is on body (leaves Tab free for toolbar keyboard navigation after Esc — L3)
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement === inputRef.current) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "BUTTON" ||
        tag === "A" ||
        tag === "INPUT" ||
        tag === "SELECT" ||
        tag === "TEXTAREA" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key === "Tab") {
        // Allow normal Tab focus traversal when user intentionally blurred out via Esc
        return;
      }
      handleKeyAction(e);
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [handleKeyAction]);

  return (
    <div
      data-testid="dictation-workspace"
      className="flex h-screen h-dvh max-h-dvh w-full flex-col overflow-hidden bg-[var(--surface-page)] text-[var(--text-primary)]"
    >
      <audio
        ref={audioRef}
        preload="metadata"
        className="sr-only"
        onLoadedMetadata={(e) => {
          const activeMeta = activeAudioMetaRef.current;
          if (activeMeta && playRequestIdRef.current === activeMeta.requestId) {
            e.currentTarget.defaultPlaybackRate = activeMeta.rate;
            e.currentTarget.playbackRate = activeMeta.rate;
          }
          if (pendingSeekRef.current !== null) {
            const desired = pendingSeekRef.current;
            pendingSeekRef.current = null;
            try {
              if (Math.abs(e.currentTarget.currentTime - desired) >= 0.25) {
                e.currentTarget.currentTime = desired;
              }
            } catch {
              // Ignore
            }
          }
        }}
        onTimeUpdate={(e) => {
          if (pendingSeekRef.current !== null || e.currentTarget.seeking) {
            return;
          }
          if (
            segmentEndRef.current !== null &&
            e.currentTarget.currentTime >= segmentEndRef.current
          ) {
            const activeMeta = activeAudioMetaRef.current;
            e.currentTarget.pause();
            segmentEndRef.current = null;
            setIsPlayingAudio(false);
            if (activeMeta) {
              scheduleNextAutoplayRepeat(
                activeMeta.requestId,
                activeMeta.sentenceIndex,
                activeMeta.rate,
                (idx, rate, opts) => playSentenceAudioRef.current(idx, rate, opts),
              );
            }
          }
        }}
        onEnded={() => {
          const activeMeta = activeAudioMetaRef.current;
          setIsPlayingAudio(false);
          if (activeMeta) {
            scheduleNextAutoplayRepeat(
              activeMeta.requestId,
              activeMeta.sentenceIndex,
              activeMeta.rate,
              (idx, rate, opts) => playSentenceAudioRef.current(idx, rate, opts),
            );
          }
        }}
        onPause={() => setIsPlayingAudio(false)}
        onError={handleAudioElementError}
      />

      {/* Compact Top Header Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-3.5">
          <Link href="/" aria-label="RISE IELTS" className="inline-flex min-h-11 shrink-0 items-center">
            <RiseLogo decorative />
          </Link>
          <Link
            href="/student/dictation"
            className="inline-flex h-9 items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Danh sách bài
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-sm font-bold sm:text-base">
                {exercise.title}
              </h1>
              <Badge variant="info">
                {DIFFICULTY_LABELS[exercise.difficulty] ?? exercise.difficulty}
              </Badge>
              {isShortDrill && <Badge variant="neutral">Câu ngắn</Badge>}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Hoàn thành{" "}
              <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
                {completedIndices.length}/{totalSentences}
              </strong>{" "}
              câu ({progressPercent}% · đạt từ {passThresholdCount} câu / 80%)
              {totalIncompleteCount > 0 ? (
                <span className="ml-2 font-semibold text-[var(--semantic-error)]">
                  · Bỏ qua / chưa đạt {totalIncompleteCount} câu
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowTranslations((v) => !v);
              focusInput();
            }}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-none border px-2.5 text-xs font-semibold transition-colors",
              showTranslations
                ? "border-[var(--brand-primary)] bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)]",
            )}
          >
            <Languages className="h-3.5 w-3.5" aria-hidden="true" />
            Dịch nghĩa
          </button>

          <button
            type="button"
            onClick={() => {
              cycleSpeed();
              focusInput();
            }}
            title="Đổi tốc độ phát (Shift+Tab)"
            className="inline-flex h-9 items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
          >
            <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="tabular-nums">{playbackRate}x</span>
          </button>

          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={isResetting}
            onClick={() => void handleResetProgress()}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Làm lại
          </Button>
        </div>
      </header>

      {/* Thin Progress Bar */}
      <div className="h-1 w-full shrink-0 bg-[var(--border-subtle)]">
        <div
          className="h-full bg-[var(--brand-primary)] transition-all duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Daily Goal Progress Strip */}
      {dailyGoal && (
        <div
          data-testid="dictation-daily-goal-strip"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--semantic-info-bg)] px-4 py-2 text-xs text-[var(--semantic-info)] sm:px-6"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Mục tiêu hôm nay: {dailyGoal.title}
          </span>
          <span className="font-mono font-bold tabular-nums">
            {dailyGoal.progressValue ?? 0}/{dailyGoal.targetValue ?? dailyGoal.dailyTargetCount ?? 0} câu đúng hôm nay
          </span>
        </div>
      )}

      {/* Section Selector Tabs for FULL_TEST multi-section imports */}
      {sections.length > 1 && (
        <div
          role="tablist"
          aria-label="Chọn Section nghe chép"
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2 sm:px-6"
        >
          {sections.map((sec) => {
            const isActive = sec.indices.includes(currentIndex);
            return (
              <button
                key={sec.ordinal}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => jumpToSection(sec.indices)}
                className={cn(
                  "rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
                  isActive
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]",
                )}
              >
                Section {sec.ordinal}{" "}
                <span className="ml-1 font-mono tabular-nums opacity-85">
                  ({sec.completedCount}/{sec.indices.length})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="mx-auto mt-2 flex w-full max-w-5xl items-center justify-between gap-2 rounded-none border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-4 py-2 text-xs font-medium text-[var(--semantic-error)]"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Chưa đồng bộ được tiến độ lên máy chủ: {saveError}
          </span>
          <button
            type="button"
            onClick={() => {
              saveDirtyRef.current = true;
              void flushSaveQueue();
            }}
            className="inline-flex items-center gap-1 font-bold underline"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Thử lưu lại
          </button>
        </div>
      )}

      {/* TWO-FRAME VERTICAL LAYOUT (or single centered drill pane for SHORT_DRILL) */}
      <div
        className={cn(
          "mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-3 overflow-hidden p-4 sm:p-5",
          isShortDrill && "justify-center",
        )}
      >
        {/* TOP PANE: Đoạn đã chép (hidden on SHORT_DRILL) */}
        {!isShortDrill && (
        <section
          aria-label="Đoạn đã chép"
          data-testid="dictation-transcript-pane"
          className="rise-chamfer-16 flex min-h-0 flex-1 flex-col overflow-hidden rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)]"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[var(--semantic-pass)]" aria-hidden="true" />
              <h2 className="text-xs font-bold tracking-wider text-[var(--text-primary)] uppercase">
                Đoạn đã chép ({completedIndices.length}/{totalSentences} câu hoàn thành
                {incompleteIndices.length > 0
                  ? ` · ${incompleteIndices.length} câu chưa hoàn thành`
                  : ""}
                )
              </h2>
            </div>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Các câu chép chính xác sẽ ghép thành đoạn hoàn chỉnh tại đây
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {completedSentences.length === 0 ? (
              <div className="flex h-full min-h-[110px] flex-col items-center justify-center text-center">
                <Headphones
                  className="mb-2 h-7 w-7 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-[var(--text-secondary)]">
                  Chưa có câu nào được chép xong.
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Nhấn{" "}
                  <kbd className="rounded-none border border-[var(--border-input)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                    Tab
                  </kbd>{" "}
                  hoặc{" "}
                  <kbd className="rounded-none border border-[var(--border-input)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                    F2
                  </kbd>{" "}
                  để nghe câu đầu tiên, gõ vào khung dưới rồi nhấn{" "}
                  <kbd className="rounded-none border border-[var(--border-input)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                    Enter
                  </kbd>
                  .
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p
                  data-testid="dictation-completed-paragraph"
                  className="font-reading text-[16px] leading-relaxed text-[var(--text-primary)]"
                >
                  {completedSentences.map(({ index, sentence, isIncomplete }, idx) => (
                    <span
                      key={sentence.id}
                      className={cn(
                        isIncomplete
                          ? "rounded-none bg-[var(--semantic-error-bg)] px-1 py-0.5 text-[var(--semantic-error)]"
                          : idx === completedSentences.length - 1
                            ? "rounded-none bg-[var(--semantic-pass-bg)] px-1 py-0.5 text-[var(--semantic-pass)]"
                            : "",
                      )}
                    >
                      <span className="mr-1 font-mono text-[11px] font-bold text-[var(--text-muted)]">
                        [{index + 1}]
                      </span>
                      {isIncomplete ? (
                        <span className="mr-1 inline-flex items-center rounded-none border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--semantic-error)]">
                          Chưa hoàn thành
                        </span>
                      ) : null}
                      {sentence.text}{" "}
                    </span>
                  ))}
                </p>

                {showTranslations &&
                  completedSentences.some((s) => s.sentence.translationVi) && (
                    <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
                      <p className="text-[11px] font-bold tracking-wider text-[var(--text-muted)] uppercase">
                        Bản dịch tham khảo
                      </p>
                      {completedSentences.map(({ index, sentence }) =>
                        sentence.translationVi ? (
                          <p
                            key={`${sentence.id}-vi`}
                            className="text-xs leading-relaxed text-[var(--text-secondary)]"
                          >
                            <span className="mr-1.5 font-mono font-semibold text-[var(--text-muted)]">
                              [{index + 1}]
                            </span>
                            {sentence.translationVi}
                          </p>
                        ) : null,
                      )}
                    </div>
                  )}
                <div ref={transcriptEndRef} />
              </div>
            )}
          </div>
        </section>
        )}

        {/* BOTTOM PANE: Câu đang gõ */}
        <section
          aria-label="Câu đang gõ"
          data-testid="dictation-typing-pane"
          className="rise-chamfer-16 flex shrink-0 flex-col gap-3 rounded-none border-2 border-[var(--brand-primary)]/35 bg-[var(--surface-card)] p-4 sm:p-5"
        >
          {phase === "finished" ? (
            !isExercisePassed ? (
              <Card className="rounded-none border-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] text-center">
                <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-2">
                  <AlertCircle className="h-8 w-8 text-[var(--semantic-error)]" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[var(--text-primary)]">
                    Chưa hoàn thành toàn bộ bài nghe chép
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Đúng <strong>{completedIndices.length}/{totalSentences}</strong> câu ({progressPercent}%) ·{" "}
                    <strong className="text-[var(--semantic-error)]">
                      Chưa hoàn thành {totalIncompleteCount} câu
                    </strong>{" "}
                    — cần ít nhất <strong>{passThresholdCount} câu (80%)</strong> để hoàn thành bài.
                  </p>
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={isResetting}
                      onClick={() => void handleResetProgress()}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Chép lại từ đầu
                    </Button>
                    <Link
                      href="/student/dictation"
                      className="inline-flex h-9 items-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
                    >
                      Chọn bài khác
                    </Link>
                  </div>
                </div>
              </Card>
            ) : (
              <Card className="rounded-none border-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] text-center">
                <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-2">
                  <Sparkles className="h-8 w-8 text-[var(--semantic-pass)]" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[var(--text-primary)]">
                    {totalIncompleteCount === 0
                      ? `Chúc mừng! Bạn đã hoàn thành toàn bộ ${totalSentences} câu!`
                      : `Hoàn thành bài! Đúng ${completedIndices.length}/${totalSentences} câu (${progressPercent}%)`}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {totalIncompleteCount > 0
                      ? `Bạn đã đạt yêu cầu ≥ 80% (${totalIncompleteCount} câu bỏ qua / chưa hoàn thành).`
                      : "Toàn bộ đoạn văn đã được ghép hoàn chỉnh. Bạn có thể đọc lại hoặc làm lại bài để tăng tốc độ phản xạ."}
                  </p>
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={isResetting}
                      onClick={() => void handleResetProgress()}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Chép lại từ đầu
                    </Button>
                    <Link
                      href="/student/dictation"
                      className="inline-flex h-9 items-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
                    >
                      Chọn bài khác
                    </Link>
                  </div>
                </div>
              </Card>
            )
          ) : currentSentence ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center rounded-none bg-[var(--text-primary)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--surface-card)]">
                    Câu {currentIndex + 1} / {totalSentences}
                  </span>

                  <button
                    type="button"
                    data-testid="dictation-play-btn"
                    onClick={() => {
                      if (isPlayingAudio) {
                        stopAudio();
                      } else {
                        playSentenceAudio(currentIndex);
                      }
                      focusInput();
                    }}
                    disabled={hint.isMaxListensReached && !isPlayingAudio}
                    className={cn(
                      "inline-flex h-9 items-center gap-1.5 rounded-none px-3.5 text-xs font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                      isPlayingAudio
                        ? "bg-[var(--semantic-error)] hover:opacity-90"
                        : "bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)]",
                    )}
                  >
                    {isPlayingAudio ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        Đang phát...
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        Nghe lại (Tab)
                      </>
                    )}
                  </button>

                  {!exercise.hasAudio && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Giọng đọc chuẩn (TTS)
                    </span>
                  )}
                  <div
                    role="group"
                    aria-label="Tự phát khi sang câu"
                    className="flex flex-wrap items-center gap-1"
                  >
                    <span className="mr-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                      Tự phát khi sang câu:
                    </span>
                    {AUTOPLAY_OPTIONS.map((opt) => {
                      const active = autoplayCount === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setAutoplayCount(opt.value);
                            if (opt.value === 0) cancelAutoplayQueue();
                            focusInput();
                          }}
                          className={cn(
                            "h-7 rounded-none border px-2 text-[11px] font-semibold transition-colors",
                            active
                              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                              : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="dictation-listen-count"
                    className={cn(
                      "inline-flex items-center gap-1 rounded-none border px-2.5 py-1 font-mono text-xs font-bold tabular-nums",
                      hint.isMaxListensReached
                        ? "border-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-primary)]",
                    )}
                  >
                    <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                    {hint.listenCount} / {hint.maxListens} lần nghe
                  </span>

                  <div
                    aria-label="Các mốc mở khóa gợi ý"
                    className="hidden items-center gap-1 sm:flex"
                  >
                    {HINT_MILESTONES.map((milestone) => {
                      const unlocked = hint.listenCount >= milestone;
                      return (
                        <span
                          key={milestone}
                          title={`Mốc ${milestone} lần nghe: Gợi ý cấp ${milestone / 10}/5`}
                          className={cn(
                            "rounded-none px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums transition-colors",
                            unlocked
                              ? "bg-[var(--semantic-warn)] text-[var(--surface-card)]"
                              : "bg-[var(--surface-subtle)] text-[var(--text-muted)]",
                          )}
                        >
                          {milestone}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              {hint.hintText ? (
                <div
                  data-testid="dictation-hint-box"
                  className="rounded-none border border-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[var(--semantic-warn)]">
                      <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                      {hint.label}
                    </span>
                    {hint.nextMilestone !== null ? (
                      <span className="text-[11px] text-[var(--semantic-warn)]">
                        Còn <strong>{hint.listensUntilNextHint}</strong> lần nghe để mở mốc{" "}
                        {hint.nextMilestone}
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-[var(--semantic-error)]">
                        Chạm mốc 50 lần nghe — Câu này được đánh dấu Chưa hoàn thành
                      </span>
                    )}
                  </div>
                  <p
                    data-testid="dictation-hint-text"
                    className="mt-1.5 font-mono text-sm font-semibold tracking-wide text-[var(--text-primary)]"
                  >
                    {hint.hintText}
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Lightbulb className="h-3.5 w-3.5 text-[var(--semantic-warn)]" aria-hidden="true" />
                    Gợi ý tự động mở sau mỗi <strong>10 lần nghe</strong> (tối đa 50 lần)
                  </span>
                  <span className="tabular-nums">
                    Còn <strong>{hint.listensUntilNextHint}</strong> lần nghe để mở gợi ý 1/5
                  </span>
                </div>
              )}

              {audioNotice && (
                <p role="status" className="text-xs font-medium text-[var(--semantic-warn)]">
                  {audioNotice}
                </p>
              )}

              {phase === "checked_incomplete" && (
                <div
                  role="status"
                  data-testid="dictation-incomplete-banner"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-[var(--text-primary)]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--semantic-error)]">
                      <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Chưa hoàn thành câu này (đã chạm mốc 50/50 lần nghe)
                    </div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {currentSentence.text}
                    </p>
                    {showTranslations && currentSentence.translationVi && (
                      <p className="text-xs italic text-[var(--text-secondary)]">
                        {currentSentence.translationVi}
                      </p>
                    )}
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-1.5 rounded-none bg-[var(--semantic-error)] px-3 py-1.5 text-xs font-bold text-[var(--surface-card)]">
                    <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Nhấn Enter để qua câu mới &amp; tự phát audio
                  </div>
                </div>
              )}

              {phase === "checked_correct" && (
                <div
                  role="status"
                  data-testid="dictation-feedback-correct"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] px-3.5 py-2.5 text-[var(--text-primary)]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--semantic-pass)]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Chính xác 100%!
                    </div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {currentSentence.text}
                    </p>
                    {showTranslations && currentSentence.translationVi && (
                      <p className="text-xs italic text-[var(--text-secondary)]">
                        {currentSentence.translationVi}
                      </p>
                    )}
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-1.5 rounded-none bg-[var(--semantic-pass)] px-3 py-1.5 text-xs font-bold text-[var(--surface-card)]">
                    <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Nhấn Enter lần 2 để qua câu mới &amp; tự phát audio
                  </div>
                </div>
              )}

              {phase === "checked_wrong" && comparison && (
                <div
                  role="status"
                  data-testid="dictation-feedback-wrong"
                  className="space-y-2 rounded-none border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[var(--semantic-error)]">
                      <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Chưa chính xác ({comparison.matchedCount}/{comparison.totalTargetWords} từ đúng · {comparison.accuracyPercent}%)
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      Sửa trực tiếp rồi nhấn <strong>Enter</strong> để kiểm tra lại, hoặc{" "}
                      <strong>Tab / F2</strong> để nghe lại
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                    {comparison.tokens.map((tok, idx) => (
                      <span
                        key={idx}
                        className={cn(
                          "rounded-none px-1.5 py-0.5 font-semibold",
                          tok.status === "correct" &&
                            "bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
                          tok.status === "wrong" &&
                            "border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] text-[var(--semantic-error)] line-through",
                          tok.status === "extra" &&
                            "bg-[var(--semantic-error-bg)] text-[var(--semantic-error)] underline decoration-wavy",
                          tok.status === "missing" &&
                            "border border-dashed border-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
                        )}
                      >
                        {tok.display}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="dictation-typing-input" className="sr-only">
                  Nhập câu bạn nghe được
                </label>
                <input
                  id="dictation-typing-input"
                  ref={inputRef}
                  data-testid="dictation-input"
                  type="text"
                  maxLength={1200}
                  autoFocus
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  readOnly={phase === "checked_correct" || phase === "checked_incomplete"}
                  value={inputValue}
                  onChange={(e) => {
                    if (phase === "checked_correct" || phase === "checked_incomplete") return;
                    cancelAutoplayQueue();
                    setInputValue(e.target.value);
                    if (phase === "checked_wrong") {
                      setPhase("typing");
                    }
                  }}
                  onKeyDown={handleKeyAction}
                  placeholder={
                    phase === "checked_correct" || phase === "checked_incomplete"
                      ? "Nhấn Enter để chuyển câu tiếp theo và tự phát audio..."
                      : "Gõ chính xác câu bạn nghe được rồi nhấn Enter để kiểm tra..."
                  }
                  className={cn(
                    "h-12 w-full min-w-[240px] flex-1 rounded-none border-2 px-4 text-base font-medium text-[var(--text-primary)] transition-colors focus:outline-hidden",
                    phase === "checked_correct"
                      ? "border-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)]"
                      : phase === "checked_incomplete"
                        ? "border-[var(--semantic-error)] bg-[var(--semantic-error-bg)]"
                        : phase === "checked_wrong"
                          ? "border-[var(--semantic-error)] bg-[var(--surface-card)]"
                          : "border-[var(--border-input)] bg-[var(--surface-card)] focus:border-[var(--brand-primary)]",
                  )}
                />
                <Button
                  type="button"
                  variant={
                    phase === "checked_correct" || phase === "checked_incomplete"
                      ? "primary"
                      : "secondary"
                  }
                  size="md"
                  onClick={() => {
                    if (phase === "checked_correct" || phase === "checked_incomplete") {
                      advanceToNextSentence();
                    } else {
                      handleCheckCurrentInput();
                    }
                  }}
                >
                  <CornerDownLeft className="h-4 w-4" aria-hidden="true" />
                  {phase === "checked_correct" || phase === "checked_incomplete"
                    ? "Câu tiếp (Enter)"
                    : "Kiểm tra (Enter)"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={skipCurrentSentence}
                  data-testid="dictation-skip-btn"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  Bỏ qua câu này Alt + Shift
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                  Phím tắt:
                </span>
                <span>
                  <kbd className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    Enter
                  </kbd>{" "}
                  Kiểm tra
                </span>
                <span>
                  <kbd className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    Enter
                  </kbd>{" "}
                  lần 2 · Sang câu mới, tự phát audio
                </span>
                <span>
                  <kbd className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    Tab
                  </kbd>{" "}
                  Nghe lại
                </span>
                <span>
                  <kbd className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    Alt + Shift
                  </kbd>{" "}
                  Bỏ qua câu
                </span>
                <span>
                  <kbd className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    Shift+Tab
                  </kbd>{" "}
                  Đổi tốc độ
                </span>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
