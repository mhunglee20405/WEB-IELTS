"use client";

import { useEffect, useMemo } from "react";
import { X } from "lucide-react";
import { ListeningExamView } from "@/components/exam/listening-exam-view";
import { Badge, Button, ModalDialog } from "@/components/ui";
import type { ExamAnswerValue, ExamPartPublic } from "@/lib/api/types";
import { MATCHING_QUESTION_TYPES } from "@/lib/exam/question-meta";
import { parseOptionsFromText, type DraftPart } from "../exam-builder-types";

export interface ListeningPreviewModalProps {
  open: boolean;
  testTitle: string;
  parts: DraftPart[];
  previewAudioUrl: Record<number, string>;
  previewPartId: string;
  onSelectPreviewPartId: (partId: string) => void;
  previewAnswers: Record<string, ExamAnswerValue | undefined>;
  onAnswerChange: (questionId: string, value: ExamAnswerValue) => void;
  onClose: () => void;
}

export function buildListeningPreviewParts(
  parts: DraftPart[],
  previewAudioUrl: Record<number, string>,
): ExamPartPublic[] {
  let qCursor = 1;
  return parts.map((p, pIdx) => {
    const partId = `preview-part-${pIdx}`;
    const pStart = qCursor;
    const groups = p.groups.map((g, gIdx) => {
      const gStart = qCursor;
      const gId = `preview-grp-${pIdx}-${gIdx}`;
      const questions = g.questions.map((q) => {
        const qNum = qCursor++;
        return {
          id: `preview-q-${qNum}`,
          groupId: gId,
          questionNumber: qNum,
          prompt: q.prompt.trim() || `Câu ${qNum}`,
          questionType: q.questionType,
          maxWords: q.maxWords,
          maxSelections: q.maxSelections,
          options:
            q.optionsText.trim().length > 0
              ? parseOptionsFromText(q.optionsText)
              : undefined,
        };
      });
      const gEnd = questions.length > 0 ? qCursor - 1 : gStart;
      return {
        id: gId,
        partId,
        groupNumber: gIdx + 1,
        title: g.title || undefined,
        instructionHtml: g.instructionHtml || "<p>Complete the questions below.</p>",
        summaryTemplateHtml: g.summaryTemplateHtml || undefined,
        diagramImageUrl: g.diagramImageUrl || undefined,
        questionType: g.questionType,
        questionNumberStart: gStart,
        questionNumberEnd: gEnd,
        sharedOptions: MATCHING_QUESTION_TYPES.has(g.questionType)
          ? parseOptionsFromText(g.sharedOptionsText)
          : undefined,
        maxWords: g.maxWords,
        maxSelections: g.maxSelections,
        questions,
      };
    });
    const pEnd = qCursor > pStart ? qCursor - 1 : pStart;
    const playbackUrl = previewAudioUrl[pIdx] || p.audioPlaybackUrl;
    return {
      id: partId,
      partNumber: pIdx + 1,
      partType: "SECTION",
      title: p.title || `Recording ${pIdx + 1}`,
      instructions: p.instructions || undefined,
      audioAsset:
        p.audioAssetId.trim() || playbackUrl
          ? {
              assetId: p.audioAssetId.trim() || `preview-audio-${pIdx + 1}`,
              playbackUrl: playbackUrl || undefined,
              durationSeconds: p.durationMinutes * 60,
              allowPause: p.audioAllowPause,
              allowSeek: p.audioAllowSeek,
              maxPlayCount: p.audioMaxPlayCount.trim()
                ? Number(p.audioMaxPlayCount)
                : null,
            }
          : undefined,
      durationSeconds: p.durationMinutes * 60,
      questionCount: pEnd - pStart + (groups.some((g) => g.questions.length > 0) ? 1 : 0),
      questionNumberRange: { start: pStart, end: pEnd },
      questionGroups: groups,
    };
  });
}

export function ListeningPreviewModal({
  open,
  testTitle,
  parts,
  previewAudioUrl,
  previewPartId,
  onSelectPreviewPartId,
  previewAnswers,
  onAnswerChange,
  onClose,
}: ListeningPreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const mainEl = document.getElementById("main-content");
    if (!mainEl) return;
    const prevOverflow = mainEl.style.overflowY;
    mainEl.style.overflowY = "hidden";
    return () => {
      mainEl.style.overflowY = prevOverflow;
    };
  }, [open]);

  const previewStudentParts = useMemo(
    () => buildListeningPreviewParts(parts, previewAudioUrl),
    [parts, previewAudioUrl],
  );

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Xem trước giao diện làm bài IELTS Listening"
      size="fullscreen"
      hideHeader
      data-testid="listening-student-preview-modal"
    >
      <div className="flex h-dvh max-h-dvh w-screen flex-col overflow-hidden bg-slate-100">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 py-3 shadow-xs">
          <div className="flex items-center gap-3">
            <Badge variant="info">Chế độ Xem trước (Student View)</Badge>
            <h3 className="text-sm font-bold text-slate-900">
              {testTitle.trim() || "Đề thi IELTS Listening"}
            </h3>
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={onClose}>
            <X className="h-4 w-4" />
            Đóng xem trước
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-100 py-2 sm:py-3">
          <ListeningExamView
            parts={previewStudentParts}
            activePartId={previewPartId}
            onSelectPart={onSelectPreviewPartId}
            answers={previewAnswers}
            flaggedIds={new Set()}
            activeQuestionId={null}
            onAnswerChange={onAnswerChange}
          />
        </div>
      </div>
    </ModalDialog>
  );
}
