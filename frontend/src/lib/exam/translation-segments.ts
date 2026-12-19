import type { ExamPassageParagraph, TranslationSegment } from "@/lib/api/types";

export function indexToParagraphKey(index: number): string {
  let n = index;
  let key = "";
  while (n >= 0) {
    key = String.fromCharCode(65 + (n % 26)) + key;
    n = Math.floor(n / 26) - 1;
  }
  return key;
}

function isEmptyHtmlBlock(html: string): boolean {
  return (
    html
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/\s+/g, " ")
      .trim().length === 0
  );
}

export function splitHtmlIntoParagraphBlocks(rawHtml?: string | null): string[] {
  if (!rawHtml || typeof rawHtml !== "string") return [];
  const trimmed = rawHtml.trim();
  if (!trimmed) return [];

  const pMatches = trimmed.match(/<p\b[^>]*>[\s\S]*?<\/p\s*>/gi);
  if (pMatches && pMatches.length > 0) {
    const cleaned = pMatches.filter((block) => !isEmptyHtmlBlock(block));
    if (cleaned.length > 0) {
      return cleaned;
    }
  }

  if (/<\/?(?:div|br|li|blockquote)\b/i.test(trimmed)) {
    const parts = trimmed
      .split(/(?:<br\s*\/?>\s*){2,}|<\/(?:div|li|blockquote)\s*>/gi)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk && !isEmptyHtmlBlock(chunk))
      .map((chunk) => (/<[a-z][\s\S]*>/i.test(chunk) ? chunk : `<p>${chunk}</p>`));
    if (parts.length > 0) {
      return parts;
    }
  }

  const lines = trimmed
    .split(/\r?\n\s*\r?\n+|\r?\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !isEmptyHtmlBlock(line))
    .map((line) => (/<[a-z][\s\S]*>/i.test(line) ? line : `<p>${line}</p>`));

  return lines.length > 0 ? lines : [trimmed];
}

export function parseTranslatedTextToMap(
  translatedText: string | undefined | null,
  keys: string[],
): Map<string, string> {
  const result = new Map<string, string>();
  if (!translatedText || !translatedText.trim()) return result;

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
    if (result.size > 0) return result;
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
    keys.forEach((key, idx) => result.set(key, doubleNewlineParts[idx] ?? ""));
    return result;
  }

  const singleLineParts = raw
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (singleLineParts.length === keys.length) {
    keys.forEach((key, idx) => result.set(key, singleLineParts[idx] ?? ""));
    return result;
  }

  if (keys[0]) {
    result.set(keys[0], raw);
  }
  return result;
}

export function buildClientTranslationSegments(params: {
  passageHtml?: string | null;
  paragraphs?: ExamPassageParagraph[];
  translatedText?: string | null;
  sampleTranslationHtml?: string | null;
  serverSegments?: TranslationSegment[];
  isCompleted: boolean;
  includeAllSamples?: boolean;
}): TranslationSegment[] {
  const {
    passageHtml,
    paragraphs,
    translatedText,
    sampleTranslationHtml,
    serverSegments,
    isCompleted,
    includeAllSamples = false,
  } = params;

  if (Array.isArray(serverSegments) && serverSegments.length > 0) {
    const sampleBlocks = splitHtmlIntoParagraphBlocks(sampleTranslationHtml);
    const hasMatchedSampleCount =
      sampleBlocks.length > 0 && sampleBlocks.length === serverSegments.length;

    return serverSegments.map((seg, idx) => {
      const segUnlocked =
        includeAllSamples ||
        isCompleted ||
        seg.status === "SUBMITTED" ||
        Boolean(seg.submittedAt);
      const sampleHtml =
        seg.sampleHtml ??
        (segUnlocked
          ? hasMatchedSampleCount
            ? sampleBlocks[idx]
            : serverSegments.length === 1 && sampleTranslationHtml?.trim()
              ? sampleTranslationHtml.trim()
              : sampleBlocks[idx]
          : undefined);
      return {
        ...seg,
        ...(sampleHtml !== undefined ? { sampleHtml } : {}),
      };
    });
  }

  const sourceBlocks =
    Array.isArray(paragraphs) && paragraphs.length > 0
      ? paragraphs.map((p, idx) => ({
          key: (p.label || indexToParagraphKey(idx)).toUpperCase(),
          sourceHtml: `<p>${p.text}</p>`,
        }))
      : splitHtmlIntoParagraphBlocks(passageHtml).map((block, idx) => ({
          key: indexToParagraphKey(idx),
          sourceHtml: block,
        }));

  if (sourceBlocks.length === 0) {
    sourceBlocks.push({
      key: "A",
      sourceHtml: passageHtml?.trim() || "",
    });
  }

  const keys = sourceBlocks.map((b) => b.key);
  const textMap = parseTranslatedTextToMap(translatedText, keys);
  const sampleBlocks = splitHtmlIntoParagraphBlocks(sampleTranslationHtml);
  const hasMatchedSampleCount =
    sampleBlocks.length > 0 && sampleBlocks.length === sourceBlocks.length;

  return sourceBlocks.map((block, idx) => {
    const segStatus: "DRAFT" | "SUBMITTED" = isCompleted ? "SUBMITTED" : "DRAFT";
    const unlocked = includeAllSamples || isCompleted;
    const sampleHtml = unlocked
      ? hasMatchedSampleCount
        ? sampleBlocks[idx]
        : sourceBlocks.length === 1 && sampleTranslationHtml?.trim()
          ? sampleTranslationHtml.trim()
          : sampleBlocks[idx]
      : undefined;

    return {
      key: block.key,
      sourceHtml: block.sourceHtml,
      translatedText: textMap.get(block.key) ?? "",
      ...(sampleHtml !== undefined ? { sampleHtml } : {}),
      status: segStatus,
    };
  });
}

export function joinClientSegmentsText(
  segments: Array<{ key: string; translatedText: string }>,
): string {
  const nonEmpty = segments.filter((s) => s.translatedText.trim().length > 0);
  if (nonEmpty.length === 0) return "";
  if (segments.length === 1) return nonEmpty[0]!.translatedText.trim();
  return nonEmpty.map((s) => `[${s.key}] ${s.translatedText.trim()}`).join("\n\n");
}
