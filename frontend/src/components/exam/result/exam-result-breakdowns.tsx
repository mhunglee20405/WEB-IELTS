"use client";

import { Lock } from "lucide-react";
import type {
  ExamQuestionCellStatus,
  ExamQuestionReviewItem,
  ExamQuestionType,
  ExamResultQuestionCell,
  ExamResultResponse,
} from "@/lib/api/types";
import {
  EXAM_QUESTION_TYPE_SHORT_LABELS,
  isAnsweredValue,
} from "@/lib/exam/question-meta";
import { cn } from "@/lib/utils/cn";

export interface ExamResultBreakdownsProps {
  result: ExamResultResponse;
  reviewItems?: ExamQuestionReviewItem[];
  onSelectQuestion?: (questionNumber: number, partId?: string) => void;
}

const CHAMFER_16 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-16px),calc(100%-16px)_100%,0_100%)]";
const CHAMFER_6 =
  "[clip-path:polygon(0_0,100%_0,100%_calc(100%-6px),calc(100%-6px)_100%,0_100%)]";

function resolveItemNumber(item: ExamQuestionReviewItem, fallback: number): number {
  const legacyNumber = (item as { number?: number }).number;
  return item.questionNumber ?? legacyNumber ?? fallback;
}

function deriveCells(
  result: ExamResultResponse,
  reviewItems: ExamQuestionReviewItem[],
): ExamResultQuestionCell[] {
  if (result.questionCells && result.questionCells.length > 0) {
    return result.questionCells;
  }
  if (reviewItems.length > 0) {
    return reviewItems.map((item, idx) => {
      const qNo = resolveItemNumber(item, idx + 1);
      const status: ExamQuestionCellStatus = item.isCorrect
        ? "correct"
        : isAnsweredValue(item.studentAnswer)
          ? "wrong"
          : "blank";
      return {
        questionId: item.questionId,
        questionNumber: qNo,
        partId: item.partId ?? result.partId ?? "part-1",
        partNumber: item.partNumber ?? 1,
        questionType: item.questionType ?? "MULTIPLE_CHOICE_SINGLE",
        status,
      };
    });
  }
  if (result.partBreakdown.length > 0) {
    const fallbackCells: ExamResultQuestionCell[] = [];
    let runningQuestion = 1;
    for (const part of result.partBreakdown) {
      const start = part.questionNumberRange?.start ?? runningQuestion;
      for (let i = 0; i < part.totalCount; i++) {
        const qNo = start + i;
        fallbackCells.push({
          questionId: String(qNo),
          questionNumber: qNo,
          partId: part.partId,
          partNumber: part.partNumber,
          questionType: "MULTIPLE_CHOICE_SINGLE",
          status: i < part.correctCount ? "correct" : "wrong",
        });
      }
      runningQuestion = start + part.totalCount;
    }
    return fallbackCells;
  }
  return [];
}

function deriveTypeRows(
  result: ExamResultResponse,
  cells: ExamResultQuestionCell[],
): Array<{ name: string; correctCount: number; totalCount: number; percent: number }> {
  if (result.questionTypeBreakdown && result.questionTypeBreakdown.length > 0) {
    return result.questionTypeBreakdown.map((t) => {
      const shortName =
        EXAM_QUESTION_TYPE_SHORT_LABELS[t.questionType] ?? t.label ?? t.questionType;
      const percent =
        t.totalCount > 0 ? Math.round((t.correctCount / t.totalCount) * 100) : 0;
      return {
        name: shortName,
        correctCount: t.correctCount,
        totalCount: t.totalCount,
        percent,
      };
    });
  }

  if (cells.length === 0) return [];
  const map = new Map<ExamQuestionType, { correctCount: number; totalCount: number }>();
  for (const c of cells) {
    const entry = map.get(c.questionType) ?? { correctCount: 0, totalCount: 0 };
    entry.totalCount += 1;
    if (c.status === "correct") entry.correctCount += 1;
    map.set(c.questionType, entry);
  }
  return Array.from(map.entries()).map(([qType, stats]) => ({
    name: EXAM_QUESTION_TYPE_SHORT_LABELS[qType] ?? qType,
    correctCount: stats.correctCount,
    totalCount: stats.totalCount,
    percent:
      stats.totalCount > 0 ? Math.round((stats.correctCount / stats.totalCount) * 100) : 0,
  }));
}

function cellAppearance(status: ExamQuestionCellStatus): string {
  if (status === "correct") {
    return "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]";
  }
  if (status === "blank") {
    return "bg-[#E2E0E8] text-[#47454F] dark:bg-[#2B2936] dark:text-[#C9C7D1]";
  }
  return "bg-white text-black shadow-[inset_0_0_0_1px_#000000] dark:bg-[#17161C] dark:text-white dark:shadow-[inset_0_0_0_1px_#FFFFFF]";
}

function statusAriaWord(status: ExamQuestionCellStatus): string {
  if (status === "correct") return "đúng";
  if (status === "blank") return "bỏ trống";
  return "sai";
}

export function ExamResultBreakdowns({
  result,
  reviewItems = [],
  onSelectQuestion,
}: ExamResultBreakdownsProps) {
  const cells = deriveCells(result, reviewItems);
  const typeRows = deriveTypeRows(result, cells);

  const isListening = result.skill === "LISTENING";
  const partSectionHeading = isListening ? "Theo từng section" : "Theo từng passage";
  const partUnitPrefix = isListening
    ? "Section"
    : result.skill === "READING"
      ? "Passage"
      : "Phần";

  // Group cells by part and omit 0-question parts when non-empty parts exist
  const partGroups = (() => {
    if (result.partBreakdown.length > 0) {
      const knownPartIds = new Set(result.partBreakdown.map((p) => p.partId));
      let runningStart = 1;
      const mapped: Array<{
        key: string;
        label: string;
        fullTitle: string;
        rangeText: string;
        correctCount: number;
        totalCount: number;
        percentage: number;
        cells: ExamResultQuestionCell[];
      }> = [];
      for (const part of result.partBreakdown) {
        const partCells = cells.filter((c) =>
          c.partId && knownPartIds.has(c.partId)
            ? c.partId === part.partId
            : c.partNumber === part.partNumber,
        );
        const start =
          part.questionNumberRange?.start ??
          partCells[0]?.questionNumber ??
          runningStart;
        const end =
          part.questionNumberRange?.end ??
          partCells[partCells.length - 1]?.questionNumber ??
          start + Math.max(0, part.totalCount - 1);
        runningStart = end + 1;
        mapped.push({
          key: part.partId,
          label:
            part.title.length <= 22
              ? part.title
              : `${partUnitPrefix} ${part.partNumber}`,
          fullTitle: part.title,
          rangeText: start === end ? `${start}` : `${start}–${end}`,
          correctCount: part.correctCount,
          totalCount: part.totalCount,
          percentage: part.percentage,
          cells: partCells,
        });
      }
      const nonEmpty = mapped.filter((g) => g.totalCount > 0 || g.cells.length > 0);
      return nonEmpty.length > 0 ? nonEmpty : mapped;
    }

    if (cells.length === 0) return [];
    const firstNo = cells[0]?.questionNumber ?? 1;
    const lastNo = cells[cells.length - 1]?.questionNumber ?? cells.length;
    return [
      {
        key: "part-default",
        label: `${partUnitPrefix} 1`,
        fullTitle: `${partUnitPrefix} 1`,
        rangeText: firstNo === lastNo ? `${firstNo}` : `${firstNo}–${lastNo}`,
        correctCount: cells.filter((c) => c.status === "correct").length,
        totalCount: cells.length,
        percentage: result.scorePercent,
        cells,
      },
    ];
  })();

  const showPartSectionCard = partGroups.length > 1;

  const nOk = cells.filter((c) => c.status === "correct").length;
  const nBlank = cells.filter((c) => c.status === "blank").length;
  const nWrong = Math.max(0, cells.length - nOk - nBlank);
  const threshold = result.passThresholdPercent ?? 70;

  return (
    <div className="space-y-6">
      {/* Row 1: By Question Type & By Passage/Section (3 : 2 Split) */}
      {(typeRows.length > 0 || showPartSectionCard) && (
        <div className="flex flex-wrap items-stretch gap-6">
          {typeRows.length > 0 && (
            <section
              aria-label="Phân tích theo dạng câu hỏi"
              className={cn(
                "flex flex-[3_1_460px] flex-col gap-4 bg-white p-6 text-black dark:border dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
                CHAMFER_16,
              )}
            >
              <h2 className="m-0 text-[20px] leading-[28px] font-semibold tracking-[-0.025em]">
                Theo dạng câu hỏi
              </h2>
              <div className="flex flex-col gap-3.5">
                {typeRows.map((row) => (
                  <div
                    key={row.name}
                    className="flex items-center gap-4 text-sm tabular-nums"
                  >
                    <span className="w-[170px] shrink-0 truncate font-medium sm:w-[196px]">
                      {row.name}
                    </span>
                    <div className="h-2.5 flex-1 bg-[#E2E0E8] dark:bg-[#2B2936]">
                      <div
                        style={{ width: `${Math.min(100, Math.max(0, row.percent))}%` }}
                        className="h-full bg-black dark:bg-white"
                      />
                    </div>
                    <strong className="w-11 shrink-0 text-right font-semibold">
                      {row.correctCount}/{row.totalCount}
                    </strong>
                  </div>
                ))}
              </div>
            </section>
          )}

          {showPartSectionCard && (
            <section
              aria-label={partSectionHeading}
              className={cn(
                "flex flex-[2_1_340px] flex-col gap-4 bg-white p-6 text-black dark:border dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
                CHAMFER_16,
              )}
            >
              <h2 className="m-0 text-[20px] leading-[28px] font-semibold tracking-[-0.025em]">
                {partSectionHeading}
              </h2>
              <div className="flex flex-col gap-3.5">
                {partGroups.map((part) => (
                  <div
                    key={part.key}
                    className="flex items-center gap-4 text-sm tabular-nums"
                  >
                    <div className="w-[116px] shrink-0">
                      <div className="truncate font-semibold" title={part.fullTitle}>
                        {part.label}
                      </div>
                      <div className="text-xs text-[#66636F] dark:text-[#A5A2B2]">
                        Câu {part.rangeText}
                      </div>
                    </div>
                    <div className="h-2.5 flex-1 bg-[#E2E0E8] dark:bg-[#2B2936]">
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(0, part.percentage))}%`,
                        }}
                        className="h-full bg-black dark:bg-white"
                      />
                    </div>
                    <strong className="w-11 shrink-0 text-right font-semibold">
                      {part.correctCount}/{part.totalCount}
                    </strong>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Row 2: Per-Question 40x40 Matrix ("Từng câu") */}
      {cells.length > 0 && (
        <section
          aria-label="Ma trận kết quả từng câu"
          className={cn(
            "flex flex-col gap-2 bg-white p-6 text-black dark:border dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
            CHAMFER_16,
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="m-0 text-[20px] leading-[28px] font-semibold tracking-[-0.025em]">
              Từng câu
            </h2>
            <div className="flex flex-wrap gap-2">
              <span
                className={cn(
                  "bg-[#ECE9FD] px-2.5 py-1 text-[13px] font-medium text-[#3A22C4] tabular-nums dark:bg-[#5538EE]/25 dark:text-[#A998FF]",
                  CHAMFER_6,
                )}
              >
                ✓ Đúng {nOk}
              </span>
              <span
                className={cn(
                  "bg-white px-2.5 py-1 text-[13px] font-medium text-black tabular-nums shadow-[inset_0_0_0_1px_#000000] dark:bg-[#17161C] dark:text-white dark:shadow-[inset_0_0_0_1px_#FFFFFF]",
                  CHAMFER_6,
                )}
              >
                ✕ Sai {nWrong}
              </span>
              {nBlank > 0 && (
                <span
                  className={cn(
                    "bg-[#E2E0E8] px-2.5 py-1 text-[13px] font-medium text-[#47454F] tabular-nums dark:bg-[#2B2936] dark:text-[#C9C7D1]",
                    CHAMFER_6,
                  )}
                >
                  – Bỏ trống {nBlank}
                </span>
              )}
            </div>
          </div>

          <p className="pb-2 text-sm leading-[22px] text-[#47454F] dark:text-[#C9C7D1]">
            {result.answerReviewAvailable
              ? "Bấm vào một câu để xem đáp án và lời giải thích chi tiết."
              : `Đáp án từng câu sẽ mở khi bạn đạt ≥ ${threshold}%.`}
          </p>

          {partGroups.map((group) => (
            <div
              key={group.key}
              className="flex flex-wrap items-center gap-6 border-t border-[#E2E0E8] py-4 dark:border-[#2B2936]"
            >
              <div className="w-[120px] shrink-0">
                <div className="truncate text-[15px] font-semibold" title={group.fullTitle}>
                  {group.label}
                </div>
                <div className="mt-1 text-xs text-[#66636F] tabular-nums dark:text-[#A5A2B2]">
                  Câu {group.rangeText}
                </div>
              </div>

              <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                {group.cells.map((cell) => {
                  const ariaLabel = `Câu ${cell.questionNumber} ${statusAriaWord(cell.status)}`;
                  const baseCellClass = cn(
                    "flex h-10 w-10 items-center justify-center text-sm font-semibold tabular-nums no-underline transition-transform",
                    CHAMFER_6,
                    cellAppearance(cell.status),
                  );

                  if (result.answerReviewAvailable) {
                    return (
                      <a
                        key={cell.questionId}
                        href={`#q-${cell.questionNumber}`}
                        aria-label={ariaLabel}
                        onClick={() =>
                          onSelectQuestion?.(cell.questionNumber, cell.partId)
                        }
                        className={cn(
                          baseCellClass,
                          "hover:outline-2 hover:outline-offset-1 hover:outline-black dark:hover:outline-white",
                        )}
                      >
                        {cell.questionNumber}
                      </a>
                    );
                  }

                  return (
                    <span
                      key={cell.questionId}
                      aria-label={ariaLabel}
                      className={baseCellClass}
                    >
                      {cell.questionNumber}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}

          {!result.answerReviewAvailable && (
            <div
              data-testid="answer-review-locked-box"
              className="mt-2 flex items-start gap-3 border border-dashed border-[#C9C7D1] bg-[#F5F5F5] px-4 py-3.5 text-sm dark:border-[#3E3B4D] dark:bg-[#22202B]"
            >
              <Lock
                className="mt-0.5 h-4 w-4 shrink-0 text-[#3A22C4] dark:text-[#A998FF]"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold text-black dark:text-white">
                  Đáp án và giải thích chi tiết đang được khóa
                </p>
                <p className="mt-0.5 text-xs text-[#47454F] dark:text-[#C9C7D1]">
                  {result.answerReviewLockedReason ??
                    `Bạn cần đạt tối thiểu ${threshold}% để mở khóa đáp án đúng, transcript và lời giải từng câu.`}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {cells.length === 0 && !result.answerReviewAvailable && (
        <section
          data-testid="answer-review-locked-box"
          className={cn(
            "flex items-start gap-3 bg-white p-6 text-sm text-black dark:border dark:border-[#2B2936] dark:bg-[#17161C] dark:text-white",
            CHAMFER_16,
          )}
        >
          <Lock
            className="mt-0.5 h-4 w-4 shrink-0 text-[#3A22C4] dark:text-[#A998FF]"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">Đáp án và giải thích chi tiết đang được khóa</p>
            <p className="mt-0.5 text-xs text-[#47454F] dark:text-[#C9C7D1]">
              {result.answerReviewLockedReason ??
                `Bạn cần đạt tối thiểu ${threshold}% để mở khóa đáp án đúng và giải thích từng câu.`}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
