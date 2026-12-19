import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CourseForm } from "@/components/teacher/course-form";
import { SafeHtml } from "@/components/ui/safe-html";
import { resolveBackendMediaUrl, resolveDirectUploadUrl } from "@/lib/api/client";
import { coursesApi } from "@/lib/api/endpoints/courses";
import { examAttemptsApi } from "@/lib/api/endpoints/exam-attempts";
import {
  normalizeTeacherTestDetail,
  teacherExamTestsApi,
} from "@/lib/api/endpoints/teacher-exam-tests";
import { usersApi } from "@/lib/api/endpoints/users";
import { useExamAutosave } from "@/lib/exam/use-exam-autosave";
import { ExamResultResponseSchema } from "@/lib/api/schemas";
import {
  EXAM_QUESTION_TYPE_SHORT_LABELS,
  formatReviewChoiceDisplay,
  parseListeningTranscriptSegments,
} from "@/lib/exam/question-meta";
import { safeSetHtml, sanitizeHtml } from "@/lib/sanitize/html";

describe("Sanitizer, Media URL normalization, Authoring contracts & Final-seconds autosave (F-09..F-14)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:4000/api/v1");
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete (Element.prototype as unknown as Record<string, unknown>).setHTML;
  });

  it("keeps inner content of unknown wrapper tags while stripping forbidden tags, allows rich formatting/tables/anchors, blocks position:absolute, and falls back when setHTML throws (F-13)", async () => {
    const richSample = [
      "<section><h1>Heading 1</h1><h5>Heading 5</h5><h6>Heading 6</h6></section>",
      "<mark>Highlighted text</mark>",
      "<p>H<sub>2</sub>O and E=mc<sup>2</sup> with <s>strike</s> and <del>deleted</del></p>",
      "<pre>code block</pre><hr />",
      '<table><colgroup><col width="120" /></colgroup><tbody><tr><td colspan="2" rowspan="2">Cell</td></tr></tbody></table>',
      '<p><a href="https://ielts.org" target="_blank">Official</a> <a href="mailto:help@ielts.vn">Mail</a> <a href="#p2">Jump</a> <a href="javascript:alert(1)">BadLink</a></p>',
      '<div style="position: absolute; top: 0; position: sticky; color: navy">Positioned</div>',
      "<script>alert('xss')</script><style>body{display:none}</style><button>EvilButton</button>",
    ].join("");

    const clean = await sanitizeHtml(richSample, "richText");

    expect(clean).toContain("<h1>Heading 1</h1>");
    expect(clean).toContain("<h5>Heading 5</h5>");
    expect(clean).toContain("<h6>Heading 6</h6>");
    expect(clean).toContain("Highlighted text");
    expect(clean).toContain("<sub>2</sub>");
    expect(clean).toContain("<sup>2</sup>");
    expect(clean).toContain("<s>strike</s>");
    expect(clean).toContain("<del>deleted</del>");
    expect(clean).toContain("<pre>code block</pre>");
    expect(clean).toMatch(/<hr\s*\/?>/);
    expect(clean).toContain("<colgroup>");
    expect(clean).toContain('colspan="2"');
    expect(clean).toContain('rowspan="2"');
    expect(clean).toContain('href="https://ielts.org"');
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(clean).toContain('href="mailto:help@ielts.vn"');
    expect(clean).toContain('href="#p2"');
    expect(clean).not.toContain("javascript:");
    expect(clean).toContain("BadLink");
    expect(clean).not.toMatch(/position\s*:\s*absolute/i);
    expect(clean).not.toMatch(/position\s*:\s*sticky/i);
    expect(clean).toContain("color: navy");
    expect(clean).not.toContain("alert(");
    expect(clean).not.toContain("display:none");
    expect(clean).not.toContain("EvilButton");

    // Simulate Chromium throwing TypeError on native Element.prototype.setHTML config mismatch
    Object.defineProperty(Element.prototype, "setHTML", {
      configurable: true,
      writable: true,
      value: () => {
        throw new TypeError("Failed to execute 'setHTML' on 'Element'");
      },
    });

    const host = document.createElement("div");
    await safeSetHtml(host, "<p>Fallback <strong>Passage</strong></p>", "richText");
    expect(host.innerHTML).toBe("<p>Fallback <strong>Passage</strong></p>");

    const { container } = render(<SafeHtml html="<p>SafeHtml <em>Component</em></p>" />);
    await vi.waitFor(() => {
      expect(container.textContent).toContain("SafeHtml Component");
    });
  });

  it("normalizes internal container and loopback /api/v1/media/... URLs to the public API path (F-09)", () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
    vi.stubEnv("NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN", "");

    expect(
      resolveBackendMediaUrl("http://backend-api:3000/api/v1/media/images/stream/img-docker-1"),
    ).toBe("/api/v1/media/images/stream/img-docker-1");

    expect(
      resolveBackendMediaUrl(
        "http://api.railway.internal:3000/api/v1/media/audio/stream/aud-1?expires=999&sig=abc",
      ),
    ).toBe("/api/v1/media/audio/stream/aud-1?expires=999&sig=abc");

    expect(
      resolveBackendMediaUrl("http://localhost:3000/api/v1/media/images/stream/img-local-1"),
    ).toBe("/api/v1/media/images/stream/img-local-1");

    expect(
      resolveDirectUploadUrl(
        "http://backend-api:3000/api/v1/media/audio/upload/aud-1?expires=999&sig=xyz",
      ),
    ).toBe("/api/v1/media/audio/upload/aud-1?expires=999&sig=xyz");

    // When public API base is an external HTTPS origin, rewrite internal host to that HTTPS origin
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.rise-ielts.vn/api/v1");
    expect(
      resolveBackendMediaUrl("http://backend-api:3000/api/v1/media/images/stream/img-docker-2"),
    ).toBe("https://api.rise-ielts.vn/api/v1/media/images/stream/img-docker-2");
  });

  it("reads q.grading.maxWords in normalizeTeacherTestDetail and sends blankLabel + referenceParagraph in question group DTOs (F-10)", async () => {
    const normalized = normalizeTeacherTestDetail({
      id: "test-1",
      title: "Reading Test",
      skill: "READING",
      status: "DRAFT",
      parts: [
        {
          id: "part-1",
          title: "Passage 1",
          questionGroups: [
            {
              id: "grp-1",
              type: "SUMMARY_COMPLETION",
              questions: [
                {
                  id: "q-1",
                  number: 1,
                  prompt: "Fill blank 1",
                  blankLabel: "(1)",
                  referenceParagraph: "C",
                  grading: {
                    acceptedKeys: ["solar energy"],
                    caseSensitive: false,
                    maxWords: 2,
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    const normQ = normalized.parts[0]?.questionGroups[0]?.questions[0];
    expect(normQ?.maxWords).toBe(2);
    expect(normQ?.blankLabel).toBe("(1)");
    expect(normQ?.referenceParagraph).toBe("C");

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "test-1",
          title: "Reading Test",
          skill: "READING",
          status: "DRAFT",
          parts: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await teacherExamTestsApi.replaceStructure("test-1", [
      {
        id: "part-1",
        partType: "PASSAGE",
        partNumber: 1,
        title: "Passage 1",
        passageHtml: "<p>Text</p>",
        questionGroups: [
          {
            groupNumber: 1,
            questionType: "SUMMARY_COMPLETION",
            instructionHtml: "<p>Complete</p>",
            questions: [
              {
                questionNumber: 1,
                prompt: "Blank 1",
                questionType: "SUMMARY_COMPLETION",
                correctAnswer: "solar energy",
                maxWords: 2,
                blankLabel: "(1)",
                referenceParagraph: "Paragraph C",
              },
            ],
          },
        ],
      },
    ]);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(String(init.body));
    const sentQuestion = sentBody.parts[0].questionGroups[0].questions[0];
    expect(sentQuestion.blankLabel).toBe("(1)");
    expect(sentQuestion.referenceParagraph).toBe("Paragraph C");
    expect(sentQuestion.grading.maxWords).toBe(2);
  });

  it("forwards full payload.roles array in usersApi.create for dual-role teacher+admin accounts (F-11)", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "usr-dual-1",
          email: "lead@ielts.vn",
          fullName: "Nguyễn Quản Trị",
          roles: ["teacher", "admin"],
          status: "active",
          timezone: "Asia/Ho_Chi_Minh",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await usersApi.create({
      email: "lead@ielts.vn",
      fullName: "Nguyễn Quản Trị",
      password: "StrongPassword1!",
      roles: ["teacher", "admin"],
      timezone: "Asia/Ho_Chi_Minh",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(String(init.body));
    expect(sentBody.roles).toEqual(["teacher", "admin"]);
    expect(sentBody.role).toBe("teacher");
  });

  it("sends null when clearing startDate, endDate, or defaultMeetUrl in coursesApi.update and CourseForm edit mode (F-12)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          _id: "crs-clear-1",
          code: "IELTS-CLR",
          title: "Cleared Course",
          type: "group",
          teacherId: "tch-1",
          status: "active",
          startAt: null,
          endAt: null,
          defaultMeetUrl: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await coursesApi.update("crs-clear-1", {
      title: "Cleared Course",
      startDate: null,
      endDate: null,
      defaultMeetUrl: null,
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(String(init.body));
    expect(sentBody.startAt).toBeNull();
    expect(sentBody.startDate).toBeNull();
    expect(sentBody.endAt).toBeNull();
    expect(sentBody.endDate).toBeNull();
    expect(sentBody.defaultMeetUrl).toBeNull();

    // Verify CourseForm in edit mode emits null for cleared dates & defaultMeetUrl
    const onSubmit = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <CourseForm
          mode="edit"
          actorRole="admin"
          initialCourse={{
            id: "crs-clear-1",
            code: "IELTS-CLR",
            title: "Cleared Course",
            courseType: "group",
            startBand: 5,
            targetBand: 6.5,
            teacherId: "tch-1",
            teacherName: "GV 1",
            status: "active",
            timezone: "Asia/Ho_Chi_Minh",
            startDate: "2026-11-01T00:00:00.000Z",
            endDate: "2027-02-01T00:00:00.000Z",
            defaultMeetUrl: "https://meet.google.com/abc-defg-hij",
          }}
          isPending={false}
          serverError={null}
          submitLabel="Lưu thay đổi"
          onSubmit={onSubmit}
        />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Ngày khai giảng/i), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(/Ngày kết thúc dự kiến/i), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(/Link Google Meet mặc định/i), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: null,
        endDate: null,
        defaultMeetUrl: null,
      }),
    );
  });

  it("shortens autosave debounce to 200ms when remainingSeconds <= 15 and triggers proactive flush at 5s and 2s thresholds (F-14)", async () => {
    vi.useFakeTimers();
    const saveSpy = vi.spyOn(examAttemptsApi, "saveAnswers").mockImplementation(async (_id, dto) => ({
      attemptId: "att-final-sec",
      revision: dto.baseRevision + 1,
      savedAt: new Date().toISOString(),
      serverTime: new Date().toISOString(),
      remainingSeconds: 10,
      answeredCount: 1,
    }));

    const { result, rerender } = renderHook(
      ({ remaining }: { remaining: number }) =>
        useExamAutosave({
          attemptId: "att-final-sec",
          initialAnswers: {},
          initialRevision: 1,
          remainingSeconds: remaining,
        }),
      { initialProps: { remaining: 12 } },
    );

    // At 12s remaining (<= 15s), debounce should fire at 200ms (well before 1100ms)
    act(() => {
      result.current.setAnswer("q-1", "TRUE");
    });
    expect(saveSpy).toHaveBeenCalledTimes(0);

    await act(async () => {
      vi.advanceTimersByTime(210);
    });
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // Student types at 6s remaining, then clock crosses 5s before 200ms elapses -> immediate flush!
    rerender({ remaining: 6 });
    act(() => {
      result.current.setAnswer("q-2", "FALSE");
    });
    expect(saveSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      rerender({ remaining: 5 });
    });
    expect(saveSpy).toHaveBeenCalledTimes(2);

    // Student types again at 3s remaining, then clock crosses 2s -> immediate flush!
    rerender({ remaining: 3 });
    act(() => {
      result.current.setAnswer("q-3", "NOT_GIVEN");
    });
    expect(saveSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      rerender({ remaining: 2 });
    });
    expect(saveSpy).toHaveBeenCalledTimes(3);
  });

  it("preserves RISE v4 ExamResultResponse fields in Zod schema while keeping legacy result payloads valid", () => {
    const parsed = ExamResultResponseSchema.parse({
      attemptId: "att-rise-1",
      testId: "test-1",
      testTitle: "Reading Full Test 3",
      skill: "READING",
      mode: "FULL",
      status: "SUBMITTED",
      totalQuestions: 40,
      correctCount: 18,
      scorePercent: 45,
      passed: false,
      passThresholdPercent: 70,
      ieltsBandEstimate: 5.0,
      answerReviewAvailable: false,
      translationEligible: false,
      attemptNumber: 3,
      previousCorrectCount: 14,
      partBreakdown: [
        {
          partId: "p-1",
          partNumber: 1,
          title: "Passage 1",
          correctCount: 8,
          totalCount: 13,
          percentage: 62,
          questionNumberRange: { start: 1, end: 13 },
        },
      ],
      questionCells: [
        {
          questionId: "1",
          questionNumber: 1,
          partId: "p-1",
          partNumber: 1,
          questionType: "MATCHING_HEADINGS",
          status: "correct",
        },
        {
          questionId: "2",
          questionNumber: 2,
          partId: "p-1",
          partNumber: 1,
          questionType: "MATCHING_HEADINGS",
          status: "blank",
        },
      ],
      assignmentInfo: {
        assignmentId: "asg-1",
        studentAssignmentId: "sa-1",
        effectiveDeadlineAt: "2026-12-18T14:00:00.000Z",
        allowRetake: true,
        maxAttempts: 5,
        attemptsCount: 3,
        canRetake: true,
      },
      timeSpentSeconds: 3120,
      submittedAt: "2026-12-18T12:14:00.000Z",
    });

    expect(parsed.attemptNumber).toBe(3);
    expect(parsed.previousCorrectCount).toBe(14);
    expect(parsed.partBreakdown[0]?.questionNumberRange).toEqual({ start: 1, end: 13 });
    expect(parsed.questionCells).toHaveLength(2);
    expect(parsed.questionCells?.[1]?.status).toBe("blank");
    expect(parsed.assignmentInfo?.canRetake).toBe(true);

    // Legacy payload without RISE v4 metadata still parses cleanly
    const legacy = ExamResultResponseSchema.parse({
      attemptId: "att-legacy",
      testId: "test-1",
      skill: "READING",
      mode: "PART",
      status: "SUBMITTED",
      totalQuestions: 10,
      correctCount: 7,
      scorePercent: 70,
      passed: true,
    });
    expect(legacy.attemptId).toBe("att-legacy");

    // Legacy or float maxAttempts in assignmentInfo parses without throwing ZodError
    const legacyMaxAttempts = ExamResultResponseSchema.parse({
      attemptId: "att-float-max",
      testId: "test-1",
      skill: "READING",
      mode: "PART",
      status: "SUBMITTED",
      totalQuestions: 10,
      correctCount: 5,
      scorePercent: 50,
      passed: false,
      assignmentInfo: {
        assignmentId: "asg-legacy",
        studentAssignmentId: "sa-legacy",
        effectiveDeadlineAt: null,
        allowRetake: true,
        maxAttempts: 0,
        attemptsCount: 1,
        canRetake: false,
      },
    });
    expect(legacyMaxAttempts.assignmentInfo?.maxAttempts).toBe(0);
  });

  it("formats review choice labels, short IELTS question type names, and timestamped/plain Listening transcripts", () => {
    expect(EXAM_QUESTION_TYPE_SHORT_LABELS.MATCHING_HEADINGS).toBe("Matching Headings");
    expect(EXAM_QUESTION_TYPE_SHORT_LABELS.TRUE_FALSE_NOT_GIVEN).toBe(
      "True / False / Not Given",
    );

    expect(formatReviewChoiceDisplay("NOT_GIVEN")).toBe("NOT GIVEN");
    expect(formatReviewChoiceDisplay(null)).toBe("(bỏ trống)");
    expect(formatReviewChoiceDisplay("   ")).toBe("(bỏ trống)");
    expect(
      formatReviewChoiceDisplay("B", [
        { key: "A", text: "the main library" },
        { key: "B", text: "the student centre" },
      ]),
    ).toBe("B  the student centre");
    expect(
      formatReviewChoiceDisplay("D", [{ key: "D", text: "Paragraph D" }]),
    ).toBe("Paragraph D");

    const timestamped = parseListeningTranscriptSegments(
      "[00:00] Welcome everyone, [Q11]we'll begin right here at the student centre[/Q11].\n[00:42] About ID cards: [Q12]collect them from the library desk[/Q12].",
    );
    expect(timestamped).toHaveLength(2);
    expect(timestamped[0]?.timestampSeconds).toBe(0);
    expect(timestamped[0]?.timestampLabel).toBe("00:00");
    expect(timestamped[1]?.timestampSeconds).toBe(42);
    expect(timestamped[1]?.timestampLabel).toBe("00:42");
    expect(timestamped[1]?.chunks).toEqual([
      { type: "text", text: "About ID cards: " },
      { type: "answer", questionNumber: 12, text: "collect them from the library desk" },
      { type: "text", text: "." },
    ]);

    const plain = parseListeningTranscriptSegments(
      "[Teacher Only Transcript] Receptionist: Welcome to Northbridge Library.",
    );
    expect(plain).toHaveLength(1);
    expect(plain[0]?.timestampSeconds).toBeNull();
    expect(plain[0]?.chunks).toEqual([
      {
        type: "text",
        text: "Receptionist: Welcome to Northbridge Library.",
      },
    ]);
  });
});
