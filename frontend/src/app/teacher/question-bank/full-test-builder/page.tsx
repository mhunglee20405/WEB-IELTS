"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Layers,
  Plus,
  Trash2,
} from "lucide-react";
import { Badge, Button, buttonVariants, Card, PageHeader, QueryState, Tabs } from "@/components/ui";
import { teacherExamTestsApi, vocabularyApi } from "@/lib/api/endpoints";
import { extractApiErrorDetails, getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys } from "@/lib/api/query-keys";
import { normalizeGroupBlanks } from "@/lib/exam/listening-template";
import type {
  ExamPartAuthoring,
  ExamSkill,
  UpsertExamPartInput,
} from "@/lib/api/types";

interface SelectedAssemblyPart {
  sourceTestId: string;
  sourceTestTitle: string;
  part: ExamPartAuthoring;
}

export default function TeacherFullTestBuilderPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [skill, setSkill] = useState<ExamSkill>("READING");
  const [title, setTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [selectedParts, setSelectedParts] = useState<SelectedAssemblyPart[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string[]>([]);

  const listQuery = useQuery({
    queryKey: examKeys.teacherBankList(skill, undefined, undefined),
    queryFn: () => teacherExamTestsApi.list({ skill, limit: 50 }),
  });

  const summaryTests = listQuery.data?.items ?? [];

  const detailQueries = useQueries({
    queries: summaryTests.map((t) => ({
      queryKey: examKeys.teacherTestDetail(t.id),
      queryFn: () => teacherExamTestsApi.getById(t.id),
      staleTime: 60_000,
    })),
  });

  const availablePool: SelectedAssemblyPart[] = [];
  detailQueries.forEach((dq) => {
    if (!dq.data) return;
    dq.data.parts.forEach((part) => {
      availablePool.push({
        sourceTestId: dq.data.id,
        sourceTestTitle: dq.data.title,
        part,
      });
    });
  });

  const totalQuestions = selectedParts.reduce(
    (sum, item) => sum + item.part.questionCount,
    0,
  );

  const assembleMutation = useMutation({
    mutationFn: async (alsoPublish: boolean) => {
      if (title.trim().length < 3) {
        throw new Error("Vui lòng nhập tiêu đề Full Test tối thiểu 3 ký tự.");
      }
      if (selectedParts.length === 0) {
        throw new Error("Hãy chọn ít nhất 1 Passage hoặc Section để ghép Full Test.");
      }
      if (skill === "LISTENING") {
        const missingAudio = selectedParts.find((p) => !p.part.audioAsset?.assetId);
        if (missingAudio) {
          throw new Error(
            `Section "${missingAudio.part.title}" chưa có tệp âm thanh hoàn chỉnh.`,
          );
        }
      }

      const created = await teacherExamTestsApi.create({
        title: title.trim(),
        subtitle: `Full Test gồm ${selectedParts.length} ${skill === "READING" ? "Passages" : "Sections"} · ${totalQuestions} câu hỏi`,
        skill,
        totalDurationSeconds: durationMinutes * 60,
        allowedModes: ["PART", "FULL"],
      });

      let runningNumber = 1;
      for (let idx = 0; idx < selectedParts.length; idx++) {
        const entry = selectedParts[idx]!;
        const payload: UpsertExamPartInput = {
          partNumber: idx + 1,
          partType: skill === "READING" ? "PASSAGE" : "SECTION",
          title: `${skill === "READING" ? "Passage" : "Section"} ${idx + 1}: ${entry.part.passageTitle ?? entry.part.title}`,
          instructions: entry.part.instructions,
          passageTitle: entry.part.passageTitle,
          passageHtml: entry.part.passageHtml,
          sampleTranslationHtml: entry.part.sampleTranslationHtml,
          minTranslationWords: entry.part.minTranslationWords,
          paragraphs: entry.part.paragraphs,
          audioAsset: entry.part.audioAsset,
          durationSeconds: entry.part.durationSeconds,
          transcript: entry.part.transcript,
          sourcePartId: entry.part.id,
          questionGroups: entry.part.questionGroups.map((g, gIdx) => {
            const groupStartNumber = runningNumber;
            const normalizedSummaryHtml = g.summaryTemplateHtml
              ? normalizeGroupBlanks(g.summaryTemplateHtml, groupStartNumber).html
              : g.summaryTemplateHtml;
            return {
              groupNumber: gIdx + 1,
              title: g.title,
              instructionHtml: g.instructionHtml,
              questionType: g.questionType,
              sharedOptions: g.sharedOptions,
              summaryTemplateHtml: normalizedSummaryHtml,
              diagramImageUrl: g.diagramImageUrl || undefined,
              maxWords: g.maxWords,
              maxSelections: g.maxSelections,
              questions: g.questions.map((q) => ({
                questionNumber: runningNumber++,
                prompt: q.prompt,
                questionType: q.questionType,
                options: q.options,
                maxSelections: q.maxSelections,
                maxWords: q.maxWords,
                blankLabel: q.blankLabel,
                correctAnswer: q.correctAnswer ?? "A",
                acceptedAnswers: q.acceptedAnswers,
                explanation: q.explanation || undefined,
                referenceParagraph: q.referenceParagraph,
                caseSensitive: q.caseSensitive,
              })),
            };
          }),
        };
        await teacherExamTestsApi.createPart(created.id, payload);
      }

      if (skill === "READING") {
        try {
          const createdDetail = await teacherExamTestsApi.getById(created.id);
          for (let idx = 0; idx < selectedParts.length; idx++) {
            const sourcePartId = selectedParts[idx]?.part.id;
            const targetPartId = createdDetail.parts[idx]?.id;
            if (!sourcePartId || !targetPartId || sourcePartId === targetPartId) continue;
            try {
              const sourceVocabs = await vocabularyApi.getTeacherPassageVocabs(sourcePartId);
              if (sourceVocabs.items.length > 0) {
                await vocabularyApi.syncTeacherPassageVocabs(targetPartId, {
                  testId: created.id,
                  partNumber: idx + 1,
                  items: sourceVocabs.items.map((v) => ({
                    word: v.word.trim(),
                    partOfSpeech: v.partOfSpeech,
                    ipa: v.ipa?.trim() || undefined,
                    meaningVi: v.meaningVi.trim(),
                    paraphraseNote: v.paraphraseNote?.trim() || undefined,
                    contextSentence: v.contextSentence?.trim() || undefined,
                  })),
                });
              }
            } catch {
              // Best-effort copy per passage
            }
          }
        } catch {
          // Best-effort detail lookup for vocab copying
        }
      }

      const validation = await teacherExamTestsApi.validate(created.id);
      if (alsoPublish && validation.valid) {
        await teacherExamTestsApi.publish(created.id);
      }
      return { id: created.id, validation };
    },
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: examKeys.teacherBankRoot });
      router.push(`/teacher/question-bank/${encodeURIComponent(id)}/edit`);
    },
    onError: (err) => {
      const details = extractApiErrorDetails(err);
      setErrorDetails(details);
      setErrorBanner(
        details.length > 0
          ? `Chưa thể xuất bản đề thi — vui lòng hoàn thiện ${details.length} mục sau:`
          : getFriendlyErrorMessage(err),
      );
    },
  });

  const movePart = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= selectedParts.length) return;
    setSelectedParts((prev) => {
      const copy = [...prev];
      const temp = copy[index]!;
      copy[index] = copy[nextIdx]!;
      copy[nextIdx] = temp;
      return copy;
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Ghép"
        title="Full Test IELTS"
        subtitle="Ghép các Passage/Section có sẵn từ kho đề và đánh số câu hỏi liên tục."
        actions={
          <Link
            href="/teacher/question-bank"
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại Kho đề thi
          </Link>
        }
      />

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            ariaLabel="Chọn kỹ năng ghép Full Test"
            items={[
              { id: "READING", label: "Ghép Full Test Reading" },
              { id: "LISTENING", label: "Ghép Full Test Listening" },
            ]}
            value={skill}
            hasPanels={false}
            onChange={(id) => {
              const next = id as ExamSkill;
              setSkill(next);
              setDurationMinutes(next === "READING" ? 60 : 30);
              setSelectedParts([]);
            }}
          />
          <Badge variant="info">
            {selectedParts.length} phần · {totalQuestions} câu
          </Badge>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label
              htmlFor="full-test-title"
              className="mb-1.5 block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
            >
              Tiêu đề Full Test *
            </label>
            <input
              id="full-test-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`IELTS ${skill === "READING" ? "Reading" : "Listening"} Full Test Mới`}
              className="lms-input h-11 w-full text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="full-test-dur"
              className="mb-1.5 block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
            >
              Thời gian (phút)
            </label>
            <input
              id="full-test-dur"
              type="number"
              min={5}
              max={180}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
              className="lms-input h-11 w-full text-sm tabular-nums"
            />
          </div>
        </div>
      </Card>

      {errorBanner && (
        <div className="rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-4 py-3 text-xs font-medium text-[#B3261E] dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]">
          <p className="font-semibold">{errorBanner}</p>
          {errorDetails.length > 0 && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 font-normal">
              {errorDetails.map((detail, idx) => (
                <li key={idx}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Left: Available Pool */}
        <Card className="space-y-4 p-6">
          <h2 className="text-[15px] font-bold text-[#17161C] dark:text-[#F5F5F5]">
            1. Nguồn {skill === "READING" ? "Passages" : "Sections"} hiện có ({availablePool.length})
          </h2>

          <QueryState
            isLoading={listQuery.isLoading}
            isError={listQuery.isError}
            error={listQuery.error}
            isEmpty={availablePool.length === 0}
            emptyTitle="Chưa có phần thi nào khả dụng"
            emptyDescription="Hãy tạo ít nhất một Passage hoặc Section trước."
            onRetry={() => void listQuery.refetch()}
          >
            <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
              {availablePool.map((entry, idx) => (
                <div
                  key={`${entry.sourceTestId}-${entry.part.id}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5]/75 px-3.5 py-2.5 dark:border-[#2B2936] dark:bg-[#22202B]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate text-sm font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                      {entry.part.passageTitle ?? entry.part.title}
                    </p>
                    <p className="truncate text-xs tabular-nums text-[#66636F] dark:text-[#A39FB0]">
                      Từ đề: {entry.sourceTestTitle} · {entry.part.questionCount} câu
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setErrorBanner(null);
                      setErrorDetails([]);
                      setSelectedParts((prev) => [...prev, entry]);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm
                  </Button>
                </div>
              ))}
            </div>
          </QueryState>
        </Card>

        {/* Right: Assembled Full Test Order */}
        <Card className="space-y-4 p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[#17161C] dark:text-[#F5F5F5]">
              2. Cấu trúc Full Test sẽ tạo
            </h2>
            <span className="text-xs font-medium tabular-nums text-[#66636F] dark:text-[#A39FB0]">
              {selectedParts.length} phần · {totalQuestions} câu
            </span>
          </div>

          {selectedParts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[2px] border border-dashed border-[#C9C7D1] py-10 text-center text-xs text-[#66636F] dark:border-[#343242] dark:text-[#A39FB0]">
              <Layers className="mb-2 h-6 w-6 text-[#5538EE] dark:text-[#A998FF]" />
              Nhấn &quot;Thêm&quot; ở cột bên trái để đưa các Passage/Section vào Full Test.
            </div>
          ) : (
            <ol className="space-y-2.5">
              {selectedParts.map((entry, idx) => {
                const startNum =
                  selectedParts
                    .slice(0, idx)
                    .reduce((s, item) => s + item.part.questionCount, 0) + 1;
                const endNum = startNum + entry.part.questionCount - 1;
                return (
                  <li
                    key={`${entry.part.id}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-[2px] border border-[#5538EE]/30 bg-[#ECE9FD]/55 px-3.5 py-2.5 dark:border-[#A998FF]/30 dark:bg-[#231C4A]/55"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold tabular-nums text-[#3A22C4] dark:text-[#A998FF]">
                        {skill === "READING" ? `Passage ${idx + 1}` : `Section ${idx + 1}`} ·
                        Câu {startNum}–{Math.max(startNum, endNum)}
                      </p>
                      <p className="truncate text-sm font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                        {entry.part.passageTitle ?? entry.part.title}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label="Di chuyển lên"
                        disabled={idx === 0}
                        onClick={() => movePart(idx, -1)}
                        className="rounded-[2px] border border-[#C9C7D1] bg-white p-1.5 text-[#17161C] hover:border-[#5538EE] disabled:opacity-40 dark:border-[#343242] dark:bg-[#17161C] dark:text-[#E2E0E8]"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Di chuyển xuống"
                        disabled={idx === selectedParts.length - 1}
                        onClick={() => movePart(idx, 1)}
                        className="rounded-[2px] border border-[#C9C7D1] bg-white p-1.5 text-[#17161C] hover:border-[#5538EE] disabled:opacity-40 dark:border-[#343242] dark:bg-[#17161C] dark:text-[#E2E0E8]"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Bỏ khỏi danh sách"
                        onClick={() =>
                          setSelectedParts((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded-[2px] border border-[#B3261E]/30 bg-white p-1.5 text-[#B3261E] hover:bg-[#FCE9E7] dark:border-[#FF9389]/30 dark:bg-[#17161C] dark:text-[#FF9389]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
            <Button
              size="md"
              variant="secondary"
              loading={assembleMutation.isPending}
              disabled={selectedParts.length === 0}
              onClick={() => assembleMutation.mutate(false)}
            >
              Tạo bản nháp &amp; Sửa tiếp
            </Button>
            <Button
              size="md"
              variant="primary"
              loading={assembleMutation.isPending}
              disabled={selectedParts.length === 0}
              onClick={() => assembleMutation.mutate(true)}
            >
              <CheckCircle2 className="h-4 w-4" />
              Ghép, Kiểm tra &amp; Xuất bản
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
