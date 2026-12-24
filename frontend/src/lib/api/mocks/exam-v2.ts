import { estimateBandFromPercent as estimateBand } from "../../estimate-band";
import { getZonedDateParts } from "@/lib/time/vn-time";
import {
  buildClientTranslationSegments,
  joinClientSegmentsText,
} from "@/lib/exam/translation-segments";
import { ApiError } from "../error";
import {
  PASS_SCORE_THRESHOLD,
  type CreateTeacherExamTestRequest,
  type CreateUserVocabRequest,
  type ExamAnswerValue,
  type ExamAttemptDetail,
  type ExamAttemptStatus,
  type ExamAttemptSummaryItem,
  type ExamMode,
  type ExamPartAuthoring,
  type ExamPartPublic,
  type ExamQuestionAuthoring,
  type ExamQuestionGroupAuthoring,
  type ExamQuestionGroupPublic,
  type ExamQuestionPublic,
  type ExamQuestionReviewItem,
  type ExamQuestionType,
  type ExamResultResponse,
  type ExamSkill,
  type ExamTestDetailAuthoring,
  type ExamTestDetailStudent,
  type ExamTestSummary,
  type PaginatedResponse,
  type PassageVocabItem,
  type ReadingTranslationDetail,
  type ReadingTranslationEligibilityResponse,
  type ReadingTranslationPassageEligibility,
  type ReviewReadingTranslationRequest,
  type SaveExamAnswersRequest,
  type SaveExamAnswersResponse,
  type SaveReadingTranslationDraftRequest,
  type StartExamAttemptRequest,
  type SubmitExamAttemptRequest,
  type SubmitReadingTranslationRequest,
  type TeacherReadingTranslationItem,
  type TranslationSegment,
  type TranslationVerdict,
  type UpdateTeacherExamTestRequest,
  type UpdateUserVocabRequest,
  type UpsertExamPartInput,
  type UpsertExamQuestionGroupInput,
  type UpsertPassageVocabInput,
  type UserVocabNotebookEntry,
  type ValidateExamTestIssue,
  type ValidateExamTestResponse,
  type VocabReviewStatus,
} from "../types";

export interface StoredMockExamAttempt {
  attemptId: string;
  studentId: string;
  testId: string;
  testTitle: string;
  skill: ExamSkill;
  mode: ExamMode;
  status: ExamAttemptStatus;
  partId: string | null;
  studentAssignmentId: string | null;
  mockExamSessionId?: string | null;
  strictExamMode?: boolean;
  revision: number;
  startedAt: string;
  expiresAt: string | null;
  durationSeconds: number;
  partsAuthoring: ExamPartAuthoring[];
  answers: Record<string, ExamAnswerValue>;
  flaggedQuestionIds: string[];
  lockedCorrectQuestionIds?: string[];
  retryFromAttemptId?: string | null;
  attemptOrdinal?: number;
  isLateAttempt?: boolean;
  exerciseVersion?: number;
  submittedAt: string | null;
  result?: ExamResultResponse;
  reviewItems?: ExamQuestionReviewItem[];
  submitIdempotencyKeys: Record<string, ExamResultResponse>;
}

export interface StoredMockPassageTranslation {
  translationId: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  testId: string;
  testTitle: string;
  passageId: string;
  partNumber: number;
  passageTitle: string;
  passageHtml: string;
  sampleTranslationHtml?: string | null;
  paragraphs?: ExamPartAuthoring["paragraphs"];
  segments?: TranslationSegment[];
  status: "DRAFT" | "SUBMITTED" | "REVIEWED";
  verdict?: TranslationVerdict;
  revision: number;
  textVi: string;
  teacherFeedback: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  updatedAt: string | null;
  submittedAt: string | null;
  unlockedByAttemptId: string | null;
  studentAssignmentId: string | null;
  assignmentTitle: string | null;
  courseTitle: string | null;
}

export interface ExamV2MockState {
  tests: ExamTestDetailAuthoring[];
  drafts?: Record<string, Partial<ExamTestDetailAuthoring>>;
  versionSnapshots?: Record<string, Array<Partial<ExamTestDetailAuthoring> & { version: number; archivedAt: string }>>;
  attempts: Record<string, StoredMockExamAttempt>;
  unlockedPassagesByStudent: Record<string, Record<string, string>>;
  passageTranslations: Record<string, StoredMockPassageTranslation>;
  passageVocabs: Record<string, PassageVocabItem[]>;
  userVocabNotebooks: UserVocabNotebookEntry[];
}

export function stripQuestionForStudent(q: ExamQuestionAuthoring): ExamQuestionPublic {
  return {
    id: q.id,
    groupId: q.groupId,
    questionNumber: q.questionNumber,
    prompt: q.prompt,
    questionType: q.questionType,
    options: q.options,
    maxSelections: q.maxSelections,
    maxWords: q.maxWords,
    blankLabel: q.blankLabel,
    assetUrl: q.assetUrl,
    note: q.note,
  };
}

export function stripGroupForStudent(
  group: ExamQuestionGroupAuthoring,
): ExamQuestionGroupPublic {
  return {
    id: group.id,
    partId: group.partId,
    groupNumber: group.groupNumber,
    title: group.title,
    instructionHtml: group.instructionHtml,
    questionType: group.questionType,
    questionNumberStart: group.questionNumberStart,
    questionNumberEnd: group.questionNumberEnd,
    sharedOptions: group.sharedOptions,
    summaryTemplateHtml: group.summaryTemplateHtml,
    diagramImageUrl: group.diagramImageUrl,
    maxWords: group.maxWords,
    maxSelections: group.maxSelections,
    questions: group.questions.map(stripQuestionForStudent),
  };
}

export function stripPartForStudent(part: ExamPartAuthoring): ExamPartPublic {
  return {
    id: part.id,
    partNumber: part.partNumber,
    partType: part.partType,
    title: part.title,
    instructions: part.instructions,
    passageTitle: part.passageTitle,
    passageHtml: part.passageHtml,
    paragraphs: part.paragraphs,
    audioAsset: part.audioAsset,
    durationSeconds: part.durationSeconds,
    questionCount: part.questionCount,
    questionNumberRange: part.questionNumberRange,
    questionGroups: part.questionGroups.map(stripGroupForStudent),
  };
}

function summarizeTest(test: ExamTestDetailAuthoring): ExamTestSummary {
  const { instructions: _instructions, ...rest } = test;
  void _instructions;
  return {
    ...rest,
    difficulty: test.difficulty ?? "TARGET_65",
    tags: Array.isArray(test.tags) ? test.tags : [],
    allowedModes:
      Array.isArray(test.allowedModes) && test.allowedModes.length > 0
        ? test.allowedModes
        : ["PART", "FULL"],
    parts: test.parts.map((p) => ({
      id: p.id,
      partNumber: p.partNumber,
      partType: p.partType,
      title: p.title,
      questionCount: p.questionCount,
      questionNumberRange: p.questionNumberRange,
      durationSeconds: p.durationSeconds,
      available: true,
    })),
  };
}

function recomputeTestMetrics(test: ExamTestDetailAuthoring): void {
  let runningNum = 1;
  let totalQuestions = 0;
  test.parts
    .sort((a, b) => a.partNumber - b.partNumber)
    .forEach((part, pIdx) => {
      part.partNumber = pIdx + 1;
      const partStart = runningNum;
      let partCount = 0;
      part.questionGroups
        .sort((a, b) => a.groupNumber - b.groupNumber)
        .forEach((group, gIdx) => {
          group.groupNumber = gIdx + 1;
          group.partId = part.id;
          const groupStart = runningNum;
          group.questions
            .sort((a, b) => a.questionNumber - b.questionNumber)
            .forEach((q) => {
              q.groupId = group.id;
              q.questionNumber = runningNum;
              runningNum += 1;
              partCount += 1;
            });
          group.questionNumberStart =
            group.questions.length > 0 ? groupStart : Math.max(1, runningNum - 1);
          group.questionNumberEnd =
            group.questions.length > 0 ? runningNum - 1 : group.questionNumberStart;
        });
      part.questionCount = partCount;
      part.questionNumberRange = {
        start: partCount > 0 ? partStart : 0,
        end: partCount > 0 ? runningNum - 1 : 0,
      };
      totalQuestions += partCount;
    });
  test.partCount = test.parts.length;
  test.totalQuestions = totalQuestions;
  test.updatedAt = new Date().toISOString();
}

function normalizeToken(value: string, caseSensitive = false, ignorePunctuation = true): string {
  let v = value.trim().replace(/\s+/g, " ");
  if (ignorePunctuation) {
    v = v.replace(/[.,!?;:'"()[\]]/g, "");
  }
  return caseSensitive ? v : v.toLowerCase();
}

function gradeQuestion(
  q: ExamQuestionAuthoring,
  studentValue: ExamAnswerValue | undefined,
): boolean {
  if (studentValue === undefined) return false;
  if (q.questionType === "MULTIPLE_CHOICE_MULTIPLE") {
    const expectedList = Array.isArray(q.correctAnswer)
      ? q.correctAnswer
      : typeof q.correctAnswer === "string"
        ? q.correctAnswer.split(",").map((s) => s.trim())
        : [];
    const actualList = Array.isArray(studentValue)
      ? studentValue
      : [studentValue];
    const normExpected = [...new Set(expectedList.map((v) => v.trim().toUpperCase()))].sort();
    const normActual = [...new Set(actualList.map((v) => v.trim().toUpperCase()))].sort();
    return (
      normExpected.length > 0 &&
      normExpected.length === normActual.length &&
      normExpected.every((val, idx) => val === normActual[idx])
    );
  }

  const rawStudent = Array.isArray(studentValue)
    ? studentValue.join(",")
    : studentValue;
  const studentNorm = normalizeToken(rawStudent, q.caseSensitive, q.ignorePunctuation ?? true);
  if (!studentNorm) return false;

  const accepted = [
    ...(typeof q.correctAnswer === "string" ? [q.correctAnswer] : q.correctAnswer ?? []),
    ...(q.acceptedAnswers ?? []),
  ];
  return accepted.some(
    (ans) =>
      normalizeToken(ans, q.caseSensitive, q.ignorePunctuation ?? true) === studentNorm,
  );
}

export function createInitialExamV2MockState(): ExamV2MockState {
  const nowIso = new Date().toISOString();

  const readingFullTest: ExamTestDetailAuthoring = {
    id: "exam-read-full-01",
    title: "IELTS Academic Reading Full Test 01 — Science & Urban Society",
    subtitle: "3 Passages • Đầy đủ các dạng True/False/NG, Matching Headings, Completion & MCQ",
    skill: "READING",
    status: "PUBLISHED",
    version: 1,
    partCount: 3,
    totalQuestions: 15,
    totalDurationSeconds: 3600,
    difficulty: "TARGET_65",
    tags: ["Environment", "Economics", "Marine Biology", "Full Test"],
    allowedModes: ["PART", "FULL"],
    createdBy: { id: "tch-01", fullName: "Giảng viên Trần Lan Hương" },
    publishedAt: "2026-11-01T08:00:00.000Z",
    updatedAt: "2026-11-01T08:00:00.000Z",
    instructions:
      "Hoàn thành các câu hỏi dựa trên thông tin trong từng bài đọc. Bạn cần đạt tối thiểu 70% để mở khóa đáp án chi tiết và phần luyện dịch.",
    parts: [
      {
        id: "part-r1-p1",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Passage 1: Vertical Farming & Urban Microclimates",
        passageTitle: "Vertical Farming and the Architecture of Urban Microclimates",
        durationSeconds: 1200,
        questionCount: 5,
        questionNumberRange: { start: 1, end: 5 },
        paragraphs: [
          {
            label: "A",
            text: "Modern cities absorb solar radiation far more intensely than surrounding rural landscapes, generating urban heat islands that drive up summer cooling demand. Architects and agronomists increasingly view controlled-environment vertical farms not merely as food factories, but as climate-buffering skins wrapped around high-density buildings. Each urban heat island also alters the surrounding microclimate.",
          },
          {
            label: "B",
            text: "Unlike conventional open-field agriculture, closed-loop aeroponic towers mist plant roots with nutrient droplets in recycled air. Field trials in Singapore and Rotterdam recorded water savings exceeding 92 percent compared with lettuce grown on irrigated farmland, though LED lighting arrays still demand stable low-carbon electricity.",
          },
          {
            label: "C",
            text: "Municipal planners emphasize that crop selection remains constrained by calorie economics: leafy greens, culinary herbs, and fruiting strawberries thrive economically indoors, whereas staple cereal grains such as wheat and rice remain impractical in stacked trays.",
          },
        ],
        passageHtml:
          "<p><strong>Paragraph A.</strong> Modern cities absorb solar radiation far more intensely than surrounding rural landscapes, generating <strong>urban heat islands</strong> that drive up summer cooling demand. Architects and agronomists increasingly view controlled-environment vertical farms not merely as food factories, but as climate-buffering skins wrapped around high-density buildings. Each urban heat island also alters the surrounding microclimate.</p><p><strong>Paragraph B.</strong> Unlike conventional open-field agriculture, closed-loop aeroponic towers mist plant roots with nutrient droplets in recycled air. Field trials in Singapore and Rotterdam recorded water savings exceeding <strong>92 percent</strong> compared with lettuce grown on irrigated farmland, though LED lighting arrays still demand stable low-carbon electricity.</p><p><strong>Paragraph C.</strong> Municipal planners emphasize that crop selection remains constrained by calorie economics: leafy greens, culinary herbs, and fruiting strawberries thrive economically indoors, whereas staple cereal grains such as wheat and rice remain impractical in stacked trays.</p>",
        questionGroups: [
          {
            id: "grp-r1-p1-1",
            partId: "part-r1-p1",
            groupNumber: 1,
            title: "Questions 1–3",
            instructionHtml:
              "<p>Do the following statements agree with the information given in Passage 1? Choose <strong>TRUE</strong>, <strong>FALSE</strong>, or <strong>NOT GIVEN</strong>.</p>",
            questionType: "TRUE_FALSE_NOT_GIVEN",
            questionNumberStart: 1,
            questionNumberEnd: 3,
            questions: [
              {
                id: "q-r1-1",
                groupId: "grp-r1-p1-1",
                questionNumber: 1,
                prompt:
                  "Urban buildings tend to retain more solar heat than nearby countryside areas.",
                questionType: "TRUE_FALSE_NOT_GIVEN",
                correctAnswer: "TRUE",
                explanation:
                  "Đoạn A khẳng định các thành phố hấp thụ bức xạ mặt trời mạnh hơn nhiều so với vùng nông thôn.",
                referenceParagraph: "A",
              },
              {
                id: "q-r1-2",
                groupId: "grp-r1-p1-1",
                questionNumber: 2,
                prompt:
                  "Aeroponic towers consume slightly more water than conventional open-field lettuce farms.",
                questionType: "TRUE_FALSE_NOT_GIVEN",
                correctAnswer: "FALSE",
                explanation:
                  "Đoạn B nêu rõ hệ thống này tiết kiệm hơn 92% lượng nước so với canh tác ngoài trời.",
                referenceParagraph: "B",
              },
              {
                id: "q-r1-3",
                groupId: "grp-r1-p1-1",
                questionNumber: 3,
                prompt:
                  "Wheat grown in vertical trays will become cheaper than imported grain by 2035.",
                questionType: "TRUE_FALSE_NOT_GIVEN",
                correctAnswer: "NOT_GIVEN",
                explanation:
                  "Bài đọc không dự đoán mốc năm 2035 hay giá lúa mì nhập khẩu.",
                referenceParagraph: "C",
              },
            ],
          },
          {
            id: "grp-r1-p1-2",
            partId: "part-r1-p1",
            groupNumber: 2,
            title: "Questions 4–5",
            instructionHtml:
              "<p>Answer Question 4 (choose ONE letter) and Question 5 (choose TWO letters).</p>",
            questionType: "MULTIPLE_CHOICE_SINGLE",
            questionNumberStart: 4,
            questionNumberEnd: 5,
            questions: [
              {
                id: "q-r1-4",
                groupId: "grp-r1-p1-2",
                questionNumber: 4,
                prompt: "What main operational challenge of vertical farms is noted in Paragraph B?",
                questionType: "MULTIPLE_CHOICE_SINGLE",
                options: [
                  { key: "A", label: "A", text: "Unpredictable rainfall indoors" },
                  { key: "B", label: "B", text: "High electricity demand from LED arrays" },
                  { key: "C", label: "C", text: "Lack of fertilizer availability" },
                  { key: "D", label: "D", text: "Insect pollination shortages" },
                ],
                correctAnswer: "B",
                explanation: "Đoạn B chỉ ra hệ thống đèn LED đòi hỏi nguồn điện ổn định ít phát thải carbon.",
                referenceParagraph: "B",
              },
              {
                id: "q-r1-5",
                groupId: "grp-r1-p1-2",
                questionNumber: 5,
                prompt: "Which TWO crops are described in Paragraph C as practical indoors?",
                questionType: "MULTIPLE_CHOICE_MULTIPLE",
                maxSelections: 2,
                options: [
                  { key: "A", label: "A", text: "Leafy greens" },
                  { key: "B", label: "B", text: "Wheat" },
                  { key: "C", label: "C", text: "Rice" },
                  { key: "D", label: "D", text: "Strawberries" },
                ],
                correctAnswer: ["A", "D"],
                explanation: "Đoạn C liệt kê leafy greens, culinary herbs và fruiting strawberries.",
                referenceParagraph: "C",
              },
            ],
          },
        ],
      },
      {
        id: "part-r1-p2",
        partNumber: 2,
        partType: "PASSAGE",
        title: "Passage 2: Pollination Networks & Food Resilience",
        passageTitle: "Wild Pollinator Corridors in Agricultural Landscapes",
        durationSeconds: 1200,
        questionCount: 5,
        questionNumberRange: { start: 6, end: 10 },
        paragraphs: [
          {
            label: "A",
            text: "For decades, orchard growers relied almost exclusively on managed honeybee hives trucked seasonally across continents. Recent ecological surveys demonstrate that wild solitary bees, hoverflies, and moths pollinate blossoms more effectively during cool windy mornings when honeybees remain grounded.",
          },
          {
            label: "B",
            text: "Restoring narrow wildflower strips along field margins boosts insect diversity without displacing productive cropland. In British cider orchards, planting native clover borders increased fruit set by 18 percent within three harvests, largely by offering uninterrupted nesting banks.",
          },
        ],
        passageHtml:
          "<p><strong>Paragraph A.</strong> For decades, orchard growers relied almost exclusively on managed honeybee hives trucked seasonally across continents. Recent ecological surveys demonstrate that wild solitary bees, hoverflies, and moths pollinate blossoms more effectively during cool windy mornings when honeybees remain grounded.</p><p><strong>Paragraph B.</strong> Restoring narrow wildflower strips along field margins boosts insect diversity without displacing productive cropland. In British cider orchards, planting native <strong>clover</strong> borders increased fruit set by <strong>18 percent</strong> within three harvests, largely by offering uninterrupted nesting banks.</p>",
        questionGroups: [
          {
            id: "grp-r1-p2-1",
            partId: "part-r1-p2",
            groupNumber: 1,
            title: "Questions 6–7",
            instructionHtml:
              "<p>Choose the correct heading for Paragraphs A and B from the list below.</p>",
            questionType: "MATCHING_HEADINGS",
            questionNumberStart: 6,
            questionNumberEnd: 7,
            sharedOptions: [
              { key: "i", text: "Beyond commercial honeybees in cooler weather" },
              { key: "ii", text: "Replacing orchards with automated greenhouses" },
              { key: "iii", text: "Measurable yield gains from border wildflowers" },
              { key: "iv", text: "Banning pesticide exports across Europe" },
            ],
            questions: [
              {
                id: "q-r1-6",
                groupId: "grp-r1-p2-1",
                questionNumber: 6,
                prompt: "Paragraph A",
                questionType: "MATCHING_HEADINGS",
                correctAnswer: "i",
                explanation: "Đoạn A so sánh ong bản địa và ruồi hoa hoạt động tốt hơn ong mật nuôi khi trời mát có gió.",
                referenceParagraph: "A",
              },
              {
                id: "q-r1-7",
                groupId: "grp-r1-p2-1",
                questionNumber: 7,
                prompt: "Paragraph B",
                questionType: "MATCHING_HEADINGS",
                correctAnswer: "iii",
                explanation: "Đoạn B trình bày kết quả tăng tỷ lệ đậu quả thêm 18% nhờ dải hoa dại.",
                referenceParagraph: "B",
              },
            ],
          },
          {
            id: "grp-r1-p2-2",
            partId: "part-r1-p2",
            groupNumber: 2,
            title: "Questions 8–10",
            instructionHtml:
              "<p>Complete the summary below using <strong>ONE WORD OR A NUMBER</strong> for Questions 8–9, and answer YES/NO/NOT GIVEN for Question 10.</p>",
            questionType: "SUMMARY_COMPLETION",
            questionNumberStart: 8,
            questionNumberEnd: 10,
            maxWords: 2,
            questions: [
              {
                id: "q-r1-8",
                groupId: "grp-r1-p2-2",
                questionNumber: 8,
                prompt: "Field margins planted with native ________ increased insect diversity.",
                questionType: "SUMMARY_COMPLETION",
                maxWords: 1,
                correctAnswer: "clover",
                acceptedAnswers: ["clover", "wildflower", "wildflowers"],
                explanation: "Đoạn B đề cập 'planting native clover borders'.",
                referenceParagraph: "B",
              },
              {
                id: "q-r1-9",
                groupId: "grp-r1-p2-2",
                questionNumber: 9,
                prompt: "British orchard fruit set rose by ________ percent within three seasons.",
                questionType: "SENTENCE_COMPLETION",
                maxWords: 1,
                correctAnswer: "18",
                acceptedAnswers: ["18", "eighteen"],
                explanation: "Số liệu trong bài là 18 percent.",
                referenceParagraph: "B",
              },
              {
                id: "q-r1-10",
                groupId: "grp-r1-p2-2",
                questionNumber: 10,
                prompt:
                  "Do growers have to sacrifice large areas of productive orchard land to plant flower strips?",
                questionType: "YES_NO_NOT_GIVEN",
                correctAnswer: "NO",
                explanation:
                  "Đoạn B nói rõ 'without displacing productive cropland'.",
                referenceParagraph: "B",
              },
            ],
          },
        ],
      },
      {
        id: "part-r1-p3",
        partNumber: 3,
        partType: "PASSAGE",
        title: "Passage 3: Marine Bioluminescence & Deep-Sea Sensing",
        passageTitle: "Living Light Below the Epipelagic Zone",
        durationSeconds: 1200,
        questionCount: 5,
        questionNumberRange: { start: 11, end: 15 },
        paragraphs: [
          {
            label: "A",
            text: "Below 200 meters in open ocean water, sunlight fades into twilight, yet more than three-quarters of pelagic organisms generate their own chemical light. Dr. Elena Vance notes that luciferin-luciferase reactions release photons with negligible thermal waste.",
          },
          {
            label: "B",
            text: "Low-light autonomous cameras equipped with red illumination have transformed deep-water observation because most abyssal fish cannot detect long red wavelengths. Consequently, marine biologists now record natural hunting behaviors without startling fauna.",
          },
        ],
        passageHtml:
          "<p><strong>Paragraph A.</strong> Below 200 meters in open ocean water, sunlight fades into twilight, yet more than three-quarters of pelagic organisms generate their own chemical light. Dr. Elena Vance notes that <strong>luciferin-luciferase</strong> reactions release photons with negligible thermal waste.</p><p><strong>Paragraph B.</strong> Low-light autonomous cameras equipped with <strong>red illumination</strong> have transformed deep-water observation because most abyssal fish cannot detect long red wavelengths. Consequently, marine biologists now record natural hunting behaviors without startling fauna.</p>",
        questionGroups: [
          {
            id: "grp-r1-p3-1",
            partId: "part-r1-p3",
            groupNumber: 1,
            title: "Questions 11–13",
            instructionHtml:
              "<p>Match each item with the correct paragraph, researcher, or ending.</p>",
            questionType: "MATCHING_INFORMATION",
            questionNumberStart: 11,
            questionNumberEnd: 13,
            sharedOptions: [
              { key: "A", text: "Paragraph A — Chemical efficiency of marine light" },
              { key: "B", text: "Paragraph B — Non-intrusive red-light observation" },
            ],
            questions: [
              {
                id: "q-r1-11",
                groupId: "grp-r1-p3-1",
                questionNumber: 11,
                prompt: "Which paragraph explains why marine organisms emit light with almost zero heat loss?",
                questionType: "MATCHING_INFORMATION",
                correctAnswer: "A",
                referenceParagraph: "A",
              },
              {
                id: "q-r1-12",
                groupId: "grp-r1-p3-1",
                questionNumber: 12,
                prompt: "Associate Dr. Elena Vance's key finding:",
                questionType: "MATCHING_FEATURES",
                options: [
                  { key: "X", text: "Bioluminescent chemistry releases photons efficiently" },
                  { key: "Y", text: "Deep-sea fish migrate to coral reefs nightly" },
                ],
                correctAnswer: "X",
                referenceParagraph: "A",
              },
              {
                id: "q-r1-13",
                groupId: "grp-r1-p3-1",
                questionNumber: 13,
                prompt: "Complete the sentence: Cameras using red wavelengths allow scientists to ...",
                questionType: "MATCHING_SENTENCE_ENDINGS",
                options: [
                  { key: "A", text: "film deep-sea hunting without frightening species" },
                  { key: "B", text: "heat water samples to extract luciferin" },
                ],
                correctAnswer: "A",
                referenceParagraph: "B",
              },
            ],
          },
          {
            id: "grp-r1-p3-2",
            partId: "part-r1-p3",
            groupNumber: 2,
            title: "Questions 14–15",
            instructionHtml:
              "<p>Answer using <strong>NO MORE THAN TWO WORDS AND/OR A NUMBER</strong>.</p>",
            questionType: "SHORT_ANSWER",
            questionNumberStart: 14,
            questionNumberEnd: 15,
            maxWords: 2,
            questions: [
              {
                id: "q-r1-14",
                groupId: "grp-r1-p3-2",
                questionNumber: 14,
                prompt: "Above what depth in meters does daylight start fading into the ocean twilight zone?",
                questionType: "SHORT_ANSWER",
                maxWords: 2,
                correctAnswer: "200 meters",
                acceptedAnswers: ["200 meters", "200m", "200"],
                referenceParagraph: "A",
              },
              {
                id: "q-r1-15",
                groupId: "grp-r1-p3-2",
                questionNumber: 15,
                prompt: "What color of camera illumination goes undetected by most abyssal fish?",
                questionType: "NOTE_COMPLETION",
                maxWords: 2,
                blankLabel: "Lighting wavelength color",
                correctAnswer: "red",
                acceptedAnswers: ["red", "red light", "red illumination"],
                referenceParagraph: "B",
              },
            ],
          },
        ],
      },
    ],
  };

  const listeningFullTest: ExamTestDetailAuthoring = {
    id: "exam-list-full-01",
    title: "IELTS Academic Listening Full Test 01 — Campus & Research Briefings",
    subtitle: "4 Sections • Note Completion, Flowchart, Table, Diagram & Multiple Choice",
    skill: "LISTENING",
    status: "PUBLISHED",
    version: 1,
    partCount: 4,
    totalQuestions: 8,
    totalDurationSeconds: 1800,
    difficulty: "INTERMEDIATE",
    tags: ["Listening", "Campus", "Academic", "Full Test"],
    allowedModes: ["PART", "FULL"],
    createdBy: { id: "tch-01", fullName: "Giảng viên Trần Lan Hương" },
    publishedAt: "2026-11-02T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
    instructions:
      "Lắng nghe audio của từng Section trước khi chuyển phần. Đáp án và giải thích chỉ mở khóa khi đạt tối thiểu 70%.",
    parts: [
      {
        id: "part-l1-s1",
        partNumber: 1,
        partType: "SECTION",
        title: "Section 1: University Library Membership Desk",
        durationSeconds: 420,
        questionCount: 2,
        questionNumberRange: { start: 1, end: 2 },
        audioAsset: {
          assetId: "audio-list-s1",
          playbackUrl: "/audio/ielts-listening-section1.wav",
          durationSeconds: 180,
          mimeType: "audio/wav",
          allowPause: true,
          allowSeek: true,
          maxPlayCount: null,
        },
        transcript:
          "[Teacher Only Transcript] Receptionist: Welcome to Northbridge Library. Our new evening desk stays open until 21:30. Member code word: HORIZON.",
        questionGroups: [
          {
            id: "grp-l1-s1-1",
            partId: "part-l1-s1",
            groupNumber: 1,
            title: "Questions 1–2",
            instructionHtml: "<p>Complete the registration notes below.</p>",
            summaryTemplateHtml:
              '<p><strong>Northbridge Library Membership Notes</strong></p><ul><li>Library evening desk closing time on weekdays: <span class="ielts-blank blank-uid-m1">(1)_____</span></li><li>Temporary Wi-Fi access code: <span class="ielts-blank blank-uid-m2">(2)_____</span></li></ul>',
            questionType: "NOTE_COMPLETION",
            questionNumberStart: 1,
            questionNumberEnd: 2,
            maxWords: 2,
            questions: [
              {
                id: "q-l1-1",
                groupId: "grp-l1-s1-1",
                questionNumber: 1,
                prompt: "Library desk closing time on weekdays",
                questionType: "NOTE_COMPLETION",
                maxWords: 1,
                blankLabel: "Closing time",
                correctAnswer: "21:30",
                acceptedAnswers: ["21:30", "9:30 pm"],
                explanation: "Audio nêu giờ đóng cửa là 21:30.",
              },
              {
                id: "q-l1-2",
                groupId: "grp-l1-s1-1",
                questionNumber: 2,
                prompt: "Wifi temporary access code mentioned by receptionist",
                questionType: "SHORT_ANSWER",
                maxWords: 1,
                correctAnswer: "HORIZON",
                acceptedAnswers: ["horizon"],
                explanation: "Mã truy cập tạm thời là HORIZON.",
              },
            ],
          },
        ],
      },
      {
        id: "part-l1-s2",
        partNumber: 2,
        partType: "SECTION",
        title: "Section 2: Botanical Conservatory Guided Walk",
        durationSeconds: 450,
        questionCount: 2,
        questionNumberRange: { start: 3, end: 4 },
        audioAsset: {
          assetId: "audio-list-s2",
          playbackUrl: "/audio/ielts-listening-section2.wav",
          durationSeconds: 210,
          mimeType: "audio/wav",
          allowPause: true,
          allowSeek: false,
          maxPlayCount: 2,
        },
        transcript:
          "[Teacher Only Transcript] Visitors begin in the glass atrium before stepping through the bamboo humidity chamber.",
        questionGroups: [
          {
            id: "grp-l1-s2-1",
            partId: "part-l1-s2",
            groupNumber: 1,
            title: "Questions 3–4",
            instructionHtml: "<p>Complete the visitor flow chart and select the correct option.</p>",
            questionType: "FLOW_CHART_COMPLETION",
            questionNumberStart: 3,
            questionNumberEnd: 4,
            maxWords: 2,
            questions: [
              {
                id: "q-l1-3",
                groupId: "grp-l1-s2-1",
                questionNumber: 3,
                prompt: "Step 1: Collect audio handset at the glass ________",
                questionType: "FLOW_CHART_COMPLETION",
                maxWords: 1,
                correctAnswer: "atrium",
                explanation: "Khách nhận thiết bị hướng dẫn tại glass atrium.",
              },
              {
                id: "q-l1-4",
                groupId: "grp-l1-s2-1",
                questionNumber: 4,
                prompt: "Which zone prohibits flash photography?",
                questionType: "MULTIPLE_CHOICE_SINGLE",
                options: [
                  { key: "A", text: "Fern courtyard" },
                  { key: "B", text: "Nocturnal orchid room" },
                  { key: "C", text: "Gift pavilion" },
                ],
                correctAnswer: "B",
                explanation: "Phòng hoa lan đêm cấm chụp đèn flash.",
              },
            ],
          },
        ],
      },
      {
        id: "part-l1-s3",
        partNumber: 3,
        partType: "SECTION",
        title: "Section 3: Climate Modeling Capstone Tutorial",
        durationSeconds: 450,
        questionCount: 2,
        questionNumberRange: { start: 5, end: 6 },
        audioAsset: {
          assetId: "audio-list-s3",
          playbackUrl: "/audio/ielts-listening-section3.wav",
          durationSeconds: 200,
          mimeType: "audio/wav",
          allowPause: true,
          allowSeek: true,
          maxPlayCount: null,
        },
        transcript:
          "[Teacher Only Transcript] Maya focuses on rainfall datasets, while Liam audits satellite bias corrections.",
        questionGroups: [
          {
            id: "grp-l1-s3-1",
            partId: "part-l1-s3",
            groupNumber: 1,
            title: "Questions 5–6",
            instructionHtml: "<p>Answer questions about the students' research seminar.</p>",
            questionType: "TABLE_COMPLETION",
            questionNumberStart: 5,
            questionNumberEnd: 6,
            maxWords: 2,
            questions: [
              {
                id: "q-l1-5",
                groupId: "grp-l1-s3-1",
                questionNumber: 5,
                prompt: "Row: Maya | Dataset assigned: ________ series",
                questionType: "TABLE_COMPLETION",
                maxWords: 1,
                blankLabel: "Dataset column",
                correctAnswer: "rainfall",
                explanation: "Maya phụ trách chuỗi dữ liệu lượng mưa (rainfall).",
              },
              {
                id: "q-l1-6",
                groupId: "grp-l1-s3-1",
                questionNumber: 6,
                prompt: "Choose TWO elements Liam plans to verify before Friday:",
                questionType: "MULTIPLE_CHOICE_MULTIPLE",
                maxSelections: 2,
                options: [
                  { key: "A", text: "Satellite calibration log" },
                  { key: "B", text: "Coastal buoy timestamps" },
                  { key: "C", text: "Printing budget" },
                ],
                correctAnswer: ["A", "B"],
                explanation: "Liam rà soát nhật ký vệ tinh và dữ liệu thời gian phao biển.",
              },
            ],
          },
        ],
      },
      {
        id: "part-l1-s4",
        partNumber: 4,
        partType: "SECTION",
        title: "Section 4: Wind Turbine Blade Aerodynamics Lecture",
        durationSeconds: 480,
        questionCount: 2,
        questionNumberRange: { start: 7, end: 8 },
        audioAsset: {
          assetId: "audio-list-s4",
          playbackUrl: "/audio/ielts-listening-section4.wav",
          durationSeconds: 240,
          mimeType: "audio/wav",
          allowPause: true,
          allowSeek: true,
          maxPlayCount: null,
        },
        transcript:
          "[Teacher Only Transcript] On the blade cross-section diagram, component B denotes the hollow spar beam built from carbon composite.",
        questionGroups: [
          {
            id: "grp-l1-s4-1",
            partId: "part-l1-s4",
            groupNumber: 1,
            title: "Questions 7–8",
            instructionHtml:
              "<p>Label the turbine diagram and complete the lecture summary below.</p>",
            questionType: "DIAGRAM_LABEL_COMPLETION",
            questionNumberStart: 7,
            questionNumberEnd: 8,
            maxWords: 2,
            questions: [
              {
                id: "q-l1-7",
                groupId: "grp-l1-s4-1",
                questionNumber: 7,
                prompt: "Diagram Label [B]: Structural core inside the blade",
                questionType: "DIAGRAM_LABEL_COMPLETION",
                maxWords: 2,
                blankLabel: "Label B",
                correctAnswer: "spar beam",
                acceptedAnswers: ["spar", "spar beam"],
                explanation: "Giảng viên chỉ rõ ký hiệu B là hollow spar beam.",
              },
              {
                id: "q-l1-8",
                groupId: "grp-l1-s4-1",
                questionNumber: 8,
                prompt: "Primary composite material used in modern offshore blades",
                questionType: "SUMMARY_COMPLETION",
                maxWords: 2,
                correctAnswer: "carbon",
                acceptedAnswers: ["carbon", "carbon composite"],
                explanation: "Vật liệu chính được nêu là carbon composite.",
              },
            ],
          },
        ],
      },
    ],
  };

  const singlePassagePractice: ExamTestDetailAuthoring = {
    id: "exam-read-part-02",
    title: "IELTS Reading Intensive Practice — Acoustic Architecture",
    subtitle: "Đề luyện đơn 1 Passage • Hỗ trợ chế độ PART",
    skill: "READING",
    status: "PUBLISHED",
    version: 1,
    partCount: 1,
    totalQuestions: 3,
    totalDurationSeconds: 1200,
    difficulty: "TARGET_75_PLUS",
    tags: ["Architecture", "Physics", "Single Passage"],
    allowedModes: ["PART"],
    createdBy: { id: "tch-01", fullName: "Giảng viên Trần Lan Hương" },
    publishedAt: "2026-11-05T10:00:00.000Z",
    updatedAt: "2026-11-05T10:00:00.000Z",
    parts: [
      {
        id: "part-r2-p1",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Passage 1: Concert Hall Reverberation",
        passageTitle: "Designing Clarity in Timber Concert Halls",
        durationSeconds: 1200,
        questionCount: 3,
        questionNumberRange: { start: 1, end: 3 },
        paragraphs: [
          {
            label: "A",
            text: "Early twentieth-century acoustician Wallace Sabine established that room reverberation time depends primarily on volume and sound absorption rather than decorative plaster alone.",
          },
          {
            label: "B",
            text: "Modern timber panels milled with variable Helmholtz slots scatter high-frequency glare cleanly across rear balcony seats while keeping bass warmth intact.",
          },
        ],
        passageHtml:
          "<p><strong>Paragraph A.</strong> Early twentieth-century acoustician <strong>Wallace Sabine</strong> established that room reverberation time depends primarily on volume and sound absorption rather than decorative plaster alone.</p><p><strong>Paragraph B.</strong> Modern timber panels milled with variable <strong>Helmholtz</strong> slots scatter high-frequency glare cleanly across rear balcony seats while keeping bass warmth intact.</p>",
        questionGroups: [
          {
            id: "grp-r2-p1-1",
            partId: "part-r2-p1",
            groupNumber: 1,
            title: "Questions 1–3",
            instructionHtml: "<p>Answer Questions 1–3 based on Passage 1.</p>",
            questionType: "TRUE_FALSE_NOT_GIVEN",
            questionNumberStart: 1,
            questionNumberEnd: 3,
            questions: [
              {
                id: "q-r2-1",
                groupId: "grp-r2-p1-1",
                questionNumber: 1,
                prompt: "Sabine linked reverberation time mainly to decorative plaster shapes.",
                questionType: "TRUE_FALSE_NOT_GIVEN",
                correctAnswer: "FALSE",
                referenceParagraph: "A",
              },
              {
                id: "q-r2-2",
                groupId: "grp-r2-p1-1",
                questionNumber: 2,
                prompt: "Timber slots with ________ geometry help diffuse high frequencies cleanly.",
                questionType: "SENTENCE_COMPLETION",
                maxWords: 1,
                correctAnswer: "Helmholtz",
                referenceParagraph: "B",
              },
              {
                id: "q-r2-3",
                groupId: "grp-r2-p1-1",
                questionNumber: 3,
                prompt: "Who formulated the foundational reverberation relationship?",
                questionType: "SHORT_ANSWER",
                maxWords: 2,
                correctAnswer: "Wallace Sabine",
                acceptedAnswers: ["Wallace Sabine", "Sabine"],
                referenceParagraph: "A",
              },
            ],
          },
        ],
      },
    ],
  };

  const draftTest: ExamTestDetailAuthoring = {
    id: "exam-read-draft-01",
    title: "Bản nháp — Ancient Maritime Navigation",
    subtitle: "Đề đang biên soạn — Chưa xuất bản cho học viên",
    skill: "READING",
    status: "DRAFT",
    version: 1,
    partCount: 1,
    totalQuestions: 2,
    totalDurationSeconds: 1200,
    difficulty: "FOUNDATION",
    tags: ["History", "Draft"],
    allowedModes: ["PART"],
    createdBy: { id: "tch-01", fullName: "Giảng viên Trần Lan Hương" },
    updatedAt: nowIso,
    parts: [
      {
        id: "part-draft-p1",
        partNumber: 1,
        partType: "PASSAGE",
        title: "Passage 1: Polynesian Star Compasses",
        passageTitle: "Wayfinding Across the Pacific",
        durationSeconds: 1200,
        questionCount: 2,
        questionNumberRange: { start: 1, end: 2 },
        paragraphs: [
          {
            label: "A",
            text: "Polynesian navigators memorized seasonal rising positions of stars along the horizon and read ocean swell interference patterns.",
          },
        ],
        passageHtml:
          "<p><strong>Paragraph A.</strong> Polynesian navigators memorized seasonal rising positions of stars along the horizon and read ocean <strong>swell</strong> interference patterns.</p>",
        questionGroups: [
          {
            id: "grp-draft-p1-1",
            partId: "part-draft-p1",
            groupNumber: 1,
            title: "Questions 1–2",
            instructionHtml: "<p>Answer the draft questions below.</p>",
            questionType: "TRUE_FALSE_NOT_GIVEN",
            questionNumberStart: 1,
            questionNumberEnd: 2,
            questions: [
              {
                id: "q-draft-1",
                groupId: "grp-draft-p1-1",
                questionNumber: 1,
                prompt: "Wayfinders observed wave swell interference in addition to stars.",
                questionType: "TRUE_FALSE_NOT_GIVEN",
                correctAnswer: "TRUE",
              },
              {
                id: "q-draft-2",
                groupId: "grp-draft-p1-1",
                questionNumber: 2,
                prompt: "Navigation traditions used ________ interference patterns on ocean waves.",
                questionType: "SENTENCE_COMPLETION",
                maxWords: 1,
                correctAnswer: "swell",
              },
            ],
          },
        ],
      },
    ],
  };

  // Seed one passed attempt & submitted passage translation so review workflows have immediate rich data
  const seededAttemptId = "att-seed-r1-p1-pass";
  const seededResult: ExamResultResponse = {
    attemptId: seededAttemptId,
    testId: readingFullTest.id,
    testTitle: readingFullTest.title,
    skill: "READING",
    mode: "PART",
    partId: "part-r1-p1",
    studentAssignmentId: null,
    status: "SUBMITTED",
    totalQuestions: 5,
    correctCount: 4,
    scorePercent: 80,
    passed: true,
    passThresholdPercent: PASS_SCORE_THRESHOLD,
    ieltsBandEstimate: 7.5,
    answerReviewAvailable: true,
    answerReviewLockedReason: null,
    translationEligible: true,
    translationEligibilityHint: "Bạn đã đạt ≥ 70% Passage 1 — đã mở khóa luyện dịch Passage 1.",
    partBreakdown: [
      {
        partId: "part-r1-p1",
        partNumber: 1,
        title: "Passage 1: Vertical Farming & Urban Microclimates",
        correctCount: 4,
        totalCount: 5,
        percentage: 80,
        questionNumberRange: { start: 1, end: 5 },
      },
    ],
    questionTypeBreakdown: [
      {
        questionType: "TRUE_FALSE_NOT_GIVEN",
        correctCount: 3,
        totalCount: 3,
      },
      {
        questionType: "MULTIPLE_CHOICE_SINGLE",
        correctCount: 1,
        totalCount: 1,
      },
      {
        questionType: "MULTIPLE_CHOICE_MULTIPLE",
        correctCount: 0,
        totalCount: 1,
      },
    ],
    questionCells: [
      {
        questionId: "q-r1-1",
        questionNumber: 1,
        partId: "part-r1-p1",
        partNumber: 1,
        questionType: "TRUE_FALSE_NOT_GIVEN",
        status: "correct",
      },
      {
        questionId: "q-r1-2",
        questionNumber: 2,
        partId: "part-r1-p1",
        partNumber: 1,
        questionType: "TRUE_FALSE_NOT_GIVEN",
        status: "correct",
      },
      {
        questionId: "q-r1-3",
        questionNumber: 3,
        partId: "part-r1-p1",
        partNumber: 1,
        questionType: "TRUE_FALSE_NOT_GIVEN",
        status: "correct",
      },
      {
        questionId: "q-r1-4",
        questionNumber: 4,
        partId: "part-r1-p1",
        partNumber: 1,
        questionType: "MULTIPLE_CHOICE_SINGLE",
        status: "correct",
      },
      {
        questionId: "q-r1-5",
        questionNumber: 5,
        partId: "part-r1-p1",
        partNumber: 1,
        questionType: "MULTIPLE_CHOICE_MULTIPLE",
        status: "wrong",
      },
    ],
    attemptNumber: 1,
    previousCorrectCount: null,
    assignmentInfo: null,
    timeSpentSeconds: 615,
    submittedAt: "2026-11-10T10:15:00.000Z",
  };

  const seededReviewItems: ExamQuestionReviewItem[] = [
    {
      questionId: "q-r1-1",
      partId: "part-r1-p1",
      partNumber: 1,
      questionNumber: 1,
      questionType: "TRUE_FALSE_NOT_GIVEN",
      prompt: "Urban buildings tend to retain more solar heat than nearby countryside areas.",
      studentAnswer: "TRUE",
      correctAnswer: "TRUE",
      isCorrect: true,
      explanation: "Đoạn A nêu các thành phố hấp thụ bức xạ mặt trời mạnh hơn nông thôn.",
      referenceParagraph: "A",
    },
    {
      questionId: "q-r1-2",
      partId: "part-r1-p1",
      partNumber: 1,
      questionNumber: 2,
      questionType: "TRUE_FALSE_NOT_GIVEN",
      prompt: "Aeroponic towers consume slightly more water than conventional open-field lettuce farms.",
      studentAnswer: "FALSE",
      correctAnswer: "FALSE",
      isCorrect: true,
      explanation: "Tiết kiệm hơn 92% nước so với canh tác mở.",
      referenceParagraph: "B",
    },
    {
      questionId: "q-r1-3",
      partId: "part-r1-p1",
      partNumber: 1,
      questionNumber: 3,
      questionType: "TRUE_FALSE_NOT_GIVEN",
      prompt: "Wheat grown in vertical trays will become cheaper than imported grain by 2035.",
      studentAnswer: "NOT_GIVEN",
      correctAnswer: "NOT_GIVEN",
      isCorrect: true,
      referenceParagraph: "C",
    },
    {
      questionId: "q-r1-4",
      partId: "part-r1-p1",
      partNumber: 1,
      questionNumber: 4,
      questionType: "MULTIPLE_CHOICE_SINGLE",
      prompt: "What main operational challenge of vertical farms is noted in Paragraph B?",
      studentAnswer: "B",
      correctAnswer: "B",
      isCorrect: true,
      referenceParagraph: "B",
    },
    {
      questionId: "q-r1-5",
      partId: "part-r1-p1",
      partNumber: 1,
      questionNumber: 5,
      questionType: "MULTIPLE_CHOICE_MULTIPLE",
      prompt: "Which TWO crops are described in Paragraph C as practical indoors?",
      studentAnswer: ["A"],
      correctAnswer: ["A", "D"],
      isCorrect: false,
      explanation: "Cần chọn đủ 2 đáp án đúng: Leafy greens (A) và Strawberries (D).",
      referenceParagraph: "C",
    },
  ];

  const seededAttempt: StoredMockExamAttempt = {
    attemptId: seededAttemptId,
    studentId: "stu-01",
    testId: readingFullTest.id,
    testTitle: readingFullTest.title,
    skill: "READING",
    mode: "PART",
    status: "SUBMITTED",
    partId: "part-r1-p1",
    studentAssignmentId: null,
    revision: 2,
    startedAt: "2026-11-10T10:04:45.000Z",
    expiresAt: "2026-11-10T10:24:45.000Z",
    durationSeconds: 1200,
    partsAuthoring: [readingFullTest.parts[0]!],
    answers: {
      "q-r1-1": "TRUE",
      "q-r1-2": "FALSE",
      "q-r1-3": "NOT_GIVEN",
      "q-r1-4": "B",
      "q-r1-5": ["A"],
    },
    flaggedQuestionIds: ["q-r1-5"],
    submittedAt: "2026-11-10T10:15:00.000Z",
    result: seededResult,
    reviewItems: seededReviewItems,
    submitIdempotencyKeys: {},
  };

  const seedPart = readingFullTest.parts[0]!;
  const seededTranslation: StoredMockPassageTranslation = {
    translationId: "mtr-seed-01",
    studentId: "stu-01",
    studentName: "Nguyễn Minh Anh",
    studentEmail: "student@ielts.vn",
    testId: readingFullTest.id,
    testTitle: readingFullTest.title,
    passageId: seedPart.id,
    partNumber: seedPart.partNumber,
    passageTitle: seedPart.passageTitle ?? seedPart.title,
    passageHtml: seedPart.passageHtml ?? "",
    paragraphs: seedPart.paragraphs,
    status: "SUBMITTED",
    revision: 1,
    textVi:
      "Các đô thị hiện đại hấp thụ bức xạ mặt trời mạnh hơn nhiều so với vùng nông thôn lân cận, tạo ra hiệu ứng đảo nhiệt đô thị làm tăng nhu cầu làm mát vào mùa hè. Các kiến trúc sư và nhà nông học ngày càng coi nông trại thẳng đứng trong nhà như lớp đệm điều hòa vi khí hậu cho các tòa nhà mật độ cao.",
    teacherFeedback: null,
    reviewedBy: null,
    reviewedAt: null,
    updatedAt: "2026-11-10T10:40:00.000Z",
    submittedAt: "2026-11-10T10:42:00.000Z",
    unlockedByAttemptId: seededAttemptId,
    studentAssignmentId: null,
    assignmentTitle: null,
    courseTitle: null,
  };

  const vocabQuizTest: ExamTestDetailAuthoring = {
    id: "exam-vocab-01",
    title: "Academic Vocabulary — Environment & Urbanisation",
    subtitle: "Collocations và từ vựng học thuật chủ đề môi trường IELTS",
    skill: "VOCABULARY",
    status: "PUBLISHED",
    version: 1,
    partCount: 1,
    totalQuestions: 3,
    totalDurationSeconds: 600,
    difficulty: "TARGET_65",
    tags: ["Vocabulary", "Environment"],
    allowedModes: ["FULL"],
    createdBy: { id: "tch-01", fullName: "Giảng viên Trần Lan Hương" },
    updatedAt: nowIso,
    publishedAt: nowIso,
    parts: [
      {
        id: "part-vocab-01",
        partNumber: 1,
        partType: "QUIZ",
        title: "Vocabulary Quiz",
        durationSeconds: 600,
        questionCount: 3,
        questionNumberRange: { start: 1, end: 3 },
        questionGroups: [
          {
            id: "grp-vocab-01",
            partId: "part-vocab-01",
            groupNumber: 1,
            title: "Trắc nghiệm Vocabulary",
            instructionHtml: "<p>Chọn đáp án đúng nhất (A, B, C hoặc D).</p>",
            questionType: "MULTIPLE_CHOICE_SINGLE",
            questionNumberStart: 1,
            questionNumberEnd: 3,
            questions: [
              {
                id: "q-v1",
                groupId: "grp-vocab-01",
                questionNumber: 1,
                prompt: "Governments must take urgent measures to ________ the impact of climate change.",
                questionType: "MULTIPLE_CHOICE_SINGLE",
                options: [
                  { key: "A", text: "mitigate" },
                  { key: "B", text: "exaggerate" },
                  { key: "C", text: "neglect" },
                  { key: "D", text: "prolong" },
                ],
                correctAnswer: "A",
                explanation: "'mitigate the impact' là collocation chuẩn nghĩa 'giảm nhẹ tác động'.",
              },
              {
                id: "q-v2",
                groupId: "grp-vocab-01",
                questionNumber: 2,
                prompt: "The rapid ________ of coastal wetlands has threatened numerous migratory bird species.",
                questionType: "MULTIPLE_CHOICE_SINGLE",
                options: [
                  { key: "A", text: "conservation" },
                  { key: "B", text: "degradation" },
                  { key: "C", text: "flourishing" },
                  { key: "D", text: "stability" },
                ],
                correctAnswer: "B",
                explanation: "'degradation' nghĩa là sự suy thoái / xuống cấp môi trường.",
              },
              {
                id: "q-v3",
                groupId: "grp-vocab-01",
                questionNumber: 3,
                prompt: "Which word is closest in meaning to 'ubiquitous'?",
                questionType: "MULTIPLE_CHOICE_SINGLE",
                options: [
                  { key: "A", text: "rare" },
                  { key: "B", text: "temporary" },
                  { key: "C", text: "omnipresent" },
                  { key: "D", text: "outdated" },
                ],
                correctAnswer: "C",
                explanation: "'ubiquitous' = 'omnipresent' (có mặt ở khắp mọi nơi).",
              },
            ],
          },
        ],
      },
    ],
  };

  const grammarQuizTest: ExamTestDetailAuthoring = {
    id: "exam-grammar-01",
    title: "IELTS Grammar — Complex Clauses & Inversion",
    subtitle: "Ôn tập mệnh đề quan hệ, câu điều kiện và đảo ngữ Band 7.0+",
    skill: "GRAMMAR",
    status: "PUBLISHED",
    version: 1,
    partCount: 1,
    totalQuestions: 2,
    totalDurationSeconds: 600,
    difficulty: "TARGET_75_PLUS",
    tags: ["Grammar", "Inversion"],
    allowedModes: ["FULL"],
    createdBy: { id: "tch-01", fullName: "Giảng viên Trần Lan Hương" },
    updatedAt: nowIso,
    publishedAt: nowIso,
    parts: [
      {
        id: "part-grammar-01",
        partNumber: 1,
        partType: "QUIZ",
        title: "Grammar Quiz",
        durationSeconds: 600,
        questionCount: 2,
        questionNumberRange: { start: 1, end: 2 },
        questionGroups: [
          {
            id: "grp-grammar-01",
            partId: "part-grammar-01",
            groupNumber: 1,
            title: "Trắc nghiệm Grammar",
            instructionHtml: "<p>Chọn đáp án đúng nhất.</p>",
            questionType: "MULTIPLE_CHOICE_SINGLE",
            questionNumberStart: 1,
            questionNumberEnd: 2,
            questions: [
              {
                id: "q-g1",
                groupId: "grp-grammar-01",
                questionNumber: 1,
                prompt: "Not only ________ the deadline, but she also submitted an exceptional report.",
                questionType: "MULTIPLE_CHOICE_SINGLE",
                options: [
                  { key: "A", text: "she met" },
                  { key: "B", text: "did she meet" },
                  { key: "C", text: "had she met" },
                  { key: "D", text: "she did meet" },
                ],
                correctAnswer: "B",
                explanation: "Cấu trúc đảo ngữ với 'Not only' đứng đầu câu: Not only + trợ động từ + S + V.",
              },
              {
                id: "q-g2",
                groupId: "grp-grammar-01",
                questionNumber: 2,
                prompt: "________ the heavy rainfall, the outdoor exhibition proceeded as scheduled.",
                questionType: "MULTIPLE_CHOICE_SINGLE",
                options: [
                  { key: "A", text: "Although" },
                  { key: "B", text: "Despite of" },
                  { key: "C", text: "Despite" },
                  { key: "D", text: "Even though" },
                ],
                correctAnswer: "C",
                explanation: "'Despite + cụm danh từ/V-ing'; không dùng 'Despite of'.",
              },
            ],
          },
        ],
      },
    ],
  };

  return {
    tests: [readingFullTest, listeningFullTest, singlePassagePractice, vocabQuizTest, grammarQuizTest, draftTest],
    attempts: {
      [seededAttemptId]: seededAttempt,
    },
    unlockedPassagesByStudent: {
      "stu-01": {
        "part-r1-p1": seededAttemptId,
      },
    },
    passageTranslations: {
      "stu-01::part-r1-p1": seededTranslation,
    },
    passageVocabs: {
      "part-r1-p1": [
        {
          id: "pvoc-seed-01",
          passageId: "part-r1-p1",
          testId: readingFullTest.id,
          partNumber: 1,
          word: "urban heat island",
          partOfSpeech: "phrase",
          ipa: "/ˈɜːr.bən hiːt ˈaɪ.lənd/",
          meaningVi: "hiệu ứng đảo nhiệt đô thị",
          paraphraseNote: "elevated city temperatures vs surrounding rural zones",
          contextSentence:
            "Modern cities absorb solar radiation far more intensely than surrounding rural landscapes, generating urban heat islands that drive up summer cooling demand.",
          order: 0,
        },
        {
          id: "pvoc-seed-02",
          passageId: "part-r1-p1",
          testId: readingFullTest.id,
          partNumber: 1,
          word: "microclimate",
          partOfSpeech: "n",
          ipa: "/ˈmaɪ.kroʊˌklaɪ.mət/",
          meaningVi: "vi khí hậu (khí hậu cục bộ trong khu vực nhỏ)",
          paraphraseNote: "localized atmospheric conditions",
          contextSentence:
            "Architects and agronomists increasingly view indoor vertical farms as dual-purpose buffers for dense cities, moderating building microclimates while cultivating leafy crops close to consumers.",
          order: 1,
        },
      ],
    },
    userVocabNotebooks: [
      {
        id: "uvoc-seed-01",
        userId: "stu-01",
        passageId: "part-r1-p1",
        testId: readingFullTest.id,
        sourcePassageTitle: seedPart.passageTitle ?? seedPart.title,
        sourceTestTitle: readingFullTest.title,
        sourcePassageVocabId: "pvoc-seed-01",
        word: "urban heat island",
        partOfSpeech: "phrase",
        ipa: "/ˈɜːr.bən hiːt ˈaɪ.lənd/",
        meaningVi: "hiệu ứng đảo nhiệt đô thị",
        paraphraseNote: "elevated city temperatures vs surrounding rural zones",
        contextSentence:
          "Modern cities absorb solar radiation far more intensely than surrounding rural landscapes, generating urban heat islands that drive up summer cooling demand.",
        personalNote: "Hay gặp trong bài Reading về kiến trúc xanh.",
        status: "learning",
        createdAt: "2026-11-10T10:50:00.000Z",
        updatedAt: "2026-11-10T10:50:00.000Z",
      },
    ],
  };
}

function paginate<T>(items: T[], sp: URLSearchParams): PaginatedResponse<T> {
  const page = Math.max(1, Number(sp.get("page") ?? 1));
  const limit = Math.max(1, Math.min(100, Number(sp.get("limit") ?? 20)));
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

function mockNotFound(message: string): never {
  throw new ApiError({
    statusCode: 404,
    code: "EXAM_NOT_FOUND",
    message,
    requestId: `mock-${Date.now()}`,
  });
}

function validateAuthoringTest(test: ExamTestDetailAuthoring): ValidateExamTestResponse {
  const errors: ValidateExamTestIssue[] = [];
  const warnings: ValidateExamTestIssue[] = [];

  if (!test.title.trim()) {
    errors.push({ field: "title", message: "Tiêu đề đề thi không được để trống." });
  }
  if (test.parts.length === 0) {
    errors.push({ field: "parts", message: "Đề thi phải có ít nhất 1 Passage hoặc Section." });
  }
  if (test.allowedModes.includes("FULL") && test.skill === "READING" && test.parts.length < 2) {
    warnings.push({
      field: "allowedModes",
      message: "Đề Reading Full Test thường có từ 2–3 Passage trở lên.",
    });
  }

  for (const part of test.parts) {
    if (test.skill === "READING" && !part.passageHtml?.trim() && !(part.paragraphs?.length ?? 0)) {
      errors.push({
        partId: part.id,
        field: "passageHtml",
        message: `Part ${part.partNumber}: Passage Reading phải có nội dung bài đọc.`,
      });
    }
    if (test.skill === "LISTENING" && !part.audioAsset?.assetId?.trim()) {
      errors.push({
        partId: part.id,
        field: "audioAsset",
        message: `Section ${part.partNumber}: Listening Section bắt buộc phải có tệp audio hoàn chỉnh.`,
      });
    }
    if (part.questionGroups.length === 0) {
      errors.push({
        partId: part.id,
        field: "questionGroups",
        message: `Part ${part.partNumber}: Cần ít nhất 1 nhóm câu hỏi.`,
      });
    }
    for (const group of part.questionGroups) {
      if (group.questions.length === 0) {
        errors.push({
          partId: part.id,
          groupId: group.id,
          message: `Part ${part.partNumber} · Nhóm ${group.groupNumber}: Chưa có câu hỏi nào.`,
        });
      }
      if (test.skill === "VOCABULARY" || test.skill === "GRAMMAR") {
        for (const q of group.questions) {
          if (!q.prompt?.trim()) {
            errors.push({
              questionNumber: q.questionNumber,
              message: `Câu ${q.questionNumber}: Vui lòng nhập nội dung câu hỏi.`,
            });
          }
          const filledOpts = (q.options ?? []).filter((o) => o.text.trim());
          if (filledOpts.length < 2) {
            errors.push({
              questionNumber: q.questionNumber,
              message: `Câu ${q.questionNumber}: Vui lòng nhập ít nhất 2 lựa chọn đáp án.`,
            });
          }
        }
      }
      for (const q of group.questions) {
        const hasAnswer = Array.isArray(q.correctAnswer)
          ? q.correctAnswer.length > 0
          : Boolean(q.correctAnswer?.trim());
        if (!hasAnswer && !(q.acceptedAnswers?.length ?? 0)) {
          errors.push({
            partId: part.id,
            groupId: group.id,
            questionNumber: q.questionNumber,
            message: `Câu ${q.questionNumber}: Thiếu đáp án chuẩn để chấm tự động.`,
          });
        }
        if (
          (q.questionType === "MULTIPLE_CHOICE_SINGLE" ||
            q.questionType === "MULTIPLE_CHOICE_MULTIPLE") &&
          (!q.options || q.options.length < 2)
        ) {
          errors.push({
            partId: part.id,
            groupId: group.id,
            questionNumber: q.questionNumber,
            message: `Câu ${q.questionNumber}: Câu hỏi trắc nghiệm cần tối thiểu 2 lựa chọn.`,
          });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

function finalizeMockAttemptSubmission(
  state: ExamV2MockState,
  attempt: StoredMockExamAttempt,
  nextStatus: "SUBMITTED" | "EXPIRED",
  ctx?: ExamV2DispatchContext,
): ExamResultResponse {
  const allQuestions: Array<{
    part: ExamPartAuthoring;
    group: ExamPartAuthoring["questionGroups"][number];
    q: ExamQuestionAuthoring;
  }> = [];
  for (const part of attempt.partsAuthoring) {
    for (const group of part.questionGroups) {
      for (const q of group.questions) {
        allQuestions.push({ part, group, q });
      }
    }
  }

  const reviewItems: ExamQuestionReviewItem[] = [];
  const questionCells: NonNullable<ExamResultResponse["questionCells"]> = [];
  const typeMap = new Map<
    ExamQuestionType,
    { questionType: ExamQuestionType; correctCount: number; totalCount: number }
  >();
  const partMap = new Map<
    string,
    {
      partId: string;
      partNumber: number;
      title: string;
      correctCount: number;
      totalCount: number;
      qMin: number;
      qMax: number;
    }
  >();

  let totalCorrect = 0;
  for (const { part, group, q } of allQuestions) {
    const studentAnswer = attempt.answers[q.id] ?? null;
    const isBlank =
      studentAnswer === null ||
      studentAnswer === undefined ||
      (Array.isArray(studentAnswer)
        ? !studentAnswer.some((v) => String(v ?? "").trim().length > 0)
        : String(studentAnswer).trim().length === 0);
    const isCorrect = gradeQuestion(q, studentAnswer ?? undefined);
    if (isCorrect) totalCorrect += 1;

    const pm = partMap.get(part.id) ?? {
      partId: part.id,
      partNumber: part.partNumber,
      title: part.title,
      correctCount: 0,
      totalCount: 0,
      qMin: Number.POSITIVE_INFINITY,
      qMax: 0,
    };
    pm.totalCount += 1;
    if (isCorrect) pm.correctCount += 1;
    if (q.questionNumber < pm.qMin) pm.qMin = q.questionNumber;
    if (q.questionNumber > pm.qMax) pm.qMax = q.questionNumber;
    partMap.set(part.id, pm);

    const tm = typeMap.get(q.questionType) ?? {
      questionType: q.questionType,
      correctCount: 0,
      totalCount: 0,
    };
    tm.totalCount += 1;
    if (isCorrect) tm.correctCount += 1;
    typeMap.set(q.questionType, tm);

    questionCells.push({
      questionId: q.id,
      questionNumber: q.questionNumber,
      partId: part.id,
      partNumber: part.partNumber,
      questionType: q.questionType,
      status: isCorrect ? "correct" : isBlank ? "blank" : "wrong",
    });

    reviewItems.push({
      questionId: q.id,
      partId: part.id,
      partNumber: part.partNumber,
      questionNumber: q.questionNumber,
      questionType: q.questionType,
      prompt: q.prompt,
      options:
        q.options && q.options.length > 0 ? q.options : group.sharedOptions,
      studentAnswer,
      correctAnswer: q.correctAnswer,
      acceptedAnswers: q.acceptedAnswers,
      isCorrect,
      explanation: q.explanation,
      referenceParagraph: q.referenceParagraph,
    });
  }

  const linkedSa = attempt.studentAssignmentId
    ? ctx?.studentAssignments?.find(
        (sa) => sa.studentAssignmentId === attempt.studentAssignmentId,
      )
    : undefined;
  const linkedAsg = linkedSa
    ? ctx?.assignments?.find((a) => a.id === linkedSa.assignmentId)
    : undefined;
  const passThreshold = linkedAsg?.passThreshold ?? PASS_SCORE_THRESHOLD;

  const totalQuestions = Math.max(1, allQuestions.length);
  const scorePercent = Math.round((totalCorrect / totalQuestions) * 100);
  const passed = scorePercent >= passThreshold;
  const submittedAt = attempt.submittedAt ?? new Date().toISOString();

  const isTeacherOrAdmin = Boolean(
    ctx?.currentUser?.roles?.some((r) => r === "teacher" || r === "admin"),
  );
  const linkedMockSession = attempt.mockExamSessionId
    ? ctx?.mockExamSessions?.find((s) => s.id === attempt.mockExamSessionId)
    : undefined;
  const mockUnlockMs = linkedMockSession?.answersUnlockAt
    ? Date.parse(linkedMockSession.answersUnlockAt)
    : null;
  const isMockBeforeUnlock = Boolean(
    linkedMockSession && mockUnlockMs !== null && Date.now() < mockUnlockMs,
  );
  const isHomeworkOrStrict = Boolean(
    attempt.studentAssignmentId || attempt.strictExamMode,
  );
  const answerReviewAvailable = isTeacherOrAdmin
    ? true
    : linkedMockSession
      ? !isMockBeforeUnlock
      : isHomeworkOrStrict
        ? passed
        : true;
  const answerReviewLockedReason = !answerReviewAvailable
    ? linkedMockSession && linkedMockSession.answersUnlockAt
      ? `Đáp án và giải thích của kỳ thi thử sẽ mở khóa vào lúc ${linkedMockSession.answersUnlockAt}.`
      : "Bạn cần đạt điểm chuẩn của bài thi để mở khóa đáp án chi tiết và transcript."
    : null;

  // Unlock translation passages strictly on backend threshold rule (>= passThreshold Reading)
  if (attempt.skill === "READING" && passed && !isMockBeforeUnlock) {
    const unlockedMap = (state.unlockedPassagesByStudent[attempt.studentId] ??= {});
    if (attempt.mode === "PART" && attempt.partId) {
      unlockedMap[attempt.partId] = attempt.attemptId;
    } else if (attempt.mode === "FULL") {
      for (const p of attempt.partsAuthoring) {
        unlockedMap[p.id] = attempt.attemptId;
      }
    }
  }

  const elapsedSeconds = Math.max(
    1,
    Math.round((Date.parse(submittedAt) - Date.parse(attempt.startedAt)) / 1000),
  );
  const timeSpentSeconds =
    attempt.durationSeconds > 0
      ? Math.min(attempt.durationSeconds, elapsedSeconds)
      : elapsedSeconds;

  const priorSubmitted = Object.values(state.attempts)
    .filter(
      (a) =>
        a.attemptId !== attempt.attemptId &&
        a.studentId === attempt.studentId &&
        (a.status === "SUBMITTED" || a.status === "AUTO_SUBMITTED" || a.status === "EXPIRED") &&
        (attempt.studentAssignmentId
          ? a.studentAssignmentId === attempt.studentAssignmentId
          : !a.studentAssignmentId &&
            a.testId === attempt.testId &&
            a.mode === attempt.mode &&
            (a.partId ?? null) === (attempt.partId ?? null)),
    )
    .sort(
      (a, b) =>
        Date.parse(a.submittedAt ?? a.startedAt) -
        Date.parse(b.submittedAt ?? b.startedAt),
    );
  const lastPrior = priorSubmitted[priorSubmitted.length - 1];
  const attemptNumber = priorSubmitted.length + 1;
  const previousCorrectCount = lastPrior?.result?.correctCount ?? null;

  let assignmentInfo: ExamResultResponse["assignmentInfo"] = null;
  if (attempt.studentAssignmentId && linkedSa) {
    const nowMs = Date.now();
    const rawDeadline = linkedSa.effectiveDueAt ?? linkedAsg?.dueAt ?? null;
    const deadlineMs = rawDeadline ? Date.parse(rawDeadline) : Number.NaN;
    const effectiveDeadlineAt =
      rawDeadline && Number.isFinite(deadlineMs)
        ? new Date(deadlineMs).toISOString()
        : null;
    const allowRetake = Boolean(
      linkedAsg?.allowRetake ?? linkedSa.allowRetake ?? true,
    );
    const rawMaxAttempts = linkedAsg?.maxAttempts ?? linkedSa.maxAttempts;
    const maxAttempts =
      typeof rawMaxAttempts === "number" &&
      Number.isFinite(rawMaxAttempts) &&
      rawMaxAttempts >= 1
        ? Math.floor(rawMaxAttempts)
        : null;
    const attemptsCount = Math.max(linkedSa.attemptsCount ?? 0, attemptNumber);
    const isOpenStatus = linkedAsg
      ? ["active", "published", "available", "scheduled"].includes(
          String(linkedAsg.status || "").toLowerCase(),
        )
      : true;
    const isOpened = !linkedAsg?.openAt || nowMs >= Date.parse(linkedAsg.openAt);
    const notBlockedSa =
      linkedSa.status !== "excused" &&
      linkedSa.status !== "completed";
    const hasQuota =
      allowRetake && (maxAttempts === null || attemptsCount < maxAttempts);

    assignmentInfo = {
      assignmentId: linkedAsg?.id ?? linkedSa.assignmentId,
      studentAssignmentId: attempt.studentAssignmentId,
      effectiveDeadlineAt,
      allowRetake,
      maxAttempts,
      attemptsCount,
      canRetake: Boolean(
        isOpenStatus && isOpened && notBlockedSa && hasQuota,
      ),
    };
  }

  const result: ExamResultResponse = {
    attemptId: attempt.attemptId,
    testId: attempt.testId,
    testTitle: attempt.testTitle,
    skill: attempt.skill,
    mode: attempt.mode,
    partId: attempt.partId,
    studentAssignmentId: attempt.studentAssignmentId,
    mockExamSessionId: attempt.mockExamSessionId ?? null,
    mockAnswersUnlockAt: linkedMockSession?.answersUnlockAt ?? null,
    canViewAnswers: answerReviewAvailable,
    strictExamMode: Boolean(attempt.strictExamMode),
    status: nextStatus,
    totalQuestions,
    correctCount: totalCorrect,
    scorePercent,
    passed,
    passThresholdPercent: passThreshold,
    ieltsBandEstimate: estimateBand(scorePercent),
    answerReviewAvailable,
    answerReviewLockedReason,
    translationEligible: attempt.skill === "READING" && passed && !isMockBeforeUnlock,
    translationEligibilityHint:
      attempt.skill === "READING"
        ? passed
          ? attempt.mode === "FULL"
            ? "Bạn đã đạt ≥ 70% Full Test — tất cả Passage trong đề này đã được mở khóa dịch."
            : "Bạn đã đạt ≥ 70% — Passage này đã được mở khóa luyện dịch tiếng Việt."
          : "Phần dịch bài đọc sẽ mở khóa sau khi bạn đạt từ 70% trở lên."
        : null,
    partBreakdown: (() => {
      const allParts = Array.from(partMap.values());
      const nonEmpty = allParts.filter((p) => p.totalCount > 0);
      return (nonEmpty.length > 0 ? nonEmpty : allParts).map((pm) => ({
        partId: pm.partId,
        partNumber: pm.partNumber,
        title: pm.title,
        correctCount: pm.correctCount,
        totalCount: pm.totalCount,
        percentage:
          pm.totalCount > 0 ? Math.round((pm.correctCount / pm.totalCount) * 100) : 0,
        questionNumberRange:
          pm.qMin <= pm.qMax && Number.isFinite(pm.qMin)
            ? { start: pm.qMin, end: pm.qMax }
            : { start: 1, end: Math.max(1, pm.totalCount) },
      }));
    })(),
    questionTypeBreakdown: Array.from(typeMap.values()),
    questionCells,
    attemptNumber,
    previousCorrectCount,
    assignmentInfo,
    timeSpentSeconds,
    submittedAt,
  };

  attempt.status = nextStatus;
  attempt.submittedAt = submittedAt;
  attempt.result = result;
  attempt.reviewItems = reviewItems;
  if (attempt.mockExamSessionId && ctx?.onMockExamAttemptSubmitted) {
    ctx.onMockExamAttemptSubmitted({
      sessionId: attempt.mockExamSessionId,
      studentId: attempt.studentId,
      attemptId: attempt.attemptId,
      skill: attempt.skill,
      correctCount: totalCorrect,
      totalQuestions,
      band: estimateBand(scorePercent),
      submittedAt,
    });
  }
  return result;
}

export function createMockExamLegAttemptInState(
  state: ExamV2MockState,
  params: {
    sessionId: string;
    studentId: string;
    testId: string;
    durationSeconds: number;
  },
  ctx?: ExamV2DispatchContext,
): ExamAttemptDetail {
  const test = state.tests.find((t) => t.id === params.testId);
  if (!test) {
    throw new ApiError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Không tìm thấy đề thi thử.",
    });
  }
  const nowMs = Date.now();
  const existing = Object.values(state.attempts).find(
    (a) =>
      a.studentId === params.studentId &&
      a.testId === params.testId &&
      a.mode === "FULL" &&
      a.partId === null &&
      a.status === "IN_PROGRESS",
  );
  if (existing) {
    const isExpired = Boolean(existing.expiresAt && nowMs >= Date.parse(existing.expiresAt));
    if (isExpired) {
      finalizeMockAttemptSubmission(state, existing, "EXPIRED", ctx);
    } else if (existing.mockExamSessionId === params.sessionId) {
      return toAttemptDetail(existing);
    } else {
      throw new ApiError({
        statusCode: 409,
        code: "ATTEMPT_ALREADY_IN_PROGRESS",
        message:
          "Bạn đang có một lượt thi khác chưa nộp cho đề này. Vui lòng hoàn tất hoặc nộp bài trước khi bắt đầu kỳ thi thử.",
        details: { attemptId: existing.attemptId },
      });
    }
  }
  const attemptId = `att-mock-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
  const attempt: StoredMockExamAttempt = {
    attemptId,
    studentId: params.studentId,
    testId: test.id,
    testTitle: test.title,
    skill: test.skill,
    mode: "FULL",
    status: "IN_PROGRESS",
    partId: null,
    studentAssignmentId: null,
    mockExamSessionId: params.sessionId,
    strictExamMode: true,
    revision: 0,
    startedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + params.durationSeconds * 1000).toISOString(),
    durationSeconds: params.durationSeconds,
    partsAuthoring: test.parts,
    answers: {},
    flaggedQuestionIds: [],
    lockedCorrectQuestionIds: [],
    attemptOrdinal: 1,
    submittedAt: null,
    submitIdempotencyKeys: {},
  };
  state.attempts[attemptId] = attempt;
  return toAttemptDetail(attempt);
}

export function finalizeExpiredMockAttemptInState(
  state: ExamV2MockState,
  attemptId: string,
  ctx?: ExamV2DispatchContext,
): StoredMockExamAttempt | null {
  const attempt = state.attempts[attemptId];
  if (!attempt) return null;
  if (attempt.status === "IN_PROGRESS") {
    const expired = Boolean(attempt.expiresAt && Date.now() >= Date.parse(attempt.expiresAt));
    if (expired) {
      finalizeMockAttemptSubmission(state, attempt, "EXPIRED", ctx);
    }
  }
  return attempt;
}

export function getMockExamAttemptDetailInState(
  state: ExamV2MockState,
  attemptId: string,
): ExamAttemptDetail | null {
  const attempt = state.attempts[attemptId];
  return attempt ? toAttemptDetail(attempt) : null;
}

function toAttemptDetail(attempt: StoredMockExamAttempt): ExamAttemptDetail {
  const nowMs = Date.now();
  const expiresMs = attempt.expiresAt ? Date.parse(attempt.expiresAt) : nowMs;
  const remainingSeconds =
    attempt.status === "IN_PROGRESS" ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000)) : 0;

  return {
    attemptId: attempt.attemptId,
    testId: attempt.testId,
    testTitle: attempt.testTitle,
    skill: attempt.skill,
    mode: attempt.mode,
    status: attempt.status,
    partId: attempt.partId,
    studentAssignmentId: attempt.studentAssignmentId,
    mockExamSessionId: attempt.mockExamSessionId ?? null,
    strictExamMode: Boolean(attempt.strictExamMode),
    revision: attempt.revision,
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    serverTime: new Date(nowMs).toISOString(),
    remainingSeconds,
    durationSeconds: attempt.durationSeconds,
    parts: attempt.partsAuthoring.map(stripPartForStudent),
    answers: { ...attempt.answers },
    flaggedQuestionIds: [...attempt.flaggedQuestionIds],
    lockedCorrectQuestionIds: [...(attempt.lockedCorrectQuestionIds ?? [])],
    retryFromAttemptId: attempt.retryFromAttemptId ?? null,
    attemptOrdinal: attempt.attemptOrdinal ?? 1,
    isLateAttempt: Boolean(attempt.isLateAttempt),
    totalQuestions: attempt.partsAuthoring.reduce((s, p) => s + p.questionCount, 0),
    answeredCount: Object.values(attempt.answers).filter((v) =>
      Array.isArray(v) ? v.length > 0 : String(v ?? "").trim().length > 0,
    ).length,
    submittedAt: attempt.submittedAt,
  };
}

export interface ExamV2DispatchContext {
  method: string;
  pathname: string;
  sp: URLSearchParams;
  body: unknown;
  headers?: Record<string, string>;
  currentUser: { id: string; fullName: string; email: string; roles?: string[] };
  strictExamModeByStudentAssignmentId?: Record<string, boolean>;
  mockExamSessions?: Array<{ id: string; answersUnlockAt: string | null }>;
  onMockExamAttemptSubmitted?: (payload: {
    sessionId: string;
    studentId: string;
    attemptId: string;
    skill: ExamSkill;
    correctCount: number;
    totalQuestions: number;
    band: number;
    submittedAt: string;
  }) => void;
  legacyExercises?: Array<{
    id: string;
    title: string;
    type: string;
    status?: string;
    passageHtml?: string;
  }>;
  assignments?: Array<{
    id: string;
    exerciseId: string;
    examTestId?: string;
    status: string;
    openAt: string;
    dueAt?: string;
    allowRetake?: boolean;
    maxAttempts?: number | null;
    strictExamMode?: boolean;
    passThreshold?: number;
  }>;
  studentAssignments?: Array<{
    studentAssignmentId: string;
    assignmentId: string;
    studentId: string;
    status: string;
    effectiveDueAt?: string;
    attemptsCount?: number;
    allowRetake?: boolean;
    maxAttempts?: number | null;
    passed?: boolean;
    bestScore?: number | null;
    strictExamMode?: boolean;
  }>;
  dailyGoals?: Array<{
    id: string;
    courseId: string;
    type: string;
    status: string;
    examTestId?: string;
    passageId?: string;
  }>;
  enrolledCourseIds?: string[];
}

const MOCK_NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  lsquo: "'",
  rsquo: "'",
  sbquo: "'",
  ldquo: '"',
  rdquo: '"',
  bdquo: '"',
  ndash: "-",
  mdash: "-",
  minus: "-",
  hellip: "...",
  shy: "",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  euml: "ë",
  aacute: "á",
  agrave: "à",
  acirc: "â",
  auml: "ä",
  iacute: "í",
  icirc: "î",
  iuml: "ï",
  oacute: "ó",
  ocirc: "ô",
  ouml: "ö",
  uacute: "ú",
  ucirc: "û",
  uuml: "ü",
  ccedil: "ç",
  ntilde: "ñ",
  pound: "£",
  euro: "€",
  yen: "¥",
  cent: "¢",
  copy: "©",
  reg: "®",
  deg: "°",
  times: "×",
  divide: "÷",
};

const MOCK_BLOCK_TAG_REGEX =
  /<\/?(?:address|article|aside|blockquote|br|caption|dd|div|dl|dt|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;

function decodeMockHtmlEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (full, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return full;
        }
      }
      return full;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return full;
        }
      }
      return full;
    }
    const mapped = MOCK_NAMED_ENTITIES[entity.toLowerCase()];
    return mapped !== undefined ? mapped : full;
  });
}

function normalizeMockVocabTypography(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
    .replace(/[’‘`ʼʹ]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function extractMockVisiblePassageText(html: string): string {
  if (!html || typeof html !== "string") return "";
  const withoutHidden = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const withBlockSpaces = withoutHidden.replace(MOCK_BLOCK_TAG_REGEX, " ");
  const withoutInlineTags = withBlockSpaces.replace(
    /<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/g,
    "",
  );
  return normalizeMockVocabTypography(decodeMockHtmlEntities(withoutInlineTags));
}

function mockPassageContainsWholeWordOrPhrase(
  normalizedPassage: string,
  normalizedTarget: string,
): boolean {
  if (!normalizedPassage || !normalizedTarget) return false;
  const escaped = normalizedTarget.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const boundaryPattern = new RegExp(
    `(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`,
    "u",
  );
  return boundaryPattern.test(normalizedPassage);
}

const WHITELISTED_NOTEBOOK_PATCH_KEYS = new Set([
  "partOfSpeech",
  "ipa",
  "meaningVi",
  "contextSentence",
  "personalNote",
  "paraphraseNote",
  "status",
]);

function resolveAndValidateMockStudentPassageSource(
  state: ExamV2MockState,
  ctx: ExamV2DispatchContext,
  cleanPassageId: string,
  providedTestId?: string,
): {
  testId: string;
  testTitle: string;
  passageTitle: string;
  plainPassage: string;
} {
  let resolvedTestId: string | undefined;
  let resolvedTestTitle = "";
  let resolvedPassageTitle = "";
  let resolvedSkill = "";
  let resolvedPartType = "PASSAGE";
  let resolvedStatus = "";
  let rawContentHtml = "";
  let found = false;

  for (const t of state.tests) {
    const p = t.parts.find((pt) => pt.id === cleanPassageId);
    if (p) {
      found = true;
      resolvedTestId = t.id;
      resolvedTestTitle = t.title;
      resolvedPassageTitle = p.passageTitle ?? p.title;
      resolvedSkill = t.skill;
      resolvedPartType = p.partType ?? "PASSAGE";
      resolvedStatus = t.status;
      rawContentHtml =
        p.passageHtml ||
        (p.paragraphs ? p.paragraphs.map((pr) => `<p>${pr.text}</p>`).join("") : "");
      break;
    }
  }

  if (!found && ctx.legacyExercises) {
    const legacy = ctx.legacyExercises.find((ex) => ex.id === cleanPassageId);
    if (legacy) {
      found = true;
      resolvedTestId = legacy.id;
      resolvedTestTitle = legacy.title;
      resolvedPassageTitle = legacy.title;
      resolvedSkill = legacy.type.toUpperCase();
      resolvedPartType = legacy.type === "reading" ? "PASSAGE" : "SECTION";
      resolvedStatus = (legacy.status || "published").toUpperCase();
      rawContentHtml = legacy.passageHtml ?? "";
    }
  }

  if (!found || !resolvedTestId) {
    mockNotFound("Không tìm thấy bài đọc nguồn (passageId không tồn tại).");
  }

  if (resolvedSkill !== "READING" || resolvedPartType !== "PASSAGE") {
    throw new ApiError({
      statusCode: 400,
      code: "INVALID_READING_SOURCE",
      message: "Nguồn từ vựng không phải bài đọc Reading hợp lệ.",
    });
  }

  if (
    providedTestId !== undefined &&
    providedTestId !== null &&
    String(providedTestId).trim() !== "" &&
    String(providedTestId).trim() !== resolvedTestId
  ) {
    throw new ApiError({
      statusCode: 400,
      code: "INVALID_TEST_ID",
      message: "testId không thuộc bài đọc Reading đã chọn.",
    });
  }

  if (resolvedStatus !== "PUBLISHED") {
    throw new ApiError({
      statusCode: 403,
      code: "TEST_NOT_PUBLISHED",
      message: "Bài đọc chưa được xuất bản.",
    });
  }

  if (ctx.assignments && ctx.studentAssignments) {
    const nowMs = Date.now();
    const matchingAssignments = ctx.assignments.filter(
      (a) =>
        (a.examTestId === resolvedTestId || a.exerciseId === resolvedTestId) &&
        String(a.status || "").toLowerCase() !== "draft",
    );
    if (matchingAssignments.length > 0) {
      const asgMap = new Map(matchingAssignments.map((a) => [a.id, a]));
      const studentRows = ctx.studentAssignments.filter(
        (sa) =>
          sa.studentId === ctx.currentUser.id &&
          sa.status !== "excused" &&
          asgMap.has(sa.assignmentId),
      );
      for (const sa of studentRows) {
        const a = asgMap.get(sa.assignmentId);
        if (!a) continue;
        if (a.openAt && Date.parse(a.openAt) > nowMs) {
          throw new ApiError({
            statusCode: 403,
            code: "EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT",
            message: "Từ vựng bài đọc bị khóa cho đến khi bài tập mở.",
          });
        }
        const isStrict = Boolean(a.strictExamMode ?? sa.strictExamMode);
        const threshold = a.passThreshold ?? 70;
        const passed = Boolean(
          sa.passed ||
            sa.status === "passed" ||
            (typeof sa.bestScore === "number" && sa.bestScore >= threshold),
        );
        if (isStrict && !passed) {
          throw new ApiError({
            statusCode: 403,
            code: "EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT",
            message: "Từ vựng bài đọc bị khóa trong chế độ thi nghiêm ngặt cho đến khi đạt yêu cầu.",
          });
        }
      }
    }
  }

  const plainPassage = extractMockVisiblePassageText(rawContentHtml);
  if (!plainPassage) {
    throw new ApiError({
      statusCode: 400,
      code: "EMPTY_PASSAGE_CONTENT",
      message: "Bài đọc không có nội dung văn bản hợp lệ để đối chiếu từ vựng.",
    });
  }

  return {
    testId: resolvedTestId,
    testTitle: resolvedTestTitle,
    passageTitle: resolvedPassageTitle,
    plainPassage,
  };
}

function assertStudentCanAccessMockExam(
  state: ExamV2MockState,
  test: ExamTestDetailAuthoring,
  ctx: ExamV2DispatchContext,
): void {
  if (test.purpose !== "MOCK_EXAM") {
    return;
  }
  const isTeacherOrAdmin = Boolean(
    ctx.currentUser.roles?.some((r) => r === "teacher" || r === "admin"),
  );
  if (isTeacherOrAdmin) {
    return;
  }
  const hasActiveAttempt = Object.values(state.attempts).some(
    (a) =>
      a.studentId === ctx.currentUser.id &&
      a.testId === test.id &&
      a.status === "IN_PROGRESS",
  );
  if (hasActiveAttempt) {
    return;
  }
  const nowMs = Date.now();
  const hasEligibleAssignment = (ctx.studentAssignments ?? []).some((sa) => {
    if (sa.studentId !== ctx.currentUser.id || sa.status === "excused") return false;
    const asg = (ctx.assignments ?? []).find((a) => a.id === sa.assignmentId);
    if (!asg) return false;
    const matchesTest = asg.examTestId === test.id || asg.exerciseId === test.id;
    const isOpen = ["active", "published", "available", "scheduled"].includes(
      String(asg.status || "").toLowerCase(),
    );
    const isOpened = !asg.openAt || nowMs >= Date.parse(asg.openAt);
    return matchesTest && isOpen && isOpened;
  });
  if (hasEligibleAssignment) {
    return;
  }
  throw new ApiError({
    statusCode: 403,
    code: "MOCK_EXAM_REQUIRES_ASSIGNMENT",
    message: "Đề thi thử (MOCK_EXAM) chỉ có thể xem khi được giáo viên giao bài.",
  });
}

export function dispatchExamV2MockRequest<T>(
  state: ExamV2MockState,
  ctx: ExamV2DispatchContext,
): { handled: boolean; data?: T } {
  const { method, pathname, sp, body, currentUser } = ctx;

  // -------------------------------------------------------------------------
  // Student Exam Tests Catalog & Detail
  // -------------------------------------------------------------------------
  if (method === "GET" && pathname === "/exam-tests") {
    const skill = sp.get("skill") as ExamSkill | null;
    const mode = sp.get("mode") as ExamMode | null;
    const purpose = sp.get("purpose");
    const difficulty = sp.get("difficulty");
    const search = sp.get("search")?.trim().toLowerCase();

    let items = state.tests.filter(
      (t) => t.status === "PUBLISHED" && t.purpose !== "MOCK_EXAM",
    );
    if (purpose && purpose !== "MOCK_EXAM") {
      items = items.filter((t) => (t.purpose ?? "PRACTICE") === purpose);
    }
    if (skill) items = items.filter((t) => t.skill === skill);
    if (mode) {
      items = items.filter((t) => {
        const modes =
          Array.isArray(t.allowedModes) && t.allowedModes.length > 0
            ? t.allowedModes
            : ["PART", "FULL"];
        return modes.includes(mode);
      });
    }
    if (difficulty) {
      items = items.filter((t) => (t.difficulty || "TARGET_65") === difficulty);
    }
    if (search) {
      items = items.filter(
        (t) =>
          t.title.toLowerCase().includes(search) ||
          (t.subtitle?.toLowerCase().includes(search) ?? false) ||
          (t.instructions?.toLowerCase().includes(search) ?? false) ||
          (t.tags || []).some((tag) => tag.toLowerCase().includes(search)),
      );
    }
    return { handled: true, data: paginate(items.map(summarizeTest), sp) as T };
  }

  const testPartMatch = /^\/exam-tests\/([^/]+)\/parts\/([^/]+)$/.exec(pathname);
  if (method === "GET" && testPartMatch) {
    const test = state.tests.find(
      (t) => t.id === testPartMatch[1] && t.status === "PUBLISHED",
    );
    if (!test) mockNotFound("Không tìm thấy đề thi đã xuất bản.");
    assertStudentCanAccessMockExam(state, test, ctx);
    const part = test.parts.find((p) => p.id === testPartMatch[2]);
    if (!part) mockNotFound("Không tìm thấy phần thi.");
    return { handled: true, data: stripPartForStudent(part) as T };
  }

  const testDetailMatch = /^\/exam-tests\/([^/]+)$/.exec(pathname);
  if (method === "GET" && testDetailMatch) {
    const test = state.tests.find(
      (t) => t.id === testDetailMatch[1] && t.status === "PUBLISHED",
    );
    if (!test) mockNotFound("Không tìm thấy đề thi.");
    assertStudentCanAccessMockExam(state, test, ctx);
    const active = Object.values(state.attempts).find(
      (a) =>
        a.studentId === currentUser.id &&
        a.testId === test.id &&
        a.status === "IN_PROGRESS" &&
        (!a.expiresAt || Date.parse(a.expiresAt) > Date.now()),
    );
    const detail: ExamTestDetailStudent = {
      ...summarizeTest(test),
      instructions: test.instructions,
      parts: test.parts.map(stripPartForStudent),
      activeAttempt: active
        ? {
            attemptId: active.attemptId,
            mode: active.mode,
            partId: active.partId,
            startedAt: active.startedAt,
            expiresAt: active.expiresAt,
            answeredCount: Object.keys(active.answers).length,
            totalQuestions: active.partsAuthoring.reduce((s, p) => s + p.questionCount, 0),
          }
        : null,
    };
    return { handled: true, data: detail as T };
  }

  // -------------------------------------------------------------------------
  // Student Exam Attempts Lifecycle
  // -------------------------------------------------------------------------
  if (method === "GET" && pathname === "/exam-attempts") {
    const testId = sp.get("testId");
    const status = sp.get("status");
    const list: ExamAttemptSummaryItem[] = Object.values(state.attempts)
      .filter((a) => a.studentId === currentUser.id)
      .filter((a) => (testId ? a.testId === testId : true))
      .filter((a) => (status ? a.status === status : true))
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .map((a) => ({
        attemptId: a.attemptId,
        testId: a.testId,
        testTitle: a.testTitle,
        skill: a.skill,
        mode: a.mode,
        partId: a.partId,
        partTitle: a.partId
          ? (a.partsAuthoring.find((p) => p.id === a.partId)?.title ?? null)
          : null,
        mockExamSessionId: a.mockExamSessionId ?? null,
        status: a.status,
        scorePercent: a.result?.scorePercent ?? null,
        passed: a.result?.passed ?? null,
        startedAt: a.startedAt,
        expiresAt: a.expiresAt,
        submittedAt: a.submittedAt,
      }));
    return { handled: true, data: paginate(list, sp) as T };
  }

  if (method === "POST" && pathname === "/exam-attempts") {
    const req = body as StartExamAttemptRequest;
    const test = state.tests.find((t) => t.id === req.testId && t.status === "PUBLISHED");
    if (!test) mockNotFound("Không tìm thấy đề thi đã xuất bản.");
    const isTeacherOrAdmin = Boolean(
      currentUser.roles?.some((r) => r === "teacher" || r === "admin"),
    );
    if (!req.studentAssignmentId && test.purpose === "MOCK_EXAM" && !isTeacherOrAdmin) {
      throw new ApiError({
        statusCode: 403,
        code: "MOCK_EXAM_REQUIRES_ASSIGNMENT",
        message: "Đề thi thử (MOCK_EXAM) chỉ có thể làm khi được giáo viên giao bài.",
      });
    }
    if (!test.allowedModes.includes(req.mode)) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_EXAM_SCOPE",
        message: "Đề thi này không hỗ trợ chế độ thi bạn vừa chọn.",
      });
    }

    let selectedParts = test.parts;
    if (req.mode === "PART") {
      const targetPart = test.parts.find((p) => p.id === req.partId);
      if (!targetPart) {
        throw new ApiError({
          statusCode: 400,
          code: "INVALID_EXAM_SCOPE",
          message: "Chế độ PART yêu cầu chọn đúng một Passage hoặc Section.",
        });
      }
      selectedParts = [targetPart];
    }

    // Reuse existing in-progress attempt with matching scope if still valid
    const existing = Object.values(state.attempts).find(
      (a) =>
        a.studentId === currentUser.id &&
        a.testId === test.id &&
        a.mode === req.mode &&
        (a.partId ?? null) === (req.partId ?? null) &&
        a.status === "IN_PROGRESS" &&
        (!a.expiresAt || Date.parse(a.expiresAt) > Date.now()),
    );
    if (existing) {
      return { handled: true, data: toAttemptDetail(existing) as T };
    }

    const linkedSa = req.studentAssignmentId
      ? ctx.studentAssignments?.find((sa) => sa.studentAssignmentId === req.studentAssignmentId)
      : undefined;
    const isStrictHomework = req.studentAssignmentId
      ? Boolean(ctx.strictExamModeByStudentAssignmentId?.[req.studentAssignmentId])
      : false;
    const nowMs = Date.now();
    const isLateAttempt = Boolean(
      linkedSa &&
        (linkedSa.status === "overdue" ||
          (linkedSa.effectiveDueAt && nowMs >= Date.parse(linkedSa.effectiveDueAt))),
    );
    const priorSubmitted = Object.values(state.attempts)
      .filter(
        (a) =>
          a.studentId === currentUser.id &&
          (a.status === "SUBMITTED" || a.status === "AUTO_SUBMITTED" || a.status === "EXPIRED") &&
          (req.studentAssignmentId
            ? a.studentAssignmentId === req.studentAssignmentId
            : !a.studentAssignmentId &&
              a.testId === test.id &&
              a.mode === req.mode &&
              (a.partId ?? null) === (req.partId ?? null)),
      )
      .sort(
        (a, b) =>
          Date.parse(b.submittedAt ?? b.startedAt) -
          Date.parse(a.submittedAt ?? a.startedAt),
      );
    const attemptOrdinal = priorSubmitted.length + 1;

    const lockedCorrectQuestionIds: string[] = [];
    const initialAnswers: Record<string, ExamAnswerValue> = {};
    let retryFromAttemptId: string | null = null;
    const listeningRetry = test.skill === "LISTENING" && priorSubmitted.length > 0 &&
      (priorSubmitted[0]?.exerciseVersion ?? test.version) === test.version;
    if (req.retryWrongOnly || listeningRetry) {
      const latestPrior = priorSubmitted[0];
      if (
        latestPrior &&
        latestPrior.result?.passed === false &&
        (latestPrior.exerciseVersion ?? test.version) === test.version
      ) {
        for (const p of selectedParts) {
          for (const g of p.questionGroups) {
            for (const q of g.questions) {
              const priorVal = latestPrior.answers[q.id];
              if (gradeQuestion(q, priorVal)) {
                lockedCorrectQuestionIds.push(q.id);
                initialAnswers[q.id] = Array.isArray(priorVal) ? [...priorVal] : priorVal!;
              }
            }
          }
        }
        if (lockedCorrectQuestionIds.length > 0) {
          retryFromAttemptId = latestPrior.attemptId;
        }
      }
    }

    const allowUntimed = Boolean(req.untimed && (!req.studentAssignmentId || (test.skill !== "LISTENING" && !isStrictHomework)));
    const durationSeconds = listeningRetry && !allowUntimed ? (test.retryDurationSeconds ?? 0) : allowUntimed
      ? 0
      : req.mode === "PART"
        ? (selectedParts[0]?.durationSeconds ?? Math.round(test.totalDurationSeconds / Math.max(1, test.parts.length)))
        : test.totalDurationSeconds;
    const deadline = test.skill === "LISTENING" && !isLateAttempt && linkedSa?.effectiveDueAt
      ? Date.parse(linkedSa.effectiveDueAt) : Infinity;
    const expiry = Math.min(deadline, durationSeconds > 0 ? nowMs + durationSeconds * 1000 : Infinity);
    const attemptId = `att-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
    const attempt: StoredMockExamAttempt = {
      attemptId,
      studentId: currentUser.id,
      testId: test.id,
      testTitle: test.title,
      skill: test.skill,
      mode: req.mode,
      status: "IN_PROGRESS",
      partId: req.mode === "PART" ? (req.partId ?? null) : null,
      studentAssignmentId: req.studentAssignmentId ?? null,
      strictExamMode: isStrictHomework,
      revision: 1,
      startedAt: new Date(nowMs).toISOString(),
      expiresAt: Number.isFinite(expiry) ? new Date(expiry).toISOString() : null,
      durationSeconds,
      partsAuthoring: selectedParts,
      answers: initialAnswers,
      flaggedQuestionIds: [],
      lockedCorrectQuestionIds,
      retryFromAttemptId,
      attemptOrdinal,
      isLateAttempt,
      exerciseVersion: test.version,
      submittedAt: null,
      submitIdempotencyKeys: {},
    };
    state.attempts[attemptId] = attempt;
    return { handled: true, data: toAttemptDetail(attempt) as T };
  }

  const attemptSubMatch = /^\/exam-attempts\/([^/]+)\/(answers|submit|expire|result|review)$/.exec(
    pathname,
  );
  if (attemptSubMatch) {
    const attemptId = attemptSubMatch[1]!;
    const subRoute = attemptSubMatch[2]!;
    const attempt = state.attempts[attemptId];
    if (!attempt) mockNotFound("Không tìm thấy lượt làm bài.");

    if (attempt.status === "IN_PROGRESS" && attempt.expiresAt && Date.parse(attempt.expiresAt) <= Date.now()) {
      finalizeMockAttemptSubmission(state, attempt, "EXPIRED", ctx);
    }

    if (subRoute === "answers" && method === "PUT") {
      if (attempt.status === "EXPIRED") {
        throw new ApiError({
          statusCode: 409,
          code: "ATTEMPT_EXPIRED",
          message: "Thời gian làm bài đã hết, không thể lưu thêm đáp án.",
        });
      }
      if (attempt.status !== "IN_PROGRESS") {
        throw new ApiError({
          statusCode: 409,
          code: "ATTEMPT_ALREADY_SUBMITTED",
          message: "Bài làm đã được nộp trước đó.",
        });
      }
      const req = body as SaveExamAnswersRequest;
      if (req.baseRevision !== attempt.revision) {
        throw new ApiError({
          statusCode: 409,
          code: "ANSWERS_REVISION_CONFLICT",
          message: "Dữ liệu làm bài đã thay đổi từ một phiên mới hơn.",
        });
      }
      const lockedSet = new Set(attempt.lockedCorrectQuestionIds ?? []);
      const filteredAnswers: Record<string, ExamAnswerValue> = {};
      for (const [k, v] of Object.entries(req.answers ?? {})) {
        if (!lockedSet.has(k)) {
          filteredAnswers[k] = v;
        }
      }
      attempt.answers = { ...attempt.answers, ...filteredAnswers };
      if (req.flaggedQuestionIds) {
        attempt.flaggedQuestionIds = [...req.flaggedQuestionIds];
      }
      attempt.revision += 1;
      const nowMs = Date.now();
      const resp: SaveExamAnswersResponse = {
        attemptId: attempt.attemptId,
        revision: attempt.revision,
        answeredCount: Object.values(attempt.answers).filter((v) =>
          Array.isArray(v) ? v.length > 0 : String(v ?? "").trim().length > 0,
        ).length,
        savedAt: new Date(nowMs).toISOString(),
        serverTime: new Date(nowMs).toISOString(),
        remainingSeconds: attempt.expiresAt
          ? Math.max(0, Math.floor((Date.parse(attempt.expiresAt) - nowMs) / 1000))
          : 0,
      };
      return { handled: true, data: resp as T };
    }

    if (subRoute === "expire" && method === "POST") {
      if (!attempt.result) {
        throw new ApiError({ statusCode: 409, code: "ATTEMPT_STILL_ACTIVE", message: "Bài làm vẫn còn thời gian." });
      }
      return { handled: true, data: attempt.result as T };
    }

    if (subRoute === "submit" && method === "POST") {
      const idemKey = ctx.headers?.["Idempotency-Key"] ?? ctx.headers?.["idempotency-key"];
      if (idemKey && attempt.submitIdempotencyKeys[idemKey]) {
        return { handled: true, data: attempt.submitIdempotencyKeys[idemKey] as T };
      }
      if (attempt.status === "SUBMITTED" && attempt.result) {
        return { handled: true, data: attempt.result as T };
      }
      const req = (body ?? {}) as SubmitExamAttemptRequest;
      if (req.answers) {
        const lockedSet = new Set(attempt.lockedCorrectQuestionIds ?? []);
        const filteredAnswers: Record<string, ExamAnswerValue> = {};
        for (const [k, v] of Object.entries(req.answers)) {
          if (!lockedSet.has(k)) {
            filteredAnswers[k] = v;
          }
        }
        attempt.answers = { ...attempt.answers, ...filteredAnswers };
      }
      if (req.flaggedQuestionIds) {
        attempt.flaggedQuestionIds = [...req.flaggedQuestionIds];
      }
      const nextStatus = attempt.expiresAt && Date.parse(attempt.expiresAt) <= Date.now() ? "EXPIRED" : "SUBMITTED";
      const result = finalizeMockAttemptSubmission(state, attempt, nextStatus, ctx);
      if (idemKey) {
        attempt.submitIdempotencyKeys[idemKey] = result;
      }
      return { handled: true, data: result as T };
    }

    const applyMockExamUnlockFence = (targetAttempt: StoredMockExamAttempt) => {
      const linkedMock = targetAttempt.mockExamSessionId
        ? ctx?.mockExamSessions?.find((s) => s.id === targetAttempt.mockExamSessionId)
        : undefined;
      if (!targetAttempt.result || !linkedMock) {
        return;
      }
      const isTeacherOrAdmin = Boolean(
        currentUser.roles?.some((r) => r === "teacher" || r === "admin"),
      );
      const locked =
        !isTeacherOrAdmin &&
        Boolean(linkedMock.answersUnlockAt) &&
        Date.now() < Date.parse(linkedMock.answersUnlockAt!);
      targetAttempt.result = {
        ...targetAttempt.result,
        mockExamSessionId: linkedMock.id,
        mockAnswersUnlockAt: linkedMock.answersUnlockAt,
        answerReviewAvailable: !locked,
        canViewAnswers: !locked,
        translationEligible:
          targetAttempt.skill === "READING" &&
          Boolean(targetAttempt.result.passed) &&
          !locked,
        answerReviewLockedReason: locked
          ? `Đáp án và giải thích của kỳ thi thử sẽ mở khóa vào lúc ${linkedMock.answersUnlockAt}.`
          : null,
      };
    };

    if (subRoute === "result" && method === "GET") {
      if (!attempt.result) {
        finalizeMockAttemptSubmission(
          state,
          attempt,
          attempt.status === "EXPIRED" ? "EXPIRED" : "SUBMITTED",
          ctx,
        );
      }
      applyMockExamUnlockFence(attempt);
      return { handled: true, data: attempt.result as T };
    }

    if (subRoute === "review" && method === "GET") {
      if (!attempt.result) mockNotFound("Chưa có kết quả cho lượt làm bài này.");
      applyMockExamUnlockFence(attempt);
      const isTeacherOrAdmin = Boolean(
        currentUser.roles?.some((r) => r === "teacher" || r === "admin"),
      );
      if (!isTeacherOrAdmin && !attempt.result.answerReviewAvailable) {
        throw new ApiError({
          statusCode: 403,
          code: "ANSWER_LOCKED",
          message:
            attempt.result.answerReviewLockedReason ??
            "Bạn cần đạt điểm chuẩn của bài thi để mở khóa đáp án chi tiết và transcript.",
        });
      }
      const test = state.tests.find((t) => t.id === attempt.testId);
      return {
        handled: true,
        data: {
          attemptId: attempt.attemptId,
          testId: attempt.testId,
          testTitle: attempt.testTitle,
          skill: attempt.skill,
          answerReviewAvailable: true,
          items: attempt.reviewItems ?? [],
          parts: test
            ? test.parts.map((p) => ({
                id: p.id,
                partNumber: p.partNumber,
                title: p.title,
                passageTitle: p.passageTitle ?? p.title,
                passageHtml: p.passageHtml ?? "",
                transcript: p.transcript,
                audioAsset: p.audioAsset,
              }))
            : [],
        } as T,
      };
    }
  }

  const attemptDetailMatch = /^\/exam-attempts\/([^/]+)$/.exec(pathname);
  if (method === "GET" && attemptDetailMatch) {
    const attempt = state.attempts[attemptDetailMatch[1]!];
    if (!attempt) mockNotFound("Không tìm thấy lượt làm bài.");
    if (attempt.status === "IN_PROGRESS" && attempt.expiresAt && Date.parse(attempt.expiresAt) <= Date.now()) {
      finalizeMockAttemptSubmission(state, attempt, "EXPIRED", ctx);
    }
    return { handled: true, data: toAttemptDetail(attempt) as T };
  }

  // -------------------------------------------------------------------------
  // Student & Teacher Reading Translations (Passage-Scoped V2)
  // -------------------------------------------------------------------------
  const hasActiveMockRetranslationGoal = (targetTestId: string, targetPassageId: string): boolean => {
    const goals = ctx.dailyGoals ?? [];
    const enrolled = ctx.enrolledCourseIds;
    if (!enrolled || enrolled.length === 0) return false;
    return goals.some((g) => {
      if (g.type !== "RETRANSLATION" || g.status !== "ACTIVE") return false;
      if (!enrolled.includes(g.courseId)) return false;
      if (g.examTestId !== targetTestId) return false;
      return !g.passageId || g.passageId === targetPassageId;
    });
  };

  if (method === "GET" && pathname === "/reading-translations/eligibility") {
    const testId = sp.get("testId") ?? "";
    const test = state.tests.find((t) => t.id === testId && t.skill === "READING");
    if (!test) mockNotFound("Không tìm thấy đề Reading tương ứng.");

    const unlockedMap = state.unlockedPassagesByStudent[currentUser.id] ?? {};
    const fullTestPassed = Object.values(state.attempts).some(
      (a) =>
        a.studentId === currentUser.id &&
        a.testId === test.id &&
        a.mode === "FULL" &&
        a.result?.passed === true,
    );

    const passages: ReadingTranslationPassageEligibility[] = test.parts.map((p) => {
      const unlockedAttemptId = unlockedMap[p.id] ?? null;
      const isRetranslationGoal = hasActiveMockRetranslationGoal(test.id, p.id);
      const eligible = Boolean(unlockedAttemptId) || fullTestPassed || isRetranslationGoal;
      const existing = state.passageTranslations[`${currentUser.id}::${p.id}`];
      const status = !eligible
        ? "LOCKED"
        : existing
          ? existing.status
          : "UNLOCKED";
      return {
        passageId: p.id,
        partNumber: p.partNumber,
        passageTitle: p.passageTitle ?? p.title,
        eligible,
        isRetranslationGoal,
        unlockedByAttemptId: unlockedAttemptId,
        unlockedAt: unlockedAttemptId ? "2026-11-10T10:15:00.000Z" : null,
        status,
        lockReason: eligible
          ? null
          : "Hãy hoàn thành tối thiểu 70% ở Passage này hoặc Full Test để mở khóa dịch.",
        updatedAt: existing?.updatedAt ?? null,
        submittedAt: existing?.submittedAt ?? null,
        reviewedAt: existing?.reviewedAt ?? null,
      };
    });

    const resp: ReadingTranslationEligibilityResponse = {
      testId: test.id,
      testTitle: test.title,
      passThresholdPercent: PASS_SCORE_THRESHOLD,
      fullTestPassed,
      passages,
    };
    return { handled: true, data: resp as T };
  }

  const passageTransActionMatch =
    /^\/reading-translations\/([^/]+)(?:\/(draft|submit))?$/.exec(pathname);
  if (passageTransActionMatch && pathname !== "/reading-translations/eligibility") {
    const passageId = passageTransActionMatch[1]!;
    const action = passageTransActionMatch[2];

    const ownerTest = state.tests.find(
      (t) => t.skill === "READING" && t.parts.some((p) => p.id === passageId),
    );
    const ownerPart = ownerTest?.parts.find((p) => p.id === passageId);
    if (!ownerTest || !ownerPart) mockNotFound("Không tìm thấy Passage Reading.");

    const unlockedMap = state.unlockedPassagesByStudent[currentUser.id] ?? {};
    const unlockedByAttemptId = unlockedMap[passageId] ?? null;
    const isRetranslationGoal = hasActiveMockRetranslationGoal(ownerTest.id, passageId);
    if (!unlockedByAttemptId && !isRetranslationGoal) {
      throw new ApiError({
        statusCode: 403,
        code: "TRANSLATION_LOCKED",
        message: "Passage này chưa được mở khóa dịch. Hãy đạt từ 70% trở lên trước khi dịch.",
      });
    }

    const key = `${currentUser.id}::${passageId}`;
    let record = state.passageTranslations[key];
    if (!record) {
      record = {
        translationId: `mtr-${Date.now()}`,
        studentId: currentUser.id,
        studentName: currentUser.fullName,
        studentEmail: currentUser.email,
        testId: ownerTest.id,
        testTitle: ownerTest.title,
        passageId: ownerPart.id,
        partNumber: ownerPart.partNumber,
        passageTitle: ownerPart.passageTitle ?? ownerPart.title,
        passageHtml: ownerPart.passageHtml ?? "",
        sampleTranslationHtml: ownerPart.sampleTranslationHtml ?? null,
        paragraphs: ownerPart.paragraphs,
        segments: buildClientTranslationSegments({
          passageHtml: ownerPart.passageHtml,
          paragraphs: ownerPart.paragraphs,
          sampleTranslationHtml: ownerPart.sampleTranslationHtml ?? null,
          translatedText: "",
          isCompleted: false,
        }),
        status: "DRAFT",
        revision: 1,
        textVi: "",
        teacherFeedback: null,
        reviewedBy: null,
        reviewedAt: null,
        updatedAt: new Date().toISOString(),
        submittedAt: null,
        unlockedByAttemptId,
        studentAssignmentId: null,
        assignmentTitle: null,
        courseTitle: null,
      };
      state.passageTranslations[key] = record;
    }

    const sampleSource = record.sampleTranslationHtml ?? ownerPart.sampleTranslationHtml ?? null;
    const isCompletedStatus = record.status === "SUBMITTED" || record.status === "REVIEWED";

    if (!action && method === "GET") {
      const segments = buildClientTranslationSegments({
        passageHtml: record.passageHtml,
        paragraphs: record.paragraphs,
        sampleTranslationHtml: sampleSource,
        translatedText: record.textVi,
        serverSegments: record.segments,
        isCompleted: isCompletedStatus,
      });
      const detail: ReadingTranslationDetail = {
        id: record.translationId,
        testId: record.testId,
        testTitle: record.testTitle,
        passageId: record.passageId,
        partNumber: record.partNumber,
        passageTitle: record.passageTitle,
        passageHtml: record.passageHtml,
        paragraphs: record.paragraphs,
        segments,
        unlocked: true,
        isRetranslationGoal,
        status: record.status,
        verdict: record.verdict,
        revision: record.revision,
        textVi: record.textVi,
        minTranslationWords: ownerPart.minTranslationWords ?? 30,
        sampleTranslationUnlocked:
          isCompletedStatus ||
          segments.some((s) => s.status === "SUBMITTED" || Boolean(s.submittedAt)),
        sampleTranslationHtml: isCompletedStatus ? sampleSource : null,
        teacherFeedback: record.teacherFeedback,
        reviewedBy: record.reviewedBy,
        reviewedAt: record.reviewedAt,
        updatedAt: record.updatedAt,
        submittedAt: record.submittedAt,
        studentAssignmentId: record.studentAssignmentId,
      };
      return { handled: true, data: detail as T };
    }

    if (action === "draft" && method === "PUT") {
      if (
        (record.status === "SUBMITTED" || record.status === "REVIEWED") &&
        record.verdict !== "NEEDS_REVISION"
      ) {
        throw new ApiError({
          statusCode: 409,
          code: "ATTEMPT_ALREADY_SUBMITTED",
          message: "Bản dịch đã được nộp và đang ở chế độ chỉ đọc.",
        });
      }
      const req = body as SaveReadingTranslationDraftRequest;
      const workingSegments = buildClientTranslationSegments({
        passageHtml: record.passageHtml,
        paragraphs: record.paragraphs,
        sampleTranslationHtml: null,
        translatedText: record.textVi,
        serverSegments: record.segments,
        isCompleted: false,
      });
      if (Array.isArray(req.segments) && req.segments.length > 0) {
        for (const inc of req.segments) {
          const hit = workingSegments.find((s) => s.key.toUpperCase() === inc.key.toUpperCase());
          if (hit && hit.status !== "SUBMITTED") {
            hit.translatedText = inc.translatedText;
          }
        }
        record.textVi = joinClientSegmentsText(workingSegments);
        record.segments = workingSegments;
      } else if (req.segmentKey) {
        const hit = workingSegments.find(
          (s) => s.key.toUpperCase() === req.segmentKey!.toUpperCase(),
        );
        if (hit && hit.status === "SUBMITTED") {
          throw new ApiError({
            statusCode: 409,
            code: "SEGMENT_ALREADY_SUBMITTED",
            message: `Đoạn ${hit.key} đã được nộp và không thể chỉnh sửa.`,
          });
        }
        if (hit && req.textVi !== undefined) hit.translatedText = req.textVi;
        record.textVi = joinClientSegmentsText(workingSegments);
        record.segments = workingSegments;
      } else {
        record.textVi = req.textVi ?? record.textVi;
      }
      record.revision = (req.revision ?? record.revision) + 1;
      record.status = "DRAFT";
      record.updatedAt = new Date().toISOString();
      const responseSegments = buildClientTranslationSegments({
        passageHtml: record.passageHtml,
        paragraphs: record.paragraphs,
        sampleTranslationHtml: sampleSource,
        translatedText: record.textVi,
        serverSegments: record.segments,
        isCompleted: false,
      });
      return {
        handled: true,
        data: {
          id: record.translationId,
          testId: record.testId,
          testTitle: record.testTitle,
          passageId: record.passageId,
          partNumber: record.partNumber,
          passageTitle: record.passageTitle,
          passageHtml: record.passageHtml,
          paragraphs: record.paragraphs,
          segments: responseSegments,
          unlocked: true,
          isRetranslationGoal,
          status: record.status,
          verdict: record.verdict,
          revision: record.revision,
          textVi: record.textVi,
          minTranslationWords: ownerPart.minTranslationWords ?? 30,
          sampleTranslationUnlocked: responseSegments.some(
            (s) => s.status === "SUBMITTED" || Boolean(s.submittedAt),
          ),
          sampleTranslationHtml: null,
          teacherFeedback: record.teacherFeedback,
          reviewedBy: record.reviewedBy,
          reviewedAt: record.reviewedAt,
          updatedAt: record.updatedAt,
          submittedAt: record.submittedAt,
        } as T,
      };
    }

    if (action === "submit" && method === "POST") {
      const req = body as SubmitReadingTranslationRequest;
      const nowIso = new Date().toISOString();
      const minWords = ownerPart.minTranslationWords ?? 30;
      const countMockWords = (val: string) => val.trim().split(/\s+/).filter(Boolean).length;
      const workingSegments = buildClientTranslationSegments({
        passageHtml: record.passageHtml,
        paragraphs: record.paragraphs,
        sampleTranslationHtml: null,
        translatedText: record.textVi,
        serverSegments: record.segments,
        isCompleted: false,
      });
      if (Array.isArray(req.segments) && req.segments.length > 0) {
        for (const inc of req.segments) {
          const hit = workingSegments.find((s) => s.key.toUpperCase() === inc.key.toUpperCase());
          if (hit && hit.status !== "SUBMITTED") {
            hit.translatedText = inc.translatedText;
          }
        }
      }
      if (req.segmentKey) {
        const hit = workingSegments.find(
          (s) => s.key.toUpperCase() === req.segmentKey!.toUpperCase(),
        );
        if (!hit) {
          throw new ApiError({
            statusCode: 400,
            code: "INVALID_SEGMENT_KEY",
            message: `Không tìm thấy đoạn văn "${req.segmentKey}" trong bài đọc.`,
          });
        }
        if (hit.status === "SUBMITTED") {
          throw new ApiError({
            statusCode: 409,
            code: "SEGMENT_ALREADY_SUBMITTED",
            message: `Đoạn ${hit.key} đã được nộp trước đó.`,
          });
        }
        if (req.textVi !== undefined) hit.translatedText = req.textVi;
        if (countMockWords(hit.translatedText) < 1) {
          throw new ApiError({
            statusCode: 400,
            code: "EMPTY_SEGMENT",
            message: `Bản dịch cho đoạn ${hit.key} không được để trống.`,
          });
        }
        const willBeAllDone = workingSegments.every(
          (s) => s.key === hit.key || s.status === "SUBMITTED",
        );
        const combined = joinClientSegmentsText(workingSegments);
        if (willBeAllDone && countMockWords(combined) < minWords) {
          throw new ApiError({
            statusCode: 400,
            code: "MIN_WORDS_NOT_MET",
            message: `Bài dịch cần tối thiểu ${minWords} từ trước khi hoàn thành đoạn cuối (hiện có ${countMockWords(combined)} từ).`,
          });
        }
        hit.status = "SUBMITTED";
        hit.submittedAt = nowIso;
        record.segments = workingSegments;
        record.textVi = combined;
        record.status = willBeAllDone ? "SUBMITTED" : "DRAFT";
        if (willBeAllDone) record.verdict = undefined;
      } else {
        const nextText =
          Array.isArray(req.segments) && req.segments.length > 0
            ? joinClientSegmentsText(workingSegments)
            : (req.textVi ?? record.textVi);
        record.textVi = nextText;
        record.segments = workingSegments.map((s) =>
          s.status === "SUBMITTED"
            ? s
            : {
                ...s,
                status: "SUBMITTED" as const,
                submittedAt: nowIso,
              },
        );
        record.status = "SUBMITTED";
        record.verdict = undefined;
      }
      record.revision += 1;
      record.submittedAt = nowIso;
      record.updatedAt = nowIso;
      const allCompleted = record.status === "SUBMITTED";
      const responseSegments = buildClientTranslationSegments({
        passageHtml: record.passageHtml,
        paragraphs: record.paragraphs,
        sampleTranslationHtml: sampleSource,
        translatedText: record.textVi,
        serverSegments: record.segments,
        isCompleted: allCompleted,
      });
      return {
        handled: true,
        data: {
          id: record.translationId,
          testId: record.testId,
          testTitle: record.testTitle,
          passageId: record.passageId,
          partNumber: record.partNumber,
          passageTitle: record.passageTitle,
          passageHtml: record.passageHtml,
          paragraphs: record.paragraphs,
          segments: responseSegments,
          unlocked: true,
          isRetranslationGoal,
          status: record.status,
          verdict: record.verdict,
          revision: record.revision,
          textVi: record.textVi,
          minTranslationWords: minWords,
          sampleTranslationUnlocked: responseSegments.some(
            (s) => s.status === "SUBMITTED" || Boolean(s.submittedAt),
          ),
          sampleTranslationHtml: allCompleted ? sampleSource : null,
          teacherFeedback: record.teacherFeedback,
          reviewedBy: record.reviewedBy,
          reviewedAt: record.reviewedAt,
          updatedAt: record.updatedAt,
          submittedAt: record.submittedAt,
        } as T,
      };
    }
  }

  if (method === "GET" && pathname === "/teacher/reading-translations") {
    const statusFilter = sp.get("status");
    const queueTab = sp.get("queueTab")?.trim().toLowerCase();
    const testIdFilter = sp.get("testId");
    let items: TeacherReadingTranslationItem[] = Object.values(state.passageTranslations).map(
      (r) => {
        const ownerTest = state.tests.find((t) => t.id === r.testId);
        const ownerPart = ownerTest?.parts.find((p) => p.id === r.passageId);
        const sampleSource = r.sampleTranslationHtml ?? ownerPart?.sampleTranslationHtml ?? null;
        const resolvedStatus: TeacherReadingTranslationItem["status"] =
          r.verdict === "NEEDS_REVISION" ? "NEEDS_REVISION" : r.status;
        return {
          translationId: r.translationId,
          studentId: r.studentId,
          studentName: r.studentName,
          studentEmail: r.studentEmail,
          testId: r.testId,
          testTitle: r.testTitle,
          passageId: r.passageId,
          partNumber: r.partNumber,
          passageTitle: r.passageTitle,
          passageHtml: r.passageHtml,
          sampleTranslationHtml: sampleSource,
          paragraphs: r.paragraphs,
          segments: buildClientTranslationSegments({
            passageHtml: r.passageHtml,
            paragraphs: r.paragraphs,
            sampleTranslationHtml: sampleSource,
            translatedText: r.textVi,
            serverSegments: r.segments,
            isCompleted: r.status === "SUBMITTED" || r.status === "REVIEWED",
            includeAllSamples: true,
          }),
          status: resolvedStatus,
          verdict: r.verdict,
          textVi: r.textVi,
          teacherFeedback: r.teacherFeedback,
          reviewedBy: r.reviewedBy,
          reviewedAt: r.reviewedAt,
          submittedAt: r.submittedAt,
          unlockedByAttemptId: r.unlockedByAttemptId,
          assignmentTitle: r.assignmentTitle,
          courseTitle: r.courseTitle,
        };
      },
    );
    if (queueTab === "pending") {
      items = items.filter((item) => item.status === "SUBMITTED");
    } else if (queueTab === "reviewed") {
      items = items.filter(
        (item) =>
          item.status !== "SUBMITTED" &&
          (item.status === "REVIEWED" ||
            item.status === "NEEDS_REVISION" ||
            Boolean(item.verdict) ||
            Boolean(item.reviewedAt)),
      );
    } else if (statusFilter) {
      items = items.filter((item) => item.status === statusFilter);
    }
    if (testIdFilter) {
      items = items.filter((item) => item.testId === testIdFilter);
    }
    return { handled: true, data: paginate(items, sp) as T };
  }

  const teacherTransReviewMatch = /^\/teacher\/reading-translations\/([^/]+)\/review$/.exec(
    pathname,
  );
  if ((method === "POST" || method === "PATCH") && teacherTransReviewMatch) {
    const translationId = teacherTransReviewMatch[1]!;
    const record = Object.values(state.passageTranslations).find(
      (r) => r.translationId === translationId,
    );
    if (!record) mockNotFound("Không tìm thấy bài dịch của học viên.");
    const req = body as ReviewReadingTranslationRequest;
    const isNeedsRevision =
      req.verdict === "NEEDS_REVISION" || req.decision === "NEEDS_REVISION";
    record.verdict = isNeedsRevision ? "NEEDS_REVISION" : "APPROVED";
    record.status = isNeedsRevision ? "DRAFT" : "REVIEWED";
    if (isNeedsRevision && Array.isArray(record.segments) && record.segments.length > 0) {
      record.segments = record.segments.map((seg) => ({
        ...seg,
        status: "DRAFT" as const,
      }));
    }
    record.teacherFeedback = req.feedback ?? "";
    record.reviewedBy = currentUser.fullName;
    record.reviewedAt = new Date().toISOString();
    return {
      handled: true,
      data: {
        translationId: record.translationId,
        studentId: record.studentId,
        studentName: record.studentName,
        studentEmail: record.studentEmail,
        testId: record.testId,
        testTitle: record.testTitle,
        passageId: record.passageId,
        partNumber: record.partNumber,
        passageTitle: record.passageTitle,
        passageHtml: record.passageHtml,
        paragraphs: record.paragraphs,
        status: record.status,
        verdict: record.verdict,
        textVi: record.textVi,
        teacherFeedback: record.teacherFeedback,
        reviewedBy: record.reviewedBy,
        reviewedAt: record.reviewedAt,
        submittedAt: record.submittedAt,
        unlockedByAttemptId: record.unlockedByAttemptId,
      } as T,
    };
  }

  // -------------------------------------------------------------------------
  // Teacher Question Bank & Builders (/teacher/exam-tests/*)
  // -------------------------------------------------------------------------
  if (method === "GET" && pathname === "/teacher/exam-tests") {
    const skill = sp.get("skill");
    const status = sp.get("status");
    const purpose = sp.get("purpose");
    const search = sp.get("search")?.trim().toLowerCase();
    let list = state.tests.map((t) => {
      const draft = state.drafts?.[t.id];
      return draft
        ? {
            ...t,
            ...draft,
            version: t.version,
            activeVersion: t.version,
            hasDraft: true,
            draftVersion: t.version + 1,
            editRevision: t.editRevision ?? 1,
          }
        : {
            ...t,
            activeVersion: t.version,
            hasDraft: false,
            draftVersion: null,
            editRevision: t.editRevision ?? 1,
          };
    });
    if (skill) list = list.filter((t) => t.skill === skill);
    if (status) list = list.filter((t) => t.status === status);
    if (purpose) list = list.filter((t) => (t.purpose ?? "PRACTICE") === purpose);
    if (search) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(search) ||
          (t.subtitle?.toLowerCase().includes(search) ?? false) ||
          t.tags.some((tag) => tag.toLowerCase().includes(search)),
      );
    }
    return { handled: true, data: paginate(list.map(summarizeTest), sp) as T };
  }

  if (method === "POST" && pathname === "/teacher/exam-tests") {
    const req = body as CreateTeacherExamTestRequest;
    const nowIso = new Date().toISOString();
    const created: ExamTestDetailAuthoring = {
      id: `exam-${req.skill.toLowerCase()}-${Date.now()}`,
      title: req.title,
      subtitle: req.subtitle,
      skill: req.skill,
      status: "DRAFT",
      purpose: req.purpose ?? "PRACTICE",
      forecastQuarter: req.forecastQuarter,
      forecastImageUrls: req.forecastImageUrls ?? [],
      version: 1,
      activeVersion: 1,
      hasDraft: false,
      draftVersion: null,
      editRevision: 1,
      partCount: 0,
      totalQuestions: 0,
      retryDurationSeconds: req.retryDurationSeconds,
      totalDurationSeconds: req.totalDurationSeconds ?? (req.skill === "READING" ? 3600 : 1800),
      difficulty: req.difficulty ?? "TARGET_65",
      tags: req.tags ?? [],
      allowedModes: req.allowedModes ?? ["PART", "FULL"],
      instructions: req.instructions,
      createdBy: { id: currentUser.id, fullName: currentUser.fullName },
      parts: [],
      updatedAt: nowIso,
    };
    state.tests.unshift(created);
    return { handled: true, data: created as T };
  }

  const teacherPartGroupMatch =
    /^\/teacher\/exam-tests\/([^/]+)\/parts\/([^/]+)\/question-groups$/.exec(pathname);
  if (method === "POST" && teacherPartGroupMatch) {
    const test = state.tests.find((t) => t.id === teacherPartGroupMatch[1]);
    if (!test) mockNotFound("Không tìm thấy đề thi.");
    if (test.status === "ARCHIVED") {
      throw new ApiError({
        statusCode: 400,
        code: "EXAM_ARCHIVED",
        message: "Đề thi đã lưu trữ không thể thêm nhóm câu hỏi.",
      });
    }
    const part = test.parts.find((p) => p.id === teacherPartGroupMatch[2]);
    if (!part) mockNotFound("Không tìm thấy phần thi.");
    const req = body as UpsertExamQuestionGroupInput;
    const groupId = req.id ?? `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const group: ExamQuestionGroupAuthoring = {
      id: groupId,
      partId: part.id,
      groupNumber: req.groupNumber,
      title: req.title,
      instructionHtml: req.instructionHtml,
      questionType: req.questionType,
      questionNumberStart: 1,
      questionNumberEnd: req.questions.length,
      sharedOptions: req.sharedOptions,
      summaryTemplateHtml: req.summaryTemplateHtml,
      diagramImageUrl: req.diagramImageUrl,
      maxWords: req.maxWords,
      maxSelections: req.maxSelections,
      questions: req.questions.map((q, idx) => ({
        ...q,
        id: q.id ?? `q-${Date.now()}-${idx}`,
        groupId,
      })),
    };
    part.questionGroups.push(group);
    recomputeTestMetrics(test);
    return { handled: true, data: group as T };
  }

  const teacherGroupEditMatch =
    /^\/teacher\/exam-tests\/([^/]+)\/question-groups\/([^/]+)$/.exec(pathname);
  if (teacherGroupEditMatch) {
    const test = state.tests.find((t) => t.id === teacherGroupEditMatch[1]);
    if (!test) mockNotFound("Không tìm thấy đề thi.");
    if (test.status === "ARCHIVED") {
      throw new ApiError({
        statusCode: 400,
        code: "EXAM_ARCHIVED",
        message: "Đề thi đã lưu trữ không thể sửa câu hỏi.",
      });
    }
    const groupId = teacherGroupEditMatch[2]!;
    for (const part of test.parts) {
      const idx = part.questionGroups.findIndex((g) => g.id === groupId);
      if (idx !== -1) {
        if (method === "DELETE") {
          part.questionGroups.splice(idx, 1);
          recomputeTestMetrics(test);
          return { handled: true, data: { ok: true } as T };
        }
        if (method === "PATCH") {
          const patch = body as Partial<UpsertExamQuestionGroupInput>;
          const current = part.questionGroups[idx]!;
          part.questionGroups[idx] = {
            ...current,
            ...patch,
            questions: patch.questions
              ? patch.questions.map((q, qIdx) => ({
                  ...q,
                  id: q.id ?? `q-${Date.now()}-${qIdx}`,
                  groupId: current.id,
                }))
              : current.questions,
          };
          recomputeTestMetrics(test);
          return { handled: true, data: part.questionGroups[idx] as T };
        }
      }
    }
    mockNotFound("Không tìm thấy nhóm câu hỏi.");
  }

  const teacherPartMatch = /^\/teacher\/exam-tests\/([^/]+)\/parts(?:\/([^/]+))?$/.exec(
    pathname,
  );
  if (teacherPartMatch) {
    const test = state.tests.find((t) => t.id === teacherPartMatch[1]);
    if (!test) mockNotFound("Không tìm thấy đề thi.");
    const partId = teacherPartMatch[2];
    if (!partId && method === "POST") {
      if (test.status === "ARCHIVED") {
        throw new ApiError({
          statusCode: 400,
          code: "EXAM_ARCHIVED",
          message: "Đề thi đã lưu trữ không thể thêm Passage/Section.",
        });
      }
      const req = body as UpsertExamPartInput;
      const newPartId =
        req.id ?? `part-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const groups: ExamQuestionGroupAuthoring[] = (req.questionGroups ?? []).map((g, gIdx) => {
        const gId = g.id ?? `grp-${Date.now()}-${gIdx}`;
        return {
          id: gId,
          partId: newPartId,
          groupNumber: g.groupNumber || gIdx + 1,
          title: g.title,
          instructionHtml: g.instructionHtml,
          questionType: g.questionType,
          questionNumberStart: 1,
          questionNumberEnd: g.questions.length,
          sharedOptions: g.sharedOptions,
          summaryTemplateHtml: g.summaryTemplateHtml,
          diagramImageUrl: g.diagramImageUrl,
          maxWords: g.maxWords,
          maxSelections: g.maxSelections,
          questions: g.questions.map((q, qIdx) => ({
            ...q,
            id: q.id ?? `q-${Date.now()}-${gIdx}-${qIdx}`,
            groupId: gId,
          })),
        };
      });
      const createdPart: ExamPartAuthoring = {
        id: newPartId,
        partNumber: req.partNumber || test.parts.length + 1,
        partType: req.partType,
        title: req.title,
        instructions: req.instructions,
        passageTitle: req.passageTitle,
        passageHtml: req.passageHtml,
        sampleTranslationHtml: req.sampleTranslationHtml,
        minTranslationWords: req.minTranslationWords,
        paragraphs: req.paragraphs,
        audioAsset: req.audioAsset,
        durationSeconds: req.durationSeconds,
        transcript: req.transcript,
        sourcePartId: req.sourcePartId,
        questionCount: 0,
        questionNumberRange: { start: 1, end: 1 },
        questionGroups: groups,
      };
      test.parts.push(createdPart);
      recomputeTestMetrics(test);
      return { handled: true, data: createdPart as T };
    }
    if (partId) {
      const partIdx = test.parts.findIndex((p) => p.id === partId);
      if (partIdx === -1) mockNotFound("Không tìm thấy Passage/Section.");
      if (test.status === "ARCHIVED") {
        throw new ApiError({
          statusCode: 400,
          code: "EXAM_ARCHIVED",
          message: "Đề thi đã lưu trữ không thể chỉnh sửa nội dung Passage/Section.",
        });
      }
      if (method === "DELETE") {
        test.parts.splice(partIdx, 1);
        recomputeTestMetrics(test);
        return { handled: true, data: { ok: true } as T };
      }
      if (method === "PATCH") {
        const patch = body as Partial<UpsertExamPartInput>;
        const current = test.parts[partIdx]!;
        test.parts[partIdx] = {
          ...current,
          partNumber: patch.partNumber ?? current.partNumber,
          partType: patch.partType ?? current.partType,
          title: patch.title ?? current.title,
          instructions: patch.instructions ?? current.instructions,
          passageTitle: patch.passageTitle ?? current.passageTitle,
          passageHtml: patch.passageHtml ?? current.passageHtml,
          sampleTranslationHtml: patch.sampleTranslationHtml ?? current.sampleTranslationHtml,
          minTranslationWords: patch.minTranslationWords ?? current.minTranslationWords,
          paragraphs: patch.paragraphs ?? current.paragraphs,
          audioAsset: patch.audioAsset ?? current.audioAsset,
          durationSeconds: patch.durationSeconds ?? current.durationSeconds,
          transcript: patch.transcript ?? current.transcript,
        };
        recomputeTestMetrics(test);
        return { handled: true, data: test.parts[partIdx] as T };
      }
    }
  }

  const teacherStructureMatch = /^\/teacher\/exam-tests\/([^/]+)\/structure$/.exec(pathname);
  if (teacherStructureMatch && method === "PUT") {
    const test = state.tests.find((t) => t.id === teacherStructureMatch[1]);
    if (!test) mockNotFound("Không tìm thấy đề thi trong ngân hàng đề.");
    if (test.status === "ARCHIVED") {
      throw new ApiError({
        statusCode: 400,
        code: "EXAM_ARCHIVED",
        message: "Đề thi đã lưu trữ không thể cập nhật cấu trúc.",
      });
    }

    interface IncomingMockQuestion {
      id?: string;
      questionNumber?: number;
      number?: number;
      prompt?: string;
      questionType?: ExamQuestionAuthoring["questionType"];
      type?: ExamQuestionAuthoring["questionType"];
      options?: ExamQuestionAuthoring["options"];
      maxSelections?: number;
      maxWords?: number;
      blankLabel?: string;
      correctAnswer?: ExamAnswerValue;
      acceptedAnswers?: string[];
      grading?: {
        acceptedKeys?: string[];
        caseSensitive?: boolean;
        maxWords?: number;
      };
      explanation?: string;
      caseSensitive?: boolean;
      referenceParagraph?: string;
    }

    interface IncomingMockGroup {
      id?: string;
      groupNumber?: number;
      order?: number;
      title?: string;
      instructionHtml?: string;
      instruction?: string;
      questionType?: ExamQuestionGroupAuthoring["questionType"];
      type?: ExamQuestionGroupAuthoring["questionType"];
      sharedOptions?: ExamQuestionGroupAuthoring["sharedOptions"];
      summaryTemplateHtml?: string;
      diagramImageUrl?: string;
      maxWords?: number;
      maxSelections?: number;
      questions?: IncomingMockQuestion[];
    }

    interface IncomingMockPart {
      id?: string;
      partNumber?: number;
      ordinal?: number;
      partType?: ExamPartAuthoring["partType"];
      type?: ExamPartAuthoring["partType"];
      title: string;
      instructions?: string;
      passageTitle?: string;
      passageHtml?: string;
      contentHtml?: string;
      sampleTranslationHtml?: string;
      minTranslationWords?: number;
      paragraphs?: ExamPartAuthoring["paragraphs"];
      audioAsset?: ExamPartAuthoring["audioAsset"];
      audioAssetId?: string;
      audioPlaybackUrl?: string;
      audioAllowPause?: boolean;
      audioAllowSeek?: boolean;
      audioMaxPlayCount?: number | null;
      durationSeconds?: number;
      transcript?: string;
      sourcePartId?: string;
      questionGroups?: IncomingMockGroup[];
    }

    const req = (body ?? {}) as { parts?: IncomingMockPart[] };
    const existingById = new Map(test.parts.map((p) => [p.id, p]));
    const nextParts: ExamPartAuthoring[] = (req.parts ?? []).map((rawPart, pIdx) => {
      const partId =
        rawPart.id ?? `part-${Date.now()}-${pIdx}-${Math.random().toString(36).slice(2, 5)}`;
      const prev = rawPart.id ? existingById.get(rawPart.id) : undefined;
      const groups: ExamQuestionGroupAuthoring[] = (rawPart.questionGroups ?? []).map(
        (g, gIdx) => {
          const prevGroup = prev?.questionGroups[gIdx];
          const gId = g.id ?? prevGroup?.id ?? `grp-${Date.now()}-${pIdx}-${gIdx}`;
          const gType = (g.questionType ?? g.type ?? "SHORT_ANSWER") as ExamQuestionGroupAuthoring["questionType"];
          const qs: ExamQuestionAuthoring[] = (g.questions ?? []).map((q, qIdx) => {
            const prevQuestion = prevGroup?.questions[qIdx];
            const qType = (q.questionType ?? q.type ?? gType) as ExamQuestionAuthoring["questionType"];
            const acceptedKeys = q.grading?.acceptedKeys;
            const resolvedCorrect: ExamAnswerValue | undefined =
              q.correctAnswer !== undefined
                ? q.correctAnswer
                : qType === "MULTIPLE_CHOICE_MULTIPLE"
                  ? (acceptedKeys ?? [])
                  : acceptedKeys?.[0];
            const resolvedAccepted = q.acceptedAnswers ?? acceptedKeys;
            return {
              id: q.id ?? prevQuestion?.id ?? `q-${Date.now()}-${pIdx}-${gIdx}-${qIdx}`,
              groupId: gId,
              questionNumber: q.questionNumber ?? q.number ?? qIdx + 1,
              prompt: q.prompt ?? "",
              questionType: qType,
              options: q.options,
              maxSelections: q.maxSelections,
              maxWords: q.maxWords ?? q.grading?.maxWords ?? g.maxWords,
              blankLabel: q.blankLabel,
              correctAnswer: resolvedCorrect,
              acceptedAnswers: resolvedAccepted,
              explanation: q.explanation,
              caseSensitive: q.caseSensitive ?? q.grading?.caseSensitive,
              referenceParagraph: q.referenceParagraph,
            };
          });
          return {
            id: gId,
            partId,
            groupNumber: g.groupNumber ?? g.order ?? gIdx + 1,
            title: g.title,
            instructionHtml: g.instructionHtml ?? g.instruction ?? "",
            questionType: gType,
            questionNumberStart: 1,
            questionNumberEnd: Math.max(1, qs.length),
            sharedOptions: g.sharedOptions,
            summaryTemplateHtml: g.summaryTemplateHtml,
            diagramImageUrl: g.diagramImageUrl,
            maxWords: g.maxWords,
            maxSelections: g.maxSelections,
            questions: qs,
          };
        },
      );

      const audioAsset =
        rawPart.audioAsset ??
        (rawPart.audioAssetId || rawPart.audioPlaybackUrl
          ? {
              assetId: rawPart.audioAssetId ?? "",
              playbackUrl: rawPart.audioPlaybackUrl,
              durationSeconds: rawPart.durationSeconds,
              allowPause: rawPart.audioAllowPause ?? true,
              allowSeek: rawPart.audioAllowSeek ?? true,
              maxPlayCount: rawPart.audioMaxPlayCount ?? null,
            }
          : undefined);

      return {
        id: partId,
        partNumber: rawPart.partNumber ?? rawPart.ordinal ?? pIdx + 1,
        partType: rawPart.partType ?? rawPart.type ?? prev?.partType ?? "PASSAGE",
        title: rawPart.title,
        instructions: rawPart.instructions ?? prev?.instructions,
        passageTitle: rawPart.passageTitle ?? prev?.passageTitle ?? rawPart.title,
        passageHtml: rawPart.passageHtml ?? rawPart.contentHtml ?? prev?.passageHtml,
        sampleTranslationHtml:
          rawPart.sampleTranslationHtml ?? prev?.sampleTranslationHtml,
        minTranslationWords:
          rawPart.minTranslationWords ?? prev?.minTranslationWords,
        paragraphs: rawPart.paragraphs ?? prev?.paragraphs,
        audioAsset,
        durationSeconds: rawPart.durationSeconds,
        transcript: rawPart.transcript,
        sourcePartId: rawPart.sourcePartId ?? prev?.sourcePartId,
        questionCount: 0,
        questionNumberRange: { start: 1, end: 1 },
        questionGroups: groups,
      };
    });

    if (test.status === "PUBLISHED") {
      const nowIso = new Date().toISOString();
      state.drafts ??= {};
      const draftWorking: ExamTestDetailAuthoring = {
        ...test,
        ...(state.drafts[test.id] ?? {}),
        parts: nextParts,
      };
      recomputeTestMetrics(draftWorking);
      const nextDraft = {
        ...(state.drafts[test.id] ?? {}),
        parts: draftWorking.parts,
        partCount: draftWorking.partCount,
        totalQuestions: draftWorking.totalQuestions,
        updatedAt: nowIso,
      };
      state.drafts[test.id] = nextDraft;
      test.editRevision = (test.editRevision ?? 1) + 1;
      return {
        handled: true,
        data: {
          ...test,
          ...nextDraft,
          version: test.version,
          activeVersion: test.version,
          hasDraft: true,
          draftVersion: test.version + 1,
          editRevision: test.editRevision,
        } as T,
      };
    }

    test.parts = nextParts;
    recomputeTestMetrics(test);
    return { handled: true, data: test as T };
  }

  const teacherActionMatch =
    /^\/teacher\/exam-tests\/([^/]+)(?:\/(validate|preview|publish|new-version|archive))?$/.exec(
      pathname,
    );
  if (teacherActionMatch) {
    const test = state.tests.find((t) => t.id === teacherActionMatch[1]);
    if (!test) mockNotFound("Không tìm thấy đề thi trong ngân hàng đề.");
    const action = teacherActionMatch[2];

    if (!action && method === "GET") {
      const draft = state.drafts?.[test.id];
      const working: ExamTestDetailAuthoring = draft
        ? {
            ...test,
            ...draft,
            version: test.version,
            activeVersion: test.version,
            hasDraft: true,
            draftVersion: test.version + 1,
            editRevision: test.editRevision ?? 1,
          }
        : {
            ...test,
            activeVersion: test.version,
            hasDraft: false,
            draftVersion: null,
            editRevision: test.editRevision ?? 1,
          };
      return { handled: true, data: working as T };
    }
    if (!action && method === "DELETE") {
      const idx = state.tests.findIndex((t) => t.id === teacherActionMatch[1]);
      if (idx !== -1) {
        state.tests.splice(idx, 1);
      }
      if (state.drafts) delete state.drafts[test.id];
      return { handled: true, data: { ok: true, message: "Đã xóa đề thi thành công" } as T };
    }
    if (!action && method === "PATCH") {
      if (test.status === "ARCHIVED") {
        throw new ApiError({
          statusCode: 400,
          code: "EXAM_ARCHIVED",
          message: "Đề thi đã lưu trữ không thể chỉnh sửa.",
        });
      }
      const patch = body as UpdateTeacherExamTestRequest;
      if (patch.publishedPartTimings && test.status === "PUBLISHED") {
        for (const target of [test, state.drafts?.[test.id]]) {
          if (!target) continue;
          target.totalDurationSeconds = patch.fullDurationSeconds ?? test.totalDurationSeconds;
          target.retryDurationSeconds = patch.retryDurationSeconds;
          for (const timing of patch.publishedPartTimings) {
            const part = target.parts?.find((p) => p.id === timing.id);
            if (part) part.durationSeconds = timing.durationSeconds;
          }
        }
        return { handled: true, data: test as T };
      }
      const nowIso = new Date().toISOString();
      if (test.status === "PUBLISHED") {
        state.drafts ??= {};
        const nextDraft = { ...(state.drafts[test.id] ?? {}), ...patch, updatedAt: nowIso };
        state.drafts[test.id] = nextDraft;
        test.editRevision = (test.editRevision ?? 1) + 1;
        const working: ExamTestDetailAuthoring = {
          ...test,
          ...nextDraft,
          version: test.version,
          activeVersion: test.version,
          hasDraft: true,
          draftVersion: test.version + 1,
          editRevision: test.editRevision,
        };
        return { handled: true, data: working as T };
      }
      Object.assign(test, patch, {
        updatedAt: nowIso,
        editRevision: (test.editRevision ?? 1) + 1,
      });
      return {
        handled: true,
        data: {
          ...test,
          activeVersion: test.version,
          hasDraft: false,
          draftVersion: null,
          editRevision: test.editRevision,
        } as T,
      };
    }
    if (action === "validate" && method === "POST") {
      const draft = state.drafts?.[test.id];
      const working: ExamTestDetailAuthoring = draft ? { ...test, ...draft } : test;
      return { handled: true, data: validateAuthoringTest(working) as T };
    }
    if (action === "preview" && method === "GET") {
      const draft = state.drafts?.[test.id];
      const working: ExamTestDetailAuthoring = draft ? { ...test, ...draft } : test;
      const preview: ExamTestDetailStudent = {
        ...summarizeTest(working),
        instructions: working.instructions,
        parts: working.parts.map(stripPartForStudent),
        activeAttempt: null,
      };
      return { handled: true, data: preview as T };
    }
    if (action === "publish" && method === "POST") {
      const draft = state.drafts?.[test.id];
      const targetForCheck: ExamTestDetailAuthoring = draft ? { ...test, ...draft } : test;
      const check = validateAuthoringTest(targetForCheck);
      if (!check.valid) {
        const errorMessages = check.errors.map((e) => e.message);
        throw new ApiError({
          statusCode: 422,
          code: "EXAM_PUBLISH_VALIDATION_FAILED",
          message:
            errorMessages.length > 0
              ? `Chưa thể xuất bản đề thi vì còn ${errorMessages.length} mục cần hoàn thiện.`
              : "Đề thi chưa đủ điều kiện xuất bản.",
          details: errorMessages,
        });
      }
      const nowIso = new Date().toISOString();
      if (test.status === "PUBLISHED" && draft) {
        state.versionSnapshots ??= {};
        const list = state.versionSnapshots[test.id] ?? [];
        list.push({
          ...structuredClone(test),
          version: test.version,
          archivedAt: nowIso,
        });
        state.versionSnapshots[test.id] = list;
        Object.assign(test, draft, {
          version: test.version + 1,
          editRevision: (test.editRevision ?? 1) + 1,
          updatedAt: nowIso,
        });
        delete state.drafts![test.id];
      } else {
        test.status = "PUBLISHED";
        if (state.drafts) delete state.drafts[test.id];
      }
      if (!test.publishedAt) {
        test.publishedAt = nowIso;
      }
      test.updatedAt = nowIso;
      return {
        handled: true,
        data: {
          ...test,
          activeVersion: test.version,
          hasDraft: false,
          draftVersion: null,
          editRevision: test.editRevision ?? 1,
        } as T,
      };
    }
    if (action === "new-version" && method === "POST") {
      const baseId = test.id.replace(/-v\d+$/, "");
      const maxVer = state.tests
        .filter((t) => t.id === baseId || t.id.startsWith(`${baseId}-v`))
        .reduce((max, item) => Math.max(max, item.version), test.version);
      const nextVer = maxVer + 1;
      const nowIso = new Date().toISOString();
      const cloned: ExamTestDetailAuthoring = {
        ...structuredClone(test),
        id: `${baseId}-v${nextVer}`,
        version: nextVer,
        status: "DRAFT",
        publishedAt: undefined,
        updatedAt: nowIso,
      };
      state.tests.unshift(cloned);
      return { handled: true, data: cloned as T };
    }
    if (action === "archive" && method === "POST") {
      test.status = "ARCHIVED";
      test.updatedAt = new Date().toISOString();
      return { handled: true, data: test as T };
    }
  }

  // -------------------------------------------------------------------------
  // Contextual Vocabulary Notebook (/teacher/passages/:id/vocabs & /vocabulary/*)
  // -------------------------------------------------------------------------
  const teacherVocabSyncMatch = /^\/teacher\/passages\/([^/]+)\/vocabs\/sync$/.exec(pathname);
  if (teacherVocabSyncMatch && method === "PUT") {
    const passageId = decodeURIComponent(teacherVocabSyncMatch[1]!);
    const req = (body ?? {}) as {
      testId?: string;
      partNumber?: number;
      items?: Array<{
        word: string;
        partOfSpeech?: PassageVocabItem["partOfSpeech"];
        ipa?: string;
        meaningVi: string;
        paraphraseNote?: string;
        contextSentence?: string;
      }>;
    };
    const nextList: PassageVocabItem[] = (req.items ?? []).map((item, idx) => ({
      id: `pvoc-${passageId}-${idx + 1}`,
      passageId,
      testId: req.testId,
      partNumber: req.partNumber,
      word: item.word.trim(),
      partOfSpeech: item.partOfSpeech ?? "n",
      ipa: item.ipa?.trim() || undefined,
      meaningVi: item.meaningVi.trim(),
      paraphraseNote: item.paraphraseNote?.trim() || undefined,
      contextSentence: item.contextSentence?.trim() || undefined,
      order: idx,
    }));
    state.passageVocabs[passageId] = nextList;
    return { handled: true, data: { passageId, items: nextList } as T };
  }

  const teacherVocabBaseMatch = /^\/teacher\/passages\/([^/]+)\/vocabs$/.exec(pathname);
  if (teacherVocabBaseMatch) {
    const passageId = decodeURIComponent(teacherVocabBaseMatch[1]!);
    if (method === "GET") {
      return {
        handled: true,
        data: { passageId, items: state.passageVocabs[passageId] ?? [] } as T,
      };
    }
    if (method === "POST") {
      const req = (body ?? {}) as Partial<UpsertPassageVocabInput>;
      const list = state.passageVocabs[passageId] ?? [];
      const created: PassageVocabItem = {
        id: `pvoc-${Date.now()}`,
        passageId,
        testId: req.testId,
        partNumber: req.partNumber,
        word: String(req.word || "").trim(),
        partOfSpeech: req.partOfSpeech ?? "n",
        ipa: req.ipa?.trim() || undefined,
        meaningVi: String(req.meaningVi || "").trim(),
        paraphraseNote: req.paraphraseNote?.trim() || undefined,
        contextSentence: req.contextSentence?.trim() || undefined,
        order: list.length,
      };
      state.passageVocabs[passageId] = [...list, created];
      return { handled: true, data: created as T };
    }
  }

  const teacherVocabItemMatch = /^\/teacher\/passages\/([^/]+)\/vocabs\/([^/]+)$/.exec(pathname);
  if (teacherVocabItemMatch) {
    const passageId = decodeURIComponent(teacherVocabItemMatch[1]!);
    const vocabId = decodeURIComponent(teacherVocabItemMatch[2]!);
    const list = state.passageVocabs[passageId] ?? [];
    const idx = list.findIndex((v) => v.id === vocabId);
    if (idx === -1) mockNotFound("Không tìm thấy từ vựng.");
    if (method === "PATCH") {
      list[idx] = { ...list[idx]!, ...((body ?? {}) as Partial<PassageVocabItem>) };
      return { handled: true, data: list[idx] as T };
    }
    if (method === "DELETE") {
      state.passageVocabs[passageId] = list.filter((v) => v.id !== vocabId);
      return { handled: true, data: { ok: true, id: vocabId } as T };
    }
  }

  const studentPassageVocabMatch = /^\/vocabulary\/passages\/([^/]+)$/.exec(pathname);
  if (studentPassageVocabMatch && method === "GET") {
    const passageId = decodeURIComponent(studentPassageVocabMatch[1]!);
    let foundTest: ExamTestDetailAuthoring | undefined;
    let foundPart: ExamPartAuthoring | undefined;
    for (const t of state.tests) {
      const p = t.parts.find((item) => item.id === passageId);
      if (p) {
        foundTest = t;
        foundPart = p;
        break;
      }
    }
    return {
      handled: true,
      data: {
        passageId,
        testId: foundTest?.id,
        testTitle: foundTest?.title,
        passageTitle: foundPart?.passageTitle ?? foundPart?.title,
        partNumber: foundPart?.partNumber,
        items: state.passageVocabs[passageId] ?? [],
      } as T,
    };
  }

  if (pathname === "/vocabulary/notebook" && method === "GET") {
    const mine = state.userVocabNotebooks.filter((n) => n.userId === currentUser.id);
    const search = sp.get("search")?.trim().toLowerCase();
    const passageFilter = sp.get("passageId")?.trim();
    const statusFilter = sp.get("status")?.trim();

    let filtered = mine;
    if (statusFilter) {
      filtered = filtered.filter((n) => n.status === statusFilter);
    }
    if (passageFilter) {
      filtered = filtered.filter((n) => n.passageId === passageFilter);
    }
    if (search) {
      filtered = filtered.filter(
        (n) =>
          n.word.toLowerCase().includes(search) ||
          n.meaningVi.toLowerCase().includes(search) ||
          (n.contextSentence?.toLowerCase().includes(search) ?? false) ||
          (n.personalNote?.toLowerCase().includes(search) ?? false),
      );
    }

    const sourcesMap = new Map<
      string,
      { passageId: string; passageTitle: string; testId?: string; testTitle?: string; count: number }
    >();
    mine.forEach((entry) => {
      if (!entry.passageId) return;
      const cur = sourcesMap.get(entry.passageId);
      if (cur) cur.count++;
      else {
        sourcesMap.set(entry.passageId, {
          passageId: entry.passageId,
          passageTitle: entry.sourcePassageTitle || "Bài đọc IELTS Reading",
          testId: entry.testId,
          testTitle: entry.sourceTestTitle,
          count: 1,
        });
      }
    });

    const todayKeyVn = getZonedDateParts(new Date(), "Asia/Ho_Chi_Minh").dateKey;
    const savedTodayCount = mine.filter((n) => {
      if (!n.createdAt) return false;
      try {
        return getZonedDateParts(n.createdAt, "Asia/Ho_Chi_Minh").dateKey === todayKeyVn;
      } catch {
        return false;
      }
    }).length;
    const learningCount = mine.filter((n) => n.status === "learning").length;
    const masteredCount = mine.filter((n) => n.status === "mastered").length;

    const pageData = paginate(filtered, sp);
    return {
      handled: true,
      data: {
        ...pageData,
        stats: {
          total: mine.length,
          learningCount,
          masteredCount,
        },
        summary: {
          totalCount: mine.length,
          learningCount,
          masteredCount,
          savedTodayCount,
        },
        sources: Array.from(sourcesMap.values()),
      } as T,
    };
  }

  if (pathname === "/vocabulary/notebook" && method === "POST") {
    const req = (body ?? {}) as Partial<CreateUserVocabRequest>;
    const cleanPassageId = typeof req.passageId === "string" ? req.passageId.trim() : "";
    if (!cleanPassageId) {
      throw new ApiError({
        statusCode: 400,
        code: "PASSAGE_REQUIRED",
        message: "Chỉ được đánh dấu từ vựng trực tiếp từ bài đọc Reading.",
      });
    }
    const cleanWord = typeof req.word === "string" ? req.word.trim().replace(/\s+/g, " ") : "";
    const normalized = normalizeMockVocabTypography(cleanWord);
    if (!cleanWord || !normalized || !/[\p{L}\p{N}]/u.test(normalized)) {
      throw new ApiError({
        statusCode: 400,
        code: "INVALID_WORD",
        message: "Từ vựng được đánh dấu không hợp lệ.",
      });
    }

    const sourceMeta = resolveAndValidateMockStudentPassageSource(
      state,
      ctx,
      cleanPassageId,
      req.testId,
    );

    let matchedTeacher: PassageVocabItem | undefined;
    if (
      req.sourcePassageVocabId !== undefined &&
      req.sourcePassageVocabId !== null &&
      String(req.sourcePassageVocabId).trim() !== ""
    ) {
      const providedVocabId = String(req.sourcePassageVocabId).trim();
      const byId = (state.passageVocabs[cleanPassageId] ?? []).find(
        (v) => v.id === providedVocabId,
      );
      if (!byId || normalizeMockVocabTypography(byId.word) !== normalized) {
        throw new ApiError({
          statusCode: 400,
          code: "INVALID_SOURCE_VOCAB",
          message: "sourcePassageVocabId không thuộc bài đọc hoặc từ vựng đã chọn.",
        });
      }
      matchedTeacher = byId;
    }

    if (!matchedTeacher) {
      matchedTeacher = (state.passageVocabs[cleanPassageId] ?? []).find(
        (v) => normalizeMockVocabTypography(v.word) === normalized,
      );
    }

    // M-04 & M-05: ALWAYS validate visible passage text, even when matchedTeacher exists!
    if (!mockPassageContainsWholeWordOrPhrase(sourceMeta.plainPassage, normalized)) {
      throw new ApiError({
        statusCode: 400,
        code: "WORD_NOT_IN_PASSAGE",
        message: "Từ hoặc cụm từ được chọn không nằm trong nội dung bài đọc này.",
      });
    }

    const dup = state.userVocabNotebooks.find(
      (n) =>
        n.userId === currentUser.id &&
        normalizeMockVocabTypography(n.word) === normalized &&
        (n.passageId ?? undefined) === cleanPassageId,
    );
    if (dup) {
      throw new ApiError({
        statusCode: 409,
        code: "DUPLICATE_VOCAB",
        message: `Từ "${cleanWord}" đã được lưu trong bài đọc này.`,
      });
    }

    const nowIso = new Date().toISOString();
    const created: UserVocabNotebookEntry = {
      id: `uvoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: currentUser.id,
      passageId: cleanPassageId,
      testId: sourceMeta.testId,
      sourcePassageTitle: sourceMeta.passageTitle || undefined,
      sourceTestTitle: sourceMeta.testTitle || undefined,
      sourcePassageVocabId: matchedTeacher?.id,
      word: matchedTeacher?.word ?? cleanWord,
      partOfSpeech:
        req.partOfSpeech ??
        matchedTeacher?.partOfSpeech ??
        (normalized.includes(" ") ? "phrase" : "n"),
      ipa: req.ipa?.trim() || matchedTeacher?.ipa || undefined,
      meaningVi: String(req.meaningVi || "").trim() || matchedTeacher?.meaningVi || "",
      contextSentence:
        req.contextSentence?.trim() || matchedTeacher?.contextSentence || undefined,
      personalNote: req.personalNote?.trim() || undefined,
      paraphraseNote:
        req.paraphraseNote?.trim() || matchedTeacher?.paraphraseNote || undefined,
      status: req.status ?? "learning",
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.userVocabNotebooks.unshift(created);
    return { handled: true, data: created as T };
  }

  if (pathname === "/vocabulary/notebook/bulk" && method === "POST") {
    const req = (body ?? {}) as {
      passageId?: string;
      testId?: string;
      sourcePassageTitle?: string;
      sourceTestTitle?: string;
    };
    const passageId = typeof req.passageId === "string" ? req.passageId.trim() : "";
    if (!passageId) {
      throw new ApiError({
        statusCode: 400,
        code: "PASSAGE_REQUIRED",
        message: "Thiếu mã bài đọc (passageId).",
      });
    }

    const sourceMeta = resolveAndValidateMockStudentPassageSource(
      state,
      ctx,
      passageId,
      req.testId,
    );

    const sourceItems: Array<UpsertPassageVocabInput & { id?: string }> =
      state.passageVocabs[passageId] ?? [];
    const existingSet = new Set(
      state.userVocabNotebooks
        .filter((n) => n.userId === currentUser.id && n.passageId === passageId)
        .map((n) => normalizeMockVocabTypography(n.word)),
    );
    const saved: UserVocabNotebookEntry[] = [];
    let skippedCount = 0;
    const nowIso = new Date().toISOString();
    for (const item of sourceItems) {
      const cleanWord = item.word.trim().replace(/\s+/g, " ");
      const norm = normalizeMockVocabTypography(cleanWord);
      const cleanMeaning = item.meaningVi.trim();
      if (!cleanWord || !cleanMeaning) continue;

      if (!mockPassageContainsWholeWordOrPhrase(sourceMeta.plainPassage, norm)) {
        skippedCount++;
        continue;
      }

      if (existingSet.has(norm)) {
        skippedCount++;
        continue;
      }
      existingSet.add(norm);
      const entry: UserVocabNotebookEntry = {
        id: `uvoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: currentUser.id,
        passageId,
        testId: sourceMeta.testId,
        sourcePassageTitle: sourceMeta.passageTitle || undefined,
        sourceTestTitle: sourceMeta.testTitle || undefined,
        sourcePassageVocabId: item.id,
        word: cleanWord,
        partOfSpeech: item.partOfSpeech ?? "n",
        ipa: item.ipa?.trim() || undefined,
        meaningVi: cleanMeaning,
        paraphraseNote: item.paraphraseNote?.trim() || undefined,
        contextSentence: item.contextSentence?.trim() || undefined,
        status: "learning",
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.userVocabNotebooks.unshift(entry);
      saved.push(entry);
    }
    return { handled: true, data: { savedCount: saved.length, skippedCount, items: saved } as T };
  }

  const notebookStatusMatch = /^\/vocabulary\/notebook\/([^/]+)\/status$/.exec(pathname);
  if (notebookStatusMatch && method === "PATCH") {
    const entryId = decodeURIComponent(notebookStatusMatch[1]!);
    const entry = state.userVocabNotebooks.find(
      (n) => n.id === entryId && n.userId === currentUser.id,
    );
    if (!entry) mockNotFound("Không tìm thấy mục từ vựng.");
    entry.status = (body as { status?: VocabReviewStatus } | undefined)?.status ?? "learning";
    entry.updatedAt = new Date().toISOString();
    return { handled: true, data: entry as T };
  }

  const notebookItemMatch = /^\/vocabulary\/notebook\/([^/]+)$/.exec(pathname);
  if (notebookItemMatch) {
    const entryId = decodeURIComponent(notebookItemMatch[1]!);
    const idx = state.userVocabNotebooks.findIndex(
      (n) => n.id === entryId && n.userId === currentUser.id,
    );
    if (idx === -1) mockNotFound("Không tìm thấy mục từ vựng.");
    if (method === "PATCH") {
      const rawPatch = (body ?? {}) as Record<string, unknown>;
      if ("word" in rawPatch) {
        throw new ApiError({
          statusCode: 400,
          code: "IMMUTABLE_WORD",
          message: "Không thể thay đổi từ gốc đã đánh dấu từ bài đọc.",
        });
      }
      for (const [k, v] of Object.entries(rawPatch)) {
        if (!WHITELISTED_NOTEBOOK_PATCH_KEYS.has(k)) {
          throw new ApiError({
            statusCode: 400,
            code: "FORBIDDEN_PATCH_FIELD",
            message: `Trường "${k}" không được phép cập nhật trực tiếp.`,
          });
        }
        if (v === null) {
          throw new ApiError({
            statusCode: 400,
            code: "INVALID_NULL_FIELD",
            message: `Trường "${k}" không được nhận giá trị null.`,
          });
        }
      }
      const cur = state.userVocabNotebooks[idx]!;
      const typed = rawPatch as UpdateUserVocabRequest;
      state.userVocabNotebooks[idx] = {
        ...cur,
        ...(typed.partOfSpeech !== undefined ? { partOfSpeech: typed.partOfSpeech } : {}),
        ...(typed.ipa !== undefined ? { ipa: typed.ipa.trim() || undefined } : {}),
        ...(typed.meaningVi !== undefined ? { meaningVi: typed.meaningVi.trim() } : {}),
        ...(typed.contextSentence !== undefined
          ? { contextSentence: typed.contextSentence.trim() || undefined }
          : {}),
        ...(typed.personalNote !== undefined
          ? { personalNote: typed.personalNote.trim() || undefined }
          : {}),
        ...(typed.paraphraseNote !== undefined
          ? { paraphraseNote: typed.paraphraseNote.trim() || undefined }
          : {}),
        ...(typed.status !== undefined ? { status: typed.status } : {}),
        updatedAt: new Date().toISOString(),
      };
      return { handled: true, data: state.userVocabNotebooks[idx] as T };
    }
    if (method === "DELETE") {
      state.userVocabNotebooks.splice(idx, 1);
      return { handled: true, data: { ok: true, id: entryId } as T };
    }
  }

  return { handled: false };
}
