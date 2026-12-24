"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { examAttemptsApi } from "@/lib/api/endpoints/exam-attempts";
import { normalizeApiError } from "@/lib/api/error";
import type { ExamAnswerValue, ExamAttemptDetail } from "@/lib/api/types";
import { isAnsweredValue, serializeAttemptAnswers } from "./question-meta";

export type ExamAutosaveStatus = "idle" | "saving" | "saved" | "unsynced" | "conflict";

export interface UseExamAutosaveOptions {
  attemptId: string;
  initialAnswers: Record<string, ExamAnswerValue>;
  initialFlaggedIds?: string[];
  initialRevision: number;
  remainingSeconds?: number | null;
  disabled?: boolean;
  onServerSync?: (info: { serverTime: string; remainingSeconds: number }) => void;
  onAttemptLocked?: (reason: "EXPIRED" | "SUBMITTED") => void;
}

interface CachedExamDraft {
  answers?: Record<string, ExamAnswerValue>;
  flaggedQuestionIds?: string[];
  dirtyQuestionIds?: string[];
  baseAnswers?: Record<string, ExamAnswerValue>;
  dirtyFlagged?: boolean;
  revision?: number;
  updatedAt?: number;
}

const STORAGE_PREFIX = "ielts-exam-draft-v2:";

function readCachedDraft(attemptId: string): CachedExamDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${attemptId}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedExamDraft;
  } catch {
    return null;
  }
}

function writeCachedDraft(
  attemptId: string,
  answers: Record<string, ExamAnswerValue>,
  flaggedQuestionIds: string[],
  dirtyQuestionIds: string[],
  dirtyFlagged: boolean,
  revision: number,
  baseAnswers: Record<string, ExamAnswerValue>,
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${STORAGE_PREFIX}${attemptId}`,
      JSON.stringify({
        answers,
        flaggedQuestionIds,
        dirtyQuestionIds,
        dirtyFlagged,
        revision,
        baseAnswers: Object.fromEntries(dirtyQuestionIds.map(id => [id, baseAnswers[id]])),
        updatedAt: Date.now(),
      }),
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function clearCachedExamDraft(attemptId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${attemptId}`);
  } catch {
    // Ignore storage cleanup error
  }
}

export function useExamAutosave({
  attemptId,
  initialAnswers,
  initialFlaggedIds = [],
  initialRevision,
  remainingSeconds,
  disabled = false,
  onServerSync,
  onAttemptLocked,
}: UseExamAutosaveOptions) {
  const [cached] = useState(() => readCachedDraft(attemptId));
  const [initialCached] = useState(() => {
    if (!cached || cached.revision === initialRevision) return cached;
    // Restore unrelated offline edits, but never replay a stale answer over a newer one.
    const dirtyQuestionIds = cached.dirtyQuestionIds?.filter(id =>
      cached.baseAnswers && JSON.stringify(cached.baseAnswers[id]) === JSON.stringify(initialAnswers[id]),
    );
    return dirtyQuestionIds?.length ? { ...cached, dirtyQuestionIds, dirtyFlagged: false } : null;
  });
  const savedAnswersRef = useRef(initialAnswers);
  const [conflictNotice, setConflictNotice] = useState<string | null>(() =>
    cached?.dirtyQuestionIds?.length !== initialCached?.dirtyQuestionIds?.length
      ? "Bài đã thay đổi ở tab khác. Đã giữ đáp án máy chủ ở các câu trùng, hãy kiểm tra lại."
      : null,
  );
  const conflictCount = useRef(0);

  const [answers, setAnswers] = useState<Record<string, ExamAnswerValue>>(() => {
    const merged: Record<string, ExamAnswerValue> = { ...initialAnswers };
    if (initialCached?.answers) {
      if (Array.isArray(initialCached.dirtyQuestionIds) && initialCached.dirtyQuestionIds.length > 0) {
        for (const qid of initialCached.dirtyQuestionIds) {
          if (Object.prototype.hasOwnProperty.call(initialCached.answers, qid)) {
            merged[qid] = initialCached.answers[qid]!;
          }
        }
      } else if (Object.keys(initialAnswers).length === 0) {
        Object.assign(merged, initialCached.answers);
      }
    }
    return merged;
  });

  const [flaggedIds, setFlaggedIds] = useState<string[]>(() =>
    initialCached?.dirtyFlagged && Array.isArray(initialCached.flaggedQuestionIds)
      ? [...initialCached.flaggedQuestionIds]
      : [...initialFlaggedIds],
  );
  const [revision, setRevision] = useState<number>(initialRevision);
  const [syncStatus, setSyncStatus] = useState<ExamAutosaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const answersRef = useRef(answers);
  const flaggedRef = useRef(flaggedIds);
  const revisionRef = useRef(revision);
  const dirtyQuestionIdsRef = useRef<Set<string>>(
    new Set(initialCached?.dirtyQuestionIds ?? []),
  );
  const clearedQuestionIdsRef = useRef<Set<string>>(
    new Set(
      (initialCached?.dirtyQuestionIds ?? []).filter(
        (qid) => !isAnsweredValue(initialCached?.answers?.[qid]),
      ),
    ),
  );
  const dirtyFlaggedRef = useRef<boolean>(Boolean(initialCached?.dirtyFlagged));
  // Keep the unsent snapshot recoverable if another edit occurs while the request is in flight.
  const pendingKeysRef = useRef(new Set<string>());
  const pendingFlagsRef = useRef(false);
  const inFlightPromiseRef = useRef<Promise<number> | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const remainingSecondsRef = useRef<number | null | undefined>(remainingSeconds);
  const flushed5sRef = useRef(false);
  const flushed2sRef = useRef(false);

  const onServerSyncRef = useRef(onServerSync);
  const onAttemptLockedRef = useRef(onAttemptLocked);

  useEffect(() => {
    remainingSecondsRef.current = remainingSeconds;
  }, [remainingSeconds]);

  useEffect(() => {
    onServerSyncRef.current = onServerSync;
  }, [onServerSync]);

  useEffect(() => {
    onAttemptLockedRef.current = onAttemptLocked;
  }, [onAttemptLocked]);

  const mergeLatest = useCallback((latest: ExamAttemptDetail) => {
    revisionRef.current = latest.revision;
    setRevision(latest.revision);

    // Three-way merge: retry only edits whose server value has not changed.
    const mergedAnswers = { ...latest.answers };
    const conflicts: string[] = [];
    for (const key of dirtyQuestionIdsRef.current) {
      const remote = JSON.stringify(latest.answers[key]);
      const local = answersRef.current[key];
      if (remote !== JSON.stringify(savedAnswersRef.current[key])) {
        if (remote !== JSON.stringify(local)) conflicts.push(key);
        dirtyQuestionIdsRef.current.delete(key);
        clearedQuestionIdsRef.current.delete(key);
      } else if (local !== undefined) {
        mergedAnswers[key] = local;
      }
    }
    savedAnswersRef.current = latest.answers;
    if (!dirtyFlaggedRef.current) {
      flaggedRef.current = latest.flaggedQuestionIds ?? [];
      setFlaggedIds(flaggedRef.current);
    }
    if (conflicts.length) {
      conflictCount.current++;
      setConflictNotice("Câu " + conflicts.join(", ") + " đã được sửa ở tab khác. Đã giữ đáp án trên máy chủ. Hãy kiểm tra lại trước khi nộp.");
    }
    answersRef.current = mergedAnswers;
    setAnswers(mergedAnswers);
    writeCachedDraft(
      attemptId,
      mergedAnswers,
      flaggedRef.current,
      Array.from(dirtyQuestionIdsRef.current),
      dirtyFlaggedRef.current,
      latest.revision,
      savedAnswersRef.current,
    );
  }, [attemptId]);

  const syncRejectedSubmit = useCallback((latest: ExamAttemptDetail) => {
    if (inFlightPromiseRef.current || latest.revision <= revisionRef.current) return false;
    mergeLatest(latest);
    setConflictNotice("Bài đã thay đổi ở tab khác. Hãy kiểm tra lại đáp án trước khi nộp.");
    setSyncStatus("idle");
    setErrorMessage(null);
    return true;
  }, [mergeLatest]);

  const persistDraftToServer = useCallback(async (): Promise<number> => {
    if (disabled) return revisionRef.current;

    while (inFlightPromiseRef.current) {
      await inFlightPromiseRef.current.catch(() => revisionRef.current);
    }

    const hasDirty =
      dirtyQuestionIdsRef.current.size > 0 || dirtyFlaggedRef.current;
    if (!hasDirty) {
      return revisionRef.current;
    }

    setSyncStatus("saving");
    setErrorMessage(null);

    const runSave = async (attemptRetry = true): Promise<number> => {
      const explicitKeys = new Set([
        ...dirtyQuestionIdsRef.current,
        ...clearedQuestionIdsRef.current,
      ]);
      const serialized = serializeAttemptAnswers(answersRef.current, explicitKeys);
      const snapshotFlags = [...flaggedRef.current];
      const baseRevision = revisionRef.current;
      // Clear dirty markers prior to network call; any edits during the request re-add themselves
      const savingDirtyKeys = new Set(dirtyQuestionIdsRef.current);
      const savingDirtyFlagged = dirtyFlaggedRef.current;
      pendingKeysRef.current = savingDirtyKeys;
      pendingFlagsRef.current = savingDirtyFlagged;
      dirtyQuestionIdsRef.current.clear();
      dirtyFlaggedRef.current = false;

      try {
        const res = await examAttemptsApi.saveAnswers(attemptId, {
          baseRevision,
          answers: serialized,
          flaggedQuestionIds: snapshotFlags,
        });

        pendingKeysRef.current.clear();
        pendingFlagsRef.current = false;
        savedAnswersRef.current = serialized;
        revisionRef.current = res.revision;
        setRevision(res.revision);
        writeCachedDraft(
          attemptId,
          answersRef.current,
          flaggedRef.current,
          Array.from(dirtyQuestionIdsRef.current),
          dirtyFlaggedRef.current,
          res.revision,
          savedAnswersRef.current,
        );
        onServerSyncRef.current?.({
          serverTime: res.serverTime,
          remainingSeconds: res.remainingSeconds,
        });

        setLastSavedAt(res.savedAt);
        setSyncStatus("saved");
        setErrorMessage(null);
        return res.revision;
      } catch (err) {
        pendingKeysRef.current = new Set();
        pendingFlagsRef.current = false;
        const normalized = normalizeApiError(err);

        if (normalized.code === "ATTEMPT_EXPIRED") {
          setSyncStatus("unsynced");
          setErrorMessage(normalized.message);
          onAttemptLockedRef.current?.("EXPIRED");
          throw normalized;
        }
        if (normalized.code === "ATTEMPT_ALREADY_SUBMITTED") {
          setSyncStatus("unsynced");
          onAttemptLockedRef.current?.("SUBMITTED");
          throw normalized;
        }

        // Re-restore dirty keys since save failed
        for (const key of savingDirtyKeys) {
          dirtyQuestionIdsRef.current.add(key);
        }
        if (savingDirtyFlagged) {
          dirtyFlaggedRef.current = true;
        }
        writeCachedDraft(
          attemptId,
          answersRef.current,
          flaggedRef.current,
          Array.from(dirtyQuestionIdsRef.current),
          dirtyFlaggedRef.current,
          revisionRef.current,
          savedAnswersRef.current,
        );

        if (normalized.code === "ANSWERS_REVISION_CONFLICT" && attemptRetry) {
          setSyncStatus("conflict");
          setErrorMessage("Phiên thi vừa có cập nhật mới, đang tự đồng bộ lại...");
          const latest = await examAttemptsApi.getById(attemptId);
          mergeLatest(latest);
          if (!dirtyQuestionIdsRef.current.size && !dirtyFlaggedRef.current) {
            setSyncStatus("idle");
            setErrorMessage(null);
            return latest.revision;
          }
          return runSave(false);
        }

        setSyncStatus("unsynced");
        setErrorMessage(normalized.message || "Không thể lưu nháp lên máy chủ.");
        throw normalized;
      }
    };

    const promise = runSave(true);
    inFlightPromiseRef.current = promise;
    try {
      return await promise;
    } finally {
      if (inFlightPromiseRef.current === promise) {
        inFlightPromiseRef.current = null;
      }
    }
  }, [attemptId, disabled, mergeLatest]);

  const flush = useCallback(async (): Promise<number> => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    return persistDraftToServer().catch(() => revisionRef.current);
  }, [persistDraftToServer]);

  const scheduleAutosave = useCallback(() => {
    if (disabled) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    const rem = remainingSecondsRef.current;
    const debounceMs = typeof rem === "number" && rem <= 15 ? 200 : 1100;
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void persistDraftToServer().catch(() => {
        // Error state already exposed via syncStatus/errorMessage
      });
    }, debounceMs);
  }, [disabled, persistDraftToServer]);

  useEffect(() => {
    flushed5sRef.current = false;
    flushed2sRef.current = false;
  }, [attemptId]);

  useEffect(() => {
    if (disabled || typeof remainingSeconds !== "number") {
      return;
    }
    if (remainingSeconds > 5) {
      flushed5sRef.current = false;
    }
    if (remainingSeconds > 2) {
      flushed2sRef.current = false;
    }
    if (remainingSeconds <= 0) {
      return;
    }
    const hasDirty = dirtyQuestionIdsRef.current.size > 0 || dirtyFlaggedRef.current;
    if (remainingSeconds <= 2 && !flushed2sRef.current) {
      flushed2sRef.current = true;
      flushed5sRef.current = true;
      if (hasDirty) {
        void flush();
      }
      return;
    }
    if (remainingSeconds <= 5 && !flushed5sRef.current) {
      flushed5sRef.current = true;
      if (hasDirty) {
        void flush();
      }
      return;
    }
    if (remainingSeconds <= 15 && hasDirty && debounceTimerRef.current !== null) {
      scheduleAutosave();
    }
  }, [disabled, flush, remainingSeconds, scheduleAutosave]);

  useEffect(() => {
    if (!disabled && (dirtyQuestionIdsRef.current.size > 0 || dirtyFlaggedRef.current)) {
      scheduleAutosave();
    }
  }, [disabled, scheduleAutosave]);

  useEffect(() => {
    if (disabled) return;
    const reconnect = () => { void flush(); };
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [disabled, flush]);

  const cacheLocalEdit = useCallback(() => {
    writeCachedDraft(
      attemptId,
      answersRef.current,
      flaggedRef.current,
      [...new Set([...dirtyQuestionIdsRef.current, ...pendingKeysRef.current])],
      dirtyFlaggedRef.current || pendingFlagsRef.current,
      revisionRef.current,
      savedAnswersRef.current,
    );
  }, [attemptId]);

  const setAnswer = useCallback(
    (questionId: string, value: ExamAnswerValue) => {
      if (disabled) return;
      dirtyQuestionIdsRef.current.add(questionId);
      if (isAnsweredValue(value)) {
        clearedQuestionIdsRef.current.delete(questionId);
      } else {
        clearedQuestionIdsRef.current.add(questionId);
      }
      answersRef.current = { ...answersRef.current, [questionId]: value };
      setAnswers(answersRef.current);
      cacheLocalEdit();
      scheduleAutosave();
    },
    [cacheLocalEdit, disabled, scheduleAutosave],
  );

  const toggleFlag = useCallback(
    (questionId: string) => {
      if (disabled) return;
      dirtyFlaggedRef.current = true;
      const prev = flaggedRef.current;
      flaggedRef.current = prev.includes(questionId)
        ? prev.filter(id => id !== questionId)
        : [...prev, questionId];
      setFlaggedIds(flaggedRef.current);
      cacheLocalEdit();
      scheduleAutosave();
    },
    [cacheLocalEdit, disabled, scheduleAutosave],
  );

  const flushBeforeSubmit = useCallback(async (): Promise<{
    revision: number;
    answers: Record<string, ExamAnswerValue>;
    flaggedQuestionIds: string[];
  }> => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const before = conflictCount.current;
    let finalRev = await persistDraftToServer();
    // The student may keep typing while Save and exit waits for the network.
    while (!disabled && (dirtyQuestionIdsRef.current.size || dirtyFlaggedRef.current)) {
      finalRev = await persistDraftToServer();
    }
    if (before !== conflictCount.current) {
      throw new Error("Đáp án đã thay đổi ở tab khác. Hãy kiểm tra lại trước khi nộp.");
    }
    const explicitKeys = new Set([
      ...dirtyQuestionIdsRef.current,
      ...clearedQuestionIdsRef.current,
    ]);
    return {
      revision: finalRev,
      answers: serializeAttemptAnswers(answersRef.current, explicitKeys),
      flaggedQuestionIds: [...flaggedRef.current],
    };
  }, [disabled, persistDraftToServer]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  return {
    answers,
    flaggedIds,
    revision,
    syncStatus,
    lastSavedAt,
    errorMessage,
    conflictNotice,
    syncRejectedSubmit,
    setAnswer,
    toggleFlag,
    flush,
    flushBeforeSubmit,
  };
}
