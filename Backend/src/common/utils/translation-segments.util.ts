import { formatVnDateTime } from './timezone.util';
import type { TranslationSegmentRecord } from 'src/database/schemas/translation-submission.schema';

export interface TranslationSegmentView {
  key: string;
  sourceHtml: string;
  translatedText: string;
  sampleHtml?: string;
  status: 'DRAFT' | 'SUBMITTED';
  submittedAt?: string;
}

export function indexToParagraphKey(index: number): string {
  let n = index;
  let key = '';
  while (n >= 0) {
    key = String.fromCharCode(65 + (n % 26)) + key;
    n = Math.floor(n / 26) - 1;
  }
  return key;
}

function stripTagsAndCheckEmpty(html: string): boolean {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim().length === 0;
}

export function splitHtmlIntoParagraphBlocks(rawHtml?: string | null): string[] {
  if (!rawHtml || typeof rawHtml !== 'string') return [];
  const trimmed = rawHtml.trim();
  if (!trimmed) return [];

  const pMatches = trimmed.match(/<p\b[^>]*>[\s\S]*?<\/p\s*>/gi);
  if (pMatches && pMatches.length > 0) {
    const cleaned = pMatches.filter((block) => !stripTagsAndCheckEmpty(block));
    if (cleaned.length > 0) {
      return cleaned;
    }
  }

  // Fallback: split on <br/><br/>, </div>, or newline breaks
  if (/<\/?(?:div|br|li|blockquote)\b/i.test(trimmed)) {
    const parts = trimmed
      .split(/(?:<br\s*\/?>\s*){2,}|<\/(?:div|li|blockquote)\s*>/gi)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk && !stripTagsAndCheckEmpty(chunk))
      .map((chunk) => (/<[a-z][\s\S]*>/i.test(chunk) ? chunk : `<p>${chunk}</p>`));
    if (parts.length > 0) {
      return parts;
    }
  }

  const lines = trimmed
    .split(/\r?\n\s*\r?\n+|\r?\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !stripTagsAndCheckEmpty(line))
    .map((line) => (/<[a-z][\s\S]*>/i.test(line) ? line : `<p>${line}</p>`));

  return lines.length > 0 ? lines : [trimmed];
}

export function parseTranslatedTextToMap(
  translatedText: string | undefined | null,
  keys: string[],
): Map<string, string> {
  const result = new Map<string, string>();
  if (!translatedText || typeof translatedText !== 'string' || !translatedText.trim()) {
    return result;
  }

  const raw = translatedText.trim();
  const labelPattern = /^\[([A-Z]{1,3})\]\s*/gm;
  const matches = Array.from(raw.matchAll(labelPattern));
  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i += 1) {
      const m = matches[i]!;
      const key = m[1]!.toUpperCase();
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1]!.index ?? raw.length) : raw.length;
      const body = raw.slice(start, end).trim();
      if (keys.includes(key)) {
        result.set(key, body);
      }
    }
    if (result.size > 0) {
      return result;
    }
  }

  if (keys.length === 1) {
    result.set(keys[0]!, raw);
    return result;
  }

  const doubleNewlineParts = raw
    .split(/\r?\n\s*\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (doubleNewlineParts.length === keys.length) {
    keys.forEach((key, idx) => result.set(key, doubleNewlineParts[idx] ?? ''));
    return result;
  }

  const singleLineParts = raw
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (singleLineParts.length === keys.length) {
    keys.forEach((key, idx) => result.set(key, singleLineParts[idx] ?? ''));
    return result;
  }

  // Legacy unsegmented single-blob translation attaches cleanly to paragraph A
  if (keys[0]) {
    result.set(keys[0], raw);
  }
  return result;
}

export function buildTranslationSegments(params: {
  sourceHtml?: string | null;
  sourceParagraphs?: Array<{ label: string; text: string }>;
  sampleTranslationHtml?: string | null;
  translatedText?: string | null;
  storedSegments?: TranslationSegmentRecord[] | null;
  isCompleted: boolean;
  includeAllSamples?: boolean;
}): TranslationSegmentView[] {
  const {
    sourceHtml,
    sourceParagraphs,
    sampleTranslationHtml,
    translatedText,
    storedSegments,
    isCompleted,
    includeAllSamples = false,
  } = params;

  const sourceBlocks =
    Array.isArray(sourceParagraphs) && sourceParagraphs.length > 0
      ? sourceParagraphs.map((pr, idx) => ({
          key: (pr.label || indexToParagraphKey(idx)).toUpperCase(),
          sourceHtml: `<p>${pr.text}</p>`,
        }))
      : splitHtmlIntoParagraphBlocks(sourceHtml).map((block, idx) => ({
          key: indexToParagraphKey(idx),
          sourceHtml: block,
        }));

  if (sourceBlocks.length === 0) {
    sourceBlocks.push({
      key: 'A',
      sourceHtml: sourceHtml?.trim() || '',
    });
  }

  const keys = sourceBlocks.map((b) => b.key);
  const sampleBlocks = splitHtmlIntoParagraphBlocks(sampleTranslationHtml);
  const hasMatchedSampleCount = sampleBlocks.length > 0 && sampleBlocks.length === sourceBlocks.length;

  const storedMap = new Map<string, TranslationSegmentRecord>();
  for (const seg of storedSegments || []) {
    if (seg?.key) {
      storedMap.set(seg.key.toUpperCase(), seg);
    }
  }

  const fallbackTextMap = parseTranslatedTextToMap(translatedText, keys);

  return sourceBlocks.map((block, idx) => {
    const stored = storedMap.get(block.key);
    const segStatus: 'DRAFT' | 'SUBMITTED' =
      stored?.status === 'SUBMITTED' || isCompleted ? 'SUBMITTED' : 'DRAFT';
    const segSubmittedAt = stored?.submittedAt
      ? new Date(stored.submittedAt).toISOString()
      : undefined;
    const segTranslatedText =
      stored?.translatedText !== undefined
        ? stored.translatedText
        : (fallbackTextMap.get(block.key) ?? '');

    const unlocked =
      includeAllSamples ||
      isCompleted ||
      segStatus === 'SUBMITTED' ||
      Boolean(segSubmittedAt);
    let sampleHtml: string | undefined;
    if (unlocked) {
      if (hasMatchedSampleCount) {
        sampleHtml = sampleBlocks[idx];
      } else if (sourceBlocks.length === 1 && sampleTranslationHtml?.trim()) {
        sampleHtml = sampleTranslationHtml.trim();
      } else if (sampleBlocks[idx]) {
        sampleHtml = sampleBlocks[idx];
      }
    }

    return {
      key: block.key,
      sourceHtml: block.sourceHtml,
      translatedText: segTranslatedText,
      ...(sampleHtml !== undefined ? { sampleHtml } : {}),
      status: segStatus,
      ...(segSubmittedAt ? { submittedAt: segSubmittedAt } : {}),
    };
  });
}

export function toPlainSegmentRecord(seg: any): TranslationSegmentRecord {
  const raw =
    seg && typeof seg === 'object' && typeof seg.toObject === 'function'
      ? seg.toObject()
      : seg;
  const plain: TranslationSegmentRecord = {
    key: String(raw?.key ?? '').toUpperCase(),
    sourceHtml: typeof raw?.sourceHtml === 'string' ? raw.sourceHtml : '',
    translatedText: typeof raw?.translatedText === 'string' ? raw.translatedText : '',
    status: raw?.status === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT',
  };
  if (typeof raw?.sampleHtml === 'string') {
    plain.sampleHtml = raw.sampleHtml;
  }
  if (raw?.submittedAt) {
    plain.submittedAt = raw.submittedAt;
  }
  if (Array.isArray(raw?.submittedDatesVn)) {
    plain.submittedDatesVn = raw.submittedDatesVn.filter(
      (d: unknown): d is string => typeof d === 'string' && d.trim().length > 0,
    );
  } else {
    plain.submittedDatesVn = [];
  }
  return plain;
}

export function syncSegmentsFromTranslatedText(params: {
  segments: TranslationSegmentRecord[];
  translatedText: string;
  markSubmitted?: boolean;
  submittedAt?: Date;
  submittedDateVn?: string;
}): TranslationSegmentRecord[] {
  const plain = params.segments.map(toPlainSegmentRecord);
  const keys = plain.map((s) => s.key);
  const hasSubmitted = plain.some((s) => s.status === 'SUBMITTED');
  const raw = typeof params.translatedText === 'string' ? params.translatedText.trim() : '';

  const hasExplicitLabels = /^\[([A-Z]{1,3})\]\s*/m.test(raw);
  const doubleLineParts = raw
    ? raw
        .split(/\r?\n\s*\r?\n+/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  const singleLineParts = raw
    ? raw
        .split(/\r?\n+/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  const matchesSegmentCount =
    doubleLineParts.length === keys.length || singleLineParts.length === keys.length;

  let parsedMap: Map<string, string>;
  let partialUnlabelledUpdate = false;
  if (hasSubmitted && !hasExplicitLabels && !matchesSegmentCount) {
    parsedMap = new Map<string, string>();
    const firstDraft = plain.find((s) => s.status !== 'SUBMITTED');
    if (firstDraft && raw) {
      parsedMap.set(firstDraft.key, raw);
      partialUnlabelledUpdate = true;
    }
  } else {
    parsedMap = parseTranslatedTextToMap(params.translatedText, keys);
  }

  return plain.map((seg) => {
    // Fix Round 3: Already-SUBMITTED segments are strictly immutable!
    if (seg.status === 'SUBMITTED') {
      return {
        key: seg.key,
        sourceHtml: seg.sourceHtml,
        translatedText: seg.translatedText,
        ...(seg.sampleHtml !== undefined ? { sampleHtml: seg.sampleHtml } : {}),
        status: 'SUBMITTED' as const,
        ...(seg.submittedAt ? { submittedAt: seg.submittedAt } : {}),
        submittedDatesVn: [...(seg.submittedDatesVn ?? [])],
      };
    }

    const nextText = partialUnlabelledUpdate
      ? (parsedMap.has(seg.key) ? parsedMap.get(seg.key)! : seg.translatedText)
      : (parsedMap.get(seg.key) ?? '');

    const nextSeg: TranslationSegmentRecord = {
      key: seg.key,
      sourceHtml: seg.sourceHtml,
      translatedText: nextText,
      ...(seg.sampleHtml !== undefined ? { sampleHtml: seg.sampleHtml } : {}),
      status: seg.status,
      ...(seg.submittedAt ? { submittedAt: seg.submittedAt } : {}),
      submittedDatesVn: [...(seg.submittedDatesVn ?? [])],
    };
    if (params.markSubmitted) {
      nextSeg.status = 'SUBMITTED';
      nextSeg.submittedAt = params.submittedAt ?? seg.submittedAt;
      if (params.submittedDateVn) {
        appendSegmentSubmittedDateVn(nextSeg, params.submittedDateVn);
      }
    }
    return nextSeg;
  });
}

export function joinSegmentsText(segments: Array<{ key: string; translatedText: string }>): string {
  const nonEmpty = segments.filter((s) => s.translatedText.trim().length > 0);
  if (nonEmpty.length === 0) return '';
  if (segments.length === 1) {
    return nonEmpty[0]!.translatedText.trim();
  }
  return nonEmpty.map((s) => `[${s.key}] ${s.translatedText.trim()}`).join('\n\n');
}

export function appendSubmittedDateVn(
  doc: { submittedAt?: Date; submittedDatesVn?: string[] },
  nextDateVn: string,
): string[] {
  const dates = new Set<string>(
    Array.isArray(doc.submittedDatesVn)
      ? doc.submittedDatesVn.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
      : [],
  );
  if (dates.size === 0 && doc.submittedAt) {
    const legacyTs = new Date(doc.submittedAt);
    if (!Number.isNaN(legacyTs.getTime())) {
      dates.add(formatVnDateTime(legacyTs).slice(0, 10));
    }
  }
  dates.add(nextDateVn);
  const updated = Array.from(dates);
  doc.submittedDatesVn = updated;
  return updated;
}

export function appendSegmentSubmittedDateVn(
  seg: { submittedAt?: Date | string; submittedDatesVn?: string[] },
  nextDateVn: string,
): string[] {
  const dates = new Set<string>(
    Array.isArray(seg.submittedDatesVn)
      ? seg.submittedDatesVn.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
      : [],
  );
  if (dates.size === 0 && seg.submittedAt) {
    const legacyTs = new Date(seg.submittedAt);
    if (!Number.isNaN(legacyTs.getTime())) {
      dates.add(formatVnDateTime(legacyTs).slice(0, 10));
    }
  }
  dates.add(nextDateVn);
  const updated = Array.from(dates);
  seg.submittedDatesVn = updated;
  return updated;
}
