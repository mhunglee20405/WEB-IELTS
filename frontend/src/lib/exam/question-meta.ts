import type {
  ExamAnswerValue,
  ExamQuestionOption,
  ExamQuestionType,
} from "@/lib/api/types";

export const EXAM_QUESTION_TYPE_LABELS: Record<ExamQuestionType, string> = {
  MULTIPLE_CHOICE_SINGLE: "Trắc nghiệm (1 đáp án)",
  MULTIPLE_CHOICE_MULTIPLE: "Trắc nghiệm (nhiều đáp án)",
  TRUE_FALSE_NOT_GIVEN: "True / False / Not Given",
  YES_NO_NOT_GIVEN: "Yes / No / Not Given",
  MATCHING_HEADINGS: "Nối tiêu đề (Matching Headings)",
  MATCHING_INFORMATION: "Nối thông tin đoạn văn",
  MATCHING_FEATURES: "Nối đặc điểm / Nhân vật",
  MATCHING_SENTENCE_ENDINGS: "Hoàn thành vế câu (Sentence Endings)",
  SENTENCE_COMPLETION: "Điền từ hoàn thành câu",
  SUMMARY_COMPLETION: "Điền từ tóm tắt (Summary)",
  NOTE_COMPLETION: "Hoàn thành ghi chú (Note)",
  TABLE_COMPLETION: "Hoàn thành bảng (Table)",
  FLOW_CHART_COMPLETION: "Hoàn thành lưu đồ (Flow-chart)",
  DIAGRAM_LABEL_COMPLETION: "Điền nhãn sơ đồ (Diagram)",
  SHORT_ANSWER: "Trả lời ngắn (Short Answer)",
};

export const EXAM_QUESTION_TYPE_SHORT_LABELS: Record<ExamQuestionType, string> = {
  MULTIPLE_CHOICE_SINGLE: "Multiple Choice",
  MULTIPLE_CHOICE_MULTIPLE: "Multiple Choice (Multiple)",
  TRUE_FALSE_NOT_GIVEN: "True / False / Not Given",
  YES_NO_NOT_GIVEN: "Yes / No / Not Given",
  MATCHING_HEADINGS: "Matching Headings",
  MATCHING_INFORMATION: "Matching Information",
  MATCHING_FEATURES: "Matching Features",
  MATCHING_SENTENCE_ENDINGS: "Sentence Endings",
  SENTENCE_COMPLETION: "Sentence Completion",
  SUMMARY_COMPLETION: "Summary Completion",
  NOTE_COMPLETION: "Note Completion",
  TABLE_COMPLETION: "Table Completion",
  FLOW_CHART_COMPLETION: "Flow-chart Completion",
  DIAGRAM_LABEL_COMPLETION: "Diagram Labelling",
  SHORT_ANSWER: "Short Answer",
};

export const COMPLETION_QUESTION_TYPES: ReadonlySet<ExamQuestionType> = new Set([
  "SENTENCE_COMPLETION",
  "SUMMARY_COMPLETION",
  "NOTE_COMPLETION",
  "TABLE_COMPLETION",
  "FLOW_CHART_COMPLETION",
  "DIAGRAM_LABEL_COMPLETION",
  "SHORT_ANSWER",
]);

export const MATCHING_QUESTION_TYPES: ReadonlySet<ExamQuestionType> = new Set([
  "MATCHING_HEADINGS",
  "MATCHING_INFORMATION",
  "MATCHING_FEATURES",
  "MATCHING_SENTENCE_ENDINGS",
]);

export function isAnsweredValue(val: ExamAnswerValue | undefined | null): boolean {
  if (val === undefined || val === null) return false;
  if (Array.isArray(val)) {
    return val.some((item) => item.trim().length > 0);
  }
  return val.trim().length > 0;
}

export function serializeAttemptAnswers(
  raw: Record<string, ExamAnswerValue | undefined>,
  dirtyQuestionIds?: Iterable<string>,
): Record<string, ExamAnswerValue> {
  const dirtySet = dirtyQuestionIds ? new Set(dirtyQuestionIds) : null;
  const out: Record<string, ExamAnswerValue> = {};
  for (const [questionId, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    const isExplicitlyDirty = dirtySet?.has(questionId) ?? false;
    if (Array.isArray(value)) {
      const cleaned = [...new Set(value.map((v) => v.trim()).filter(Boolean))];
      if (cleaned.length > 0 || isExplicitlyDirty) {
        out[questionId] = cleaned;
      }
    } else {
      const trimmed = value.trim();
      if (trimmed.length > 0 || isExplicitlyDirty) {
        out[questionId] = trimmed;
      }
    }
  }
  return out;
}

export function countAnsweredQuestions(
  raw: Record<string, ExamAnswerValue | undefined>,
): number {
  return Object.values(raw).filter((val) => isAnsweredValue(val)).length;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function formatExamDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatReviewChoiceDisplay(
  rawValue: ExamAnswerValue | null | undefined,
  options?: ExamQuestionOption[],
  emptyLabel = "(bỏ trống)",
): string {
  const formatSingle = (val: string): string => {
    const trimmed = val.trim();
    if (!trimmed) return "";
    const normalized = trimmed === "NOT_GIVEN" ? "NOT GIVEN" : trimmed;
    if (options && options.length > 0) {
      const matched = options.find(
        (opt) => opt.key.trim().toLowerCase() === normalized.toLowerCase(),
      );
      if (matched) {
        const cleanText = matched.text.trim();
        if (cleanText.startsWith("Paragraph ")) {
          return cleanText;
        }
        return `${matched.key.trim()}  ${cleanText}`;
      }
    }
    return normalized;
  };

  if (rawValue === null || rawValue === undefined) {
    return emptyLabel;
  }
  if (Array.isArray(rawValue)) {
    const formattedItems = rawValue.map((v) => formatSingle(String(v))).filter(Boolean);
    return formattedItems.length > 0 ? formattedItems.join(", ") : emptyLabel;
  }
  const single = formatSingle(String(rawValue));
  return single || emptyLabel;
}

export type ParsedTranscriptChunk =
  | { type: "text"; text: string }
  | { type: "answer"; questionNumber: number; text: string };

export interface ParsedTranscriptSegment {
  index: number;
  timestampSeconds: number | null;
  timestampLabel: string | null;
  chunks: ParsedTranscriptChunk[];
}

export function parseListeningTranscriptSegments(
  transcript: string | undefined | null,
): ParsedTranscriptSegment[] {
  if (!transcript) return [];
  const cleaned = transcript
    .replace(/^\s*\[teacher\s+only\s+transcript\]\s*/i, "")
    .trim();
  if (!cleaned) return [];

  const lines = cleaned
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines.map((line, index) => {
    let timestampSeconds: number | null = null;
    let timestampLabel: string | null = null;
    let body = line;

    const tsMatch = /^\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s*(.*)$/.exec(line);
    if (tsMatch) {
      if (tsMatch[3] !== undefined) {
        const hours = Number(tsMatch[1]);
        const mins = Number(tsMatch[2]);
        const secs = Number(tsMatch[3]);
        timestampSeconds = hours * 3600 + mins * 60 + secs;
        timestampLabel = `${String(hours * 60 + mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
      } else {
        const mins = Number(tsMatch[1]);
        const secs = Number(tsMatch[2]);
        timestampSeconds = mins * 60 + secs;
        timestampLabel = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
      }
      body = tsMatch[4] ?? "";
    }

    const chunks: ParsedTranscriptChunk[] = [];
    const tagRegex = /\[Q(\d+)\]([\s\S]*?)\[\/Q\1\]/gi;
    let cursor = 0;
    let match: RegExpExecArray | null;

    while ((match = tagRegex.exec(body)) !== null) {
      if (match.index > cursor) {
        chunks.push({ type: "text", text: body.slice(cursor, match.index) });
      }
      chunks.push({
        type: "answer",
        questionNumber: Number(match[1]),
        text: match[2] ?? "",
      });
      cursor = match.index + match[0].length;
    }

    if (cursor < body.length) {
      chunks.push({ type: "text", text: body.slice(cursor) });
    }
    if (chunks.length === 0) {
      chunks.push({ type: "text", text: body });
    }

    return {
      index,
      timestampSeconds,
      timestampLabel,
      chunks,
    };
  });
}

