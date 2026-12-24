"use client";

import Link from "next/link";

import { useId, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock3, RotateCcw, User } from "lucide-react";
import {
  Button,
  Card,
  MetaTag,
  PageHeader,
  QueryState,
  SafeHtml,
  StatusBadge,
  TabPanel,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { readingTranslationsApi, studentAssignmentsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys, teacherKeys } from "@/lib/api/query-keys";
import { ReadingTranslationReviewSchema, TranslationReviewFormSchema } from "@/lib/api/schemas";
import type {
  TeacherReadingTranslationItem,
  TranslationSegment,
  TranslationVerdict,
} from "@/lib/api/types";
import { buildClientTranslationSegments } from "@/lib/exam/translation-segments";
import {
  fetchTeacherTranslationQueue,
  type TranslationQueueItem,
} from "@/lib/teacher/data-helpers";
import { formatVnDateTime } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

type QueueFilter = "pending" | "reviewed";

const FILTER_TABS: readonly TabItem<QueueFilter>[] = [
  { id: "pending", label: "Chờ chấm" },
  { id: "reviewed", label: "Đã chấm" },
];

function BilingualSegmentsTable({
  segments,
  passageTitle,
}: {
  segments: TranslationSegment[];
  passageTitle?: string;
}) {
  return (
    <section
      aria-label="Bảng đối chiếu song ngữ theo đoạn"
      className="border border-[var(--border-subtle)] bg-[var(--surface-card)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-page)] px-4 py-2.5">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Đối chiếu song ngữ A–B–C{passageTitle ? ` — ${passageTitle}` : ""}
        </h2>
        <span className="rounded-none bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--semantic-info)] tabular-nums">
          {segments.length} đoạn
        </span>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng đối chiếu bài dịch">
        <table className="lms-table w-full min-w-[680px] table-fixed">
          <colgroup>
            <col className="w-[64px]" />
            <col className="w-[46%]" />
            <col className="w-[46%]" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="text-center">
                Đoạn
              </th>
              <th scope="col">Đoạn gốc</th>
              <th scope="col">Bản dịch của học viên</th>
            </tr>
          </thead>
          <tbody>
            {segments.map((seg) => (
              <tr key={seg.key} className="align-top">
                <td className="text-center">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-muted)] text-xs font-bold text-[var(--semantic-info)]">
                    {seg.key}
                  </span>
                </td>
                <td className="text-sm leading-relaxed text-[var(--text-primary)]">
                  <SafeHtml html={seg.sourceHtml} lang="en" preset="richText" />
                </td>
                <td className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]">
                  {seg.translatedText?.trim() ? (
                    seg.translatedText
                  ) : (
                    <span className="italic text-[var(--text-muted)]">
                      (Chưa nhập bản dịch cho đoạn {seg.key})
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TranslationReviewPane({
  item,
  onReviewed,
}: {
  item: TranslationQueueItem;
  onReviewed: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<"approved" | "needs_revision">(() =>
    item.workspace.status === "needs_revision" || item.workspace.verdict === "NEEDS_REVISION"
      ? "needs_revision"
      : "approved",
  );
  const [feedbackText, setFeedbackText] = useState(
    () => item.workspace.teacherFeedback ?? "",
  );
  const [fieldError, setFieldError] = useState<string | null>(null);

  const segments = useMemo(
    () =>
      buildClientTranslationSegments({
        passageHtml: item.workspace.passageHtml,
        translatedText: item.workspace.draftText,
        sampleTranslationHtml: item.workspace.sampleTranslationHtml ?? null,
        serverSegments: item.workspace.segments,
        isCompleted:
          item.workspace.status === "submitted" ||
          item.workspace.status === "approved" ||
          item.workspace.status === "reviewed",
        includeAllSamples: true,
      }),
    [item.workspace],
  );

  const reviewMutation = useMutation({
    mutationFn: (payload: { decision: "approved" | "needs_revision"; feedback: string }) =>
      studentAssignmentsApi.reviewTranslation(item.workspace.translationId, payload),
    onSuccess: async (_updated, vars) => {
      await queryClient.invalidateQueries({ queryKey: teacherKeys.translationsQueue });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard });
      onReviewed(
        vars.decision === "approved"
          ? `Đã chấm Đạt cho bản dịch của ${item.summary.studentName ?? "học viên"}.`
          : `Đã trả bản dịch yêu cầu sửa lại cho ${item.summary.studentName ?? "học viên"}.`,
      );
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = TranslationReviewFormSchema.safeParse({
      decision,
      feedback: feedbackText,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Nhận xét chưa hợp lệ.");
      return;
    }
    setFieldError(null);
    reviewMutation.mutate({
      decision: parsed.data.decision,
      feedback: parsed.data.feedback,
    });
  };

  return (
    <div className="space-y-4">
      <Card
        as="section"
        aria-label="Thông tin học viên và bài nộp"
        className="rise-chamfer-8 gap-3 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className="rise-chamfer-sm flex h-10 w-10 shrink-0 items-center justify-center bg-[var(--surface-muted)] text-[var(--accent-primary)]"
              aria-hidden={true}
            >
              <User className="h-5 w-5" />
            </span>
            <div className="space-y-0.5">
              <p className="text-base font-semibold text-[var(--text-primary)]">
                Học viên: {item.summary.studentName ?? item.summary.studentId}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">{item.summary.title}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {item.workspace.submittedAt ? (
              <MetaTag variant="neutral">
                <Clock3 className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden={true} />
                Nộp lúc: {formatVnDateTime(item.workspace.submittedAt)}
              </MetaTag>
            ) : null}
            <StatusBadge status={item.workspace.status} />
          </div>
        </div>
      </Card>

      <BilingualSegmentsTable segments={segments} passageTitle={item.workspace.passageTitle} />

      <form
        onSubmit={handleSubmit}
        noValidate
        className="rise-chamfer-8 space-y-4 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Đánh giá bản dịch
          </h2>
          <p className="text-xs font-medium text-[var(--text-muted)]">
            Kết luận và nhận xét sẽ gửi trực tiếp đến học viên sau khi lưu.
          </p>
        </div>

        {reviewMutation.isError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] p-3 text-sm text-[var(--semantic-error)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{getFriendlyErrorMessage(reviewMutation.error)}</span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] xl:items-start">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-[var(--text-primary)]">
              Kết luận chấm bài
            </legend>
            <div className="grid gap-2">
              <label className="lms-choice-label rounded-none">
                <input
                  type="radio"
                  name={`decision-${item.workspace.translationId}`}
                  value="approved"
                  checked={decision === "approved"}
                  onChange={() => setDecision("approved")}
                />
                <span className="text-sm font-medium text-[var(--semantic-pass)]">Đạt</span>
              </label>

              <label className="lms-choice-label rounded-none">
                <input
                  type="radio"
                  name={`decision-${item.workspace.translationId}`}
                  value="needs_revision"
                  checked={decision === "needs_revision"}
                  onChange={() => setDecision("needs_revision")}
                />
                <span className="text-sm font-medium text-[var(--semantic-warn)]">
                  Cần dịch lại
                </span>
              </label>
            </div>
          </fieldset>

          <div className="space-y-3">
            <div>
              <label
                htmlFor={`tr-feedback-${item.workspace.translationId}`}
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Nhận xét sửa lỗi từ vựng / ngữ pháp{" "}
                <span className="text-xs font-normal text-[var(--text-muted)]">(tùy chọn)</span>
              </label>
              <textarea
                id={`tr-feedback-${item.workspace.translationId}`}
                rows={3}
                value={feedbackText}
                onChange={(e) => {
                  setFeedbackText(e.target.value);
                  setFieldError(null);
                }}
                aria-invalid={Boolean(fieldError)}
                aria-describedby={fieldError ? "tr-feedback-err" : undefined}
                placeholder="Nhận xét các cụm thuật ngữ chuyên ngành cần trau chuốt hoặc câu dịch tốt..."
                className="lms-input mt-1.5 min-h-[96px] rounded-none text-sm"
              />
              {fieldError ? (
                <p id="tr-feedback-err" className="mt-1 text-xs font-medium text-[var(--semantic-error)]">
                  {fieldError}
                </p>
              ) : null}
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={reviewMutation.isPending}>
                {decision === "approved" ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden={true} />
                ) : (
                  <RotateCcw className="h-4 w-4" aria-hidden={true} />
                )}
                {reviewMutation.isPending ? "Đang lưu đánh giá..." : "Gửi kết quả chấm dịch"}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}

function PassageTranslationReviewPane({
  readOnly,
  item,
  onReviewed,
}: {
  readOnly: boolean;
  item: TeacherReadingTranslationItem;
  onReviewed: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [verdict, setVerdict] = useState<TranslationVerdict>(() =>
    item.verdict === "NEEDS_REVISION" || item.status === "NEEDS_REVISION"
      ? "NEEDS_REVISION"
      : "APPROVED",
  );
  const [feedback, setFeedback] = useState(() => item.teacherFeedback ?? "");
  const [fieldError, setFieldError] = useState<string | null>(null);

  const partNumber = item.partNumber || 1;
  const passageTitle = item.passageTitle || `Passage ${partNumber}`;
  const studentDisplayName = item.studentName || "Học viên";

  const segments = useMemo(
    () =>
      buildClientTranslationSegments({
        passageHtml:
          item.passageHtml ||
          (item as TeacherReadingTranslationItem & { contentHtml?: string }).contentHtml ||
          "",
        paragraphs: item.paragraphs,
        sampleTranslationHtml: item.sampleTranslationHtml ?? null,
        translatedText: item.textVi,
        serverSegments: item.segments,
        isCompleted: item.status === "SUBMITTED" || item.status === "REVIEWED",
        includeAllSamples: true,
      }),
    [item],
  );

  const reviewMutation = useMutation({
    mutationFn: (payload: {
      decision: "REVIEWED" | "NEEDS_REVISION";
      verdict: TranslationVerdict;
      feedback: string;
    }) => readingTranslationsApi.reviewTranslation(item.translationId, payload),
    onSuccess: async (_updated, vars) => {
      await queryClient.invalidateQueries({ queryKey: examKeys.teacherTranslationsRoot });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard });
      onReviewed(
        vars.verdict === "APPROVED"
          ? `Đã chấm Đạt cho Passage ${partNumber} của ${studentDisplayName}.`
          : `Đã trả lại bản dịch Passage ${partNumber} để ${studentDisplayName} dịch lại.`,
      );
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const decision = verdict === "NEEDS_REVISION" ? "NEEDS_REVISION" : "REVIEWED";
    const parsed = ReadingTranslationReviewSchema.safeParse({
      decision,
      verdict,
      feedback,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Nhận xét chưa hợp lệ.");
      return;
    }
    setFieldError(null);
    reviewMutation.mutate({
      decision,
      verdict,
      feedback: parsed.data.feedback,
    });
  };

  return (
    <div className="space-y-4">
      <Card
        as="section"
        aria-label="Thông tin bài dịch theo Passage"
        className="rise-chamfer-8 gap-3 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-base font-semibold text-[var(--text-primary)]">
              Học viên: {studentDisplayName}
            </p>
            <p className="text-sm text-[var(--text-secondary)]">
              {item.testTitle || "Đề thi"} · Passage {partNumber}: {passageTitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {item.submittedAt ? (
              <MetaTag variant="neutral">
                <Clock3 className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden={true} />
                Nộp lúc: {formatVnDateTime(item.submittedAt)}
              </MetaTag>
            ) : null}
            <StatusBadge
              status={
                item.status === "REVIEWED" || item.verdict === "APPROVED"
                  ? "approved"
                  : item.status === "NEEDS_REVISION" || item.verdict === "NEEDS_REVISION"
                    ? "needs_revision"
                    : item.status === "DRAFT"
                      ? "draft"
                      : "submitted"
              }
            />
          </div>
        </div>
      </Card>

      <BilingualSegmentsTable
        segments={segments}
        passageTitle={`Passage ${partNumber}: ${passageTitle}`}
      />

      {readOnly ? (
        <Card as="section" aria-label="Kết quả chấm dịch">
          <h2 className="font-semibold">Nhận xét của giảng viên</h2>
          <p className="whitespace-pre-wrap">{item.teacherFeedback || "Chưa có nhận xét."}</p>
        </Card>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rise-chamfer-8 space-y-4 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6"
        >
          <h2 className="border-b border-[var(--border-subtle)] pb-3 text-base font-semibold text-[var(--text-primary)]">
            Chấm bài dịch theo Passage
          </h2>
          {reviewMutation.isError ? (
            <div
              role="alert"
              className="rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] p-3 text-sm text-[var(--semantic-error)]"
            >
              {getFriendlyErrorMessage(reviewMutation.error)}
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[240px_minmax(0,1fr)] xl:items-start">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[var(--text-primary)]">
                Kết luận chấm bài
              </legend>
              <label className="lms-choice-label rounded-none">
                <input
                  type="radio"
                  name={`v2-verdict-${item.translationId}`}
                  value="APPROVED"
                  checked={verdict === "APPROVED"}
                  onChange={() => setVerdict("APPROVED")}
                />
                <span className="text-sm font-medium text-[var(--semantic-pass)]">Đạt</span>
              </label>
              <label className="lms-choice-label rounded-none">
                <input
                  type="radio"
                  name={`v2-verdict-${item.translationId}`}
                  value="NEEDS_REVISION"
                  checked={verdict === "NEEDS_REVISION"}
                  onChange={() => setVerdict("NEEDS_REVISION")}
                />
                <span className="text-sm font-medium text-[var(--semantic-warn)]">
                  Cần dịch lại
                </span>
              </label>
            </fieldset>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor={`v2-tr-feedback-${item.translationId}`}
                  className="block text-sm font-medium text-[var(--text-primary)]"
                >
                  Nhận xét cho học viên{" "}
                  <span className="text-xs font-normal text-[var(--text-muted)]">(tùy chọn)</span>
                </label>
                <textarea
                  id={`v2-tr-feedback-${item.translationId}`}
                  rows={3}
                  value={feedback}
                  onChange={(e) => {
                    setFeedback(e.target.value);
                    setFieldError(null);
                  }}
                  placeholder="Ghi chú sửa lỗi từ vựng, cấu trúc câu hoặc đoạn cần dịch lại..."
                  className="lms-input mt-1.5 min-h-[96px] rounded-none text-sm"
                />
                {fieldError ? (
                  <p className="mt-1 text-xs font-medium text-[var(--semantic-error)]">
                    {fieldError}
                  </p>
                ) : null}
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="primary" disabled={reviewMutation.isPending}>
                  {verdict === "APPROVED" ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden={true} />
                  ) : (
                    <RotateCcw className="h-4 w-4" aria-hidden={true} />
                  )}
                  {reviewMutation.isPending ? "Đang lưu..." : "Gửi kết quả chấm dịch"}
                </Button>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

export default function TeacherTranslationsPage() {
  const tabsPrefix = useId();
  const [manualSourceMode, setManualSourceMode] = useState<"course" | "passage" | null>(
    null,
  );
  const [filter, setFilter] = useState<QueueFilter>("pending");
  const [selectedSaId, setSelectedSaId] = useState<string | null>(null);
  const [selectedPassageTransId, setSelectedPassageTransId] = useState<string | null>(null);
  const [bannerFeedback, setBannerFeedback] = useState<string | null>(null);

  const query = useQuery({
    queryKey: [...teacherKeys.translationsQueue, filter],
    queryFn: () => fetchTeacherTranslationQueue({ queueTab: filter }),
  });

  const passageQueueQuery = useQuery({
    queryKey: examKeys.teacherTranslationsList(
      filter === "pending" ? "PENDING" : "REVIEWED",
      undefined,
    ),
    queryFn: () =>
      readingTranslationsApi.listTeacherQueue({
        queueTab: filter,
        limit: 50,
      }),
  });

  const passageItems = useMemo(
    () => passageQueueQuery.data?.items ?? [],
    [passageQueueQuery.data?.items],
  );

  const activePassageItem =
    passageItems.find((p) => p.translationId === selectedPassageTransId) ??
    passageItems[0] ??
    null;

  const visibleItems = useMemo(() => query.data ?? [], [query.data]);

  const activeItem =
    visibleItems.find((item) => item.summary.studentAssignmentId === selectedSaId) ??
    visibleItems[0] ??
    null;

  const sourceMode: "course" | "passage" =
    manualSourceMode ??
    (!query.isLoading &&
    !query.isError &&
    visibleItems.length === 0 &&
    passageItems.length > 0
      ? "passage"
      : "course");
  const activeQueueCount =
    sourceMode === "passage" ? passageItems.length : visibleItems.length;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Chấm bài dịch"
        title="Reading"
        subtitle="Đối chiếu từng đoạn song ngữ A–B–C giữa văn bản gốc và bản dịch tiếng Việt của học viên."
        actions={
          <>
          <Link className="inline-flex min-h-10 items-center px-3 text-sm font-semibold text-[var(--accent-primary)] hover:underline" href="/teacher/assignments/new?goal=RETRANSLATION">Giao dịch lại mỗi ngày</Link>
          <div className="inline-flex h-11 items-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setManualSourceMode("course")}
              className={cn(
                "h-9 rounded-none px-3 transition-colors",
                sourceMode === "course"
                  ? "bg-[var(--surface-card)] text-[var(--accent-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              Theo Bài tập khóa học ({visibleItems.length})
            </button>
            <button
              type="button"
              data-testid="switch-v2-passage-translations"
              onClick={() => setManualSourceMode("passage")}
              className={cn(
                "h-9 rounded-none px-3 transition-colors",
                sourceMode === "passage"
                  ? "bg-[var(--surface-card)] text-[var(--accent-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              Theo Passage IELTS v2 ({passageItems.length})
            </button>
          </div>
          </>
        }
      />

      <Toolbar
        tabs={
          <Tabs
            idPrefix={tabsPrefix}
            ariaLabel="Lọc hàng chờ bài dịch"
            items={FILTER_TABS}
            value={filter}
            onChange={(next) => {
              setFilter(next);
              setSelectedSaId(null);
              setSelectedPassageTransId(null);
            }}
          />
        }
      >
        {activeQueueCount > 0 ? (
          <MetaTag variant="neutral">Hàng chờ: {activeQueueCount} bài dịch</MetaTag>
        ) : null}
      </Toolbar>

      {bannerFeedback ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-none border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm font-medium text-[var(--semantic-pass)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{bannerFeedback}</span>
        </div>
      ) : null}

      <TabPanel idPrefix={tabsPrefix} value={filter} activeValue={filter}>
        {sourceMode === "passage" ? (
          <QueryState
            isLoading={passageQueueQuery.isLoading}
            isError={passageQueueQuery.isError}
            error={passageQueueQuery.error}
            isEmpty={
              !passageQueueQuery.isLoading &&
              !passageQueueQuery.isError &&
              passageItems.length === 0
            }
            onRetry={() => void passageQueueQuery.refetch()}
            loadingLabel="Đang tải hàng chờ dịch Passage..."
            emptyTitle={
              filter === "pending"
                ? "Chưa có bài dịch Passage nào chờ chấm"
                : "Chưa có bài dịch Passage nào đã chấm"
            }
            emptyDescription="Các bản dịch được học viên nộp từ thư viện đề IELTS v2 hoặc mục tiêu dịch hằng ngày sẽ hiển thị tại đây."
          >
            <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
              <ul
                aria-label="Hàng chờ bài dịch Passage"
                className="flex max-h-[75vh] list-none flex-col gap-2 overflow-y-auto p-0"
              >
                {passageItems.map((entry) => {
                  const isSelected =
                    activePassageItem?.translationId === entry.translationId;
                  return (
                    <li key={entry.translationId}>
                      <button
                        type="button"
                        onClick={() => setSelectedPassageTransId(entry.translationId)}
                        aria-pressed={isSelected}
                        className={cn(
                          "flex w-full flex-col gap-1.5 rounded-none border p-3.5 text-left transition-colors",
                          isSelected
                            ? "border-[var(--brand-primary)] bg-[var(--surface-muted)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-input)] hover:bg-[var(--surface-page)]",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {entry.studentName || "Học viên"}
                          </span>
                          <StatusBadge
                            status={
                              entry.status === "REVIEWED" || entry.verdict === "APPROVED"
                                ? "approved"
                                : entry.status === "NEEDS_REVISION" ||
                                    entry.verdict === "NEEDS_REVISION"
                                  ? "needs_revision"
                                  : entry.status === "DRAFT"
                                    ? "draft"
                                    : "submitted"
                            }
                          />
                        </div>
                        <p className="truncate text-xs font-medium text-[var(--text-secondary)]">
                          {entry.testTitle || "Đề thi"} · Passage {entry.partNumber || 1}
                        </p>
                        <p className="truncate text-xs text-[var(--text-muted)]">
                          {entry.passageTitle || `Passage ${entry.partNumber || 1}`}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="min-w-0">
                {activePassageItem ? (
                  <PassageTranslationReviewPane
                    key={`${activePassageItem.translationId}-${activePassageItem.status}-${activePassageItem.verdict ?? ""}`}
                    readOnly={filter === "reviewed" || activePassageItem.status === "REVIEWED"}
                    item={activePassageItem}
                    onReviewed={(msg) => setBannerFeedback(msg)}
                  />
                ) : null}
              </div>
            </div>
          </QueryState>
        ) : (
          <QueryState
            isLoading={query.isLoading}
            isError={query.isError}
            error={query.error}
            isEmpty={!query.isLoading && !query.isError && visibleItems.length === 0}
            onRetry={() => void query.refetch()}
            loadingLabel="Đang tải danh sách bài dịch..."
            emptyTitle={
              filter === "pending"
                ? "Chưa có bài dịch nào chờ chấm"
                : "Chưa có bài dịch nào đã chấm"
            }
            emptyDescription="Các bản dịch được học viên nộp sau khi hoàn thành Reading sẽ xuất hiện tại đây."
          >
            <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
              <ul
                aria-label="Danh sách bài dịch trong hàng chờ"
                className="flex max-h-[75vh] list-none flex-col gap-2 overflow-y-auto p-0"
              >
                {visibleItems.map((entry) => {
                  const isSelected =
                    activeItem?.summary.studentAssignmentId === entry.summary.studentAssignmentId;
                  return (
                    <li key={entry.workspace.translationId}>
                      <button
                        type="button"
                        onClick={() => setSelectedSaId(entry.summary.studentAssignmentId)}
                        aria-pressed={isSelected}
                        className={cn(
                          "flex w-full flex-col gap-1.5 rounded-none border p-3.5 text-left transition-colors",
                          isSelected
                            ? "border-[var(--brand-primary)] bg-[var(--surface-muted)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-input)] hover:bg-[var(--surface-page)]",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {entry.summary.studentName ?? entry.summary.studentId}
                          </span>
                          <StatusBadge status={entry.workspace.status} />
                        </div>
                        <p className="truncate text-xs font-medium text-[var(--text-secondary)]">
                          {entry.summary.title}
                        </p>
                        <p className="truncate text-xs text-[var(--text-muted)]">
                          {entry.workspace.passageTitle}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="min-w-0">
                {activeItem ? (
                  <TranslationReviewPane
                    key={`${activeItem.workspace.translationId}-${activeItem.workspace.status}`}
                    item={activeItem}
                    onReviewed={(msg) => setBannerFeedback(msg)}
                  />
                ) : null}
              </div>
            </div>
          </QueryState>
        )}
      </TabPanel>
    </div>
  );
}
