"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarClock,
  Clock,
  FileCheck2,
  Headphones,
  Image as ImageIcon,
  Layers,
  Lock,
  PlayCircle,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
} from "lucide-react";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  MetaTag,
  ModalDialog,
  PageHeader,
  QueryState,
  SearchInput,
  StatusBadge,
  Tabs,
} from "@/components/ui";
import { examAttemptsApi, examTestsApi, mockExamsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage, normalizeApiError } from "@/lib/api/error";
import { examKeys, mockExamKeys } from "@/lib/api/query-keys";
import type {
  ExamAttemptSummaryItem,
  ExamMode,
  ExamSkill,
  ExamTestSummary,
  MockExamMilestoneType,
  StudentMockExamItem,
} from "@/lib/api/types";
import { isSafeMediaOrDiagramUrl } from "@/lib/sanitize/html";
import { useNowMs } from "@/lib/time/use-now";
import { formatVnDate, formatVnTime } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

type HubTab = "practice" | "forecast" | "mock";
type SkillFilter = "ALL" | ExamSkill;

const DIFFICULTY_LABELS: Record<string, string> = {
  FOUNDATION: "Nền tảng (5.0–5.5)",
  INTERMEDIATE: "Trung cấp (6.0)",
  TARGET_65: "Mục tiêu 6.5",
  TARGET_75_PLUS: "Nâng cao 7.5+",
};

const MILESTONE_LABELS: Record<MockExamMilestoneType, string> = {
  PLACEMENT: "Test đầu vào",
  PERIODIC: "Thi thử định kỳ",
  FINAL: "Thi thử cuối khóa",
};

function formatVnDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${formatVnTime(d)} ${formatVnDate(d)}`;
}

function formatCountdown(targetMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  if (days > 0) return `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatSkillLabel(skill: ExamSkill): string {
  switch (skill) {
    case "READING":
      return "Reading";
    case "LISTENING":
      return "Listening";
    case "VOCABULARY":
      return "Vocabulary";
    case "GRAMMAR":
      return "Grammar";
  }
}

function StudentPracticeLibraryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get("tab");
  const resolvedInitialTab: HubTab =
    initialTabParam === "forecast" || initialTabParam === "mock"
      ? initialTabParam
      : "practice";

  const [activeTab, setActiveTab] = useState<HubTab>(resolvedInitialTab);
  const [prevUrlTabParam, setPrevUrlTabParam] = useState(initialTabParam);
  if (prevUrlTabParam !== initialTabParam) {
    setPrevUrlTabParam(initialTabParam);
    setActiveTab(resolvedInitialTab);
  }
  const [search, setSearch] = useState("");
  const [skillFilter, setSkillFilter] = useState<SkillFilter>("ALL");
  const [modeFilter, setModeFilter] = useState<"" | ExamMode>("");
  const [difficulty, setDifficulty] = useState("");

  // Drawer state: Chi tiết đề
  const [selectedTest, setSelectedTest] = useState<ExamTestSummary | null>(null);
  const [drawerMode, setDrawerMode] = useState<ExamMode>("FULL");
  const [drawerPartId, setDrawerPartId] = useState<string>("");
  const [drawerUntimed, setDrawerUntimed] = useState<boolean>(false);
  const [conflictAttemptId, setConflictAttemptId] = useState<string | null>(null);

  // Modal state: Xem ảnh dự đoán
  const [forecastPreviewTest, setForecastPreviewTest] = useState<ExamTestSummary | null>(null);

  // Error feedback for Mock Exam start
  const [mockError, setMockError] = useState<string | null>(null);

  // Live clock (avoid bare Date.now() during render)
  const nowMs = useNowMs(1000);

  const catalogQuery = useQuery({
    queryKey: examKeys.catalog(undefined, undefined, undefined, undefined),
    queryFn: () => examTestsApi.list({ limit: 50 }),
  });

  const attemptsQuery = useQuery({
    queryKey: examKeys.attemptList(undefined, undefined),
    queryFn: () => examAttemptsApi.list({ page: 1, limit: 50 }),
  });

  const mockExamsQuery = useQuery({
    queryKey: mockExamKeys.studentList,
    queryFn: () => mockExamsApi.listStudent(),
  });

  const allTests = useMemo(() => catalogQuery.data?.items ?? [], [catalogQuery.data?.items]);
  const allAttempts = useMemo(() => attemptsQuery.data?.items ?? [], [attemptsQuery.data?.items]);
  const mockExams = useMemo(() => mockExamsQuery.data?.items ?? [], [mockExamsQuery.data?.items]);

  const inProgressAttempt = useMemo<ExamAttemptSummaryItem | null>(() => {
    return (
      allAttempts.find((a) => a.status === "IN_PROGRESS") ?? null
    );
  }, [allAttempts]);

  const bestAttemptByTest = useMemo(() => {
    const map = new Map<string, { scorePercent: number | null; passed: boolean; count: number; lastAttemptId: string; status: string }>();
    for (const att of allAttempts) {
      const existing = map.get(att.testId);
      const score = att.scorePercent ?? null;
      if (!existing) {
        map.set(att.testId, {
          scorePercent: score,
          passed: Boolean(att.passed),
          count: 1,
          lastAttemptId: att.attemptId,
          status: att.status,
        });
      } else {
        existing.count += 1;
        if (score !== null && (existing.scorePercent === null || score > existing.scorePercent)) {
          existing.scorePercent = score;
          existing.lastAttemptId = att.attemptId;
        }
        if (att.passed) existing.passed = true;
      }
    }
    return map;
  }, [allAttempts]);

  const normalizedSearch = search.trim().toLowerCase();

  const practiceTests = useMemo(() => {
    return allTests.filter((test) => {
      if (test.purpose === "FORECAST" || test.purpose === "MOCK_EXAM") return false;
      if (skillFilter !== "ALL" && test.skill !== skillFilter) return false;
      if (modeFilter) {
        const modes =
          Array.isArray(test.allowedModes) && test.allowedModes.length > 0
            ? test.allowedModes
            : ["PART", "FULL"];
        if (!modes.includes(modeFilter)) return false;
      }
      if (difficulty && (test.difficulty || "TARGET_65") !== difficulty) return false;
      if (normalizedSearch) {
        const hitTitle = test.title.toLowerCase().includes(normalizedSearch);
        const hitSub = test.subtitle?.toLowerCase().includes(normalizedSearch) ?? false;
        const hitTags = (test.tags ?? []).some((t) => t.toLowerCase().includes(normalizedSearch));
        if (!hitTitle && !hitSub && !hitTags) return false;
      }
      return true;
    });
  }, [allTests, skillFilter, modeFilter, difficulty, normalizedSearch]);

  const listeningPracticeTests = useMemo(
    () => practiceTests.filter((t) => t.skill === "LISTENING"),
    [practiceTests],
  );
  const readingPracticeTests = useMemo(
    () => practiceTests.filter((t) => t.skill === "READING"),
    [practiceTests],
  );
  const otherPracticeTests = useMemo(
    () => practiceTests.filter((t) => t.skill === "VOCABULARY" || t.skill === "GRAMMAR"),
    [practiceTests],
  );

  const forecastGroups = useMemo(() => {
    const filtered = allTests.filter((test) => {
      if (test.purpose !== "FORECAST") return false;
      if (normalizedSearch) {
        const hitTitle = test.title.toLowerCase().includes(normalizedSearch);
        const hitQuarter = test.forecastQuarter?.toLowerCase().includes(normalizedSearch) ?? false;
        const hitTags = (test.tags ?? []).some((t) => t.toLowerCase().includes(normalizedSearch));
        if (!hitTitle && !hitQuarter && !hitTags) return false;
      }
      return true;
    });

    const groups = new Map<string, ExamTestSummary[]>();
    for (const test of filtered) {
      const key = test.forecastQuarter?.trim() || "Khác";
      const list = groups.get(key) ?? [];
      list.push(test);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [allTests, normalizedSearch]);

  const filteredMockExams = useMemo(() => {
    if (!normalizedSearch) return mockExams;
    return mockExams.filter(
      (item) =>
        item.title.toLowerCase().includes(normalizedSearch) ||
        (item.courseTitle?.toLowerCase().includes(normalizedSearch) ?? false) ||
        item.listeningTestTitle.toLowerCase().includes(normalizedSearch) ||
        item.readingTestTitle.toLowerCase().includes(normalizedSearch),
    );
  }, [mockExams, normalizedSearch]);

  const blockingPlacementTarget = useMemo(() => {
    const blocked = mockExams.find((item) => item.placementRequired && item.placementSessionId);
    if (!blocked) return null;
    return {
      sessionId: blocked.placementSessionId!,
      title: blocked.placementSessionTitle || "Test đầu vào",
    };
  }, [mockExams]);

  const startPracticeMutation = useMutation({
    mutationFn: async (payload: {
      testId: string;
      mode: ExamMode;
      partId?: string | null;
      untimed: boolean;
    }) => {
      return examAttemptsApi.start({
        testId: payload.testId,
        mode: payload.mode,
        partId: payload.mode === "PART" ? payload.partId : null,
        untimed: payload.untimed,
      });
    },
    onSuccess: (attempt) => {
      setSelectedTest(null);
      setConflictAttemptId(null);
      router.push(`/student/exam/${encodeURIComponent(attempt.attemptId)}`);
    },
    onError: (err) => {
      const normalized = normalizeApiError(err);
      const details = normalized.details as { attemptId?: string } | undefined;
      if (normalized.code === "ATTEMPT_ALREADY_IN_PROGRESS" && details?.attemptId) {
        setConflictAttemptId(details.attemptId);
      }
    },
  });

  const startMockMutation = useMutation({
    mutationFn: (sessionId: string) => mockExamsApi.start(sessionId),
    onMutate: () => {
      setMockError(null);
    },
    onSuccess: (res) => {
      router.push(`/student/exam/${encodeURIComponent(res.attempt.attemptId)}`);
    },
    onError: (err) => {
      setMockError(getFriendlyErrorMessage(err));
    },
  });

  const openTestDrawer = (test: ExamTestSummary) => {
    setSelectedTest(test);
    setConflictAttemptId(null);
    startPracticeMutation.reset();
    const defaultMode: ExamMode =
      test.allowedModes?.includes("FULL")
        ? "FULL"
        : test.allowedModes?.includes("PART")
          ? "PART"
          : "FULL";
    setDrawerMode(defaultMode);
    setDrawerPartId(test.parts[0]?.id ?? "");
    setDrawerUntimed(false);
  };

  const safeForecastImages = useMemo(() => {
    if (!forecastPreviewTest?.forecastImageUrls) return [];
    return forecastPreviewTest.forecastImageUrls.filter((url) => isSafeMediaOrDiagramUrl(url));
  }, [forecastPreviewTest]);

  const recentSubmittedAttempts = useMemo(
    () => allAttempts.filter((a) => a.status !== "IN_PROGRESS").slice(0, 6),
    [allAttempts],
  );

  const renderPracticeTable = (
    heading: string,
    icon: "listening" | "reading" | "quiz",
    items: ExamTestSummary[],
  ) => {
    if (items.length === 0) return null;
    return (
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          {icon === "listening" ? (
            <Headphones className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden={true} />
          ) : icon === "reading" ? (
            <BookOpen className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden={true} />
          ) : (
            <Sparkles className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden={true} />
          )}
          <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {heading}
          </h2>
          <MetaTag>{items.length} đề</MetaTag>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-muted)] text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                <th className="px-4 py-3">Đề thi</th>
                <th className="px-4 py-3">Cấu trúc</th>
                <th className="px-4 py-3">Thời lượng</th>
                <th className="px-4 py-3">Của bạn</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {items.map((test) => {
                const stats = bestAttemptByTest.get(test.id);
                const minutes = Math.round(test.totalDurationSeconds / 60);
                const isQuiz = test.skill === "VOCABULARY" || test.skill === "GRAMMAR";
                return (
                  <tr
                    key={test.id}
                    className="transition-colors hover:bg-[var(--surface-muted)]"
                  >
                    <td className="px-4 py-3.5">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                            <Link
                              href={`/student/practice/${encodeURIComponent(test.id)}`}
                              className="rise-link hover:text-[var(--brand-primary)]"
                            >
                              {test.title}
                            </Link>
                          </h3>
                          {test.difficulty && !isQuiz && (
                            <Badge variant="neutral">
                              {DIFFICULTY_LABELS[test.difficulty] ?? test.difficulty}
                            </Badge>
                          )}
                        </div>
                        {test.subtitle && (
                          <p className="text-xs text-[var(--text-secondary)]">{test.subtitle}</p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)] tabular-nums">
                      {isQuiz
                        ? `${test.totalQuestions} câu trắc nghiệm`
                        : `${test.partCount} ${test.skill === "READING" ? "Passage" : "Section"} · ${test.totalQuestions} câu`}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)] tabular-nums">
                      {minutes > 0 ? `${minutes} phút` : "Không giới hạn"}
                    </td>
                    <td className="px-4 py-3.5">
                      {stats ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {stats.scorePercent !== null ? `${stats.scorePercent}%` : "Đang làm"}
                          </span>
                          <Badge variant={stats.passed ? "success" : "neutral"}>
                            {stats.count} lượt
                          </Badge>
                        </div>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">Chưa làm</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        {test.skill === "LISTENING" && (
                          <Link
                            href={`/student/dictation?sourceTestId=${encodeURIComponent(test.id)}`}
                            className={buttonVariants({ variant: "secondary", size: "sm" })}
                          >
                            Nghe chép
                          </Link>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          className="min-w-28 border-[var(--text-primary)] text-sm font-semibold"
                          aria-label={`${stats ? "Làm lại" : "Làm bài"} · Chi tiết đề ${test.title}`}
                          onClick={() => openTestDrawer(test)}
                        >
                          {stats ? "Làm lại" : "Làm bài"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  const renderMockExamCard = (item: StudentMockExamItem) => {
    const openMs = item.opensAt ? Date.parse(item.opensAt) : null;
    const closeMs = item.closesAt ? Date.parse(item.closesAt) : null;
    const isBeforeOpen = openMs !== null && nowMs < openMs;
    const isClosed = closeMs !== null && nowMs >= closeMs;
    const isSubmitted = item.participation?.phase === "SUBMITTED";
    const isInProgress =
      item.participation?.phase === "LISTENING" || item.participation?.phase === "READING";
    const activeLegAttemptId =
      item.participation?.phase === "READING"
        ? item.participation.readingAttemptId
        : item.participation?.listeningAttemptId;
    const unlockMs = item.answersUnlockAt ? Date.parse(item.answersUnlockAt) : null;
    const answersUnlocked = unlockMs === null || nowMs >= unlockMs;

    return (
      <Card
        key={item.id}
        className="rise-chamfer-16 space-y-4 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <MetaTag variant={item.milestoneType === "PLACEMENT" ? "accent" : "neutral"}>
                {MILESTONE_LABELS[item.milestoneType]}
              </MetaTag>
              {item.courseTitle && <Badge variant="neutral">{item.courseTitle}</Badge>}
              {isSubmitted ? (
                <Badge variant="success">Đã nộp bài</Badge>
              ) : isInProgress ? (
                <Badge variant="info">
                  Đang thi ({item.participation?.phase === "READING" ? "Reading" : "Listening"})
                </Badge>
              ) : isClosed ? (
                <Badge variant="neutral">Đã đóng</Badge>
              ) : isBeforeOpen ? (
                <Badge variant="warning">Chưa mở</Badge>
              ) : (
                <Badge variant="success">Đang mở</Badge>
              )}
            </div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{item.title}</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Listening ({Math.round(item.listeningDurationSeconds / 60)}p): {item.listeningTestTitle}
              {" · "}
              Reading ({Math.round(item.readingDurationSeconds / 60)}p): {item.readingTestTitle}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isSubmitted && item.participation ? (
              <div className="flex items-center gap-3">
                <div className="border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3 py-1.5 text-right">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                    Overall Band
                  </div>
                  <div className="text-lg font-bold tabular-nums text-[var(--brand-primary)]">
                    {item.participation.overallBand !== null
                      ? `Band ${item.participation.overallBand.toFixed(1)}`
                      : "—"}
                  </div>
                </div>
                {answersUnlocked &&
                (item.participation.listeningAttemptId || item.participation.readingAttemptId) ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {item.participation.listeningAttemptId && (
                      <Link
                        href={`/student/exam/${encodeURIComponent(item.participation.listeningAttemptId)}/result`}
                        className={buttonVariants({ variant: "secondary", size: "sm" })}
                      >
                        Đáp án Listening
                      </Link>
                    )}
                    {item.participation.readingAttemptId && (
                      <Link
                        href={`/student/exam/${encodeURIComponent(item.participation.readingAttemptId)}/result`}
                        className={buttonVariants({ variant: "primary", size: "sm" })}
                      >
                        Đáp án Reading
                      </Link>
                    )}
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)]">
                    <Lock className="h-3.5 w-3.5" aria-hidden={true} />
                    Mở đáp án lúc {formatVnDateTimeShort(item.answersUnlockAt)}
                  </span>
                )}
              </div>
            ) : isInProgress && item.milestoneType === "PLACEMENT" ? (
              <Button
                variant="primary"
                size="sm"
                disabled={startMockMutation.isPending}
                onClick={() => startMockMutation.mutate(item.id)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
                Làm tiếp ({item.participation?.phase === "READING" ? "Reading" : "Listening"})
              </Button>
            ) : isInProgress && activeLegAttemptId ? (
              <Link
                href={`/student/exam/${encodeURIComponent(activeLegAttemptId)}`}
                className={buttonVariants({ variant: "primary", size: "sm" })}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
                Làm tiếp ({item.participation?.phase === "READING" ? "Reading" : "Listening"})
              </Link>
            ) : item.placementRequired ? (
              <Button variant="secondary" size="sm" disabled>
                <Lock className="h-3.5 w-3.5" aria-hidden={true} />
                Cần Test đầu vào
              </Button>
            ) : isBeforeOpen && openMs !== null ? (
              <span className="inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-3 py-2 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                <CalendarClock className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden={true} />
                Mở sau {formatCountdown(openMs, nowMs)}
              </span>
            ) : isClosed ? (
              <Button variant="secondary" size="sm" disabled>
                Đã hết hạn thi
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={startMockMutation.isPending}
                onClick={() => startMockMutation.mutate(item.id)}
              >
                <PlayCircle className="h-3.5 w-3.5" aria-hidden={true} />
                Vào thi
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1">
            <Timer className="h-3.5 w-3.5" aria-hidden={true} />
            {item.opensAt
              ? `Mở: ${formatVnDateTimeShort(item.opensAt)}`
              : "Luôn mở (làm bất cứ lúc nào)"}
          </span>
          {item.closesAt && (
            <span>Đóng: {formatVnDateTimeShort(item.closesAt)}</span>
          )}
          {item.answersUnlockAt ? (
            <span className="inline-flex items-center gap-1">
              <Lock className="h-3 w-3" aria-hidden={true} />
              Mở đáp án: {formatVnDateTimeShort(item.answersUnlockAt)}
            </span>
          ) : (
            <span>Mở đáp án ngay sau khi nộp</span>
          )}
          {isSubmitted && item.participation && (
            <span className="font-medium tabular-nums text-[var(--text-primary)]">
              L: {item.participation.listeningCorrectCount ?? "—"}/{item.participation.listeningTotalQuestions ?? 40}{" "}
              ({item.participation.listeningBand !== null ? `Band ${item.participation.listeningBand.toFixed(1)}` : "—"})
              {" · "}
              R: {item.participation.readingCorrectCount ?? "—"}/{item.participation.readingTotalQuestions ?? 40}{" "}
              ({item.participation.readingBand !== null ? `Band ${item.participation.readingBand.toFixed(1)}` : "—"})
            </span>
          )}
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Luyện thi"
        title="IELTS"
      />

      {/* Resume Banner: Đang làm dở */}
      {inProgressAttempt && (
        <div
          role="region"
          aria-label="Bài thi đang làm dở"
          className="rise-chamfer-16 flex flex-wrap items-center justify-between gap-4 bg-[var(--surface-muted)] p-6"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <MetaTag variant="accent">Đang làm dở</MetaTag>
              <Badge variant="neutral">{formatSkillLabel(inProgressAttempt.skill)}</Badge>
              <Badge variant="neutral">
                {inProgressAttempt.mode === "FULL" ? "Full đề" : "Từng Part"}
              </Badge>
            </div>
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {inProgressAttempt.testTitle}
            </p>
            <p className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
              {inProgressAttempt.expiresAt
                ? Date.parse(inProgressAttempt.expiresAt) > nowMs
                  ? `Còn lại ${formatCountdown(Date.parse(inProgressAttempt.expiresAt), nowMs)}`
                  : "Đã hết giờ — nhấn để hoàn tất nộp bài"
                : "Chế độ không tính thời gian"}
            </p>
          </div>
          <Link
            href={`/student/exam/${encodeURIComponent(inProgressAttempt.attemptId)}`}
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <RotateCcw className="h-4 w-4" aria-hidden={true} />
            Làm tiếp
          </Link>
        </div>
      )}

      {/* Search + 3 RISE 4.0 Tabs */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            ariaLabel="Danh mục luyện thi IELTS"
            items={[
              { id: "practice", label: "Đề luyện tập" },
              { id: "forecast", label: "Đề dự đoán" },
              { id: "mock", label: "Đề thi thử" },
            ]}
            value={activeTab}
            hasPanels={false}
            onChange={(id) => setActiveTab(id as HubTab)}
          />
          <div className="w-full lg:w-72">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Tìm theo tên đề, chủ đề..."
            />
          </div>
        </div>

        {/* TAB 1: Đề luyện tập */}
        {activeTab === "practice" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc kỹ năng">
                {(["ALL", "LISTENING", "READING", "VOCABULARY", "GRAMMAR"] as SkillFilter[]).map(
                  (sk) => {
                    const active = skillFilter === sk;
                    return (
                      <button
                        key={sk}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSkillFilter(sk)}
                        className={cn(
                          "cursor-pointer border px-3 py-1.5 text-xs font-semibold transition-colors",
                          active
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                            : "border-[var(--border-subtle)] bg-[var(--surface-page)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                        )}
                      >
                        {sk === "ALL" ? "Tất cả" : formatSkillLabel(sk)}
                      </button>
                    );
                  },
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Lọc theo chế độ"
                  value={modeFilter}
                  onChange={(e) => setModeFilter(e.target.value as "" | ExamMode)}
                  className="lms-input w-full sm:w-48"
                >
                  <option value="">Tất cả chế độ</option>
                  <option value="PART">Hỗ trợ luyện từng Part</option>
                  <option value="FULL">Hỗ trợ Full Test</option>
                </select>
                <select
                  aria-label="Lọc theo độ khó"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                  className="lms-input w-full sm:w-48"
                >
                  <option value="">Mọi trình độ</option>
                  <option value="FOUNDATION">Nền tảng (5.0–5.5)</option>
                  <option value="INTERMEDIATE">Trung cấp (6.0)</option>
                  <option value="TARGET_65">Mục tiêu 6.5</option>
                  <option value="TARGET_75_PLUS">Nâng cao 7.5+</option>
                </select>
              </div>
            </div>

            <QueryState
              isLoading={catalogQuery.isLoading}
              isError={catalogQuery.isError}
              error={catalogQuery.error}
              isEmpty={practiceTests.length === 0}
              emptyTitle="Chưa có đề luyện tập phù hợp"
              emptyDescription="Thử đổi từ khóa tìm kiếm hoặc chọn kỹ năng khác."
              onRetry={() => void catalogQuery.refetch()}
            >
              <div className="student-panel student-library space-y-8">
                {renderPracticeTable("IELTS Listening", "listening", listeningPracticeTests)}
                {renderPracticeTable("IELTS Reading", "reading", readingPracticeTests)}
                {renderPracticeTable("Vocabulary & Grammar", "quiz", otherPracticeTests)}
              </div>
            </QueryState>
          </div>
        )}

        {/* TAB 2: Đề dự đoán */}
        {activeTab === "forecast" && (
          <QueryState
            isLoading={catalogQuery.isLoading}
            isError={catalogQuery.isError}
            error={catalogQuery.error}
            isEmpty={forecastGroups.length === 0}
            emptyTitle="Chưa có bộ đề dự đoán"
            emptyDescription="Các đề dự đoán theo quý do giáo viên xuất bản sẽ hiển thị tại đây."
            onRetry={() => void catalogQuery.refetch()}
          >
            <div className="space-y-6">
              {forecastGroups.map(([quarter, tests]) => (
                <section key={quarter} className="space-y-3">
                  <div className="flex items-center gap-2">
                    <MetaTag variant="accent">{quarter}</MetaTag>
                    <span className="text-xs text-[var(--text-secondary)]">
                      {tests.length} đề dự đoán
                    </span>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    {tests.map((test) => {
                      const validImageCount = (test.forecastImageUrls ?? []).filter((url) =>
                        isSafeMediaOrDiagramUrl(url),
                      ).length;
                      return (
                        <Card
                          key={test.id}
                          className="rise-chamfer-16 flex flex-col justify-between gap-4 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
                        >
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="info">{formatSkillLabel(test.skill)}</Badge>
                              {test.forecastQuarter && (
                                <MetaTag variant="accent">{test.forecastQuarter}</MetaTag>
                              )}
                            </div>
                            <h3 className="text-base font-semibold text-[var(--text-primary)]">
                              {test.title}
                            </h3>
                            <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                <Layers className="h-3.5 w-3.5" aria-hidden={true} />
                                {test.totalQuestions} câu
                              </span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5" aria-hidden={true} />
                                {test.totalDurationSeconds ? Math.round(test.totalDurationSeconds / 60) + " phút" : "Không giới hạn"}
                              </span>
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
                            {validImageCount > 0 && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setForecastPreviewTest(test)}
                              >
                                <ImageIcon className="h-3.5 w-3.5" aria-hidden={true} />
                                Xem ảnh dự đoán ({validImageCount})
                              </Button>
                            )}
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => openTestDrawer(test)}
                            >
                              <PlayCircle className="h-3.5 w-3.5" aria-hidden={true} />
                              Làm bài
                            </Button>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </QueryState>
        )}

        {/* TAB 3: Đề thi thử (90 phút L+R) */}
        {activeTab === "mock" && (
          <div className="space-y-4">
            {blockingPlacementTarget && (
              <div
                role="alert"
                className="rise-chamfer-16 flex flex-wrap items-center justify-between gap-4 border border-[var(--brand-primary)] bg-[var(--surface-muted)] px-5 py-4"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-primary)]"
                    aria-hidden={true}
                  />
                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      Cần hoàn thành Test đầu vào trước khi vào thi thử định kỳ
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Hãy hoàn tất bài <strong>{blockingPlacementTarget.title}</strong> (Listening 30 phút + Reading 60 phút) để mở khóa các kỳ thi thử tiếp theo.
                    </p>
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={startMockMutation.isPending}
                  onClick={() => startMockMutation.mutate(blockingPlacementTarget.sessionId)}
                >
                  Làm Test đầu vào ngay
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden={true} />
                </Button>
              </div>
            )}

            {mockError && (
              <div
                role="alert"
                className="border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-4 py-3 text-sm text-[var(--semantic-error)]"
              >
                {mockError}
              </div>
            )}

            <QueryState
              isLoading={mockExamsQuery.isLoading}
              isError={mockExamsQuery.isError}
              error={mockExamsQuery.error}
              isEmpty={filteredMockExams.length === 0}
              emptyTitle="Chưa có kỳ thi thử nào"
              emptyDescription="Khi giáo viên lên lịch kỳ thi thử 90 phút cho lớp học của bạn, kỳ thi sẽ xuất hiện tại đây."
              onRetry={() => void mockExamsQuery.refetch()}
            >
              <div className="space-y-4">
                {filteredMockExams.map((item) => renderMockExamCard(item))}
              </div>
            </QueryState>
          </div>
        )}
      </div>

      {/* Recent submitted attempts */}
      {recentSubmittedAttempts.length > 0 && (
        <section aria-label="Lịch sử làm bài gần đây" className="student-panel space-y-3">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden={true} />
            <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Lượt thi gần đây
            </h2>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] bg-[var(--surface-card)]">
            {recentSubmittedAttempts.map((item) => (
              <div
                key={item.attemptId}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-[var(--text-primary)]">
                    {item.testTitle}
                  </span>
                  <Badge variant="neutral">{formatSkillLabel(item.skill)}</Badge>
                  <Badge variant="neutral">
                    {item.mode === "FULL" ? "Full đề" : "Từng Part"}
                  </Badge>
                  <StatusBadge status={item.passed ? "passed" : "submitted"} />
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                    {item.scorePercent !== null && item.scorePercent !== undefined
                      ? `${item.scorePercent}%`
                      : "—"}
                  </span>
                  <Link
                    href={`/student/exam/${encodeURIComponent(item.attemptId)}/result`}
                    className={buttonVariants({ variant: "secondary", size: "sm" })}
                  >
                    Xem kết quả
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Slide-over Drawer: Chi tiết đề (Full/Part + Timed/Untimed) */}
      <ModalDialog
        open={Boolean(selectedTest)}
        title={selectedTest ? `Chi tiết đề — ${selectedTest.title}` : "Chi tiết đề"}
        description={
          selectedTest
            ? `${formatSkillLabel(selectedTest.skill)} · ${selectedTest.totalQuestions} câu · ${selectedTest.totalDurationSeconds ? Math.round(selectedTest.totalDurationSeconds / 60) + " phút" : "Không giới hạn"}`
            : undefined
        }
        size="drawer-right"
        lightDismiss
        onClose={() => {
          setSelectedTest(null);
          setConflictAttemptId(null);
        }}
      >
        {selectedTest && (
          <div className="space-y-6">
            <div className="space-y-2 border-b border-[var(--border-subtle)] pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="info">{formatSkillLabel(selectedTest.skill)}</Badge>
                {selectedTest.purpose === "FORECAST" && selectedTest.forecastQuarter && (
                  <MetaTag variant="accent">{selectedTest.forecastQuarter}</MetaTag>
                )}
                {selectedTest.difficulty && (
                  <Badge variant="neutral">
                    {DIFFICULTY_LABELS[selectedTest.difficulty] ?? selectedTest.difficulty}
                  </Badge>
                )}
              </div>
              {selectedTest.subtitle && (
                <p className="text-sm text-[var(--text-secondary)]">{selectedTest.subtitle}</p>
              )}
            </div>

            {/* Scope choice: Full đề vs Từng Part */}
            {selectedTest.skill !== "VOCABULARY" && selectedTest.skill !== "GRAMMAR" && (
              <fieldset className="space-y-3">
                <legend className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Phạm vi làm bài
                </legend>
                <div className="grid grid-cols-2 gap-3">
                  <label
                    className={cn(
                      "flex cursor-pointer items-center gap-2 border p-3 text-sm font-medium transition-colors",
                      drawerMode === "FULL"
                        ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] text-[var(--text-secondary)]",
                    )}
                  >
                    <input
                      type="radio"
                      name="drawer-mode"
                      value="FULL"
                      checked={drawerMode === "FULL"}
                      onChange={() => setDrawerMode("FULL")}
                      className="accent-[var(--brand-primary)]"
                    />
                    Full đề
                  </label>
                  <label
                    className={cn(
                      "flex cursor-pointer items-center gap-2 border p-3 text-sm font-medium transition-colors",
                      drawerMode === "PART"
                        ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] text-[var(--text-secondary)]",
                    )}
                  >
                    <input
                      type="radio"
                      name="drawer-mode"
                      value="PART"
                      checked={drawerMode === "PART"}
                      disabled={selectedTest.parts.length === 0}
                      onChange={() => {
                        setDrawerMode("PART");
                        if (!drawerPartId && selectedTest.parts[0]) {
                          setDrawerPartId(selectedTest.parts[0].id);
                        }
                      }}
                      className="accent-[var(--brand-primary)]"
                    />
                    Từng Part
                  </label>
                </div>

                {drawerMode === "PART" && selectedTest.parts.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {selectedTest.parts.map((part) => (
                      <label
                        key={part.id}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 border px-3 py-2.5 text-xs transition-colors",
                          drawerPartId === part.id
                            ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] text-[var(--text-secondary)]",
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="drawer-part"
                            value={part.id}
                            checked={drawerPartId === part.id}
                            onChange={() => setDrawerPartId(part.id)}
                            className="accent-[var(--brand-primary)]"
                          />
                          <span className="font-semibold">{part.title}</span>
                        </span>
                        <span className="tabular-nums">{part.questionCount} câu</span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            )}

            {/* Timer mode choice: Timed vs Untimed */}
            <fieldset className="space-y-3">
              <legend className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                Chế độ thời gian
              </legend>
              <div className="space-y-2">
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 border p-3 text-sm transition-colors",
                    !drawerUntimed
                      ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]",
                  )}
                >
                  <input
                    type="radio"
                    name="drawer-timer"
                    checked={!drawerUntimed}
                    onChange={() => setDrawerUntimed(false)}
                    className="mt-0.5 accent-[var(--brand-primary)]"
                  />
                  <div>
                    <div className="font-semibold">Thi thật (Tính giờ)</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Tự động đếm ngược và nộp bài khi hết giờ.
                    </div>
                  </div>
                </label>

                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 border p-3 text-sm transition-colors",
                    drawerUntimed
                      ? "border-[var(--brand-primary)] bg-[var(--surface-muted)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]",
                  )}
                >
                  <input
                    type="radio"
                    name="drawer-timer"
                    checked={drawerUntimed}
                    onChange={() => setDrawerUntimed(true)}
                    className="mt-0.5 accent-[var(--brand-primary)]"
                  />
                  <div>
                    <div className="font-semibold">Không tính thời gian</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Phù hợp để luyện kỹ năng đọc hiểu / nghe sâu không áp lực đồng hồ.
                    </div>
                  </div>
                </label>
              </div>
            </fieldset>

            {startPracticeMutation.isError && (
              <div
                role="alert"
                className="space-y-2 border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-4 py-3 text-xs text-[var(--semantic-error)]"
              >
                <p>{getFriendlyErrorMessage(startPracticeMutation.error)}</p>
                {conflictAttemptId && (
                  <Link
                    href={`/student/exam/${encodeURIComponent(conflictAttemptId)}`}
                    className="inline-flex items-center gap-1 font-semibold underline"
                  >
                    Mở lại lượt đang làm dở
                    <ArrowRight className="h-3 w-3" aria-hidden={true} />
                  </Link>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4">
              <Button
                variant="primary"
                size="md"
                disabled={
                  startPracticeMutation.isPending ||
                  (drawerMode === "PART" && !drawerPartId)
                }
                onClick={() =>
                  startPracticeMutation.mutate({
                    testId: selectedTest.id,
                    mode: drawerMode,
                    partId: drawerMode === "PART" ? drawerPartId : null,
                    untimed: drawerUntimed,
                  })
                }
              >
                <FileCheck2 className="h-4 w-4" aria-hidden={true} />
                Bắt đầu làm bài
              </Button>
              <Link
                href={`/student/practice/${encodeURIComponent(selectedTest.id)}`}
                className={buttonVariants({ variant: "secondary", size: "md" })}
              >
                Mở trang chi tiết đầy đủ
              </Link>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Modal: Xem ảnh dự đoán */}
      <ModalDialog
        open={Boolean(forecastPreviewTest)}
        title={forecastPreviewTest ? `Ảnh dự đoán — ${forecastPreviewTest.title}` : "Ảnh dự đoán"}
        description={
          forecastPreviewTest?.forecastQuarter
            ? `Bộ đề dự đoán ${forecastPreviewTest.forecastQuarter}`
            : undefined
        }
        size="lg"
        lightDismiss
        onClose={() => setForecastPreviewTest(null)}
      >
        {safeForecastImages.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Chưa có ảnh dự đoán hợp lệ cho đề thi này.
          </p>
        ) : (
          <div className="space-y-4">
            {safeForecastImages.map((url, idx) => (
              <figure
                key={`${url}-${idx}`}
                className="border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-2"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Ảnh dự đoán ${idx + 1} - ${forecastPreviewTest?.title ?? ""}`}
                  className="max-h-[65vh] w-full object-contain"
                />
              </figure>
            ))}
          </div>
        )}
      </ModalDialog>
    </div>
  );
}

export default function StudentPracticeLibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-sm text-[var(--text-secondary)]">
          Đang tải thư viện luyện thi...
        </div>
      }
    >
      <StudentPracticeLibraryContent />
    </Suspense>
  );
}
