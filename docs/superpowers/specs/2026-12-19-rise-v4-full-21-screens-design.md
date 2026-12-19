# RISE IELTS 4.0 — Full 21-Screen UI & Backend Alignment Design Specification

- **Date:** 2026-12-19
- **Status:** Approved by User (2026-12-19)
- **Reference Prototype:** `https://claude.ai/artifact/3PT7RLH5aq2U81aSN4y7dM#play-15dd8cd198dd` (`RISE IELTS: demo trang kết quả bài thi`, 21 interactive 1440px screens: 12 Student + 9 Teacher)
- **Repository:** `d:\WEB-IELTS` (`Backend` NestJS + Mongoose, `frontend` Next.js 16 App Router + Tailwind CSS v4 + React Query + Zod + Mock Router)

---

## 1. Intent & Why

Upgrade the entire `WEB-IELTS` platform — both Frontend visual/interaction architecture and Backend schemas/APIs — to match the 21-screen **RISE IELTS 4.0** interactive prototype end-to-end, while honoring three explicit product adaptations decided by the product owner for `WEB-IELTS` (web-native Vocabulary Notebook without Google Sheets, parallel automatic full-day + manual teacher homework extensions, and immediate sample translation unlock upon student submission).

Success means a student and a teacher can navigate all 21 workflows with cohesive RISE 4.0 geometry, 3 display themes (`Sáng`, `Tối`, `Bảo vệ mắt`), real MongoDB persistence, Mock API parity, RBAC enforcement, and zero regressions across existing automated unit/E2E suites.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Complete 21-Screen Coverage:** Deliver all 12 Student screens and all 9 Teacher screens from the RISE 4.0 prototype, plus restyle preserved operational routes (`/teacher/extensions`, `/admin/*`, `/login`, `/profile`) to the same RISE 4.0 design language.
2. **Backend & Data Integrity:** Implement real Mongoose schemas, indexes, DTOs, services, controllers, Zod contracts, and Mock API handlers for every feature shown in the prototype (3 themes, Study Streak & Heatmap, 1-click Lesson Attendance & Makeup scheduling, Wrong-only Exam Retry, In-room Exam Review, Matching Headings inline dropzones, ExamTest draft snapshot versioning, Daily Goals, Full-Day Auto-Quota + Manual Parallel Extensions, Forecast & 90-minute Combined L+R Mock Exams with Live Monitor, Dictation 2.0 transcript auto-split & `>25`-word splitter, Paragraph `A-B-C` bilingual translation grading, and Web-native Vocabulary Notebook).
3. **Incremental Shippability:** Roll out in 6 self-contained full-stack waves (after committing Wave 0 baseline) so every wave builds, lints, and passes Backend + Frontend tests independently.

### Non-Goals
- External Google OAuth / Google Sheets API integration for Vocabulary Notebook (explicitly excluded by user in favor of an in-website vocabulary management UI).
- Audio/video conferencing hosting inside `WEB-IELTS` (lessons continue using external `meetUrl` such as Google Meet, gated to unlock 15 minutes prior to lesson `startAt`).
- AI auto-grading of Vietnamese Reading translations (translations remain human-reviewed by teachers while unlocking reference translations immediately on submission).

### Anti-Goals (Failure Conditions Even If Code Compiles)
- Breaking existing grading thresholds (`FULL` IELTS Academic `correctCount >= 27` Band 6.5 vs `PART`/custom `scorePercent >= passScore`), leaking answer keys on locked failed attempts, or regressing pre-opening `UPCOMING` course scheduling and 12-week default course duration.
- Introducing compound unique `sparse: true` indexes or `$exists: false` inside MongoDB `partialFilterExpression` (forbidden by `schemas-integrity.spec.ts` and MongoDB error code 67), or forgetting to register new collections in `Backend/src/database/scripts/script-models.util.ts`.
- Leaving Mock Router (`frontend/src/lib/api/mocks/*`) or Zod schemas (`frontend/src/lib/api/schemas.ts`) out of sync with Backend responses (Zod strips undeclared fields by default and breaks Frontend rendering).
- Replacing per-assignment/manual teacher extension review destructively instead of running the Full-Day auto-quota flow and Teacher manual review flow in parallel.

---

## 3. User-Decided Product Rules & Project Constraints

### Product Decisions (Locked by User)
1. **Web-Native Vocabulary Notebook (`SoTuVung` — Screen 5):**
   - Do **not** export to Google Sheets and do **not** show `Mới / Đã xuất` sync badges.
   - Store and review all marked vocabulary directly inside the website in RISE 4.0 style: top summary card (`Tổng từ đã lưu`, `Đang học`, `Đã thuộc`, `Lưu hôm nay`), instant search + status filter (`Tất cả | Đang học | Đã thuộc`), and date-grouped rows (`Theo ngày lưu` in `Asia/Ho_Chi_Minh`) showing word, POS/IPA/Vietnamese meaning/context sentence, clickable source passage/test, saved timestamp (`HH:mm`), one-click `Đang học ↔ Đã thuộc` toggle, and `Xóa`.
   - Words continue to be added exclusively by marking unknown words (`Đánh dấu từ`) inside Reading passages/reviews (no freehand word entry).
2. **Parallel Homework Extension Flows (`XinGiaHan` — Screen 9 & `/teacher/extensions`):**
   - Keep **both** auto-approved quota extensions and manual teacher-reviewed extensions running in parallel:
     - **Auto-Quota Flow (3 quotas/month, reset on day 01 `Asia/Ho_Chi_Minh`):** Student can choose **Gia hạn cả ngày** (selects a Vietnam date having ≥1 extendable non-overdue unfinished homework item; all items due on that day shift together by `+1..7` days and consume **1 single monthly quota** via a shared `batchGroupId`) OR extend a single assignment. Automatically `APPROVED` immediately while monthly auto-quota used `< 3`.
     - **Manual Teacher Review Flow (Parallel fallback):** When the student has exhausted `3/3` monthly auto-quotas (or toggles manual teacher request with a reason), submitting creates `PENDING` `ExtensionRequest` record(s) (grouped by `batchGroupId` for full-day requests) routed to `/teacher/extensions` so teachers/admins can approve or reject them.
3. **Immediate Sample Translation Unlock + Bilingual `A-B-C` Teacher Grading (`GVChamDich` — Screen 18):**
   - When a student submits a Reading translation (`status: SUBMITTED`), **`sampleTranslationHtml` unlocks immediately** on the student UI (preserving existing `WEB-IELTS` behavior rather than waiting for teacher grading).
   - Both the student workspace and teacher grading view (`/teacher/translations`) support paragraph-aligned (`A, B, C...`) side-by-side bilingual comparison (`Đoạn gốc` English vs `Bản dịch học viên` Vietnamese), and teachers grade submissions as **`Đạt` (`APPROVED`)** or **`Cần dịch lại` (`NEEDS_REVISION`)** with an optional comment.
4. **Overdue Homework Late Retakes + Penalty Retention (`DanhSachBai`, `DiemPhat` — Cách A):**
   - When an assignment is open (`PUBLISHED | AVAILABLE | SCHEDULED` after `openAt`, not `CLOSED | ARCHIVED`) and `hasAttemptsLeft` holds, students **can still start and submit late linked homework attempts after `effectiveDeadlineAt` / when `StudentAssignment.status === OVERDUE`** (`Quá hạn · vẫn làm lại được`).
   - Late homework attempts (`startedAt >= effectiveDeadlineAt`) run with normal test `durationSeconds` (not clamped to the already-past deadline) and transition `StudentAssignment.status` to `PASSED` (`isTargetAchieved = true`) once the target threshold is achieved.
   - Passing an overdue assignment late **retains the `+1` overdue `PenaltyTransaction` as active (`Đang tính`)**. The `+1` penalty is only reversed if a teacher/admin explicitly reverses it (`PenaltiesService.reverse`) or approves a manual post-deadline `ExtensionRequest` (`POST /extensions` in `MANUAL_REVIEW` mode). Automatic full-day quota extensions (`POST /extensions/day`) apply strictly to pre-deadline items (`effectiveDeadlineAt > now`).

### Engineering Calls (Settled by Architect / Builder Check)
1. **Mock Exam Answer-Key Unlock & `ExamTest.purpose` Access Fence (Builder Call):**
   - `MockExamSession` (`PLACEMENT | PERIODIC | FINAL`) is single-attempt per student. Answer keys and transcripts remain locked (`403 ANSWER_LOCKED`) for **all** participants until `answersUnlockAt` (preventing leaks while classmates are still taking the mock exam), and unlock for **all** submitted participants once `now >= answersUnlockAt` (even if they scored `< Band 6.5`).
   - `ExamTest.purpose: 'MOCK_EXAM'` is hidden from `/student/practice` free-practice listings and blocked from unlinked standalone `POST /exam-attempts`. `'PRACTICE'` and `'FORECAST'` populate their respective tabs. `'ASSIGNMENT'` (and legacy seeded tests without `purpose`) continue using `assertStandalonePracticeNotLocked` so existing seed/E2E tests remain backward-compatible.
2. **Daily Goal `RETRANSLATION` ("1 đoạn/ngày") & Incremental Sample Unlock (Builder Call):**
   - Active course `RETRANSLATION` Daily Goals authorize enrolled students to open the target passage's translation workspace without requiring a prior passed Reading `ExamAttempt` on that passage.
   - Multi-day `1 đoạn/ngày` goals submit incrementally per paragraph (`segments[i].status = 'SUBMITTED'`, `segments[i].submittedAt`), immediately unlocking the segmented reference translation for each submitted paragraph without locking subsequent days' paragraphs, while standard post-Reading whole-passage submissions continue submitting and unlocking the entire `sampleTranslationHtml` immediately.
3. **Dictation `POST /dictation/from-listening` Timing & Speaker Cleanup (Builder Call):**
   - Transcript import strips speaker prefixes (`Receptionist:`, `Sara:`) and `[Q12]` markers from the target typing text. When `[mm:ss]` markers exist, exact `[startTime, endTime]` segments are extracted; when absent on shared-audio parts, word-count-proportional `[startTime, endTime]` segments across `AudioAsset.durationSeconds` are pre-filled in `DRAFT` (and per-sentence `audioAssetId` is set for multi-section `FULL_TEST` imports) so rule `R9` (`assertValidSentenceTimings`) stays strictly enforced.
4. **Full-Day Extension Coverage of Daily Goals (Builder Call):**
   - `ExtensionRequest.studentAssignmentId` becomes optional when `dailyGoalId` / `targetDateVn` is set, updating `unique_pending_per_student_assignment` to `partialFilterExpression: { status: 'pending', studentAssignmentId: { $type: 'objectId' } }`. `GET /extensions/extendable-days` and `POST /extensions/day` include dates with active `penaltyOnMiss` Daily Goals even when `0` `StudentAssignment`s are due on that date, waiving that date's Daily Goal penalty under the same 1 monthly quota.
5. **Prototype Screen Reference (Builder Call):**
   - All 21 prototype screens' copy, tokens, scenarios, and layouts were extracted directly from the live `canvas.json` / `.dc.html` artifact, with live browser DOM verification available on demand during each wave.

### Technical Constraints
- **Timezone:** All business dates, streak days, monthly resets (extensions & penalties), daily goal `23:59` cutoffs, and lesson windows use `Asia/Ho_Chi_Minh` (`UTC+7`).
- **Typography:** Load `Geist` (primary geometric numerals & Latin UI) paired with `Be Vietnam Pro` fallback (`next/font/google`) so Vietnamese diacritics render cleanly at every weight (`400..700`).
- **Geometry & Chamfer:** `border-radius: 0` across cards, tables, inputs, modals, and badges (`1px solid var(--border-subtle)`), paired with bottom-right chamfer (`clip-path`) tokens:
  - `32px` chamfer: Dark Hero / Score banners (`#17161C` / `#211E2C`, with `#5538EE` diagonal corner accent)
  - `16px` chamfer: Major feature/action cards
  - `8px` chamfer: Active sidebar nav links, primary CTA buttons, user monogram avatars
  - `6px` chamfer: `40×40` question matrix cells and compact badges
- **Three Display Themes (`data-theme` / root class):**
  1. `light` (*Sáng*): `--surface-page: #F5F5F5`, `--surface-card: #FFFFFF`, `--text-primary: #000000`, `--text-secondary: #47454F`, `--text-muted: #66636F`, `--border-subtle: #E2E0E8`, `--border-input: #C9C7D1`, `--brand-primary: #5538EE`, `--surface-muted: #ECE9FD`, `--sidebar-bg: #000000`, `--night-card: #17161C`.
  2. `dark` (*Tối*): `--surface-page: #0E0D12`, `--surface-card: #19181F`, `--text-primary: #F3F2F7`, `--text-secondary: #C9C6D3`, `--text-muted: #9E9AA8`, `--border-subtle: #2D2B35`, `--border-input: #3E3B4D`, `--brand-primary: #5538EE`, `--accent-primary: #B3A6FF`, `--surface-muted: #29224F`, `--sidebar-bg: #000000`, `--night-card: #211E2C`.
  3. `eye` (*Bảo vệ mắt* — Warm Sepia): `--surface-page: #F1E8D3`, `--surface-card: #FAF4E6`, `--text-primary: #2E2418`, `--text-secondary: #54463A`, `--text-muted: #756554`, `--border-subtle: #E3D6BA`, `--border-input: #CFC0A1`, `--brand-primary: #6A4BC4`, `--accent-primary: #5336A8`, `--surface-muted: #EAE0CA`, `--sidebar-bg: #2A2017`, `--night-card: #2A2017`.

---

## 4. Approaches Considered & Chosen Delivery Strategy

1. **Approach 1 (Chosen) — Master Spec + 6 Vertical Full-Stack Waves:** Lock the unified design tokens, MongoDB schemas, and API contracts for all 21 screens upfront in this document, commit Wave 0 (`Main` Exam Result screen), and execute Waves 1–6 as vertical full-stack slices (Backend + Zod/Types + Mock Router + Frontend + Tests per wave). *Chosen because every wave produces working, end-to-end verifiable software without destabilizing existing 875+ tests.*
2. **Approach 2 (Rejected) — Horizontal Backend-All-First then Frontend-All-Second:** Delays visual verification for half the project and risks repeated DTO/Zod churn when integrating 20 screens afterward.
3. **Approach 3 (Rejected) — UI-First with Temporary Fake State then Backend Backfill:** Forces touching every Frontend screen twice and risks missing RBAC/concurrency constraints in UI state assumptions.

---

## 5. Full-Stack Architecture Across Waves 0–6 (All 21 Screens)

### Wave 0 — Baseline Commit (Screen 1/21)
- **Screen 1 (`Main.dc.html` — `/student/exam/[attemptId]/result`):** Already implemented and passing `582/582` Backend unit tests + `293/293` Frontend tests in the current working tree. Stage and commit cleanly (excluding unrelated trailing whitespace in `docs/full-system-audit/SYSTEM_RETEST_8eebc53_2026-12-12.md`). Cross-links to Wrong-Only Retry (`?retryWrong=1`), In-Room Review (`?view=review`), and Listening-to-Dictation will activate automatically as Waves 4 & 6 land.

---

### Wave 1 — Global RISE 4.0 Design System, App Shell & 3 Display Themes
- **Theme Engine (`frontend/src/components/theme/theme-provider.tsx`, `frontend/src/app/globals.css`):**
  - Expand `ThemePreference` to `"light" | "dark" | "eye" | "system"` and `ResolvedTheme` to `"light" | "dark" | "eye"`.
  - Apply `html.dark` for `dark`, `html.eye` for `eye`, and `data-theme="light|dark|eye"` on `document.documentElement` (`colorScheme: "dark"` for `dark`, `"light"` for `light` and `eye`).
  - Add `.exam-eye-room` alongside `.exam-light-room` and `.exam-dark-room` so the CBT Exam Room also supports instant 3-way theme switching (`Sáng | Tối | Bảo vệ mắt`).
  - Update Tailwind/CSS utilities and shared UI primitives (`button.tsx`, `card.tsx`, `badge.tsx`, `input.tsx`, `select.tsx`, `modal.tsx`, `drawer.tsx`, `tabs.tsx`) to `0px` corners + RISE 4.0 borders and chamfer classes (`rise-chamfer-32`, `rise-chamfer-16`, `rise-chamfer-8`, `rise-chamfer-6`) while supporting `eye` sepia tokens automatically via CSS variables.
- **App Shell (`app-shell.tsx`, `portal-shell.tsx`, `sidebar.tsx`, `header.tsx`, `roles.ts`):**
  - **Left Sidebar (`232px` fixed, `#000000` / `--sidebar-bg`, full viewport height):**
    - Top: white `<RiseLogo tone="light" />`.
    - Grouped navigation matching Prototype labels:
      - *Student:* `Tổng quan` (ungrouped top), **Lớp học** (`Lịch học`, `Khóa học`), **Luyện tập** (`Bài tập`, `Luyện thi IELTS`, `Nghe chép`, `Sổ từ vựng`), **Hạn nộp** (`Xin gia hạn`, `Điểm phạt`), plus compact utility access (`Góp ý`, `Hồ sơ`).
      - *Teacher:* `Tổng quan` (ungrouped top), **Lớp học** (`Lịch dạy`, `Khóa học`, `Học viên`), **Bài tập** (`Giao bài tập`, `Đề thi thử` -> `/teacher/mock-exams`, `Chấm bài dịch`, `Duyệt gia hạn` -> `/teacher/extensions`), **Ngân hàng đề** (`Đề Reading, Listening` -> `/teacher/question-bank`, `Bài nghe chép` -> `/teacher/dictation`).
      - *Admin:* Preserved `Vận hành` & `Hệ thống` groups in the identical RISE 4.0 shell.
    - Bottom Footer: Chamfered monogram avatar (`MA`, `AK`, etc.), full name, active course/class count subtitle, profile link & logout action.
  - **In-Main Topbar (`max-width: 1640px`, responsive padding):**
    - Instant inline Global Search input (`height: 44px`, `max-width: 440px`, `Ctrl+K` focus shortcut) with live dropdown results searching portal navigation routes + loaded courses/assignments/practice tests.
    - 3-way segmented Theme Switcher (`Sáng` | `Tối` | `Bảo vệ mắt`).
    - Notification bell link with square `#5538EE` unread counter badge.

---

### Wave 2 — Dashboards, Courses, Students & Study Streak Heatmap (Screens 2, 12, 13, 15, 16)
- **Backend Changes:**
  - `StudentProfile` (`student-profile.schema.ts`): add optional `@Prop({ min: 0, max: 9, validate: IELTS_HALF_BAND_VALIDATOR }) entryBand?: number;` (editable by teacher/admin on student profile; falls back to earliest placement/full test band or `currentBand` when unset).
  - `StudySessionsService` (`study-sessions` module) & `DashboardService`:
    - Add `GET /study-sessions/streak-heatmap?month=YYYY-MM` (and embed summary in `GET /dashboard/student`): computes from `student_study_daily` (and submitted attempts/dictation activity dates in `Asia/Ho_Chi_Minh`) `currentStreakDays`, `recordStreakDays`, `totalStudyDays`, and per-day cells for the requested month (`studySeconds`, intensity `0 | 1 | 2 | 3`, `hasMockExam`, `hasCancelledLesson`, `isToday`).
    - Extend `GET /dashboard/student`: returns personalized hero summary (`dueTodayCount`, `remainingExtensionQuota`, `activeMonthPenaltyPoints`, active course lesson progress `completedLessons/totalLessons`, `entryBand -> currentBand -> targetBand`, skill band estimates `listeningBand` & `readingBand`, next lesson with `canJoinMeet` unlocking 15 minutes before `startAt` + next 4 upcoming lessons, urgent todo items sorted by nearest deadline, and active `todayDailyGoals` placeholder/hook populated once Wave 5 lands).
    - Extend `GET /dashboard/teacher`: adds `atRiskStudents` (`Học viên cần chú ý` — flags enrolled students matching any of: `OUT_OF_EXTENSIONS` `3/3` used this month, `REPEATED_FAIL` ≥3 failed attempts on an active assignment, `HIGH_ABSENCE` ≥3 absences in a course, or `DUE_SOON` unfinished homework due in `< 12h`), `unscheduledNextWeekCourses` warning, `classBandDistribution` (`5.0, 5.5, 6.0, 6.5, 7.0+` counts & class average `entryBand -> currentBand -> targetBand`), and active mock exam summary hook.
    - Extend `GET /users/teacher/students` (or `CoursesService` / `DashboardService` teacher student roster endpoint): returns 7-column student metrics (`currentStreakDays`, enrolled classes, `entryBand -> currentBand -> targetBand`, current month passed/total assignments, course absences count, current month active penalty points, current month extension quota `used/3`) + student detail drawer data with inline penalty reversal trigger.
- **Frontend Screens:**
  - **Screen 2 (`TongQuan` — `/student/dashboard`):** Row 1 Dark Hero Card + `Chuỗi ngày học` monthly heatmap with `< / >` month navigation; Row 2 `Việc cần làm` (sorted by deadline + `Mục tiêu hôm nay` sub-block) + Dark `Buổi học tiếp theo` card (15-min Meet gate + `Sau đó` 4 lessons); Row 3 `Kết quả gần đây` + `Lộ trình đến band` horizontal skill bars.
  - **Screen 12 (`KhoaHoc` — `/student/courses`):** Grouped `Đang học` cards (lesson progress `X/Y buổi`, Band roadmap `Đầu vào → Hiện tại → Mục tiêu`, 4-column info strip `Giảng viên | Lịch học | Nội dung | Điểm danh`, upcoming 3 course events + quick CTAs), `Sắp khai giảng` (countdown days), `Đã hoàn thành`.
  - **Screen 13 (`GVTongQuan` — `/teacher/dashboard`):** Black Teacher Hero Card + `Học viên cần chú ý` card; Row 2 `Việc cần làm` + Dark `Buổi dạy tiếp theo` card (`Vào lớp` + `Báo nghỉ buổi này`); Row 3 `Bài giao gần đây` (`X/Y đạt`) + Class Band distribution chart.
  - **Screen 15 (`GVKhoaHoc` — `/teacher/courses`, `/teacher/courses/new`, `/teacher/courses/[id]`):** Filter pills (`Tất cả | Đang dạy | Chờ phê duyệt | Sắp khai giảng | Đã kết thúc`), class code/progress/average Band/next-event cards, `Tạo khóa học` (`PENDING_APPROVAL` workflow preserved).
  - **Screen 16 (`GVHocVien` — `/teacher/students` & drawer/detail):** Class filter pills + search + 7-column RISE 4.0 table + `Hồ sơ` slide-over drawer showing streak, band progress, homework, absences, extensions, and one-click penalty reversal.

---

### Wave 3 — 1-Click Attendance, Unified Calendar & Monthly Penalty Ledger (Screens 10, 11, 14)
- **Backend Changes:**
  - `Lesson` (`lesson.schema.ts`) & `LessonsService`:
    - Add `@Prop({ type: [Types.ObjectId], ref: 'User', default: [] }) absentStudentIds: Types.ObjectId[];`
    - Add `@Prop() attendanceUpdatedAt?: Date;`, `@Prop({ type: Types.ObjectId, ref: 'User' }) attendanceUpdatedBy?: Types.ObjectId;`
    - Add `@Prop({ trim: true }) cancelReason?: string;`, `@Prop({ type: Types.ObjectId, ref: 'Lesson' }) makeupForLessonId?: Types.ObjectId;`
    - **1-Click Attendance Rule:** For any non-cancelled lesson whose `endAt <= now` (or explicitly marked `COMPLETED`), all active enrolled students at lesson time are **Present by default** unless their `userId` is in `absentStudentIds`.
    - `PUT /lessons/:id/attendance` (`{ absentStudentIds: string[] }`, teacher owner or admin): validates enrolled student IDs, updates `absentStudentIds`, marks past scheduled lesson `COMPLETED`, writes audit log. Student absence **never** creates a `PenaltyTransaction`.
    - `POST /lessons/:id/cancel` (`{ reason?: string, makeupStartAt?: string, makeupEndAt?: string, makeupTitle?: string }`, teacher owner or admin): sets lesson `status = CANCELLED`, `isManuallyEdited = true`, `cancelReason`, clears `absentStudentIds` (teacher-cancelled sessions never count as student absences!), and optionally creates a linked makeup `Lesson` (`makeupForLessonId = lesson._id`) in the same transaction.
  - `PenaltiesService` (`penalties` module):
    - Extend `GET /penalties/my` (or add `GET /penalties/my-summary?month=YYYY-MM`): returns current Vietnam month active penalty points (`activeMonthPoints`), `monthlyRecordedCount`, `monthlyReversedCount`, `nextResetDateVn` (`01/MM/YYYY`), monthly transaction list (with `reversedByName`, `reversedAt`, `reversalReason`, and `studentAssignment` retake link), **plus** `courseAttendance` summary across enrolled courses (`attendedCount`, `completedLessonCount`, `absentCount`, `cancelledCount`, recent lesson attendance pills distinguishing `+1 buổi vắng` vs `Nghỉ`). Historical penalty ledger remains intact in MongoDB; student headline counter scopes to the current Vietnam calendar month (`createVnMonthBounds`).
  - Unified Calendar (`LessonsService` / `Calendar` endpoints):
    - Provide unified student & teacher calendar feed (`?from=ISO&to=ISO`) combining: (1) `LESSON` items (with `meetUnlocked: now >= startAt - 15m && now <= endAt + 30m`, attendance state, cancel/makeup badges), (2) `ASSIGNMENT_DEADLINE` items (with submission/pass state & CTA), and (3) `MOCK_EXAM` items (from Wave 6 `mock_exam_sessions`, returning `[]` until created).
- **Frontend Screens:**
  - **Screen 10 (`DiemPhat` — `/student/penalties`):** Monthly headline card (`X điểm phạt đang tính · tháng MM`, reset notice `01/MM/YYYY`) + `Các lần ghi nhận` list (showing active `+1 Đang tính` with `Làm lại` CTA and `+1 Đã hoàn tác` with teacher name & reason) + `Điểm danh` per-course attendance card (`Buổi vắng không tính điểm phạt. Buổi giảng viên cho nghỉ không tính vắng.`).
  - **Screen 11 (`LichHoc` — `/student/calendar`):** Top dual cards (`Buổi học tiếp theo` with 15-min Meet unlock + `Chuỗi ngày học` weekly check strip & absences) + Weekly / Monthly switcher (`Lịch tuần` / `Lịch tháng`) merging `Buổi học`, `Đề thi thử`, and `Hạn nộp bài` + day-filter & `Trong tuần` action list.
  - **Screen 14 (`GVLichDay` — `/teacher/calendar`):** Top dual cards (`Buổi dạy tiếp theo` with `Báo nghỉ buổi này` & makeup scheduling modal + **1-Click `Điểm danh buổi gần nhất`** student pill grid where tapping a student toggles Present/Absent immediately) + Weekly / Monthly teacher calendar combining classes, 1:1 sessions, mock exams, and assignment deadlines.

---

### Wave 4 — CBT Exam Room 2.0 & Question Bank Versioning (Screens 3, 20)
- **Backend Changes:**
  - **Question Bank Purpose & Versioning (`exam-test.schema.ts`, `exam-tests.service.ts`):**
    - Add `ExamTestPurpose` enum (`ASSIGNMENT = 'ASSIGNMENT'`, `PRACTICE = 'PRACTICE'`, `FORECAST = 'FORECAST'`, `MOCK_EXAM = 'MOCK_EXAM'`, default `'PRACTICE'`), `@Prop({ trim: true }) forecastQuarter?: string;`, `@Prop({ type: [String], default: [] }) forecastImageUrls: string[];`.
    - Add `ExamTestDraftSnapshot` (`title`, `subtitle`, `description`, `difficulty`, `tags`, `purpose`, `forecastQuarter`, `forecastImageUrls`, `examPreset`, `allowedModes`, `passScore`, `fullDurationSeconds`, `translationEnabled`, `parts`, `updatedAt`) + `@Prop({ required: true, default: 1, min: 1 }) editRevision: number;` and `@Prop({ type: Object }) draft?: ExamTestDraftSnapshot;`.
    - **Versioning Lifecycle:** Editing a `PUBLISHED` `ExamTest` via `PATCH /exam-tests/:id` (without `publish: true`) stores edits into `test.draft` and increments `editRevision`, leaving live `test.parts` and `test.version` untouched so ongoing student attempts and already-assigned homework snapshots keep using `vN`. Calling `POST /exam-tests/:id/publish` promotes `draft` to live fields, clears `draft`, and increments `version` (`vN -> v(N+1)`), while storing previous published snapshots in a bounded `versionSnapshots` array (or preserving attempt grading via stored `exerciseVersion`) so in-flight `exerciseVersion < test.version` attempts continue grading against their exact starting question set! Teacher list/detail returns `activeVersion: test.version`, `hasDraft: Boolean(test.draft)`, `draftVersion: test.draft ? test.version + 1 : null`, and usage count.
  - **CBT Exam Room 2.0 (`exam-attempt.schema.ts`, `exam-attempts.service.ts`):**
    - Add `@Prop({ type: Types.ObjectId, ref: 'ExamAttempt' }) retryFromAttemptId?: Types.ObjectId;` and `@Prop({ type: [String], default: [] }) lockedCorrectQuestionIds: string[];`.
    - **Wrong-Only Retry (`POST /exam-attempts` with `retryFromAttemptId` or `retryWrongOnly: true`):**
      - Finds the student's latest submitted, **unpassed** (`passed === false`) attempt for the same `(testId, mode, partId, studentAssignmentId)` and same `exerciseVersion` (if test version changed since, falls back cleanly to a full attempt with an informative flag).
      - Computes which questions in `scopeQuestionIds` were answered **correctly** in that prior attempt, pre-populates only those correct answers into `savedAnswers`, and records their question numbers in `lockedCorrectQuestionIds` (never exposing answers for wrong/blank questions!).
      - During `PUT /exam-attempts/:id/answers`, any client mutation targeting a key in `lockedCorrectQuestionIds` is ignored/preserved at its locked value so previously correct answers cannot be accidentally overwritten. On `POST /submit`, grades all `scopeQuestionIds` (locked correct + newly answered wrong/blank questions) against the pass threshold (`Band 6.5` / `passScore`).
    - **Untimed Practice Toggle:** `POST /exam-attempts` accepts optional `untimed?: boolean`; allowed for standalone practice (and assignments without strict timer), setting `durationSeconds = 0` and leaving `expiresAt` unset.
    - **Listening Attempt Ordinal (`attemptNumber` on active attempt payload):** `GET /exam-attempts/:id` returns `attemptOrdinal` (`1` on first attempt in scope, `>= 2` on retakes) so Listening enforces strict non-seek continuous playback on `attemptOrdinal === 1` (when `strictFirstListen` / exam mode applies) and unlocks `-5s / +5s / scrub bar / volume` on `attemptOrdinal >= 2` (with an explicit toggle in practice mode).
- **Frontend Screens:**
  - **Screen 3 (`PhongThi` — `/student/exam/[attemptId]`):**
    - Black RISE 4.0 CBT Header: `<RiseLogo />` + Test title + Student name & `Lần N` | Center live countdown timer (`⏱ MM:SS còn lại` or `Không giới hạn giờ`; in `?view=review` mode when unlocked, transforms into **`7.0 Band [Đạt] ▾`** button opening the compact **Score Ring Popover**) | Right controls: **3-way Theme Switcher (`Sáng / Tối / Bảo vệ mắt`)**, `Lưu và thoát`, **`Ghi chú [N]`** drawer toggle, and chamfered `#5538EE` **`Nộp bài`** CTA.
    - Sub-header: Part instruction + autosave timestamp (`Đã tự lưu lúc HH:mm`).
    - **3 Operating Modes in `/student/exam/[attemptId]`:**
      1. *Standard Attempt:* Full scope editable.
      2. *Wrong-Only Retry (`lockedCorrectQuestionIds.length > 0`):* Previously correct questions display a compact `Đã đúng ở lần trước · Đã khóa` badge and read-only answer; bottom navigator marks locked-correct squares distinctly and `Câu trước / Câu sau` jumps across remaining editable wrong/blank questions.
      3. *In-Room Review (`?view=review`, gated on `canViewAnswers` from `getReview()`):* Renders the exact 2-pane CBT room in read-only review mode — wrong choices shown struck-through with `[Sai]`, correct answers bolded, collapsible **`Giải thích ▾`** beneath each question, and clickable passage reference highlight.
    - **Collapsible Right-Side `Ghi chú [N]` Drawer:** Lists all active Reading highlights & notes across passages (quote snippet, note text, click to switch passage & scroll smoothly to mark, inline `Sửa` / `Xóa`).
    - **Inline `Matching Headings` Dropzones:** When a Reading passage has a `MATCHING_HEADINGS` question group, paragraphs labeled `A, B, C...` (or `[Paragraph A]`) render HTML5 drag-and-drop + click-to-assign heading dropzones (`[Q] Kéo hoặc chọn tiêu đề vào đây`) synchronized bidirectionally with the right-pane question group!
    - **Bottom Fixed Navigator:** Part tabs (`Part 1 8/13`, `Part 2 0/13`...), square chamfered question buttons (answered lilac, active thick black border, flagged top-right square dot, locked-correct subtle check), `⚑ Đánh dấu câu X`, and `< / >` navigation.
    - Wire Screen 1 (`Main` Result Page) CTAs: `Làm lại câu sai` triggers `POST /exam-attempts` with `retryWrongOnly: true`; `Xem lại bài làm` links to `/student/exam/${attemptId}?view=review`.
  - **Screen 20 (`GVKhoDe` — `/teacher/question-bank` & editors):**
    - Top header CTAs: `Ghép Full Test` + `Tạo đề mới`.
    - Dual filter bars: Purpose (`Tất cả | Bài tập | Đề luyện tập | Đề dự đoán | Đề thi thử`) + Skill (`Tất cả | Listening | Reading`) + search input.
    - Purpose & Forecast fields (`purpose`, `forecastQuarter`, `forecastImageUrls`) in test editor.
    - Version badge on each row (`v3 đang dùng` or `v3 đang dùng · có nháp v4`) with `Lưu bản nháp` vs `Xuất bản phiên bản mới` in editor.

---

### Wave 5 — Assignments, Daily Goals & Parallel Extensions (Screens 4, 9, 17 + `/teacher/extensions`)
- **Backend Changes:**
  - **Daily Goals (`daily-goal.schema.ts`, `DailyGoalsModule`):**
    - New collection `daily_goals` (registered in `script-models.util.ts` and verified in `schemas-integrity.spec.ts`):
      - `courseId: ObjectId`, `assignedBy: ObjectId`, `type: 'DICTATION' | 'RETRANSLATION'`, `title: string`, `dictationExerciseId?: ObjectId`, `examTestId?: ObjectId`, `passageId?: string`, `dailyTargetCount: number` (e.g. `10` sentences/day or `1` paragraph/day), `startDateVn: string` (`YYYY-MM-DD`), `endDateVn: string` (`YYYY-MM-DD`), `penaltyOnMiss: boolean` (default `true`), `status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED'`.
    - Progress computation (`GET /daily-goals/student/today` & `GET /daily-goals/teacher?courseId=`):
      - For `DICTATION`: counts distinct sentences newly completed accurately by the student on `todayVn` (`00:00–23:59` `Asia/Ho_Chi_Minh`, tracked via `completedAt` timestamp per `DictationSentenceStat`).
      - For `RETRANSLATION`: checks paragraph/passage translation submitted on `todayVn` (assigning daily paragraph ordinal `((dayOffset) % totalParagraphs) + 1` when `dailyTargetCount === 1`).
      - `DeadlinesService`: evaluates ended previous `dateVn` active `penaltyOnMiss` goals after `23:59` `Asia/Ho_Chi_Minh` (skipping dates before `course.startAt` and dates covered by an approved full-day extension), recording at most 1 idempotent penalty (`idempotencyKey: daily_goal:<goalId>:<studentId>:<dateVn>`).
  - **Parallel Homework Extensions (`extension-request.schema.ts`, `extensions.service.ts`):**
    - Add optional fields to `ExtensionRequest`: `@Prop({ trim: true }) batchGroupId?: string;`, `@Prop({ trim: true }) targetDateVn?: string;`, `@Prop({ type: String, enum: ['AUTO_QUOTA', 'MANUAL_REVIEW'], default: 'AUTO_QUOTA' }) approvalMode?: 'AUTO_QUOTA' | 'MANUAL_REVIEW';`, and make `reason` optional (`default: ''`) when `approvalMode === 'AUTO_QUOTA'`.
    - **Monthly Auto-Quota Counting:** Count distinct `AUTO_QUOTA` `APPROVED` batches (`batchGroupId ?? String(_id)`) in the current Vietnam month (`createVnMonthBounds`). Monthly limit = `3` auto-quota uses (configurable via `system_settings`, default `3`).
    - **New Endpoint `POST /extensions/day` (`{ dateVn: 'YYYY-MM-DD', extendDays: 1..7, reason?: string, requestManualReview?: boolean }`):**
      - Finds all active enrolled `StudentAssignment` items for the student whose current effective deadline falls on `dateVn` (or whose assigned day is `dateVn`, e.g. `06:00` next-morning homework belonging to study day `dateVn` — specifically matches items grouped under `dateVn` and returns preview via `GET /extensions/extendable-days`), excluding already-overdue (`effectiveDeadlineAt <= now`) and already-passed items.
      - `extendDays` validated in `1..7`.
      - **Branch A (`usedAutoQuotas < 3` and `!requestManualReview`):** In one MongoDB transaction, creates `ExtensionRequest` docs (`status: APPROVED`, `approvalMode: 'AUTO_QUOTA'`, shared `batchGroupId`), updates `StudentAssignment.extendedDeadlineAt = currentEffectiveDeadline + extendDays * 24h`, syncs active `ExamAttempt.expiresAt` if needed, and returns remaining quota (`3 - (usedAutoQuotas + 1)`).
      - **Branch B (`usedAutoQuotas >= 3` or `requestManualReview === true` — Parallel Manual Flow):** Requires non-empty `reason` (max 500 chars), creates `PENDING` `ExtensionRequest` docs (`approvalMode: 'MANUAL_REVIEW'`, shared `batchGroupId`), notifies course teacher, and appears in `/teacher/extensions` where teacher can approve/reject the entire day batch or individual request in 1 click!
    - Existing `POST /extensions` (single `studentAssignmentId`) remains 100% supported and also participates cleanly in the parallel quota/manual model.
  - **Teacher Unscheduled Next-Week Detector (`AssignmentsService`):**
    - `GET /assignments/schedule-health` (or included in `GET /assignments` metadata): identifies active/upcoming teacher courses having `0` assignments scheduled/open for next Monday–Sunday (`Asia/Ho_Chi_Minh`).
- **Frontend Screens:**
  - **Screen 4 (`DanhSachBai` — `/student/assignments`):** Big `Bài tập hôm nay` card (`Hôm nay còn X bài tập`, top-right `Xin gia hạn cả ngày` CTA, lilac `Mục tiêu hôm nay` segmented progress bar `X/Y đã hoàn thành` + daily dictation/translation goals, square-checkbox rows), `Quá hạn` (`vẫn làm lại được`), `Sắp tới` (next 3 days by date), and collapsible `Bài các ngày trước (N)`.
  - **Screen 9 (`XinGiaHan` — `/student/extensions`):** Monthly quota card (`X lượt tự duyệt còn lại · tháng MM`, reset `01/MM/YYYY`) + 3-step **`Xin gia hạn cả ngày`** form (`1 · Chọn ngày cần gia hạn` day cards -> `2 · Gia hạn thêm` `1/2/3/5/7 ngày` with live old-vs-new deadline preview table -> `3 · Lý do & Xác nhận`). When auto-quota `> 0`, primary CTA reads `Gửi yêu cầu · tự duyệt ngay (dùng 1 lượt)`; when auto-quota `=== 0` (or student switches to *Xin giảng viên duyệt thêm / chọn bài lẻ*), seamlessly submits to the **Parallel Teacher Manual Review** flow (`Gửi giảng viên xét duyệt`)! Bottom section shows monthly extension history (`Tự duyệt` & `Giảng viên duyệt`).
  - **Screen 17 (`GVGiaoBai` — `/teacher/assignments` & `/teacher/assignments/new`):** Smart warning banner when next week has `0` scheduled assignments (`Giao bài cho tuần này` pre-fills next week), **`Mục tiêu mỗi ngày`** section + `Giao mục tiêu` modal (Dictation `N câu/ngày` or Re-translation `1 đoạn/ngày`), and 3 status groups (`Đang mở | Đã lên lịch | Đã đóng`) with class pass counters (`7/12 đạt`).
  - **Preserved Parallel Screen (`/teacher/extensions`):** Restyled to RISE 4.0, grouping full-day `batchGroupId` requests cleanly so teachers can approve/reject manual requests in one click.

---

### Wave 6 — Practice Hub, Forecast, 90-Min Mock Exams, Dictation 2.0, Paragraph `A-B-C` Translation & Web Vocab Notebook (Screens 5, 6, 7, 8, 18, 19, 21)
- **Backend Changes:**
  - **Scheduled 90-Min Combined Mock Exams (`mock-exam-session.schema.ts`, `MockExamsModule`):**
    - New collection `mock_exam_sessions` (registered in `script-models.util.ts` and verified in `schemas-integrity.spec.ts`):
      - `title: string`, `courseId?: ObjectId` (optional for global placement/practice mock, required for class periodic mocks), `createdBy: ObjectId`, `milestoneType: 'PLACEMENT' | 'PERIODIC' | 'FINAL'`, `milestoneOrder: number`, `listeningTestId: ObjectId`, `readingTestId: ObjectId`, `listeningDurationSeconds: number` (default `1800` = 30m), `readingDurationSeconds: number` (default `3600` = 60m), `opensAt?: Date` (`null` = always open, e.g. `Test đầu vào`), `closesAt?: Date`, `answersUnlockAt?: Date`, `requiresPlacement: boolean` (default `true` for `PERIODIC` / `FINAL`), `status: 'SCHEDULED' | 'LIVE' | 'CLOSED' | 'ARCHIVED'`.
    - New collection or embedded sub-tracking `mock_exam_participations` (registered in `script-models.util.ts` if standalone collection, or `mock_exam_attempts` linking `studentId`, `sessionId`, `listeningAttemptId`, `readingAttemptId`, `startedAt`, `completedAt`, `listeningBand`, `readingBand`, `overallBand`):
      - Enforces window (`opensAt <= now <= closesAt` when scheduled) and Placement gate (if `requiresPlacement` and course/platform has an active `PLACEMENT` mock not yet completed by `studentId`, returns `403 PLACEMENT_REQUIRED` with `placementSessionId`).
      - Orchestrates back-to-back flow: starts 30m Listening `ExamAttempt` -> on Listening submit, immediately starts/transitions to 60m Reading `ExamAttempt` -> computes combined Listening + Reading Band score; locks answer review until `answersUnlockAt` (if set and in the future).
      - Teacher Live Monitor (`GET /mock-exams/:id/monitor`): returns real-time counts (`submittedCount`, `inProgressCount`, `notStartedCount`), per-student live phase (`Chưa vào | Đang thi Listening | Đang thi Reading | Đã nộp · Band X.Y`), and course milestone timeline (`Test đầu vào -> Thi thử 1..4 -> Cuối khóa` with class average Band).
  - **Dictation 2.0 (`dictation-exercise.schema.ts`, `dictation-progress.schema.ts`, `dictation.service.ts`):**
    - Add to `DictationExercise`: `kind: 'LISTENING_SECTION' | 'FULL_TEST' | 'SHORT_DRILL'` (default `'LISTENING_SECTION'`), `sourceExamTestId?: ObjectId`, `sourcePartId?: string`, `sectionLabel?: string` (or `sectionOrdinal?: number` on `DictationSentence` for multi-section Full Test dictation).
    - Add to `DictationSentenceStat`: `skipped?: boolean` and `completedAt?: Date` (used by Wave 5 Daily Goals to count sentences completed on `todayVn`).
    - **Skip & 80% Exercise Completion Rule:**
      - Student can press `Alt+Shift` (`skip: true` on sentence stat) to skip a sentence immediately (marks sentence `skipped: true, incomplete: true, completed: false` and advances to next sentence, same as 50-listen lock).
      - Sentence credit remains **100% exact match only** (`completed === true && !incomplete && !skipped`).
      - Exercise `isCompleted` becomes `true` once all sentences are resolved (or `completedCount / totalSentences >= 0.8` — specifically: exercise passes/completes when `completedCount >= Math.ceil(totalSentences * 0.8)` and the student reaches the end of the exercise, matching Prototype copy *"Câu chỉ được tính khi chép đúng toàn bộ; bài xong khi đúng từ 80% số câu"*).
    - **Teacher Auto-Create & `>25`-Word Sentence Splitter:**
      - `POST /dictation/from-listening` (`{ examTestId, partId? }`): parses `ExamPart.transcript` (stripping `[mm:ss]` / `[Q12]` markers while capturing `[mm:ss]` timestamps into `startTime`/`endTime` when present!), links `ExamPart.audioAssetId` / `audioPlaybackUrl`, and creates a `DictationExercise`.
      - `POST /dictation/:id/sentences/:sentenceId/split` (or editor helper + backend validation metadata `longSentenceCount` for sentences with `wordCount > 25`): splits a `>25`-word sentence cleanly at the nearest natural clause boundary (comma, semicolon, conjunction, or midpoint) and interpolates `startTime`/`endTime` proportionally if audio timestamps exist.
  - **Paragraph `A-B-C` Bilingual Translation (`translation-submission.schema.ts`, `reading-translations.service.ts`, `translations.service.ts`):**
    - Add `@Prop({ type: [{ key: String, sourceHtml: String, translatedText: String }], default: undefined }) segments?: Array<{ key: string; sourceHtml: string; translatedText: string }>;` and `@Prop({ type: String, enum: ['APPROVED', 'NEEDS_REVISION'] }) verdict?: 'APPROVED' | 'NEEDS_REVISION';`.
    - Helper `extractPassageParagraphSegments(contentHtml)`: splits passage HTML into labeled paragraphs (`A, B, C...`). Student can translate paragraph-by-paragraph (`segments`) or full text (`translatedText` auto-joined for backward compatibility with `minTranslationWords`).
    - **Immediate Sample Unlock (User Rule):** As soon as `status` is `SUBMITTED` or `REVIEWED`, `sampleTranslationHtml` is returned immediately to the student.
    - Teacher `PATCH /translations/:id/review` accepts `{ verdict: 'APPROVED' | 'NEEDS_REVISION', teacherComment?: string }`, marks `REVIEWED`, and notifies the student (if `NEEDS_REVISION`, student can revise and resubmit).
  - **Web-Native Vocabulary Notebook (`vocabulary.service.ts`):**
    - Extend `GET /vocabulary/notebook` response metadata with `{ summary: { totalCount, learningCount, masteredCount, savedTodayCount } }` and support `search` + `status` filtering with `createdAt` descending order for `Asia/Ho_Chi_Minh` day grouping.
- **Frontend Screens:**
  - **Screen 5 (`SoTuVung` — `/student/vocab-notebook`):** RISE 4.0 summary card (`Từ bạn đã lưu: X từ`, breakdown `Đang học · Đã thuộc · Hôm nay`) + search input + status filter pills (`Tất cả | Đang học | Đã thuộc`) + `Theo ngày lưu` grouped sections (`Hôm nay · Thứ ...`, etc.) with clean columns: **Từ vựng + IPA/POS** | **Nghĩa & Ngữ cảnh trong bài** | **Nguồn bài (clickable)** | **Giờ lưu (`HH:mm`)** | **`Đang học / Đã thuộc` toggle badge** | **`Xóa`** (zero Google Sheets buttons).
  - **Screen 6 (`LuyenThi` — `/student/practice`):** Top `Đang làm dở` resume banner + search + 3 tabs:
    1. `Đề luyện tập` (Listening & Reading tables, best score badge, quick `Nghe chép` button on Listening rows, slide-over `Chi tiết đề` drawer to pick Full vs Part and Timed vs Untimed).
    2. `Đề dự đoán` (Forecast tests by quarter + modal/drawer `Xem ảnh dự đoán`).
    3. `Đề thi thử` (Scheduled 90-min combined L+R mock exams, Placement Test gate notice & CTA when placement not yet completed, countdown before `opensAt`, `Vào thi` when live).
  - **Screen 19 (`GVThiThu` — `/teacher/mock-exams`):** `Tạo đề thi thử` modal/form (select course, milestone type `Đầu vào / Định kỳ / Cuối khóa`, Listening test + Reading test, open/close window, answer unlock time) + real-time **Live Monitor** card (`X đã nộp | Y đang thi | Z chưa vào thi` + per-student modal) + course exam milestone timeline (`Test đầu vào → Thi thử 1..4 → Cuối khóa` + class scoreboard).
  - **Screen 7 (`NgheChepKho` — `/student/dictation`):** Rule subtitle (`80%` completion rule), `Mục tiêu hôm nay` card (when teacher assigned a daily dictation goal), filter pills (`Tất cả | Từ bài đã làm | Full Test | Câu ngắn`), 5-column RISE 4.0 table.
  - **Screen 8 (`NgheChep` — `/student/dictation/[exerciseId]`):** Daily goal progress strip, keyboard-first bar (`[Enter]` check, `[Enter] lần 2` next + autoplay selector `Tắt | 1 lần | 2 lần | 3 lần`, `[Tab]` replay, `[Alt + Shift]` skip), Section selector for `FULL_TEST`, upper `Đoạn đã chép` box (automatically hidden when `kind === 'SHORT_DRILL'`), lower `Câu đang chép` box with 10/20/30/40/50 cumulative hints.
  - **Screen 21 (`GVNgheChep` — `/teacher/dictation` & editor):** 2 tabs (`Từ bài Listening` with 1-click import from Listening tests & `Bài câu ngắn` creator), table showing class progress and **`N câu quá dài`** warning badge, expandable sentence list flagging sentences `> 25 từ` with 1-click **`Tách thành 2 câu`**.
  - **Screen 18 (`GVChamDich` — `/teacher/translations` & student translation pages):** Queue tabs (`Chờ chấm | Đã chấm`) + split-view grader with **side-by-side bilingual table (`A, B, C...`: `Đoạn gốc` vs `Bản dịch của học viên`)**, `Đạt` / `Cần dịch lại` selector, optional comment, and immediate sample translation visibility on student pages right after submission.

---

## 6. Screen-to-Wave Traceability Matrix (21/21 Prototype Screens)

| # | Prototype File | Screen Name | Route in `WEB-IELTS` | Wave |
|---:|---|---|---|---|
| 1 | `Main.dc.html` | Trang kết quả bài thi | `/student/exam/[attemptId]/result` | Wave 0 (Done) + Wave 4/6 deep-links |
| 2 | `TongQuan.dc.html` | Tổng quan học viên | `/student/dashboard` | Wave 2 |
| 3 | `PhongThi.dc.html` | Phòng thi IELTS (23 kịch bản) | `/student/exam/[attemptId]` | Wave 4 |
| 4 | `DanhSachBai.dc.html` | Danh sách bài tập | `/student/assignments` | Wave 5 |
| 5 | `SoTuVung.dc.html` | Sổ từ vựng (lưu trên web) | `/student/vocab-notebook` | Wave 6 |
| 6 | `LuyenThi.dc.html` | Luyện thi IELTS (Luyện tập / Dự đoán / Thi thử) | `/student/practice` | Wave 6 |
| 7 | `NgheChepKho.dc.html` | Kho nghe chép | `/student/dictation` | Wave 6 |
| 8 | `NgheChep.dc.html` | Nghe chép chính tả | `/student/dictation/[exerciseId]` | Wave 6 |
| 9 | `XinGiaHan.dc.html` | Xin gia hạn (song song cả ngày + GV duyệt) | `/student/extensions` (+ `/teacher/extensions`) | Wave 5 |
| 10 | `DiemPhat.dc.html` | Điểm phạt & Điểm danh | `/student/penalties` | Wave 3 |
| 11 | `LichHoc.dc.html` | Lịch học | `/student/calendar` | Wave 3 |
| 12 | `KhoaHoc.dc.html` | Khóa học của tôi | `/student/courses` | Wave 2 |
| 13 | `GVTongQuan.dc.html` | Tổng quan giảng viên | `/teacher/dashboard` | Wave 2 |
| 14 | `GVLichDay.dc.html` | Lịch dạy & Điểm danh 1-click | `/teacher/calendar` | Wave 3 |
| 15 | `GVKhoaHoc.dc.html` | Khóa học · Giảng viên | `/teacher/courses` (+ `/new`, `/[id]`) | Wave 2 |
| 16 | `GVHocVien.dc.html` | Học viên · Giảng viên | `/teacher/students` (+ Hồ sơ drawer) | Wave 2 |
| 17 | `GVGiaoBai.dc.html` | Giao bài tập & Mục tiêu mỗi ngày | `/teacher/assignments` (+ `/new`) | Wave 5 |
| 18 | `GVChamDich.dc.html` | Chấm bài dịch đối chiếu `A-B-C` | `/teacher/translations` (+ student translate) | Wave 6 |
| 19 | `GVThiThu.dc.html` | Đề thi thử 90p & Live Monitor | `/teacher/mock-exams` | Wave 6 |
| 20 | `GVKhoDe.dc.html` | Ngân hàng đề & Versioning | `/teacher/question-bank` (+ builder/editor) | Wave 4 |
| 21 | `GVNgheChep.dc.html` | Bài nghe chép & Tách câu `>25 từ` | `/teacher/dictation` (+ `/new`, `/[id]/edit`) | Wave 6 |

---

## 7. What Is Left to the Builder

- Internal decomposition of large React pages into focused subcomponents under `frontend/src/components/{dashboard,calendar,exam,assignments,practice,dictation,translations,vocabulary,teacher}/`.
- Exact MongoDB index names for the new collections (`daily_goals`, `mock_exam_sessions`, `mock_exam_participations`), provided they use `partialFilterExpression` (never compound unique `sparse: true` or `$exists: false`) and are registered in `Backend/src/database/scripts/script-models.util.ts` and `schemas-integrity.spec.ts`.
- Graceful fallback defaults when rendering legacy seeded documents that predate optional fields (`entryBand`, `purpose`, `absentStudentIds`, `segments`).
