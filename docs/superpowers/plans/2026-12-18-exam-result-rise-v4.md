# Exam Result Page (RISE Brand Identity 4.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the CBT Exam Result page (`/student/exam/[attemptId]/result`) and its read-only result API contract to the 6-block RISE Brand Identity 4.0 layout without altering grading thresholds, leaking locked answer keys, or breaking layered Reading annotations.

**Architecture:** Extend `ExamAttemptsService.buildResultPayload` (plus Frontend Zod schema, TypeScript types, and Mock API) with additive, non-sensitive summary fields (`attemptNumber`, `previousCorrectCount`, `questionCells`, `partBreakdown[].questionNumberRange`, `assignmentInfo`, and `group.sharedOptions` inheritance in `collectTargetQuestions`). Decompose the Frontend result page into focused RISE 4.0 components (`ExamResultHero`, `ExamResultBreakdowns`, `ExamListeningReviewSplit`) while preserving the Reading Passage Annotation & Contextual Vocabulary workspace.

**Tech Stack:** NestJS 10 + Mongoose (`Backend`), Next.js 16 (App Router) + React 19 + TanStack Query + Zod + Tailwind CSS v4 (`frontend`), Jest & Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-exam-result-rise-v4-design.md`

## Global Constraints

- Brand palette & geometry must use RISE Brand Identity tokens from `frontend/src/app/globals.css` (`#F5F5F5` Paper, `#FFFFFF` Card, `#17161C` Dark Score Card, `#5538EE` / `#3A22C4` / `#A998FF` / `#ECE9FD` Iris, `#E2E0E8` / `#C9C7D1` / `#66636F` / `#47454F` Neutrals, `#000000` Ink, bottom-right chamfer `32px / 16px / 8px / 6px`, full `html.dark` compatibility).
- `GET /exam-attempts/:id/result` MUST NEVER expose `correctAnswer`, `acceptedAnswers`, or `explanation` in `questionCells` when `answerReviewAvailable === false`.
- Keep existing `passScore` / `targetScorePercent` and `estimateBandFromPercent` logic unchanged.
- Preserve existing `data-testid` contracts (`result-score-percent`, `result-translate-cta`, `answer-review-locked-box`, `answer-review-list`) and F-15 / F-17 / F-20 behaviors (`PART` mode passage filtering, 1-retry cap on broken audio stream, `NOT_GIVEN` -> `"NOT GIVEN"`, primary `acceptedAnswers[0]` display on completion questions).
- Do not reintroduce any manual vocabulary entry form; vocabulary saving from the result page operates strictly through Reading passage selection (`Highlight -> Note -> Đánh dấu từ`) or the teacher passage vocab drawer.

## Review Focus

1. **Isolated test rendering without `<AuthProvider>`:** `cbt-ux-and-translations.test.tsx` mounts `<StudentExamResultPage />` without `<AuthProvider>`; components must read `useContext(AuthContext)?.user?.fullName` instead of calling `useAuth()` (which throws outside `<AuthProvider>`).
2. **Zero answer-key leakage on locked attempts:** When `passed === false` for a student, `questionCells` carries only `{ questionId, questionNumber, partId, partNumber, questionType, status: "correct" | "wrong" | "blank" }` and renders non-interactive `<span>` cells.
3. **Zod schema stripping new fields:** `ExamResultResponseSchema` in `frontend/src/lib/api/schemas.ts` is invoked by `examAttemptsApi.getResult` and `submit`; all new fields must have `.optional()` defaults so both legacy test mocks and live Backend payloads parse cleanly.
4. **Shared options on Matching groups:** `MATCHING_HEADINGS` / `MATCHING_INFORMATION` / `MATCHING_FEATURES` / `MATCHING_SENTENCE_ENDINGS` store options on `group.sharedOptions` while `q.options` is `undefined`; both Backend `collectTargetQuestions` and Mock `finalizeMockAttemptSubmission` must fall back to `group.sharedOptions`.
5. **Unmocked Mongoose `.find()` chains & plain-text Listening transcripts:** Backend `resolveAttemptHistoryStats` must guard `typeof this.examAttemptModel?.find === 'function'` and optional `.sort?.()` / `.exec?.()` so legacy Jest unit mocks return `{ attemptNumber: 1, previousCorrectCount: null }` without throwing; Frontend Listening split view must parse `[mm:ss]` / `[Q12]...[/Q12]` when present and fall back cleanly to plain paragraphs.

---

## File Structure

### Backend
- Modify: `Backend/src/modules/exam-attempts/exam-attempts.service.ts` — Add `group.sharedOptions` fallback in `collectTargetQuestions()`, add `questionCells`, `partBreakdown[].questionNumberRange`, `attemptNumber`, `previousCorrectCount`, and `assignmentInfo` in `buildResultPayload()`.
- Modify: `Backend/src/modules/exam-attempts/exam-attempts.service.spec.ts` — Add unit tests for `questionCells` (`correct` / `wrong` / `blank` + zero answer-key leakage), `attemptNumber` & `previousCorrectCount`, `partBreakdown[].questionNumberRange`, `assignmentInfo`, and `group.sharedOptions` inheritance in `getReview()`.

### Frontend
- Modify: `frontend/src/lib/api/types.ts` — Add `ExamQuestionCellStatus`, `ExamResultQuestionCell`, `ExamResultAssignmentInfo`, extend `ExamPartBreakdown` and `ExamResultResponse`.
- Modify: `frontend/src/lib/api/schemas.ts` — Extend `ExamResultResponseSchema` with optional new fields so Zod preserves them.
- Modify: `frontend/src/lib/exam/question-meta.ts` — Add `EXAM_QUESTION_TYPE_SHORT_LABELS`, `formatReviewOptionAnswer()`, and `parseListeningTranscriptSegments()`.
- Modify: `frontend/src/lib/api/mocks/exam-v2.ts` — Populate `questionCells`, `questionTypeBreakdown`, `partBreakdown[].questionNumberRange`, `attemptNumber`, `previousCorrectCount`, `assignmentInfo`, and `group.sharedOptions` fallback in mock attempts.
- Create: `frontend/src/components/exam/result/exam-result-hero.tsx` — Breadcrumb header + Dark Score Card (`32px` chamfer + Iris slash + `<RiseLogo />`) + Action/Gap & Threshold Marker Card (`16px` chamfer).
- Create: `frontend/src/components/exam/result/exam-result-breakdowns.tsx` — 2-column `Theo dạng câu hỏi` & `Theo từng passage/section` bars + `Từng câu` (`40×40`, `6px` chamfer) matrix + locked notice (`data-testid="answer-review-locked-box"`).
- Create: `frontend/src/components/exam/result/exam-listening-review-split.tsx` — 2-column (`11fr : 9fr`) Listening `Đáp án và transcript` workspace with sticky signed audio bar (`−5s`, `▶/II`, `+5s`, range scrubber, 1-retry error cap) and synchronized transcript segments.
- Modify: `frontend/src/app/student/exam/[attemptId]/result/page.tsx` — Compose RISE 4.0 result sections, restyled Reading Passage Review & Contextual Vocabulary card, and flat RISE `Đáp án và giải thích` list with `"Xem trong bài đọc"` passage focus.
- Create: `frontend/src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx` — Comprehensive Vitest suite for all RISE 4.0 result states (`fail`, `urgent`, `pass` Reading, `pass` Listening split, `PART` mode, isolated `AuthContext`).

---

### Task 1: Backend `ExamAttemptsService` Result Metadata & Shared Options Inheritance

**Files:**
- Modify: `Backend/src/modules/exam-attempts/exam-attempts.service.ts:389-431,1553-1734`
- Test: `Backend/src/modules/exam-attempts/exam-attempts.service.spec.ts`

**Interfaces:**
- Produces on `GET /exam-attempts/:id/result` & `POST /exam-attempts/:id/submit`:
  - `attemptNumber: number` (1-based chronological ordinal among `{ SUBMITTED, AUTO_SUBMITTED }` attempts for same `studentId` + (`studentAssignmentId` if present, else `testId + mode + partId`))
  - `previousCorrectCount: number | null`
  - `partBreakdown[i].questionNumberRange: { start: number; end: number }`
  - `questionCells: Array<{ questionId: string; questionNumber: number; partId: string; partNumber: number; questionType: ExamQuestionType; status: 'correct' | 'wrong' | 'blank' }>`
  - `assignmentInfo: { assignmentId: string; studentAssignmentId: string; effectiveDeadlineAt: string | null; allowRetake: boolean; maxAttempts: number | null; attemptsCount: number; canRetake: boolean } | null`
- Produces on `GET /exam-attempts/:id/review`:
  - `questions[i].options`: inherits `group.sharedOptions` when `q.options` is empty/undefined.

- [ ] **Step 1: Write the failing unit tests in `Backend/src/modules/exam-attempts/exam-attempts.service.spec.ts`**

Add tests in a new `describe('RISE v4 Result Metadata & Shared Options')` block asserting:
1. `getResult` on a failed attempt (`5/10`, `2` wrong, `3` blank including `""` and `[]`) returns `questionCells` of length `10` with exact `'correct' | 'wrong' | 'blank'` statuses and none of `correctAnswer`, `acceptedAnswers`, or `explanation` keys, plus `partBreakdown[0].questionNumberRange` equal to `{ start: 1, end: 10 }`.
2. `getResult` computes `attemptNumber: 2` and `previousCorrectCount: 5` when a prior submitted attempt exists for the student & test scope, and falls back to `attemptNumber: 1, previousCorrectCount: null` when `examAttemptModel.find` returns `undefined`.
3. `getResult` on a homework-linked attempt populates `assignmentInfo` with `effectiveDeadlineAt`, `allowRetake`, `maxAttempts`, `attemptsCount`, and `canRetake: false` when `attemptsCount >= maxAttempts` or `!allowRetake` or deadline has passed.
4. `getReview` on a passed `MATCHING_HEADINGS` attempt without `q.options` returns `questions[0].options` equal to `group.sharedOptions`.

- [ ] **Step 2: Run Jest on `exam-attempts.service.spec.ts` to verify failure**

Run: `Set-Location "d:\WEB-IELTS\Backend"; npx jest src/modules/exam-attempts/exam-attempts.service.spec.ts --runInBand`
Expected: FAIL (`questionCells` / `attemptNumber` / `assignmentInfo` undefined, `options` undefined on shared-options question).

- [ ] **Step 3: Implement metadata helpers and `sharedOptions` fallback in `Backend/src/modules/exam-attempts/exam-attempts.service.ts`**

1. In `collectTargetQuestions()`: set `options: Array.isArray(q.options) && q.options.length > 0 ? q.options : group.sharedOptions`.
2. Add private helper `isBlankAttemptAnswer(val: unknown): boolean` returning `true` for `null`, `undefined`, whitespace-only strings, or arrays with no non-empty string item.
3. Add private helper `resolveAttemptHistoryStats(attempt, questionMap)` that safely guards `typeof this.examAttemptModel?.find === 'function'`, queries `{ studentId: attempt.studentId, status: { $in: [AttemptStatus.SUBMITTED, AttemptStatus.AUTO_SUBMITTED] }, ...(attempt.studentAssignmentId ? { studentAssignmentId: attempt.studentAssignmentId } : { testId: attempt.testId, mode: attempt.mode, partId: attempt.mode === ExamMode.PART ? attempt.partId : null }) }`, sorts chronologically by `submittedAt`, `startedAt`, `_id`, computes 1-based `attemptNumber` for `attempt._id` and `previousCorrectCount` by grading `prevAttempt.savedAnswers` against `questionMap` (falling back to `{ attemptNumber: 1, previousCorrectCount: null }` if unmocked).
4. In `buildResultPayload()`: build `questionCells`, compute `questionNumberRange` per part in `partBreakdown`, and build `assignmentInfo` when `attempt.studentAssignmentId` / `linkedAsn` is present (`canRetake` is `Boolean(!isPassed && linkedAsn.allowRetake && (!linkedAsn.maxAttempts || attemptsCount < linkedAsn.maxAttempts) && (!effectiveDeadline || Date.now() < new Date(effectiveDeadline).getTime()) && OPENABLE_STATUSES.includes(linkedAsn.status))`).

- [ ] **Step 4: Run Jest to verify all `ExamAttemptsService` unit tests pass**

Run: `Set-Location "d:\WEB-IELTS\Backend"; npx jest src/modules/exam-attempts/exam-attempts.service.spec.ts --runInBand`
Expected: PASS (all existing + 4 new tests green).

---

### Task 2: Frontend Contract, Zod Schema, Question Meta Helpers & Mock API Sync

**Files:**
- Modify: `frontend/src/lib/api/types.ts:1044-1121`
- Modify: `frontend/src/lib/api/schemas.ts:1094-1152`
- Modify: `frontend/src/lib/exam/question-meta.ts`
- Modify: `frontend/src/lib/api/mocks/exam-v2.ts:1060-1105,1573-1692`
- Test: `frontend/src/lib/contracts-sanitize-autosave.test.tsx`

**Interfaces:**
- Produces in `frontend/src/lib/api/types.ts`:
  - `export type ExamQuestionCellStatus = "correct" | "wrong" | "blank";`
  - `export interface ExamResultQuestionCell { questionId: string; questionNumber: number; partId: string; partNumber: number; questionType: ExamQuestionType; status: ExamQuestionCellStatus; }`
  - `export interface ExamResultAssignmentInfo { assignmentId: string; studentAssignmentId: string; effectiveDeadlineAt: string | null; allowRetake: boolean; maxAttempts: number | null; attemptsCount: number; canRetake: boolean; }`
  - Extends `ExamPartBreakdown` with `questionNumberRange?: { start: number; end: number };`
  - Extends `ExamResultResponse` with `attemptNumber?: number; previousCorrectCount?: number | null; questionCells?: ExamResultQuestionCell[]; assignmentInfo?: ExamResultAssignmentInfo | null;`
- Produces in `frontend/src/lib/exam/question-meta.ts`:
  - `export const EXAM_QUESTION_TYPE_SHORT_LABELS: Record<ExamQuestionType, string>`
  - `export function formatReviewChoiceDisplay(rawValue: ExamAnswerValue | null | undefined, options?: ExamQuestionOption[], emptyLabel?: string): string`
  - `export interface ParsedTranscriptSegment { index: number; timestampSeconds: number | null; timestampLabel: string | null; chunks: Array<{ type: "text"; text: string } | { type: "answer"; questionNumber: number; text: string }>; }`
  - `export function parseListeningTranscriptSegments(transcript: string | undefined | null): ParsedTranscriptSegment[]`

- [ ] **Step 1: Write failing contract & helper tests in `frontend/src/lib/contracts-sanitize-autosave.test.tsx`**

Add tests asserting:
1. `ExamResultResponseSchema.parse(...)` preserves `attemptNumber`, `previousCorrectCount`, `questionCells`, `assignmentInfo`, and `partBreakdown[0].questionNumberRange`, while also parsing legacy payloads missing those fields.
2. `parseListeningTranscriptSegments` parses `[00:42] Now about ID cards. [Q12]collect them from the library desk[/Q12].` into `timestampSeconds: 42`, `timestampLabel: "00:42"`, and an `"answer"` chunk with `questionNumber: 12`, and gracefully parses plain text without timestamps into paragraph segments with `timestampSeconds: null`.
3. `formatReviewChoiceDisplay` formats `"NOT_GIVEN"` as `"NOT GIVEN"`, resolves option keys (`"B"` with `{ key: "B", text: "the student centre" }`) to `"B  the student centre"` (and `"Paragraph D"` directly when `text` starts with `"Paragraph "`), and formats `null` / `""` as `"(bỏ trống)"`.

- [ ] **Step 2: Run Vitest on `contracts-sanitize-autosave.test.tsx` to verify failure**

Run: `Set-Location "d:\WEB-IELTS\frontend"; npx vitest run src/lib/contracts-sanitize-autosave.test.tsx`
Expected: FAIL (missing exports and stripped Zod fields).

- [ ] **Step 3: Implement types, Zod schema, `question-meta.ts` helpers, and `exam-v2.ts` mock parity**

1. Update `frontend/src/lib/api/types.ts` and `frontend/src/lib/api/schemas.ts` (`ExamResultResponseSchema`).
2. Implement `EXAM_QUESTION_TYPE_SHORT_LABELS` (clean English IELTS names: `Multiple Choice`, `True / False / Not Given`, `Yes / No / Not Given`, `Matching Headings`, `Matching Information`, `Matching Features`, `Sentence Endings`, `Sentence Completion`, `Summary Completion`, `Note Completion`, `Table Completion`, `Flow-chart Completion`, `Diagram Label`, `Short Answer`), `formatReviewChoiceDisplay`, and `parseListeningTranscriptSegments` in `frontend/src/lib/exam/question-meta.ts`.
3. Update `frontend/src/lib/api/mocks/exam-v2.ts` (`seededPassedResult` and `finalizeMockAttemptSubmission`) so mock results include `questionCells`, `questionTypeBreakdown`, `partBreakdown[].questionNumberRange`, `attemptNumber`, `previousCorrectCount`, and `options: q.options ?? group.sharedOptions` on `reviewItems`.

- [ ] **Step 4: Run Vitest on `contracts-sanitize-autosave.test.tsx` to verify pass**

Run: `Set-Location "d:\WEB-IELTS\frontend"; npx vitest run src/lib/contracts-sanitize-autosave.test.tsx`
Expected: PASS.

---

### Task 3: RISE 4.0 Hero, Breakdowns & `40×40` Question Matrix Components

**Files:**
- Create: `frontend/src/components/exam/result/exam-result-hero.tsx`
- Create: `frontend/src/components/exam/result/exam-result-breakdowns.tsx`
- Test: `frontend/src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx`

**Interfaces:**
- Consumes: `ExamResultResponse`, `ReadingTranslationPassageEligibility[]`, `AuthContext` (via `useContext(AuthContext)`), `<RiseLogo />`, `EXAM_QUESTION_TYPE_SHORT_LABELS`.
- Produces:
  - `export function ExamResultHero(props: { result: ExamResultResponse; studentName?: string | null; primaryTranslateHref?: string | null; eligiblePassages?: Array<{ passageId: string; partNumber: number; passageTitle: string; href: string }>; retakeHref: string; backHref: string; assignmentHref?: string | null; extensionHref?: string | null; nowMs?: number }): JSX.Element`
  - `export function ExamResultBreakdowns(props: { result: ExamResultResponse; reviewItems?: ExamQuestionReviewItem[]; onSelectQuestion?: (questionNumber: number, partId?: string) => void }): JSX.Element`

- [ ] **Step 1: Write component tests in `frontend/src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx` for Hero, Breakdowns & Question Matrix**

Write tests covering:
1. Failed `FULL` Reading homework attempt (`18/40`, `Band 5.0`, `attemptNumber: 3`, `previousCorrectCount: 14`, deadline in `2 hours`):
   - Renders eyebrow `Bài tập › ... › Lần 3`, Dark Score Card with `5.0` + `Band`, `18/40` (`Câu đúng`), `<RiseLogo />`, and student name (works even without `<AuthProvider>`).
   - Renders `! Chưa đạt`, `Cần đúng thêm 10 câu để đạt yêu cầu` (`70%` of `40` = `28`), Iris threshold marker, `Hơn lần trước +4 câu đúng`, primary CTA `Làm lại đề này`, `Hạn nộp` with `! Còn 2 giờ` urgent chip, and `Xin gia hạn` link pointing to `/student/extensions?studentAssignmentId=...`.
   - Renders `Theo dạng câu hỏi` and `Theo từng passage` bars plus `40×40` `Từng câu` matrix (`✓ Đúng`, `✕ Sai`, `– Bỏ trống`) as non-clickable `<span>` cells and `data-testid="answer-review-locked-box"`, with zero leaked answers.
2. Passed `PART` Reading attempt (`10/13`, `scorePercent: 77`):
   - Big hero number displays `10/13` + `câu đúng`, `data-testid="result-score-percent"` displays `77%`, `✓ Đã đạt`, `data-testid="result-translate-cta"` (`Làm bài dịch đối chiếu`), hides multi-part `Theo từng passage` card when single-part `PART`, and renders clickable `<a href="#q-1">` cells in `Từng câu`.

- [ ] **Step 2: Run Vitest on `exam-result-rise-v4.test.tsx` to verify failure**

Run: `Set-Location "d:\WEB-IELTS\frontend"; npx vitest run "src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx"`
Expected: FAIL (modules `exam-result-hero` and `exam-result-breakdowns` not found).

- [ ] **Step 3: Implement `ExamResultHero` and `ExamResultBreakdowns`**

1. Build `ExamResultHero` using RISE 4.0 styling (`#17161C` Dark Card with `32px` bottom-right chamfer + `#5538EE` diagonal slash `polygon(56.08% 0, 100% 0, 43.92% 100%, 0 100%)`, `#FFFFFF` / `dark:bg-[#17161C]` Action Card with `16px` chamfer, `#5538EE` primary CTA with `8px` chamfer, urgent deadline calculation via `nowMs`, and `data-testid="result-score-percent"` / `data-testid="result-translate-cta"`).
2. Build `ExamResultBreakdowns` with the `3 : 2` row (`Theo dạng câu hỏi` + conditional `Theo từng passage` / `Theo từng section` when `result.mode === "FULL" || result.partBreakdown.length > 1`) and the `Từng câu` matrix (`40×40`, `6px` chamfer: `#ECE9FD / #3A22C4` for `correct`, `#FFFFFF` + `1px` inset ink border for `wrong`, `#E2E0E8 / #47454F` for `blank`), falling back gracefully to `reviewItems` if `result.questionCells` is omitted in older unit test mocks, and rendering `data-testid="answer-review-locked-box"` when `!result.answerReviewAvailable`.

- [ ] **Step 4: Run Vitest on `exam-result-rise-v4.test.tsx` to verify pass**

Run: `Set-Location "d:\WEB-IELTS\frontend"; npx vitest run "src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx"`
Expected: PASS.

---

### Task 4: Listening Split `Đáp án và transcript` Workspace & Full `StudentExamResultPage` Integration

**Files:**
- Create: `frontend/src/components/exam/result/exam-listening-review-split.tsx`
- Modify: `frontend/src/app/student/exam/[attemptId]/result/page.tsx`
- Modify: `frontend/src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx`

**Interfaces:**
- Consumes: `ExamResultHero`, `ExamResultBreakdowns`, `parseListeningTranscriptSegments`, `formatReviewChoiceDisplay`, `COMPLETION_QUESTION_TYPES`, `useReadingPassageAnnotations`, `ReadingSelectionMenu`, `ReadingAnnotationPopover`, `ReadingVocabWorkspace`, `mediaApi.getAudioPlayback`.
- Produces:
  - `export function ExamListeningReviewSplit(props: { parts: ExamReviewPart[]; items: ExamQuestionReviewItem[]; reviewFilter: "ALL" | "WRONG_ONLY"; onFilterChange: (next: "ALL" | "WRONG_ONLY") => void; selectedQuestionNumber: number | null; onSelectQuestionNumber: (questionNumber: number) => void }): JSX.Element`
  - Updated default export `StudentExamResultPage` in `frontend/src/app/student/exam/[attemptId]/result/page.tsx`.

- [ ] **Step 1: Expand `exam-result-rise-v4.test.tsx` with full-page Reading & Listening integration tests**

Add tests mounting `<StudentExamResultPage />` for:
1. Passed Listening attempt with timestamped transcript (`[00:00] Intro [Q11]student centre[/Q11]` and `[00:42] ID cards [Q12]library desk[/Q12]`):
   - Renders `Đáp án và transcript` 2-column workspace (`data-testid="answer-review-list"`), `Tất cả` / `Chỉ câu sai` filter pills, sticky player controls (`−5s`, `Phát` / `Tạm dừng`, `+5s`, range scrubber), hides `Bạn chọn` row on already-correct questions while showing struck-through wrong answer on wrong questions, and clicking `Nghe lại đoạn này` on Q12 highlights `#tx-12` and updates player timestamp to `00:42`.
   - Also verifies plain-text Listening transcript (no `[mm:ss]` tags) renders cleanly without errors.
2. Passed Reading attempt with multi-passage review & Matching Headings options:
   - Displays full option labels (`v  A hobby moves to the city`), formats `NOT_GIVEN` as `NOT GIVEN` and `acceptedAnswers[0]` on completion items, and clicking `"Xem trong bài đọc"` on a Passage 2 question switches the Reading Passage viewer to Passage 2 while keeping `ReadingSelectionMenu` (`Highlight -> Note -> Đánh dấu từ`) functional.

- [ ] **Step 2: Run Vitest on `exam-result-rise-v4.test.tsx` to verify failure**

Run: `Set-Location "d:\WEB-IELTS\frontend"; npx vitest run "src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx"`
Expected: FAIL (`StudentExamResultPage` still renders old layout and lacks `ExamListeningReviewSplit`).

- [ ] **Step 3: Implement `ExamListeningReviewSplit` and integrate `StudentExamResultPage`**

1. Build `ExamListeningReviewSplit` in `frontend/src/components/exam/result/exam-listening-review-split.tsx`:
   - Left column (`11fr`): question rows (`id="q-{questionNumber}"`) with `28×28` number square, prompt, conditional `Bạn chọn` (shown when `!isCorrect`), `Đáp án` (preserving `COMPLETION_QUESTION_TYPES` `acceptedAnswers[0]`, `NOT GIVEN`, and full option text), explanation, chamfer status badge, and `▸ Nghe lại đoạn này` button.
   - Right column (`9fr`, `lg:sticky lg:top-6`, `1px solid` ink frame): `#000000` control header with section selector tabs (if multi-section), `mm:ss / mm:ss`, `−5s`, `▶/II`, `+5s`, Iris range input (`accent-[#A998FF]`), hidden `<audio>` element resolving direct safe URL or `mediaApi.getAudioPlayback(assetId)` with 1-retry cap on `onError`, and scrollable `#tx-box` rendering parsed `[mm:ss]` / `[Q{n}]` spans or plain-text transcript fallback.
2. Update `frontend/src/app/student/exam/[attemptId]/result/page.tsx`:
   - Replace legacy 4-card header & table with `ExamResultHero` and `ExamResultBreakdowns`.
   - Restyle the Reading Passage Review & Contextual Vocabulary card to RISE 4.0 (`#FFFFFF` / `dark:bg-[#17161C]`, `16px` chamfer, `#E2E0E8` borders, `#000000` / `#5538EE` active passage pills) while keeping `useReadingPassageAnnotations`, `ReadingSelectionMenu`, `ReadingAnnotationPopover`, and `ReadingVocabWorkspace` untouched.
   - Render `ExamListeningReviewSplit` when `result.skill === "LISTENING" && result.answerReviewAvailable`, and render the RISE 4.0 flat `Đáp án và giải thích` list (`id="dap-an"`, `data-testid="answer-review-list"`) for `READING` / `VOCABULARY` / `GRAMMAR` when `result.answerReviewAvailable`, wiring `"Xem trong bài đọc"` + `"Mở sổ từ Passage"` buttons to focus the corresponding Passage & Vocab Drawer.

- [ ] **Step 4: Run Vitest on new & existing exam test suites**

Run: `Set-Location "d:\WEB-IELTS\frontend"; npx vitest run "src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx" src/components/exam/exam-v2.test.tsx src/components/exam/cbt-ux-and-translations.test.tsx src/components/exam/reading-annotations.test.tsx src/components/exam/vocab-notebook.test.tsx`
Expected: PASS across all 5 test files.

---

### Task 5: Full Backend & Frontend Verification Gate

**Files:**
- Verify: `Backend/**`, `frontend/**`

- [ ] **Step 1: Run Backend typecheck, lint, unit tests, and build**

Run: `Set-Location "d:\WEB-IELTS\Backend"; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx eslint "{src,apps,libs,test}/**/*.ts"; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test -- --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build`
Expected: `0` TypeScript errors, `0` ESLint errors, all 40 suites PASS, build succeeds.

- [ ] **Step 2: Run Frontend typecheck, lint, full Vitest suite, build, and `git diff --check`**

Run: `Set-Location "d:\WEB-IELTS\frontend"; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run --maxWorkers=3; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location "d:\WEB-IELTS"; git diff --check`
Expected: `0` TypeScript errors, `0` ESLint errors, all 48 Vitest files PASS, Next.js production build succeeds, `git diff --check` clean.
