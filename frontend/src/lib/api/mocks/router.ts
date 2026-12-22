import { canAttemptAssignment } from "@/lib/student/assignment-access";
import { buildClientTranslationSegments } from "@/lib/exam/translation-segments";
import type { AssignmentFilterTab } from "../types";
import { estimateBandFromPercent as estimateBand } from "../../estimate-band";
import {
  addDaysToDateKey,
  getMonthKeyInTimezone,
  getVnDailyWindowSync,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { ApiError } from "../error";
import type { BootstrapAdminPayload } from "../endpoints/system";
import {
  PASS_SCORE_THRESHOLD,
  type Assignment,
  type AdminResetPasswordRequest,
  type CancelLessonRequest,
  type CourseAttendanceSession,
  type CourseAttendanceSummary,
  type CourseStatus,
  type CreateAssignmentRequest,
  type CreateCourseRequest,
  type CreateDailyGoalRequest,
  type CreateDayExtensionRequest,
  type CreateMockExamRequest,
  type CreateExerciseRequest,
  type CreateExtensionRequest,
  type CreateLessonRequest,
  type CreateUserRequest,
  type BatchExtensionReviewRequest,
  type DailyGoalItem,
  type DailyGoalStatus,
  type DailyGoalStudentTodayItem,
  type ExtendableDayOption,
  type ExtensionDecisionRequest,
  type ExtensionRequestItem,
  type FeedbackCategory,
  type FeedbackCreateRequest,
  type FeedbackItem,
  type FeedbackStatus,
  type LoginRequest,
  type PaginatedResponse,
  type QuestionOption,
  type QuestionType,
  type ReversePenaltyRequest,
  type ReviewTranslationRequest,
  type StudyHeartbeatRequest,
  type StudyHeatmapDayCell,
  type StudentAssignmentSummary,
  type SubmissionResult,
  type SubmitAnswersRequest,
  type SubmitTranslationRequest,
  type TeacherAtRiskStudent,
  type TeacherClassBandOverview,
  type TeacherStudentRosterItem,
  type TeacherUnscheduledCourse,
  type TranslationQueueItem,
  type TranslationWorkspace,
  type UnifiedCalendarEvent,
  type UpdateAcademicPolicyRequest,
  type UpdateAssignmentRequest,
  type UpdateCourseRequest,
  type UpdateDailyGoalRequest,
  type UpdateExerciseRequest,
  type UpdateFeedbackStatusRequest,
  type UpdateLessonAttendanceRequest,
  type UpdateLessonRequest,
  type UpdateProfileRequest,
  type UpdateUserRequest,
} from "../types";
import {
  buildStudentAssignmentDetail,
  createInitialMockState,
  type MockStoreState,
} from "./data";
import {
  createMockExamLegAttemptInState,
  dispatchExamV2MockRequest,
  finalizeExpiredMockAttemptInState,
  getMockExamAttemptDetailInState,
} from "./exam-v2";
import {
  dispatchDictationMockRequest,
  resetMockDictationState,
} from "./dictation";

export interface MockDispatchOptions {
  method: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  accessToken?: string | null;
}

let mockState: MockStoreState = createInitialMockState();

let mockExtensionSeq = 0;
const assignmentRetries = new Map<string, { payload: string; assignment: Assignment }>();

function reviewItem(ext: ExtensionRequestItem) {
  const sa = mockState.studentAssignments.find((row) => row.studentAssignmentId === ext.studentAssignmentId);
  return [ext.id, Date.parse(ext.requestedDueAt), sa ? Date.parse(sa.effectiveDueAt) : ""].join(":");
}

function canReviewExtension(ext: ExtensionRequestItem) {
  const user = getCurrentUser();
  if (user.roles.includes("admin")) return true;
  const courseId = ext.studentAssignmentId
    ? mockState.studentAssignments.find((row) => row.studentAssignmentId === ext.studentAssignmentId)?.courseId
    : mockState.dailyGoals.find((goal) => goal.id === ext.dailyGoalId)?.courseId;
  return user.roles.includes("teacher") &&
    mockState.courses.some((course) => course.id === courseId && course.teacherId === user.id);
}

export function resetMockStore(): void {
  mockState = createInitialMockState();
  mockExtensionSeq = 0;
  assignmentRetries.clear();
  resetMockDictationState();
}

function paginate<T>(items: T[], searchParams: URLSearchParams): PaginatedResponse<T> {
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));
  const limit = Math.max(1, Math.min(100, Number(searchParams.get("limit") ?? 10)));
  const start = (page - 1) * limit;
  const sliced = items.slice(start, start + limit);
  return {
    items: sliced,
    page,
    limit,
    total: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / limit)),
  };
}

function notFound(message = "Không tìm thấy tài nguyên."): never {
  throw new ApiError({
    statusCode: 404,
    code: "NOT_FOUND",
    message,
    requestId: `mock-${Date.now()}`,
    timestamp: new Date().toISOString(),
  });
}

function getCurrentUser() {
  return (
    mockState.users.find((u) => u.id === mockState.currentUserId) ?? mockState.users[0]!
  );
}

function getOrCreateMockTranslationWorkspace(
  sa: StudentAssignmentSummary,
): {
  workspace: TranslationWorkspace;
  sampleTranslationHtml: string | null;
} {
  const saId = sa.studentAssignmentId;
  const assignment = mockState.assignments.find((a) => a.id === sa.assignmentId);
  const exercise = mockState.exercises.find((e) => e.id === assignment?.exerciseId);
  const v2Test = assignment?.examTestId
    ? mockState.examV2.tests.find((t) => t.id === assignment.examTestId)
    : undefined;
  const scopedParts = v2Test
    ? assignment?.requiredScope === "PART" && assignment?.requiredPartId
      ? v2Test.parts.filter((p) => p.id === assignment.requiredPartId)
      : v2Test.parts
    : [];
  const passages = v2Test
    ? scopedParts.map((p) => ({
      passageId: p.id,
      partNumber: p.partNumber,
      title: p.title,
      passageTitle: p.passageTitle ?? p.title,
      passageHtml: p.passageHtml ?? "",
      passageVocabs: mockState.examV2.passageVocabs[p.id] ?? [],
    }))
    : exercise
      ? [
        {
          passageId: exercise.id,
          partNumber: 1,
          title: exercise.title,
          passageTitle: exercise.title,
          passageHtml: exercise.passageHtml ?? "",
          passageVocabs: mockState.examV2.passageVocabs[exercise.id] ?? [],
        },
      ]
      : [];
  const workspace = (mockState.translations[saId] ??= {
    translationId: `tr-${saId}`,
    studentAssignmentId: saId,
    ...(v2Test ? { examTestId: v2Test.id, testId: v2Test.id } : {}),
    passageId: passages[0]?.passageId ?? exercise?.id,
    passageTitle: passages[0]?.passageTitle ?? exercise?.title ?? sa.title,
    passageHtml: passages[0]?.passageHtml ?? exercise?.passageHtml ?? "<p>Nội dung bài đọc.</p>",
    passages,
    passageVocabs: passages[0]?.passageVocabs ?? [],
    draftText: "",
    status: "not_started",
  });
  return {
    workspace,
    sampleTranslationHtml: scopedParts[0]?.sampleTranslationHtml ?? null,
  };
}

export async function dispatchMockRequest<T>(options: MockDispatchOptions): Promise<T> {
  const method = options.method.toUpperCase();
  const url = new URL(options.path, "http://mock.local");
  const pathname = url.pathname;
  const sp = url.searchParams;

  // Auth routes
  if (method === "POST" && pathname === "/auth/login") {
    const body = options.body as LoginRequest;
    const matched = mockState.users.find(
      (u) => u.email.toLowerCase() === body.email.trim().toLowerCase(),
    );
    if (!matched || body.password.length < 6) {
      throw new ApiError({
        statusCode: 401,
        code: "INVALID_CREDENTIALS",
        message: "Email hoặc mật khẩu không đúng.",
        requestId: "mock-login-401",
        timestamp: new Date().toISOString(),
      });
    }
    mockState.currentUserId = matched.id;
    return {
      user: matched,
      tokens: {
        accessToken: `mock-access-${matched.id}`,
        refreshToken: `mock-refresh-${matched.id}`,
        expiresIn: 3600,
      },
    } as T;
  }

  if (method === "POST" && pathname === "/auth/refresh") {
    const user = getCurrentUser();
    return {
      accessToken: `mock-access-${user.id}-${Date.now()}`,
      refreshToken: `mock-refresh-${user.id}`,
      expiresIn: 3600,
    } as T;
  }

  if (method === "POST" && pathname === "/auth/logout") {
    return { ok: true } as T;
  }

  if (method === "PATCH" && pathname === "/auth/change-email") {
    const user = getCurrentUser();
    const body = (options.body ?? {}) as { newEmail?: string; currentPassword?: string };
    const nextEmail = String(body.newEmail ?? "").trim().toLowerCase();
    if (!nextEmail || !nextEmail.includes("@")) {
      throw new ApiError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Email mới không hợp lệ.",
      });
    }
    const conflict = mockState.users.some(
      (u) => u.id !== user.id && u.email.toLowerCase() === nextEmail,
    );
    if (conflict) {
      throw new ApiError({
        statusCode: 409,
        code: "EMAIL_ALREADY_EXISTS",
        message: "Email này đã được sử dụng bởi tài khoản khác.",
      });
    }
    user.email = nextEmail;
    user.updatedAt = new Date().toISOString();
    return {
      success: true,
      message: "Đã đổi địa chỉ email đăng nhập thành công!",
      user,
    } as T;
  }

  if (method === "PATCH" && pathname === "/auth/change-password") {
    const user = getCurrentUser();
    user.mustChangePassword = false;
    user.updatedAt = new Date().toISOString();
    return {
      success: true,
      message: "Đổi mật khẩu thành công!",
      tokens: {
        accessToken: `mock-access-${user.id}-${Date.now()}`,
        refreshToken: `mock-refresh-${user.id}-${Date.now()}`,
        expiresIn: "15m",
      },
    } as T;
  }

  if (method === "POST" && (pathname === "/auth/forgot-password" || pathname === "/auth/reset-password")) {
    return { ok: true } as T;
  }

  // System setup & bootstrap
  if (method === "GET" && pathname === "/system/setup-status") {
    const adminCount = mockState.users.filter((u) => u.roles.includes("admin")).length;
    return {
      isInitialized: adminCount > 0,
      adminCount,
      totalUsers: mockState.users.length,
    } as T;
  }

  if (method === "POST" && pathname === "/system/bootstrap-admin") {
    const adminCount = mockState.users.filter((u) => u.roles.includes("admin")).length;
    if (adminCount > 0) {
      throw new ApiError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Hệ thống đã có quản trị viên. Chức năng khởi tạo ban đầu bị khóa vĩnh viễn.",
      });
    }
    const body = options.body as BootstrapAdminPayload;
    const newAdmin = {
      id: `usr-admin-${Date.now()}`,
      email: body.email,
      fullName: body.fullName,
      roles: ["admin" as const],
      status: "active" as const,
      phone: body.phone,
      timezone: "Asia/Ho_Chi_Minh",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    mockState.users.push(newAdmin);
    return {
      success: true,
      message: "Khởi tạo Quản trị viên ban đầu thành công.",
      user: newAdmin,
    } as T;
  }

  if (method === "GET" && pathname === "/system/settings") {
    return { ...mockState.academicSettings } as T;
  }

  if (method === "PATCH" && pathname === "/system/settings") {
    const body = (options.body ?? {}) as UpdateAcademicPolicyRequest;
    if (body.dailyOpenTimeHm !== undefined) {
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(body.dailyOpenTimeHm.trim())) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Giờ mở bài hằng ngày phải theo định dạng HH:mm (00:00–23:59).",
          requestId: `mock-sys-400-${Date.now()}`,
        });
      }
      mockState.academicSettings.dailyOpenTimeHm = body.dailyOpenTimeHm.trim();
    }
    if (body.dailyWindowHours !== undefined) {
      const val = Number(body.dailyWindowHours);
      if (!Number.isInteger(val) || val < 1 || val > 168) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Thời lượng cửa sổ bài tập phải từ 1 đến 168 giờ.",
          requestId: `mock-sys-400-${Date.now()}`,
        });
      }
      mockState.academicSettings.dailyWindowHours = val;
    }
    if (body.passScorePercent !== undefined) {
      const val = Number(body.passScorePercent);
      if (!Number.isInteger(val) || val < 1 || val > 100) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Ngưỡng qua bài phải từ 1% đến 100%.",
          requestId: `mock-sys-400-${Date.now()}`,
        });
      }
      mockState.academicSettings.passScorePercent = val;
    }
    if (body.maxExtensionsPerMonth !== undefined) {
      const val = Number(body.maxExtensionsPerMonth);
      if (!Number.isInteger(val) || val < 0 || val > 20) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Hạn mức gia hạn mỗi tháng phải từ 0 đến 20 lượt.",
          requestId: `mock-sys-400-${Date.now()}`,
        });
      }
      mockState.academicSettings.maxExtensionsPerMonth = val;
    }
    if (body.overduePenaltyPoints !== undefined) {
      const val = Number(body.overduePenaltyPoints);
      if (!Number.isInteger(val) || val < 0 || val > 10) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Điểm phạt quá hạn phải từ 0 đến 10 điểm.",
          requestId: `mock-sys-400-${Date.now()}`,
        });
      }
      mockState.academicSettings.overduePenaltyPoints = val;
    }
    mockState.academicSettings.updatedAt = new Date().toISOString();
    return { ...mockState.academicSettings } as T;
  }

  if (method === "GET" && pathname === "/auth/me") {
    const token = options.accessToken;
    if (!token) {
      throw new ApiError({
        statusCode: 401,
        code: "UNAUTHORIZED",
        message: "Phiên đăng nhập chưa được khởi tạo hoặc đã hết hạn.",
        requestId: "mock-me-401",
        timestamp: new Date().toISOString(),
      });
    }
    const prefixMatch = /^mock-access-([a-z0-9-]+)/i.exec(token);
    if (prefixMatch?.[1]) {
      const matched = mockState.users.find((u) => token.startsWith(`mock-access-${u.id}`));
      if (matched) {
        mockState.currentUserId = matched.id;
        return matched as T;
      }
    }
    return getCurrentUser() as T;
  }

  // Profiles
  if (method === "GET" && pathname === "/students/me/profile") {
    const user = getCurrentUser();
    const activePenaltiesCount = mockState.penalties.filter(
      (p) => p.studentId === user.id && !p.reversed,
    ).length;
    const currentMonth = getMonthKeyInTimezone(new Date());
    const extensionsUsedThisMonth = new Set(
      mockState.extensions
        .filter(
          (e) =>
            e.studentId === user.id &&
            e.status === "approved" &&
            e.approvalMode !== "MANUAL_REVIEW" &&
            getMonthKeyInTimezone(e.createdAt) === currentMonth,
        )
        .map((e) => e.batchGroupId ?? e.id),
    ).size;
    return {
      user,
      targetBand: 7.0,
      enrolledCoursesCount: mockState.courses.length,
      activePenaltiesCount,
      extensionsUsedThisMonth,
      maxExtensionsPerMonth: mockState.academicSettings.maxExtensionsPerMonth,
    } as T;
  }

  if (method === "GET" && pathname === "/teachers/me/profile") {
    const user = getCurrentUser();
    return {
      user,
      specialization: "IELTS Academic Reading & Listening",
      activeCoursesCount: mockState.courses.filter((c) => c.status === "active").length,
      pendingExtensionsCount: mockState.extensions.filter((e) => e.status === "pending").length,
      pendingTranslationsCount: Object.values(mockState.translations).filter(
        (tr) => tr.status === "submitted",
      ).length,
    } as T;
  }

  // Dashboards
  if (method === "GET" && pathname === "/dashboard/student") {
    const user = getCurrentUser();
    const todayKey = getZonedDateParts(new Date()).dateKey;
    const nowMs = Date.now();
    const currentMonth = getMonthKeyInTimezone(new Date());
    const extensionsUsedThisMonth = new Set(
      mockState.extensions
        .filter(
          (e) =>
            e.studentId === user.id &&
            e.status === "approved" &&
            e.approvalMode !== "MANUAL_REVIEW" &&
            getMonthKeyInTimezone(e.createdAt) === currentMonth,
        )
        .map((e) => e.batchGroupId ?? e.id),
    ).size;

    const mineAssignments = mockState.studentAssignments.filter(
      (sa) => !sa.studentId || sa.studentId === user.id,
    );
    const todayExercises = mineAssignments.filter(
      (sa) => sa.assignedDate === todayKey,
    );
    const upcomingDeadlines = mineAssignments.filter(
      (sa) => !sa.passed && Date.parse(sa.openAt) <= nowMs,
    );
    const upcomingLessons = [...mockState.lessons]
      .filter((l) => l.status !== "cancelled" && Date.parse(l.endTime) >= nowMs)
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
    const recentScores = mineAssignments
      .filter((sa) => sa.bestScore !== null)
      .map((sa) => ({
        studentAssignmentId: sa.studentAssignmentId,
        title: sa.title,
        exerciseType: sa.exerciseType,
        score: sa.bestScore ?? 0,
        passed: sa.passed,
      }));

    const activeCourse = mockState.courses.find((c) => c.status === "active") ?? mockState.courses[0];
    const gradedMine = mineAssignments.filter((sa) => sa.bestScore !== null);
    const skillBuckets = new Map<string, number[]>();
    for (const sa of gradedMine) {
      const arr = skillBuckets.get(sa.exerciseType) ?? [];
      arr.push(sa.bestScore ?? 0);
      skillBuckets.set(sa.exerciseType, arr);
    }
    const skillAverages = (["listening", "reading", "vocabulary", "grammar"] as const)
      .filter((skill) => (skillBuckets.get(skill)?.length ?? 0) > 0)
      .map((skill) => {
        const scores = skillBuckets.get(skill)!;
        const averageScore = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
        return {
          skill,
          averageScore,
          estimatedBand: estimateBand(averageScore),
          gradedCount: scores.length,
        };
      });
    const avgAll =
      gradedMine.length > 0
        ? gradedMine.reduce((sum, sa) => sum + (sa.bestScore ?? 0), 0) / gradedMine.length
        : null;
    const entryBand = activeCourse?.startBand ?? 5.0;
    const currentBand = avgAll !== null ? estimateBand(avgAll) : entryBand;
    const targetBand = activeCourse?.targetBand ?? 6.5;

    const studentStudyProfile = mockState.studyProfiles[user.id];
    const studyActiveDates = Array.from(
      new Set(
        (studentStudyProfile?.dailyBreakdown ?? [])
          .filter((d) => d.studySeconds > 0)
          .map((d) => d.dateVn),
      ),
    ).sort();
    const studyActiveSet = new Set(studyActiveDates);
    let currentStreakDays = 0;
    let streakCursor = studyActiveSet.has(todayKey)
      ? todayKey
      : addDaysToDateKey(todayKey, -1);
    while (studyActiveSet.has(streakCursor) && currentStreakDays < 365) {
      currentStreakDays += 1;
      streakCursor = addDaysToDateKey(streakCursor, -1);
    }
    let recordStreakDays = studyActiveDates.length > 0 ? 1 : 0;
    let runLen = 1;
    for (let i = 1; i < studyActiveDates.length; i += 1) {
      if (addDaysToDateKey(studyActiveDates[i - 1]!, 1) === studyActiveDates[i]) {
        runLen += 1;
        if (runLen > recordStreakDays) recordStreakDays = runLen;
      } else {
        runLen = 1;
      }
    }

    const dueTodayCount = mineAssignments.filter((sa) => {
      if (sa.passed) return false;
      const openMs = Date.parse(sa.openAt);
      const dueMs = Date.parse(sa.effectiveDueAt);
      if (!Number.isFinite(dueMs) || dueMs < nowMs) return false;
      if (Number.isFinite(openMs) && openMs > nowMs) return false;
      return getZonedDateParts(new Date(dueMs)).dateKey === todayKey;
    }).length;

    const maxExtensionsPerMonth = mockState.academicSettings.maxExtensionsPerMonth;
    const remainingExtensionQuota = Math.max(0, maxExtensionsPerMonth - extensionsUsedThisMonth);
    const activeMonthPenaltyPoints = mockState.penalties
      .filter(
        (p) =>
          p.studentId === user.id &&
          !p.reversed &&
          getMonthKeyInTimezone(p.occurredAt) === currentMonth,
      )
      .reduce((sum, p) => sum + p.points, 0);

    const listeningBand =
      skillAverages.find((s) => s.skill === "listening")?.estimatedBand ?? null;
    const readingBand =
      skillAverages.find((s) => s.skill === "reading")?.estimatedBand ?? null;
    const firstLesson = upcomingLessons[0];
    const nextLesson = firstLesson
      ? (() => {
          const startMs = Date.parse(firstLesson.startAt ?? firstLesson.startTime);
          const endMs = Date.parse(firstLesson.endAt ?? firstLesson.endTime);
          const meetUnlocked =
            Number.isFinite(startMs) &&
            Number.isFinite(endMs) &&
            nowMs >= startMs - 15 * 60_000 &&
            nowMs <= endMs + 30 * 60_000;
          return {
            ...firstLesson,
            meetUnlocked,
            upcomingAfter: upcomingLessons.slice(1),
          };
        })()
      : null;

    return {
      todayExercises,
      upcomingDeadlines,
      upcomingLessons,
      recentScores,
      bandJourney: {
        entryBand,
        currentBand,
        targetBand,
        ...(activeCourse?.title ? { courseTitle: activeCourse.title } : {}),
      },
      bandRoadmap: {
        entryBand: activeCourse?.startBand ?? null,
        currentBand,
        targetBand: activeCourse?.targetBand ?? null,
        listeningBand,
        readingBand,
      },
      skillAverages,
      streakSummary: {
        currentStreakDays,
        recordStreakDays,
        totalStudyDays: studyActiveSet.size,
      },
      dueTodayCount,
      remainingExtensionQuota,
      activeMonthPenaltyPoints,
      nextLesson,
      todayDailyGoals: [],
      activePenaltiesCount: mockState.penalties.filter((p) => !p.reversed).length,
      extensionsUsedThisMonth,
      maxExtensionsPerMonth,
      unreadNotificationsCount: mockState.notifications.filter((n) => !n.read).length,
    } as T;
  }

  if (method === "GET" && pathname === "/dashboard/teacher") {
    const now = new Date();
    const nowMs = now.getTime();
    const todayKey = getZonedDateParts(now).dateKey;
    const currentMonth = getMonthKeyInTimezone(now);
    const maxExt = mockState.academicSettings.maxExtensionsPerMonth;
    const [ty, tm, td] = todayKey.split("-").map(Number);
    const todayUtcDay = new Date(Date.UTC(ty ?? 2026, (tm ?? 1) - 1, td ?? 1)).getUTCDay();
    const daysUntilNextMonday = todayUtcDay === 0 ? 1 : 8 - todayUtcDay;
    const nextWeekStartKey = addDaysToDateKey(todayKey, daysUntilNextMonday);
    const nextWeekEndKey = addDaysToDateKey(nextWeekStartKey, 6);
    const fmtShort = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    const weekLabel = `${fmtShort(nextWeekStartKey)} - ${fmtShort(nextWeekEndKey)}`;

    const assignableCourses = mockState.courses.filter(
      (c) => c.status === "active" || c.status === "upcoming",
    );
    const unscheduledNextWeekCourses: TeacherUnscheduledCourse[] = assignableCourses
      .filter((c) => {
        const hasNextWeek = mockState.assignments.some(
          (a) =>
            a.courseId === c.id &&
            a.status !== "archived" &&
            a.status !== "draft" &&
            a.assignedDate >= nextWeekStartKey &&
            a.assignedDate <= nextWeekEndKey,
        );
        return !hasNextWeek;
      })
      .map((c) => ({
        courseId: c.id,
        courseTitle: c.title,
        weekLabel,
      }));

    const atRiskStudents: TeacherAtRiskStudent[] = [];
    const classBandOverview: TeacherClassBandOverview[] = assignableCourses.map((c) => {
      const roster = (mockState.courseStudents[c.id] ?? []).filter((s) => s.status === "active");
      const entryVals: number[] = [];
      const currentVals: number[] = [];
      const targetVals: number[] = [];
      const buckets: Record<string, number> = {
        "< 5.0": 0,
        "5.0 - 5.5": 0,
        "6.0 - 6.5": 0,
        "7.0 - 7.5": 0,
        "8.0+": 0,
      };
      for (const st of roster) {
        const extUsed = mockState.extensions.filter(
          (e) =>
            e.studentId === st.studentId &&
            getMonthKeyInTimezone(e.createdAt) === currentMonth,
        ).length;
        if (maxExt > 0 && extUsed >= maxExt) {
          atRiskStudents.push({
            studentId: st.studentId,
            fullName: st.fullName,
            courseId: c.id,
            courseTitle: c.title,
            flag: "OUT_OF_EXTENSIONS",
            detailLabel: `${extUsed}/${maxExt} lần gia hạn tháng này`,
          });
        }
        const dueSoonCount = mockState.studentAssignments.filter((sa) => {
          if (sa.courseId !== c.id || sa.studentId !== st.studentId) return false;
          if (sa.passed || sa.status === "excused") return false;
          const dueMs = Date.parse(sa.effectiveDueAt);
          return Number.isFinite(dueMs) && dueMs >= nowMs && dueMs <= nowMs + 24 * 3600_000;
        }).length;
        if (dueSoonCount > 0) {
          atRiskStudents.push({
            studentId: st.studentId,
            fullName: st.fullName,
            courseId: c.id,
            courseTitle: c.title,
            flag: "DUE_SOON",
            detailLabel:
              dueSoonCount === 1
                ? "1 bài sắp đến hạn trong 24h"
                : `${dueSoonCount} bài sắp đến hạn trong 24h`,
          });
        }

        if (typeof st.currentBand === "number") {
          currentVals.push(st.currentBand);
          if (st.currentBand < 5.0) buckets["< 5.0"] = (buckets["< 5.0"] ?? 0) + 1;
          else if (st.currentBand < 6.0) buckets["5.0 - 5.5"] = (buckets["5.0 - 5.5"] ?? 0) + 1;
          else if (st.currentBand < 7.0) buckets["6.0 - 6.5"] = (buckets["6.0 - 6.5"] ?? 0) + 1;
          else if (st.currentBand < 8.0) buckets["7.0 - 7.5"] = (buckets["7.0 - 7.5"] ?? 0) + 1;
          else buckets["8.0+"] = (buckets["8.0+"] ?? 0) + 1;
        }
        if (typeof st.targetBand === "number") {
          targetVals.push(st.targetBand);
        }
        if (typeof c.startBand === "number") {
          entryVals.push(c.startBand);
        }
      }
      const avg = (vals: number[]) =>
        vals.length === 0
          ? null
          : Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
      return {
        courseId: c.id,
        courseTitle: c.title,
        entryAvg: avg(entryVals) ?? c.startBand ?? null,
        currentAvg: avg(currentVals),
        targetAvg: avg(targetVals) ?? c.targetBand ?? null,
        buckets: Object.entries(buckets).map(([bandLabel, count]) => ({ bandLabel, count })),
      };
    });

    return {
      activeCoursesCount: mockState.courses.filter((c) => c.status === "active").length,
      pendingExtensionsCount: mockState.extensions.filter((e) => e.status === "pending").length,
      pendingTranslationsCount: Object.values(mockState.translations).filter(
        (tr) => tr.status === "submitted",
      ).length,
      overdueStudentsCount: mockState.studentAssignments.filter((sa) => sa.status === "overdue")
        .length,
      unreadNotificationsCount: mockState.notifications.filter((n) => !n.read).length,
      recentAssignments: mockState.assignments,
      upcomingLessons: mockState.lessons,
      atRiskStudents,
      unscheduledNextWeekCourses,
      classBandOverview,
    } as T;
  }

  // Users
  if (method === "GET" && pathname === "/users/teachers") {
    const search = sp.get("search")?.trim().toLowerCase();
    let list = mockState.users.filter(
      (u) =>
        u.status === "active" &&
        (u.roles.includes("teacher") || u.roles.includes("admin")),
    );
    if (search) {
      list = list.filter(
        (u) =>
          u.fullName.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search),
      );
    }
    return paginate(list, sp) as T;
  }
  if (method === "GET" && pathname === "/users/students/roster") {
    const courseIdFilter = sp.get("courseId")?.trim() || undefined;
    const search = sp.get("search")?.trim().toLowerCase() || "";
    const todayKey = getZonedDateParts(new Date()).dateKey;
    const currentMonth = getMonthKeyInTimezone(new Date());
    const monthExtensionsLimit = mockState.academicSettings.maxExtensionsPerMonth;
    const scopedCourses = mockState.courses.filter((c) =>
      courseIdFilter ? c.id === courseIdFilter : c.status !== "archived",
    );

    const coursesByStudent = new Map<
      string,
      Array<{ id: string; code: string; title: string }>
    >();
    const rosterMeta = new Map<string, { currentBand: number | null; targetBand: number | null }>();
    for (const c of scopedCourses) {
      for (const st of mockState.courseStudents[c.id] ?? []) {
        if (st.status !== "active") continue;
        const list = coursesByStudent.get(st.studentId) ?? [];
        if (!list.some((entry) => entry.id === c.id)) {
          list.push({ id: c.id, code: c.code, title: c.title });
          coursesByStudent.set(st.studentId, list);
        }
        if (!rosterMeta.has(st.studentId)) {
          rosterMeta.set(st.studentId, {
            currentBand: st.currentBand ?? null,
            targetBand: st.targetBand ?? null,
          });
        }
      }
    }

    const items: TeacherStudentRosterItem[] = [];
    for (const [sid, courses] of coursesByStudent.entries()) {
      const user = mockState.users.find((u) => u.id === sid);
      if (!user) continue;
      if (
        search &&
        !user.fullName.toLowerCase().includes(search) &&
        !user.email.toLowerCase().includes(search)
      ) {
        continue;
      }
      const study = mockState.studyProfiles[sid];
      const activeDates = Array.from(
        new Set(
          (study?.dailyBreakdown ?? [])
            .filter((d) => d.studySeconds > 0)
            .map((d) => d.dateVn),
        ),
      ).sort();
      const activeSet = new Set(activeDates);
      let currentStreakDays = 0;
      let cursor = activeSet.has(todayKey) ? todayKey : addDaysToDateKey(todayKey, -1);
      while (activeSet.has(cursor) && currentStreakDays < 365) {
        currentStreakDays += 1;
        cursor = addDaysToDateKey(cursor, -1);
      }

      const monthAssignments = mockState.studentAssignments.filter(
        (sa) =>
          sa.studentId === sid &&
          courses.some((c) => c.id === sa.courseId) &&
          sa.status !== "excused" &&
          sa.assignedDate.slice(0, 7) === currentMonth,
      );
      const monthPassedAssignments = monthAssignments.filter((sa) => sa.passed).length;
      const monthActivePenalties = mockState.penalties
        .filter(
          (p) =>
            p.studentId === sid &&
            !p.reversed &&
            getMonthKeyInTimezone(p.occurredAt) === currentMonth,
        )
        .reduce((sum, p) => sum + p.points, 0);
      const monthExtensionsUsed = mockState.extensions.filter(
        (e) =>
          e.studentId === sid &&
          getMonthKeyInTimezone(e.createdAt) === currentMonth,
      ).length;
      const meta = rosterMeta.get(sid);
      items.push({
        studentId: sid,
        fullName: user.fullName,
        email: user.email,
        ...(user.phone ? { phone: user.phone } : {}),
        status: user.status,
        courses,
        currentStreakDays,
        entryBand:
          mockState.courses.find((c) => c.id === courses[0]?.id)?.startBand ?? null,
        currentBand: meta?.currentBand ?? null,
        targetBand: meta?.targetBand ?? null,
        monthPassedAssignments,
        monthTotalAssignments: monthAssignments.length,
        courseAbsencesCount: 0,
        monthActivePenalties,
        monthExtensionsUsed,
        monthExtensionsLimit,
      });
    }
    items.sort((a, b) => a.fullName.localeCompare(b.fullName, "vi"));
    return paginate(items, sp) as T;
  }
  if (method === "GET" && pathname === "/users") {
    const role = sp.get("role");
    const status = sp.get("status");
    const search = sp.get("search")?.trim().toLowerCase();
    let list = mockState.users;
    if (role) {
      list = list.filter((u) => u.roles.includes(role as "student" | "teacher" | "admin"));
    }
    if (status) {
      list = list.filter((u) => u.status === status);
    }
    if (search) {
      list = list.filter(
        (u) =>
          u.fullName.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          u.id.toLowerCase().includes(search),
      );
    }
    return paginate(list, sp) as T;
  }
  if (method === "POST" && pathname === "/users") {
    const body = options.body as CreateUserRequest;
    const duplicate = mockState.users.some(
      (u) => u.email.toLowerCase() === body.email.trim().toLowerCase(),
    );
    if (duplicate) {
      throw new ApiError({
        statusCode: 409,
        code: "EMAIL_ALREADY_EXISTS",
        message: "Email này đã được đăng ký trong hệ thống.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const created = {
      id: `usr-${Date.now()}`,
      email: body.email.trim(),
      fullName: body.fullName.trim(),
      roles: body.roles,
      status: "active" as const,
      timezone: body.timezone ?? "Asia/Ho_Chi_Minh",
      createdAt: new Date().toISOString(),
    };
    mockState.users.unshift(created);
    return created as T;
  }
  if (pathname === "/users/me") {
    const user = getCurrentUser();
    if (method === "GET") return user as T;
    if (method === "PATCH") {
      const body = options.body as UpdateProfileRequest;
      if (body.fullName !== undefined) user.fullName = body.fullName;
      if (body.phone !== undefined) user.phone = body.phone;
      user.updatedAt = new Date().toISOString();
      return user as T;
    }
  }
  const resetPasswordMatch = /^\/users\/([^/]+)\/reset-password$/.exec(pathname);
  if (resetPasswordMatch && method === "POST") {
    const id = resetPasswordMatch[1]!;
    const user = mockState.users.find((u) => u.id === id);
    if (!user) notFound("Không tìm thấy người dùng.");
    const isAdminTarget = user.roles.includes("admin");
    const isAllowedTarget =
      !isAdminTarget && (user.roles.includes("student") || user.roles.includes("teacher"));
    if (!isAllowedTarget) {
      throw new ApiError({
        statusCode: 403,
        code: "ADMIN_RESET_ROLE_NOT_ALLOWED",
        message: "Chỉ được cấp lại mật khẩu trực tiếp cho tài khoản học viên hoặc giảng viên.",
        requestId: `mock-reset-pwd-403-${Date.now()}`,
        timestamp: new Date().toISOString(),
      });
    }
    const body = (options.body ?? {}) as AdminResetPasswordRequest;
    const customPassword = body.newPassword?.trim();
    if (customPassword && (customPassword.length < 8 || customPassword.length > 128)) {
      throw new ApiError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Mật khẩu mới phải có từ 8 đến 128 ký tự.",
        requestId: `mock-reset-pwd-400-${Date.now()}`,
      });
    }
    const temporaryPassword = customPassword || "IELTS-7K4M9P";
    const mustChangePassword = body.requirePasswordChange ?? true;
    user.mustChangePassword = mustChangePassword;
    user.updatedAt = new Date().toISOString();
    return {
      userId: user.id,
      email: user.email,
      temporaryPassword,
      mustChangePassword,
      revokedAllSessions: true,
    } as T;
  }
  if (pathname.startsWith("/users/")) {
    const id = pathname.split("/")[2]!;
    const user = mockState.users.find((u) => u.id === id);
    if (!user) notFound("Không tìm thấy người dùng.");
    if (method === "GET") return user as T;
    if (method === "PATCH") {
      Object.assign(user, options.body as UpdateUserRequest);
      return user as T;
    }
  }

  // Courses & Course Students
  if (method === "GET" && (pathname === "/courses" || pathname === "/courses/mine")) {
    const status = sp.get("status");
    const search = sp.get("search")?.trim().toLowerCase();
    let list = mockState.courses;
    if (status) {
      list = list.filter((c) => c.status === status);
    } else {
      list = list.filter((c) => c.status !== "archived");
    }
    if (search) {
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(search) ||
          c.code.toLowerCase().includes(search) ||
          (c.teacherName?.toLowerCase().includes(search) ?? false),
      );
    }
    return paginate(list, sp) as T;
  }
  if (method === "POST" && pathname === "/courses") {
    const body = options.body as CreateCourseRequest;
    if (
      body.startBand !== undefined &&
      body.targetBand !== undefined &&
      body.startBand > body.targetBand
    ) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_COURSE_BANDS",
        message: "Band điểm xuất phát không được lớn hơn band mục tiêu.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const rawBody = body as CreateCourseRequest & {
      startAt?: string | null;
      endAt?: string | null;
    };
    const toMockVnDateKey = (val: string): string => {
      const trimmed = val.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const parsed = new Date(`${trimmed}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
          throw new ApiError({
            statusCode: 400,
            code: "INVALID_COURSE_DATE",
            message: "Định dạng ngày khóa học không hợp lệ.",
            requestId: `mock-${Date.now()}`,
          });
        }
        return trimmed;
      }
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) {
        throw new ApiError({
          statusCode: 400,
          code: "INVALID_COURSE_DATE",
          message: "Định dạng ngày khóa học không hợp lệ.",
          requestId: `mock-${Date.now()}`,
        });
      }
      return getZonedDateParts(parsed).dateKey;
    };
    const createStartRaw =
      typeof body.startDate === "string" && body.startDate.trim()
        ? body.startDate.trim()
        : typeof rawBody.startAt === "string" && rawBody.startAt.trim()
          ? rawBody.startAt.trim()
          : undefined;
    const createEndRaw =
      typeof body.endDate === "string" && body.endDate.trim()
        ? body.endDate.trim()
        : typeof rawBody.endAt === "string" && rawBody.endAt.trim()
          ? rawBody.endAt.trim()
          : undefined;
    const createStartKey = createStartRaw ? toMockVnDateKey(createStartRaw) : undefined;
    const createEndKey = createEndRaw ? toMockVnDateKey(createEndRaw) : undefined;
    const resolvedCreateEnd = createEndRaw ?? (createStartKey ? addDaysToDateKey(createStartKey, 84) : undefined);
    if (createStartKey && resolvedCreateEnd && createStartKey > toMockVnDateKey(resolvedCreateEnd)) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_COURSE_DATE_RANGE",
        message: "Ngày khai giảng không được lớn hơn ngày kết thúc.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const todayKeyForCreate = getZonedDateParts(new Date()).dateKey;
    const requestedCreateStatus = (body.status ?? "active") as CourseStatus;
    const effectiveCreateStatus: CourseStatus =
      requestedCreateStatus === "active" || requestedCreateStatus === "upcoming"
        ? createStartKey && createStartKey > todayKeyForCreate
          ? "upcoming"
          : "active"
        : requestedCreateStatus;
    const created = {
      id: `crs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: body.code,
      title: body.title,
      description: body.description,
      courseType: body.courseType ?? "group",
      startBand: body.startBand,
      targetBand: body.targetBand,
      teacherId: body.teacherId,
      teacherName: mockState.users.find((u) => u.id === body.teacherId)?.fullName,
      status: effectiveCreateStatus,
      timezone: body.timezone ?? "Asia/Ho_Chi_Minh",
      studentCount: 0,
      startDate: createStartRaw,
      endDate: resolvedCreateEnd ?? createEndKey,
      defaultMeetUrl: body.defaultMeetUrl ?? undefined,
      weeklySchedule: body.weeklySchedule ?? [],
      createdAt: new Date().toISOString(),
    };
    mockState.courses.unshift(created);
    mockState.courseStudents[created.id] = [];

    if (created.weeklySchedule && created.weeklySchedule.length > 0) {
      const todayKey = getZonedDateParts(new Date()).dateKey;
      const startKey =
        created.startDate && created.startDate.slice(0, 10) > todayKey
          ? created.startDate.slice(0, 10)
          : todayKey;
      const dayLabels = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
      for (let d = 0; d < 28; d += 1) {
        const dateKey = new Date(Date.parse(`${startKey}T00:00:00Z`) + d * 86_400_000)
          .toISOString()
          .slice(0, 10);
        if (created.endDate && dateKey > created.endDate.slice(0, 10)) break;
        const dow = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
        for (const slot of created.weeklySchedule) {
          if (slot.dayOfWeek !== dow) continue;
          const startIso = new Date(`${dateKey}T${slot.startTimeHm}:00+07:00`).toISOString();
          const endIso = new Date(`${dateKey}T${slot.endTimeHm}:00+07:00`).toISOString();
          const meetUrl = slot.meetUrl || created.defaultMeetUrl;
          mockState.lessons.push({
            id: `les-auto-${created.id}-${dateKey}-${slot.startTimeHm}`,
            courseId: created.id,
            courseTitle: created.title,
            teacherName: created.teacherName,
            title: slot.title
              ? `${slot.title} (${created.code})`
              : `Buổi học ${dayLabels[dow]} — ${created.title}`,
            type: meetUrl ? "live_meet" : "workshop",
            status: "scheduled",
            startAt: startIso,
            endAt: endIso,
            startTime: startIso,
            endTime: endIso,
            timezone: "Asia/Ho_Chi_Minh",
            meetUrl: meetUrl ?? undefined,
          });
        }
      }
    }

    return created as T;
  }
  const courseApproveMatch = /^\/courses\/([^/]+)\/approve$/.exec(pathname);
  if (courseApproveMatch && method === "POST") {
    const course = mockState.courses.find((c) => c.id === courseApproveMatch[1]);
    if (!course) notFound("Không tìm thấy khóa học.");
    const todayKey = getZonedDateParts(new Date()).dateKey;
    const startKey = course.startDate?.slice(0, 10);
    course.status = startKey && startKey > todayKey ? "upcoming" : "active";
    return course as T;
  }
  const courseStudentsMatch = /^\/courses\/([^/]+)\/students(?:\/([^/]+))?$/.exec(pathname);
  if (courseStudentsMatch) {
    const courseId = courseStudentsMatch[1]!;
    const studentId = courseStudentsMatch[2];
    const course = mockState.courses.find((c) => c.id === courseId);
    if (!course) notFound("Không tìm thấy khóa học.");
    const list = (mockState.courseStudents[courseId] ??= []);
    if (method === "GET") return paginate(list, sp) as T;
    if (method === "POST") {
      const body = options.body as { studentId: string };
      const student = mockState.users.find(
        (u) => u.id === body.studentId && u.roles.includes("student"),
      );
      if (!student) notFound("Không tìm thấy học viên hợp lệ.");
      if (list.some((s) => s.studentId === student.id && s.status === "active")) {
        throw new ApiError({
          statusCode: 409,
          code: "ALREADY_ENROLLED",
          message: "Học viên này đã được ghi danh vào khóa học.",
          requestId: `mock-${Date.now()}`,
        });
      }
      if (course.courseType === "1:1" && list.some((s) => s.status === "active")) {
        throw new ApiError({
          statusCode: 409,
          code: "COURSE_ONE_ON_ONE_LIMIT",
          message: "Khóa học 1:1 chỉ cho phép tối đa 1 học viên đang theo học cùng lúc.",
          requestId: `mock-${Date.now()}`,
        });
      }
      const entry = {
        studentId: student.id,
        fullName: student.fullName,
        email: student.email,
        enrolledAt: new Date().toISOString(),
        status: student.status,
      };
      list.push(entry);
      course.studentCount = list.filter((s) => s.status === "active").length;
      if (entry.status === "active") {
        const nowMs = Date.now();
        const existingAssignments = mockState.assignments.filter(
          (a) =>
            a.courseId === courseId &&
            (a.status === "active" || a.status === "scheduled") &&
            Date.parse(a.dueAt) > nowMs,
        );
        for (const asg of existingAssignments) {
          const alreadyHas = mockState.studentAssignments.some(
            (sa) => sa.assignmentId === asg.id && sa.studentId === student.id,
          );
          if (!alreadyHas) {
            mockState.studentAssignments.unshift({
              studentAssignmentId: `sa-${Date.now()}-${asg.id}-${student.id}`,
              assignmentId: asg.id,
              courseId: asg.courseId,
              courseTitle: course.title,
              studentId: student.id,
              studentName: student.fullName,
              title: asg.title,
              exerciseType: asg.exerciseType ?? "reading",
              assignedDate: asg.assignedDate,
              openAt: asg.openAt,
              dueAt: asg.dueAt,
              effectiveDueAt: asg.dueAt,
              timezone: asg.timezone,
              status: "not_started",
              attemptsCount: 0,
              bestScore: null,
              passed: false,
              answerReviewUnlocked: false,
              translationAvailable: false,
              translationStatus: "not_started",
              penaltyApplied: false,
              examTestId: asg.examTestId,
              testId: asg.examTestId,
              requiredScope: asg.requiredScope,
              requiredPartId: asg.requiredPartId ?? null,
              allowedModes: asg.allowedModes,
              durationSecondsOverride: asg.durationSecondsOverride ?? null,
              maxAttempts: asg.maxAttempts ?? null,
              allowRetake: asg.allowRetake ?? true,
              strictExamMode: Boolean(asg.strictExamMode),
            });
          }
        }
      }
      return entry as T;
    }
    if (method === "DELETE" && studentId) {
      mockState.courseStudents[courseId] = list.filter((s) => s.studentId !== studentId);
      course.studentCount = mockState.courseStudents[courseId].filter(
        (s) => s.status === "active",
      ).length;
      return { ok: true } as T;
    }
  }
  const courseMatch = /^\/courses\/([^/]+)$/.exec(pathname);
  if (courseMatch) {
    const course = mockState.courses.find((c) => c.id === courseMatch[1]);
    if (!course) notFound("Không tìm thấy khóa học.");
    if (method === "GET") return course as T;
    if (method === "PATCH") {
      const patch = options.body as UpdateCourseRequest;
      const nextStart = patch.startBand ?? course.startBand;
      const nextTarget = patch.targetBand ?? course.targetBand;
      if (nextStart !== undefined && nextTarget !== undefined && nextStart > nextTarget) {
        throw new ApiError({
          statusCode: 400,
          code: "INVALID_COURSE_BANDS",
          message: "Band điểm xuất phát không được lớn hơn band mục tiêu.",
          requestId: `mock-${Date.now()}`,
        });
      }
      const rawPatch = patch as UpdateCourseRequest & {
        startAt?: string | null;
        endAt?: string | null;
      };
      const normPatchField = (val: unknown): string | null | undefined => {
        if (val === undefined) return undefined;
        if (val === null) return null;
        if (typeof val !== "string") {
          throw new ApiError({
            statusCode: 400,
            code: "INVALID_COURSE_DATE",
            message: "Định dạng ngày khóa học không hợp lệ.",
            requestId: `mock-${Date.now()}`,
          });
        }
        const t = val.trim();
        return t === "" ? null : t;
      };
      const parseMockDateKey = (val: string): string => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          const d = new Date(`${val}T00:00:00Z`);
          if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== val) {
            throw new ApiError({
              statusCode: 400,
              code: "INVALID_COURSE_DATE",
              message: "Định dạng ngày khóa học không hợp lệ.",
              requestId: `mock-${Date.now()}`,
            });
          }
          return val;
        }
        const d = new Date(val);
        if (Number.isNaN(d.getTime())) {
          throw new ApiError({
            statusCode: 400,
            code: "INVALID_COURSE_DATE",
            message: "Định dạng ngày khóa học không hợp lệ.",
            requestId: `mock-${Date.now()}`,
          });
        }
        return getZonedDateParts(d).dateKey;
      };

      const normStartDate = normPatchField(patch.startDate);
      const normStartAt = normPatchField(rawPatch.startAt);
      if (normStartDate !== undefined && normStartAt !== undefined) {
        if ((normStartDate === null) !== (normStartAt === null)) {
          throw new ApiError({
            statusCode: 400,
            code: "CONFLICTING_COURSE_DATES",
            message: "startAt và startDate mâu thuẫn.",
            requestId: `mock-${Date.now()}`,
          });
        }
        if (normStartDate && normStartAt && parseMockDateKey(normStartDate) !== parseMockDateKey(normStartAt)) {
          throw new ApiError({
            statusCode: 400,
            code: "CONFLICTING_COURSE_DATES",
            message: "startAt và startDate mâu thuẫn.",
            requestId: `mock-${Date.now()}`,
          });
        }
      }

      const normEndDate = normPatchField(patch.endDate);
      const normEndAt = normPatchField(rawPatch.endAt);
      if (normEndDate !== undefined && normEndAt !== undefined) {
        if ((normEndDate === null) !== (normEndAt === null)) {
          throw new ApiError({
            statusCode: 400,
            code: "CONFLICTING_COURSE_DATES",
            message: "endAt và endDate mâu thuẫn.",
            requestId: `mock-${Date.now()}`,
          });
        }
        if (normEndDate && normEndAt && parseMockDateKey(normEndDate) !== parseMockDateKey(normEndAt)) {
          throw new ApiError({
            statusCode: 400,
            code: "CONFLICTING_COURSE_DATES",
            message: "endAt và endDate mâu thuẫn.",
            requestId: `mock-${Date.now()}`,
          });
        }
      }

      const isClearingStart = normStartDate === null || normStartAt === null;
      const rawNewStart = !isClearingStart ? (normStartDate ?? normStartAt) : undefined;
      if (rawNewStart) parseMockDateKey(rawNewStart);
      const resolvedStartDate = isClearingStart
        ? undefined
        : rawNewStart
          ? rawNewStart
          : course.startDate;
      const resolvedStartKey = resolvedStartDate ? parseMockDateKey(resolvedStartDate) : undefined;

      const isClearingEnd = normEndDate === null || normEndAt === null;
      const rawNewEnd = !isClearingEnd ? (normEndDate ?? normEndAt) : undefined;
      if (rawNewEnd) parseMockDateKey(rawNewEnd);
      const default12wEnd = resolvedStartKey ? addDaysToDateKey(resolvedStartKey, 84) : undefined;
      const isAddingStartToUndated = !course.startDate && !course.endDate && Boolean(rawNewStart);
      const resolvedEndDate = rawNewEnd
        ? rawNewEnd
        : isClearingEnd
          ? default12wEnd
          : isAddingStartToUndated
            ? default12wEnd
            : course.endDate;
      if (resolvedStartKey && resolvedEndDate && resolvedStartKey > parseMockDateKey(resolvedEndDate)) {
        throw new ApiError({
          statusCode: 400,
          code: "INVALID_COURSE_DATE_RANGE",
          message: "Ngày khai giảng không được lớn hơn ngày kết thúc.",
          requestId: `mock-${Date.now()}`,
        });
      }

      const prevStartKey = course.startDate ? parseMockDateKey(course.startDate) : undefined;
      const requestedPatchStatus = (patch.status ?? course.status) as CourseStatus;
      const todayKeyForPatch = getZonedDateParts(new Date()).dateKey;
      const resolvedStatus: CourseStatus =
        (resolvedStartKey !== prevStartKey || isClearingStart || patch.status !== undefined) &&
          (requestedPatchStatus === "active" || requestedPatchStatus === "upcoming")
          ? resolvedStartKey && resolvedStartKey > todayKeyForPatch
            ? "upcoming"
            : "active"
          : requestedPatchStatus;
      const cleanPatch: Record<string, unknown> = { ...patch };
      delete cleanPatch.startAt;
      delete cleanPatch.endAt;
      Object.assign(course, cleanPatch, {
        status: resolvedStatus,
        startDate: resolvedStartDate,
        endDate: resolvedEndDate,
        defaultMeetUrl:
          patch.defaultMeetUrl === null
            ? undefined
            : patch.defaultMeetUrl !== undefined
              ? patch.defaultMeetUrl || undefined
              : course.defaultMeetUrl,
      });
      if (patch.teacherId) {
        course.teacherName =
          mockState.users.find((u) => u.id === patch.teacherId)?.fullName ?? course.teacherName;
      }
      return course as T;
    }
  }

  // Lessons
  if (method === "GET" && (pathname === "/lessons" || pathname === "/lessons/mine")) {
    const courseId = sp.get("courseId");
    const fromParam = sp.get("from");
    const toParam = sp.get("to");
    const fromMs = fromParam ? Date.parse(fromParam) : null;
    const toMs = toParam ? Date.parse(toParam) : null;

    const items = mockState.lessons
      .filter((l) => (!courseId ? true : l.courseId === courseId))
      .filter((l) => (fromMs !== null && !Number.isNaN(fromMs) ? Date.parse(l.endTime) >= fromMs : true))
      .filter((l) => (toMs !== null && !Number.isNaN(toMs) ? Date.parse(l.startTime) < toMs : true))
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
    return paginate(items, sp) as T;
  }
  if (method === "GET" && pathname === "/lessons/calendar-feed") {
    const user = getCurrentUser();
    const isAdmin = user.roles.includes("admin");
    const isTeacher = user.roles.includes("teacher");
    const isStudent = user.roles.includes("student");
    const nowMs = Date.now();
    const nowParts = getZonedDateParts(new Date(nowMs));
    const defaultFrom = new Date(Date.UTC(nowParts.year, nowParts.month - 1, 1) - 7 * 3600_000);
    const defaultTo = new Date(Date.UTC(nowParts.year, nowParts.month, 0, 23, 59, 59, 999) - 7 * 3600_000);
    const fromParam = sp.get("from");
    const toParam = sp.get("to");
    const courseIdParam = sp.get("courseId");
    const fromDate = fromParam ? new Date(fromParam) : defaultFrom;
    const toDate = toParam ? new Date(toParam) : defaultTo;
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime()) || fromDate > toDate) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_DATE_RANGE",
        message: "Khoảng thời gian from/to không hợp lệ.",
        requestId: `mock-${Date.now()}`,
      });
    }

    const allowedCourses = mockState.courses.filter((c) => {
      if (c.status === "archived") return false;
      if (isAdmin) return true;
      if (isTeacher && c.teacherId === user.id) return true;
      if (isStudent) {
        const roster = mockState.courseStudents[c.id] ?? [];
        const enrolled = roster.some((s) => s.studentId === user.id && s.status !== "inactive");
        return enrolled && (c.status === "active" || c.status === "upcoming" || c.status === "completed");
      }
      return false;
    });

    if (courseIdParam && !isAdmin && !allowedCourses.some((c) => c.id === courseIdParam)) {
      throw new ApiError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Bạn không có quyền xem lịch của khóa học này.",
        requestId: `mock-${Date.now()}`,
      });
    }

    const targetCourses = courseIdParam
      ? allowedCourses.filter((c) => c.id === courseIdParam)
      : allowedCourses;
    const targetCourseIds = new Set(targetCourses.map((c) => c.id));
    const courseTitleMap = new Map(targetCourses.map((c) => [c.id, c.title]));
    const teacherCourseIds = new Set(
      targetCourses.filter((c) => c.teacherId === user.id).map((c) => c.id),
    );

    const events: UnifiedCalendarEvent[] = [];
    const fromMs = fromDate.getTime();
    const toMs = toDate.getTime();

    for (const lesson of mockState.lessons) {
      if (!targetCourseIds.has(lesson.courseId)) continue;
      const startStr = lesson.startAt || lesson.startTime;
      const endStr = lesson.endAt || lesson.endTime;
      const startMs = Date.parse(startStr);
      const endMs = Date.parse(endStr);
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) continue;
      if (startMs > toMs || endMs < fromMs) continue;

      const effectiveStatus =
        lesson.status === "cancelled" || lesson.status === "completed"
          ? lesson.status
          : nowMs >= endMs
            ? "completed"
            : nowMs >= startMs
              ? "live"
              : "scheduled";
      const meetUnlocked =
        effectiveStatus !== "cancelled" &&
        Boolean(lesson.meetUrl) &&
        nowMs >= startMs - 15 * 60_000 &&
        nowMs <= endMs + 30 * 60_000;
      const managesCourse = isAdmin || teacherCourseIds.has(lesson.courseId);
      const absentSet = new Set(lesson.absentStudentIds ?? []);
      const attendanceState =
        effectiveStatus === "cancelled"
          ? "CANCELLED"
          : effectiveStatus === "completed"
            ? isStudent && !managesCourse
              ? absentSet.has(user.id)
                ? "ABSENT"
                : "PRESENT"
              : undefined
            : "UPCOMING";

      events.push({
        id: `lesson:${lesson.id}`,
        kind: "LESSON",
        startAt: new Date(startMs).toISOString(),
        endAt: new Date(endMs).toISOString(),
        courseId: lesson.courseId,
        courseTitle: courseTitleMap.get(lesson.courseId) ?? lesson.courseTitle,
        title: lesson.title,
        status: effectiveStatus,
        meetUrl: lesson.meetUrl ?? null,
        meetUnlocked,
        isMakeup: Boolean(lesson.isMakeup || lesson.makeupForLessonId),
        ...(attendanceState ? { attendanceState } : {}),
        ctaHref:
          meetUnlocked && lesson.meetUrl ? lesson.meetUrl : `/courses/${lesson.courseId}`,
        ctaLabel:
          meetUnlocked && lesson.meetUrl
            ? "Vào lớp"
            : managesCourse && effectiveStatus !== "cancelled"
              ? effectiveStatus === "completed"
                ? "Điểm danh"
                : "Quản lý buổi"
              : "Xem lớp",
      });
    }

    for (const asg of mockState.assignments) {
      if (!targetCourseIds.has(asg.courseId)) continue;
      if (
        asg.status !== "scheduled" &&
        asg.status !== "published" &&
        asg.status !== "available" &&
        asg.status !== "active"
      ) {
        continue;
      }
      const managesCourse = isAdmin || teacherCourseIds.has(asg.courseId);
      const sa = !managesCourse
        ? mockState.studentAssignments.find(
          (item) => item.assignmentId === asg.id && (!item.studentId || item.studentId === user.id),
        )
        : undefined;
      if (sa?.status === "excused") continue;
      const dueStr = sa?.effectiveDueAt ?? asg.dueAt;
      const dueMs = Date.parse(dueStr);
      if (Number.isNaN(dueMs) || dueMs < fromMs || dueMs > toMs) continue;

      events.push({
        id: `assignment:${asg.id}`,
        kind: "ASSIGNMENT_DEADLINE",
        startAt: new Date(dueMs).toISOString(),
        courseId: asg.courseId,
        courseTitle: courseTitleMap.get(asg.courseId) ?? asg.courseTitle,
        title: asg.title,
        status: sa?.status ?? asg.status,
        ctaHref: managesCourse
          ? `/teacher/assignments/${asg.id}`
          : sa
            ? `/assignments/${sa.studentAssignmentId}`
            : `/courses/${asg.courseId}`,
        ctaLabel: managesCourse
          ? "Xem bài giao"
          : sa
            ? sa.status === "passed" || sa.status === "completed"
              ? "Xem kết quả"
              : "Làm bài"
            : "Xem lớp",
      });
    }

    for (const session of mockState.mockExamSessions) {
      if (session.status === "ARCHIVED" || !session.courseId || !session.opensAt) continue;
      if (!targetCourseIds.has(session.courseId)) continue;
      const openMs = Date.parse(session.opensAt);
      const closeMs = session.closesAt ? Date.parse(session.closesAt) : openMs;
      if (Number.isNaN(openMs) || Number.isNaN(closeMs)) continue;
      if (openMs > toMs || closeMs < fromMs) continue;
      const managesCourse = isAdmin || teacherCourseIds.has(session.courseId);
      const effStatus =
        session.closesAt && nowMs >= closeMs
          ? "CLOSED"
          : nowMs < openMs
            ? "SCHEDULED"
            : "LIVE";
      events.push({
        id: `mock_exam:${session.id}`,
        kind: "MOCK_EXAM",
        startAt: new Date(openMs).toISOString(),
        ...(session.closesAt ? { endAt: new Date(closeMs).toISOString() } : {}),
        courseId: session.courseId,
        courseTitle: courseTitleMap.get(session.courseId),
        title: session.title,
        status: effStatus,
        ctaHref: managesCourse ? "/teacher/mock-exams" : "/student/practice?tab=mock",
        ctaLabel: managesCourse ? "Giám sát thi thử" : "Vào phòng thi",
      });
    }

    events.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      events,
    } as T;
  }
  const lessonAttendanceMatch = /^\/lessons\/([^/]+)\/attendance$/.exec(pathname);
  if (lessonAttendanceMatch && (method === "GET" || method === "PUT")) {
    const user = getCurrentUser();
    const isAdmin = user.roles.includes("admin");
    const isTeacher = user.roles.includes("teacher");
    const lesson = mockState.lessons.find((l) => l.id === lessonAttendanceMatch[1]);
    if (!lesson) notFound("Không tìm thấy buổi học.");
    const course = mockState.courses.find((c) => c.id === lesson.courseId);
    if (!isAdmin && (!isTeacher || !course || course.teacherId !== user.id)) {
      throw new ApiError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Chỉ giáo viên phụ trách hoặc quản trị viên mới có thể điểm danh.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const roster = mockState.courseStudents[lesson.courseId] ?? [];
    if (method === "PUT") {
      if (lesson.status === "cancelled") {
        throw new ApiError({
          statusCode: 422,
          code: "LESSON_CANCELLED",
          message: "Không thể điểm danh cho buổi học đã hủy.",
          requestId: `mock-${Date.now()}`,
        });
      }
      const payload = (options.body ?? { absentStudentIds: [] }) as UpdateLessonAttendanceRequest;
      const enrolledIds = new Set(roster.map((s) => s.studentId));
      const uniqueAbsent: string[] = [];
      const seen = new Set<string>();
      for (const sid of payload.absentStudentIds ?? []) {
        if (!enrolledIds.has(sid)) {
          throw new ApiError({
            statusCode: 400,
            code: "STUDENT_NOT_ENROLLED",
            message: "Một hoặc nhiều học viên không thuộc khóa học này.",
            requestId: `mock-${Date.now()}`,
          });
        }
        if (!seen.has(sid)) {
          seen.add(sid);
          uniqueAbsent.push(sid);
        }
      }
      lesson.absentStudentIds = uniqueAbsent;
      lesson.attendanceUpdatedAt = new Date().toISOString();
      lesson.attendanceUpdatedBy = user.id;
    }

    const absentSet = new Set(lesson.status === "cancelled" ? [] : (lesson.absentStudentIds ?? []));
    const students = roster.map((s) => ({
      studentId: s.studentId,
      fullName: s.fullName,
      isAbsent: absentSet.has(s.studentId),
    }));
    const absentCount = students.filter((s) => s.isAbsent).length;
    return {
      lessonId: lesson.id,
      courseId: lesson.courseId,
      title: lesson.title,
      status: lesson.status ?? "scheduled",
      presentCount: students.length - absentCount,
      absentCount,
      attendanceUpdatedAt: lesson.attendanceUpdatedAt ?? null,
      attendanceUpdatedBy: lesson.attendanceUpdatedBy ?? null,
      students,
    } as T;
  }
  const lessonCancelMatch = /^\/lessons\/([^/]+)\/cancel$/.exec(pathname);
  if (lessonCancelMatch && (method === "POST" || method === "PATCH")) {
    const user = getCurrentUser();
    const isAdmin = user.roles.includes("admin");
    const isTeacher = user.roles.includes("teacher");
    const lesson = mockState.lessons.find((l) => l.id === lessonCancelMatch[1]);
    if (!lesson) notFound("Không tìm thấy buổi học.");
    const course = mockState.courses.find((c) => c.id === lesson.courseId);
    if (!isAdmin && (!isTeacher || !course || course.teacherId !== user.id)) {
      throw new ApiError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Chỉ giáo viên phụ trách hoặc quản trị viên mới có thể hủy buổi học.",
        requestId: `mock-${Date.now()}`,
      });
    }
    if (lesson.status === "cancelled") {
      throw new ApiError({
        statusCode: 422,
        code: "LESSON_ALREADY_CANCELLED",
        message: "Buổi học này đã được báo nghỉ trước đó.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const endMs = Date.parse(lesson.endAt || lesson.endTime);
    if (lesson.status === "completed" || (!Number.isNaN(endMs) && Date.now() >= endMs)) {
      throw new ApiError({
        statusCode: 422,
        code: "CANNOT_CANCEL_COMPLETED",
        message: "Không thể hủy buổi học đã kết thúc.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const body = (options.body ?? {}) as CancelLessonRequest;
    const hasMakeupStart = Boolean(body.makeupStartAt);
    const hasMakeupEnd = Boolean(body.makeupEndAt);
    if (hasMakeupStart !== hasMakeupEnd) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_MAKEUP_TIME",
        message: "Cần cung cấp đầy đủ giờ bắt đầu và kết thúc buổi học bù.",
        requestId: `mock-${Date.now()}`,
      });
    }
    if (hasMakeupStart && hasMakeupEnd && Date.parse(body.makeupStartAt!) >= Date.parse(body.makeupEndAt!)) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_MAKEUP_TIME",
        message: "Giờ kết thúc buổi học bù phải sau giờ bắt đầu.",
        requestId: `mock-${Date.now()}`,
      });
    }

    lesson.status = "cancelled";
    lesson.absentStudentIds = [];
    if (body.reason?.trim()) {
      lesson.cancelReason = body.reason.trim();
    }

    let makeupLesson = null;
    if (hasMakeupStart && hasMakeupEnd) {
      makeupLesson = {
        id: `les-makeup-${Date.now()}`,
        courseId: lesson.courseId,
        courseTitle: lesson.courseTitle,
        teacherName: lesson.teacherName,
        title: body.makeupTitle?.trim() || `Học bù: ${lesson.title}`,
        description: lesson.description,
        content: lesson.content,
        type: lesson.type,
        status: "scheduled" as const,
        startAt: body.makeupStartAt!,
        endAt: body.makeupEndAt!,
        startTime: body.makeupStartAt!,
        endTime: body.makeupEndAt!,
        timezone: lesson.timezone || "Asia/Ho_Chi_Minh",
        meetUrl: lesson.meetUrl,
        absentStudentIds: [],
        makeupForLessonId: lesson.id,
        isMakeup: true,
      };
      mockState.lessons.push(makeupLesson);
    }

    return {
      ...lesson,
      makeupLesson,
    } as T;
  }
  if (method === "POST" && pathname === "/lessons") {
    const body = options.body as CreateLessonRequest;
    const startStr = body.startTime || body.startAt || "";
    const endStr = body.endTime || body.endAt || "";
    if (!startStr || !endStr || Date.parse(startStr) >= Date.parse(endStr)) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_LESSON_TIME",
        message: "Thời gian kết thúc buổi học phải sau thời gian bắt đầu.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const course = mockState.courses.find((c) => c.id === body.courseId);
    const created = {
      id: `les-${Date.now()}`,
      ...body,
      startTime: startStr,
      endTime: endStr,
      startAt: startStr,
      endAt: endStr,
      description: body.description ?? body.content,
      type: body.type ?? (body.meetUrl ? "live_meet" : "workshop"),
      status: "scheduled" as const,
      timezone: body.timezone ?? "Asia/Ho_Chi_Minh",
      courseTitle: course?.title,
      teacherName: course?.teacherName ?? getCurrentUser().fullName,
    };
    mockState.lessons.unshift(created);
    return created as T;
  }
  const lessonMatch = /^\/lessons\/([^/]+)$/.exec(pathname);
  if (lessonMatch && method === "PATCH") {
    const lesson = mockState.lessons.find((l) => l.id === lessonMatch[1]);
    if (!lesson) notFound("Không tìm thấy buổi học.");
    const patch = options.body as UpdateLessonRequest;
    const nextStart = patch.startTime ?? patch.startAt ?? lesson.startTime;
    const nextEnd = patch.endTime ?? patch.endAt ?? lesson.endTime;
    if (Date.parse(nextStart) >= Date.parse(nextEnd)) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_LESSON_TIME",
        message: "Thời gian kết thúc buổi học phải sau thời gian bắt đầu.",
        requestId: `mock-${Date.now()}`,
      });
    }
    Object.assign(lesson, patch, {
      startTime: nextStart,
      endTime: nextEnd,
      startAt: nextStart,
      endAt: nextEnd,
      description: patch.description ?? patch.content ?? lesson.description,
    });
    return lesson as T;
  }
  if (lessonMatch && method === "DELETE") {
    const idx = mockState.lessons.findIndex((l) => l.id === lessonMatch[1]);
    if (idx === -1) notFound("Không tìm thấy buổi học.");
    const [removed] = mockState.lessons.splice(idx, 1);
    return { deleted: true, id: removed?.id ?? lessonMatch[1] } as T;
  }

  // Exercises
  if (method === "GET" && pathname === "/exercises") {
    const type = sp.get("type");
    const status = sp.get("status");
    const search = sp.get("search")?.trim().toLowerCase();
    let list = mockState.exercises;
    if (type) {
      list = list.filter((e) => e.type === type);
    }
    if (status) {
      list = list.filter((e) => e.status === status);
    }
    if (search) {
      list = list.filter(
        (e) =>
          e.title.toLowerCase().includes(search) ||
          e.id.toLowerCase().includes(search),
      );
    }
    return paginate(list, sp) as T;
  }
  if (method === "POST" && pathname === "/exercises") {
    const body = options.body as CreateExerciseRequest;
    const created = {
      id: `ex-${Date.now()}`,
      title: body.title,
      type: body.type,
      status: "draft" as const,
      version: 1,
      instructions: body.instructions ?? body.description,
      passageHtml: body.passageHtml ?? body.passage,
      audioAssetId: body.audioAssetId ?? body.audioAssets?.[0]?.objectKey,
      durationMinutes:
        body.durationMinutes ??
        (body.audioAssets?.[0]?.durationSeconds
          ? Math.round(body.audioAssets[0].durationSeconds / 60)
          : 20),
      passThreshold: PASS_SCORE_THRESHOLD,
      questions: body.questions.map((q, idx) => ({
        ...q,
        id: q.id || q.questionId || `q-${Date.now()}-${idx}`,
        orderIndex: q.orderIndex ?? idx + 1,
        type: q.type as QuestionType,
        options: q.options as QuestionOption[] | undefined,
        correctAnswer:
          q.correctAnswer ??
          q.answerSpecification?.correctKey ??
          q.answerSpecification?.acceptedAnswers?.[0] ??
          "",
      })),
      createdAt: new Date().toISOString(),
    };
    mockState.exercises.unshift(created);
    return created as T;
  }
  const exerciseMatch = /^\/exercises\/([^/]+)(?:\/(publish|versions))?$/.exec(pathname);
  if (exerciseMatch) {
    const exercise = mockState.exercises.find((e) => e.id === exerciseMatch[1]);
    if (!exercise) notFound("Không tìm thấy bài tập.");
    const action = exerciseMatch[2];
    if (!action && method === "GET") return exercise as T;
    if (!action && method === "PATCH") {
      const body = options.body as UpdateExerciseRequest;
      if (
        exercise.status === "published" &&
        (body.questions !== undefined ||
          body.passageHtml !== undefined ||
          body.passage !== undefined ||
          body.audioAssetId !== undefined ||
          body.audioAssets !== undefined ||
          body.type !== undefined ||
          body.durationMinutes !== undefined)
      ) {
        throw new ApiError({
          statusCode: 409,
          code: "EXERCISE_PUBLISHED_IMMUTABLE",
          message:
            "Đề đã xuất bản không thể sửa trực tiếp câu hỏi, bài đọc hoặc âm thanh. Hãy tạo phiên bản mới.",
          requestId: `mock-${Date.now()}`,
        });
      }
      if (body.passage !== undefined) exercise.passageHtml = body.passage;
      if (body.description !== undefined) exercise.instructions = body.description;
      if (body.audioAssets?.[0]?.objectKey !== undefined)
        exercise.audioAssetId = body.audioAssets[0].objectKey;
      if (body.questions) {
        exercise.questions = body.questions.map((q, idx) => ({
          ...q,
          id: q.id || q.questionId || `q-${exercise.id}-${idx + 1}`,
          orderIndex: q.orderIndex ?? idx + 1,
          type: q.type as QuestionType,
          options: q.options as QuestionOption[] | undefined,
          correctAnswer:
            q.correctAnswer ??
            q.answerSpecification?.correctKey ??
            q.answerSpecification?.acceptedAnswers?.[0] ??
            "",
        }));
      }
      const { questions: _ignoredQuestions, ...rest } = body;
      void _ignoredQuestions;
      Object.assign(exercise, rest, { updatedAt: new Date().toISOString() });
      return exercise as T;
    }
    if (action === "publish" && method === "POST") {
      if (exercise.questions.length === 0) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Bài tập cần ít nhất 1 câu hỏi trước khi xuất bản.",
          requestId: `mock-${Date.now()}`,
        });
      }
      if (exercise.type === "reading" && !exercise.passageHtml?.trim()) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Bài Reading cần có nội dung bài đọc trước khi xuất bản.",
          requestId: `mock-${Date.now()}`,
        });
      }
      if (exercise.type === "listening" && !exercise.audioAssetId?.trim()) {
        throw new ApiError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Bài Listening cần có tệp âm thanh trước khi xuất bản.",
          requestId: `mock-${Date.now()}`,
        });
      }
      exercise.status = "published";
      exercise.updatedAt = new Date().toISOString();
      return exercise as T;
    }
    if (action === "versions" && method === "POST") {
      const baseId = exercise.id.replace(/-v\d+$/, "");
      const maxVer = mockState.exercises
        .filter((e) => e.id === baseId || e.id.startsWith(`${baseId}-v`))
        .reduce((max, item) => Math.max(max, item.version), exercise.version);
      const nextVer = maxVer + 1;
      const cloned = {
        ...exercise,
        id: `${baseId}-v${nextVer}`,
        version: nextVer,
        status: "draft" as const,
        questions: exercise.questions.map((q, idx) => ({
          ...q,
          id: `${baseId}-v${nextVer}-q-${idx + 1}`,
        })),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      mockState.exercises.unshift(cloned);
      return cloned as T;
    }
  }

  // Assignments
  if (method === "GET" && pathname === "/assignments/schedule-health") {
    const todayKey = getZonedDateParts(new Date()).dateKey;
    const [ty, tm, td] = todayKey.split("-").map(Number);
    const todayUtcDay = new Date(Date.UTC(ty ?? 2026, (tm ?? 1) - 1, td ?? 1)).getUTCDay();
    const daysUntilNextMonday = todayUtcDay === 0 ? 1 : 8 - todayUtcDay;
    const nextWeekStartVn = addDaysToDateKey(todayKey, daysUntilNextMonday);
    const nextWeekEndVn = addDaysToDateKey(nextWeekStartVn, 6);
    const fmtShort = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    const weekLabel = `${fmtShort(nextWeekStartVn)} - ${fmtShort(nextWeekEndVn)}`;

    const courses = mockState.courses
      .filter((c) => c.status === "active" || c.status === "upcoming")
      .map((c) => {
        const nextWeekAssignmentsCount = mockState.assignments.filter(
          (a) =>
            a.courseId === c.id &&
            a.status !== "archived" &&
            a.status !== "draft" &&
            a.assignedDate >= nextWeekStartVn &&
            a.assignedDate <= nextWeekEndVn,
        ).length;
        return {
          courseId: c.id,
          courseTitle: c.title,
          code: c.code,
          status: c.status,
          nextWeekAssignmentsCount,
          weekLabel,
        };
      });

    return {
      nextWeekStartVn,
      nextWeekEndVn,
      weekLabel,
      courses,
      unscheduledCourses: courses
        .filter((c) => c.nextWeekAssignmentsCount === 0)
        .map(({ courseId, courseTitle, code, status }) => ({
          courseId,
          courseTitle,
          code,
          status,
          weekLabel,
        })),
    } as T;
  }
  if (method === "GET" && pathname === "/assignments/mine") {
    const user = getCurrentUser();
    const statusFilter = sp.get("status");
    const mine = mockState.studentAssignments.filter(
      (sa) => !sa.studentId || sa.studentId === user.id,
    );
    const items = statusFilter ? mine.filter((sa) => sa.status === statusFilter) : mine;
    const tab = sp.get("tab") as AssignmentFilterTab | null;
    if (!tab) return paginate(items, sp) as T;
    const now = Date.now();
    const today = getZonedDateParts(now).dateKey;
    const counts = { all: 0, today: 0, open: 0, upcoming: 0, passed: 0, failed: 0, overdue: 0 };
    const filtered = items.filter((item) => {
      const open = !item.passed && canAttemptAssignment(item, now);
      const matches = {
        all: true, today: item.assignedDate === today, open,
        upcoming: Date.parse(item.openAt) > now, passed: item.passed,
        failed: open && item.attemptsCount > 0,
        overdue: !item.passed && (item.status === "overdue" || now >= Date.parse(item.effectiveDueAt)),
      };
      for (const key of Object.keys(matches) as AssignmentFilterTab[]) {
        if (matches[key]) counts[key]++;
      }
      return matches[tab];
    });
    return { ...paginate(filtered, sp), counts } as T;
  }
  const courseAssignmentsMatch = /^\/assignments\/course\/([^/]+)$/.exec(pathname);
  if (method === "GET" && courseAssignmentsMatch) {
    const filtered = mockState.assignments.filter(
      (a) => a.courseId === courseAssignmentsMatch[1],
    );
    return paginate(filtered, sp) as T;
  }
  if (method === "POST" && pathname === "/assignments") {
    const body = options.body as CreateAssignmentRequest;
    const retryKey = body.idempotencyKey && getCurrentUser().id + ":" + body.idempotencyKey;
    const payload = JSON.stringify(body, Object.keys(body).sort());
    const previous = retryKey && assignmentRetries.get(retryKey);
    if (previous) {
      if (previous.payload !== payload) {
        throw new ApiError({ statusCode: 409, code: "IDEMPOTENCY_CONFLICT", message: "Nội dung giao bài đã thay đổi." });
      }
      return previous.assignment as T;
    }
    const examTest = body.examTestId
      ? mockState.examV2.tests.find((t) => t.id === body.examTestId)
      : undefined;
    const exercise = mockState.exercises.find((e) => e.id === body.exerciseId);

    if (!examTest && !exercise) {
      notFound("Không tìm thấy bài tập hoặc đề thi nguồn.");
    }
    if (examTest && examTest.status !== "PUBLISHED") {
      throw new ApiError({
        statusCode: 400,
        code: "EXERCISE_NOT_PUBLISHED",
        message: "Chỉ có thể giao bài tập từ đề thi ở trạng thái Đã xuất bản.",
        requestId: `mock-${Date.now()}`,
      });
    }
    if (!examTest && exercise && exercise.status !== "published") {
      throw new ApiError({
        statusCode: 400,
        code: "EXERCISE_NOT_PUBLISHED",
        message: "Chỉ có thể giao bài tập từ đề ở trạng thái Đã xuất bản.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const course = mockState.courses.find((c) => c.id === body.courseId);
    if (!course) notFound("Không tìm thấy khóa học.");
    const windowBounds = getVnDailyWindowSync(
      body.assignedDate,
      mockState.academicSettings.dailyOpenTimeHm,
      mockState.academicSettings.dailyWindowHours,
    );
    const derivedSkillType = examTest
      ? examTest.skill === "LISTENING"
        ? ("listening" as const)
        : examTest.skill === "VOCABULARY"
          ? ("vocabulary" as const)
          : examTest.skill === "GRAMMAR"
            ? ("grammar" as const)
            : ("reading" as const)
      : exercise!.type;
    const derivedSourceTitle = examTest?.title ?? exercise!.title;
    const created = {
      id: `asg-${Date.now()}-${mockState.assignments.length}`,
      courseId: body.courseId,
      courseTitle: course.title,
      exerciseId: body.exerciseId || examTest!.id,
      exerciseTitle: derivedSourceTitle,
      exerciseType: derivedSkillType,
      title: body.title,
      assignedDate: body.assignedDate,
      openAt: body.openAt ?? windowBounds.startUtcIso,
      dueAt: body.dueAt ?? windowBounds.endExclusiveUtcIso,
      timezone: body.timezone ?? "Asia/Ho_Chi_Minh",
      status:
        Date.parse(body.openAt ?? windowBounds.startUtcIso) > Date.now()
          ? ("scheduled" as const)
          : ("active" as const),
      passThreshold:
        exercise?.passThreshold ?? mockState.academicSettings.passScorePercent,
      examTestId: body.examTestId,
      requiredScope: body.requiredScope,
      requiredPartId: body.requiredPartId ?? null,
      allowedModes: body.allowedModes,
      durationSecondsOverride: body.durationSecondsOverride ?? null,
      maxAttempts: body.maxAttempts ?? null,
      allowRetake: body.allowRetake ?? true,
      strictExamMode: Boolean(body.strictExamMode),
    };
    mockState.assignments.unshift(created);
    if (retryKey) assignmentRetries.set(retryKey, { payload, assignment: created });
    const enrolled = (mockState.courseStudents[course.id] ?? []).filter(
      (s) => s.status === "active",
    );
    for (const student of enrolled) {
      mockState.studentAssignments.unshift({
        studentAssignmentId: `sa-${created.id}-${student.studentId}`,
        assignmentId: created.id,
        courseId: created.courseId,
        courseTitle: course.title,
        studentId: student.studentId,
        studentName: student.fullName,
        title: created.title,
        exerciseType: derivedSkillType,
        assignedDate: created.assignedDate,
        openAt: created.openAt,
        dueAt: created.dueAt,
        effectiveDueAt: created.dueAt,
        timezone: created.timezone,
        status: "not_started",
        attemptsCount: 0,
        bestScore: null,
        passed: false,
        answerReviewUnlocked: false,
        translationAvailable: false,
        translationStatus: "not_started",
        penaltyApplied: false,
        examTestId: body.examTestId,
        testId: body.examTestId,
        requiredScope: body.requiredScope,
        requiredPartId: body.requiredPartId ?? null,
        allowedModes: body.allowedModes,
        durationSecondsOverride: body.durationSecondsOverride ?? null,
        maxAttempts: body.maxAttempts ?? null,
        allowRetake: body.allowRetake ?? true,
        strictExamMode: Boolean(body.strictExamMode),
      });
    }
    return created as T;
  }
  const studentProgressMatch = /^\/assignments\/student-progress\/([^/]+)$/.exec(pathname);
  if (studentProgressMatch && method === "GET") {
    const targetStudentId = decodeURIComponent(studentProgressMatch[1]!);
    const rows = mockState.studentAssignments.filter(
      (sa) => (sa.studentId ?? "stu-01") === targetStudentId,
    );
    return paginate(rows, sp) as T;
  }
  const assignmentMatch = /^\/assignments\/([^/]+)(?:\/(students))?$/.exec(pathname);
  if (assignmentMatch) {
    const assignment = mockState.assignments.find((a) => a.id === assignmentMatch[1]);
    if (!assignment) notFound("Không tìm thấy bài giao.");
    if (assignmentMatch[2] === "students" && method === "GET") {
      const rows = mockState.studentAssignments.filter(
        (sa) => sa.assignmentId === assignment.id,
      );
      return paginate(rows, sp) as T;
    }
    if (method === "GET") return assignment as T;
    if (method === "PATCH") {
      Object.assign(assignment, options.body as UpdateAssignmentRequest);
      return assignment as T;
    }
  }

  // Student Assignments + Submissions + Review + Translation + Extensions
  const saSubMatch =
    /^\/student-assignments\/([^/]+)(?:\/(submissions|review|translation(?:\/(draft|submit))?|extensions))?$/.exec(
      pathname,
    );
  if (saSubMatch) {
    const saId = saSubMatch[1]!;
    const subRoute = saSubMatch[2];
    const sa = mockState.studentAssignments.find((item) => item.studentAssignmentId === saId);
    if (!sa) notFound("Không tìm thấy bài làm của học viên.");

    if (!subRoute && method === "GET") {
      if (Date.parse(sa.openAt) > Date.now()) {
        throw new ApiError({
          statusCode: 403,
          code: "ASSIGNMENT_NOT_OPEN_YET",
          message: "Bài tập chưa đến giờ mở.",
          requestId: `mock-not-open-${saId}`,
          timestamp: new Date().toISOString(),
        });
      }
      const detail = buildStudentAssignmentDetail(mockState, sa);
      if (!detail) notFound("Không tìm thấy đề bài.");
      return detail as T;
    }

    if (subRoute === "submissions") {
      if (method === "GET") {
        return (mockState.submissions[saId] ?? []) as T;
      }
      if (method === "POST") {
        const idempotencyKey = options.headers?.["Idempotency-Key"];
        if (idempotencyKey && mockState.idempotencyCache[`${saId}:${idempotencyKey}`]) {
          return mockState.idempotencyCache[`${saId}:${idempotencyKey}`] as T;
        }
        const assignment = mockState.assignments.find((a) => a.id === sa.assignmentId);
        const exercise = mockState.exercises.find((e) => e.id === assignment?.exerciseId);
        if (!exercise) notFound("Không tìm thấy bài tập nguồn.");

        const body = options.body as SubmitAnswersRequest;
        const answerMap = Object.fromEntries(
          body.answers.map((a) => [a.questionId, a.value]),
        );
        mockState.lastSubmittedAnswers[saId] = answerMap;

        const totalQuestions = Math.max(1, exercise.questions.length);
        const correctCount = exercise.questions.filter(
          (q) =>
            (answerMap[q.id] ?? "").trim().toLowerCase() ===
            q.correctAnswer.trim().toLowerCase(),
        ).length;
        const score = Math.round((correctCount / totalQuestions) * 100);
        const targetThreshold =
          assignment?.passThreshold ?? mockState.academicSettings.passScorePercent;
        const passed = score >= targetThreshold;

        const list = (mockState.submissions[saId] ??= []);
        const attemptNo = list.length + 1;
        const submittedAt = new Date().toISOString();
        const submissionId = `sub-${saId}-${attemptNo}`;

        list.unshift({ submissionId, attemptNo, score, passed, submittedAt });
        sa.attemptsCount = attemptNo;
        sa.bestScore = Math.max(sa.bestScore ?? 0, score);
        sa.passed = sa.passed || passed;
        sa.answerReviewUnlocked = sa.passed;
        sa.translationAvailable = sa.passed && sa.exerciseType === "reading";
        sa.status = sa.passed ? "passed" : "submitted";

        const result: SubmissionResult = {
          submissionId,
          attemptNo,
          score,
          passed,
          bestScore: sa.bestScore,
          answerReviewUnlocked: sa.answerReviewUnlocked,
          translationAvailable: sa.translationAvailable,
          submittedAt,
        };
        if (idempotencyKey) {
          mockState.idempotencyCache[`${saId}:${idempotencyKey}`] = result;
        }
        return result as T;
      }
    }

    if (subRoute === "review" && method === "GET") {
      if (!sa.answerReviewUnlocked) {
        throw new ApiError({
          statusCode: 403,
          code: "ANSWER_LOCKED",
          message: "Correct answers are available only after PASS",
          requestId: `mock-review-lock-${saId}`,
          timestamp: new Date().toISOString(),
        });
      }
      const assignment = mockState.assignments.find((a) => a.id === sa.assignmentId);
      const exercise = mockState.exercises.find((e) => e.id === assignment?.exerciseId);
      const v2Test = assignment?.examTestId
        ? mockState.examV2.tests.find((t) => t.id === assignment.examTestId)
        : undefined;
      if (!exercise && !v2Test) notFound();
      const submittedMap = mockState.lastSubmittedAnswers[saId] ?? {};
      if (v2Test) {
        const scopedParts =
          assignment?.requiredScope === "PART" && assignment?.requiredPartId
            ? v2Test.parts.filter((p) => p.id === assignment.requiredPartId)
            : v2Test.parts;
        const passages =
          v2Test.skill === "READING"
            ? scopedParts.map((p) => ({
              passageId: p.id,
              partNumber: p.partNumber,
              title: p.title,
              passageTitle: p.passageTitle ?? p.title,
              passageHtml: p.passageHtml ?? "",
              passageVocabs: mockState.examV2.passageVocabs[p.id] ?? [],
            }))
            : [];
        const flatQs = scopedParts.flatMap((p) =>
          p.questionGroups.flatMap((g) => g.questions),
        );
        return {
          studentAssignmentId: saId,
          passed: sa.passed,
          score: sa.bestScore ?? 0,
          title: assignment?.title ?? v2Test.title,
          exerciseType:
            v2Test.skill === "LISTENING"
              ? "listening"
              : v2Test.skill === "VOCABULARY"
                ? "vocabulary"
                : v2Test.skill === "GRAMMAR"
                  ? "grammar"
                  : "reading",
          examTestId: v2Test.id,
          testId: v2Test.id,
          passageId: passages[0]?.passageId,
          passageTitle: passages[0]?.passageTitle,
          passageHtml: passages.map((p) => p.passageHtml).filter(Boolean).join("\n\n"),
          passages,
          passageVocabs: passages[0]?.passageVocabs ?? [],
          strictExamMode: Boolean(assignment?.strictExamMode),
          items: flatQs.map((q) => {
            const corr = Array.isArray(q.correctAnswer)
              ? q.correctAnswer.join(" / ")
              : String(q.correctAnswer ?? "");
            return {
              questionId: q.id,
              orderIndex: q.questionNumber,
              prompt: q.prompt,
              studentAnswer: submittedMap[q.id] ?? "",
              correctAnswer: corr,
              isCorrect:
                (submittedMap[q.id] ?? "").trim().toLowerCase() === corr.trim().toLowerCase(),
              explanation: q.explanation,
            };
          }),
        } as T;
      }
      const exVocabs = exercise ? (mockState.examV2.passageVocabs[exercise.id] ?? []) : [];
      return {
        studentAssignmentId: saId,
        passed: sa.passed,
        score: sa.bestScore ?? 0,
        title: assignment?.title ?? exercise!.title,
        exerciseType: exercise!.type,
        ...(exercise!.type === "reading"
          ? {
            passageId: exercise!.id,
            passageTitle: exercise!.title,
            passageHtml: exercise!.passageHtml ?? "",
            passages: [
              {
                passageId: exercise!.id,
                partNumber: 1,
                title: exercise!.title,
                passageTitle: exercise!.title,
                passageHtml: exercise!.passageHtml ?? "",
                passageVocabs: exVocabs,
              },
            ],
            passageVocabs: exVocabs,
          }
          : {}),
        strictExamMode: Boolean(assignment?.strictExamMode),
        items: exercise!.questions.map((q) => ({
          questionId: q.id,
          orderIndex: q.orderIndex,
          prompt: q.prompt,
          studentAnswer: submittedMap[q.id] ?? "",
          correctAnswer: q.correctAnswer,
          isCorrect:
            (submittedMap[q.id] ?? "").trim().toLowerCase() ===
            q.correctAnswer.trim().toLowerCase(),
          explanation: q.explanation,
        })),
      } as T;
    }

    if (subRoute?.startsWith("translation")) {
      const { workspace, sampleTranslationHtml } = getOrCreateMockTranslationWorkspace(sa);
      const isNeedsRevision =
        workspace.status === "needs_revision" ||
        workspace.verdict === "NEEDS_REVISION" ||
        (workspace.status === "draft" &&
          Boolean(workspace.reviewedAt || workspace.teacherFeedback));
      const isCompleted =
        workspace.status === "submitted" ||
        workspace.status === "reviewed" ||
        workspace.status === "approved" ||
        isNeedsRevision;
      if (subRoute === "translation" && method === "GET") {
        return {
          ...workspace,
          sampleTranslationUnlocked: isCompleted,
          sampleTranslationHtml: isCompleted ? (workspace.sampleTranslationHtml ?? sampleTranslationHtml) : null,
          segments: buildClientTranslationSegments({
            passageHtml: workspace.passageHtml,
            translatedText: workspace.draftText,
            sampleTranslationHtml: isCompleted ? (workspace.sampleTranslationHtml ?? sampleTranslationHtml) : null,
            serverSegments: workspace.segments,
            isCompleted,
          }),
        } as T;
      }
      if (subRoute === "translation/draft" && method === "PUT") {
        const body = options.body as { translatedText: string };
        workspace.draftText = body.translatedText;
        workspace.status = isNeedsRevision ? "needs_revision" : "draft";
        sa.translationStatus = workspace.status;
        const unlockedSample = isNeedsRevision
          ? (workspace.sampleTranslationHtml ?? sampleTranslationHtml)
          : null;
        return {
          ...workspace,
          sampleTranslationUnlocked: isNeedsRevision,
          sampleTranslationHtml: unlockedSample,
          segments: buildClientTranslationSegments({
            passageHtml: workspace.passageHtml,
            translatedText: workspace.draftText,
            sampleTranslationHtml: unlockedSample,
            serverSegments: workspace.segments,
            isCompleted: isNeedsRevision,
          }),
        } as T;
      }
      if (subRoute === "translation/submit" && method === "POST") {
        const body = options.body as SubmitTranslationRequest;
        workspace.draftText = body.translatedText;
        workspace.status = "submitted";
        workspace.verdict = undefined;
        workspace.submittedAt = new Date().toISOString();
        workspace.sampleTranslationUnlocked = true;
        workspace.sampleTranslationHtml =
          sampleTranslationHtml ?? workspace.sampleTranslationHtml ?? null;
        workspace.segments = buildClientTranslationSegments({
          passageHtml: workspace.passageHtml,
          translatedText: workspace.draftText,
          sampleTranslationHtml: workspace.sampleTranslationHtml,
          isCompleted: true,
        });
        sa.translationStatus = "submitted";
        return workspace as T;
      }
    }

    if (subRoute === "extensions" && method === "POST") {
      if (sa.passed) {
        throw new ApiError({
          statusCode: 400,
          code: "ASSIGNMENT_ALREADY_PASSED",
          message: "Bài tập đã đạt nên không cần xin gia hạn.",
          requestId: `mock-ext-passed-${Date.now()}`,
          timestamp: new Date().toISOString(),
        });
      }
      const body = options.body as CreateExtensionRequest;
      const requestedMs = Date.parse(body.requestedDueAt);
      const currentDueMs = Date.parse(sa.effectiveDueAt);
      if (
        Number.isNaN(requestedMs) ||
        (!Number.isNaN(currentDueMs) && requestedMs <= currentDueMs) ||
        requestedMs <= Date.now()
      ) {
        throw new ApiError({
          statusCode: 400,
          code: "INVALID_REQUESTED_DUE_AT",
          message: "Hạn nộp mới đề xuất phải sau hạn nộp hiện tại và ở tương lai.",
          requestId: `mock-ext-date-${Date.now()}`,
          timestamp: new Date().toISOString(),
        });
      }
      if (!Number.isNaN(currentDueMs) && requestedMs > currentDueMs + 7 * 24 * 60 * 60 * 1000) {
        throw new ApiError({
          statusCode: 400,
          code: "EXTENSION_HORIZON_EXCEEDED",
          message: "Hạn nộp mới đề xuất không được vượt quá 7 ngày kể từ hạn hiện tại.",
          requestId: `mock-ext-horizon-${Date.now()}`,
          timestamp: new Date().toISOString(),
        });
      }

      const userId = getCurrentUser().id;
      const nowIso = new Date().toISOString();
      const trimmedReason = (body.reason ?? "").trim();
      const isOverdue =
        (!Number.isNaN(currentDueMs) && currentDueMs <= Date.now()) ||
        sa.status === "overdue";

      if (isOverdue) {
        if (!trimmedReason) {
          throw new ApiError({
            statusCode: 400,
            code: "EXTENSION_REASON_REQUIRED",
            message:
              "Vui lòng nhập lý do khi gửi yêu cầu gia hạn bài đã quá hạn để giáo viên xét duyệt.",
            requestId: `mock-ext-reason-${Date.now()}`,
            timestamp: nowIso,
          });
        }

        const alreadyPending = mockState.extensions.some(
          (ext) => ext.studentAssignmentId === saId && ext.status === "pending",
        );
        if (alreadyPending) {
          throw new ApiError({
            statusCode: 409,
            code: "EXTENSION_ALREADY_PENDING",
            message: "Bài tập này đã có yêu cầu gia hạn đang chờ giảng viên xét duyệt.",
            requestId: `mock-ext-dup-${Date.now()}`,
            timestamp: nowIso,
          });
        }

        const manualExtId = `ext-${Date.now()}-${++mockExtensionSeq}`;
        const createdManual: ExtensionRequestItem = {
          id: manualExtId,
          studentAssignmentId: saId,
          assignmentTitle: sa.title,
          courseTitle: sa.courseTitle,
          studentId: userId,
          studentName: getCurrentUser().fullName,
          approvalMode: "MANUAL_REVIEW",
          reason: trimmedReason,
          currentDueAt: sa.effectiveDueAt,
          requestedDueAt: body.requestedDueAt,
          status: "pending",
          createdAt: nowIso,
        };
        mockState.extensions.unshift(createdManual);

        mockState.notifications.unshift({
          id: `notif-${manualExtId}`,
          type: "extension_reviewed",
          title: "Học viên gửi yêu cầu gia hạn bài đã quá hạn (chờ duyệt)",
          message: `${getCurrentUser().fullName} xin gia hạn bài đã quá hạn "${sa.title}". Lý do: "${trimmedReason}"`,
          read: false,
          targetUrl: "/teacher/extensions",
          createdAt: nowIso,
        });

        return createdManual as T;
      }

      const monthKey = getMonthKeyInTimezone(new Date());
      const usedThisMonth = new Set(
        mockState.extensions
          .filter(
            (ext) =>
              ext.studentId === userId &&
              ext.status === "approved" &&
              ext.approvalMode !== "MANUAL_REVIEW" &&
              getMonthKeyInTimezone(ext.createdAt) === monthKey,
          )
          .map((ext) => ext.batchGroupId ?? ext.id),
      ).size;

      const maxExtLimit = mockState.academicSettings.maxExtensionsPerMonth;
      if (usedThisMonth >= maxExtLimit) {
        throw new ApiError({
          statusCode: 400,
          code: "EXTENSION_MONTHLY_LIMIT_REACHED",
          message: `Bạn đã sử dụng hết ${maxExtLimit}/${maxExtLimit} lượt xin gia hạn trong tháng này.`,
          requestId: `mock-ext-limit-${Date.now()}`,
          timestamp: new Date().toISOString(),
        });
      }

      const usedSlot = usedThisMonth + 1;
      const previousDueAt = sa.effectiveDueAt;
      if (!sa.originalDueAt) {
        sa.originalDueAt = sa.dueAt || sa.effectiveDueAt;
      }
      sa.effectiveDueAt = body.requestedDueAt;
      sa.status = "extended";

      const autoExtId = `ext-${Date.now()}-${++mockExtensionSeq}`;
      const created: ExtensionRequestItem = {
        id: autoExtId,
        studentAssignmentId: saId,
        assignmentTitle: sa.title,
        courseTitle: sa.courseTitle,
        studentId: userId,
        studentName: getCurrentUser().fullName,
        approvalMode: "AUTO_QUOTA",
        reason: trimmedReason,
        currentDueAt: previousDueAt,
        requestedDueAt: body.requestedDueAt,
        grantedDueAt: body.requestedDueAt,
        status: "approved",
        decisionNote: `Hệ thống tự động duyệt (${usedSlot}/${maxExtLimit} lượt trong tháng)`,
        decidedAt: nowIso,
        createdAt: nowIso,
      };
      mockState.extensions.unshift(created);

      mockState.notifications.unshift({
        id: `notif-${autoExtId}`,
        type: "extension_reviewed",
        title: `Học viên tự gia hạn bài tập (${usedSlot}/${maxExtLimit} lượt tháng)`,
        message: `${getCurrentUser().fullName} đã gia hạn bài "${sa.title}". Lý do: "${trimmedReason}"`,
        read: false,
        targetUrl: `/teacher/assignments/${sa.assignmentId}/results`,
        createdAt: nowIso,
      });

      return created as T;
    }
  }

  // Translation teacher queue & review
  if (method === "GET" && pathname === "/translations/teacher-queue") {
    const statusFilter = sp.get("status")?.trim();
    const queueTab = sp.get("queueTab")?.trim().toLowerCase();
    const courseFilter = sp.get("courseId")?.trim();
    const assignmentFilter = sp.get("assignmentId")?.trim();

    const priorityOrder: Record<TranslationWorkspace["status"], number> = {
      submitted: 0,
      needs_revision: 1,
      draft: 2,
      reviewed: 3,
      approved: 3,
      not_started: 4,
    };

    const queueItems: TranslationQueueItem[] = mockState.studentAssignments
      .filter(
        (sa) =>
          sa.exerciseType === "reading" &&
          (sa.translationAvailable || sa.translationStatus !== "not_started") &&
          (!courseFilter || sa.courseId === courseFilter) &&
          (!assignmentFilter || sa.assignmentId === assignmentFilter),
      )
      .map((summary) => {
        const { workspace, sampleTranslationHtml } = getOrCreateMockTranslationWorkspace(summary);
        const enrichedWorkspace: TranslationWorkspace = {
          ...workspace,
          sampleTranslationHtml: workspace.sampleTranslationHtml ?? sampleTranslationHtml,
          sampleTranslationUnlocked: true,
          segments: buildClientTranslationSegments({
            passageHtml: workspace.passageHtml,
            translatedText: workspace.draftText,
            sampleTranslationHtml: workspace.sampleTranslationHtml ?? sampleTranslationHtml,
            serverSegments: workspace.segments,
            isCompleted:
              workspace.status === "submitted" ||
              workspace.status === "reviewed" ||
              workspace.status === "approved",
            includeAllSamples: true,
          }),
        };
        return { summary, workspace: enrichedWorkspace };
      })
      .filter((entry) => {
        if (queueTab === "pending") {
          return entry.workspace.status === "submitted";
        }
        if (queueTab === "reviewed") {
          return (
            entry.workspace.status !== "submitted" &&
            (entry.workspace.status === "approved" ||
              entry.workspace.status === "reviewed" ||
              entry.workspace.status === "needs_revision" ||
              Boolean(entry.workspace.verdict) ||
              Boolean(entry.workspace.reviewedAt))
          );
        }
        return !statusFilter ? true : entry.workspace.status === statusFilter;
      })
      .sort((a, b) => priorityOrder[a.workspace.status] - priorityOrder[b.workspace.status]);

    return paginate(queueItems, sp) as T;
  }

  const trReviewMatch = /^\/translations\/([^/]+)\/review$/.exec(pathname);
  if (trReviewMatch && (method === "POST" || method === "PATCH")) {
    const trId = trReviewMatch[1]!;
    const workspace = Object.values(mockState.translations).find(
      (item) => item.translationId === trId,
    );
    if (!workspace) notFound("Không tìm thấy bài dịch.");
    const body = options.body as ReviewTranslationRequest;
    const isNeedsRevision =
      body.verdict === "NEEDS_REVISION" || body.decision === "needs_revision";
    workspace.verdict = isNeedsRevision ? "NEEDS_REVISION" : "APPROVED";
    workspace.status = isNeedsRevision ? "needs_revision" : "approved";
    if (isNeedsRevision && Array.isArray(workspace.segments) && workspace.segments.length > 0) {
      workspace.segments = workspace.segments.map((seg) => ({
        ...seg,
        status: "DRAFT" as const,
      }));
    }
    workspace.teacherFeedback = body.feedback ?? "";
    workspace.reviewedAt = new Date().toISOString();
    const linkedSa = mockState.studentAssignments.find(
      (sa) => sa.studentAssignmentId === workspace.studentAssignmentId,
    );
    if (linkedSa) {
      linkedSa.translationStatus = workspace.status;
    }
    return workspace as T;
  }

  // 90-Min Combined Mock Exams
  const computeMockStatus = (s: { status: string; opensAt: string | null; closesAt: string | null }) => {
    if (s.status === "ARCHIVED") return "ARCHIVED" as const;
    const now = Date.now();
    if (s.closesAt && now >= Date.parse(s.closesAt)) return "CLOSED" as const;
    if (s.opensAt && now < Date.parse(s.opensAt)) return "SCHEDULED" as const;
    return "LIVE" as const;
  };

  if (method === "POST" && pathname === "/mock-exams") {
    const body = options.body as CreateMockExamRequest;
    const user = getCurrentUser();
    const lTest = mockState.examV2.tests.find((t) => t.id === body.listeningTestId);
    const rTest = mockState.examV2.tests.find((t) => t.id === body.readingTestId);
    const created = {
      id: `mock-sess-${Date.now()}`,
      title: body.title.trim(),
      courseId: body.courseId ?? null,
      createdBy: user.id,
      milestoneType: body.milestoneType,
      milestoneOrder: body.milestoneOrder ?? (body.milestoneType === "PLACEMENT" ? 0 : 1),
      listeningTestId: body.listeningTestId,
      readingTestId: body.readingTestId,
      listeningDurationSeconds: body.listeningDurationSeconds ?? 1800,
      readingDurationSeconds: body.readingDurationSeconds ?? 3600,
      opensAt: body.opensAt ?? null,
      closesAt: body.closesAt ?? null,
      answersUnlockAt: body.answersUnlockAt ?? null,
      requiresPlacement:
        body.requiresPlacement ?? body.milestoneType !== "PLACEMENT",
      status: "SCHEDULED" as const,
    };
    const effStatus = computeMockStatus(created);
    mockState.mockExamSessions.push({ ...created, status: effStatus });
    const course = created.courseId
      ? mockState.courses.find((c) => c.id === created.courseId)
      : undefined;
    const enrolledCount = created.courseId
      ? (mockState.courseStudents[created.courseId] ?? []).filter((s) => s.status !== "inactive").length
      : 0;
    return {
      ...created,
      status: effStatus,
      effectiveStatus: effStatus,
      courseTitle: course?.title ?? null,
      listeningTestTitle: lTest?.title ?? "Listening Test",
      readingTestTitle: rTest?.title ?? "Reading Test",
      answersUnlocked: !created.answersUnlockAt || Date.now() >= Date.parse(created.answersUnlockAt),
      enrolledCount,
      submittedCount: 0,
      inProgressCount: 0,
      notStartedCount: enrolledCount,
      averageOverallBand: null,
    } as T;
  }

  if (method === "GET" && pathname === "/mock-exams/student") {
    const user = getCurrentUser();
    const isAdminOrTeacher = user.roles.includes("admin") || user.roles.includes("teacher");
    const enrolledCourseIds = new Set<string>();
    for (const [cid, roster] of Object.entries(mockState.courseStudents)) {
      if (roster.some((stu) => stu.studentId === user.id && stu.status !== "inactive")) {
        enrolledCourseIds.add(cid);
      }
    }
    const now = Date.now();
    const items = mockState.mockExamSessions
      .filter((s) => {
        if (s.status === "ARCHIVED") return false;
        if (isAdminOrTeacher || !s.courseId) return true;
        return enrolledCourseIds.has(s.courseId);
      })
      .sort((a, b) => a.milestoneOrder - b.milestoneOrder)
      .map((s) => {
        const part = mockState.mockExamParticipations.find(
          (p) => p.sessionId === s.id && p.studentId === user.id,
        ) ?? null;
        const blockingPlacement =
          s.requiresPlacement && s.milestoneType !== "PLACEMENT" && part?.phase !== "SUBMITTED"
            ? mockState.mockExamSessions.find(
                (ps) =>
                  ps.milestoneType === "PLACEMENT" &&
                  ps.status !== "ARCHIVED" &&
                  (!ps.courseId || ps.courseId === s.courseId) &&
                  !mockState.mockExamParticipations.some(
                    (pp) => pp.sessionId === ps.id && pp.studentId === user.id && pp.phase === "SUBMITTED",
                  ),
              ) ?? null
            : null;
        const lTest = mockState.examV2.tests.find((t) => t.id === s.listeningTestId);
        const rTest = mockState.examV2.tests.find((t) => t.id === s.readingTestId);
        const course = s.courseId ? mockState.courses.find((c) => c.id === s.courseId) : undefined;
        return {
          ...s,
          courseTitle: course?.title ?? null,
          listeningTestTitle: lTest?.title ?? "Listening Test",
          readingTestTitle: rTest?.title ?? "Reading Test",
          effectiveStatus: computeMockStatus(s),
          answersUnlocked: !s.answersUnlockAt || now >= Date.parse(s.answersUnlockAt),
          placementRequired: Boolean(blockingPlacement),
          placementSessionId: blockingPlacement?.id ?? null,
          placementSessionTitle: blockingPlacement?.title ?? null,
          participation: part,
        };
      });
    return { items } as T;
  }

  if (method === "GET" && pathname === "/mock-exams/teacher") {
    const courseIdFilter = sp.get("courseId");
    const now = Date.now();
    const items = mockState.mockExamSessions
      .filter((s) => s.status !== "ARCHIVED" && (!courseIdFilter || s.courseId === courseIdFilter))
      .sort((a, b) => a.milestoneOrder - b.milestoneOrder)
      .map((s) => {
        const course = s.courseId ? mockState.courses.find((c) => c.id === s.courseId) : undefined;
        const roster = s.courseId ? mockState.courseStudents[s.courseId] ?? [] : [];
        const parts = mockState.mockExamParticipations.filter((p) => p.sessionId === s.id);
        const submittedCount = parts.filter((p) => p.phase === "SUBMITTED").length;
        const inProgressCount = parts.filter((p) => p.phase !== "SUBMITTED").length;
        const enrolledCount = Math.max(roster.length, parts.length);
        const bands = parts
          .filter((p) => p.phase === "SUBMITTED" && typeof p.overallBand === "number")
          .map((p) => p.overallBand!);
        const avg =
          bands.length > 0
            ? Math.round((bands.reduce((a, b) => a + b, 0) / bands.length) * 2) / 2
            : null;
        const lTest = mockState.examV2.tests.find((t) => t.id === s.listeningTestId);
        const rTest = mockState.examV2.tests.find((t) => t.id === s.readingTestId);
        return {
          ...s,
          courseTitle: course?.title ?? null,
          listeningTestTitle: lTest?.title ?? "Listening Test",
          readingTestTitle: rTest?.title ?? "Reading Test",
          effectiveStatus: computeMockStatus(s),
          answersUnlocked: !s.answersUnlockAt || now >= Date.parse(s.answersUnlockAt),
          enrolledCount,
          submittedCount,
          inProgressCount,
          notStartedCount: Math.max(0, enrolledCount - submittedCount - inProgressCount),
          averageOverallBand: avg,
        };
      });
    return { items } as T;
  }

  const mockStartMatch = /^\/mock-exams\/([^/]+)\/start$/.exec(pathname);
  if (method === "POST" && mockStartMatch) {
    const user = getCurrentUser();
    const session = mockState.mockExamSessions.find((s) => s.id === mockStartMatch[1]);
    if (!session) notFound("Không tìm thấy kỳ thi thử.");
    const existing = mockState.mockExamParticipations.find(
      (p) => p.sessionId === session.id && p.studentId === user.id,
    );
    if (existing) {
      if (existing.phase === "SUBMITTED") {
        throw new ApiError({
          statusCode: 409,
          code: "MOCK_EXAM_ALREADY_SUBMITTED",
          message: "Bạn đã hoàn thành kỳ thi thử này.",
        });
      }
      const attId = existing.phase === "READING" ? existing.readingAttemptId : existing.listeningAttemptId;
      const att = attId ? getMockExamAttemptDetailInState(mockState.examV2, attId) : null;
      if (att) return { sessionId: session.id, participation: existing, attempt: att } as T;
    }
    const now = Date.now();
    if (session.opensAt && now < Date.parse(session.opensAt)) {
      throw new ApiError({
        statusCode: 403,
        code: "MOCK_EXAM_NOT_OPEN",
        message: "Kỳ thi thử chưa đến giờ mở.",
      });
    }
    if (session.closesAt && now >= Date.parse(session.closesAt)) {
      throw new ApiError({
        statusCode: 403,
        code: "MOCK_EXAM_CLOSED",
        message: "Kỳ thi thử đã đóng.",
      });
    }
    if (session.requiresPlacement && session.milestoneType !== "PLACEMENT") {
      const blocking = mockState.mockExamSessions.find(
        (ps) =>
          ps.milestoneType === "PLACEMENT" &&
          ps.status !== "ARCHIVED" &&
          (!ps.courseId || ps.courseId === session.courseId) &&
          !mockState.mockExamParticipations.some(
            (pp) => pp.sessionId === ps.id && pp.studentId === user.id && pp.phase === "SUBMITTED",
          ),
      );
      if (blocking) {
        throw new ApiError({
          statusCode: 403,
          code: "PLACEMENT_REQUIRED",
          message: "Bạn cần hoàn thành Test đầu vào trước khi vào thi thử.",
          details: { placementSessionId: blocking.id },
        });
      }
    }
    const attempt = createMockExamLegAttemptInState(mockState.examV2, {
      sessionId: session.id,
      studentId: user.id,
      testId: session.listeningTestId,
      durationSeconds: session.listeningDurationSeconds,
    });
    const participation = {
      id: `mep-${Date.now()}`,
      sessionId: session.id,
      studentId: user.id,
      phase: "LISTENING" as const,
      listeningAttemptId: attempt.attemptId,
      readingAttemptId: null,
      startedAt: new Date(now).toISOString(),
      completedAt: null,
      listeningCorrectCount: null,
      readingCorrectCount: null,
      listeningTotalQuestions: null,
      readingTotalQuestions: null,
      listeningBand: null,
      readingBand: null,
      overallBand: null,
    };
    mockState.mockExamParticipations.push(participation);
    return { sessionId: session.id, participation, attempt } as T;
  }

  const mockAdvanceMatch = /^\/mock-exams\/([^/]+)\/advance-to-reading$/.exec(pathname);
  if (method === "POST" && mockAdvanceMatch) {
    const user = getCurrentUser();
    const session = mockState.mockExamSessions.find((s) => s.id === mockAdvanceMatch[1]);
    if (!session) notFound("Không tìm thấy kỳ thi thử.");
    const part = mockState.mockExamParticipations.find(
      (p) => p.sessionId === session.id && p.studentId === user.id,
    );
    if (!part) notFound("Không tìm thấy lượt dự thi thử.");
    if (part.phase === "SUBMITTED") {
      throw new ApiError({
        statusCode: 409,
        code: "MOCK_EXAM_ALREADY_SUBMITTED",
        message: "Bạn đã hoàn thành kỳ thi thử này.",
      });
    }
    if (part.phase === "READING" && part.readingAttemptId) {
      const existingAtt = getMockExamAttemptDetailInState(mockState.examV2, part.readingAttemptId);
      if (existingAtt) return { sessionId: session.id, participation: part, attempt: existingAtt } as T;
    }
    if (!part.listeningAttemptId) {
      throw new ApiError({
        statusCode: 400,
        code: "LISTENING_NOT_SUBMITTED",
        message: "Bạn cần nộp phần Listening trước khi chuyển sang phần Reading.",
      });
    }
    const mockCtx = {
      method,
      pathname,
      sp,
      body: options.body,
      currentUser: user,
      mockExamSessions: mockState.mockExamSessions.map((s) => ({
        id: s.id,
        answersUnlockAt: s.answersUnlockAt,
      })),
      onMockExamAttemptSubmitted: (payload: {
        sessionId: string;
        studentId: string;
        attemptId: string;
        skill: string;
        correctCount: number;
        totalQuestions: number;
        band: number;
        submittedAt: string;
      }) => {
        const target = mockState.mockExamParticipations.find(
          (item) => item.sessionId === payload.sessionId && item.studentId === payload.studentId,
        );
        if (!target) return;
        if (payload.skill === "LISTENING") {
          target.listeningAttemptId = payload.attemptId;
          target.listeningCorrectCount = payload.correctCount;
          target.listeningTotalQuestions = payload.totalQuestions;
          target.listeningBand = payload.band;
        }
      },
    };
    const listeningAttempt = finalizeExpiredMockAttemptInState(
      mockState.examV2,
      part.listeningAttemptId,
      mockCtx,
    );
    if (
      !listeningAttempt ||
      (listeningAttempt.status !== "SUBMITTED" &&
        listeningAttempt.status !== "AUTO_SUBMITTED" &&
        listeningAttempt.status !== "EXPIRED")
    ) {
      throw new ApiError({
        statusCode: 400,
        code: "LISTENING_NOT_SUBMITTED",
        message: "Bạn cần nộp phần Listening trước khi chuyển sang phần Reading.",
      });
    }
    const attempt = createMockExamLegAttemptInState(
      mockState.examV2,
      {
        sessionId: session.id,
        studentId: user.id,
        testId: session.readingTestId,
        durationSeconds: session.readingDurationSeconds,
      },
      mockCtx,
    );
    part.phase = "READING";
    part.readingAttemptId = attempt.attemptId;
    return { sessionId: session.id, participation: part, attempt } as T;
  }

  const mockMonitorMatch = /^\/mock-exams\/([^/]+)\/monitor$/.exec(pathname);
  if (method === "GET" && mockMonitorMatch) {
    const session = mockState.mockExamSessions.find((s) => s.id === mockMonitorMatch[1]);
    if (!session) notFound("Không tìm thấy kỳ thi thử.");
    const roster = session.courseId ? mockState.courseStudents[session.courseId] ?? [] : [];
    const parts = mockState.mockExamParticipations.filter((p) => p.sessionId === session.id);
    const byStudent = new Map(parts.map((p) => [p.studentId, p]));
    const studentMap = new Map<string, { fullName: string; email: string }>();
    for (const s of roster) studentMap.set(s.studentId, { fullName: s.fullName, email: s.email });
    for (const p of parts) {
      if (!studentMap.has(p.studentId)) {
        const u = mockState.users.find((usr) => usr.id === p.studentId);
        studentMap.set(p.studentId, { fullName: u?.fullName ?? "Học viên", email: u?.email ?? "" });
      }
    }
    const students = Array.from(studentMap.entries()).map(([sid, info]) => {
      const p = byStudent.get(sid);
      return p
        ? {
            studentId: sid,
            fullName: info.fullName,
            email: info.email,
            phase: p.phase,
            startedAt: p.startedAt,
            completedAt: p.completedAt,
            listeningCorrectCount: p.listeningCorrectCount,
            readingCorrectCount: p.readingCorrectCount,
            listeningTotalQuestions: p.listeningTotalQuestions,
            readingTotalQuestions: p.readingTotalQuestions,
            listeningBand: p.listeningBand,
            readingBand: p.readingBand,
            overallBand: p.overallBand,
            listeningAttemptId: p.listeningAttemptId,
            readingAttemptId: p.readingAttemptId,
          }
        : {
            studentId: sid,
            fullName: info.fullName,
            email: info.email,
            phase: "NOT_STARTED" as const,
            startedAt: null,
            completedAt: null,
            listeningCorrectCount: null,
            readingCorrectCount: null,
            listeningTotalQuestions: null,
            readingTotalQuestions: null,
            listeningBand: null,
            readingBand: null,
            overallBand: null,
            listeningAttemptId: null,
            readingAttemptId: null,
          };
    });
    const submittedCount = students.filter((s) => s.phase === "SUBMITTED").length;
    const inProgressCount = students.filter(
      (s) => s.phase === "LISTENING" || s.phase === "READING",
    ).length;
    const bands = students
      .filter((s) => s.phase === "SUBMITTED" && typeof s.overallBand === "number")
      .map((s) => s.overallBand!);
    return {
      sessionId: session.id,
      title: session.title,
      courseId: session.courseId,
      milestoneType: session.milestoneType,
      milestoneOrder: session.milestoneOrder,
      effectiveStatus: computeMockStatus(session),
      opensAt: session.opensAt,
      closesAt: session.closesAt,
      answersUnlockAt: session.answersUnlockAt,
      enrolledCount: students.length,
      submittedCount,
      inProgressCount,
      notStartedCount: Math.max(0, students.length - submittedCount - inProgressCount),
      averageOverallBand:
        bands.length > 0
          ? Math.round((bands.reduce((a, b) => a + b, 0) / bands.length) * 2) / 2
          : null,
      students,
    } as T;
  }

  // Daily Goals
  if (method === "GET" && pathname.startsWith("/daily-goals/reading-options/")) {
    const courseId = pathname.split("/").pop();
    return mockState.examV2.tests.flatMap(test => {
      const parts = test.parts.flatMap(part => {
        if (!part.sampleTranslationHtml?.trim()) return [];
        const assignments = mockState.assignments.filter(a => a.courseId === courseId && a.examTestId === test.id &&
          (a.requiredScope !== "PART" || a.requiredPartId === part.id));
        const eligibleCount = new Set(mockState.studentAssignments.filter(sa =>
          sa.status === "passed" && assignments.some(a => a.id === sa.assignmentId)).map(sa => sa.studentId)).size;
        return eligibleCount ? [{ id: part.id, partNumber: part.partNumber, eligibleCount,
          paragraphs: part.passageHtml?.match(/<p\b/gi)?.length ?? 1 }] : [];
      });
      return parts.length ? [{ id: test.id, title: test.title, parts }] : [];
    }) as T;
  }
  if (method === "POST" && pathname === "/daily-goals") {
    const body = options.body as CreateDailyGoalRequest;
    const course = mockState.courses.find((c) => c.id === body.courseId);
    const created: DailyGoalItem = {
      id: `dg-${Date.now()}`,
      courseId: body.courseId,
      courseTitle: course?.title,
      assignedBy: getCurrentUser().id,
      type: body.type,
      title: body.title.trim(),
      dictationExerciseId: body.dictationExerciseId,
      examTestId: body.examTestId,
      passageId: body.passageId,
      dailyTargetCount: body.dailyTargetCount,
      startDateVn: body.startDateVn,
      endDateVn: body.endDateVn,
      untilFinished: body.untilFinished,
      penaltyOnMiss: body.penaltyOnMiss ?? true,
      status: body.status ?? "ACTIVE",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    mockState.dailyGoals.unshift(created);
    return created as T;
  }
  if (method === "GET" && pathname === "/daily-goals/teacher") {
    const courseId = sp.get("courseId");
    const status = sp.get("status") as DailyGoalStatus | null;
    const items = mockState.dailyGoals.filter(
      (g) => (!courseId || g.courseId === courseId) && (!status || g.status === status),
    );
    return { items } as T;
  }
  if (method === "GET" && pathname === "/daily-goals/student/today") {
    const todayKey = getZonedDateParts(new Date()).dateKey;
    const userId = getCurrentUser().id;
    const items: DailyGoalStudentTodayItem[] = mockState.dailyGoals
      .filter((g) => g.status === "ACTIVE" && g.startDateVn <= todayKey && g.endDateVn >= todayKey)
      .map((g) => {
        const waivedToday = mockState.extensions.some(
          (e) =>
            e.studentId === userId &&
            e.dailyGoalId === g.id &&
            e.targetDateVn === todayKey &&
            e.status === "approved",
        );
        return {
          id: g.id,
          courseId: g.courseId,
          courseTitle: g.courseTitle,
          type: g.type,
          title: g.title,
          skill: g.type === "DICTATION" ? "listening" : "reading",
          completed: false,
          waivedToday,
          targetValue: g.dailyTargetCount,
          progressValue: 0,
          dailyTargetCount: g.dailyTargetCount,
          startDateVn: g.startDateVn,
          endDateVn: g.endDateVn,
          penaltyOnMiss: g.penaltyOnMiss,
          status: g.status,
          dictationExerciseId: g.dictationExerciseId,
          examTestId: g.examTestId,
          passageId: g.passageId,
          dateVn: todayKey,
        };
      });
    return items as T;
  }
  const dailyGoalPatchMatch = /^\/daily-goals\/([^/]+)$/.exec(pathname);
  if (dailyGoalPatchMatch && method === "PATCH") {
    const dg = mockState.dailyGoals.find((g) => g.id === dailyGoalPatchMatch[1]);
    if (!dg) notFound("Không tìm thấy mục tiêu hằng ngày.");
    Object.assign(dg, options.body as UpdateDailyGoalRequest, {
      updatedAt: new Date().toISOString(),
    });
    return dg as T;
  }

  // Extensions (declare static/batch routes BEFORE dynamic :id routes)
  if (method === "GET" && pathname === "/extensions/extendable-days") {
    const nowMs = Date.now();
    const todayKey = getZonedDateParts(nowMs).dateKey;
    const userId = getCurrentUser().id;
    const dayMap = new Map<string, ExtendableDayOption>();
    const ensure = (dateVn: string) => {
      let row = dayMap.get(dateVn);
      if (!row) {
        row = { dateVn, homeworkItems: [], dailyGoalItems: [] };
        dayMap.set(dateVn, row);
      }
      return row;
    };
    for (const sa of mockState.studentAssignments) {
      if (sa.studentId && sa.studentId !== userId) continue;
      if (sa.passed || sa.status === "excused") continue;
      const alreadyPending = mockState.extensions.some(
        (e) =>
          e.studentId === userId &&
          e.studentAssignmentId === sa.studentAssignmentId &&
          e.status === "pending",
      );
      if (alreadyPending) continue;
      const dueMs = Date.parse(sa.effectiveDueAt);
      if (Number.isNaN(dueMs) || dueMs <= nowMs) continue;
      const dateVn = getZonedDateParts(dueMs).dateKey;
      if (dateVn < todayKey) continue;
      ensure(dateVn).homeworkItems.push({
        studentAssignmentId: sa.studentAssignmentId,
        assignmentId: sa.assignmentId,
        courseId: sa.courseId,
        courseTitle: sa.courseTitle,
        title: sa.title,
        effectiveDeadlineAt: sa.effectiveDueAt,
      });
    }
    const maxKey = addDaysToDateKey(todayKey, 14);
    for (const g of mockState.dailyGoals) {
      if (g.status !== "ACTIVE" || !g.penaltyOnMiss || g.endDateVn < todayKey) continue;
      const start = g.startDateVn > todayKey ? g.startDateVn : todayKey;
      const end = g.endDateVn < maxKey ? g.endDateVn : maxKey;
      for (let d = start; d <= end; d = addDaysToDateKey(d, 1)) {
        const blocked = mockState.extensions.some(
          (e) =>
            e.studentId === userId &&
            e.dailyGoalId === g.id &&
            e.targetDateVn === d &&
            (e.status === "pending" || e.status === "approved"),
        );
        if (blocked) continue;
        ensure(d).dailyGoalItems.push({
          dailyGoalId: g.id,
          courseId: g.courseId,
          courseTitle: g.courseTitle ?? "",
          title: g.title,
          type: g.type,
        });
      }
    }
    return Array.from(dayMap.values()).sort((a, b) => a.dateVn.localeCompare(b.dateVn)) as T;
  }
  if (method === "POST" && pathname === "/extensions/day") {
    const body = options.body as CreateDayExtensionRequest;
    const nowMs = Date.now();
    const todayKey = getZonedDateParts(nowMs).dateKey;
    const parsedDate =
      typeof body.dateVn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dateVn)
        ? new Date(`${body.dateVn}T00:00:00Z`)
        : null;
    if (
      !parsedDate ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== body.dateVn
    ) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_DATE_VN",
        message: "Ngày gia hạn (dateVn) không hợp lệ (định dạng YYYY-MM-DD).",
        requestId: `mock-day-ext-date-${nowMs}`,
      });
    }
    if (body.dateVn < todayKey) {
      throw new ApiError({
        statusCode: 400,
        code: "PAST_DATE_VN",
        message: "Chỉ có thể xin gia hạn cho ngày hôm nay hoặc các ngày sắp tới.",
        requestId: `mock-day-ext-past-${nowMs}`,
      });
    }
    const user = getCurrentUser();
    const monthKey = getMonthKeyInTimezone(new Date(nowMs));
    const distinctBatches = new Set<string>();
    for (const ext of mockState.extensions) {
      if (
        ext.studentId === user.id &&
        ext.status === "approved" &&
        ext.approvalMode !== "MANUAL_REVIEW" &&
        getMonthKeyInTimezone(ext.createdAt) === monthKey
      ) {
        distinctBatches.add(ext.batchGroupId ?? ext.id);
      }
    }
    const limit = mockState.academicSettings.maxExtensionsPerMonth;
    const approvalMode =
      distinctBatches.size < limit && !body.requestManualReview
        ? "AUTO_QUOTA"
        : "MANUAL_REVIEW";
    if (approvalMode === "MANUAL_REVIEW" && !body.reason?.trim()) {
      throw new ApiError({
        statusCode: 400,
        code: "EXTENSION_REASON_REQUIRED",
        message: "Vui lòng nhập lý do khi gửi yêu cầu gia hạn chờ giáo viên duyệt.",
        requestId: `mock-day-ext-reason-${nowMs}`,
      });
    }
    const eligibleAssignments = mockState.studentAssignments.filter((sa) => {
      if (sa.studentId && sa.studentId !== user.id) return false;
      if (sa.passed || sa.status === "excused") return false;
      const alreadyPending = mockState.extensions.some(
        (e) =>
          e.studentId === user.id &&
          e.studentAssignmentId === sa.studentAssignmentId &&
          e.status === "pending",
      );
      if (alreadyPending) return false;
      const dueMs = Date.parse(sa.effectiveDueAt);
      if (Number.isNaN(dueMs) || dueMs <= nowMs) return false;
      return getZonedDateParts(dueMs).dateKey === body.dateVn;
    });
    const eligibleGoals = mockState.dailyGoals.filter((g) => {
      if (
        g.status !== "ACTIVE" ||
        !g.penaltyOnMiss ||
        body.dateVn < g.startDateVn ||
        body.dateVn > g.endDateVn ||
        body.dateVn < todayKey
      ) {
        return false;
      }
      return !mockState.extensions.some(
        (e) =>
          e.studentId === user.id &&
          e.dailyGoalId === g.id &&
          e.targetDateVn === body.dateVn &&
          (e.status === "pending" || e.status === "approved"),
      );
    });
    if (eligibleAssignments.length === 0 && eligibleGoals.length === 0) {
      throw new ApiError({
        statusCode: 400,
        code: "NO_EXTENDABLE_ITEMS",
        message:
          "Không có bài tập chưa quá hạn hoặc mục tiêu hằng ngày nào đủ điều kiện gia hạn trong ngày đã chọn.",
        requestId: `mock-day-ext-empty-${nowMs}`,
      });
    }
    const batchGroupId = `batch-${nowMs}`;
    const nowIso = new Date(nowMs).toISOString();
    const status = approvalMode === "AUTO_QUOTA" ? "approved" : "pending";
    let updatedAssignmentsCount = 0;
    let waivedDailyGoalsCount = 0;
    for (const sa of eligibleAssignments) {
      const dueMs = Date.parse(sa.effectiveDueAt);
      const newDueIso = new Date(dueMs + body.extendDays * 86_400_000).toISOString();
      mockState.extensions.unshift({
        id: `ext-${nowMs}-sa-${updatedAssignmentsCount}`,
        studentAssignmentId: sa.studentAssignmentId,
        batchGroupId,
        targetDateVn: body.dateVn,
        approvalMode,
        assignmentTitle: sa.title,
        courseTitle: sa.courseTitle,
        studentId: user.id,
        studentName: user.fullName,
        reason: body.reason?.trim() ?? "",
        currentDueAt: sa.effectiveDueAt,
        requestedDueAt: newDueIso,
        grantedDueAt: status === "approved" ? newDueIso : undefined,
        status,
        decidedAt: status === "approved" ? nowIso : undefined,
        createdAt: nowIso,
      });
      if (status === "approved") {
        if (!sa.originalDueAt) sa.originalDueAt = sa.dueAt || sa.effectiveDueAt;
        sa.effectiveDueAt = newDueIso;
        sa.status = "extended";
      }
      updatedAssignmentsCount += 1;
    }
    for (const g of eligibleGoals) {
      const newDueIso = new Date(nowMs + body.extendDays * 86_400_000).toISOString();
      mockState.extensions.unshift({
        id: `ext-${nowMs}-dg-${waivedDailyGoalsCount}`,
        dailyGoalId: g.id,
        batchGroupId,
        targetDateVn: body.dateVn,
        approvalMode,
        assignmentTitle: g.title,
        courseTitle: g.courseTitle,
        studentId: user.id,
        studentName: user.fullName,
        reason: body.reason?.trim() ?? "",
        currentDueAt: nowIso,
        requestedDueAt: newDueIso,
        grantedDueAt: status === "approved" ? newDueIso : undefined,
        status,
        decidedAt: status === "approved" ? nowIso : undefined,
        createdAt: nowIso,
      });
      waivedDailyGoalsCount += 1;
    }
    return {
      approvalMode,
      status,
      batchGroupId,
      updatedAssignmentsCount,
      waivedDailyGoalsCount,
      remainingAutoQuota:
        approvalMode === "AUTO_QUOTA"
          ? Math.max(0, limit - (distinctBatches.size + 1))
          : Math.max(0, limit - distinctBatches.size),
    } as T;
  }
  const extBatchReviewMatch = /^\/extensions\/batch\/([^/]+)\/review$/.exec(pathname);
  if (extBatchReviewMatch && method === "PATCH") {
    const batchGroupId = extBatchReviewMatch[1]!;
    const body = options.body as BatchExtensionReviewRequest;
    const allBatch = mockState.extensions.filter((e) => e.batchGroupId === batchGroupId);
    if (!Array.isArray(body.expectedItems) || !body.expectedItems.length ||
        new Set(body.expectedItems).size !== body.expectedItems.length ||
        body.expectedItems.some((item) => typeof item !== "string") ||
        !["approved", "rejected"].includes(body.status)) {
      throw new ApiError({ statusCode: 400, code: "INVALID_REVIEW", message: "Thông tin duyệt không hợp lệ." });
    }
    const scoped = allBatch.filter(canReviewExtension);
    if (allBatch.length && !scoped.length) {
      throw new ApiError({ statusCode: 403, code: "FORBIDDEN", message: "Bạn không phụ trách các lớp này." });
    }
    const targets = scoped.filter((e) => e.status === "pending");
    if (targets.length === 0) {
      if (allBatch.length > 0) {
        throw new ApiError({
          statusCode: 409,
          code: "EXTENSION_BATCH_ALREADY_DECIDED",
          message: "Yêu cầu gia hạn này đã được xử lý trước đó.",
          requestId: `mock-batch-conflict-${Date.now()}`,
        });
      }
      notFound("Không tìm thấy yêu cầu gia hạn đang chờ duyệt.");
    }
    const expected = new Set(body.expectedItems);
    if (expected.size !== targets.length || targets.some((ext) => !expected.has(reviewItem(ext)))) {
      throw new ApiError({ statusCode: 409, code: "STALE_BATCH", message: "Nhóm đơn đã thay đổi. Hãy tải lại." });
    }
    let updatedAssignmentsCount = 0;
    let waivedDailyGoalsCount = 0;
    const nowIso = new Date().toISOString();
    for (const ext of targets) {
      ext.status = body.status;
      ext.decisionNote = body.reviewNote;
      ext.decidedAt = nowIso;
      if (ext.studentAssignmentId) {
        if (body.status === "approved") {
          ext.grantedDueAt = ext.requestedDueAt;
          const sa = mockState.studentAssignments.find(
            (s) => s.studentAssignmentId === ext.studentAssignmentId,
          );
          if (sa) {
            if (!sa.originalDueAt) sa.originalDueAt = sa.dueAt || sa.effectiveDueAt;
            sa.effectiveDueAt = ext.requestedDueAt;
            sa.status = "extended";
          }
          updatedAssignmentsCount += 1;
        }
      } else if (ext.dailyGoalId && body.status === "approved") {
        waivedDailyGoalsCount += 1;
      }
    }
    return {
      batchGroupId,
      status: body.status,
      reviewedCount: targets.length,
      updatedAssignmentsCount,
      waivedDailyGoalsCount,
    } as T;
  }
  if (method === "GET" && pathname === "/extensions") {
    const statusFilter = sp.get("status");
    const list = statusFilter
      ? mockState.extensions.filter((e) => e.status === statusFilter)
      : mockState.extensions;
    return paginate(list, sp) as T;
  }
  if (method === "GET" && pathname === "/extensions/mine") {
    const userId = getCurrentUser().id;
    return paginate(
      mockState.extensions.filter((e) => e.studentId === userId),
      sp,
    ) as T;
  }
  if (method === "GET" && pathname === "/extensions/pending") {
    return paginate(
      mockState.extensions.filter((e) => e.status === "pending" && canReviewExtension(e))
        .map((ext) => ({ ...ext, reviewItem: reviewItem(ext) })),
      sp,
    ) as T;
  }
  const extDecisionMatch = /^\/extensions\/([^/]+)\/decision$/.exec(pathname);
  if (extDecisionMatch && method === "POST") {
    const ext = mockState.extensions.find((e) => e.id === extDecisionMatch[1]);
    if (!ext) notFound("Không tìm thấy yêu cầu gia hạn.");
    if (ext.status !== "pending") {
      throw new ApiError({
        statusCode: 409,
        code: "EXTENSION_ALREADY_DECIDED",
        message: "Yêu cầu gia hạn này đã được xử lý trước đó.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const body = options.body as ExtensionDecisionRequest;
    ext.status = body.decision;
    ext.decisionNote = body.decisionNote;
    ext.decidedAt = new Date().toISOString();
    if (body.decision === "approved") {
      ext.grantedDueAt = ext.requestedDueAt;
      const sa = mockState.studentAssignments.find(
        (s) => s.studentAssignmentId === ext.studentAssignmentId,
      );
      if (sa) {
        if (!sa.originalDueAt) {
          sa.originalDueAt = sa.dueAt || sa.effectiveDueAt;
        }
        sa.effectiveDueAt = ext.requestedDueAt;
        sa.status = "extended";
      }
      for (const pen of mockState.penalties) {
        if (pen.studentAssignmentId === ext.studentAssignmentId && !pen.reversed) {
          pen.reversed = true;
          pen.reversedAt = ext.decidedAt;
          pen.reversedBy = getCurrentUser().fullName;
          pen.reversalReason = "Hoàn tác điểm phạt khi giảng viên phê duyệt yêu cầu gia hạn.";
        }
      }
    }
    return ext as T;
  }

  // Penalties
  if (method === "GET" && pathname === "/penalties") {
    let records = [...mockState.penalties];
    const status = sp.get("status");
    if (status === "active") records = records.filter((r) => !r.reversed);
    if (status === "reversed") records = records.filter((r) => r.reversed);
    const studentIdParam = sp.get("studentId");
    if (studentIdParam) records = records.filter((r) => r.studentId === studentIdParam);
    return {
      items: records,
      records,
      total: records.length,
      page: 1,
      limit: 100,
    } as T;
  }
  if (method === "GET" && pathname === "/penalties/mine") {
    const userId = getCurrentUser().id;
    const records = mockState.penalties.filter((p) => p.studentId === userId);
    return {
      totalActivePoints: records
        .filter((r) => !r.reversed)
        .reduce((sum, r) => sum + r.points, 0),
      records,
    } as T;
  }
  if (method === "GET" && pathname === "/penalties/my-summary") {
    const user = getCurrentUser();
    const userId = user.id;
    const monthParam = sp.get("month")?.trim();
    const month = monthParam || getMonthKeyInTimezone(new Date());
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_MONTH",
        message: "Tham số month phải có định dạng YYYY-MM.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const [yearRaw = "0", monthRaw = "0"] = month.split("-");
    const yearNum = Number(yearRaw);
    const monthNum = Number(monthRaw);
    const nextYear = monthNum === 12 ? yearNum + 1 : yearNum;
    const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
    const nextResetDateVn = `01/${String(nextMonth).padStart(2, "0")}/${nextYear}`;

    const transactions = mockState.penalties
      .filter((p) => p.studentId === userId)
      .filter((p) => {
        try {
          return getMonthKeyInTimezone(p.occurredAt) === month;
        } catch {
          return false;
        }
      })
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
      .map((p) => {
        const sa = mockState.studentAssignments.find((row) => row.studentAssignmentId === p.studentAssignmentId);
        const assignment = mockState.assignments.find((row) => row.id === sa?.assignmentId);
        return {
          ...p,
          canAttempt: Boolean(sa && assignment && !["closed", "draft", "archived"].includes(assignment.status) &&
            canAttemptAssignment(sa, Date.now())),
          isReversed: p.reversed,
          reversedByName: p.reversed ? (p.reversedByName ?? p.reversedBy) : undefined,
        };
      });

    const monthlyRecordedCount = transactions.length;
    const monthlyReversedCount = transactions.filter((t) => t.reversed).length;
    const activeMonthPoints = transactions
      .filter((t) => !t.reversed)
      .reduce((sum, t) => sum + Math.max(0, t.points), 0);

    const nowMs = Date.now();
    const courseAttendance: CourseAttendanceSummary[] = [];
    for (const course of mockState.courses) {
      const roster = mockState.courseStudents[course.id] ?? [];
      if (!roster.some((s) => s.studentId === userId)) continue;
      const lessons = mockState.lessons
        .filter((l) => l.courseId === course.id)
        .filter((l) => {
          const endMs = Date.parse(l.endAt || l.endTime);
          return (
            l.status === "cancelled" ||
            l.status === "completed" ||
            (!Number.isNaN(endMs) && endMs <= nowMs)
          );
        })
        .sort(
          (a, b) =>
            Date.parse(b.startAt || b.startTime) - Date.parse(a.startAt || a.startTime),
        );

      let attendedCount = 0;
      let completedLessonsCount = 0;
      let absentCount = 0;
      let cancelledCount = 0;
      const recentSessions: CourseAttendanceSession[] = [];

      for (const l of lessons) {
        const startStr = l.startAt || l.startTime;
        const dateVn = getZonedDateParts(startStr).dateKey;
        let state: CourseAttendanceSession["state"];
        if (l.status === "cancelled") {
          cancelledCount += 1;
          state = "CANCELLED";
        } else {
          completedLessonsCount += 1;
          if ((l.absentStudentIds ?? []).includes(userId)) {
            absentCount += 1;
            state = "ABSENT";
          } else {
            attendedCount += 1;
            state = "PRESENT";
          }
        }
        if (recentSessions.length < 10) {
          recentSessions.push({
            lessonId: l.id,
            title: l.title,
            dateVn,
            state,
          });
        }
      }

      courseAttendance.push({
        courseId: course.id,
        courseTitle: course.title,
        attendedCount,
        completedLessonsCount,
        absentCount,
        cancelledCount,
        recentSessions,
      });
    }

    return {
      month,
      activeMonthPoints,
      monthlyRecordedCount,
      monthlyReversedCount,
      nextResetDateVn,
      transactions,
      courseAttendance,
    } as T;
  }
  const studentPenaltiesMatch = /^\/students\/([^/]+)\/penalties$/.exec(pathname);
  if (studentPenaltiesMatch && method === "GET") {
    const records = mockState.penalties.filter(
      (p) => p.studentId === studentPenaltiesMatch[1],
    );
    return {
      totalActivePoints: records
        .filter((r) => !r.reversed)
        .reduce((sum, r) => sum + r.points, 0),
      records,
    } as T;
  }
  const penaltyReverseMatch = /^\/penalties\/([^/]+)\/reverse$/.exec(pathname);
  if (penaltyReverseMatch && method === "POST") {
    const penalty = mockState.penalties.find((p) => p.id === penaltyReverseMatch[1]);
    if (!penalty) notFound("Không tìm thấy bản ghi phạt.");
    if (penalty.reversed) {
      throw new ApiError({
        statusCode: 409,
        code: "PENALTY_ALREADY_REVERSED",
        message: "Điểm phạt này đã được hoàn tác trước đó.",
        requestId: `mock-${Date.now()}`,
      });
    }
    const body = options.body as ReversePenaltyRequest;
    penalty.reversed = true;
    penalty.reversalReason = body.reason;
    penalty.reversedAt = new Date().toISOString();
    penalty.reversedBy = getCurrentUser().fullName;
    mockState.auditLogs.unshift({
      id: `aud-${Date.now()}`,
      action: "PENALTY_REVERSED",
      actor: getCurrentUser().fullName,
      actorEmail: getCurrentUser().email,
      entityType: "penalty",
      entityId: penalty.id,
      metadata: { reason: body.reason },
      createdAt: penalty.reversedAt,
    });
    return penalty as T;
  }

  // System Audit Logs
  if (method === "GET" && pathname === "/audit-logs") {
    const actionFilter = sp.get("action")?.trim();
    const entityFilter = sp.get("entityType")?.trim();
    const actorFilter = sp.get("actorId")?.trim().toLowerCase();
    const search = sp.get("search")?.trim().toLowerCase();

    let list = [...mockState.auditLogs].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    if (actionFilter) {
      list = list.filter((item) => item.action === actionFilter);
    }
    if (entityFilter) {
      list = list.filter((item) => item.entityType === entityFilter);
    }
    if (actorFilter) {
      list = list.filter(
        (item) =>
          item.actor.toLowerCase().includes(actorFilter) ||
          (item.actorEmail?.toLowerCase().includes(actorFilter) ?? false),
      );
    }
    if (search) {
      list = list.filter(
        (item) =>
          item.action.toLowerCase().includes(search) ||
          item.actor.toLowerCase().includes(search) ||
          item.entityType.toLowerCase().includes(search) ||
          (item.entityId?.toLowerCase().includes(search) ?? false),
      );
    }
    return paginate(list, sp) as T;
  }

  // Notifications
  if (method === "GET" && pathname === "/notifications") {
    const readFilter = sp.get("read");
    const items =
      readFilter === "true"
        ? mockState.notifications.filter((n) => n.read)
        : readFilter === "false"
          ? mockState.notifications.filter((n) => !n.read)
          : mockState.notifications;
    return paginate(items, sp) as T;
  }
  if (method === "PATCH" && pathname === "/notifications/read-all") {
    let modifiedCount = 0;
    for (const n of mockState.notifications) {
      if (!n.read) {
        n.read = true;
        modifiedCount += 1;
      }
    }
    return { modifiedCount } as T;
  }
  const notifReadMatch = /^\/notifications\/([^/]+)\/read$/.exec(pathname);
  if (notifReadMatch && method === "PATCH") {
    const notif = mockState.notifications.find((n) => n.id === notifReadMatch[1]);
    if (!notif) notFound("Không tìm thấy thông báo.");
    notif.read = true;
    return notif as T;
  }

  // Media Audio
  if (method === "POST" && pathname === "/media/audio/upload-init") {
    const assetId = `audio-${Date.now()}`;
    return {
      assetId,
      uploadUrl: `https://mock-upload.local/${assetId}`,
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    } as T;
  }
  if (method === "POST" && pathname === "/media/audio/upload-complete") {
    return { ok: true } as T;
  }
  if (method === "POST" && pathname === "/media/images/upload-intent") {
    const assetId = `img-${Date.now()}`;
    const bodyObj = (options.body ?? {}) as { filename?: string };
    const safeName = (bodyObj.filename || "diagram.png").replace(/[^a-zA-Z0-9._-]/g, "_");
    const objectKey = `${assetId}-${safeName}`;
    return {
      assetId,
      objectKey,
      uploadUrl: `https://mock-upload.local/images/${objectKey}`,
      streamUrl: `/api/v1/media/images/stream/${encodeURIComponent(objectKey)}`,
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    } as T;
  }
  const audioPlayMatch = /^\/media\/audio\/([^/]+)\/playback$/.exec(pathname);
  if (audioPlayMatch && method === "GET") {
    const rawAssetId = audioPlayMatch[1] ?? "";
    let streamUrl = "/audio/ielts-listening-section1.wav";
    if (rawAssetId.includes("s2") || rawAssetId.includes("section2") || rawAssetId.endsWith("-2")) {
      streamUrl = "/audio/ielts-listening-section2.wav";
    } else if (rawAssetId.includes("s3") || rawAssetId.includes("section3") || rawAssetId.endsWith("-3")) {
      streamUrl = "/audio/ielts-listening-section3.wav";
    } else if (rawAssetId.includes("s4") || rawAssetId.includes("section4") || rawAssetId.endsWith("-4")) {
      streamUrl = "/audio/ielts-listening-section4.wav";
    }
    return {
      assetId: rawAssetId,
      streamUrl,
      mimeType: "audio/wav",
      durationSeconds: 180,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    } as T;
  }

  // Phase 9 Exam Modes V2 routes
  const strictExamModeByStudentAssignmentId = Object.fromEntries(
    mockState.studentAssignments.map((sa) => [
      sa.studentAssignmentId,
      Boolean(sa.strictExamMode),
    ]),
  );
  const v2Result = dispatchExamV2MockRequest<T>(mockState.examV2, {
    method,
    pathname,
    sp,
    body: options.body,
    headers: options.headers,
    currentUser: getCurrentUser(),
    strictExamModeByStudentAssignmentId,
    dailyGoals: mockState.dailyGoals.map((g) => ({
      id: g.id,
      courseId: g.courseId,
      type: g.type,
      status: g.status,
      examTestId: g.examTestId,
      passageId: g.passageId,
    })),
    enrolledCourseIds: mockState.courses
      .filter((c) =>
        (mockState.courseStudents[c.id] ?? []).some(
          (st) => st.studentId === getCurrentUser().id && st.status === "active",
        ),
      )
      .map((c) => c.id),
    mockExamSessions: mockState.mockExamSessions.map((s) => ({
      id: s.id,
      answersUnlockAt: s.answersUnlockAt,
    })),
    onMockExamAttemptSubmitted: (payload) => {
      const p = mockState.mockExamParticipations.find(
        (item) => item.sessionId === payload.sessionId && item.studentId === payload.studentId,
      );
      if (!p) return;
      if (payload.skill === "LISTENING") {
        p.listeningAttemptId = payload.attemptId;
        p.listeningCorrectCount = payload.correctCount;
        p.listeningTotalQuestions = payload.totalQuestions;
        p.listeningBand = payload.band;
      } else if (payload.skill === "READING") {
        p.readingAttemptId = payload.attemptId;
        p.readingCorrectCount = payload.correctCount;
        p.readingTotalQuestions = payload.totalQuestions;
        p.readingBand = payload.band;
        p.overallBand =
          typeof p.listeningBand === "number"
            ? Math.round(((p.listeningBand + payload.band) / 2) * 2) / 2
            : payload.band;
        p.phase = "SUBMITTED";
        p.completedAt = payload.submittedAt;
      }
    },
    legacyExercises: mockState.exercises.map((ex) => ({
      id: ex.id,
      title: ex.title,
      type: ex.type,
      status: ex.status,
      passageHtml: ex.passageHtml,
    })),
    assignments: mockState.assignments.map((a) => ({
      id: a.id,
      exerciseId: a.exerciseId,
      examTestId: a.examTestId ?? undefined,
      status: a.status,
      openAt: a.openAt,
      dueAt: a.dueAt,
      allowRetake: a.allowRetake,
      maxAttempts: a.maxAttempts ?? null,
      strictExamMode: Boolean(a.strictExamMode),
      passThreshold: a.passThreshold,
    })),
    studentAssignments: mockState.studentAssignments.map((sa) => ({
      studentAssignmentId: sa.studentAssignmentId,
      assignmentId: sa.assignmentId,
      studentId: sa.studentId ?? "stu-01",
      status: sa.status,
      effectiveDueAt: sa.effectiveDueAt,
      attemptsCount: sa.attemptsCount,
      allowRetake: sa.allowRetake,
      maxAttempts: sa.maxAttempts ?? null,
      passed: Boolean(sa.passed),
      bestScore: sa.bestScore ?? null,
      strictExamMode: Boolean(sa.strictExamMode),
    })),
  });
  if (v2Result.handled) {
    return v2Result.data as T;
  }

  // Feedbacks (anonymous student feedback + admin inbox)
  if (method === "POST" && pathname === "/feedbacks") {
    const user = getCurrentUser();
    if (!user.roles.includes("student")) {
      throw new ApiError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Chỉ học viên mới có thể gửi góp ý ẩn danh.",
        requestId: `mock-fb-403-${Date.now()}`,
      });
    }
    const body = options.body as FeedbackCreateRequest;
    const trimmedContent = typeof body?.content === "string" ? body.content.trim() : "";
    if (trimmedContent.length < 10 || trimmedContent.length > 2000) {
      throw new ApiError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Nội dung góp ý phải từ 10 đến 2000 ký tự.",
        requestId: `mock-fb-400-${Date.now()}`,
      });
    }
    const dateKey = getZonedDateParts(new Date()).dateKey;
    const rateKey = `${user.id}:${dateKey}`;
    const count = (mockState.feedbackDailyCounts[rateKey] ?? 0) + 1;
    if (count > 5) {
      throw new ApiError({
        statusCode: 429,
        code: "FEEDBACK_DAILY_LIMIT_EXCEEDED",
        message: "Bạn đã đạt giới hạn gửi góp ý trong ngày hôm nay (tối đa 5 lần).",
        requestId: `mock-fb-429-${Date.now()}`,
      });
    }
    mockState.feedbackDailyCounts[rateKey] = count;
    const nowIso = new Date().toISOString();
    const created: FeedbackItem = {
      id: `fb-${Date.now()}-${mockState.feedbacks.length + 1}`,
      category: body.category,
      rating: body.rating ?? null,
      content: trimmedContent,
      status: "NEW",
      adminNote: null,
      reviewedAt: null,
      createdAt: nowIso,
    };
    mockState.feedbacks.unshift(created);
    return {
      id: created.id,
      category: created.category,
      rating: created.rating,
      status: created.status,
      createdAt: created.createdAt,
    } as T;
  }

  if (method === "GET" && pathname === "/feedbacks") {
    const statusFilter = sp.get("status") as FeedbackStatus | null;
    const categoryFilter = sp.get("category") as FeedbackCategory | null;
    const search = sp.get("search")?.trim().toLowerCase();
    let list = [...mockState.feedbacks].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    if (statusFilter) {
      list = list.filter((f) => f.status === statusFilter);
    }
    if (categoryFilter) {
      list = list.filter((f) => f.category === categoryFilter);
    }
    if (search) {
      list = list.filter((f) => f.content.toLowerCase().includes(search));
    }
    const pageResult = paginate(list, sp);
    const unreadCount = mockState.feedbacks.filter((f) => f.status === "NEW").length;
    return {
      ...pageResult,
      unreadCount,
    } as T;
  }

  const fbStatusMatch = /^\/feedbacks\/([^/]+)\/status$/.exec(pathname);
  if (fbStatusMatch && method === "PATCH") {
    const item = mockState.feedbacks.find((f) => f.id === fbStatusMatch[1]);
    if (!item) notFound("Không tìm thấy góp ý.");
    const body = options.body as UpdateFeedbackStatusRequest;
    item.status = body.status;
    if (body.adminNote !== undefined) {
      item.adminNote = body.adminNote.trim() || null;
    }
    item.reviewedAt = new Date().toISOString();
    return item as T;
  }

  // Study Sessions (student heartbeat + teacher/student summaries)
  if (method === "POST" && pathname === "/study-sessions/heartbeat") {
    const user = getCurrentUser();
    if (!user.roles.includes("student")) {
      throw new ApiError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Chỉ học viên mới có thể ghi nhận thời gian học.",
        requestId: `mock-hb-403-${Date.now()}`,
      });
    }
    const body = options.body as StudyHeartbeatRequest;
    const delta = Math.round(Number(body?.deltaSeconds ?? 0));
    if (!Number.isFinite(delta) || delta < 1 || delta > 90) {
      throw new ApiError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "deltaSeconds phải nằm trong khoảng 1..90 giây.",
        requestId: `mock-hb-400-${Date.now()}`,
      });
    }
    const summary = (mockState.studyProfiles[user.id] ??= {
      totalStudySeconds: 0,
      todayStudySeconds: 0,
      last7DaysStudySeconds: 0,
      lastActiveAt: null,
      dailyBreakdown: [],
    });
    const nowMs = Date.now();
    const lastMs = mockState.lastHeartbeatAtMs[user.id];
    if (lastMs !== undefined && nowMs - lastMs < 15_000) {
      return {
        accepted: false,
        creditedSeconds: 0,
        todayStudySeconds: summary.todayStudySeconds,
        totalStudySeconds: summary.totalStudySeconds,
      } as T;
    }
    mockState.lastHeartbeatAtMs[user.id] = nowMs;
    const creditedSeconds = Math.min(delta, 90);
    const todayKey = getZonedDateParts(new Date(nowMs)).dateKey;
    summary.todayStudySeconds += creditedSeconds;
    summary.last7DaysStudySeconds += creditedSeconds;
    summary.totalStudySeconds += creditedSeconds;
    summary.lastActiveAt = new Date(nowMs).toISOString();
    const todayPoint = summary.dailyBreakdown.find((d) => d.dateVn === todayKey);
    if (todayPoint) {
      todayPoint.studySeconds += creditedSeconds;
    } else {
      summary.dailyBreakdown.push({ dateVn: todayKey, studySeconds: creditedSeconds });
    }
    return {
      accepted: true,
      creditedSeconds,
      todayStudySeconds: summary.todayStudySeconds,
      totalStudySeconds: summary.totalStudySeconds,
    } as T;
  }

  if (method === "GET" && pathname === "/study-sessions/streak-heatmap") {
    const user = getCurrentUser();
    const todayKey = getZonedDateParts(new Date()).dateKey;
    const requestedMonth = sp.get("month")?.trim() || todayKey.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)) {
      throw new ApiError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "month phải có định dạng YYYY-MM.",
        requestId: `mock-hm-400-${Date.now()}`,
      });
    }
    const [yearStr, monthStr] = requestedMonth.split("-");
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    const summary = mockState.studyProfiles[user.id];
    const secondsByDate = new Map<string, number>();
    for (const d of summary?.dailyBreakdown ?? []) {
      secondsByDate.set(d.dateVn, (secondsByDate.get(d.dateVn) ?? 0) + d.studySeconds);
    }
    const activeDates = Array.from(secondsByDate.entries())
      .filter(([, secs]) => secs > 0)
      .map(([date]) => date)
      .sort();
    const activeSet = new Set(activeDates);
    let currentStreakDays = 0;
    let cursor = activeSet.has(todayKey) ? todayKey : addDaysToDateKey(todayKey, -1);
    while (activeSet.has(cursor) && currentStreakDays < 365) {
      currentStreakDays += 1;
      cursor = addDaysToDateKey(cursor, -1);
    }
    let recordStreakDays = activeDates.length > 0 ? 1 : 0;
    let run = 1;
    for (let i = 1; i < activeDates.length; i += 1) {
      if (addDaysToDateKey(activeDates[i - 1]!, 1) === activeDates[i]) {
        run += 1;
        if (run > recordStreakDays) recordStreakDays = run;
      } else {
        run = 1;
      }
    }
    const cancelledSet = new Set(
      mockState.lessons
        .filter((l) => l.status === "cancelled")
        .map((l) => getZonedDateParts(new Date(l.startAt ?? l.startTime)).dateKey),
    );
    const mockExamDateSet = new Set<string>();
    for (const mp of mockState.mockExamParticipations) {
      if (mp.studentId !== user.id) continue;
      if (mp.startedAt) mockExamDateSet.add(getZonedDateParts(new Date(mp.startedAt)).dateKey);
      if (mp.completedAt) mockExamDateSet.add(getZonedDateParts(new Date(mp.completedAt)).dateKey);
    }
    const days: StudyHeatmapDayCell[] = [];
    let monthStudyDays = 0;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateVn = `${requestedMonth}-${String(day).padStart(2, "0")}`;
      const studySeconds = secondsByDate.get(dateVn) ?? 0;
      if (studySeconds > 0) monthStudyDays += 1;
      const intensity: 0 | 1 | 2 | 3 =
        studySeconds >= 2700 ? 3 : studySeconds >= 900 ? 2 : studySeconds >= 1 ? 1 : 0;
      days.push({
        dateVn,
        studySeconds,
        intensity,
        hasMockExam: mockExamDateSet.has(dateVn),
        hasCancelledLesson: cancelledSet.has(dateVn),
        isToday: dateVn === todayKey,
      });
    }
    return {
      month: requestedMonth,
      currentStreakDays,
      recordStreakDays,
      totalStudyDays: activeDates.length,
      monthStudyDays,
      days,
    } as T;
  }

  if (method === "GET" && pathname === "/study-sessions/me/summary") {
    const user = getCurrentUser();
    const days = Math.max(7, Math.min(365, Number(sp.get("days") ?? 14)));
    const summary = mockState.studyProfiles[user.id] ?? {
      totalStudySeconds: 0,
      todayStudySeconds: 0,
      last7DaysStudySeconds: 0,
      lastActiveAt: null,
      dailyBreakdown: [],
    };
    const breakdown = summary.dailyBreakdown.slice(-days);
    const activeDates = Array.from(
      new Set(breakdown.filter((p) => p.studySeconds > 0).map((p) => p.dateVn)),
    ).sort();
    const activeSet = new Set(activeDates);
    const todayKey = getZonedDateParts(new Date()).dateKey;
    const shiftKey = (key: string, delta: number) => {
      const [y, m, d] = key.split("-").map(Number);
      const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + delta, 12, 0, 0));
      return getZonedDateParts(dt).dateKey;
    };
    let currentStreakDays = 0;
    let cursor = activeSet.has(todayKey) ? todayKey : shiftKey(todayKey, -1);
    while (activeSet.has(cursor) && currentStreakDays < 365) {
      currentStreakDays += 1;
      cursor = shiftKey(cursor, -1);
    }
    let longestStreakDays = activeDates.length > 0 ? 1 : 0;
    let run = 1;
    for (let i = 1; i < activeDates.length; i += 1) {
      if (shiftKey(activeDates[i - 1]!, 1) === activeDates[i]) {
        run += 1;
        if (run > longestStreakDays) longestStreakDays = run;
      } else {
        run = 1;
      }
    }
    return {
      ...summary,
      currentStreakDays,
      longestStreakDays,
      dailyBreakdown: breakdown,
    } as T;
  }

  if (method === "GET" && pathname === "/study-sessions/teacher/summary") {
    const courseId = sp.get("courseId");
    const studentIds = new Set<string>();
    if (courseId) {
      for (const entry of mockState.courseStudents[courseId] ?? []) {
        studentIds.add(entry.studentId);
      }
    } else {
      for (const roster of Object.values(mockState.courseStudents)) {
        for (const entry of roster) {
          studentIds.add(entry.studentId);
        }
      }
    }
    const items = Array.from(studentIds).map((studentId) => {
      const profile = mockState.studyProfiles[studentId];
      return {
        studentId,
        totalStudySeconds: profile?.totalStudySeconds ?? 0,
        last7DaysStudySeconds: profile?.last7DaysStudySeconds ?? 0,
        lastActiveAt: profile?.lastActiveAt ?? null,
      };
    });
    return { items } as T;
  }

  const studentStudyMatch = /^\/study-sessions\/students\/([^/]+)$/.exec(pathname);
  if (studentStudyMatch && method === "GET") {
    const studentId = studentStudyMatch[1]!;
    const days = Math.max(7, Math.min(365, Number(sp.get("days") ?? 14)));
    const profile = mockState.studyProfiles[studentId];
    if (!profile) {
      const user = mockState.users.find((u) => u.id === studentId);
      if (!user) notFound("Không tìm thấy học viên.");
      return {
        totalStudySeconds: 0,
        todayStudySeconds: 0,
        last7DaysStudySeconds: 0,
        lastActiveAt: null,
        dailyBreakdown: [],
      } as T;
    }
    return {
      ...profile,
      dailyBreakdown: profile.dailyBreakdown.slice(-days),
    } as T;
  }

  // Dictation routes
  const dictationRes = dispatchDictationMockRequest<T>({
    method,
    pathname,
    searchParams: sp,
    body: options.body,
    userId: getCurrentUser().id,
  });
  if (dictationRes.handled) {
    return dictationRes.data;
  }

  // Health
  if (method === "GET" && (pathname === "/health/live" || pathname === "/health/ready")) {
    return {
      status: "ok",
      timestamp: new Date().toISOString(),
      version: "mock-v1",
    } as T;
  }

  notFound(`Mock route không được hỗ trợ: ${method} ${pathname}`);
}
