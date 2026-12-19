import { beforeEach, describe, expect, it, vi } from "vitest";
import { canAttemptAssignment } from "@/lib/student/assignment-access";
import { ApiError, extractApiErrorDetails, getFriendlyErrorMessage } from "./error";
import { dispatchMockRequest, resetMockStore } from "./mocks/router";
import {
  ExamAttemptDetailSchema,
  ExamPartPublicSchema,
  ExamTestDetailStudentSchema,
} from "./schemas";
import type {
  ExamAttemptDetail,
  ExamResultResponse,
  ExamReviewResponse,
  ExamTestDetailAuthoring,
  ReadingTranslationEligibilityResponse,
  SaveExamAnswersResponse,
} from "./types";
import { serializeAttemptAnswers } from "@/lib/exam/question-meta";

describe("Phase 9 Exam Modes v2 Contracts, Security & State Machine", () => {
  beforeEach(() => {
    resetMockStore();
  });

  it("strips answer keys, acceptedAnswers, explanations, and listening transcripts from student DTO schemas", () => {
    const rogueTestPayload = {
      id: "exam-read-full-01",
      title: "Rogue Test",
      skill: "LISTENING",
      status: "PUBLISHED",
      version: 1,
      partCount: 1,
      totalQuestions: 1,
      totalDurationSeconds: 600,
      tags: ["Listening"],
      allowedModes: ["PART"],
      updatedAt: "2026-11-10T00:00:00.000Z",
      parts: [
        {
          id: "part-sec-1",
          partNumber: 1,
          partType: "SECTION",
          title: "Section 1",
          transcript: "LEAKED TEACHER TRANSCRIPT SHOULD NEVER SURVIVE",
          questionCount: 1,
          questionNumberRange: { start: 1, end: 1 },
          audioAsset: { assetId: "audio-1" },
          questionGroups: [
            {
              id: "grp-1",
              partId: "part-sec-1",
              groupNumber: 1,
              instructionHtml: "<p>Answer</p>",
              questionType: "SHORT_ANSWER",
              questionNumberStart: 1,
              questionNumberEnd: 1,
              questions: [
                {
                  id: "q-1",
                  groupId: "grp-1",
                  questionNumber: 1,
                  prompt: "Closing time?",
                  questionType: "SHORT_ANSWER",
                  correctAnswer: "LEAKED_ANSWER",
                  acceptedAnswers: ["LEAKED_ALT"],
                  explanation: "LEAKED_EXPLANATION",
                },
              ],
            },
          ],
        },
      ],
    };

    const parsedTest = ExamTestDetailStudentSchema.parse(rogueTestPayload);
    const parsedPart = ExamPartPublicSchema.parse(rogueTestPayload.parts[0]);
    const serialized = JSON.stringify({ parsedTest, parsedPart });

    expect(serialized).not.toContain("LEAKED TEACHER TRANSCRIPT");
    expect(serialized).not.toContain("LEAKED_ANSWER");
    expect(serialized).not.toContain("LEAKED_ALT");
    expect(serialized).not.toContain("LEAKED_EXPLANATION");

    const attemptPayload = {
      attemptId: "att-1",
      testId: "exam-1",
      testTitle: "Test",
      skill: "LISTENING",
      mode: "PART",
      status: "IN_PROGRESS",
      revision: 1,
      startedAt: "2026-11-12T00:00:00Z",
      expiresAt: "2026-11-12T00:20:00Z",
      serverTime: "2026-11-12T00:00:00Z",
      remainingSeconds: 1200,
      durationSeconds: 1200,
      parts: [rogueTestPayload.parts[0]],
      answers: {},
      totalQuestions: 1,
      answeredCount: 0,
    };
    const parsedAttempt = ExamAttemptDetailSchema.parse(attemptPayload);
    expect(JSON.stringify(parsedAttempt)).not.toContain("LEAKED");
    expect(ExamAttemptDetailSchema.parse({
      ...attemptPayload, durationSeconds: 0, remainingSeconds: 0, expiresAt: null,
    }).expiresAt).toBeNull();
  });

  it("serializes all single and multi-select answer shapes cleanly", () => {
    const cleaned = serializeAttemptAnswers({
      q1: "  TRUE  ",
      q2: [" B ", "A", "A", ""],
      q3: "   ",
      q4: undefined,
    });
    expect(cleaned).toEqual({
      q1: "TRUE",
      q2: ["B", "A"],
    });
  });

  it("enforces optimistic revision 409 conflicts, idempotent submission, and 70% PASS gating", async () => {
    const attempt = await dispatchMockRequest<ExamAttemptDetail>({
      method: "POST",
      path: "/exam-attempts",
      body: {
        testId: "exam-read-full-01",
        mode: "PART",
        partId: "part-r1-p2",
      },
    });
    expect(attempt.revision).toBe(1);

    // Save once -> revision increments to 2
    const saved = await dispatchMockRequest<SaveExamAnswersResponse>({
      method: "PUT",
      path: `/exam-attempts/${attempt.attemptId}/answers`,
      body: {
        baseRevision: 1,
        answers: { "q-r1-6": "WRONG" },
      },
    });
    expect(saved.revision).toBe(2);

    // Stale revision 1 triggers 409 ANSWERS_REVISION_CONFLICT
    await expect(
      dispatchMockRequest({
        method: "PUT",
        path: `/exam-attempts/${attempt.attemptId}/answers`,
        body: {
          baseRevision: 1,
          answers: { "q-r1-6": "i" },
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "ANSWERS_REVISION_CONFLICT",
    });

    // Submit with only wrong answers -> FAIL (< 70%), answer review is available, but translation stays locked
    const failResult = await dispatchMockRequest<ExamResultResponse>({
      method: "POST",
      path: `/exam-attempts/${attempt.attemptId}/submit`,
      headers: { "Idempotency-Key": "idem-fail-01" },
      body: { expectedRevision: 2 },
    });
    expect(failResult.passed).toBe(false);
    expect(failResult.answerReviewAvailable).toBe(true);
    expect(failResult.translationEligible).toBe(false);

    // Same idempotency key returns identical result
    const replayResult = await dispatchMockRequest<ExamResultResponse>({
      method: "POST",
      path: `/exam-attempts/${attempt.attemptId}/submit`,
      headers: { "Idempotency-Key": "idem-fail-01" },
      body: { expectedRevision: 2 },
    });
    expect(replayResult.submittedAt).toBe(failResult.submittedAt);

    // Answer review is accessible for submitted IELTS attempt
    const review = await dispatchMockRequest<ExamReviewResponse>({
      method: "GET",
      path: `/exam-attempts/${attempt.attemptId}/review`,
    });
    expect(review.items).toBeDefined();

    // Passage 2 translation stays locked (< 70%) and throws 403
    await expect(
      dispatchMockRequest({
        method: "GET",
        path: "/reading-translations/part-r1-p2",
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "TRANSLATION_LOCKED" });

    // Start new attempt on Passage 2 and score >= 70% -> unlocks ONLY Passage 2 (Passage 3 remains locked)
    const passAttempt = await dispatchMockRequest<ExamAttemptDetail>({
      method: "POST",
      path: "/exam-attempts",
      body: { testId: "exam-read-full-01", mode: "PART", partId: "part-r1-p2" },
    });
    const passResult = await dispatchMockRequest<ExamResultResponse>({
      method: "POST",
      path: `/exam-attempts/${passAttempt.attemptId}/submit`,
      body: {
        expectedRevision: 1,
        answers: {
          "q-r1-6": "i",
          "q-r1-7": "iii",
          "q-r1-8": "clover",
          "q-r1-9": "18",
          "q-r1-10": "NO",
        },
      },
    });
    expect(passResult.scorePercent).toBe(100);
    expect(passResult.passed).toBe(true);
    expect(passResult.translationEligible).toBe(true);

    const elig = await dispatchMockRequest<ReadingTranslationEligibilityResponse>({
      method: "GET",
      path: "/reading-translations/eligibility?testId=exam-read-full-01",
    });
    expect(elig.passages.find((p) => p.passageId === "part-r1-p2")?.eligible).toBe(true);
    expect(elig.passages.find((p) => p.passageId === "part-r1-p3")?.eligible).toBe(false);
  });

  it("never exposes translation eligibility for Listening exams & allows published teacher tests to be updated", async () => {
    const listAttempt = await dispatchMockRequest<ExamAttemptDetail>({
      method: "POST",
      path: "/exam-attempts",
      body: { testId: "exam-list-full-01", mode: "PART", partId: "part-l1-s1" },
    });
    const listRes = await dispatchMockRequest<ExamResultResponse>({
      method: "POST",
      path: `/exam-attempts/${listAttempt.attemptId}/submit`,
      body: {
        expectedRevision: 1,
        answers: { "q-l1-1": "21:30", "q-l1-2": "HORIZON" },
      },
    });
    expect(listRes.passed).toBe(true);
    expect(listRes.translationEligible).toBe(false);

    // Teacher can now update published tests directly
    const updatedTest = await dispatchMockRequest<ExamTestDetailAuthoring>({
      method: "PATCH",
      path: "/teacher/exam-tests/exam-read-full-01",
      body: { title: "Mutate published directly" },
    });
    expect(updatedTest.title).toBe("Mutate published directly");
    expect(updatedTest.status).toBe("PUBLISHED");
  });

  it("maps Phase 9 v2 backend error codes to accessible Vietnamese feedback", () => {
    const codes = [
      "INVALID_EXAM_SCOPE",
      "TRANSLATION_LOCKED",
      "ANSWERS_REVISION_CONFLICT",
      "EXAM_VERSION_CONFLICT",
      "EXAM_PUBLISH_VALIDATION_FAILED",
      "ATTEMPT_EXPIRED",
    ];
    for (const code of codes) {
      const msg = getFriendlyErrorMessage(
        new ApiError({ statusCode: 400, code, message: "raw" }),
      );
      expect(msg).not.toBe("raw");
      expect(msg.length).toBeGreaterThan(10);
    }

    const detailedPublishErr = new ApiError({
      statusCode: 422,
      code: "EXAM_PUBLISH_VALIDATION_FAILED",
      message: "Cannot publish exam test due to validation errors",
      details: [
        "Passage 1: Vui lòng nhập nội dung bài đọc.",
        "Câu 1: Vui lòng nhập đáp án đúng cho câu hỏi.",
      ],
    });
    expect(extractApiErrorDetails(detailedPublishErr)).toEqual([
      "Passage 1: Vui lòng nhập nội dung bài đọc.",
      "Câu 1: Vui lòng nhập đáp án đúng cho câu hỏi.",
    ]);
    expect(getFriendlyErrorMessage(detailedPublishErr)).toContain(
      "Passage 1: Vui lòng nhập nội dung bài đọc.",
    );
  });

  it("supports Task 7 mock parity: retryWrongOnly locking, untimed toggle, attemptOrdinal, draft versioning, and MOCK_EXAM guard", async () => {
    // 1. Draft versioning on PUBLISHED test keeps student view untouched until publish
    const patched = await dispatchMockRequest<ExamTestDetailAuthoring>({
      method: "PATCH",
      path: "/teacher/exam-tests/exam-read-full-01",
      body: { title: "Draft v2 Title" },
    });
    expect(patched.title).toBe("Draft v2 Title");
    expect(patched.activeVersion).toBe(1);
    expect(patched.hasDraft).toBe(true);
    expect(patched.draftVersion).toBe(2);

    const studentBefore = await dispatchMockRequest<{ title: string; version: number }>({
      method: "GET",
      path: "/exam-tests/exam-read-full-01",
    });
    expect(studentBefore.version).toBe(1);
    expect(studentBefore.title).not.toBe("Draft v2 Title");

    const draftPreview = await dispatchMockRequest<{ title: string }>({
      method: "GET",
      path: "/teacher/exam-tests/exam-read-full-01/preview",
    });
    expect(draftPreview.title).toBe("Draft v2 Title");

    const published = await dispatchMockRequest<ExamTestDetailAuthoring>({
      method: "POST",
      path: "/teacher/exam-tests/exam-read-full-01/publish",
    });
    expect(published.version).toBe(2);
    expect(published.activeVersion).toBe(2);
    expect(published.hasDraft).toBe(false);
    expect(published.draftVersion).toBeNull();
    expect(published.title).toBe("Draft v2 Title");

    // 2. Untimed standalone attempt + elapsed time (> 1s, never clamped to 0/1) + attemptOrdinal + retryWrongOnly tamper protection
    const realNow = Date.now();
    vi.useFakeTimers();
    let first: ExamAttemptDetail;
    let untimedResult: ExamResultResponse;
    try {
      vi.setSystemTime(realNow);
      first = await dispatchMockRequest<ExamAttemptDetail>({
        method: "POST",
        path: "/exam-attempts",
        body: { testId: "exam-read-full-01", mode: "PART", partId: "part-r1-p2", untimed: true },
      });
      expect(first.durationSeconds).toBe(0);
      expect(first.expiresAt).toBeNull();
      expect(first.attemptOrdinal).toBe(1);
      vi.setSystemTime(realNow + 95_000);
      untimedResult = await dispatchMockRequest<ExamResultResponse>({
        method: "POST",
        path: `/exam-attempts/${first.attemptId}/submit`,
        body: { expectedRevision: 1, answers: { "q-r1-6": "i", "q-r1-7": "wrong" } },
      });
    } finally {
      vi.useRealTimers();
    }
    expect(untimedResult.timeSpentSeconds).toBe(95);

    const retry = await dispatchMockRequest<ExamAttemptDetail>({
      method: "POST",
      path: "/exam-attempts",
      body: {
        testId: "exam-read-full-01",
        mode: "PART",
        partId: "part-r1-p2",
        retryWrongOnly: true,
      },
    });
    expect(retry.attemptOrdinal).toBe(2);
    expect(retry.retryFromAttemptId).toBe(first.attemptId);
    expect(retry.lockedCorrectQuestionIds).toEqual(["q-r1-6"]);
    expect(retry.answers).toEqual({ "q-r1-6": "i" });

    // Trying to overwrite locked q-r1-6 in PUT /answers is ignored
    await dispatchMockRequest({
      method: "PUT",
      path: `/exam-attempts/${retry.attemptId}/answers`,
      body: { baseRevision: 1, answers: { "q-r1-6": "iv", "q-r1-7": "iii" } },
    });
    const afterPut = await dispatchMockRequest<ExamAttemptDetail>({
      method: "GET",
      path: `/exam-attempts/${retry.attemptId}`,
    });
    expect(afterPut.answers["q-r1-6"]).toBe("i");
    expect(afterPut.answers["q-r1-7"]).toBe("iii");

    // 3. MOCK_EXAM excluded from student catalog and blocked on detail/part/standalone attempt
    //    (test on exam-list-full-01 which has no active attempt or assignment, while exam-read-full-01 stays readable during active attempt)
    await dispatchMockRequest({
      method: "PATCH",
      path: "/teacher/exam-tests/exam-read-full-01",
      body: { purpose: "MOCK_EXAM" },
    });
    await dispatchMockRequest({
      method: "POST",
      path: "/teacher/exam-tests/exam-read-full-01/publish",
    });
    const allowedWhileActive = await dispatchMockRequest<{ id: string }>({
      method: "GET",
      path: "/exam-tests/exam-read-full-01",
    });
    expect(allowedWhileActive.id).toBe("exam-read-full-01");

    await dispatchMockRequest({
      method: "PATCH",
      path: "/teacher/exam-tests/exam-list-full-01",
      body: { purpose: "MOCK_EXAM" },
    });
    await dispatchMockRequest({
      method: "POST",
      path: "/teacher/exam-tests/exam-list-full-01/publish",
    });
    const catalog = await dispatchMockRequest<{ items: Array<{ id: string }> }>({
      method: "GET",
      path: "/exam-tests?purpose=MOCK_EXAM",
    });
    expect(catalog.items.some((t) => t.id === "exam-list-full-01")).toBe(false);
    await expect(
      dispatchMockRequest({
        method: "GET",
        path: "/exam-tests/exam-list-full-01",
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "MOCK_EXAM_REQUIRES_ASSIGNMENT",
    });
    await expect(
      dispatchMockRequest({
        method: "GET",
        path: "/exam-tests/exam-list-full-01/parts/part-l1-s1",
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "MOCK_EXAM_REQUIRES_ASSIGNMENT",
    });
    await expect(
      dispatchMockRequest({
        method: "POST",
        path: "/exam-attempts",
        body: { testId: "exam-list-full-01", mode: "PART", partId: "part-l1-s1" },
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "MOCK_EXAM_REQUIRES_ASSIGNMENT",
    });

    // 4. Cách A: frontend assignment-access permits overdue / past-deadline open homework with attempts remaining
    const nowMs = Date.now();
    expect(
      canAttemptAssignment(
        {
          studentAssignmentId: "sa-overdue-1",
          assignmentId: "asg-overdue-1",
          courseId: "crs-1",
          courseTitle: "IELTS",
          title: "Overdue Homework",
          exerciseType: "reading",
          assignedDate: "2026-12-10",
          openAt: new Date(nowMs - 86_400_000).toISOString(),
          dueAt: new Date(nowMs - 3_600_000).toISOString(),
          effectiveDueAt: new Date(nowMs - 3_600_000).toISOString(),
          timezone: "Asia/Ho_Chi_Minh",
          status: "overdue",
          attemptsCount: 1,
          maxAttempts: 3,
          allowRetake: true,
          bestScore: 45,
          passed: false,
          answerReviewUnlocked: false,
          translationAvailable: false,
          translationStatus: "not_started",
          penaltyApplied: true,
        },
        nowMs,
      ),
    ).toBe(true);
  });
});

