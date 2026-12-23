"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Eye,
  Plus,
  RefreshCw,
  Timer,
  Users,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  MetaTag,
  ModalDialog,
  PageHeader,
  QueryState,
} from "@/components/ui";
import { coursesApi, mockExamsApi, teacherExamTestsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { examKeys, mockExamKeys, teacherKeys } from "@/lib/api/query-keys";
import type {
  MockExamMilestoneType,
  TeacherMockExamItem,
} from "@/lib/api/types";
import { formatVnDate, formatVnTime } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

const MILESTONE_LABELS: Record<MockExamMilestoneType, string> = {
  PLACEMENT: "Test đầu vào",
  PERIODIC: "Thi thử định kỳ",
  FINAL: "Thi thử cuối khóa",
};

const PHASE_LABELS: Record<string, string> = {
  NOT_STARTED: "Chưa vào thi",
  LISTENING: "Đang thi Listening",
  READING: "Đang thi Reading",
  SUBMITTED: "Đã nộp bài",
};

const SESSION_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Đã lên lịch",
  LIVE: "Đang diễn ra",
  CLOSED: "Đã đóng",
  ARCHIVED: "Lưu trữ",
};

function formatVnDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${formatVnTime(d)} ${formatVnDate(d)}`;
}

function toIsoFromLocalInput(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const utcShifted = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    utcShifted.getUTCFullYear() !== year ||
    utcShifted.getUTCMonth() !== month - 1 ||
    utcShifted.getUTCDate() !== day
  ) {
    return null;
  }
  return new Date(utcShifted.getTime() - 7 * 60 * 60 * 1000).toISOString();
}

export default function TeacherMockExamsPage() {
  const queryClient = useQueryClient();

  const [courseFilter, setCourseFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [monitorSessionId, setMonitorSessionId] = useState<string | null>(null);

  // Create form state
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [milestoneType, setMilestoneType] = useState<MockExamMilestoneType>("PERIODIC");
  const [milestoneOrder, setMilestoneOrder] = useState("1");
  const [listeningTestId, setListeningTestId] = useState("");
  const [readingTestId, setReadingTestId] = useState("");
  const [listeningMinutes, setListeningMinutes] = useState("30");
  const [readingMinutes, setReadingMinutes] = useState("60");
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [answersUnlockAt, setAnswersUnlockAt] = useState("");
  const [requiresPlacement, setRequiresPlacement] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const coursesQuery = useQuery({
    queryKey: teacherKeys.courses(undefined, undefined, 1),
    queryFn: () => coursesApi.list({ page: 1, limit: 50 }),
  });

  const teacherTestsQuery = useQuery({
    queryKey: examKeys.teacherBankList(undefined, undefined, undefined, 1),
    queryFn: () => teacherExamTestsApi.list({ page: 1, limit: 100 }),
  });

  const mockExamsQuery = useQuery({
    queryKey: mockExamKeys.teacherList(courseFilter || undefined),
    queryFn: () => mockExamsApi.listTeacher(courseFilter || undefined),
    refetchInterval: 30_000,
  });

  const monitorQuery = useQuery({
    queryKey: mockExamKeys.monitor(monitorSessionId ?? "none"),
    queryFn: () => mockExamsApi.getMonitor(monitorSessionId!),
    enabled: Boolean(monitorSessionId),
    refetchInterval: 15_000,
  });

  const courses = useMemo(() => coursesQuery.data?.items ?? [], [coursesQuery.data?.items]);
  const allTests = useMemo(
    () => teacherTestsQuery.data?.items ?? [],
    [teacherTestsQuery.data?.items],
  );
  const listeningTests = useMemo(
    () => allTests.filter((t) => t.skill === "LISTENING"),
    [allTests],
  );
  const readingTests = useMemo(
    () => allTests.filter((t) => t.skill === "READING"),
    [allTests],
  );

  const sessions = useMemo(
    () => mockExamsQuery.data?.items ?? [],
    [mockExamsQuery.data?.items],
  );

  const liveSessions = useMemo(
    () => sessions.filter((s) => s.effectiveStatus === "LIVE"),
    [sessions],
  );

  const timelineGroups = useMemo(() => {
    const map = new Map<string, { courseLabel: string; items: TeacherMockExamItem[] }>();
    for (const s of sessions) {
      const key = s.courseId || "__PLATFORM__";
      const label = s.courseTitle || "Toàn hệ thống (Chung)";
      const group = map.get(key) ?? { courseLabel: label, items: [] };
      group.items.push(s);
      map.set(key, group);
    }
    return Array.from(map.entries()).map(([key, group]) => ({
      key,
      courseLabel: group.courseLabel,
      items: [...group.items].sort((a, b) => a.milestoneOrder - b.milestoneOrder),
    }));
  }, [sessions]);

  const createMutation = useMutation({
    mutationFn: () => {
      const parsedOrder = Number.parseInt(milestoneOrder, 10);
      const parsedLMin = Number.parseInt(listeningMinutes, 10);
      const parsedRMin = Number.parseInt(readingMinutes, 10);
      return mockExamsApi.create({
        title: title.trim(),
        courseId: courseId || null,
        milestoneType,
        milestoneOrder: Number.isFinite(parsedOrder) ? parsedOrder : 1,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: Math.max(60, (Number.isFinite(parsedLMin) ? parsedLMin : 30) * 60),
        readingDurationSeconds: Math.max(60, (Number.isFinite(parsedRMin) ? parsedRMin : 60) * 60),
        opensAt: toIsoFromLocalInput(opensAt),
        closesAt: toIsoFromLocalInput(closesAt),
        answersUnlockAt: toIsoFromLocalInput(answersUnlockAt),
        requiresPlacement,
      });
    },
    onSuccess: () => {
      setCreateOpen(false);
      setTitle("");
      setFormError(null);
      setOpensAt("");
      setClosesAt("");
      setAnswersUnlockAt("");
      void queryClient.invalidateQueries({ queryKey: mockExamKeys.root });
    },
    onError: (err) => {
      setFormError(getFriendlyErrorMessage(err));
    },
  });

  const handleOpenCreate = () => {
    setFormError(null);
    if (!listeningTestId && listeningTests[0]) setListeningTestId(listeningTests[0].id);
    if (!readingTestId && readingTests[0]) setReadingTestId(readingTests[0].id);
    if (!courseId && courseFilter) setCourseId(courseFilter);
    setCreateOpen(true);
  };

  const handleSubmitCreate = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      setFormError("Vui lòng nhập tên kỳ thi thử (ít nhất 2 ký tự).");
      return;
    }
    if (!listeningTestId || !readingTestId) {
      setFormError("Vui lòng chọn cả đề Listening và đề Reading.");
      return;
    }
    setFormError(null);
    createMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Quản lý"
        title="Đề thi thử IELTS"
        subtitle="Thiết lập kỳ thi thử kết hợp Listening + Reading 90 phút, theo dõi Live Monitor thời gian thực và quản lý lộ trình Test đầu vào → Thi thử định kỳ → Cuối khóa."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              onClick={() => void mockExamsQuery.refetch()}
            >
              <RefreshCw className="h-4 w-4" aria-hidden={true} />
              Làm mới
            </Button>
            <Button variant="primary" size="md" onClick={handleOpenCreate}>
              <Plus className="h-4 w-4" aria-hidden={true} />
              Tạo đề thi thử
            </Button>
          </div>
        }
      />

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
          <Users className="h-4 w-4" aria-hidden={true} />
          <span>Lọc theo lớp học</span>
        </div>
        <select
          aria-label="Lọc kỳ thi thử theo lớp"
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
          className="lms-input w-full sm:w-64"
        >
          <option value="">Tất cả lớp học</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title} ({course.code})
            </option>
          ))}
        </select>
      </div>

      {/* Live Monitor: Đang diễn ra */}
      {liveSessions.length > 0 && (
        <section aria-label="Giám sát trực tiếp đang diễn ra" className="space-y-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden={true} />
            <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Đang diễn ra
            </h2>
            <MetaTag variant="accent">{liveSessions.length} kỳ thi LIVE</MetaTag>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {liveSessions.map((session) => {
              const total = Math.max(1, session.enrolledCount);
              const submittedPct = Math.round((session.submittedCount / total) * 100);
              const inProgressPct = Math.round((session.inProgressCount / total) * 100);
              return (
                <Card
                  key={session.id}
                  className="rise-chamfer-16 space-y-4 border border-[var(--brand-primary)] bg-[var(--surface-card)] p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <MetaTag variant="accent">LIVE</MetaTag>
                        <Badge variant="neutral">
                          {MILESTONE_LABELS[session.milestoneType]}
                        </Badge>
                        {session.courseTitle && (
                          <Badge variant="info">{session.courseTitle}</Badge>
                        )}
                      </div>
                      <h3 className="text-base font-semibold text-[var(--text-primary)]">
                        {session.title}
                      </h3>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setMonitorSessionId(session.id)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden={true} />
                      Xem thí sinh
                    </Button>
                  </div>

                  {/* Counter strip: X đã nộp | Y đang thi | Z chưa vào thi */}
                  <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] border border-[var(--border-subtle)] bg-[var(--surface-muted)]">
                    <div className="px-3 py-2.5 text-center">
                      <div className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                        {session.submittedCount}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">đã nộp</div>
                    </div>
                    <div className="px-3 py-2.5 text-center">
                      <div className="text-lg font-bold tabular-nums text-[var(--brand-primary)]">
                        {session.inProgressCount}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">đang thi</div>
                    </div>
                    <div className="px-3 py-2.5 text-center">
                      <div className="text-lg font-bold tabular-nums text-[var(--text-secondary)]">
                        {session.notStartedCount}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">chưa vào thi</div>
                    </div>
                  </div>

                  {/* Segmented flat progress bar */}
                  <div className="h-2 w-full overflow-hidden bg-[var(--surface-muted)]">
                    <div className="flex h-full w-full">
                      <div
                        className="h-full bg-[var(--semantic-pass)] transition-all"
                        style={{ width: `${submittedPct}%` }}
                      />
                      <div
                        className="h-full bg-[var(--brand-primary)] transition-all"
                        style={{ width: `${inProgressPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                    <span>
                      {session.closesAt
                        ? `Đóng: ${formatVnDateTimeShort(session.closesAt)}`
                        : "Không giới hạn hạn đóng"}
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      TB lớp:{" "}
                      {session.averageOverallBand !== null
                        ? `Band ${session.averageOverallBand.toFixed(1)}`
                        : "—"}
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Course Milestone Timeline */}
      <section aria-label="Lộ trình thi thử theo lớp" className="space-y-4">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden={true} />
          <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            Lộ trình kỳ thi thử (Test đầu vào → Định kỳ → Cuối khóa)
          </h2>
        </div>

        <QueryState
          isLoading={mockExamsQuery.isLoading}
          isError={mockExamsQuery.isError}
          error={mockExamsQuery.error}
          isEmpty={timelineGroups.length === 0}
          emptyTitle="Chưa có kỳ thi thử nào"
          emptyDescription="Nhấn 'Tạo đề thi thử' để khởi tạo kỳ thi Listening + Reading 90 phút đầu tiên."
          onRetry={() => void mockExamsQuery.refetch()}
        >
          <div className="space-y-6">
            {timelineGroups.map((group) => (
              <Card
                key={group.key}
                className="space-y-4 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {group.courseLabel}
                  </h3>
                  <MetaTag>{group.items.length} mốc</MetaTag>
                </div>

                <ol className="relative space-y-4 border-l-2 border-[var(--border-subtle)] pl-5">
                  {group.items.map((item) => (
                    <li key={item.id} className="relative">
                      <span
                        aria-hidden={true}
                        className={cn(
                          "absolute -left-[27px] top-1.5 h-3 w-3 border-2 border-[var(--surface-card)]",
                          item.effectiveStatus === "LIVE"
                            ? "bg-[var(--brand-primary)]"
                            : item.effectiveStatus === "CLOSED"
                              ? "bg-[var(--semantic-pass)]"
                              : "bg-[var(--border-strong)]",
                        )}
                      />

                      <div className="flex flex-wrap items-start justify-between gap-3 border border-[var(--border-subtle)] bg-[var(--surface-page)] p-4">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <MetaTag
                              variant={
                                item.milestoneType === "PLACEMENT" ? "accent" : "neutral"
                              }
                            >
                              #{item.milestoneOrder} · {MILESTONE_LABELS[item.milestoneType]}
                            </MetaTag>
                            <Badge
                              variant={
                                item.effectiveStatus === "LIVE"
                                  ? "success"
                                  : item.effectiveStatus === "SCHEDULED"
                                    ? "warning"
                                    : "neutral"
                              }
                            >
                              {SESSION_STATUS_LABELS[item.effectiveStatus] ?? item.effectiveStatus}
                            </Badge>
                            {item.requiresPlacement && (
                              <Badge variant="info">Yêu cầu Test đầu vào</Badge>
                            )}
                          </div>
                          <div className="text-sm font-semibold text-[var(--text-primary)]">
                            {item.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                            <span className="inline-flex items-center gap-1">
                              <Timer className="h-3.5 w-3.5" aria-hidden={true} />
                              {item.opensAt
                                ? `${formatVnDateTimeShort(item.opensAt)} → ${formatVnDateTimeShort(item.closesAt)}`
                                : "Luôn mở"}
                            </span>
                            <span>
                              Mở đáp án:{" "}
                              {item.answersUnlockAt
                                ? formatVnDateTimeShort(item.answersUnlockAt)
                                : "Ngay sau khi nộp"}
                            </span>
                            <span>
                              {item.submittedCount} đã nộp · {item.inProgressCount} đang thi ·{" "}
                              {item.notStartedCount} chưa vào thi
                            </span>
                          </div>
                        </div>

                        <div className="flex min-w-0 flex-wrap items-center gap-3">
                          <div className="text-right">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                              TB Band
                            </div>
                            <div className="text-base font-bold tabular-nums text-[var(--text-primary)]">
                              {item.averageOverallBand !== null
                                ? `Band ${item.averageOverallBand.toFixed(1)}`
                                : "—"}
                            </div>
                          </div>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setMonitorSessionId(item.id)}
                          >
                            Bảng điểm &amp; Giám sát
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              </Card>
            ))}
          </div>
        </QueryState>
      </section>

      {/* Create Modal: Tạo đề thi thử */}
      <ModalDialog
        open={createOpen}
        title="Tạo đề thi thử 90 phút"
        description="Kết hợp 1 đề Listening và 1 đề Reading thành kỳ thi thử chuẩn với khóa đáp án theo lịch."
        size="lg"
        lightDismiss={false}
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleSubmitCreate} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Tên kỳ thi thử *
              </span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Thi thử định kỳ tháng 12 — IELTS 6.5"
                className="lms-input w-full"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Lớp học áp dụng
              </span>
              <select
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="lms-input w-full"
              >
                <option value="">Toàn hệ thống (Chung)</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Loại mốc kỳ thi *
              </span>
              <select
                value={milestoneType}
                onChange={(e) => {
                  const next = e.target.value as MockExamMilestoneType;
                  setMilestoneType(next);
                  setRequiresPlacement(next !== "PLACEMENT");
                  if (next === "PLACEMENT") setMilestoneOrder("0");
                }}
                className="lms-input w-full"
              >
                <option value="PLACEMENT">Test đầu vào</option>
                <option value="PERIODIC">Thi thử định kỳ</option>
                <option value="FINAL">Thi thử cuối khóa</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Đề Listening *
              </span>
              <select
                required
                value={listeningTestId}
                onChange={(e) => setListeningTestId(e.target.value)}
                className="lms-input w-full"
              >
                <option value="">— Chọn đề Listening —</option>
                {listeningTests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.totalQuestions} câu)
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Đề Reading *
              </span>
              <select
                required
                value={readingTestId}
                onChange={(e) => setReadingTestId(e.target.value)}
                className="lms-input w-full"
              >
                <option value="">— Chọn đề Reading —</option>
                {readingTests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.totalQuestions} câu)
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Thứ tự mốc
              </span>
              <input
                type="number"
                min={0}
                value={milestoneOrder}
                onChange={(e) => setMilestoneOrder(e.target.value)}
                className="lms-input w-full"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Listening (phút)
                </span>
                <input
                  type="number"
                  min={1}
                  value={listeningMinutes}
                  onChange={(e) => setListeningMinutes(e.target.value)}
                  className="lms-input w-full"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Reading (phút)
                </span>
                <input
                  type="number"
                  min={1}
                  value={readingMinutes}
                  onChange={(e) => setReadingMinutes(e.target.value)}
                  className="lms-input w-full"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Giờ mở (để trống = luôn mở)
              </span>
              <input
                type="datetime-local"
                value={opensAt}
                onChange={(e) => setOpensAt(e.target.value)}
                className="lms-input w-full"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Giờ đóng
              </span>
              <input
                type="datetime-local"
                value={closesAt}
                onChange={(e) => setClosesAt(e.target.value)}
                className="lms-input w-full"
              />
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Giờ mở khóa đáp án toàn lớp (khóa cả điểm cao trước giờ này)
              </span>
              <input
                type="datetime-local"
                value={answersUnlockAt}
                onChange={(e) => setAnswersUnlockAt(e.target.value)}
                className="lms-input w-full"
              />
            </label>

            <label className="flex cursor-pointer items-center gap-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={requiresPlacement}
                onChange={(e) => setRequiresPlacement(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand-primary)]"
              />
              <span className="text-sm text-[var(--text-primary)]">
                Bắt buộc hoàn thành Test đầu vào trước khi vào thi
              </span>
            </label>
          </div>

          {formError && (
            <div
              role="alert"
              className="border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-3 py-2 text-xs text-[var(--semantic-error)]"
            >
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setCreateOpen(false)}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={createMutation.isPending}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden={true} />
              Tạo kỳ thi thử
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Monitor Slide-over / Modal */}
      <ModalDialog
        open={Boolean(monitorSessionId)}
        title={monitorQuery.data ? `Giám sát — ${monitorQuery.data.title}` : "Giám sát thí sinh"}
        description={
          monitorQuery.data
            ? `${monitorQuery.data.submittedCount} đã nộp | ${monitorQuery.data.inProgressCount} đang thi | ${monitorQuery.data.notStartedCount} chưa vào thi`
            : undefined
        }
        size="lg"
        lightDismiss
        onClose={() => setMonitorSessionId(null)}
      >
        <QueryState
          isLoading={monitorQuery.isLoading}
          isError={monitorQuery.isError}
          error={monitorQuery.error}
          isEmpty={!monitorQuery.data}
          emptyTitle="Chưa có dữ liệu giám sát"
          emptyDescription="Vui lòng thử làm mới."
          onRetry={() => void monitorQuery.refetch()}
        >
          {monitorQuery.data && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-3 text-center">
                  <div className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                    {monitorQuery.data.enrolledCount}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">Tổng sĩ số</div>
                </div>
                <div className="border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-3 text-center">
                  <div className="text-lg font-bold tabular-nums text-[var(--semantic-pass)]">
                    {monitorQuery.data.submittedCount}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">Đã nộp</div>
                </div>
                <div className="border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-3 text-center">
                  <div className="text-lg font-bold tabular-nums text-[var(--brand-primary)]">
                    {monitorQuery.data.inProgressCount}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">Đang thi</div>
                </div>
                <div className="border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-3 text-center">
                  <div className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                    {monitorQuery.data.averageOverallBand !== null
                      ? `Band ${monitorQuery.data.averageOverallBand.toFixed(1)}`
                      : "—"}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">TB lớp</div>
                </div>
              </div>

              <div className="overflow-x-auto border border-[var(--border-subtle)]">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-muted)] uppercase tracking-[0.05em] text-[var(--text-secondary)]">
                      <th className="px-3 py-2.5">Học viên</th>
                      <th className="px-3 py-2.5">Trạng thái</th>
                      <th className="px-3 py-2.5">Listening</th>
                      <th className="px-3 py-2.5">Reading</th>
                      <th className="px-3 py-2.5">Overall</th>
                      <th className="px-3 py-2.5">Hoàn thành</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {monitorQuery.data.students.map((stu) => (
                      <tr key={stu.studentId}>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {stu.fullName}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {stu.email}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              stu.phase === "SUBMITTED"
                                ? "success"
                                : stu.phase === "NOT_STARTED"
                                  ? "neutral"
                                  : "info"
                            }
                          >
                            {PHASE_LABELS[stu.phase] ?? stu.phase}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[var(--text-primary)]">
                          {stu.listeningBand !== null
                            ? `Band ${stu.listeningBand.toFixed(1)} (${stu.listeningCorrectCount ?? "—"}/${stu.listeningTotalQuestions ?? 40})`
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[var(--text-primary)]">
                          {stu.readingBand !== null
                            ? `Band ${stu.readingBand.toFixed(1)} (${stu.readingCorrectCount ?? "—"}/${stu.readingTotalQuestions ?? 40})`
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 font-bold tabular-nums text-[var(--brand-primary)]">
                          {stu.overallBand !== null
                            ? `Band ${stu.overallBand.toFixed(1)}`
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[var(--text-secondary)]">
                          {formatVnDateTimeShort(stu.completedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </QueryState>
      </ModalDialog>
    </div>
  );
}
