"use client";

import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Plus } from "lucide-react";
import { Button, Card } from "@/components/ui";
import type { ExamAnswerValue } from "@/lib/api/types";
import { generateBlankUid } from "@/lib/exam/listening-template";
import {
  computeGroupStartNumbers,
  createEmptyDraftPart,
  createEmptyQuestion,
  syncListeningPartsBlanks,
  type DraftGroup,
  type DraftPart,
} from "./exam-builder-types";
import { ListeningGroupCard } from "./listening-builder/listening-group-card";
import { ListeningPreviewModal } from "./listening-builder/listening-preview-modal";
import {
  ListeningRecordingAudioPanel,
  ListeningRecordingTabsCard,
} from "./listening-builder/listening-recording-panel";

export interface ListeningTestBuilderProps {
  testTitle: string;
  parts: DraftPart[];
  setParts: Dispatch<SetStateAction<DraftPart[]>>;
  isPublishedLocked: boolean;
  uploadPercent: Record<number, number>;
  previewAudioUrl: Record<number, string>;
  onAudioFileChange: (partIdx: number, file: File | undefined) => void;
  onSetPreviewAudioUrl: (partIdx: number, url: string) => void;
  onError: (msg: string) => void;
  markDirty: () => void;
  onDurationChange?: (index: number, minutes: number) => void;
  savedPreviewHref?: string;
}

export function ListeningTestBuilder({
  testTitle,
  parts,
  setParts,
  isPublishedLocked,
  uploadPercent,
  previewAudioUrl,
  onAudioFileChange,
  onSetPreviewAudioUrl,
  onError,
  markDirty,
  onDurationChange,
}: ListeningTestBuilderProps) {
  const [activePartIdx, setActivePartIdx] = useState(0);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewPartId, setPreviewPartId] = useState("preview-part-0");
  const [previewAnswers, setPreviewAnswers] = useState<
    Record<string, ExamAnswerValue | undefined>
  >({});
  const [expandedExplanations, setExpandedExplanations] = useState<Set<string>>(
    () => new Set(),
  );

  const safePartIdx = Math.min(activePartIdx, Math.max(0, parts.length - 1));
  const activePart = parts[safePartIdx];

  const groupStartNumbers = useMemo(() => computeGroupStartNumbers(parts), [parts]);

  const applyPartsUpdate = (updater: (prev: DraftPart[]) => DraftPart[]) => {
    setParts((prev) => syncListeningPartsBlanks(updater(prev)));
    markDirty();
  };

  const totalQuestions = useMemo(
    () =>
      parts.reduce(
        (acc, p) => acc + p.groups.reduce((s, g) => s + g.questions.length, 0),
        0,
      ),
    [parts],
  );

  if (!activePart) return null;

  const updateGroup = (
    partIndex: number,
    groupIndex: number,
    updater: (g: DraftGroup) => DraftGroup,
  ) => {
    applyPartsUpdate((prev) =>
      prev.map((p, pi) =>
        pi === partIndex
          ? {
              ...p,
              groups: p.groups.map((g, gi) => (gi === groupIndex ? updater(g) : g)),
            }
          : p,
      ),
    );
  };

  const moveGroup = (partIndex: number, groupIndex: number, delta: -1 | 1) => {
    applyPartsUpdate((prev) =>
      prev.map((p, pi) => {
        if (pi !== partIndex) return p;
        const nextIdx = groupIndex + delta;
        if (nextIdx < 0 || nextIdx >= p.groups.length) return p;
        const copy = [...p.groups];
        const [moved] = copy.splice(groupIndex, 1);
        copy.splice(nextIdx, 0, moved!);
        return { ...p, groups: copy };
      }),
    );
  };

  return (
    <div className="space-y-5">
      <ListeningRecordingTabsCard
        parts={parts}
        safePartIdx={safePartIdx}
        totalQuestions={totalQuestions}
        groupStartNumbers={groupStartNumbers}
        previewAudioUrl={previewAudioUrl}
        isPublishedLocked={isPublishedLocked}
        onSelectPartIdx={setActivePartIdx}
        onAddRecording={() => {
          const nextIdx = parts.length;
          applyPartsUpdate((prev) => [
            ...prev,
            createEmptyDraftPart("LISTENING", prev.length),
          ]);
          setActivePartIdx(nextIdx);
        }}
        onOpenPreview={() => {
          setPreviewPartId(`preview-part-${safePartIdx}`);
          setPreviewModalOpen(true);
        }}
      />

      <Card className="space-y-6 border-slate-300">
        <ListeningRecordingAudioPanel
          activePart={activePart}
          safePartIdx={safePartIdx}
          partsCount={parts.length}
          isPublishedLocked={isPublishedLocked}
          uploadPercent={uploadPercent[safePartIdx]}
          previewAudioSrc={previewAudioUrl[safePartIdx]}
          onDurationChange={onDurationChange ? (minutes) => onDurationChange(safePartIdx, minutes) : undefined}
          onUpdatePart={(updater) => {
            applyPartsUpdate((prev) =>
              prev.map((item, i) => (i === safePartIdx ? updater(item) : item)),
            );
          }}
          onDeletePart={() => {
            applyPartsUpdate((prev) => prev.filter((_, i) => i !== safePartIdx));
            setActivePartIdx(Math.max(0, safePartIdx - 1));
          }}
          onAudioFileChange={(file) => onAudioFileChange(safePartIdx, file)}
          onSetPreviewAudioUrl={(url) => onSetPreviewAudioUrl(safePartIdx, url)}
          onError={onError}
        />

        {/* Question Groups Stacked Vertically inside Active Recording */}
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900">
              Nhóm câu hỏi trong Recording {safePartIdx + 1} ({activePart.groups.length})
            </h4>
            {!isPublishedLocked && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const uid = generateBlankUid();
                  const nextNum =
                    (groupStartNumbers[safePartIdx]?.[0] ?? 1) +
                    activePart.groups.reduce((s, g) => s + g.questions.length, 0);
                  applyPartsUpdate((prev) =>
                    prev.map((p, i) =>
                      i === safePartIdx
                        ? {
                            ...p,
                            groups: [
                              ...p.groups,
                              {
                                title: `Nhóm câu ${p.groups.length + 1}`,
                                instructionHtml:
                                  "<p>Complete the notes below. Write ONE WORD ONLY for each answer.</p>",
                                summaryTemplateHtml: `<p>Item note: <span class="ielts-blank blank-uid-${uid}">(${nextNum})_____</span></p>`,
                                questionType: "NOTE_COMPLETION",
                                sharedOptionsText: "",
                                maxWords: 1,
                                maxSelections: 2,
                                questions: [
                                  {
                                    ...createEmptyQuestion("NOTE_COMPLETION"),
                                    blankUid: uid,
                                    maxWords: 1,
                                  },
                                ],
                              },
                            ],
                          }
                        : p,
                    ),
                  );
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm nhóm câu hỏi
              </Button>
            )}
          </div>

          {activePart.groups.map((group, groupIdx) => (
            <ListeningGroupCard
              key={groupIdx}
              group={group}
              partIdx={safePartIdx}
              groupIdx={groupIdx}
              groupsCount={activePart.groups.length}
              startNumber={groupStartNumbers[safePartIdx]?.[groupIdx] ?? 1}
              isPublishedLocked={isPublishedLocked}
              expandedExplanations={expandedExplanations}
              onToggleExplanation={(expKey) =>
                setExpandedExplanations((prev) => {
                  const next = new Set(prev);
                  if (next.has(expKey)) next.delete(expKey);
                  else next.add(expKey);
                  return next;
                })
              }
              onUpdateGroup={(updater) => updateGroup(safePartIdx, groupIdx, updater)}
              onMoveGroup={(delta) => moveGroup(safePartIdx, groupIdx, delta)}
              onDeleteGroup={() => {
                applyPartsUpdate((prev) =>
                  prev.map((p, pi) =>
                    pi === safePartIdx
                      ? {
                          ...p,
                          groups: p.groups.filter((_, gi) => gi !== groupIdx),
                        }
                      : p,
                  ),
                );
              }}
            />
          ))}
        </div>
      </Card>

      <ListeningPreviewModal
        open={previewModalOpen}
        testTitle={testTitle}
        parts={parts}
        previewAudioUrl={previewAudioUrl}
        previewPartId={previewPartId}
        onSelectPreviewPartId={setPreviewPartId}
        previewAnswers={previewAnswers}
        onAnswerChange={(qId, val) =>
          setPreviewAnswers((prev) => ({ ...prev, [qId]: val }))
        }
        onClose={() => setPreviewModalOpen(false)}
      />
    </div>
  );
}
