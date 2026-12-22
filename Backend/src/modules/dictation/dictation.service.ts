import { formatVnDateTime } from 'src/common/utils/timezone.util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AudioAsset,
  AudioAssetDocument,
  AudioAssetStatus,
} from 'src/database/schemas/audio-asset.schema';
import {
  DictationExercise,
  DictationExerciseDocument,
} from 'src/database/schemas/dictation-exercise.schema';
import {
  DictationProgress,
  DictationProgressDocument,
} from 'src/database/schemas/dictation-progress.schema';
import {
  ExamAttempt,
  ExamAttemptDocument,
} from 'src/database/schemas/exam-attempt.schema';
import {
  ExamTest,
  ExamTestDocument,
} from 'src/database/schemas/exam-test.schema';
import {
  AttemptStatus,
  DictationKind,
  ExamDifficulty,
  ExamSkill,
  ExamTestStatus,
} from 'src/database/schemas/enums';
import { UserDocument } from 'src/database/schemas/user.schema';
import { isAdminActor } from 'src/common/utils/role.util';
import { extractObjectId } from 'src/modules/exam-tests/mappers/exam-test.mapper';
import {
  CreateDictationExerciseDto,
  DictationQueryDto,
  DictationSentenceInputDto,
  ImportDictationFromListeningDto,
  SaveDictationProgressDto,
  UpdateDictationExerciseDto,
} from './dto/dictation.dto';

export const DICTATION_LONG_SENTENCE_WORD_LIMIT = 25;
export const DICTATION_PASS_RATIO = 0.8;

export interface SplitDictationPart {
  text: string;
  startTime?: number;
  endTime?: number;
}

export interface ParsedListeningSentence {
  text: string;
  startTime?: number;
  endTime?: number;
}

export function countDictationWords(text: string): number {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

const NON_SPEAKER_COLON_PREFIXES = new Set([
  'for example',
  'for instance',
  'note',
  'important',
  'remember',
  'warning',
  'tip',
  'example',
  'summary',
  'conclusion',
  'question',
  'answer',
  'reason',
  'result',
  'option',
  'step',
  'part',
  'section',
  'task',
  'however',
  'therefore',
  'moreover',
  'finally',
  'first',
  'second',
  'third',
  'hint',
  'caution',
  'notice',
  'overview',
  'background',
  'context',
  'definition',
  'meaning',
  'usage',
]);

export function stripTranscriptDecorations(raw: string): string {
  let cleaned = String(raw || '')
    .replace(/\[\/?\s*Q\s*\d+(?:\s*[-–—]\s*\d+)?\s*\]/gi, ' ')
    .replace(/\[(?:Audio|Music|Pause|Applause|Laughter)[^\]]*\]/gi, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

  // Strip genuine leading speaker prefix such as "Receptionist:", "Sara:", "Speaker 1:", "Tour guide:", "Dr. Smith:"
  // Must start with an uppercase letter and NOT match common prose/editorial colon labels ("Note:", "For example:", etc.).
  const speakerMatch = /^([A-Z][A-Za-z.'-]*(?:\s+[A-Za-z0-9.'-]+){0,2})\s*:\s+(?=\S)/.exec(
    cleaned,
  );
  if (speakerMatch) {
    const label = speakerMatch[1]!.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!NON_SPEAKER_COLON_PREFIXES.has(label)) {
      cleaned = cleaned.slice(speakerMatch[0].length);
    }
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

function splitTextIntoCleanSentences(rawText: string): string[] {
  const clean = stripTranscriptDecorations(rawText);
  if (!clean) return [];

  // Protect common abbreviations from sentence boundary splits
  const protectedText = clean.replace(
    /\b(Mr|Mrs|Ms|Dr|Prof|St|Ave|Rd|e\.g|i\.e|vs|etc)\./gi,
    '$1__ABBR_DOT__',
  );
  const rawParts = protectedText
    .split(/(?<=[.!?])\s+(?=["'“‘(\[]?[A-Z0-9])/g)
    .map((part) => part.replace(/__ABBR_DOT__/g, '.').replace(/\s+/g, ' ').trim())
    .map((part) => stripTranscriptDecorations(part))
    .filter((part) => countDictationWords(part) > 0);

  return rawParts;
}

function parseTimestampSeconds(stamp: string): number {
  const parts = stamp.split(':').map((n) => Number(n));
  if (parts.length === 2) {
    return parts[0]! * 60 + parts[1]!;
  }
  if (parts.length === 3) {
    return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  }
  return 0;
}

function allocateProportionalTimings(
  sentences: string[],
  rangeStart: number,
  rangeEnd: number,
): ParsedListeningSentence[] {
  if (sentences.length === 0) return [];
  const safeStart = Math.max(0, Number.isFinite(rangeStart) ? rangeStart : 0);
  const safeEnd = Math.max(safeStart + 0.5 * sentences.length, Number.isFinite(rangeEnd) ? rangeEnd : safeStart + sentences.length * 4);
  const totalSpan = safeEnd - safeStart;
  const wordCounts = sentences.map((s) => Math.max(1, countDictationWords(s)));
  const totalWords = wordCounts.reduce((sum, w) => sum + w, 0) || sentences.length;

  let cursor = safeStart;
  return sentences.map((text, idx) => {
    const isLast = idx === sentences.length - 1;
    const rawStart = Number(cursor.toFixed(2));
    const share = (wordCounts[idx]! / totalWords) * totalSpan;
    const candidateEnd = isLast ? safeEnd : cursor + share;
    const minEnd = rawStart + 0.05;
    const maxAllowedEnd = isLast
      ? safeEnd
      : Math.max(minEnd, safeEnd - (sentences.length - 1 - idx) * 0.05);
    const roundedEnd = Number(
      Math.min(maxAllowedEnd, Math.max(minEnd, candidateEnd)).toFixed(2),
    );
    const finalEnd = roundedEnd > rawStart ? roundedEnd : Number((rawStart + 0.05).toFixed(2));
    cursor = finalEnd;
    return {
      text,
      startTime: rawStart,
      endTime: finalEnd,
    };
  });
}

export function parseListeningTranscriptToSentences(
  transcript: string,
  knownDurationSeconds?: number,
  options: { assignProportionalTimings?: boolean } = {},
): ParsedListeningSentence[] {
  const normalized = String(transcript || '')
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();
  if (!normalized) return [];

  const durationCap =
    typeof knownDurationSeconds === 'number' &&
    Number.isFinite(knownDurationSeconds) &&
    knownDurationSeconds > 0
      ? knownDurationSeconds
      : undefined;

  const tsRegex = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;
  const matches: Array<{ index: number; endIndex: number; seconds: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = tsRegex.exec(normalized)) !== null) {
    matches.push({
      index: m.index,
      endIndex: m.index + m[0].length,
      seconds: parseTimestampSeconds(m[1]!),
    });
  }

  if (matches.length > 0) {
    const rawSegments: Array<{ startTime: number; rawEndTime?: number; texts: string[] }> = [];
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i]!;
      const next = matches[i + 1];
      const chunk = normalized.slice(cur.endIndex, next ? next.index : normalized.length);
      const lineSentences = chunk
        .split(/\n+/)
        .flatMap((line) => splitTextIntoCleanSentences(line))
        .filter((s) => countDictationWords(s) > 0);
      if (lineSentences.length === 0) continue;
      rawSegments.push({
        startTime: cur.seconds,
        rawEndTime: next?.seconds,
        texts: lineSentences,
      });
    }

    const result: ParsedListeningSentence[] = [];
    let exceededDurationCap = false;
    for (let i = 0; i < rawSegments.length; i++) {
      const seg = rawSegments[i]!;
      const nextSegStart = rawSegments[i + 1]?.startTime;
      const startTime = seg.startTime;
      const totalSegWords = seg.texts.reduce((sum, s) => sum + countDictationWords(s), 0);
      if (durationCap !== undefined && startTime >= durationCap) {
        exceededDurationCap = true;
        break;
      }
      const fallbackEnd =
        durationCap !== undefined && durationCap > startTime
          ? durationCap
          : startTime + Math.max(3, totalSegWords * 0.45);
      let endTime = seg.rawEndTime ?? nextSegStart ?? fallbackEnd;
      if (durationCap !== undefined && endTime > durationCap) {
        endTime = durationCap;
      }
      if (endTime <= startTime) {
        if (durationCap !== undefined) {
          exceededDurationCap = true;
          break;
        }
        endTime = startTime + Math.max(1, seg.texts.length);
      }
      result.push(...allocateProportionalTimings(seg.texts, startTime, endTime));
    }

    // If any [mm:ss] timestamp fell at/past known AudioAsset.durationSeconds,
    // proportionally refit all parsed sentences across [0, durationCap] so R9 always holds.
    if (exceededDurationCap && durationCap !== undefined) {
      const allTexts = rawSegments.flatMap((seg) => seg.texts);
      return allocateProportionalTimings(allTexts, 0, durationCap);
    }

    // Final safety clamp in case rounding pushed the last endTime slightly past durationCap
    if (durationCap !== undefined && result.some((s) => (s.endTime ?? 0) > durationCap)) {
      const allTexts = rawSegments.flatMap((seg) => seg.texts);
      return allocateProportionalTimings(allTexts, 0, durationCap);
    }
    return result;
  }

  // No [mm:ss] markers — parse line by line and assign word-weighted proportional timings when audio exists
  const allSentences = normalized
    .split(/\n+/)
    .flatMap((line) => splitTextIntoCleanSentences(line))
    .filter((s) => countDictationWords(s) > 0);
  if (allSentences.length === 0) return [];

  const totalWords = allSentences.reduce((sum, s) => sum + countDictationWords(s), 0);
  const assignTimings =
    options.assignProportionalTimings !== false &&
    (durationCap !== undefined || allSentences.length > 0);

  if (!assignTimings) {
    return allSentences.map((text) => ({ text }));
  }

  const totalDuration = durationCap ?? Math.max(60, Number((totalWords * 0.45).toFixed(2)));
  return allocateProportionalTimings(allSentences, 0, totalDuration);
}

const SPLIT_CONJUNCTIONS = new Set([
  'and',
  'but',
  'because',
  'although',
  'though',
  'however',
  'which',
  'while',
  'where',
  'when',
  'that',
  'since',
  'unless',
  'so',
  'yet',
  'or',
  'whereas',
  'whether',
  'after',
  'before',
  'until',
  'if',
]);

export function splitLongDictationSentence(sentence: {
  text: string;
  startTime?: number;
  endTime?: number;
}): [SplitDictationPart, SplitDictationPart] {
  const cleaned = String(sentence.text || '').replace(/\s+/g, ' ').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2) {
    throw new BadRequestException('Câu quá ngắn để tách thành 2 câu.');
  }

  const mid = words.length / 2;
  const minSide = words.length >= 6 ? 3 : 1;

  // 1. Prefer natural punctuation clause boundaries (, ; : — – -) closest to midpoint
  let bestPunctIdx = -1;
  let bestPunctDist = Number.POSITIVE_INFINITY;
  for (let i = minSide - 1; i < words.length - minSide; i++) {
    const w = words[i]!;
    const nextW = words[i + 1] ?? '';
    const isPunctBreak =
      /[,;:—–]$/.test(w) ||
      nextW === '—' ||
      nextW === '–' ||
      nextW === '-';
    if (isPunctBreak) {
      const splitAfter = i + 1;
      const dist = Math.abs(splitAfter - mid);
      if (dist < bestPunctDist) {
        bestPunctDist = dist;
        bestPunctIdx = splitAfter;
      }
    }
  }

  // 2. Next prefer splitting right before a conjunction near midpoint
  let bestConjIdx = -1;
  let bestConjDist = Number.POSITIVE_INFINITY;
  if (bestPunctIdx === -1) {
    for (let i = minSide; i <= words.length - minSide; i++) {
      const norm = words[i]!.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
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

  const leftRaw = words.slice(0, splitIdx).join(' ').replace(/[—–-]\s*$/, '').trim();
  const rightRaw = words.slice(splitIdx).join(' ').replace(/^[—–-]\s*/, '').trim();
  const leftText = leftRaw || words[0]!;
  const rightText = rightRaw || words.slice(1).join(' ');

  const hasTiming =
    typeof sentence.startTime === 'number' &&
    typeof sentence.endTime === 'number' &&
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
  const rawMid = startTime + ((endTime - startTime) * w1) / (w1 + w2);
  let midTime = Number(rawMid.toFixed(2));
  if (midTime <= startTime || midTime >= endTime) {
    midTime = (startTime + endTime) / 2;
  }

  return [
    { text: leftText, startTime, endTime: midTime },
    { text: rightText, startTime: midTime, endTime },
  ];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeTargetSignature(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[’‘`ʼʹ]/g, "'")
    .trim()
    .split(/\s+/)
    .map((w) =>
      w
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase(),
    )
    .filter(Boolean)
    .join(' ');
}

function isEphemeralSignedAudioUrl(url: string): boolean {
  return (
    /[?&](expires|sig|X-Amz-Signature|X-Amz-Expires)=/i.test(url) ||
    /\/media\/audio\/stream\//i.test(url)
  );
}

function sanitizeStaticPlaybackUrl(
  rawUrl: string | null | undefined,
  hasManagedAssetId: boolean,
): string | undefined {
  if (hasManagedAssetId) {
    // Never persist short-lived signed URLs alongside a managed AudioAsset ID (H1)
    return undefined;
  }
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed || isEphemeralSignedAudioUrl(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function collectReferencedAudioAssetIds(docOrSource: any): Set<string> {
  const ids = new Set<string>();
  if (!docOrSource) return ids;
  if (docOrSource.audioAssetId) {
    ids.add(extractObjectId(docOrSource.audioAssetId));
  }
  for (const s of docOrSource.sentences || []) {
    if (s?.audioAssetId) {
      ids.add(extractObjectId(s.audioAssetId));
    }
  }
  return ids;
}

function computeSentenceListSignature(sentences: any[] = []): string {
  return sentences
    .map((s, idx) => {
      const idPart = s?._id ? extractObjectId(s._id) : `idx-${idx}`;
      const sigPart = normalizeTargetSignature(String(s?.text || ''));
      return `${idPart}:${sigPart}`;
    })
    .join('|');
}

function assertValidSentenceTimings(
  sentences: Array<{
    order: number;
    startTime?: number;
    endTime?: number;
    audioAssetId?: Types.ObjectId | string;
    audioPlaybackUrl?: string;
  }>,
  hasSharedExerciseAudio: boolean,
  sharedAudioDurationSeconds?: number,
): void {
  const knownDuration =
    typeof sharedAudioDurationSeconds === 'number' &&
    Number.isFinite(sharedAudioDurationSeconds) &&
    sharedAudioDurationSeconds > 0
      ? sharedAudioDurationSeconds
      : undefined;

  for (const s of sentences) {
    const hasStart = s.startTime !== undefined && s.startTime !== null;
    const hasEnd = s.endTime !== undefined && s.endTime !== null;
    if (hasStart !== hasEnd) {
      throw new BadRequestException(
        `Câu ${s.order}: cần nhập đầy đủ cả thời điểm bắt đầu (startTime) và kết thúc (endTime).`,
      );
    }
    if (hasStart && hasEnd) {
      if (
        !Number.isFinite(s.startTime) ||
        !Number.isFinite(s.endTime) ||
        s.startTime! < 0
      ) {
        throw new BadRequestException(
          `Câu ${s.order}: thời điểm startTime và endTime phải là số hữu hạn không âm.`,
        );
      }
      if (s.endTime! <= s.startTime!) {
        throw new BadRequestException(
          `Câu ${s.order}: thời điểm kết thúc (endTime) phải lớn hơn thời điểm bắt đầu (startTime).`,
        );
      }
    }

    const usesOwnAudio = Boolean(s.audioAssetId || s.audioPlaybackUrl);
    if (hasSharedExerciseAudio && !usesOwnAudio) {
      if (sentences.length > 1 && (!hasStart || !hasEnd)) {
        throw new BadRequestException(
          `Câu ${s.order}: bài nhiều câu dùng chung 1 tệp âm thanh bắt buộc nhập đầy đủ mốc startTime và endTime.`,
        );
      }
      if (hasEnd && knownDuration !== undefined && s.endTime! > knownDuration) {
        throw new BadRequestException(
          `Câu ${s.order}: thời điểm kết thúc (${s.endTime}s) vượt quá thời lượng tệp âm thanh (${knownDuration}s).`,
        );
      }
    }
  }
}

function normalizeSentences(
  rawSentences: DictationSentenceInputDto[],
  existingSentences: any[] = [],
  hasSharedExerciseAudio = false,
) {
  if (!Array.isArray(rawSentences)) {
    throw new BadRequestException('Danh sách câu (sentences) không hợp lệ.');
  }

  const existingById = new Map<string, { _id: Types.ObjectId; sig: string }>();
  for (const ex of existingSentences) {
    if (!ex?._id) continue;
    const idStr = extractObjectId(ex._id);
    if (!Types.ObjectId.isValid(idStr) || existingById.has(idStr)) continue;
    existingById.set(idStr, {
      _id: new Types.ObjectId(idStr),
      sig: normalizeTargetSignature(String(ex.text || '')),
    });
  }

  const parsedItems = rawSentences
    .map((s, idx) => {
      if (!s || typeof s.text !== 'string') {
        throw new BadRequestException(`Câu ${idx + 1}: nội dung văn bản không hợp lệ.`);
      }
      const text = s.text.replace(/\s+/g, ' ').trim();
      if (!text) return null;

      const sig = normalizeTargetSignature(text);
      if (!sig) {
        throw new BadRequestException(
          `Câu ${idx + 1}: phải chứa ít nhất 1 từ hoặc chữ số hợp lệ.`,
        );
      }

      if (s.audioAssetId !== undefined && s.audioAssetId !== null && s.audioAssetId !== '') {
        if (typeof s.audioAssetId !== 'string' || !Types.ObjectId.isValid(s.audioAssetId.trim())) {
          throw new BadRequestException(
            `Câu ${idx + 1}: audioAssetId không đúng định dạng ObjectId.`,
          );
        }
      }

      const audioAssetObjId =
        typeof s.audioAssetId === 'string' &&
        s.audioAssetId.trim() &&
        Types.ObjectId.isValid(s.audioAssetId.trim())
          ? new Types.ObjectId(s.audioAssetId.trim())
          : undefined;

      const audioPlaybackUrl = sanitizeStaticPlaybackUrl(
        s.audioPlaybackUrl,
        Boolean(audioAssetObjId),
      );

      const hasRawStart =
        s.startTime !== undefined && s.startTime !== null && String(s.startTime).trim() !== '';
      const hasRawEnd =
        s.endTime !== undefined && s.endTime !== null && String(s.endTime).trim() !== '';
      const startTime = hasRawStart ? Number(s.startTime) : undefined;
      const endTime = hasRawEnd ? Number(s.endTime) : undefined;

      const candidateId = typeof s.id === 'string' ? s.id.trim() : '';
      const translationVi =
        typeof s.translationVi === 'string' && s.translationVi.trim()
          ? s.translationVi.trim()
          : undefined;
      const hasSectionOrdinal =
        s.sectionOrdinal !== undefined && s.sectionOrdinal !== null;
      const sectionOrdinal =
        hasSectionOrdinal && Number.isInteger(Number(s.sectionOrdinal)) && Number(s.sectionOrdinal) >= 1
          ? Number(s.sectionOrdinal)
          : undefined;
      const sectionTitle =
        typeof s.sectionTitle === 'string' && s.sectionTitle.trim()
          ? s.sectionTitle.trim()
          : undefined;

      return {
        candidateId,
        text,
        sig,
        startTime,
        endTime,
        audioAssetObjId,
        audioPlaybackUrl,
        translationVi,
        sectionOrdinal,
        sectionTitle,
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  if (parsedItems.length === 0) {
    throw new BadRequestException('Bài nghe chép chính tả phải có ít nhất 1 câu hợp lệ.');
  }

  // Multi-pass ID resolution (R1):
  // Pass 1 reserves explicit existing IDs before handling new/unidentified rows so a newly
  // inserted duplicate-text row can NEVER steal an existing sentence's _id, and an edited
  // sentence whose target words changed receives a brand-new _id without stealing another row's _id.
  const resolvedIds = new Array<Types.ObjectId | undefined>(parsedItems.length);
  const usedIds = new Set<string>();
  const retiredOrClaimedExistingIds = new Set<string>();
  let payloadHasExplicitExistingId = false;

  for (let i = 0; i < parsedItems.length; i++) {
    const item = parsedItems[i]!;
    if (!item.candidateId || !existingById.has(item.candidateId)) {
      continue;
    }
    payloadHasExplicitExistingId = true;
    if (retiredOrClaimedExistingIds.has(item.candidateId)) {
      // Duplicate reference to the same existing sentence ID -> allocate fresh unique ObjectId
      let fresh = new Types.ObjectId();
      while (usedIds.has(fresh.toHexString())) {
        fresh = new Types.ObjectId();
      }
      resolvedIds[i] = fresh;
      usedIds.add(fresh.toHexString());
      continue;
    }

    retiredOrClaimedExistingIds.add(item.candidateId);
    const matched = existingById.get(item.candidateId)!;
    if (matched.sig === item.sig && !usedIds.has(item.candidateId)) {
      resolvedIds[i] = matched._id;
      usedIds.add(item.candidateId);
    } else {
      // Target words changed -> must receive a brand-new _id (never reuse any old _id)
      let fresh = new Types.ObjectId();
      while (usedIds.has(fresh.toHexString())) {
        fresh = new Types.ObjectId();
      }
      resolvedIds[i] = fresh;
      usedIds.add(fresh.toHexString());
    }
  }

  // Pass 2: Only when the payload omitted all existing IDs (e.g. bulk re-split) may an
  // unambiguous unique signature match an unclaimed existing sentence.
  const unclaimedBySig = new Map<string, Types.ObjectId[]>();
  if (!payloadHasExplicitExistingId) {
    for (const [idStr, ex] of existingById.entries()) {
      if (retiredOrClaimedExistingIds.has(idStr) || usedIds.has(idStr)) continue;
      const list = unclaimedBySig.get(ex.sig) ?? [];
      list.push(ex._id);
      unclaimedBySig.set(ex.sig, list);
    }
  }

  const unresolvedSigCounts = new Map<string, number>();
  for (let i = 0; i < parsedItems.length; i++) {
    if (resolvedIds[i]) continue;
    const sig = parsedItems[i]!.sig;
    unresolvedSigCounts.set(sig, (unresolvedSigCounts.get(sig) ?? 0) + 1);
  }

  for (let i = 0; i < parsedItems.length; i++) {
    if (resolvedIds[i]) continue;
    const item = parsedItems[i]!;
    let chosen: Types.ObjectId | undefined;

    if (!payloadHasExplicitExistingId && unresolvedSigCounts.get(item.sig) === 1) {
      const candidates = unclaimedBySig.get(item.sig);
      if (candidates && candidates.length === 1) {
        const candidate = candidates[0]!;
        if (!usedIds.has(candidate.toHexString())) {
          chosen = candidate;
        }
      }
    }

    if (!chosen) {
      chosen = new Types.ObjectId();
      while (usedIds.has(chosen.toHexString())) {
        chosen = new Types.ObjectId();
      }
    }
    resolvedIds[i] = chosen;
    usedIds.add(chosen.toHexString());
  }

  const cleaned = parsedItems.map((item, idx) => ({
    _id: resolvedIds[idx]!,
    order: idx + 1,
    text: item.text,
    ...(item.startTime !== undefined ? { startTime: item.startTime } : {}),
    ...(item.endTime !== undefined ? { endTime: item.endTime } : {}),
    ...(item.audioAssetObjId ? { audioAssetId: item.audioAssetObjId } : {}),
    ...(item.audioPlaybackUrl ? { audioPlaybackUrl: item.audioPlaybackUrl } : {}),
    ...(item.translationVi ? { translationVi: item.translationVi } : {}),
    ...(item.sectionOrdinal !== undefined ? { sectionOrdinal: item.sectionOrdinal } : {}),
    ...(item.sectionTitle ? { sectionTitle: item.sectionTitle } : {}),
  }));

  assertValidSentenceTimings(cleaned, hasSharedExerciseAudio);

  return cleaned;
}

@Injectable()
export class DictationService {
  constructor(
    @InjectModel(DictationExercise.name)
    private readonly exerciseModel: Model<DictationExerciseDocument>,
    @InjectModel(DictationProgress.name)
    private readonly progressModel: Model<DictationProgressDocument>,
    @Optional()
    @InjectModel(AudioAsset.name)
    private readonly audioAssetModel?: Model<AudioAssetDocument>,
    @Optional()
    @InjectModel(ExamTest.name)
    private readonly examTestModel?: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(ExamAttempt.name)
    private readonly examAttemptModel?: Model<ExamAttemptDocument>,
  ) {}

  private async execQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    const ln = typeof query.lean === 'function' ? query.lean() : query;
    return typeof ln?.exec === 'function' ? await ln.exec() : await ln;
  }

  private async validateAudioAssetsAccess(
    exerciseAudioAssetId: Types.ObjectId | undefined,
    sentences: Array<{
      order: number;
      startTime?: number;
      endTime?: number;
      audioAssetId?: Types.ObjectId;
      audioPlaybackUrl?: string;
    }>,
    actor: UserDocument,
    previouslyAllowedIds: Set<string> = new Set(),
    hasSharedExerciseAudio = false,
  ): Promise<void> {
    const targetIds = new Set<string>();
    if (exerciseAudioAssetId) {
      targetIds.add(exerciseAudioAssetId.toHexString());
    }
    for (const s of sentences) {
      if (s.audioAssetId) {
        targetIds.add(s.audioAssetId.toHexString());
      }
    }
    if (targetIds.size === 0 || !this.audioAssetModel || typeof this.audioAssetModel.find !== 'function') {
      assertValidSentenceTimings(sentences, hasSharedExerciseAudio);
      return;
    }

    const objIds = Array.from(targetIds).map((id) => new Types.ObjectId(id));
    const q = this.audioAssetModel.find({ _id: { $in: objIds } });
    const leanQ = typeof (q as any)?.lean === 'function' ? (q as any).lean() : q;
    const assets: any[] =
      typeof (leanQ as any)?.exec === 'function'
        ? await (leanQ as any).exec()
        : await leanQ;

    const foundMap = new Map<string, any>();
    for (const a of assets || []) {
      if (a?._id) foundMap.set(extractObjectId(a._id), a);
    }

    const actorId = extractObjectId(actor._id);
    const isAdmin = isAdminActor(actor);

    for (const reqId of targetIds) {
      const asset = foundMap.get(reqId);
      if (!asset) {
        throw new BadRequestException(`Không tìm thấy tệp âm thanh (${reqId}).`);
      }
      if (asset.status !== AudioAssetStatus.READY) {
        throw new BadRequestException('Tệp âm thanh chưa hoàn tất tải lên (chưa ở trạng thái READY).');
      }
      const ownerId = asset.uploadedBy ? extractObjectId(asset.uploadedBy) : '';
      if (!isAdmin && ownerId !== actorId && !previouslyAllowedIds.has(reqId)) {
        throw new ForbiddenException('Bạn không có quyền gắn tệp âm thanh của tài khoản khác.');
      }
    }

    const sharedAsset = exerciseAudioAssetId
      ? foundMap.get(exerciseAudioAssetId.toHexString())
      : undefined;
    assertValidSentenceTimings(
      sentences,
      hasSharedExerciseAudio,
      sharedAsset?.durationSeconds,
    );
  }

  private mapSentence(s: any, idx: number) {
    return {
      id: s._id ? extractObjectId(s._id) : `s-${idx + 1}`,
      order: s.order ?? idx + 1,
      text: s.text,
      startTime: s.startTime ?? undefined,
      endTime: s.endTime ?? undefined,
      audioAssetId: s.audioAssetId ? extractObjectId(s.audioAssetId) : undefined,
      audioPlaybackUrl: s.audioAssetId ? undefined : s.audioPlaybackUrl || undefined,
      translationVi: s.translationVi || undefined,
      sectionOrdinal: s.sectionOrdinal ?? undefined,
      sectionTitle: s.sectionTitle || undefined,
    };
  }

  private mapProgress(progress: any, sentences: any[], liveContentVersion = 1) {
    const sentenceCount = sentences.length;
    const passThresholdCount = Math.ceil(sentenceCount * DICTATION_PASS_RATIO);
    if (!progress) {
      return {
        currentSentenceIndex: 0,
        completedSentenceIds: [] as string[],
        completedSentenceIndices: [] as number[],
        incompleteSentenceIds: [] as string[],
        incompleteSentenceIndices: [] as number[],
        skippedSentenceIds: [] as string[],
        completedCount: 0,
        incompleteCount: 0,
        skippedCount: 0,
        passThresholdCount,
        totalSentences: sentenceCount,
        sentenceStats: [] as any[],
        totalListens: 0,
        revision: 0,
        resetCount: 0,
        contentVersion: liveContentVersion,
        isCompleted: false,
        completedAt: undefined as string | undefined,
      };
    }

    const sentenceIds = sentences.map((s, idx) =>
      s?._id ? extractObjectId(s._id) : `s-${idx + 1}`,
    );
    const idToIndex = new Map<string, number>();
    sentenceIds.forEach((sid, idx) => idToIndex.set(sid, idx));

    const rawCompletedIds: string[] = Array.isArray(progress.completedSentenceIds)
      ? progress.completedSentenceIds.filter((v: any) => typeof v === 'string' && v.length > 0)
      : [];
    const rawIncompleteIds: string[] = Array.isArray(progress.incompleteSentenceIds)
      ? progress.incompleteSentenceIds.filter((v: any) => typeof v === 'string' && v.length > 0)
      : [];
    const rawSkippedIds: string[] = Array.isArray(progress.skippedSentenceIds)
      ? progress.skippedSentenceIds.filter((v: any) => typeof v === 'string' && v.length > 0)
      : [];
    const rawStats: any[] = Array.isArray(progress.sentenceStats) ? progress.sentenceStats : [];
    const storedVersion =
      progress.contentVersion !== undefined ? Number(progress.contentVersion) : 1;
    const canFallbackToLegacyIndex = storedVersion === liveContentVersion;
    const hasIdTracking =
      rawCompletedIds.length > 0 ||
      rawIncompleteIds.length > 0 ||
      rawSkippedIds.length > 0 ||
      rawStats.some((st) => Boolean(st?.sentenceId)) ||
      progress.contentVersion !== undefined;

    const completedIndexSet = new Set<number>();
    const incompleteIndexSet = new Set<number>();
    const skippedIndexSet = new Set<number>();
    if (hasIdTracking) {
      for (const sid of rawCompletedIds) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined) completedIndexSet.add(idx);
      }
      for (const sid of rawIncompleteIds) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined) incompleteIndexSet.add(idx);
      }
      for (const sid of rawSkippedIds) {
        const idx = idToIndex.get(sid);
        if (idx !== undefined && !completedIndexSet.has(idx)) {
          skippedIndexSet.add(idx);
          incompleteIndexSet.add(idx);
        }
      }
    } else if (canFallbackToLegacyIndex) {
      for (const rawIdx of progress.completedSentenceIndices || []) {
        const n = Number(rawIdx);
        if (Number.isInteger(n) && n >= 0 && n < sentenceCount) {
          completedIndexSet.add(n);
        }
      }
      for (const rawIdx of progress.incompleteSentenceIndices || []) {
        const n = Number(rawIdx);
        if (Number.isInteger(n) && n >= 0 && n < sentenceCount) {
          incompleteIndexSet.add(n);
        }
      }
    }

    const mappedStatsByIndex = new Map<number, any>();
    for (const st of rawStats) {
      let idx: number | undefined;
      if (st?.sentenceId && typeof st.sentenceId === 'string' && st.sentenceId.trim()) {
        idx = idToIndex.get(st.sentenceId.trim());
      } else if (
        !hasIdTracking &&
        canFallbackToLegacyIndex &&
        Number.isInteger(Number(st?.sentenceIndex))
      ) {
        const candidate = Number(st.sentenceIndex);
        if (candidate >= 0 && candidate < sentenceCount) {
          idx = candidate;
        }
      }
      if (idx === undefined) continue;

      const prev = mappedStatsByIndex.get(idx);
      const listenCount = Math.min(50, Math.max(prev?.listenCount ?? 0, Number(st.listenCount) || 0));
      const attempts = Math.max(prev?.attempts ?? 0, Number(st.attempts) || 0);
      const hintsUsed = Math.min(5, Math.max(prev?.hintsUsed ?? 0, Number(st.hintsUsed) || 0));

      const forcedIncomplete =
        !prev?.completed &&
        (Boolean(st.incomplete) ||
          Boolean(st.skipped) ||
          incompleteIndexSet.has(idx) ||
          skippedIndexSet.has(idx) ||
          (!st.completed && listenCount >= 50));

      const completed = forcedIncomplete
        ? false
        : Boolean(prev?.completed || st.completed || completedIndexSet.has(idx));
      const incomplete = completed ? false : Boolean(prev?.incomplete || forcedIncomplete);
      const skipped = completed
        ? false
        : Boolean(prev?.skipped || st.skipped || skippedIndexSet.has(idx));

      if (completed) {
        completedIndexSet.add(idx);
        incompleteIndexSet.delete(idx);
        skippedIndexSet.delete(idx);
      } else if (incomplete) {
        completedIndexSet.delete(idx);
        incompleteIndexSet.add(idx);
        if (skipped) skippedIndexSet.add(idx);
      }

      const resolvedUserText =
        prev?.completed && !st.completed
          ? prev.userText || st.userText || undefined
          : st.userText || prev?.userText || undefined;
      const completedAt = completed
        ? prev?.completedAt || (st.completedAt ? new Date(st.completedAt).toISOString() : undefined)
        : undefined;
      mappedStatsByIndex.set(idx, {
        sentenceId: sentenceIds[idx],
        sentenceIndex: idx,
        listenCount,
        attempts,
        hintsUsed,
        completed,
        incomplete,
        ...(skipped ? { skipped: true } : {}),
        userText: resolvedUserText,
        ...(completedAt ? { completedAt } : {}),
      });
    }

    for (const idx of incompleteIndexSet) {
      completedIndexSet.delete(idx);
    }

    const completedIndices = Array.from(completedIndexSet).sort((a, b) => a - b);
    const completedIds = completedIndices.map((idx) => sentenceIds[idx]!);
    const incompleteIndices = Array.from(incompleteIndexSet)
      .filter((idx) => !completedIndexSet.has(idx))
      .sort((a, b) => a - b);
    const incompleteIds = incompleteIndices.map((idx) => sentenceIds[idx]!);
    const skippedIndices = Array.from(skippedIndexSet)
      .filter((idx) => !completedIndexSet.has(idx))
      .sort((a, b) => a - b);
    const skippedIds = skippedIndices.map((idx) => sentenceIds[idx]!);
    const mappedStats = Array.from(mappedStatsByIndex.values()).sort(
      (a, b) => a.sentenceIndex - b.sentenceIndex,
    );
    const allIncompleteSet = new Set<number>(incompleteIndices);
    for (const st of mappedStats) {
      if ((st.incomplete || st.skipped) && !completedIndexSet.has(st.sentenceIndex)) {
        allIncompleteSet.add(st.sentenceIndex);
      }
    }
    const totalListens = mappedStats.reduce((sum, st) => sum + st.listenCount, 0);

    // Dictation 2.0: 80% correct is sufficient, even with untouched sentences
    const resolvedSet = new Set<number>([...completedIndexSet, ...allIncompleteSet]);
    const isCompleted =
      sentenceCount > 0 &&
      completedIndices.length >= passThresholdCount;

    let resolvedCurrentIndex = Math.min(
      Math.max(0, Number(progress.currentSentenceIndex) || 0),
      Math.max(0, sentenceCount - 1),
    );
    if (!isCompleted && completedIndexSet.has(resolvedCurrentIndex)) {
      const firstUnresolved = sentenceIds.findIndex((_sid, idx) => !resolvedSet.has(idx));
      if (firstUnresolved >= 0) {
        resolvedCurrentIndex = firstUnresolved;
      }
    }

    return {
      currentSentenceIndex: resolvedCurrentIndex,
      completedSentenceIds: completedIds,
      completedSentenceIndices: completedIndices,
      incompleteSentenceIds: incompleteIds,
      incompleteSentenceIndices: incompleteIndices,
      skippedSentenceIds: skippedIds,
      completedCount: completedIndices.length,
      incompleteCount: allIncompleteSet.size,
      skippedCount: skippedIds.length,
      passThresholdCount,
      totalSentences: sentenceCount,
      sentenceStats: mappedStats,
      totalListens,
      revision: Math.max(0, Number(progress.revision) || 0),
      resetCount: Math.max(0, Number(progress.resetCount) || 0),
      contentVersion: liveContentVersion,
      isCompleted,
      completedAt:
        isCompleted && progress.completedAt
          ? new Date(progress.completedAt).toISOString()
          : isCompleted
            ? new Date().toISOString()
            : undefined,
    };
  }

  private getEffectiveSource(doc: any, useDraft = false) {
    if (useDraft && doc.draft) {
      return doc.draft;
    }
    return doc;
  }

  private mapExerciseSummary(
    doc: any,
    progress?: any,
    options: { useDraft?: boolean } = {},
  ) {
    const src = this.getEffectiveSource(doc, options.useDraft);
    const sentences = Array.isArray(src.sentences) ? src.sentences : [];
    const sentenceCount = sentences.length;
    const longSentenceCount = sentences.filter(
      (s: any) => countDictationWords(String(s?.text || '')) > DICTATION_LONG_SENTENCE_WORD_LIMIT,
    ).length;
    const distinctSections = new Set<number>(
      sentences
        .map((s: any) => Number(s?.sectionOrdinal))
        .filter((n: number) => Number.isInteger(n) && n >= 1),
    );
    const liveContentVersion = Math.max(1, Number(doc.contentVersion) || 1);
    const resolvedKind: DictationKind =
      src.kind ?? doc.kind ?? DictationKind.LISTENING_SECTION;
    const resolvedSourceExamTestId = src.sourceExamTestId ?? doc.sourceExamTestId;
    const resolvedSourcePartId = src.sourcePartId ?? doc.sourcePartId;
    return {
      id: extractObjectId(doc._id),
      title: src.title,
      subtitle: src.subtitle || undefined,
      description: src.description || undefined,
      kind: resolvedKind,
      sourceExamTestId: resolvedSourceExamTestId
        ? extractObjectId(resolvedSourceExamTestId)
        : undefined,
      sourcePartId: resolvedSourcePartId || undefined,
      difficulty: src.difficulty ?? ExamDifficulty.INTERMEDIATE,
      tags: Array.isArray(src.tags) ? src.tags : [],
      status: doc.status ?? ExamTestStatus.DRAFT,
      contentVersion: liveContentVersion,
      editRevision: Math.max(1, Number(doc.editRevision) || 1),
      hasUnpublishedDraft: Boolean(doc.draft),
      hasAudio: Boolean(
        src.audioAssetId ||
          src.audioPlaybackUrl ||
          sentences.some((s: any) => s.audioAssetId || s.audioPlaybackUrl),
      ),
      sentenceCount,
      longSentenceCount,
      ...(distinctSections.size > 0 ? { sectionCount: distinctSections.size } : {}),
      createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
      updatedAt:
        options.useDraft && doc.draft?.updatedAt
          ? new Date(doc.draft.updatedAt).toISOString()
          : doc.updatedAt
            ? new Date(doc.updatedAt).toISOString()
            : undefined,
      publishedAt: doc.publishedAt ? new Date(doc.publishedAt).toISOString() : undefined,
      ...(progress !== undefined
        ? { progress: this.mapProgress(progress, sentences, liveContentVersion) }
        : {}),
    };
  }

  private mapExerciseDetail(
    doc: any,
    progress?: any,
    options: { useDraft?: boolean } = {},
  ) {
    const src = this.getEffectiveSource(doc, options.useDraft);
    const rawSentences = Array.isArray(src.sentences) ? src.sentences : [];
    const sentences = rawSentences.map((s: any, idx: number) => this.mapSentence(s, idx));
    return {
      ...this.mapExerciseSummary(doc, progress, options),
      audioAssetId: src.audioAssetId ? extractObjectId(src.audioAssetId) : undefined,
      audioPlaybackUrl: src.audioAssetId ? undefined : src.audioPlaybackUrl || undefined,
      sentences,
    };
  }

  private assertOwnerOrAdmin(doc: any, actor: UserDocument) {
    if (isAdminActor(actor)) return;
    if (extractObjectId(doc.createdBy) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bài nghe chép chính tả này.');
    }
  }

  // ─── Teacher / Admin Authoring ─────────────────────────────────────────────

  async listForTeacher(actor: UserDocument, query: DictationQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const andClauses: Record<string, any>[] = [];

    if (!isAdminActor(actor)) {
      andClauses.push({ createdBy: actor._id });
    }
    if (query.status) {
      andClauses.push({ status: query.status });
    }
    if (query.kind) {
      andClauses.push({
        $or: [
          { draft: { $exists: true, $ne: null }, 'draft.kind': query.kind },
          {
            $and: [
              { $or: [{ draft: { $exists: false } }, { draft: null }] },
              query.kind === DictationKind.LISTENING_SECTION
                ? { $or: [{ kind: query.kind }, { kind: { $exists: false } }] }
                : { kind: query.kind },
            ],
          },
        ],
      });
    }
    if (query.excludeKind) {
      andClauses.push({
        $or: [
          {
            draft: { $exists: true, $ne: null },
            'draft.kind': { $ne: query.excludeKind },
          },
          {
            $and: [
              { $or: [{ draft: { $exists: false } }, { draft: null }] },
              query.excludeKind === DictationKind.LISTENING_SECTION
                ? { kind: { $exists: true, $ne: query.excludeKind } }
                : { $or: [{ kind: { $exists: false } }, { kind: { $ne: query.excludeKind } }] },
            ],
          },
        ],
      });
    }
    if (query.difficulty) {
      // FR-M5: Match effective teacher view (`doc.draft` when present, otherwise live `doc`)
      andClauses.push({
        $or: [
          { draft: { $exists: true, $ne: null }, 'draft.difficulty': query.difficulty },
          {
            $or: [{ draft: { $exists: false } }, { draft: null }],
            difficulty: query.difficulty,
          },
        ],
      });
    }
    if (query.search?.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
      andClauses.push({
        $or: [
          {
            draft: { $exists: true, $ne: null },
            $or: [
              { 'draft.title': regex },
              { 'draft.subtitle': regex },
              { 'draft.tags': regex },
            ],
          },
          {
            $and: [
              { $or: [{ draft: { $exists: false } }, { draft: null }] },
              { $or: [{ title: regex }, { subtitle: regex }, { tags: regex }] },
            ],
          },
        ],
      });
    }

    const filter: Record<string, any> =
      andClauses.length === 0
        ? {}
        : andClauses.length === 1
          ? andClauses[0]!
          : { $and: andClauses };

    const [docs, total] = await Promise.all([
      this.exerciseModel
        .find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.exerciseModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => this.mapExerciseSummary(d, undefined, { useDraft: true })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getForTeacher(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel.findById(id).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    this.assertOwnerOrAdmin(doc, actor);
    return this.mapExerciseDetail(doc, undefined, { useDraft: true });
  }

  async create(dto: CreateDictationExerciseDto, actor: UserDocument) {
    if (typeof dto.title !== 'string') {
      throw new BadRequestException('Tiêu đề bài nghe chép chính tả không hợp lệ.');
    }
    const title = dto.title.trim();
    if (!title) {
      throw new BadRequestException('Tiêu đề bài nghe chép chính tả không được để trống.');
    }

    let audioAssetId: Types.ObjectId | undefined;
    if (dto.audioAssetId !== undefined && dto.audioAssetId !== null && dto.audioAssetId !== '') {
      if (typeof dto.audioAssetId !== 'string' || !Types.ObjectId.isValid(dto.audioAssetId.trim())) {
        throw new BadRequestException('audioAssetId không đúng định dạng ObjectId.');
      }
      audioAssetId = new Types.ObjectId(dto.audioAssetId.trim());
    }

    const audioPlaybackUrl = sanitizeStaticPlaybackUrl(
      dto.audioPlaybackUrl,
      Boolean(audioAssetId),
    );

    const hasSharedAudio = Boolean(audioAssetId || audioPlaybackUrl);
    const sentences = normalizeSentences(dto.sentences, [], hasSharedAudio);

    await this.validateAudioAssetsAccess(
      audioAssetId,
      sentences,
      actor,
      new Set(),
      hasSharedAudio,
    );

    const tags = Array.from(
      new Set(
        (Array.isArray(dto.tags) ? dto.tags : [])
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );

    let sourceExamTestId: Types.ObjectId | undefined;
    if (dto.sourceExamTestId && Types.ObjectId.isValid(dto.sourceExamTestId.trim())) {
      sourceExamTestId = new Types.ObjectId(dto.sourceExamTestId.trim());
    }

    const created = await this.exerciseModel.create({
      title,
      subtitle: typeof dto.subtitle === 'string' ? dto.subtitle.trim() || undefined : undefined,
      description:
        typeof dto.description === 'string' ? dto.description.trim() || undefined : undefined,
      kind: dto.kind ?? DictationKind.LISTENING_SECTION,
      ...(sourceExamTestId ? { sourceExamTestId } : {}),
      ...(typeof dto.sourcePartId === 'string' && dto.sourcePartId.trim()
        ? { sourcePartId: dto.sourcePartId.trim() }
        : {}),
      difficulty: dto.difficulty ?? ExamDifficulty.INTERMEDIATE,
      tags,
      audioAssetId,
      audioPlaybackUrl,
      sentences,
      contentVersion: 1,
      editRevision: 1,
      status: ExamTestStatus.DRAFT,
      createdBy: actor._id,
    });

    return this.mapExerciseDetail(created);
  }

  async importFromListeningTest(
    dto: ImportDictationFromListeningDto,
    actor: UserDocument,
  ) {
    if (!this.examTestModel) {
      throw new BadRequestException('Chưa cấu hình mô-đun đề thi Listening.');
    }
    if (!dto?.examTestId || !Types.ObjectId.isValid(dto.examTestId.trim())) {
      throw new NotFoundException('Không tìm thấy đề thi Listening.');
    }

    const examTest = await this.execQuery<any>(
      this.examTestModel.findById(dto.examTestId.trim()),
    );
    if (!examTest) {
      throw new NotFoundException('Không tìm thấy đề thi Listening.');
    }
    if (examTest.skill !== ExamSkill.LISTENING) {
      throw new BadRequestException('Chỉ hỗ trợ nhập transcript từ đề kỹ năng LISTENING.');
    }
    if (!isAdminActor(actor) && extractObjectId(examTest.createdBy) !== extractObjectId(actor._id)) {
      throw new ForbiddenException(
        'Bạn không có quyền nhập nội dung từ đề Listening của giảng viên khác.',
      );
    }

    const rawParts: any[] = Array.isArray(examTest.parts) ? [...examTest.parts] : [];
    rawParts.sort((a, b) => (Number(a?.ordinal) || 0) - (Number(b?.ordinal) || 0));

    const trimmedPartId = typeof dto.partId === 'string' && dto.partId.trim() ? dto.partId.trim() : undefined;
    let targetParts: any[];
    let kind: DictationKind;
    if (trimmedPartId) {
      const matched = rawParts.find((p) => extractObjectId(p?._id) === trimmedPartId);
      if (!matched) {
        throw new NotFoundException('Không tìm thấy section Listening đã chọn.');
      }
      targetParts = [matched];
      kind = DictationKind.LISTENING_SECTION;
    } else {
      targetParts = rawParts;
      kind = DictationKind.FULL_TEST;
    }

    if (targetParts.length === 0) {
      throw new BadRequestException('Đề Listening chưa có section nào để nhập.');
    }

    // Load AudioAsset metadata for durationSeconds & ownership/READY validation
    const partAssetIds = Array.from(
      new Set(
        targetParts
          .map((p) => (p?.audioAssetId ? extractObjectId(p.audioAssetId) : ''))
          .filter((id) => id && Types.ObjectId.isValid(id)),
      ),
    );
    const assetMap = new Map<string, any>();
    if (
      partAssetIds.length > 0 &&
      this.audioAssetModel &&
      typeof this.audioAssetModel.find === 'function'
    ) {
      const assets = (await this.execQuery<any[]>(
        this.audioAssetModel.find({
          _id: { $in: partAssetIds.map((id) => new Types.ObjectId(id)) },
        }),
      )) ?? [];
      for (const asset of assets) {
        if (asset?._id) assetMap.set(extractObjectId(asset._id), asset);
      }
    }

    const isSinglePart = Boolean(trimmedPartId);
    const singlePart = isSinglePart ? targetParts[0]! : undefined;
    const exerciseAudioAssetId =
      isSinglePart && singlePart?.audioAssetId && Types.ObjectId.isValid(extractObjectId(singlePart.audioAssetId))
        ? new Types.ObjectId(extractObjectId(singlePart.audioAssetId))
        : undefined;
    const exerciseAudioPlaybackUrl =
      isSinglePart && !exerciseAudioAssetId
        ? sanitizeStaticPlaybackUrl(singlePart?.audioPlaybackUrl, false)
        : undefined;

    const importedSentences: Array<{
      _id: Types.ObjectId;
      order: number;
      text: string;
      startTime?: number;
      endTime?: number;
      audioAssetId?: Types.ObjectId;
      audioPlaybackUrl?: string;
      sectionOrdinal?: number;
      sectionTitle?: string;
    }> = [];

    for (const part of targetParts) {
      const transcript = typeof part?.transcript === 'string' ? part.transcript : '';
      if (!transcript.trim()) continue;
      const partAssetIdStr = part?.audioAssetId ? extractObjectId(part.audioAssetId) : '';
      const assetMeta = partAssetIdStr ? assetMap.get(partAssetIdStr) : undefined;
      const knownDuration =
        typeof assetMeta?.durationSeconds === 'number' && assetMeta.durationSeconds > 0
          ? assetMeta.durationSeconds
          : typeof part?.durationSeconds === 'number' && part.durationSeconds > 0
            ? part.durationSeconds
            : undefined;

      const parsed = parseListeningTranscriptToSentences(transcript, knownDuration, {
        assignProportionalTimings: Boolean(
          partAssetIdStr || part?.audioPlaybackUrl || knownDuration,
        ),
      });
      if (parsed.length === 0) continue;

      const partAudioAssetObjId =
        !isSinglePart && partAssetIdStr && Types.ObjectId.isValid(partAssetIdStr)
          ? new Types.ObjectId(partAssetIdStr)
          : undefined;
      const partAudioPlaybackUrl =
        !isSinglePart && !partAudioAssetObjId
          ? sanitizeStaticPlaybackUrl(part?.audioPlaybackUrl, false)
          : undefined;

      for (const s of parsed) {
        importedSentences.push({
          _id: new Types.ObjectId(),
          order: importedSentences.length + 1,
          text: s.text,
          ...(s.startTime !== undefined ? { startTime: s.startTime } : {}),
          ...(s.endTime !== undefined ? { endTime: s.endTime } : {}),
          ...(partAudioAssetObjId ? { audioAssetId: partAudioAssetObjId } : {}),
          ...(partAudioPlaybackUrl ? { audioPlaybackUrl: partAudioPlaybackUrl } : {}),
          sectionOrdinal: Number(part?.ordinal) || 1,
          ...(typeof part?.title === 'string' && part.title.trim()
            ? { sectionTitle: part.title.trim() }
            : {}),
        });
      }
    }

    if (importedSentences.length === 0) {
      throw new BadRequestException(
        'Đề Listening chưa có nội dung transcript hợp lệ để tạo bài nghe chép.',
      );
    }

    const hasSharedAudio = Boolean(exerciseAudioAssetId || exerciseAudioPlaybackUrl);
    await this.validateAudioAssetsAccess(
      exerciseAudioAssetId,
      importedSentences,
      actor,
      new Set(),
      hasSharedAudio,
    );

    // Explicitly validate per-part imported timings against each AudioAsset's durationSeconds (R9)
    if (!isSinglePart) {
      for (const part of targetParts) {
        const partAssetIdStr = part?.audioAssetId ? extractObjectId(part.audioAssetId) : '';
        const assetMeta = partAssetIdStr ? assetMap.get(partAssetIdStr) : undefined;
        const partSentences = importedSentences.filter(
          (s) => s.sectionOrdinal === (Number(part?.ordinal) || 1),
        );
        if (partSentences.length > 0 && partAssetIdStr) {
          assertValidSentenceTimings(
            partSentences.map((s) => ({
              ...s,
              audioAssetId: undefined,
              audioPlaybackUrl: undefined,
            })),
            true,
            assetMeta?.durationSeconds,
          );
        }
      }
    }

    const validDifficulties = Object.values(ExamDifficulty) as string[];
    const difficulty = validDifficulties.includes(String(examTest.difficulty))
      ? (examTest.difficulty as ExamDifficulty)
      : ExamDifficulty.INTERMEDIATE;

    const title = isSinglePart
      ? `${examTest.title} — ${singlePart?.title || `Section ${singlePart?.ordinal ?? 1}`}`
      : `${examTest.title} — Full Test Dictation`;

    const tags = Array.from(
      new Set(
        [
          'Listening',
          kind === DictationKind.FULL_TEST ? 'Full Test' : `Section ${singlePart?.ordinal ?? 1}`,
          ...(Array.isArray(examTest.tags) ? examTest.tags : []),
        ]
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );

    const created = await this.exerciseModel.create({
      title,
      subtitle: isSinglePart
        ? `Nhập tự động từ đề Listening (${singlePart?.title || `Section ${singlePart?.ordinal ?? 1}`})`
        : `Nhập tự động toàn bộ ${targetParts.length} section từ đề Listening`,
      kind,
      sourceExamTestId: new Types.ObjectId(extractObjectId(examTest._id)),
      ...(trimmedPartId ? { sourcePartId: trimmedPartId } : {}),
      difficulty,
      tags,
      ...(exerciseAudioAssetId ? { audioAssetId: exerciseAudioAssetId } : {}),
      ...(exerciseAudioPlaybackUrl ? { audioPlaybackUrl: exerciseAudioPlaybackUrl } : {}),
      sentences: importedSentences,
      contentVersion: 1,
      editRevision: 1,
      status: ExamTestStatus.DRAFT,
      createdBy: actor._id,
    });

    return this.mapExerciseDetail(created);
  }

  async splitSentence(id: string, sentenceId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel.findById(id).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    this.assertOwnerOrAdmin(doc, actor);

    const isolateInDraft =
      doc.status === ExamTestStatus.PUBLISHED || Boolean(doc.draft);
    const base = isolateInDraft && doc.draft ? doc.draft : doc;
    const workingSentences: any[] = Array.isArray(base.sentences) ? base.sentences : [];
    const targetIdx = workingSentences.findIndex(
      (s) => s?._id && extractObjectId(s._id) === sentenceId,
    );
    if (targetIdx === -1) {
      throw new NotFoundException('Không tìm thấy câu cần tách.');
    }

    const target = workingSentences[targetIdx]!;
    const [part1, part2] = splitLongDictationSentence({
      text: String(target.text || ''),
      startTime: target.startTime ?? undefined,
      endTime: target.endTime ?? undefined,
    });

    const sharedMeta = {
      ...(target.audioAssetId
        ? { audioAssetId: new Types.ObjectId(extractObjectId(target.audioAssetId)) }
        : {}),
      ...(target.audioAssetId
        ? {}
        : target.audioPlaybackUrl
          ? { audioPlaybackUrl: target.audioPlaybackUrl }
          : {}),
      ...(target.sectionOrdinal !== undefined
        ? { sectionOrdinal: target.sectionOrdinal }
        : {}),
      ...(target.sectionTitle ? { sectionTitle: target.sectionTitle } : {}),
    };

    const splitPair = [
      {
        _id: new Types.ObjectId(),
        order: targetIdx + 1,
        text: part1.text,
        ...(part1.startTime !== undefined ? { startTime: part1.startTime } : {}),
        ...(part1.endTime !== undefined ? { endTime: part1.endTime } : {}),
        ...sharedMeta,
        ...(target.translationVi ? { translationVi: target.translationVi } : {}),
      },
      {
        _id: new Types.ObjectId(),
        order: targetIdx + 2,
        text: part2.text,
        ...(part2.startTime !== undefined ? { startTime: part2.startTime } : {}),
        ...(part2.endTime !== undefined ? { endTime: part2.endTime } : {}),
        ...sharedMeta,
      },
    ];

    const nextSentences = [
      ...workingSentences.slice(0, targetIdx),
      ...splitPair,
      ...workingSentences.slice(targetIdx + 1),
    ].map((s, idx) => ({
      _id:
        idx === targetIdx || idx === targetIdx + 1
          ? s._id
          : s._id
            ? new Types.ObjectId(extractObjectId(s._id))
            : new Types.ObjectId(),
      order: idx + 1,
      text: s.text,
      ...(s.startTime !== undefined ? { startTime: s.startTime } : {}),
      ...(s.endTime !== undefined ? { endTime: s.endTime } : {}),
      ...(s.audioAssetId
        ? { audioAssetId: new Types.ObjectId(extractObjectId(s.audioAssetId)) }
        : {}),
      ...(s.audioAssetId
        ? {}
        : s.audioPlaybackUrl
          ? { audioPlaybackUrl: s.audioPlaybackUrl }
          : {}),
      ...(s.translationVi ? { translationVi: s.translationVi } : {}),
      ...(s.sectionOrdinal !== undefined ? { sectionOrdinal: s.sectionOrdinal } : {}),
      ...(s.sectionTitle ? { sectionTitle: s.sectionTitle } : {}),
    }));

    const hasSharedAudio = Boolean(base.audioAssetId || base.audioPlaybackUrl);
    assertValidSentenceTimings(nextSentences, hasSharedAudio);

    const currentEditRevision = Math.max(1, Number(doc.editRevision) || 1);
    const nextEditRevision = currentEditRevision + 1;

    if (isolateInDraft) {
      const nextDraft = {
        title: base.title,
        subtitle: base.subtitle,
        description: base.description,
        kind: (base as any).kind ?? doc.kind ?? DictationKind.LISTENING_SECTION,
        sourceExamTestId: (base as any).sourceExamTestId ?? doc.sourceExamTestId,
        sourcePartId: (base as any).sourcePartId ?? doc.sourcePartId,
        difficulty: base.difficulty,
        tags: Array.isArray(base.tags) ? [...base.tags] : [],
        audioAssetId: base.audioAssetId
          ? new Types.ObjectId(extractObjectId(base.audioAssetId))
          : undefined,
        audioPlaybackUrl: base.audioAssetId ? undefined : base.audioPlaybackUrl,
        sentences: nextSentences as any,
        updatedAt: new Date(),
      };

      if (typeof this.exerciseModel.findOneAndUpdate === 'function') {
        const atomicFilter: Record<string, any> = {
          _id: doc._id,
          ...(currentEditRevision === 1
            ? { $or: [{ editRevision: 1 }, { editRevision: { $exists: false } }] }
            : { editRevision: currentEditRevision }),
        };
        const updatedDoc = await this.exerciseModel
          .findOneAndUpdate(
            atomicFilter,
            { $set: { draft: nextDraft, editRevision: nextEditRevision } },
            { new: true },
          )
          .exec();
        if (!updatedDoc) {
          throw new ConflictException(
            'Bài nghe chép đã được chỉnh sửa đồng thời từ phiên khác. Vui lòng tải lại.',
          );
        }
        return this.mapExerciseDetail(updatedDoc, undefined, { useDraft: true });
      }

      doc.draft = nextDraft;
      doc.editRevision = nextEditRevision;
      const saved = await doc.save();
      return this.mapExerciseDetail(saved, undefined, { useDraft: true });
    }

    if (typeof this.exerciseModel.findOneAndUpdate === 'function') {
      const atomicFilter: Record<string, any> = {
        _id: doc._id,
        ...(currentEditRevision === 1
          ? { $or: [{ editRevision: 1 }, { editRevision: { $exists: false } }] }
          : { editRevision: currentEditRevision }),
      };
      const updatedDoc = await this.exerciseModel
        .findOneAndUpdate(
          atomicFilter,
          { $set: { sentences: nextSentences, editRevision: nextEditRevision } },
          { new: true },
        )
        .exec();
      if (!updatedDoc) {
        throw new ConflictException(
          'Bài nghe chép đã được chỉnh sửa đồng thời từ phiên khác. Vui lòng tải lại.',
        );
      }
      return this.mapExerciseDetail(updatedDoc);
    }

    doc.sentences = nextSentences as any;
    doc.editRevision = nextEditRevision;
    const saved = await doc.save();
    return this.mapExerciseDetail(saved);
  }

  async update(id: string, dto: UpdateDictationExerciseDto, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel.findById(id).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    this.assertOwnerOrAdmin(doc, actor);

    // Reject explicit null on required fields (M10 defense-in-depth)
    if (dto.title === null) {
      throw new BadRequestException('Tiêu đề không được là null.');
    }
    if ((dto as any).sentences === null) {
      throw new BadRequestException('Danh sách câu không được là null.');
    }
    if ((dto as any).tags === null) {
      throw new BadRequestException('Danh sách thẻ (tags) không được là null.');
    }
    if ((dto as any).difficulty === null) {
      throw new BadRequestException('Độ khó (difficulty) không được là null.');
    }

    const currentEditRevision = Math.max(1, Number(doc.editRevision) || 1);
    if (
      dto.expectedEditRevision !== undefined &&
      dto.expectedEditRevision !== currentEditRevision
    ) {
      throw new ConflictException(
        'Bài nghe chép đã được chỉnh sửa từ tab hoặc phiên khác. Vui lòng tải lại dữ liệu mới nhất trước khi lưu.',
      );
    }

    // R4: Whenever an exercise is PUBLISHED or already holds an unpublished draft snapshot
    // (e.g. PUBLISHED -> Draft D1 -> ARCHIVED -> edit D2), always read from and update `doc.draft`
    // so D2 never overwrites live data while PUBLISHED and never gets hidden behind stale D1!
    const isolateInDraft =
      doc.status === ExamTestStatus.PUBLISHED || Boolean(doc.draft);
    const base = isolateInDraft && doc.draft ? doc.draft : doc;

    let nextTitle = base.title;
    if (dto.title !== undefined) {
      if (typeof dto.title !== 'string' || !dto.title.trim()) {
        throw new BadRequestException('Tiêu đề bài nghe chép chính tả không được để trống.');
      }
      nextTitle = dto.title.trim();
    }

    const nextSubtitle =
      dto.subtitle === undefined
        ? base.subtitle
        : typeof dto.subtitle === 'string' && dto.subtitle.trim()
          ? dto.subtitle.trim()
          : undefined;

    const nextDescription =
      dto.description === undefined
        ? base.description
        : typeof dto.description === 'string' && dto.description.trim()
          ? dto.description.trim()
          : undefined;

    const nextDifficulty = dto.difficulty !== undefined ? dto.difficulty : base.difficulty;
    const nextKind: DictationKind =
      dto.kind !== undefined
        ? dto.kind
        : ((base as any).kind ?? doc.kind ?? DictationKind.LISTENING_SECTION);
    let nextSourceExamTestId: Types.ObjectId | undefined = (base as any).sourceExamTestId
      ? new Types.ObjectId(extractObjectId((base as any).sourceExamTestId))
      : doc.sourceExamTestId
        ? new Types.ObjectId(extractObjectId(doc.sourceExamTestId))
        : undefined;
    if (dto.sourceExamTestId !== undefined) {
      if (dto.sourceExamTestId === null || dto.sourceExamTestId === '') {
        nextSourceExamTestId = undefined;
      } else if (Types.ObjectId.isValid(dto.sourceExamTestId.trim())) {
        nextSourceExamTestId = new Types.ObjectId(dto.sourceExamTestId.trim());
      } else {
        throw new BadRequestException('sourceExamTestId không đúng định dạng ObjectId.');
      }
    }
    const nextSourcePartId =
      dto.sourcePartId === undefined
        ? ((base as any).sourcePartId ?? doc.sourcePartId)
        : typeof dto.sourcePartId === 'string' && dto.sourcePartId.trim()
          ? dto.sourcePartId.trim()
          : undefined;

    const nextTags =
      dto.tags !== undefined
        ? Array.from(
            new Set(
              dto.tags
                .filter((t): t is string => typeof t === 'string')
                .map((t) => t.trim())
                .filter(Boolean),
            ),
          )
        : Array.isArray(base.tags)
          ? [...base.tags]
          : [];

    let nextAudioAssetId: Types.ObjectId | undefined = base.audioAssetId
      ? new Types.ObjectId(extractObjectId(base.audioAssetId))
      : undefined;
    if (dto.audioAssetId !== undefined) {
      if (dto.audioAssetId === null || dto.audioAssetId === '') {
        nextAudioAssetId = undefined;
      } else if (typeof dto.audioAssetId === 'string' && Types.ObjectId.isValid(dto.audioAssetId.trim())) {
        nextAudioAssetId = new Types.ObjectId(dto.audioAssetId.trim());
      } else {
        throw new BadRequestException('audioAssetId không đúng định dạng ObjectId.');
      }
    }

    const rawNextPlaybackUrl =
      dto.audioPlaybackUrl !== undefined ? dto.audioPlaybackUrl : base.audioPlaybackUrl;
    const nextAudioPlaybackUrl = sanitizeStaticPlaybackUrl(
      rawNextPlaybackUrl,
      Boolean(nextAudioAssetId),
    );
    const hasSharedAudio = Boolean(nextAudioAssetId || nextAudioPlaybackUrl);

    // Put `base.sentences` first so IDs edited in D1 carry their D1 signatures into D2
    const existingSentencesForIds = [
      ...(base.sentences || []),
      ...(doc.sentences || []),
    ];
    const nextSentences =
      dto.sentences !== undefined
        ? normalizeSentences(
            dto.sentences,
            existingSentencesForIds,
            hasSharedAudio,
          )
        : (base.sentences || []).map((s: any, idx: number) => ({
            _id: s._id ?? new Types.ObjectId(),
            order: s.order ?? idx + 1,
            text: s.text,
            ...(s.startTime !== undefined ? { startTime: s.startTime } : {}),
            ...(s.endTime !== undefined ? { endTime: s.endTime } : {}),
            ...(s.audioAssetId ? { audioAssetId: new Types.ObjectId(extractObjectId(s.audioAssetId)) } : {}),
            ...(s.audioAssetId ? {} : s.audioPlaybackUrl ? { audioPlaybackUrl: s.audioPlaybackUrl } : {}),
            ...(s.translationVi ? { translationVi: s.translationVi } : {}),
            ...(s.sectionOrdinal !== undefined ? { sectionOrdinal: s.sectionOrdinal } : {}),
            ...(s.sectionTitle ? { sectionTitle: s.sectionTitle } : {}),
          }));

    assertValidSentenceTimings(nextSentences, hasSharedAudio);

    const previouslyAllowedAssets = new Set<string>([
      ...collectReferencedAudioAssetIds(doc),
      ...collectReferencedAudioAssetIds(doc.draft),
    ]);
    await this.validateAudioAssetsAccess(
      nextAudioAssetId,
      nextSentences,
      actor,
      previouslyAllowedAssets,
      hasSharedAudio,
    );

    const nextEditRevision = currentEditRevision + 1;

    if (isolateInDraft) {
      const nextDraft = {
        title: nextTitle,
        subtitle: nextSubtitle,
        description: nextDescription,
        kind: nextKind,
        sourceExamTestId: nextSourceExamTestId,
        sourcePartId: nextSourcePartId,
        difficulty: nextDifficulty,
        tags: nextTags,
        audioAssetId: nextAudioAssetId,
        audioPlaybackUrl: nextAudioPlaybackUrl,
        sentences: nextSentences as any,
        updatedAt: new Date(),
      };

      if (typeof this.exerciseModel.findOneAndUpdate === 'function') {
        const atomicFilter: Record<string, any> = {
          _id: doc._id,
          ...(currentEditRevision === 1
            ? { $or: [{ editRevision: 1 }, { editRevision: { $exists: false } }] }
            : { editRevision: currentEditRevision }),
        };
        const updatedDoc = await this.exerciseModel
          .findOneAndUpdate(
            atomicFilter,
            { $set: { draft: nextDraft, editRevision: nextEditRevision } },
            { new: true },
          )
          .exec();
        if (!updatedDoc) {
          throw new ConflictException(
            'Bài nghe chép đã được chỉnh sửa đồng thời từ phiên khác. Vui lòng tải lại.',
          );
        }
        return this.mapExerciseDetail(updatedDoc, undefined, { useDraft: true });
      }

      doc.editRevision = nextEditRevision;
      doc.draft = nextDraft;
      const saved = await doc.save();
      return this.mapExerciseDetail(saved, undefined, { useDraft: true });
    }

    if (typeof this.exerciseModel.findOneAndUpdate === 'function') {
      const atomicFilter: Record<string, any> = {
        _id: doc._id,
        ...(currentEditRevision === 1
          ? { $or: [{ editRevision: 1 }, { editRevision: { $exists: false } }] }
          : { editRevision: currentEditRevision }),
      };
      const setPayload: Record<string, any> = {
        title: nextTitle,
        kind: nextKind,
        difficulty: nextDifficulty,
        tags: nextTags,
        sentences: nextSentences,
        editRevision: nextEditRevision,
      };
      const unsetPayload: Record<string, 1> = {};
      if (nextSubtitle !== undefined) setPayload.subtitle = nextSubtitle;
      else unsetPayload.subtitle = 1;
      if (nextDescription !== undefined) setPayload.description = nextDescription;
      else unsetPayload.description = 1;
      if (nextSourceExamTestId !== undefined) setPayload.sourceExamTestId = nextSourceExamTestId;
      else unsetPayload.sourceExamTestId = 1;
      if (nextSourcePartId !== undefined) setPayload.sourcePartId = nextSourcePartId;
      else unsetPayload.sourcePartId = 1;
      if (nextAudioAssetId !== undefined) setPayload.audioAssetId = nextAudioAssetId;
      else unsetPayload.audioAssetId = 1;
      if (nextAudioPlaybackUrl !== undefined) setPayload.audioPlaybackUrl = nextAudioPlaybackUrl;
      else unsetPayload.audioPlaybackUrl = 1;

      const updatedDoc = await this.exerciseModel
        .findOneAndUpdate(
          atomicFilter,
          {
            $set: setPayload,
            ...(Object.keys(unsetPayload).length > 0 ? { $unset: unsetPayload } : {}),
          },
          { new: true },
        )
        .exec();
      if (!updatedDoc) {
        throw new ConflictException(
          'Bài nghe chép đã được chỉnh sửa đồng thời từ phiên khác. Vui lòng tải lại.',
        );
      }
      return this.mapExerciseDetail(updatedDoc);
    }

    doc.editRevision = nextEditRevision;
    doc.title = nextTitle;
    doc.subtitle = nextSubtitle;
    doc.description = nextDescription;
    doc.kind = nextKind;
    doc.sourceExamTestId = nextSourceExamTestId;
    doc.sourcePartId = nextSourcePartId;
    doc.difficulty = nextDifficulty;
    doc.tags = nextTags;
    doc.audioAssetId = nextAudioAssetId;
    doc.audioPlaybackUrl = nextAudioPlaybackUrl;
    doc.sentences = nextSentences as any;

    const saved = await doc.save();
    return this.mapExerciseDetail(saved);
  }

  async publish(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel.findById(id).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    this.assertOwnerOrAdmin(doc, actor);

    const targetSource = doc.draft ?? doc;
    const targetSentences = Array.isArray(targetSource.sentences)
      ? targetSource.sentences
      : [];
    if (targetSentences.length === 0) {
      throw new BadRequestException('Không thể xuất bản bài nghe khi chưa có câu nào.');
    }

    const targetAudioAssetId = targetSource.audioAssetId
      ? new Types.ObjectId(extractObjectId(targetSource.audioAssetId))
      : undefined;
    const targetAudioPlaybackUrl = sanitizeStaticPlaybackUrl(
      targetSource.audioPlaybackUrl,
      Boolean(targetAudioAssetId),
    );
    const hasSharedAudio = Boolean(targetAudioAssetId || targetAudioPlaybackUrl);
    const normalizedForValidation = targetSentences.map((s: any, idx: number) => ({
      order: s.order ?? idx + 1,
      startTime: s.startTime ?? undefined,
      endTime: s.endTime ?? undefined,
      audioAssetId: s.audioAssetId
        ? new Types.ObjectId(extractObjectId(s.audioAssetId))
        : undefined,
      audioPlaybackUrl: s.audioAssetId ? undefined : s.audioPlaybackUrl || undefined,
    }));

    // FR-H6: Include assets already attached to `doc.draft` (e.g. by an Admin co-editor) so owner can publish
    const previouslyAllowedAssets = new Set<string>([
      ...collectReferencedAudioAssetIds(doc),
      ...collectReferencedAudioAssetIds(doc.draft),
    ]);
    await this.validateAudioAssetsAccess(
      targetAudioAssetId,
      normalizedForValidation,
      actor,
      previouslyAllowedAssets,
      hasSharedAudio,
    );

    const nextSig = computeSentenceListSignature(targetSentences);
    const hadPriorPublish =
      doc.status === ExamTestStatus.PUBLISHED ||
      Boolean(doc.publishedAt) ||
      Boolean(doc.lastPublishedSignature) ||
      Boolean(doc.draft);
    const prevPublishedSig =
      doc.lastPublishedSignature ??
      (hadPriorPublish ? computeSentenceListSignature(doc.sentences || []) : nextSig);

    if (hadPriorPublish && prevPublishedSig !== nextSig) {
      doc.contentVersion = Math.max(1, Number(doc.contentVersion) || 1) + 1;
    }

    if (doc.draft) {
      doc.title = doc.draft.title;
      doc.subtitle = doc.draft.subtitle;
      doc.description = doc.draft.description;
      doc.kind = doc.draft.kind ?? doc.kind ?? DictationKind.LISTENING_SECTION;
      doc.sourceExamTestId = doc.draft.sourceExamTestId ?? doc.sourceExamTestId;
      doc.sourcePartId = doc.draft.sourcePartId ?? doc.sourcePartId;
      doc.difficulty = doc.draft.difficulty;
      doc.tags = doc.draft.tags ?? [];
      doc.audioAssetId = targetAudioAssetId;
      doc.audioPlaybackUrl = targetAudioPlaybackUrl;
      doc.sentences = doc.draft.sentences;
      doc.draft = undefined;
    } else {
      doc.audioAssetId = targetAudioAssetId;
      doc.audioPlaybackUrl = targetAudioPlaybackUrl;
    }

    doc.lastPublishedSignature = nextSig;
    doc.editRevision = Math.max(1, Number(doc.editRevision) || 1) + 1;
    if (doc.status !== ExamTestStatus.PUBLISHED || !doc.publishedAt) doc.publishedAt = new Date();
    doc.status = ExamTestStatus.PUBLISHED;
    const saved = await doc.save();
    return this.mapExerciseDetail(saved);
  }

  async archive(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel.findById(id).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    this.assertOwnerOrAdmin(doc, actor);
    if (
      (doc.status === ExamTestStatus.PUBLISHED || Boolean(doc.publishedAt)) &&
      !doc.lastPublishedSignature
    ) {
      doc.lastPublishedSignature = computeSentenceListSignature(doc.sentences || []);
    }
    doc.status = ExamTestStatus.ARCHIVED;
    doc.editRevision = Math.max(1, Number(doc.editRevision) || 1) + 1;
    const saved = await doc.save();
    return this.mapExerciseDetail(saved, undefined, { useDraft: true });
  }

  async remove(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel.findById(id).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    this.assertOwnerOrAdmin(doc, actor);
    await Promise.all([
      doc.deleteOne(),
      this.progressModel.deleteMany({ exerciseId: doc._id }).exec(),
    ]);
    return { ok: true, id };
  }

  // ─── Student Library & Practice ────────────────────────────────────────────

  async listForStudent(actor: UserDocument, query: DictationQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const filter: Record<string, any> = { status: ExamTestStatus.PUBLISHED };

    if (query.difficulty) filter.difficulty = query.difficulty;
    if (query.kind) {
      if (query.kind === DictationKind.LISTENING_SECTION) {
        filter.$and = [
          ...(filter.$and ?? []),
          { $or: [{ kind: query.kind }, { kind: { $exists: false } }] },
        ];
      } else {
        filter.kind = query.kind;
      }
    }
    if (query.sourceExamTestId && Types.ObjectId.isValid(query.sourceExamTestId)) {
      filter.sourceExamTestId = new Types.ObjectId(query.sourceExamTestId);
    }
    if (query.fromCompletedTests) {
      if (!this.examAttemptModel || typeof this.examAttemptModel.find !== 'function') {
        return { items: [], total: 0, page, limit, totalPages: 1 };
      }
      const attempts = (await this.execQuery<any[]>(
        this.examAttemptModel.find({
          studentId: actor._id,
          skill: ExamSkill.LISTENING,
          status: { $in: [AttemptStatus.SUBMITTED, AttemptStatus.AUTO_SUBMITTED] },
        }),
      )) ?? [];
      const testIdHexes = Array.from(
        new Set(
          attempts
            .map((a) => (a?.testId ? extractObjectId(a.testId) : ''))
            .filter((id) => id && Types.ObjectId.isValid(id)),
        ),
      );
      if (testIdHexes.length === 0) {
        return { items: [], total: 0, page, limit, totalPages: 1 };
      }
      if (query.sourceExamTestId && Types.ObjectId.isValid(query.sourceExamTestId)) {
        // Intersect requested sourceExamTestId with student's completed Listening tests
        if (!testIdHexes.includes(query.sourceExamTestId)) {
          return { items: [], total: 0, page, limit, totalPages: 1 };
        }
        filter.sourceExamTestId = new Types.ObjectId(query.sourceExamTestId);
      } else {
        filter.sourceExamTestId = {
          $in: testIdHexes.map((id) => new Types.ObjectId(id)),
        };
      }
    }
    if (query.search?.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
      filter.$or = [{ title: regex }, { subtitle: regex }, { tags: regex }];
    }

    const [docs, total] = await Promise.all([
      this.exerciseModel
        .find(filter)
        .sort({ publishedAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.exerciseModel.countDocuments(filter).exec(),
    ]);

    const ids = docs.map((d) => d._id);
    const progresses =
      ids.length > 0
        ? ((await this.execQuery<any[]>(
            this.progressModel.find({ studentId: actor._id, exerciseId: { $in: ids } }),
          )) ?? [])
        : [];
    const progressMap = new Map<string, any>();
    for (const p of progresses) {
      progressMap.set(extractObjectId(p.exerciseId), p);
    }

    return {
      items: docs.map((d) =>
        this.mapExerciseSummary(d, progressMap.get(extractObjectId(d._id)) ?? null),
      ),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getForStudent(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel
      .findOne({ _id: new Types.ObjectId(id), status: ExamTestStatus.PUBLISHED })
      .exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }

    const progress = await this.execQuery<any>(
      this.progressModel.findOne({ studentId: actor._id, exerciseId: doc._id }),
    );

    return this.mapExerciseDetail(doc, progress ?? null);
  }

  async saveProgress(id: string, dto: SaveDictationProgressDto, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel
      .findOne({ _id: new Types.ObjectId(id), status: ExamTestStatus.PUBLISHED })
      .exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }

    const liveContentVersion = Math.max(1, Number(doc.contentVersion) || 1);
    if (dto.contentVersion !== undefined && dto.contentVersion !== liveContentVersion) {
      throw new ConflictException({
        statusCode: 409,
        code: 'DICTATION_CONTENT_VERSION_MISMATCH',
        contentVersion: liveContentVersion,
        message:
          'Nội dung bài nghe chép đã được cập nhật phiên bản mới. Vui lòng đồng bộ lại.',
      });
    }

    const sentences = doc.sentences || [];
    const sentenceCount = sentences.length;
    const sentenceIds = sentences.map((s: any, idx: number) =>
      s?._id ? extractObjectId(s._id) : `s-${idx + 1}`,
    );
    const idToIndex = new Map<string, number>();
    sentenceIds.forEach((sid, idx) => idToIndex.set(sid, idx));

    const payloadHasCompletedIdsField = Array.isArray(dto.completedSentenceIds);
    const payloadHasAnyStatId = (dto.sentenceStats || []).some(
      (st) => typeof st?.sentenceId === 'string' && st.sentenceId.trim().length > 0,
    );
    const payloadUsesIdTracking = payloadHasCompletedIdsField || payloadHasAnyStatId;

    // H-02: Canonicalize and reject duplicate or colliding sentenceStats entries (whether by sentenceId, legacy sentenceIndex, or mixed)
    const seenRawStatIds = new Set<string>();
    const seenLegacyStatIndices = new Set<number>();
    const seenResolvedStatIndices = new Set<number>();
    for (const st of dto.sentenceStats || []) {
      const cleanStatId =
        typeof st?.sentenceId === 'string' ? st.sentenceId.trim() : '';
      if (cleanStatId) {
        if (seenRawStatIds.has(cleanStatId)) {
          throw new BadRequestException(
            'Duplicate sentenceId in sentenceStats payload.',
          );
        }
        seenRawStatIds.add(cleanStatId);
        const resolvedIdx = idToIndex.get(cleanStatId);
        if (resolvedIdx !== undefined) {
          if (seenResolvedStatIndices.has(resolvedIdx)) {
            throw new BadRequestException(
              'Conflicting sentenceStats entries resolve to the same sentence.',
            );
          }
          seenResolvedStatIndices.add(resolvedIdx);
        }
      } else if (Number.isInteger(st?.sentenceIndex)) {
        if (seenLegacyStatIndices.has(st.sentenceIndex)) {
          throw new BadRequestException(
            'Duplicate sentenceIndex in sentenceStats payload.',
          );
        }
        seenLegacyStatIndices.add(st.sentenceIndex);
        if (st.sentenceIndex >= 0 && st.sentenceIndex < sentenceCount) {
          if (seenResolvedStatIndices.has(st.sentenceIndex)) {
            throw new BadRequestException(
              'Conflicting sentenceStats entries resolve to the same sentence.',
            );
          }
          seenResolvedStatIndices.add(st.sentenceIndex);
        }
      }
    }

    const MAX_CAS_ATTEMPTS = 5;
    let lockedResetCount: number | undefined;

    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      const existing = await this.execQuery<any>(
        this.progressModel.findOne({ studentId: actor._id, exerciseId: doc._id }),
      );

      const currentResetCount = Math.max(0, Number(existing?.resetCount) || 0);
      const currentRevision = Math.max(0, Number(existing?.revision) || 0);

      if (dto.resetCount !== undefined && dto.resetCount < currentResetCount) {
        throw new ConflictException({
          statusCode: 409,
          code: 'DICTATION_STALE_RESET_SESSION',
          resetCount: currentResetCount,
          revision: currentRevision,
          message: 'Tiến độ bài luyện đã được đặt lại từ phiên khác. Vui lòng tải lại.',
        });
      }
      if (dto.resetCount !== undefined && dto.resetCount > currentResetCount) {
        throw new ConflictException({
          statusCode: 409,
          code: 'DICTATION_INVALID_RESET_COUNT',
          resetCount: currentResetCount,
          revision: currentRevision,
          message: 'Phiên đặt lại (resetCount) không hợp lệ so với máy chủ.',
        });
      }

      if (lockedResetCount === undefined) {
        lockedResetCount = dto.resetCount ?? currentResetCount;
      } else if (currentResetCount !== lockedResetCount) {
        // A concurrent Reset executed between our first read and CAS retry!
        throw new ConflictException({
          statusCode: 409,
          code: 'DICTATION_STALE_RESET_SESSION',
          resetCount: currentResetCount,
          revision: currentRevision,
          message: 'Tiến độ bài luyện đã được đặt lại trong khi đang lưu.',
        });
      }

      const isStaleRevision =
        dto.expectedRevision !== undefined && dto.expectedRevision < currentRevision;

      // Seed monotonic merge map from existing progress in the same reset session
      const mergedStatsByIndex = new Map<
        number,
        {
          sentenceId: string;
          sentenceIndex: number;
          listenCount: number;
          attempts: number;
          hintsUsed: number;
          completed: boolean;
          incomplete: boolean;
          skipped?: boolean;
          userText?: string;
          completedAt?: Date;
        }
      >();
      const completedIndexSet = new Set<number>();
      const incompleteIndexSet = new Set<number>();
      const skippedIndexSet = new Set<number>();
      const previouslyCompletedSet = new Set<number>();
      const previouslyLockedIncompleteSet = new Set<number>();

      if (existing) {
        const mappedExisting = this.mapProgress(existing, sentences, liveContentVersion);
        for (const idx of mappedExisting.completedSentenceIndices) {
          completedIndexSet.add(idx);
          previouslyCompletedSet.add(idx);
        }
        for (const idx of mappedExisting.incompleteSentenceIndices ?? []) {
          if (!previouslyCompletedSet.has(idx)) {
            incompleteIndexSet.add(idx);
            previouslyLockedIncompleteSet.add(idx);
          }
        }
        for (const sid of mappedExisting.skippedSentenceIds ?? []) {
          const idx = idToIndex.get(sid);
          if (idx !== undefined && !previouslyCompletedSet.has(idx)) {
            skippedIndexSet.add(idx);
          }
        }
        for (const st of mappedExisting.sentenceStats) {
          if (st.completed) {
            previouslyCompletedSet.add(st.sentenceIndex);
          } else if (
            (st.incomplete || st.skipped || st.listenCount >= 50) &&
            !previouslyCompletedSet.has(st.sentenceIndex)
          ) {
            incompleteIndexSet.add(st.sentenceIndex);
            previouslyLockedIncompleteSet.add(st.sentenceIndex);
            if (st.skipped) skippedIndexSet.add(st.sentenceIndex);
          }
          mergedStatsByIndex.set(st.sentenceIndex, {
            ...st,
            ...(st.completedAt ? { completedAt: new Date(st.completedAt) } : {}),
            incomplete: Boolean((st.incomplete || st.skipped || st.listenCount >= 50) && !st.completed),
            ...(st.skipped && !st.completed ? { skipped: true } : {}),
          });
        }
      }

      const canUseLegacyIndices =
        !payloadUsesIdTracking &&
        (dto.contentVersion !== undefined
          ? dto.contentVersion === liveContentVersion
          : liveContentVersion === (existing?.contentVersion ?? 1));

      // R1 & H-02: When completedSentenceIds is present (even empty []), NEVER union completedSentenceIndices,
      // and NEVER allow completedSentenceIds/Indices to overwrite a sentence already locked incomplete!
      if (payloadHasCompletedIdsField) {
        for (const sid of dto.completedSentenceIds!) {
          if (typeof sid !== 'string' || !sid.trim()) continue;
          const idx = idToIndex.get(sid.trim());
          if (idx !== undefined && !previouslyLockedIncompleteSet.has(idx)) {
            completedIndexSet.add(idx);
          }
        }
      } else if (canUseLegacyIndices) {
        for (const rawIdx of dto.completedSentenceIndices || []) {
          if (
            Number.isInteger(rawIdx) &&
            rawIdx >= 0 &&
            rawIdx < sentenceCount &&
            !previouslyLockedIncompleteSet.has(rawIdx)
          ) {
            completedIndexSet.add(rawIdx);
          }
        }
      }

      if (Array.isArray(dto.incompleteSentenceIds)) {
        for (const sid of dto.incompleteSentenceIds) {
          if (typeof sid !== 'string' || !sid.trim()) continue;
          const idx = idToIndex.get(sid.trim());
          if (idx !== undefined && !previouslyCompletedSet.has(idx)) {
            incompleteIndexSet.add(idx);
          }
        }
      } else if (canUseLegacyIndices && Array.isArray(dto.incompleteSentenceIndices)) {
        for (const rawIdx of dto.incompleteSentenceIndices) {
          if (
            Number.isInteger(rawIdx) &&
            rawIdx >= 0 &&
            rawIdx < sentenceCount &&
            !previouslyCompletedSet.has(rawIdx)
          ) {
            incompleteIndexSet.add(rawIdx);
          }
        }
      }

      for (const st of dto.sentenceStats || []) {
        let idx: number | undefined;
        const cleanStatId =
          typeof st.sentenceId === 'string' ? st.sentenceId.trim() : '';
        if (cleanStatId) {
          // R1: Never fall back to sentenceIndex when sentenceId is unknown/deleted!
          idx = idToIndex.get(cleanStatId);
        } else if (
          canUseLegacyIndices &&
          Number.isInteger(st.sentenceIndex) &&
          st.sentenceIndex >= 0 &&
          st.sentenceIndex < sentenceCount
        ) {
          idx = st.sentenceIndex;
        }
        if (idx === undefined) continue;

        const prev = mergedStatsByIndex.get(idx);
        // H-02: Prior completion MUST derive strictly from server-persisted state before this request!
        const wasPreviouslyCompleted = previouslyCompletedSet.has(idx);
        const listenCount = Math.min(
          50,
          Math.max(prev?.listenCount ?? 0, Math.max(0, Number(st.listenCount) || 0)),
        );
        const attempts = Math.max(prev?.attempts ?? 0, Math.max(0, Number(st.attempts) || 0));
        const hintsUsed = Math.min(
          5,
          Math.max(prev?.hintsUsed ?? 0, Math.max(0, Number(st.hintsUsed) || 0)),
        );
        const incomingCompleted = Boolean(st.completed);

        // 50th-listen / Alt+Shift skip rule: if sentence was NOT already completed prior to this request,
        // reaching 50 listens, incomplete=true, or skipped=true locks it as Chưa hoàn thành (never overrides completed=true)!
        const incomingSkipped = Boolean(st.skipped);
        const finalSkipped =
          !wasPreviouslyCompleted &&
          (skippedIndexSet.has(idx) || Boolean(prev?.skipped) || incomingSkipped);
        const lockedIncompleteAt50 =
          !wasPreviouslyCompleted &&
          (previouslyLockedIncompleteSet.has(idx) ||
            Boolean(prev?.incomplete) ||
            Boolean(st.incomplete) ||
            finalSkipped ||
            incompleteIndexSet.has(idx) ||
            listenCount >= 50);

        const finalCompleted = lockedIncompleteAt50
          ? false
          : Boolean(wasPreviouslyCompleted || incomingCompleted || completedIndexSet.has(idx));
        const finalIncomplete = finalCompleted ? false : lockedIncompleteAt50;

        if (finalCompleted) {
          completedIndexSet.add(idx);
          incompleteIndexSet.delete(idx);
          skippedIndexSet.delete(idx);
        } else if (finalIncomplete) {
          completedIndexSet.delete(idx);
          incompleteIndexSet.add(idx);
          if (finalSkipped) {
            skippedIndexSet.add(idx);
          }
        }

        const incomingUserText =
          typeof st.userText === 'string' && st.userText.trim()
            ? st.userText.trim()
            : undefined;

        let resolvedUserText: string | undefined;
        if (prev?.completed && !incomingCompleted) {
          // R2: Never overwrite a completed sentence's exact userText with an uncompleted draft
          resolvedUserText = prev.userText ?? incomingUserText;
        } else if (incomingCompleted) {
          resolvedUserText = incomingUserText ?? prev?.userText;
        } else if (isStaleRevision && prev?.userText) {
          resolvedUserText = prev.userText;
        } else {
          resolvedUserText = incomingUserText ?? prev?.userText;
        }

        const completedAt = finalCompleted
          ? prev?.completedAt
            ? new Date(prev.completedAt)
            : new Date()
          : undefined;

        mergedStatsByIndex.set(idx, {
          sentenceId: sentenceIds[idx]!,
          sentenceIndex: idx,
          listenCount,
          attempts,
          hintsUsed,
          completed: finalCompleted,
          incomplete: finalIncomplete,
          ...(finalSkipped && !finalCompleted ? { skipped: true } : {}),
          ...(resolvedUserText ? { userText: resolvedUserText } : {}),
          ...(completedAt ? { completedAt } : {}),
        });
      }

      for (const idx of incompleteIndexSet) {
        if (!previouslyCompletedSet.has(idx)) {
          completedIndexSet.delete(idx);
        }
      }

      // Ensure every completed sentence also has completed=true in sentenceStats
      for (const idx of completedIndexSet) {
        const prev = mergedStatsByIndex.get(idx);
        if (prev) {
          prev.completed = true;
          prev.incomplete = false;
          if (!prev.completedAt) {
            prev.completedAt = new Date();
          }
        } else {
          mergedStatsByIndex.set(idx, {
            sentenceId: sentenceIds[idx]!,
            sentenceIndex: idx,
            listenCount: 0,
            attempts: 1,
            hintsUsed: 0,
            completed: true,
            incomplete: false,
            completedAt: new Date(),
          });
        }
      }

      const safeCompletedIndices = Array.from(completedIndexSet).sort((a, b) => a - b);
      const safeCompletedIds = safeCompletedIndices.map((idx) => sentenceIds[idx]!);
      const safeIncompleteIndices = Array.from(incompleteIndexSet)
        .filter((idx) => !completedIndexSet.has(idx))
        .sort((a, b) => a - b);
      const safeIncompleteIds = safeIncompleteIndices.map((idx) => sentenceIds[idx]!);
      const safeSkippedIds = Array.from(skippedIndexSet)
        .filter((idx) => !completedIndexSet.has(idx))
        .sort((a, b) => a - b)
        .map((idx) => sentenceIds[idx]!);
      const safeStats = Array.from(mergedStatsByIndex.values()).sort(
        (a, b) => a.sentenceIndex - b.sentenceIndex,
      );
      const totalListens = safeStats.reduce((sum, st) => sum + st.listenCount, 0);
      const isCompleted =
        sentenceCount > 0 &&
        safeCompletedIndices.length >= Math.ceil(sentenceCount * DICTATION_PASS_RATIO);

      const requestedIndex = isStaleRevision && existing
        ? Math.max(Number(existing.currentSentenceIndex) || 0, Number(dto.currentSentenceIndex) || 0)
        : Number(dto.currentSentenceIndex) || 0;

      const setFields: Record<string, any> = {
        currentSentenceIndex: Math.min(
          Math.max(0, requestedIndex),
          Math.max(0, sentenceCount - 1),
        ),
        completedSentenceIds: safeCompletedIds,
        completedSentenceIndices: safeCompletedIndices,
        incompleteSentenceIds: safeIncompleteIds,
        incompleteSentenceIndices: safeIncompleteIndices,
        skippedSentenceIds: safeSkippedIds,
        sentenceStats: safeStats,
        totalListens,
        contentVersion: liveContentVersion,
      };

      const correctByDate: Record<string, string[]> = { ...existing?.correctByDate };
      for (const stat of safeStats) {
        if (!stat.completed || !stat.completedAt) continue;
        const day = formatVnDateTime(new Date(stat.completedAt)).slice(0, 10);
        const key = stat.sentenceId || String(stat.sentenceIndex);
        const keys = correctByDate[day] ??= [];
        if (!keys.includes(key)) keys.push(key);
      }
      const updateOp: Record<string, any> = {
        $set: Object.assign(setFields, { correctByDate }),
        $inc: { revision: 1 },
      };

      if (isCompleted) {
        setFields.completedAt = existing?.completedAt ? new Date(existing.completedAt) : new Date();
      } else {
        updateOp.$unset = { completedAt: 1 };
      }

      try {
        let updated: any;
        if (existing) {
          // Atomic CAS conditioned on exact resetCount & revision (never overwrites or reduces resetCount!)
          updated = await this.execQuery<any>(
            this.progressModel.findOneAndUpdate(
              {
                studentId: actor._id,
                exerciseId: doc._id,
                resetCount: currentResetCount,
                revision: currentRevision,
              },
              updateOp,
              {
                new: true,
                upsert: false,
              },
            ),
          );
        } else {
          // First progress creation: conditional upsert on (resetCount=0, revision=0).
          // If a concurrent Save or Reset inserted first, unique index (studentId, exerciseId) throws 11000.
          updateOp.$setOnInsert = { resetCount: 0 };
          updated = await this.execQuery<any>(
            this.progressModel.findOneAndUpdate(
              {
                studentId: actor._id,
                exerciseId: doc._id,
                resetCount: 0,
                revision: 0,
              },
              updateOp,
              {
                new: true,
                upsert: true,
                setDefaultsOnInsert: true,
              },
            ),
          );
        }

        if (updated) {
          return this.mapProgress(updated, sentences, liveContentVersion);
        }
      } catch (err: any) {
        if (err?.code === 11000) {
          // Concurrent insert won the race -> retry CAS loop to verify resetCount & merge monotonically
          continue;
        }
        throw err;
      }
    }

    throw new ConflictException(
      'Xung đột cập nhật tiến độ đồng thời. Vui lòng thử lại.',
    );
  }

  async resetProgress(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }
    const doc = await this.exerciseModel
      .findOne({ _id: new Types.ObjectId(id), status: ExamTestStatus.PUBLISHED })
      .exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy bài nghe chép chính tả.');
    }

    const liveContentVersion = Math.max(1, Number(doc.contentVersion) || 1);
    // FR-L2: Retry up to 3 times if concurrent initial upserts collide on unique index (11000)
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const updated = await this.execQuery<any>(
          this.progressModel.findOneAndUpdate(
            { studentId: actor._id, exerciseId: doc._id },
            {
              $set: {
                currentSentenceIndex: 0,
                completedSentenceIds: [],
                completedSentenceIndices: [],
                incompleteSentenceIds: [],
                incompleteSentenceIndices: [],
                skippedSentenceIds: [],
                sentenceStats: [],
                totalListens: 0,
                contentVersion: liveContentVersion,
              },
              $unset: { completedAt: 1 },
              $inc: { resetCount: 1, revision: 1 },
            },
            { new: true, upsert: true, setDefaultsOnInsert: true },
          ),
        );
        return this.mapProgress(updated, doc.sentences || [], liveContentVersion);
      } catch (err: any) {
        if (err?.code === 11000 && attempt < 2) {
          continue;
        }
        throw err;
      }
    }

    throw new ConflictException('Không thể đặt lại tiến độ do xung đột đồng thời.');
  }
}
