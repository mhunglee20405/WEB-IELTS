"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  CheckCircle2,
  CopyPlus,
  Edit3,
  Eye,
  FileCheck2,
  Headphones,
  Layers,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Badge,
  ConfirmDialog,
  FilterToolbar,
  PageHeader,
  QueryState,
  SearchInput,
  Tabs,
} from "@/components/ui";
import { teacherExamTestsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys } from "@/lib/api/query-keys";
import type {
  ExamSkill,
  ExamTestStatus,
  ExamTestSummary,
  ValidateExamTestResponse,
} from "@/lib/api/types";

type BankSkillTab = "ALL" | ExamSkill;

const SKILL_BADGE_MAP: Record<
  ExamSkill,
  { label: string; className: string }
> = {
  READING: {
    label: "Reading",
    className:
      "bg-blue-50 text-blue-700 ring-1 ring-blue-200/80 dark:bg-blue-950/60 dark:text-blue-200 dark:ring-blue-800",
  },
  LISTENING: {
    label: "Listening",
    className:
      "bg-sky-50 text-sky-700 ring-1 ring-sky-200/80 dark:bg-sky-950/60 dark:text-sky-200 dark:ring-sky-800",
  },
  VOCABULARY: {
    label: "Vocabulary",
    className:
      "bg-violet-50 text-violet-700 ring-1 ring-violet-200/80 dark:bg-violet-950/60 dark:text-violet-200 dark:ring-violet-800",
  },
  GRAMMAR: {
    label: "Grammar",
    className:
      "bg-teal-50 text-teal-700 ring-1 ring-teal-200/80 dark:bg-teal-950/60 dark:text-teal-200 dark:ring-teal-800",
  },
};

function renderSkillIcon(skill: ExamSkill) {
  if (skill === "READING") return <BookOpen className="h-3.5 w-3.5 shrink-0" />;
  if (skill === "LISTENING") return <Headphones className="h-3.5 w-3.5 shrink-0" />;
  if (skill === "VOCABULARY") return <Sparkles className="h-3.5 w-3.5 shrink-0" />;
  return <FileCheck2 className="h-3.5 w-3.5 shrink-0" />;
}

const STATUS_BADGE_MAP: Record<
  ExamTestStatus,
  { label: string; variant: "warning" | "success" | "neutral" }
> = {
  DRAFT: { label: "Nháp", variant: "warning" },
  PUBLISHED: { label: "Đã xuất bản", variant: "success" },
  ARCHIVED: { label: "Lưu trữ", variant: "neutral" },
};

export default function TeacherQuestionBankPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [skillTab, setSkillTab] = useState<BankSkillTab>("ALL");
  const [statusFilter, setStatusFilter] = useState<"" | ExamTestStatus>("");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
    validation?: ValidateExamTestResponse;
  } | null>(null);

  const skillParam = skillTab === "ALL" ? undefined : skillTab;
  const statusParam = statusFilter || undefined;
  const searchParam = search.trim() || undefined;

  const listQuery = useQuery({
    queryKey: examKeys.teacherBankList(skillParam, statusParam, searchParam),
    queryFn: () =>
      teacherExamTestsApi.list({
        skill: skillParam,
        status: statusParam,
        search: searchParam,
        limit: 50,
      }),
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: examKeys.teacherBankRoot });
  };

  const publishMutation = useMutation({
    mutationFn: (testId: string) => teacherExamTestsApi.publish(testId),
    onSuccess: (updated) => {
      refreshAll();
      setFeedback({
        type: "success",
        text: `Đã xuất bản đề "${updated.title}" (v${updated.version}).`,
      });
    },
    onError: (err) => {
      setFeedback({ type: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const newVersionMutation = useMutation({
    mutationFn: (testId: string) => teacherExamTestsApi.newVersion(testId),
    onSuccess: (cloned) => {
      refreshAll();
      router.push(`/teacher/question-bank/${encodeURIComponent(cloned.id)}/edit`);
    },
    onError: (err) => {
      setFeedback({ type: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const [deleteTarget, setDeleteTarget] = useState<ExamTestSummary | null>(null);

  const deleteMutation = useMutation({
    mutationFn: (testId: string) => teacherExamTestsApi.delete(testId),
    onSuccess: (_, testId) => {
      refreshAll();
      setFeedback({
        type: "success",
        text: `Đã xóa đề thi "${deleteTarget?.title ?? testId}".`,
      });
      setDeleteTarget(null);
    },
    onError: (err) => {
      setFeedback({ type: "error", text: getFriendlyErrorMessage(err) });
      setDeleteTarget(null);
    },
  });

  const items = listQuery.data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kho đề thi IELTS"
        subtitle="Tạo, xuất bản, xem trước và ghép bộ đề Reading, Listening, Vocabulary & Grammar."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/teacher/question-bank/full-test-builder"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Layers className="h-4 w-4" aria-hidden={true} />
              Ghép Full Test
            </Link>
            <Link
              href="/teacher/question-bank/new"
              data-testid="create-exam-test-link"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden={true} />
              Tạo đề mới
            </Link>
          </div>
        }
      />

      <FilterToolbar
        tabs={
          <Tabs
            ariaLabel="Lọc kho đề theo kỹ năng IELTS"
            items={[
              { id: "ALL", label: "Tất cả" },
              { id: "READING", label: "Reading" },
              { id: "LISTENING", label: "Listening" },
              { id: "VOCABULARY", label: "Vocabulary" },
              { id: "GRAMMAR", label: "Grammar" },
            ]}
            value={skillTab}
            hasPanels={false}
            onChange={(id) => setSkillTab(id as BankSkillTab)}
          />
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm tên đề, chủ đề..."
          className="sm:w-64"
        />
        <select
          aria-label="Lọc trạng thái xuất bản"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "" | ExamTestStatus)}
          className="lms-input h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="DRAFT">Nháp</option>
          <option value="PUBLISHED">Đã xuất bản</option>
          <option value="ARCHIVED">Lưu trữ</option>
        </select>
      </FilterToolbar>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={
            feedback.type === "success"
              ? "flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
              : "rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-900"
          }
        >
          <div>
            <p className="font-semibold">{feedback.text}</p>
            {feedback.validation && feedback.validation.errors.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">
                {feedback.validation.errors.map((err, idx) => (
                  <li key={idx}>{err.message}</li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold opacity-70 hover:opacity-100"
            aria-label="Đóng thông báo"
          >
            ✕
          </button>
        </div>
      )}

      <QueryState
        isLoading={listQuery.isLoading}
        isError={listQuery.isError}
        error={listQuery.error}
        isEmpty={items.length === 0}
        emptyTitle="Chưa có đề thi phù hợp"
        emptyDescription="Nhấn 'Tạo đề mới' hoặc 'Ghép Full Test' để thêm đề vào kho."
        onRetry={() => void listQuery.refetch()}
      >
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
            <span>Danh sách đề thi ({items.length})</span>
            <span className="hidden sm:inline">Nhấn tên đề để chỉnh sửa nhanh</span>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((test) => {
              const badge = STATUS_BADGE_MAP[test.status];
              const skillBadge = SKILL_BADGE_MAP[test.skill];
              const isQuizSkill = test.skill === "VOCABULARY" || test.skill === "GRAMMAR";
              const durationMins = Math.round(test.totalDurationSeconds / 60);

              return (
                <li
                  key={test.id}
                  className="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 lg:flex-row lg:items-center lg:justify-between"
                >
                  {/* Left: Skill badge + Title + Inline compact metadata */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${skillBadge.className}`}
                      >
                        {renderSkillIcon(test.skill)}
                        {skillBadge.label}
                        <span className="opacity-75">v{test.version}</span>
                      </span>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      <Link
                        href={`/teacher/question-bank/${encodeURIComponent(test.id)}/edit`}
                        className="truncate text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                      >
                        {test.title}
                      </Link>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {!isQuizSkill && (
                        <span>
                          {test.partCount} {test.skill === "READING" ? "Passage" : "Section"}
                        </span>
                      )}
                      {!isQuizSkill && <span aria-hidden={true}>·</span>}
                      <span className="tabular-nums">{test.totalQuestions} câu</span>
                      <span aria-hidden={true}>·</span>
                      <span className="tabular-nums">
                        {durationMins > 0 ? `${durationMins} phút` : "Không giới hạn"}
                      </span>
                      {test.subtitle ? (
                        <>
                          <span aria-hidden={true}>·</span>
                          <span className="truncate">{test.subtitle}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {/* Right: Compact single-row actions (no duplicate edit button) */}
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {test.status === "DRAFT" && (
                      <button
                        type="button"
                        disabled={publishMutation.isPending}
                        onClick={() => publishMutation.mutate(test.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden={true} />
                        Xuất bản
                      </button>
                    )}

                    {test.status === "PUBLISHED" && !isQuizSkill && (
                      <button
                        type="button"
                        disabled={newVersionMutation.isPending}
                        onClick={() => newVersionMutation.mutate(test.id)}
                        title={`Tạo bản nháp v${test.version + 1}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-60 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200"
                      >
                        <CopyPlus className="h-3.5 w-3.5" aria-hidden={true} />
                        Bản v{test.version + 1}
                      </button>
                    )}

                    <Link
                      href={`/teacher/question-bank/${encodeURIComponent(test.id)}/preview`}
                      title="Xem trước góc nhìn học viên"
                      aria-label={`Xem trước ${test.title}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden={true} />
                      <span className="hidden sm:inline">Xem</span>
                    </Link>

                    <Link
                      href={`/teacher/question-bank/${encodeURIComponent(test.id)}/edit`}
                      title="Chỉnh sửa đề thi"
                      aria-label={`Sửa ${test.title}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden={true} />
                      <span>Sửa</span>
                    </Link>

                    <button
                      type="button"
                      title="Xóa đề thi"
                      aria-label={`Xóa ${test.title}`}
                      onClick={() => setDeleteTarget(test)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50 dark:text-rose-400 dark:hover:border-rose-900 dark:hover:bg-rose-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </QueryState>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xác nhận xóa đề thi"
        description={
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Bạn có chắc chắn muốn xóa vĩnh viễn đề thi{" "}
              <strong className="text-slate-900">
                &ldquo;{deleteTarget?.title}&rdquo;
              </strong>{" "}
              (v{deleteTarget?.version}) không?
            </p>
            <p className="text-xs font-medium text-rose-600">
              Cảnh báo: Hành động này không thể hoàn tác. Toàn bộ nội dung và câu hỏi thuộc đề này sẽ bị xóa.
            </p>
          </div>
        }
        confirmLabel="Xóa đề"
        cancelLabel="Hủy"
        variant="danger"
        isSubmitting={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget.id);
          }
        }}
      />
    </div>
  );
}
