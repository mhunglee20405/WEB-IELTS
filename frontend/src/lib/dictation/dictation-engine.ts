export const DICTATION_HINT_STEP = 10;
export const MAX_DICTATION_LISTENS = 50;
export const MAX_DICTATION_HINT_LEVEL = 5;
export const DICTATION_LONG_SENTENCE_WORD_LIMIT = 25;
export const DICTATION_PASS_RATIO = 0.8;

export interface SplitDictationPart {
  text: string;
  startTime?: number;
  endTime?: number;
}

export type DictationDiffStatus = "correct" | "wrong" | "missing" | "extra";

export interface DictationDiffToken {
  status: DictationDiffStatus;
  /** Display token for matched/wrong/extra word; masked for missing */
  display: string;
  actual?: string;
}

export interface DictationComparisonResult {
  isExactMatch: boolean;
  matchedCount: number;
  totalTargetWords: number;
  accuracyPercent: number;
  tokens: DictationDiffToken[];
}

export interface DictationHintResult {
  listenCount: number;
  maxListens: number;
  level: number; // 0..5
  maxLevel: number;
  nextMilestone: number | null;
  listensUntilNextHint: number;
  isMaxListensReached: boolean;
  isFullReveal: boolean;
  label: string;
  hintText: string | null;
}

export function normalizeDictationToken(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[’‘`ʼʹ]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function tokenizeDictationWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => normalizeDictationToken(w).length > 0);
}

/**
 * Aligns student's typed words against target sentence using LCS so a single
 * omitted or inserted word does not cascade errors across the rest of the sentence.
 */
export function compareDictationInput(
  userInput: string,
  targetText: string,
): DictationComparisonResult {
  const targetDisplay = tokenizeDictationWords(targetText);
  const userDisplay = tokenizeDictationWords(userInput);

  const targetNorm = targetDisplay.map(normalizeDictationToken);
  const userNorm = userDisplay.map(normalizeDictationToken);

  const m = targetNorm.length;
  const n = userNorm.length;

  if (m === 0) {
    return {
      isExactMatch: false,
      matchedCount: 0,
      totalTargetWords: 0,
      accuracyPercent: 0,
      tokens: userDisplay.map((w) => ({ status: "extra", display: w, actual: w })),
    };
  }

  // LCS DP table
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array<number>(n + 1).fill(0),
  );
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (targetNorm[i] === userNorm[j]) {
        dp[i]![j] = dp[i + 1]![j + 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const tokens: DictationDiffToken[] = [];
  let i = 0;
  let j = 0;
  let matchedCount = 0;

  while (i < m && j < n) {
    if (targetNorm[i] === userNorm[j]) {
      tokens.push({
        status: "correct",
        display: targetDisplay[i]!,
        actual: userDisplay[j]!,
      });
      matchedCount++;
      i++;
      j++;
    } else if (
      dp[i + 1]![j]! === dp[i]![j + 1]! &&
      dp[i + 1]![j + 1]! === dp[i]![j]!
    ) {
      tokens.push({
        status: "wrong",
        display: userDisplay[j]!,
        actual: userDisplay[j]!,
      });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      tokens.push({
        status: "missing",
        display: "___",
      });
      i++;
    } else {
      tokens.push({
        status: "extra",
        display: userDisplay[j]!,
        actual: userDisplay[j]!,
      });
      j++;
    }
  }

  while (i < m) {
    tokens.push({
      status: "missing",
      display: "___",
    });
    i++;
  }

  while (j < n) {
    tokens.push({
      status: "extra",
      display: userDisplay[j]!,
      actual: userDisplay[j]!,
    });
    j++;
  }

  const isExactMatch = matchedCount === m && n === m;
  // R14 & L1: Penalize extra/missing/wrong words and reserve 100% strictly for exact matches
  const denom = Math.max(m, n);
  const rawPercent = denom > 0 ? Math.round((matchedCount / denom) * 100) : 0;
  const accuracyPercent = isExactMatch ? 100 : Math.min(99, rawPercent);

  return {
    isExactMatch,
    matchedCount,
    totalTargetWords: m,
    accuracyPercent,
    tokens,
  };
}

/**
 * Masks only the alphanumeric core of a word while preserving outer punctuation
 * (e.g. `“Hello,”` -> `“H____,”` instead of swallowing the first letter `H`).
 */
function maskWord(
  word: string,
  mode: "first" | "first-last" | "prefix2" | "prefix2-last",
): string {
  const normalized = word
    .normalize("NFC")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[’‘`ʼʹ]/g, "'");
  const match = /^([^\p{L}\p{N}]*)([\p{L}\p{N}](?:.*[\p{L}\p{N}])?)([^\p{L}\p{N}]*)$/u.exec(
    normalized,
  );
  if (!match) {
    return word;
  }

  const leading = match[1] ?? "";
  const core = match[2] ?? "";
  const trailing = match[3] ?? "";

  if (core.length <= 1) {
    return word;
  }

  let maskedCore: string;
  if (mode === "first") {
    maskedCore = `${core[0]}${"_".repeat(Math.max(1, core.length - 1))}`;
  } else if (mode === "first-last") {
    if (core.length <= 2) {
      maskedCore = `${core[0]}_`;
    } else {
      maskedCore = `${core[0]}${"_".repeat(core.length - 2)}${core[core.length - 1]}`;
    }
  } else if (mode === "prefix2") {
    if (core.length <= 3) {
      maskedCore = `${core[0]}${"_".repeat(core.length - 1)}`;
    } else {
      maskedCore = `${core.slice(0, 2)}${"_".repeat(core.length - 2)}`;
    }
  } else {
    // prefix2-last (strictly reveals at least as many characters as prefix2 & first-last)
    if (core.length <= 2) {
      maskedCore = `${core[0]}_`;
    } else if (core.length === 3) {
      maskedCore = `${core[0]}_${core[2]}`;
    } else {
      maskedCore = `${core.slice(0, 2)}${"_".repeat(core.length - 3)}${core[core.length - 1]}`;
    }
  }

  return `${leading}${maskedCore}${trailing}`;
}

/**
 * Strictly monotonic progressive hint ladder unlocked every 10 listens up to 50 listens max:
 * - 0..9:   Level 0 (no hint)
 * - 10..19: Level 1 (first letter + length of every word, preserving outer punctuation)
 * - 20..29: Level 2 (~40% words revealed, rest first+last letter)
 * - 30..39: Level 3 (~60% words revealed — superset of Level 2, rest prefix2-last)
 * - 40..49: Level 4 (~80% words revealed — superset of Level 3, rest prefix2-last)
 * - 50:     Level 5 (100% full canonical sentence revealed, max listen cap reached)
 */
export function computeDictationHint(
  targetText: string,
  rawListenCount: number,
): DictationHintResult {
  const listenCount = Math.min(
    MAX_DICTATION_LISTENS,
    Math.max(0, Math.floor(rawListenCount || 0)),
  );
  const level = Math.min(
    MAX_DICTATION_HINT_LEVEL,
    Math.floor(listenCount / DICTATION_HINT_STEP),
  );
  const nextMilestone =
    level < MAX_DICTATION_HINT_LEVEL ? (level + 1) * DICTATION_HINT_STEP : null;
  const listensUntilNextHint =
    nextMilestone !== null ? Math.max(0, nextMilestone - listenCount) : 0;
  const isMaxListensReached = listenCount >= MAX_DICTATION_LISTENS;
  const isFullReveal = level >= MAX_DICTATION_HINT_LEVEL;

  if (level === 0) {
    return {
      listenCount,
      maxListens: MAX_DICTATION_LISTENS,
      level,
      maxLevel: MAX_DICTATION_HINT_LEVEL,
      nextMilestone,
      listensUntilNextHint,
      isMaxListensReached,
      isFullReveal: false,
      label: "Chưa mở gợi ý",
      hintText: null,
    };
  }

  if (isFullReveal) {
    return {
      listenCount,
      maxListens: MAX_DICTATION_LISTENS,
      level,
      maxLevel: MAX_DICTATION_HINT_LEVEL,
      nextMilestone: null,
      listensUntilNextHint: 0,
      isMaxListensReached: true,
      isFullReveal: true,
      label: "Gợi ý cấp 5/5 (50 lần nghe — Chưa hoàn thành · Mở đáp án đầy đủ)",
      hintText: targetText.trim(),
    };
  }

  const words = targetText.trim().split(/\s+/).filter(Boolean);
  const hintWords = words.map((w, idx) => {
    if (level === 1) {
      return maskWord(w, "first");
    }
    // Deterministic permutation rank 0..4 so unlocked words grow monotonically with level
    const rank = (idx * 3) % 5;
    if (level === 2) {
      return rank < 2 ? w : maskWord(w, "first-last");
    }
    if (level === 3) {
      return rank < 3 ? w : maskWord(w, "prefix2-last");
    }
    // Level 4: rank < 4 (~80% full words, strictly superset of Level 2 & Level 3)
    return rank < 4 ? w : maskWord(w, "prefix2-last");
  });

  return {
    listenCount,
    maxListens: MAX_DICTATION_LISTENS,
    level,
    maxLevel: MAX_DICTATION_HINT_LEVEL,
    nextMilestone,
    listensUntilNextHint,
    isMaxListensReached,
    isFullReveal: false,
    label: `Gợi ý cấp ${level}/${MAX_DICTATION_HINT_LEVEL} (Mốc ${level * DICTATION_HINT_STEP} lần nghe)`,
    hintText: hintWords.join(" "),
  };
}

/**
 * Splits a multi-sentence English transcript into clean dictation sentences for teacher authoring.
 */
export function splitTranscriptIntoSentences(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const sentences: string[] = [];
  for (const line of lines) {
    const parts = line
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter((s) => tokenizeDictationWords(s).length > 0);
    sentences.push(...parts);
  }
  return sentences;
}

export function countDictationWords(text: string): number {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

export function isLongDictationSentence(text: string): boolean {
  return countDictationWords(text) > DICTATION_LONG_SENTENCE_WORD_LIMIT;
}

const SPLIT_CONJUNCTIONS = new Set([
  "and",
  "but",
  "because",
  "although",
  "though",
  "however",
  "which",
  "while",
  "where",
  "when",
  "that",
  "since",
  "unless",
  "so",
  "yet",
  "or",
  "whereas",
  "whether",
  "after",
  "before",
  "until",
  "if",
]);

export function splitLongDictationSentence(sentence: {
  text: string;
  startTime?: number;
  endTime?: number;
}): [SplitDictationPart, SplitDictationPart] {
  const cleaned = String(sentence.text || "").replace(/\s+/g, " ").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2) {
    return [{ text: cleaned }, { text: "" }];
  }

  const mid = words.length / 2;
  const minSide = words.length >= 6 ? 3 : 1;

  let bestPunctIdx = -1;
  let bestPunctDist = Number.POSITIVE_INFINITY;
  for (let i = minSide - 1; i < words.length - minSide; i++) {
    const w = words[i]!;
    const nextW = words[i + 1] ?? "";
    const isPunctBreak =
      /[,;:—–]$/.test(w) || nextW === "—" || nextW === "–" || nextW === "-";
    if (isPunctBreak) {
      const splitAfter = i + 1;
      const dist = Math.abs(splitAfter - mid);
      if (dist < bestPunctDist) {
        bestPunctDist = dist;
        bestPunctIdx = splitAfter;
      }
    }
  }

  let bestConjIdx = -1;
  let bestConjDist = Number.POSITIVE_INFINITY;
  if (bestPunctIdx === -1) {
    for (let i = minSide; i <= words.length - minSide; i++) {
      const norm = words[i]!
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
        .toLowerCase();
      if (SPLIT_CONJUNCTIONS.has(norm)) {
        const dist = Math.abs(i - mid);
        if (dist < bestConjDist) {
          bestConjDist = dist;
          bestConjIdx = i;
        }
      }
    }
  }

  const splitIdx =
    bestPunctIdx !== -1
      ? bestPunctIdx
      : bestConjIdx !== -1
        ? bestConjIdx
        : Math.ceil(mid);

  const leftText = words
    .slice(0, splitIdx)
    .join(" ")
    .replace(/[—–-]\s*$/, "")
    .trim();
  const rightText = words
    .slice(splitIdx)
    .join(" ")
    .replace(/^[—–-]\s*/, "")
    .trim();

  const hasTiming =
    typeof sentence.startTime === "number" &&
    typeof sentence.endTime === "number" &&
    Number.isFinite(sentence.startTime) &&
    Number.isFinite(sentence.endTime) &&
    sentence.endTime > sentence.startTime;

  if (!hasTiming) {
    return [{ text: leftText }, { text: rightText }];
  }

  const startTime = sentence.startTime!;
  const endTime = sentence.endTime!;
  const w1 = Math.max(1, countDictationWords(leftText));
  const w2 = Math.max(1, countDictationWords(rightText));
  let midTime = Number((startTime + ((endTime - startTime) * w1) / (w1 + w2)).toFixed(2));
  if (midTime <= startTime || midTime >= endTime) {
    midTime = (startTime + endTime) / 2;
  }

  return [
    { text: leftText, startTime, endTime: midTime },
    { text: rightText, startTime: midTime, endTime },
  ];
}
