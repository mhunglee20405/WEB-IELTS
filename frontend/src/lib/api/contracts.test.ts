import { beforeEach, describe, expect, it, vi } from "vitest";
import { readingTranslationsApi } from "./endpoints/reading-translations";
import { ApiError, getFriendlyErrorMessage } from "./error";
import { dispatchMockRequest, resetMockStore } from "./mocks/router";
import {
  CourseFormSchema,
  ExerciseTypeSchema,
  ExtensionDecisionFormSchema,
  LessonFormSchema,
  ReversePenaltyFormSchema,
  StudentAssignmentDetailSchema,
  StudentAssignmentSummarySchema,
} from "./schemas";
import type {
  AnswerReviewResponse,
  ExtensionRequestItem,
  StudentAssignmentDetail,
  SubmissionResult,
} from "./types";

describe("API contracts, error normalization & security invariants", () => {
  beforeEach(() => {
    resetMockStore();
  });

  it("strips uncontracted answer keys from StudentAssignmentDetailSchema", () => {
    const roguePayload = {
      studentAssignmentId: "sa-01",
      assignmentId: "asg-01",
      courseId: "crs-01",
      courseTitle: "IELTS",
      title: "Reading",
      exerciseType: "reading",
      assignedDate: "2026-11-12",
      openAt: "2026-11-11T17:00:00Z",
      dueAt: "2026-11-12T17:00:00Z",
      effectiveDueAt: "2026-11-12T17:00:00Z",
      timezone: "Asia/Ho_Chi_Minh",
      status: "not_started",
      attemptsCount: 0,
      bestScore: null,
      passed: false,
      answerReviewUnlocked: false,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: false,
      exercise: {
        id: "ex-1",
        title: "Passage",
        type: "reading",
        status: "published",
        version: 1,
        passThreshold: 70,
        questions: [
          {
            id: "q-1",
            orderIndex: 1,
            prompt: "Q1",
            type: "tfng",
            points: 1,
            correctAnswer: "TRUE",
            explanation: "Leaked explanation",
          },
        ],
      },
    };

    const parsed = StudentAssignmentDetailSchema.parse(roguePayload);
    const questionRecord = parsed.exercise.questions[0] as Record<string, unknown>;
    expect("correctAnswer" in questionRecord).toBe(false);
    expect("explanation" in questionRecord).toBe(false);
  });

  it("blocks answer review until PASS (>= 70%) and honors Idempotency-Key on submission", async () => {
    const detail = await dispatchMockRequest<StudentAssignmentDetail>({
      method: "GET",
      path: "/student-assignments/sa-01",
    });
    expect("correctAnswer" in (detail.exercise.questions[0] ?? {})).toBe(false);

    await expect(
      dispatchMockRequest({ method: "GET", path: "/student-assignments/sa-01/review" }),
    ).rejects.toMatchObject({ statusCode: 403, code: "ANSWER_LOCKED" });

    // Submit 50% (< 70% threshold) -> still locked
    const failSubmit = await dispatchMockRequest<SubmissionResult>({
      method: "POST",
      path: "/student-assignments/sa-01/submissions",
      headers: { "Idempotency-Key": "idem-fail-1" },
      body: {
        answers: [
          { questionId: "q-r1-1", value: "TRUE" },
          { questionId: "q-r1-2", value: "TRUE" },
        ],
      },
    });
    expect(failSubmit.score).toBe(50);
    expect(failSubmit.passed).toBe(false);
    expect(failSubmit.answerReviewUnlocked).toBe(false);

    // Submit 100% (>= 70% threshold) -> unlocked + idempotent retry returns identical submissionId
    const passPayload = {
      answers: [
        { questionId: "q-r1-1", value: "TRUE" },
        { questionId: "q-r1-2", value: "FALSE" },
      ],
    };
    const passFirst = await dispatchMockRequest<SubmissionResult>({
      method: "POST",
      path: "/student-assignments/sa-01/submissions",
      headers: { "Idempotency-Key": "idem-pass-1" },
      body: passPayload,
    });
    const passDuplicate = await dispatchMockRequest<SubmissionResult>({
      method: "POST",
      path: "/student-assignments/sa-01/submissions",
      headers: { "Idempotency-Key": "idem-pass-1" },
      body: passPayload,
    });
    expect(passFirst.passed).toBe(true);
    expect(passFirst.answerReviewUnlocked).toBe(true);
    expect(passFirst.translationAvailable).toBe(true);
    expect(passDuplicate.submissionId).toBe(passFirst.submissionId);
    expect(passDuplicate.attemptNo).toBe(passFirst.attemptNo);

    const review = await dispatchMockRequest<AnswerReviewResponse>({
      method: "GET",
      path: "/student-assignments/sa-01/review",
    });
    expect(review.items).toHaveLength(2);
    expect(review.items[0]?.correctAnswer).toBe("TRUE");
  });

  it("auto-approves extensions up to 3 per month in Asia/Ho_Chi_Minh, updates effectiveDueAt, notifies teacher, and blocks the 4th request", async () => {
    const futureDueIso = new Date(Date.now() + 4 * 24 * 3600 * 1000).toISOString();
    const pastDueIso = "2020-01-01T00:00:00.000Z";

    // Rejects requestedDueAt not strictly after current effectiveDueAt before consuming quota
    await expect(
      dispatchMockRequest({
        method: "POST",
        path: "/student-assignments/sa-03/extensions",
        body: {
          reason: "Ngày xin gia hạn không hợp lệ (sớm hơn hạn hiện tại).",
          requestedDueAt: pastDueIso,
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_REQUESTED_DUE_AT",
    });

    const createPayload = {
      reason: "Em bị cảm nặng và cần thêm thời gian hoàn thành bài tập ngày hôm nay.",
      requestedDueAt: futureDueIso,
    };

    // ext-01 already used 1/3 in initial mock store -> req2 is 2/3 and auto-approved immediately
    const req2 = await dispatchMockRequest<ExtensionRequestItem>({
      method: "POST",
      path: "/student-assignments/sa-03/extensions",
      body: createPayload,
    });
    expect(req2.status).toBe("approved");
    expect(req2.grantedDueAt).toBe(futureDueIso);
    expect(req2.decisionNote).toContain("2/3");

    const updatedSa03 = await dispatchMockRequest<StudentAssignmentDetail>({
      method: "GET",
      path: "/student-assignments/sa-03",
    });
    expect(updatedSa03.effectiveDueAt).toBe(futureDueIso);

    // Overdue assignment (sa-04) routes to MANUAL_REVIEW (pending, 0 auto-quota consumed)
    const reqOverdue = await dispatchMockRequest<ExtensionRequestItem>({
      method: "POST",
      path: "/student-assignments/sa-04/extensions",
      body: createPayload,
    });
    expect(reqOverdue.approvalMode).toBe("MANUAL_REVIEW");
    expect(reqOverdue.status).toBe("pending");
    expect(reqOverdue.grantedDueAt).toBeUndefined();

    // Duplicate overdue request while PENDING -> 409 EXTENSION_ALREADY_PENDING
    await expect(
      dispatchMockRequest({
        method: "POST",
        path: "/student-assignments/sa-04/extensions",
        body: createPayload,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "EXTENSION_ALREADY_PENDING",
    });

    // 3rd pre-deadline request in same VN month (sa-05) -> 3/3 auto-approved
    const req3 = await dispatchMockRequest<ExtensionRequestItem>({
      method: "POST",
      path: "/student-assignments/sa-05/extensions",
      body: createPayload,
    });
    expect(req3.status).toBe("approved");
    expect(req3.decisionNote).toContain("3/3");

    // 4th pre-deadline request in same VN month -> blocked with 400 EXTENSION_MONTHLY_LIMIT_REACHED
    const fifthDayIso = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
    await expect(
      dispatchMockRequest({
        method: "POST",
        path: "/student-assignments/sa-03/extensions",
        body: { ...createPayload, requestedDueAt: fifthDayIso },
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "EXTENSION_MONTHLY_LIMIT_REACHED",
    });
  });

  it("maps ApiError codes to friendly Vietnamese UI messages", () => {
    const err = new ApiError({
      statusCode: 403,
      code: "ANSWER_REVIEW_LOCKED",
      message: "Locked",
      requestId: "req-42",
    });
    expect(getFriendlyErrorMessage(err)).toContain("70%");
    expect(err.isForbidden).toBe(true);
  });

  it("enforces Phase 5 domain form invariants in Zod schemas", () => {
    const badBands = CourseFormSchema.safeParse({
      code: "IELTS-BAD",
      title: "Khóa test band",
      courseType: "one_on_one",
      startBand: 7.0,
      targetBand: 6.5,
      status: "active",
      teacherId: "tch-01",
      timezone: "Asia/Ho_Chi_Minh",
    });
    expect(badBands.success).toBe(false);

    const badLessonTime = LessonFormSchema.safeParse({
      courseId: "crs-01",
      title: "Buổi học kiểm tra",
      type: "live_meet",
      dateKey: "2026-11-12",
      startTimeHm: "20:00",
      endTimeHm: "19:00",
      meetUrl: "http://meet.google.com/abc-defg-hij",
    });
    expect(badLessonTime.success).toBe(false);

    const shortReverseReason = ReversePenaltyFormSchema.safeParse({ reason: "Ngắn" });
    expect(shortReverseReason.success).toBe(false);

    const validDecision = ExtensionDecisionFormSchema.safeParse({
      decisionNote: "Đồng ý gia hạn thêm 24 giờ.",
    });
    expect(validDecision.success).toBe(true);
  });

  it("accepts vocabulary and grammar in ExerciseTypeSchema and StudentAssignmentSummarySchema", () => {
    expect(ExerciseTypeSchema.parse("vocabulary")).toBe("vocabulary");
    expect(ExerciseTypeSchema.parse("grammar")).toBe("grammar");

    const parsedVocab = StudentAssignmentSummarySchema.parse({
      studentAssignmentId: "sa-vocab-1",
      assignmentId: "asg-vocab-1",
      courseId: "crs-01",
      courseTitle: "IELTS 6.5",
      title: "Academic Collocations Quiz",
      exerciseType: "vocabulary",
      assignedDate: "2026-11-20",
      openAt: "2026-11-19T23:00:00.000Z",
      dueAt: "2026-11-20T23:00:00.000Z",
      effectiveDueAt: "2026-11-20T23:00:00.000Z",
      status: "not_started",
      attemptsCount: 0,
      bestScore: null,
      passed: false,
      answerReviewUnlocked: false,
      translationAvailable: false,
      translationStatus: "not_started",
      penaltyApplied: false,
    });
    expect(parsedVocab.exerciseType).toBe("vocabulary");
  });

  it("forwards optional studentAssignmentId in readingTranslationsApi.getEligibility and getPassage", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:4000/api/v1");
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      await readingTranslationsApi.getEligibility("test-01", "sa-99");
      await readingTranslationsApi.getPassage("part-01", "test-01", "sa-99");

      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
        "http://localhost:4000/api/v1/reading-translations/eligibility?testId=test-01&studentAssignmentId=sa-99",
      );
      expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
        "http://localhost:4000/api/v1/reading-translations/part-01?testId=test-01&studentAssignmentId=sa-99",
      );
    } finally {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });

  it("keeps sampleTranslationHtml unlocked during NEEDS_REVISION and excludes resubmitted items from queueTab=reviewed in mocks", async () => {
    await dispatchMockRequest({
      method: "PATCH",
      path: "/translations/tr-06/review",
      body: { verdict: "NEEDS_REVISION", feedback: "Cần sửa lại đoạn đầu." },
    });

    const duringRev = await dispatchMockRequest<{
      status: string;
      sampleTranslationUnlocked: boolean;
      sampleTranslationHtml: string | null;
    }>({
      method: "GET",
      path: "/student-assignments/sa-06/translation",
    });
    expect(duringRev.status).toBe("needs_revision");
    expect(duringRev.sampleTranslationUnlocked).toBe(true);
    expect(duringRev.sampleTranslationHtml).toBeTruthy();

    const afterDraft = await dispatchMockRequest<{
      status: string;
      sampleTranslationUnlocked: boolean;
      sampleTranslationHtml: string | null;
    }>({
      method: "PUT",
      path: "/student-assignments/sa-06/translation/draft",
      body: { translatedText: "Bản dịch nháp đã chỉnh sửa theo góp ý của giảng viên." },
    });
    expect(afterDraft.status).toBe("needs_revision");
    expect(afterDraft.sampleTranslationUnlocked).toBe(true);
    expect(afterDraft.sampleTranslationHtml).toBeTruthy();

    await dispatchMockRequest({
      method: "POST",
      path: "/student-assignments/sa-06/translation/submit",
      body: { translatedText: "Bản dịch đầy đủ đã chỉnh sửa và nộp lại cho giảng viên kiểm tra." },
    });

    const pending = await dispatchMockRequest<{
      items: Array<{ workspace: { translationId: string } }>;
    }>({
      method: "GET",
      path: "/translations/teacher-queue?queueTab=pending",
    });
    const reviewed = await dispatchMockRequest<{
      items: Array<{ workspace: { translationId: string } }>;
    }>({
      method: "GET",
      path: "/translations/teacher-queue?queueTab=reviewed",
    });
    expect(pending.items.some((i) => i.workspace.translationId === "tr-06")).toBe(true);
    expect(reviewed.items.some((i) => i.workspace.translationId === "tr-06")).toBe(false);
  });
});

