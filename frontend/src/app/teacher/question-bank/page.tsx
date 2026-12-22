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
  buttonVariants,
  ConfirmDialog,
  FilterToolbar,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  Tabs,
} from "@/components/ui";
import { teacherExamTestsApi } from "@/lib/api/endpoints";
import { extractApiErrorDetails, getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys } from "@/lib/api/query-keys";
import type {
  ExamSkill,
  ExamTestPurpose,
  ExamTestStatus,
  ExamTestSummary,
  ValidateExamTestResponse,
} from "@/lib/api/types";

type BankSkillTab = "ALL" | ExamSkill;
type BankPurposeTab = "ALL" | ExamTestPurpose;

const PURPOSE_BADGE_MAP: Record<
  ExamTestPurpose,
  { label: string; className: string }
> = {
  ASSIGNMENT: {
    label: "Bài tập",
    className:
      "bg-[var(--semantic-info-bg)] text-[var(--semantic-info)] border border-[var(--brand-primary)]/25",
  },
  PRACTICE: {
    label: "Đề luyện tập",
    className:
      "bg-[var(--surface-page)] text-[var(--text-primary)] border border-[var(--border-subtle)]",
  },
  FORECAST: {
    label: "Đề dự đoán",
    className:
      "bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)] border border-[var(--semantic-warn)]/30",
  },
  MOCK_EXAM: {
    label: "Đề thi thử",
    className:
      "bg-[#17161C] text-white border border-[#17161C] dark:bg-white dark:text-black",
  },
};

const SKILL_BADGE_MAP: Record<
  ExamSkill,
  { label: string; className: string }
> = {
  READING: {
    label: "Reading",
    className:
      "bg-[#ECE9FD] text-[#3A22C4] ring-1 ring-[#5538EE]/25 dark:bg-[#231C4A] dark:text-[#A998FF] dark:ring-[#A998FF]/30",
  },
  LISTENING: {
    label: "Listening",
    className:
      "bg-[#E3F3EC] text-[#0B6E4F] ring-1 ring-[#0B6E4F]/25 dark:bg-[#0E2E24] dark:text-[#5FD3A6] dark:ring-[#5FD3A6]/30",
  },
  VOCABULARY: {
    label: "Vocabulary",
    className:
      "bg-[#FBF0D9] text-[#855400] ring-1 ring-[#855400]/25 dark:bg-[#33240C] dark:text-[#F2BD55] dark:ring-[#F2BD55]/30",
  },
  GRAMMAR: {
    label: "Grammar",
    className:
      "bg-[#F5F5F5] text-[#17161C] ring-1 ring-[#C9C7D1] dark:bg-[#22202B] dark:text-[#E2E0E8] dark:ring-[#343242]",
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
  const [purposeTab, setPurposeTab] = useState<BankPurposeTab>("ALL");
  const [statusFilter, setStatusFilter] = useState<"" | ExamTestStatus>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
    validation?: ValidateExamTestResponse;
  } | null>(null);

  const skillParam = skillTab === "ALL" ? undefined : skillTab;
  const purposeParam = purposeTab === "ALL" ? undefined : purposeTab;
  const statusParam = statusFilter || undefined;
  const searchParam = search.trim() || undefined;

  const listQuery = useQuery({
    queryKey: examKeys.teacherBankList(
      skillParam,
      statusParam,
      searchParam,
      page,
      purposeParam ?? "ALL",
    ),
    queryFn: () =>
      teacherExamTestsApi.list({
        skill: skillParam,
        purpose: purposeParam,
        status: statusParam,
        search: searchParam,
        page,
        limit: 20,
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
      const details = extractApiErrorDetails(err);
      if (details.length > 0) {
        setFeedback({
          type: "error",
          text: `Chưa thể xuất bản đề thi — vui lòng hoàn thiện ${details.length} mục sau:`,
          validation: {
            valid: false,
            errors: details.map((message) => ({ message })),
            warnings: [],
          },
        });
        return;
      }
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
      const details = extractApiErrorDetails(err);
      if (details.length > 0) {
        setFeedback({
          type: "error",
          text: `Chưa thể xuất bản đề thi — vui lòng hoàn thiện ${details.length} mục sau:`,
          validation: {
            valid: false,
            errors: details.map((message) => ({ message })),
            warnings: [],
          },
        });
        return;
      }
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
    <div className="space-y-6">
      <PageHeader
        lead="Kho đề thi"
        title="IELTS"
        subtitle="Tạo, xuất bản, xem trước và ghép bộ đề Reading, Listening, Vocabulary & Grammar."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/teacher/question-bank/full-test-builder"
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <Layers className="h-4 w-4" aria-hidden={true} />
              Ghép Full Test
            </Link>
            <Link
              href="/teacher/question-bank/new"
              data-testid="create-exam-test-link"
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <Plus className="h-4 w-4" aria-hidden={true} />
              Tạo đề mới
            </Link>
          </div>
        }
      />

      <div className="space-y-3">
        <div className="overflow-x-auto border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2">
          <Tabs
            ariaLabel="Lọc kho đề theo mục đích sử dụng"
            items={[
              { id: "ALL", label: "Tất cả" },
              { id: "ASSIGNMENT", label: "Bài tập" },
              { id: "PRACTICE", label: "Đề luyện tập" },
              { id: "FORECAST", label: "Đề dự đoán" },
              { id: "MOCK_EXAM", label: "Đề thi thử" },
            ]}
            value={purposeTab}
            hasPanels={false}
            onChange={(id) => {
              setPurposeTab(id as BankPurposeTab);
              setPage(1);
            }}
          />
        </div>

        <FilterToolbar
          tabs={
            <Tabs
              ariaLabel="Lọc kho đề theo kỹ năng IELTS"
              items={[
                { id: "ALL", label: "Tất cả" },
                { id: "LISTENING", label: "Listening" },
                { id: "READING", label: "Reading" },
                { id: "VOCABULARY", label: "Vocabulary" },
                { id: "GRAMMAR", label: "Grammar" },
              ]}
              value={skillTab}
              hasPanels={false}
              onChange={(id) => {
                setSkillTab(id as BankSkillTab);
                setPage(1);
              }}
            />
          }
        >
          <SearchInput
            value={search}
            onChange={(next) => {
              setSearch(next);
              setPage(1);
            }}
            placeholder="Tìm tên đề, chủ đề..."
            className="sm:w-64"
          />
          <select
            aria-label="Lọc trạng thái xuất bản"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "" | ExamTestStatus);
              setPage(1);
            }}
            className="lms-input h-11 w-full text-sm sm:w-44"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="DRAFT">Nháp</option>
            <option value="PUBLISHED">Đã xuất bản</option>
            <option value="ARCHIVED">Lưu trữ</option>
          </select>
        </FilterToolbar>
      </div>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={
            feedback.type === "success"
              ? "flex items-center justify-between gap-2 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-4 py-3 text-sm text-[#0B6E4F] dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
              : "flex items-center justify-between gap-2 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-4 py-3 text-sm text-[#B3261E] dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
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
            className="text-xs font-semibold hover:underline"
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
        <div className="lms-card overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-[#E2E0E8] bg-[#F5F5F5] px-5 py-3 text-xs font-semibold text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
            <span>Danh sách đề thi ({items.length})</span>
            <span className="hidden sm:inline">Nhấn tên đề để chỉnh sửa nhanh</span>
          </div>

          <ul className="divide-y divide-[#E2E0E8] dark:divide-[#2B2936]">
            {items.map((test) => {
              const badge = STATUS_BADGE_MAP[test.status];
              const skillBadge = SKILL_BADGE_MAP[test.skill];
              const isQuizSkill = test.skill === "VOCABULARY" || test.skill === "GRAMMAR";
              const durationMins = Math.round(test.totalDurationSeconds / 60);

              return (
                <li
                  key={test.id}
                  className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[#F5F5F5]/75 dark:hover:bg-[#22202B]/70 lg:flex-row lg:items-center lg:justify-between"
                >
                  {/* Left: Skill badge + Purpose badge + Version badge + Title */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-none px-2 py-0.5 text-[11px] font-semibold ${skillBadge.className}`}
                      >
                        {renderSkillIcon(test.skill)}
                        {skillBadge.label}
                      </span>
                      {(() => {
                        const purposeKey = test.purpose ?? "PRACTICE";
                        const purposeBadge = PURPOSE_BADGE_MAP[purposeKey];
                        return (
                          <span
                            className={`rise-chamfer-6 inline-flex items-center px-2 py-0.5 text-[11px] font-semibold ${purposeBadge.className}`}
                          >
                            {purposeBadge.label}
                            {purposeKey === "FORECAST" && test.forecastQuarter
                              ? ` · ${test.forecastQuarter}`
                              : ""}
                          </span>
                        );
                      })()}
                      <span
                        data-testid={`version-badge-${test.id}`}
                        className="inline-flex items-center border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)] tabular-nums"
                      >
                        {test.hasDraft && test.draftVersion
                          ? `v${test.activeVersion ?? test.version} đang dùng · có nháp v${test.draftVersion}`
                          : `v${test.activeVersion ?? test.version} đang dùng`}
                      </span>
                      <Badge variant={badge.variant} className="rise-chamfer-6 min-w-24 justify-center py-1 font-semibold">{badge.label}</Badge>
                      <Link
                        href={`/teacher/question-bank/${encodeURIComponent(test.id)}/edit`}
                        className="rise-link truncate text-[15px] font-semibold text-[#17161C] hover:text-[#5538EE] dark:text-[#F5F5F5] dark:hover:text-[#A998FF]"
                      >
                        {test.title}
                      </Link>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#66636F] dark:text-[#A39FB0]">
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

                  {/* Right: Compact single-row actions */}
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {test.status === "DRAFT" && (
                      <button
                        type="button"
                        disabled={publishMutation.isPending}
                        onClick={() => publishMutation.mutate(test.id)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[2px] bg-[#0B6E4F] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#08573E] disabled:opacity-60"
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
                        className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[#5538EE]/30 bg-[#ECE9FD] px-3 text-xs font-semibold text-[#3A22C4] transition-colors hover:bg-[#E1DCFC] disabled:opacity-60 dark:border-[#A998FF]/30 dark:bg-[#231C4A] dark:text-[#A998FF]"
                      >
                        <CopyPlus className="h-3.5 w-3.5" aria-hidden={true} />
                        Bản v{test.version + 1}
                      </button>
                    )}

                    <Link
                      href={`/teacher/question-bank/${encodeURIComponent(test.id)}/preview`}
                      title="Xem trước góc nhìn học viên"
                      aria-label={`Xem trước ${test.title}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[#C9C7D1] bg-white px-3 text-xs font-medium text-[#17161C] transition-colors hover:border-[#5538EE]/50 hover:bg-[#F5F5F5] dark:border-[#343242] dark:bg-[#17161C] dark:text-[#E2E0E8] dark:hover:bg-[#22202B]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden={true} />
                      <span className="hidden sm:inline">Xem</span>
                    </Link>

                    <Link
                      href={`/teacher/question-bank/${encodeURIComponent(test.id)}/edit`}
                      title="Chỉnh sửa đề thi"
                      aria-label={`Sửa ${test.title}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[#C9C7D1] bg-white px-3 text-xs font-medium text-[#17161C] transition-colors hover:border-[#5538EE]/50 hover:bg-[#F5F5F5] dark:border-[#343242] dark:bg-[#17161C] dark:text-[#E2E0E8] dark:hover:bg-[#22202B]"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden={true} />
                      <span>Sửa</span>
                    </Link>

                    <button
                      type="button"
                      title="Xóa đề thi"
                      aria-label={`Xóa ${test.title}`}
                      onClick={() => setDeleteTarget(test)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border border-transparent text-[#B3261E] transition-colors hover:border-[#B3261E]/30 hover:bg-[#FCE9E7] dark:text-[#FF9389] dark:hover:border-[#FF9389]/30 dark:hover:bg-[#361515]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <Pagination
          page={listQuery.data?.page ?? page}
          totalPages={listQuery.data?.totalPages ?? 1}
          totalItems={listQuery.data?.total ?? items.length}
          onPageChange={setPage}
        />
      </QueryState>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xác nhận xóa đề thi"
        description={
          <div className="space-y-2 text-sm text-[#47454F] dark:text-[#C9C7D1]">
            <p>
              Bạn có chắc chắn muốn xóa vĩnh viễn đề thi{" "}
              <strong className="text-[#17161C] dark:text-[#F5F5F5]">
                &ldquo;{deleteTarget?.title}&rdquo;
              </strong>{" "}
              (v{deleteTarget?.version}) không?
            </p>
            <p className="text-xs font-medium text-[#B3261E] dark:text-[#FF9389]">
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
