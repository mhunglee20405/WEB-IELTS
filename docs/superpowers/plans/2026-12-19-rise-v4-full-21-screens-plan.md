# RISE IELTS 4.0 — Full 21-Screen UI & Backend Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade all 21 Student & Teacher screens (plus preserved `/teacher/extensions` and `/admin/*` operational screens) and all underlying NestJS/MongoDB schemas, APIs, Zod contracts, and Mock Router handlers to the RISE IELTS 4.0 specification across Waves 0–6.

**Architecture:** Commit the already-verified Screen 1 (`Main` Exam Result) as Wave 0, then ship Waves 1–6 as vertical full-stack slices: (1) Global RISE 4.0 3-theme design system (`light`/`dark`/`eye`) & `232px` black sidebar shell, (2) Dashboards/Courses/Students + Study Streak Heatmap & At-Risk detector, (3) 1-click Lesson Attendance, Makeup scheduling, Monthly Penalty ledger & Unified Calendar, (4) CBT Exam Room 2.0 (Overdue late retakes, Wrong-only retry, In-room review, Notes drawer, inline Matching Headings dropzones, Listening 1st-vs-2nd+ audio) & Question Bank draft snapshot versioning, (5) Assignments, Daily Goals & Parallel Full-Day Auto-Quota + Teacher Manual Extensions, and (6) Practice Hub, Forecast, 90-min Combined L+R Mock Exams + Live Monitor, Dictation 2.0, Paragraph `A-B-C` bilingual translation (immediate sample unlock), and Web-native Vocabulary Notebook.

**Tech Stack:** NestJS 10, Mongoose 8 / MongoDB Replica Set, Next.js 16 App Router, React 19, Tailwind CSS v4, TanStack React Query v5, Zod, Jest, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-19-rise-v4-full-21-screens-design.md`

## Global Constraints

- **Timezone:** Compute every business day key (`YYYY-MM-DD`), streak boundary, monthly quota/penalty window (`createVnMonthBounds`), daily goal `23:59` cutoff, and lesson schedule in `Asia/Ho_Chi_Minh` (`UTC+7`).
- **Three Display Themes:** Support `light` (`#F5F5F5` / `#FFFFFF` / `#000000` / `#5538EE`), `dark` (`#0E0D12` / `#19181F` / `#F3F2F7` / `#B3A6FF`), and `eye` (*Bảo vệ mắt* Warm Sepia: `--surface-page: #F1E8D3`, `--surface-card: #FAF4E6`, `--text-primary: #2E2418`, `--text-secondary: #54463A`, `--border-subtle: #E3D6BA`, `--brand-primary: #6A4BC4`, `--sidebar-bg: #2A2017`) across both Portal Shell and CBT Exam Room.
- **RISE 4.0 Geometry & Typography:** Load `Geist` + `Be Vietnam Pro` fallback; enforce `border-radius: 0` on cards, inputs, tables, modals, and badges (`1px solid var(--border-subtle)`), with bottom-right `clip-path` chamfers (`32px` hero/score banners, `16px` feature cards, `8px` active nav/primary CTAs/monogram avatars, `6px` `40×40` question cells).
- **MongoDB Index & Script Rules:** Register every new collection in `Backend/src/database/scripts/script-models.util.ts` and `Backend/src/database/schemas/schemas-integrity.spec.ts`; never use compound unique `sparse: true` indexes and never use `{ $exists: false }` inside `partialFilterExpression`.
- **Contract Parity:** Every Backend response field addition must be mirrored in `frontend/src/lib/api/types.ts`, `frontend/src/lib/api/schemas.ts` (Zod), and `frontend/src/lib/api/mocks/*` in the same task.
- **Locked Product Rules:** (1) Vocabulary Notebook is 100% web-native with zero Google Sheets UI and words added only via Reading `Đánh dấu từ`; (2) Homework Extensions run Full-Day auto-quota (`3/month`) and Manual Teacher Review (`/teacher/extensions`) in parallel; (3) Reading sample translations unlock immediately upon student `SUBMITTED` status; (4) Overdue (`OVERDUE`) open assignments remain retakable and passable late while retaining existing `+1` overdue penalties unless reversed by teacher or manual post-deadline extension (`Cách A`).
- **Windows PowerShell Shell:** Execute commands using PowerShell `;` and `$LASTEXITCODE` checks (never `&&` or POSIX utilities), and never stage pre-existing trailing whitespace in `docs/full-system-audit/SYSTEM_RETEST_8eebc53_2026-12-12.md`.

## Review Focus

1. **Theme class bleed between `"dark"` and `"eye"` or invalid `localStorage` values (Task 1):** Switching from `"dark"` to `"eye"` must remove `html.dark` while adding `html.eye` and `data-theme="eye"` so `dark:*` Tailwind utilities never override Warm Sepia surfaces; unknown stored values fall back to `"light"`.
2. **Late retake on `OVERDUE` homework (`Cách A`) vs `ExamAttempt.expiresAt` and `JOB-02` penalty idempotency (Task 7):** Starting an attempt after `effectiveDeadlineAt` must allocate full test `durationSeconds` (not an immediately-expired deadline), passing transitions `StudentAssignment.status` to `PASSED` while keeping the `+1` `PenaltyTransaction` active, and subsequent `DeadlinesService` runs must not charge a second penalty.
3. **Client answer-tampering & test-version drift on `retryWrongOnly` attempts (Task 7):** `PUT /exam-attempts/:id/answers` must ignore modifications to keys in `lockedCorrectQuestionIds`, and if `ExamTest.version` advanced after the prior failed attempt, `POST /exam-attempts` with `retryWrongOnly: true` must start a clean unlocked attempt on the current version rather than copying mismatched question keys.
4. **Full-day extension quota atomicity across mixed overdue/upcoming items and Daily-Goal-only days (Task 9):** `POST /extensions/day` must exclude already-overdue items on that date, consume exactly `1` monthly auto-quota per `batchGroupId` regardless of item count, route `>= 3` quota requests to `PENDING` (`MANUAL_REVIEW`), and avoid `E11000` index collisions when `studentAssignmentId` is absent on Daily-Goal-only dates.
5. **Mock Exam universal `answersUnlockAt` fence vs regular `Band 6.5` homework fence (Task 11):** Mock Exam attempts scoring `>= Band 6.5` must still return `canViewAnswers: false` (`403 ANSWER_LOCKED` on `getReview()`) before `answersUnlockAt`, while Mock Exam attempts scoring `< Band 6.5` must unlock full review once `now >= answersUnlockAt`.

---

## Wave 0 — Baseline Commit (Screen 1/21: `Main`)

### Task 0: Verify and Commit Completed Screen 1 (`Main` — Exam Result RISE 4.0)

**Files:**
- Modify (stage existing verified working-tree files):
  - `Backend/src/modules/exam-attempts/exam-attempts.service.ts`
  - `Backend/src/modules/exam-attempts/exam-attempts.service.spec.ts`
  - `frontend/src/lib/api/types.ts`
  - `frontend/src/lib/api/schemas.ts`
  - `frontend/src/lib/api/mocks/exam-v2.ts`
  - `frontend/src/lib/exam/question-meta.ts`
  - `frontend/src/components/exam/result/exam-result-hero.tsx`
  - `frontend/src/components/exam/result/exam-result-breakdowns.tsx`
  - `frontend/src/components/exam/result/exam-listening-review-split.tsx`
  - `frontend/src/app/student/exam/[attemptId]/result/page.tsx`
  - `frontend/src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx`
  - `frontend/src/lib/contracts-sanitize-autosave.test.tsx`
  - `docs/superpowers/specs/2026-12-18-exam-result-rise-v4-design.md`
  - `docs/superpowers/plans/2026-12-18-exam-result-rise-v4.md`
  - `docs/superpowers/specs/2026-12-19-rise-v4-full-21-screens-design.md`
  - `docs/superpowers/plans/2026-12-19-rise-v4-full-21-screens-plan.md`

**Interfaces:**
- Consumes: Existing `HEAD` `40019bc`.
- Produces: Committed `ExamResultResponse` (`questionCells`, `attemptNumber`, `previousCorrectCount`, `assignmentInfo`, `partBreakdown[].questionNumberRange`), `<ExamResultHero />`, `<ExamResultBreakdowns />`, `<ExamListeningReviewSplit />`.

- [ ] **Step 1: Run baseline Backend & Frontend tests**

Run:
```powershell
Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/exam-attempts/exam-attempts.service.spec.ts --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npx vitest run src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx src/lib/contracts-sanitize-autosave.test.tsx --maxWorkers=2
```
Expected: All suites PASS (`39/39` Jest, `13/13` Vitest).

- [ ] **Step 2: Stage Wave 0 + Spec/Plan files (excluding pre-existing whitespace file) and commit**

Run:
```powershell
Set-Location d:\WEB-IELTS; git add Backend/src/modules/exam-attempts frontend/src/lib/api frontend/src/lib/exam frontend/src/components/exam/result "frontend/src/app/student/exam/[attemptId]/result" frontend/src/lib/contracts-sanitize-autosave.test.tsx docs/superpowers/specs docs/superpowers/plans/2026-12-18-exam-result-rise-v4.md docs/superpowers/plans/2026-12-19-rise-v4-full-21-screens-plan.md; git commit -m "feat(exam-result): upgrade exam result page to RISE 4.0 and add 21-screen master plan"
```
Expected: Clean commit on `main`; only untracked reference HTML (if intentionally kept local) or `SYSTEM_RETEST_8eebc53_2026-12-12.md` remains unstaged.

---

## Wave 1 — Global RISE 4.0 Design System, 3 Themes & App Shell

### Task 1: RISE 4.0 Tokens, `Geist` + `Be Vietnam Pro` Fonts, 3-Theme Engine (`light` / `dark` / `eye`) & UI Primitives

**Files:**
- Modify: `frontend/src/app/layout.tsx`
- Modify: `frontend/src/app/globals.css`
- Modify: `frontend/src/components/theme/theme-provider.tsx`
- Modify: `frontend/src/components/ui/button.tsx`
- Modify: `frontend/src/components/ui/card.tsx`
- Modify: `frontend/src/components/ui/badge.tsx`
- Modify: `frontend/src/components/ui/tabs.tsx`
- Modify: `frontend/src/components/ui/modal-dialog.tsx`
- Modify: `frontend/src/components/ui/data-table.tsx`
- Modify: `frontend/src/components/ui/page-header.tsx`
- Create: `frontend/src/components/theme/theme-provider.test.tsx`
- Modify: `frontend/src/components/ui/design-system.test.tsx`

**Interfaces:**
- Consumes: None.
- Produces:
  - `export type ThemePreference = "light" | "dark" | "eye" | "system";`
  - `export type ResolvedTheme = "light" | "dark" | "eye";`
  - `export function ThemeSwitcherSegmented(props: { className?: string; compact?: boolean }): JSX.Element` (renders `Sáng | Tối | Bảo vệ mắt` segmented buttons)
  - CSS utility classes in `globals.css`: `.rise-chamfer-32`, `.rise-chamfer-16`, `.rise-chamfer-8`, `.rise-chamfer-6`, `html.eye`, `.exam-eye-room`.

- [ ] **Step 1: Write failing 3-theme & RISE 4.0 geometry tests**

In `frontend/src/components/theme/theme-provider.test.tsx`, test:
1. `"switches cleanly across light -> dark -> eye, removing html.dark when entering eye sepia mode and persisting web_ielts_theme='eye'"` (`expect(document.documentElement.classList.contains("dark")).toBe(false)`, `expect(document.documentElement.classList.contains("eye")).toBe(true)`, `expect(document.documentElement.dataset.theme).toBe("eye")`).
2. `"falls back to 'light' when localStorage contains an invalid theme value"` (Review Focus #1).
3. `"ThemeSwitcherSegmented renders 'Sáng', 'Tối', and 'Bảo vệ mắt' with aria-pressed state"`.
In `frontend/src/components/ui/design-system.test.tsx`, assert `Card` and `Badge` render zero-radius square borders (`rounded-none`) and primary `Button` applies `.rise-chamfer-8`.

- [ ] **Step 2: Run tests to verify RED**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/components/theme/theme-provider.test.tsx src/components/ui/design-system.test.tsx`
Expected: FAIL (`ThemeSwitcherSegmented` undefined / `"eye"` rejected).

- [ ] **Step 3: Implement 3-theme engine, `Geist` + `Be Vietnam Pro` font stack, CSS tokens, and square/chamfered UI primitives**

- In `frontend/src/app/layout.tsx`, configure `Geist` (`--font-geist`) + `Be Vietnam Pro` (`--font-be-vietnam`) via `next/font/google`, setting `--font-brand: var(--font-geist), var(--font-be-vietnam), Arial, sans-serif;` and updating the inline pre-hydration theme script to handle `"eye"` (`root.classList.toggle("eye", resolved === "eye"); root.dataset.theme = resolved;`).
- In `frontend/src/app/globals.css`, add `html.eye` and `.exam-eye-room` with exact Sepia tokens (`--surface-page: #F1E8D3`, `--surface-card: #FAF4E6`, `--text-primary: #2E2418`, `--text-secondary: #54463A`, `--text-muted: #756554`, `--border-subtle: #E3D6BA`, `--border-input: #CFC0A1`, `--brand-primary: #6A4BC4`, `--accent-primary: #5336A8`, `--surface-muted: #EAE0CA`, `--sidebar-bg: #2A2017`, `--night-card: #2A2017`), update `html.dark` tokens (`--surface-page: #0E0D12`, `--surface-card: #19181F`, `--text-primary: #F3F2F7`, `--border-subtle: #2D2B35`, `--accent-primary: #B3A6FF`, `--night-card: #211E2C`), and define `.rise-chamfer-{32,16,8,6}`.
- In `theme-provider.tsx`, add `"eye"` support, `ThemeSwitcherSegmented` (`Sáng` / `Tối` / `Bảo vệ mắt`), and keep `<ThemeToggle />` cycling `light -> dark -> eye -> light` backward-compatibly.
- Update `button.tsx`, `card.tsx`, `badge.tsx`, `tabs.tsx`, `modal-dialog.tsx`, `data-table.tsx`, `page-header.tsx` to use CSS variable surfaces (`bg-[var(--surface-card)]`, `border-[var(--border-subtle)]`, `text-[var(--text-primary)]`), `rounded-none`, and `.rise-chamfer-8` on primary buttons.

- [ ] **Step 4: Run tests & typecheck to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/components/theme/theme-provider.test.tsx src/components/ui/design-system.test.tsx src/components/ui/tabs.test.tsx src/components/ui/data-table.test.tsx src/components/ui/confirm-dialog.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 1**

Run: `Set-Location d:\WEB-IELTS; git add frontend/src/app/layout.tsx frontend/src/app/globals.css frontend/src/components/theme frontend/src/components/ui; git commit -m "feat(ui): add RISE 4.0 Geist tokens, chamfered primitives, and Eye-Protection sepia theme"`

---

### Task 2: RISE 4.0 App Shell — Full-Height `232px` Black Sidebar, Monogram Footer & In-Main Topbar Search

**Files:**
- Modify: `frontend/src/lib/auth/roles.ts`
- Modify: `frontend/src/components/layout/app-shell.tsx`
- Modify: `frontend/src/components/layout/portal-shell.tsx`
- Modify: `frontend/src/components/layout/sidebar.tsx`
- Modify: `frontend/src/components/layout/header.tsx`
- Modify: `frontend/src/components/layout/app-shell.test.tsx`

**Interfaces:**
- Consumes: `ThemeSwitcherSegmented` from Task 1.
- Produces:
  - Updated `PORTAL_NAV_ITEMS` & group resolvers in `roles.ts` / `portal-shell.tsx`:
    - Student groups: ungrouped `Tổng quan`, `Lớp học` (`Lịch học`, `Khóa học`), `Luyện tập` (`Bài tập`, `Luyện thi IELTS`, `Nghe chép`, `Sổ từ vựng`), `Hạn nộp` (`Xin gia hạn`, `Điểm phạt`), `Khác` (`Góp ý ẩn danh`, `Hồ sơ`).
    - Teacher groups: ungrouped `Tổng quan`, `Lớp học` (`Lịch dạy`, `Khóa học`, `Học viên`), `Bài tập` (`Giao bài tập`, `Đề thi thử` -> `/teacher/mock-exams`, `Chấm bài dịch`, `Duyệt gia hạn` -> `/teacher/extensions`), `Ngân hàng đề` (`Đề Reading, Listening` -> `/teacher/question-bank`, `Bài nghe chép` -> `/teacher/dictation`).
  - Full-height `232px` left sidebar (`bg-[var(--sidebar-bg)]`) with `<RiseLogo tone="light" />` header and chamfered 2-letter monogram user footer (`getInitialsMonogram(fullName)`), plus in-main Topbar (`max-width: 1640px`) containing inline instant search dropdown (`role="combobox"` / live results), `<ThemeSwitcherSegmented />`, and Notification bell with square `#5538EE` unread count badge.

- [ ] **Step 1: Write failing App Shell & Topbar search/theme tests**

Update `frontend/src/components/layout/app-shell.test.tsx` to assert:
1. Student & Teacher sidebars render exact RISE 4.0 group labels (`Lớp học`, `Luyện tập`, `Hạn nộp`; `Lớp học`, `Bài tập`, `Ngân hàng đề`) and chamfered 2-letter user monogram in the sidebar footer.
2. Typing into the Topbar inline search input filters navigation destinations immediately in a dropdown and shows `"Không tìm thấy kết quả phù hợp"` when unmatched.
3. Topbar renders the 3-theme switcher (`Sáng`, `Tối`, `Bảo vệ mắt`) and square unread notification badge.

- [ ] **Step 2: Run tests to verify RED**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/components/layout/app-shell.test.tsx`
Expected: FAIL on new group labels, inline search dropdown, and 3-theme switcher.

- [ ] **Step 3: Implement RISE 4.0 full-height sidebar, monogram footer, and in-main Topbar**

Update `roles.ts` (including `/teacher/mock-exams` route title `"Đề thi thử IELTS"`), `sidebar.tsx`, `header.tsx`, `app-shell.tsx`, and `portal-shell.tsx` while keeping mobile drawer navigation (`lg:hidden`) and `Ctrl+K` focus shortcut intact. Add a lightweight placeholder `/teacher/mock-exams/page.tsx` shell route (upgraded to full Live Monitor in Task 11) so the new sidebar link never 404s between Waves 1 and 6.

- [ ] **Step 4: Run tests & lint to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/components/layout/app-shell.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 2**

Run: `Set-Location d:\WEB-IELTS; git add frontend/src/lib/auth/roles.ts frontend/src/components/layout frontend/src/app/teacher/mock-exams; git commit -m "feat(shell): implement RISE 4.0 232px black sidebar, inline search topbar, and 3-theme switcher"`

---

## Wave 2 — Dashboards, Courses, Students & Study Streak Heatmap (Screens 2, 12, 13, 15, 16)

### Task 3: Backend — `entryBand`, Study Streak Monthly Heatmap, Teacher At-Risk Detector & 7-Column Student Roster

**Files:**
- Modify: `Backend/src/database/schemas/student-profile.schema.ts`
- Modify: `Backend/src/modules/study-sessions/study-sessions.controller.ts`
- Modify: `Backend/src/modules/study-sessions/study-sessions.service.ts`
- Create: `Backend/src/modules/study-sessions/study-sessions.service.spec.ts`
- Modify: `Backend/src/modules/dashboard/dashboard.service.ts`
- Modify: `Backend/src/modules/dashboard/dashboard.service.spec.ts`
- Modify: `Backend/src/modules/users/users.service.ts`
- Modify: `Backend/src/modules/users/dto/update-user.dto.ts`
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/lib/api/endpoints/study-sessions.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`

**Interfaces:**
- Consumes: `StudentStudyDaily`, `StudentProfile`, `Lesson`, `ExtensionRequest`, `PenaltyTransaction`, `StudentAssignment`, `ExamAttempt`.
- Produces:
  - `StudentProfile.entryBand?: number` (`0..9` in `0.5` steps).
  - `GET /api/v1/study-sessions/streak-heatmap?month=YYYY-MM` -> `StudyStreakHeatmapResponse`:
    ```ts
    export interface StudyHeatmapDayCell {
      dateVn: string; // YYYY-MM-DD
      studySeconds: number;
      intensity: 0 | 1 | 2 | 3; // 0: 0s, 1: 1..899s, 2: 900..2699s, 3: >=2700s
      hasMockExam: boolean;
      hasCancelledLesson: boolean;
      isToday: boolean;
    }
    export interface StudyStreakHeatmapResponse {
      month: string; // YYYY-MM
      currentStreakDays: number;
      recordStreakDays: number;
      totalStudyDays: number;
      monthStudyDays: number;
      days: StudyHeatmapDayCell[];
    }
    ```
  - Extended `StudentDashboardResponse`: `streakSummary`, `dueTodayCount`, `remainingExtensionQuota`, `activeMonthPenaltyPoints`, `bandRoadmap: { entryBand: number | null; currentBand: number | null; targetBand: number | null; listeningBand: number | null; readingBand: number | null }`, `nextLesson` (`meetUnlocked: boolean`, `upcomingAfter: LessonSummary[]`), `todayDailyGoals: DailyGoalStudentTodayItem[]` (defaults `[]` until Task 9).
  - Extended `TeacherDashboardResponse`: `atRiskStudents: Array<{ studentId: string; fullName: string; courseId: string; courseTitle: string; flag: 'OUT_OF_EXTENSIONS' | 'REPEATED_FAIL' | 'HIGH_ABSENCE' | 'DUE_SOON'; detailLabel: string }>`, `unscheduledNextWeekCourses: Array<{ courseId: string; courseTitle: string; weekLabel: string }>`, `classBandOverview: Array<{ courseId: string; courseTitle: string; entryAvg: number | null; currentAvg: number | null; targetAvg: number | null; buckets: Array<{ bandLabel: string; count: number }> }>`.
  - Extended Teacher Student Roster item (`TeacherStudentRosterItem`): `currentStreakDays`, `entryBand`, `currentBand`, `targetBand`, `monthPassedAssignments`, `monthTotalAssignments`, `courseAbsencesCount`, `monthActivePenalties`, `monthExtensionsUsed`, `monthExtensionsLimit`.

- [ ] **Step 1: Write failing Backend tests for Streak Heatmap, `entryBand`, At-Risk Students & Roster**

- In `study-sessions.service.spec.ts`, test `getStreakHeatmap(studentId, '2026-12', now)`: verifies consecutive Vietnam dates across month boundary compute `currentStreakDays = 5`, `recordStreakDays = 9`, `totalStudyDays`, intensity tiers `0..3`, and cancelled-lesson day markers.
- In `dashboard.service.spec.ts`, test `getTeacherDashboard` populates `atRiskStudents` for a student with `3/3` monthly extensions (`OUT_OF_EXTENSIONS`), a student with `3` failed attempts (`REPEATED_FAIL`), and a course with `0` next-week assignments (`unscheduledNextWeekCourses`); test `getStudentDashboard` returns `bandRoadmap` and `meetUnlocked = true` only within `[startAt - 15m, endAt + 30m]`.

- [ ] **Step 2: Run Jest tests to verify RED**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/study-sessions/study-sessions.service.spec.ts src/modules/dashboard/dashboard.service.spec.ts --runInBand`
Expected: FAIL (`getStreakHeatmap` / `atRiskStudents` missing).

- [ ] **Step 3: Implement `entryBand`, `getStreakHeatmap`, Dashboard enrichments, Roster metrics, Zod schemas & Mock Router**

Implement the schema field, `StudySessionsService.getStreakHeatmap`, `DashboardService` student/teacher enrichments, `UsersService` teacher student roster metrics & `entryBand` update, and mirror in `types.ts`, `schemas.ts`, `endpoints/study-sessions.ts`, and `mocks/router.ts`.

- [ ] **Step 4: Run Jest + Frontend contract tests to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx jest src/modules/study-sessions/study-sessions.service.spec.ts src/modules/dashboard/dashboard.service.spec.ts src/database/schemas/schemas-integrity.spec.ts --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

Run: `Set-Location d:\WEB-IELTS; git add Backend/src/database/schemas/student-profile.schema.ts Backend/src/modules/study-sessions Backend/src/modules/dashboard Backend/src/modules/users frontend/src/lib/api; git commit -m "feat(dashboard-api): add study streak heatmap, entryBand roadmap, at-risk student flags, and 7-column roster metrics"`

---

### Task 4: Frontend — Screens 2 (`TongQuan`), 12 (`KhoaHoc`), 13 (`GVTongQuan`), 15 (`GVKhoaHoc`), 16 (`GVHocVien`)

**Files:**
- Create: `frontend/src/components/dashboard/study-streak-heatmap-card.tsx`
- Modify: `frontend/src/app/student/dashboard/page.tsx`
- Modify: `frontend/src/app/student/courses/page.tsx`
- Modify: `frontend/src/app/teacher/dashboard/page.tsx`
- Modify: `frontend/src/app/teacher/courses/page.tsx`
- Modify: `frontend/src/app/teacher/courses/[id]/page.tsx`
- Modify: `frontend/src/app/teacher/students/page.tsx`
- Create: `frontend/src/app/student/dashboard/student-dashboard-rise-v4.test.tsx`
- Create: `frontend/src/app/teacher/dashboard/teacher-dashboard-rise-v4.test.tsx`

**Interfaces:**
- Consumes: `StudyStreakHeatmapResponse`, `StudentDashboardResponse`, `TeacherDashboardResponse`, `TeacherStudentRosterItem` from Task 3.
- Produces: `<StudyStreakHeatmapCard />` (reused on `/student/calendar` in Task 6) and RISE 4.0 UIs for Screens 2, 12, 13, 15, 16.

- [ ] **Step 1: Write failing Frontend tests for Student & Teacher RISE 4.0 Dashboards and Student Roster Drawer**

- In `student-dashboard-rise-v4.test.tsx`, assert `/student/dashboard` renders Dark Hero (`Chào ..., hôm nay còn X bài`), `<StudyStreakHeatmapCard />` with `< / >` month switcher, `Việc cần làm` sorted by deadline, `Buổi học tiếp theo` with 15-minute Meet lock notice, and `Lộ trình đến band` (`Đầu vào → Hiện tại → Mục tiêu`).
- In `teacher-dashboard-rise-v4.test.tsx`, assert `/teacher/dashboard` renders Dark Teacher Hero, `Học viên cần chú ý` risk badges (`Hết lượt gia hạn`, `Chưa đạt 3 lần`, `Vắng 3 buổi`, `Còn X giờ`), next-week unscheduled warning, Class Band distribution bars, and `/teacher/students` renders the 7-column table + `Hồ sơ` drawer with penalty reversal CTA.

- [ ] **Step 2: Run Vitest to verify RED**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/app/student/dashboard/student-dashboard-rise-v4.test.tsx src/app/teacher/dashboard/teacher-dashboard-rise-v4.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Screens 2, 12, 13, 15, 16 in RISE 4.0 layout**

Build `<StudyStreakHeatmapCard />` (`--hm0`, `--hm1`, `--hm2`, `#5538EE` levels + legend) and upgrade `/student/dashboard`, `/student/courses` (`Đang học` / `Sắp khai giảng` / `Đã hoàn thành` with `X/Y buổi` & Band roadmap), `/teacher/dashboard`, `/teacher/courses` (filter pills `Tất cả | Đang dạy | Chờ phê duyệt | Sắp khai giảng | Đã kết thúc`), and `/teacher/students` (7-column table + slide-over `Hồ sơ` drawer calling `penaltiesApi.reverse`).

- [ ] **Step 4: Run Vitest & typecheck to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/app/student/dashboard/student-dashboard-rise-v4.test.tsx src/app/teacher/dashboard/teacher-dashboard-rise-v4.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 4**

Run: `Set-Location d:\WEB-IELTS; git add frontend/src/components/dashboard frontend/src/app/student/dashboard frontend/src/app/student/courses frontend/src/app/teacher/dashboard frontend/src/app/teacher/courses frontend/src/app/teacher/students; git commit -m "feat(wave2-ui): upgrade student/teacher dashboards, courses, students drawer, and streak heatmap to RISE 4.0"`

---

## Wave 3 — 1-Click Attendance, Unified Calendar & Monthly Penalty Ledger (Screens 10, 11, 14)

### Task 5: Backend — 1-Click Lesson Attendance, Teacher Cancellation/Makeup, Monthly Penalty Summary & Unified Calendar Feed

**Files:**
- Modify: `Backend/src/database/schemas/lesson.schema.ts`
- Modify: `Backend/src/modules/lessons/dto/update-lesson.dto.ts`
- Create: `Backend/src/modules/lessons/dto/lesson-attendance.dto.ts`
- Modify: `Backend/src/modules/lessons/lessons.controller.ts`
- Modify: `Backend/src/modules/lessons/lessons.service.ts`
- Modify: `Backend/src/modules/lessons/lessons.service.spec.ts`
- Modify: `Backend/src/modules/penalties/penalties.controller.ts`
- Modify: `Backend/src/modules/penalties/penalties.service.ts`
- Modify: `Backend/src/modules/penalties/penalties.service.spec.ts`
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/lib/api/endpoints/lessons.ts`
- Modify: `frontend/src/lib/api/endpoints/penalties.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`

**Interfaces:**
- Consumes: `Lesson`, `Enrollment`, `PenaltyTransaction`, `StudentAssignment`, `Course`.
- Produces:
  - `PUT /api/v1/lessons/:id/attendance` (`{ absentStudentIds: string[] }`) -> returns `LessonAttendanceSummary` (`presentCount`, `absentCount`, `students: Array<{ studentId: string; fullName: string; isAbsent: boolean }>`). Never creates `PenaltyTransaction`.
  - `POST /api/v1/lessons/:id/cancel` (`{ reason?: string; makeupStartAt?: string; makeupEndAt?: string; makeupTitle?: string }`) -> marks lesson `CANCELLED` (`absentStudentIds = []`, `isManuallyEdited = true`) and optionally creates linked makeup `Lesson` (`makeupForLessonId`).
  - `GET /api/v1/lessons/calendar-feed?from=ISO&to=ISO` -> `UnifiedCalendarFeedResponse` (`events: Array<{ id: string; kind: 'LESSON' | 'ASSIGNMENT_DEADLINE' | 'MOCK_EXAM'; startAt: string; endAt?: string; courseId?: string; courseTitle?: string; title: string; status: string; meetUrl?: string | null; meetUnlocked?: boolean; isMakeup?: boolean; attendanceState?: 'PRESENT' | 'ABSENT' | 'CANCELLED' | 'UPCOMING'; ctaHref?: string; ctaLabel?: string }>`).
  - `GET /api/v1/penalties/my-summary?month=YYYY-MM` -> `StudentPenaltyAndAttendanceSummary` (`month: string`, `activeMonthPoints: number`, `monthlyRecordedCount: number`, `monthlyReversedCount: number`, `nextResetDateVn: string`, `transactions: PenaltyHistoryItem[]`, `courseAttendance: Array<{ courseId: string; courseTitle: string; attendedCount: number; completedLessonsCount: number; absentCount: number; cancelledCount: number; recentSessions: Array<{ lessonId: string; title: string; dateVn: string; state: 'PRESENT' | 'ABSENT' | 'CANCELLED' }> }>`).

- [ ] **Step 1: Write failing Backend tests for 1-Click Attendance, Lesson Cancel/Makeup & Monthly Penalty/Attendance Rollup**

- In `lessons.service.spec.ts`:
  1. Completed/past lesson defaults all active enrolled students to `PRESENT` (`absentCount = 0`); `updateAttendance` marks selected IDs `ABSENT`, rejects non-enrolled student IDs with `400`, and records `0` `PenaltyTransaction`s.
  2. `cancelLesson` sets `LessonStatus.CANCELLED`, clears `absentStudentIds` so cancelled classes never count as student absences, and creates a makeup lesson with `makeupForLessonId`.
- In `penalties.service.spec.ts`:
  1. `getStudentMonthlySummary` counts only transactions inside `createVnMonthBounds(month)`, excludes reversed transactions from `activeMonthPoints`, computes `nextResetDateVn = '01/01/2027'` for `2026-12`, and returns per-course attendance distinguishing `ABSENT` (`+1 buổi vắng`) from `CANCELLED` (`Nghỉ`).

- [ ] **Step 2: Run Jest tests to verify RED**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/lessons/lessons.service.spec.ts src/modules/penalties/penalties.service.spec.ts --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implement Lesson attendance/cancel endpoints, unified calendar feed, monthly penalty summary & Frontend API contracts**

Implement schema fields, DTOs, controller routes, service methods (wiring course absence counts back into Task 3's `HIGH_ABSENCE` detector and roster), Zod schemas, API client functions, and Mock Router handlers.

- [ ] **Step 4: Run Jest & Frontend typecheck to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx jest src/modules/lessons/lessons.service.spec.ts src/modules/penalties/penalties.service.spec.ts --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit Task 5**

Run: `Set-Location d:\WEB-IELTS; git add Backend/src/database/schemas/lesson.schema.ts Backend/src/modules/lessons Backend/src/modules/penalties Backend/src/modules/dashboard Backend/src/modules/users frontend/src/lib/api; git commit -m "feat(attendance-calendar-api): add 1-click attendance, lesson cancel/makeup, monthly penalty summary, and unified calendar feed"`

---

### Task 6: Frontend — Screens 10 (`DiemPhat`), 11 (`LichHoc`) & 14 (`GVLichDay`)

**Files:**
- Modify: `frontend/src/app/student/penalties/page.tsx`
- Modify: `frontend/src/app/student/calendar/page.tsx`
- Modify: `frontend/src/app/teacher/calendar/page.tsx`
- Create: `frontend/src/app/teacher/calendar/teacher-calendar-attendance.test.tsx`
- Create: `frontend/src/app/student/penalties/student-penalties-attendance.test.tsx`

**Interfaces:**
- Consumes: `lessonsApi.updateAttendance`, `lessonsApi.cancelLesson`, `lessonsApi.getCalendarFeed`, `penaltiesApi.getMySummary` from Task 5; `<StudyStreakHeatmapCard />` from Task 4.
- Produces: RISE 4.0 UIs for Screens 10, 11, 14.

- [ ] **Step 1: Write failing Frontend tests for 1-Click Attendance, Student Monthly Penalties & Unified Calendar**

- In `teacher-calendar-attendance.test.tsx`: assert `Điểm danh buổi gần nhất` renders enrolled student pills defaulting to Present, clicking a student pill calls `lessonsApi.updateAttendance` toggling them to Absent (`11 có mặt · 1 vắng`), and clicking `Báo nghỉ buổi này` opens the cancel + makeup scheduling modal.
- In `student-penalties-attendance.test.tsx`: assert `/student/penalties` displays monthly active points + reset date `01/...`, active `+1 Đang tính` row with `Làm lại` CTA, `+1 Đã hoàn tác` row with teacher name & reason, and `Điểm danh` card stating `"Buổi vắng không tính điểm phạt. Buổi giảng viên cho nghỉ không tính vắng."`.

- [ ] **Step 2: Run Vitest to verify RED**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/app/teacher/calendar/teacher-calendar-attendance.test.tsx src/app/student/penalties/student-penalties-attendance.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Screens 10, 11, 14 in RISE 4.0**

Upgrade `/student/penalties`, `/student/calendar` (Next Lesson card with 15-min Meet gate + Streak strip + `Lịch tuần` / `Lịch tháng` grid merging `Buổi học`, `Đề thi thử`, `Hạn nộp bài` + day filter), and `/teacher/calendar` (Next Teaching Session + `Báo nghỉ` modal + 1-click `Điểm danh buổi gần nhất` + Week/Month grid). Ensure existing `teacher-admin-remediation-f22-f30.test.tsx` calendar assertions remain green.

- [ ] **Step 4: Run Vitest & typecheck to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/app/teacher/calendar/teacher-calendar-attendance.test.tsx src/app/student/penalties/student-penalties-attendance.test.tsx src/lib/teacher-admin-remediation-f22-f30.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 6**

Run: `Set-Location d:\WEB-IELTS; git add frontend/src/app/student/penalties frontend/src/app/student/calendar frontend/src/app/teacher/calendar; git commit -m "feat(wave3-ui): build RISE 4.0 penalties & attendance screen, unified student calendar, and 1-click teacher attendance"`

---

## Wave 4 — CBT Exam Room 2.0 & Question Bank Versioning (Screens 3, 20)

### Task 7: Backend — Overdue Late Retakes (`Cách A`), Wrong-Only Retry, Untimed Toggle, Attempt Ordinal & Question Bank Versioning

**Files:**
- Modify: `Backend/src/database/schemas/enums.ts`
- Modify: `Backend/src/database/schemas/exam-test.schema.ts`
- Modify: `Backend/src/database/schemas/exam-attempt.schema.ts`
- Modify: `Backend/src/common/utils/assignment-window.ts`
- Modify: `Backend/src/modules/exam-attempts/dto/exam-attempt.dto.ts`
- Modify: `Backend/src/modules/exam-attempts/exam-attempts.service.ts`
- Modify: `Backend/src/modules/exam-attempts/exam-attempts.service.spec.ts`
- Modify: `Backend/src/modules/submissions/submissions.service.ts`
- Modify: `Backend/src/modules/deadlines/deadlines.service.ts`
- Modify: `Backend/src/modules/deadlines/deadlines.service.spec.ts`
- Modify: `Backend/src/modules/exam-tests/dto/exam-test.dto.ts`
- Modify: `Backend/src/modules/exam-tests/exam-tests.service.ts`
- Modify: `Backend/src/modules/exam-tests/exam-tests.service.spec.ts`
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/lib/api/mocks/exam-v2.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`

**Interfaces:**
- Consumes: `ExamTest`, `ExamAttempt`, `Assignment`, `StudentAssignment`, `PenaltyTransaction`.
- Produces:
  - `ExamTestPurpose` enum: `'ASSIGNMENT' | 'PRACTICE' | 'FORECAST' | 'MOCK_EXAM'`.
  - `ExamTest`: `purpose: ExamTestPurpose`, `forecastQuarter?: string`, `forecastImageUrls: string[]`, `editRevision: number`, `draft?: ExamTestDraftSnapshot`, `versionSnapshots?: ExamTestVersionSnapshot[]` (retains published question sets keyed by `version` so in-flight `exerciseVersion < test.version` attempts grade against their exact snapshot!).
  - Teacher test DTO/response fields: `activeVersion: number`, `hasDraft: boolean`, `draftVersion: number | null`.
  - `StartExamAttemptDto`: adds `retryWrongOnly?: boolean`, `untimed?: boolean`.
  - `ExamAttempt` & `ActiveExamAttemptResponse`: adds `lockedCorrectQuestionIds: string[]`, `retryFromAttemptId?: string | null`, `attemptOrdinal: number`, `isLateAttempt?: boolean`.
  - Updated `canAttemptAssignment(...)`: permits open assignments (`OPENABLE_STATUSES`, `!isBeforeOpening`) even when `nowMs >= dueAt.getTime()` or `status === StudentAssignmentStatus.OVERDUE` provided `hasAttemptsLeft` holds (`Cách A`).

- [ ] **Step 1: Write failing Backend tests for Overdue Late Retake (`Cách A`), Wrong-Only Retry tamper/version safety, and `ExamTest` Draft Versioning**

- In `exam-attempts.service.spec.ts` & `deadlines.service.spec.ts`:
  1. **Review Focus #2 (`Cách A`):** Starting an attempt on an `OVERDUE` homework assignment (`effectiveDeadlineAt` in the past) succeeds with full `durationSeconds` (`expiresAt = startedAt + durationSeconds`), submitting with `30/40` transitions `StudentAssignment.status` to `PASSED` while leaving the existing `+1` `PenaltyTransaction` unreversed, and re-running `DeadlinesService` charges `0` duplicate penalties.
  2. **Review Focus #3 (`retryWrongOnly`):** Starting with `retryWrongOnly: true` after a failed `18/40` attempt pre-populates only the `18` correct answers in `savedAnswers`, sets `lockedCorrectQuestionIds` (`length === 18`), leaves wrong/blank answers empty without leaking their keys, ignores any `PUT /answers` payload trying to overwrite a locked ID, and grades all `40` questions on `POST /submit`; if `ExamTest.version` increased since the failed attempt, `retryWrongOnly: true` safely starts a fresh unlocked attempt on the new version.
  3. `untimed: true` on standalone practice sets `durationSeconds = 0` and `expiresAt = undefined`; `attemptOrdinal` equals `1` on first attempt and `2` on second attempt.
- In `exam-tests.service.spec.ts`:
  1. `PATCH /exam-tests/:id` on a `PUBLISHED` `v3` test saves changes into `draft` (`activeVersion = 3`, `hasDraft = true`, `draftVersion = 4`) without mutating live student `GET /exam-tests/:id` content; `POST /exam-tests/:id/publish` promotes `draft` to live `v4`, archives `v3` in `versionSnapshots`, and clears `draft`.
  2. Tests with `purpose: 'MOCK_EXAM'` are excluded from student `GET /exam-tests` free-practice queries and rejected on unlinked standalone `POST /exam-attempts`.

- [ ] **Step 2: Run Jest tests to verify RED**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/exam-attempts/exam-attempts.service.spec.ts src/modules/exam-tests/exam-tests.service.spec.ts src/modules/deadlines/deadlines.service.spec.ts --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implement Overdue Late Retakes, Wrong-Only Retry, Untimed/Ordinal flags, `ExamTest` Versioning & Frontend contracts**

Update `assignment-window.ts` (and check any existing callers/tests in `assignments.service.spec.ts` / `submissions.service.spec.ts` so on-time vs late status is tracked cleanly), `ExamAttemptsService` (including `assignmentInfo.canRetake` for overdue items!), `SubmissionsService`, `DeadlinesService`, `ExamTestsService`, `types.ts`, `schemas.ts`, and `mocks/exam-v2.ts`.

- [ ] **Step 4: Run full Backend Jest suite to verify GREEN and zero regressions**

Run: `Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test -- --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npm run typecheck`
Expected: All Backend unit suites PASS.

- [ ] **Step 5: Commit Task 7**

Run: `Set-Location d:\WEB-IELTS; git add Backend/src/database/schemas Backend/src/common/utils/assignment-window.ts Backend/src/modules/exam-attempts Backend/src/modules/submissions Backend/src/modules/deadlines Backend/src/modules/exam-tests Backend/src/modules/assignments frontend/src/lib/api; git commit -m "feat(exam-v2-api): add overdue late retakes, wrong-only retry, untimed mode, and ExamTest draft versioning"`

---

### Task 8: Frontend — Screen 3 (`PhongThi` CBT Room 2.0), Screen 20 (`GVKhoDe`) & Screen 1 Deep-Links

**Files:**
- Create: `frontend/src/components/exam/cbt-notes-drawer.tsx`
- Create: `frontend/src/components/exam/cbt-score-ring-popover.tsx`
- Create: `frontend/src/components/exam/matching-headings-passage.tsx`
- Modify: `frontend/src/components/exam/reading-annotations.tsx`
- Modify: `frontend/src/app/student/exam/[attemptId]/page.tsx`
- Modify: `frontend/src/app/student/exam/[attemptId]/result/page.tsx`
- Modify: `frontend/src/components/exam/result/exam-result-hero.tsx`
- Modify: `frontend/src/app/teacher/question-bank/page.tsx`
- Modify: `frontend/src/app/teacher/question-bank/new/page.tsx`
- Modify: `frontend/src/app/teacher/question-bank/[testId]/edit/page.tsx`
- Create: `frontend/src/app/student/exam/[attemptId]/cbt-room-rise-v4.test.tsx`

**Interfaces:**
- Consumes: `lockedCorrectQuestionIds`, `attemptOrdinal`, `retryWrongOnly`, `ExamTestPurpose`, `activeVersion`, `hasDraft`, `draftVersion` from Task 7.
- Produces:
  - `/student/exam/[attemptId]` supporting normal mode, Wrong-Only Retry mode (`lockedCorrectQuestionIds`), and In-Room Review mode (`?view=review`, gated by `examAttemptsApi.getReview(attemptId)`), 3-theme room switcher (`Sáng / Tối / Bảo vệ mắt`), Listening `attemptOrdinal === 1` strict continuous audio vs `attemptOrdinal >= 2` (`-5s`, `+5s`, scrub bar, volume), collapsible `<CbtNotesDrawer />` (`Ghi chú [N]`), inline `<MatchingHeadingsPassage />` drag-and-drop + click-to-assign paragraph dropzones, and fixed RISE 4.0 bottom navigator.
  - `/teacher/question-bank` (`GVKhoDe`) with Purpose + Skill dual filters, `vX đang dùng · có nháp vY` version badges, and draft-vs-publish actions in the editor.

- [ ] **Step 1: Write failing Frontend tests for CBT Room 2.0 & Question Bank Versioning**

In `cbt-room-rise-v4.test.tsx`, test:
1. Wrong-Only Retry renders `lockedCorrectQuestionIds` inputs disabled with `"Đã đúng ở lần trước"`, leaving only wrong/blank questions editable.
2. `?view=review` renders the header `<CbtScoreRingPopover />` (`7.0 Band`), inline wrong strikethrough + correct answer, and expandable `Giải thích ▾`.
3. `Ghi chú [N]` toggle opens `<CbtNotesDrawer />` listing passage highlights/notes with jump-to-quote and edit/delete.
4. `MATCHING_HEADINGS` passage paragraphs `A..F` accept heading assignment via dropzone / click-picker and sync with the right-pane answer state.
5. Listening `attemptOrdinal === 1` hides seek/±5s controls in strict exam mode, whereas `attemptOrdinal === 2` exposes `-5s`, `+5s`, and range scrubber.

- [ ] **Step 2: Run Vitest to verify RED**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/app/student/exam/[attemptId]/cbt-room-rise-v4.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement CBT Room 2.0 (`PhongThi`), Question Bank (`GVKhoDe`) & Screen 1 (`Main`) `Làm lại câu sai` / `Xem lại bài làm` wiring**

Implement `<CbtNotesDrawer />`, `<CbtScoreRingPopover />`, `<MatchingHeadingsPassage />`, upgrade `/student/exam/[attemptId]/page.tsx`, wire `Làm lại câu sai` (`examAttemptsApi.start({ ..., retryWrongOnly: true })`) and `Xem lại bài làm` (`/student/exam/${attemptId}?view=review`) on `/student/exam/[attemptId]/result/page.tsx`, and upgrade `/teacher/question-bank` + test editors.

- [ ] **Step 4: Run Vitest (including existing `exam-v2` & `cbt-reliability` suites) to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/app/student/exam/[attemptId]/cbt-room-rise-v4.test.tsx src/app/student/exam/[attemptId]/result/exam-result-rise-v4.test.tsx src/lib/exam-v2.test.tsx src/lib/cbt-reliability.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 8**

Run: `Set-Location d:\WEB-IELTS; git add frontend/src/components/exam "frontend/src/app/student/exam/[attemptId]" frontend/src/app/teacher/question-bank; git commit -m "feat(cbt-room): upgrade PhongThi CBT room 2.0 and GVKhoDe question bank versioning to RISE 4.0"`

---

## Wave 5 — Assignments, Daily Goals & Parallel Extensions (Screens 4, 9, 17 + `/teacher/extensions`)

### Task 9: Backend — `DailyGoalsModule`, Parallel Full-Day + Manual Extensions & Next-Week Schedule Health

**Files:**
- Create: `Backend/src/database/schemas/daily-goal.schema.ts`
- Modify: `Backend/src/database/schemas/extension-request.schema.ts`
- Modify: `Backend/src/database/schemas/dictation-progress.schema.ts`
- Modify: `Backend/src/database/scripts/script-models.util.ts`
- Modify: `Backend/src/database/schemas/schemas-integrity.spec.ts`
- Create: `Backend/src/modules/daily-goals/dto/daily-goal.dto.ts`
- Create: `Backend/src/modules/daily-goals/daily-goals.controller.ts`
- Create: `Backend/src/modules/daily-goals/daily-goals.service.ts`
- Create: `Backend/src/modules/daily-goals/daily-goals.module.ts`
- Create: `Backend/src/modules/daily-goals/daily-goals.service.spec.ts`
- Modify: `Backend/src/app.module.ts`
- Modify: `Backend/src/modules/extensions/dto/create-extension-request.dto.ts`
- Modify: `Backend/src/modules/extensions/extensions.controller.ts`
- Modify: `Backend/src/modules/extensions/extensions.service.ts`
- Modify: `Backend/src/modules/extensions/extensions.service.spec.ts`
- Modify: `Backend/src/modules/assignments/assignments.service.ts`
- Modify: `Backend/src/modules/deadlines/deadlines.service.ts`
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Create: `frontend/src/lib/api/endpoints/daily-goals.ts`
- Modify: `frontend/src/lib/api/endpoints/extensions.ts`
- Modify: `frontend/src/lib/api/endpoints/index.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`

**Interfaces:**
- Consumes: `Course`, `Enrollment`, `StudentAssignment`, `DictationProgress`, `TranslationSubmission`, `PenaltyTransaction`.
- Produces:
  - `DailyGoal` (`collection: 'daily_goals'`): `courseId`, `assignedBy`, `type: 'DICTATION' | 'RETRANSLATION'`, `title`, `dictationExerciseId?`, `examTestId?`, `passageId?`, `dailyTargetCount`, `startDateVn`, `endDateVn`, `penaltyOnMiss`, `status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED'`.
  - `POST /api/v1/daily-goals`, `GET /api/v1/daily-goals/teacher?courseId=`, `PATCH /api/v1/daily-goals/:id`, `GET /api/v1/daily-goals/student/today`.
  - `GET /api/v1/extensions/extendable-days` -> `ExtendableDayOption[]` (`dateVn`, `homeworkItems`, `dailyGoalItems`).
  - `POST /api/v1/extensions/day` (`{ dateVn: string; extendDays: number; reason?: string; requestManualReview?: boolean }`) -> `{ approvalMode: 'AUTO_QUOTA' | 'MANUAL_REVIEW'; status: 'approved' | 'pending'; batchGroupId: string; updatedAssignmentsCount: number; waivedDailyGoalsCount: number; remainingAutoQuota: number }`.
  - `PATCH /api/v1/extensions/batch/:batchGroupId/review` (`{ status: 'approved' | 'rejected'; reviewNote?: string }`).

- [ ] **Step 1: Write failing Backend tests for `DailyGoal`, Parallel Full-Day Extensions & Schema Index Integrity**

- In `schemas-integrity.spec.ts`, assert `daily_goals` indexes have zero compound unique `sparse: true` and `ExtensionRequestSchema`'s `unique_pending_per_student_assignment` uses `partialFilterExpression: { status: 'pending', studentAssignmentId: { $type: 'objectId' } }` (Review Focus #4).
- In `extensions.service.spec.ts` (Review Focus #4):
  1. `POST /extensions/day` on a date with 1 already-overdue assignment + 2 upcoming assignments + 1 active `DailyGoal` shifts only the 2 non-overdue assignments by `+extendDays`, creates day waiver for the `DailyGoal`, and consumes **1** monthly auto-quota (`used = 1/3`).
  2. When student already used `3/3` monthly auto-quotas, `POST /extensions/day` requires `reason` and creates `PENDING` (`MANUAL_REVIEW`) records under one `batchGroupId` without `E11000`, which teacher approves via `reviewBatch`.
- In `daily-goals.service.spec.ts`:
  1. `getStudentTodayGoals` computes today's completed dictation sentences (`completedAt` within `todayVn`) and active paragraph ordinal for `RETRANSLATION`.
  2. `DeadlinesService` charges `+1` penalty (`daily_goal:<goalId>:<studentId>:<dateVn>`) when yesterday's `penaltyOnMiss` goal was missed, and charges `0` when yesterday was covered by an approved full-day extension or before `course.startAt`.

- [ ] **Step 2: Run Jest tests to verify RED**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/database/schemas/schemas-integrity.spec.ts src/modules/extensions/extensions.service.spec.ts src/modules/daily-goals/daily-goals.service.spec.ts --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implement `DailyGoalsModule`, Parallel Full-Day + Manual Extensions, `DeadlinesService` hook & Frontend contracts**

Register `DailyGoalSchema` in `script-models.util.ts` (28 collections), update `DictationSentenceStat.completedAt`, implement `DailyGoalsModule` (and wire `todayDailyGoals` into `DashboardService.getStudentDashboard`), update `ExtensionsService`, `AssignmentsService`, `DeadlinesService`, `types.ts`, `schemas.ts`, `endpoints/daily-goals.ts`, `endpoints/extensions.ts`, and `mocks/router.ts`.

- [ ] **Step 4: Run Jest & Frontend typecheck to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test -- --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npm run typecheck`
Expected: All Backend unit suites PASS.

- [ ] **Step 5: Commit Task 9**

Run: `Set-Location d:\WEB-IELTS; git add Backend/src/app.module.ts Backend/src/database Backend/src/modules/daily-goals Backend/src/modules/extensions Backend/src/modules/assignments Backend/src/modules/deadlines Backend/src/modules/dashboard Backend/src/modules/dictation frontend/src/lib/api; git commit -m "feat(daily-goals-extensions): add daily goals module and parallel full-day auto-quota + manual teacher extensions"`

---

### Task 10: Frontend — Screens 4 (`DanhSachBai`), 9 (`XinGiaHan`), 17 (`GVGiaoBai`) & `/teacher/extensions`

**Files:**
- Modify: `frontend/src/app/student/assignments/page.tsx`
- Modify: `frontend/src/app/student/extensions/page.tsx`
- Modify: `frontend/src/app/teacher/assignments/page.tsx`
- Modify: `frontend/src/app/teacher/extensions/page.tsx`
- Create: `frontend/src/components/teacher/daily-goal-modal.tsx`
- Create: `frontend/src/app/student/extensions/student-extensions-rise-v4.test.tsx`
- Create: `frontend/src/app/student/assignments/student-assignments-rise-v4.test.tsx`

**Interfaces:**
- Consumes: `dailyGoalsApi`, `extensionsApi.getExtendableDays`, `extensionsApi.requestFullDay`, `extensionsApi.reviewBatch` from Task 9.
- Produces: RISE 4.0 UIs for Screens 4, 9, 17 and `/teacher/extensions`.

- [ ] **Step 1: Write failing Frontend tests for `DanhSachBai`, `XinGiaHan` Parallel Flow & `GVGiaoBai` Daily Goals**

- In `student-assignments-rise-v4.test.tsx`: assert `Bài tập hôm nay` card renders segmented progress bar (`X/Y đã hoàn thành`), `Xin gia hạn cả ngày` CTA, `Quá hạn` section with `Làm lại` CTA, and `Sắp tới` grouped by date.
- In `student-extensions-rise-v4.test.tsx`: assert 3-step `Xin gia hạn cả ngày` previews old -> new deadlines and submits auto-approved quota when `remaining > 0`, and switches cleanly to `Gửi giảng viên xét duyệt` (`requestManualReview: true`, requiring reason) when `0/3` auto-quotas remain.

- [ ] **Step 2: Run Vitest to verify RED**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/app/student/assignments/student-assignments-rise-v4.test.tsx src/app/student/extensions/student-extensions-rise-v4.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Screens 4, 9, 17 and `/teacher/extensions` in RISE 4.0**

Upgrade `/student/assignments`, `/student/extensions` (supporting both Full-Day & single-item manual requests + monthly history), `/teacher/assignments` (next-week unscheduled warning banner + `Mục tiêu mỗi ngày` section + `<DailyGoalModal />` + `Đang mở / Đã lên lịch / Đã đóng`), and `/teacher/extensions` (batch + single manual approval/rejection).

- [ ] **Step 4: Run Vitest & typecheck to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/app/student/assignments/student-assignments-rise-v4.test.tsx src/app/student/extensions/student-extensions-rise-v4.test.tsx src/app/teacher/assignments/new/new-assignment.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 10**

Run: `Set-Location d:\WEB-IELTS; git add frontend/src/components/teacher/daily-goal-modal.tsx frontend/src/app/student/assignments frontend/src/app/student/extensions frontend/src/app/teacher/assignments frontend/src/app/teacher/extensions; git commit -m "feat(wave5-ui): upgrade student assignments, parallel full-day extensions, and teacher daily goals to RISE 4.0"`

---

## Wave 6 — Mock Exams, Forecast, Dictation 2.0, Paragraph `A-B-C` Translation & Web Vocab Notebook (Screens 5, 6, 7, 8, 18, 19, 21)

### Task 11: Full-Stack — 90-Min Combined Mock Exams + Live Monitor & Practice/Forecast Hub (Screens 6 `LuyenThi`, 19 `GVThiThu`)

**Files:**
- Create: `Backend/src/database/schemas/mock-exam-session.schema.ts`
- Create: `Backend/src/database/schemas/mock-exam-participation.schema.ts`
- Modify: `Backend/src/database/scripts/script-models.util.ts`
- Modify: `Backend/src/database/schemas/schemas-integrity.spec.ts`
- Create: `Backend/src/modules/mock-exams/dto/mock-exam.dto.ts`
- Create: `Backend/src/modules/mock-exams/mock-exams.controller.ts`
- Create: `Backend/src/modules/mock-exams/mock-exams.service.ts`
- Create: `Backend/src/modules/mock-exams/mock-exams.module.ts`
- Create: `Backend/src/modules/mock-exams/mock-exams.service.spec.ts`
- Modify: `Backend/src/app.module.ts`
- Modify: `Backend/src/modules/exam-attempts/exam-attempts.service.ts`
- Modify: `Backend/src/modules/lessons/lessons.service.ts`
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Create: `frontend/src/lib/api/endpoints/mock-exams.ts`
- Modify: `frontend/src/lib/api/endpoints/index.ts`
- Modify: `frontend/src/lib/api/mocks/exam-v2.ts`
- Modify: `frontend/src/app/student/practice/page.tsx`
- Modify: `frontend/src/app/teacher/mock-exams/page.tsx`
- Create: `frontend/src/app/student/practice/practice-hub-rise-v4.test.tsx`

**Interfaces:**
- Consumes: `ExamTest` (`purpose: 'PRACTICE' | 'FORECAST' | 'MOCK_EXAM'`, `forecastImageUrls`), `ExamAttemptsService`.
- Produces:
  - `MockExamSession` (`collection: 'mock_exam_sessions'`) & `MockExamParticipation` (`collection: 'mock_exam_participations'`, unique index `{ sessionId: 1, studentId: 1 }`).
  - `POST /api/v1/mock-exams`, `GET /api/v1/mock-exams/student`, `POST /api/v1/mock-exams/:id/start`, `POST /api/v1/mock-exams/:id/advance-to-reading`, `GET /api/v1/mock-exams/teacher`, `GET /api/v1/mock-exams/:id/monitor`.
  - Universal `answersUnlockAt` gate in `ExamAttemptsService.buildResultPayload` & `getReview()` for attempts linked to a `MockExamParticipation` (`mockExamSessionId` on `ExamAttempt`).

- [ ] **Step 1: Write failing Backend & Frontend tests for 90-Min Combined Mock Exams, Placement Gate, `answersUnlockAt` Fence & 3-Tab Practice Hub**

- In `mock-exams.service.spec.ts`:
  1. Starting a `PERIODIC` mock exam when course `PLACEMENT` mock is uncompleted throws `403 PLACEMENT_REQUIRED` with `placementSessionId`.
  2. Valid `start` creates a 30-min Listening `ExamAttempt`; submitting Listening transitions to a 60-min Reading `ExamAttempt`; submitting Reading records `listeningBand`, `readingBand`, `overallBand`.
  3. **Review Focus #5:** Before `answersUnlockAt`, even a `35/40` (`Band 8.0`) mock exam attempt has `canViewAnswers: false` (`403 ANSWER_LOCKED` on `getReview()`); after `answersUnlockAt`, even an `18/40` (`Band 5.0`) mock exam attempt has `canViewAnswers: true`.
  4. `getMonitor` returns exact `submittedCount`, `inProgressCount`, `notStartedCount` across enrolled students.
- In `practice-hub-rise-v4.test.tsx`: assert `/student/practice` renders `Đang làm dở` resume banner, 3 tabs (`Đề luyện tập` with Full/Part + Timed/Untimed detail drawer, `Đề dự đoán` with Forecast image modal, `Đề thi thử` with Placement gate & live window status).

- [ ] **Step 2: Run Jest & Vitest to verify RED**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/mock-exams/mock-exams.service.spec.ts --runInBand; Set-Location d:\WEB-IELTS\frontend; npx vitest run src/app/student/practice/practice-hub-rise-v4.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `MockExamsModule`, `answersUnlockAt` fence, calendar/dashboard mock hooks, `/student/practice` (`LuyenThi`) & `/teacher/mock-exams` (`GVThiThu`)**

Register both schemas in `script-models.util.ts` (30 collections total) and `schemas-integrity.spec.ts`, wire `MOCK_EXAM` events into `LessonsService.getCalendarFeed`, wire automatic Listening -> Reading handoff on `/student/exam/[attemptId]`, and build `/student/practice` + `/teacher/mock-exams` (Create modal, Live Monitor card, milestone timeline).

- [ ] **Step 4: Run Jest & Vitest to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx jest src/database/schemas/schemas-integrity.spec.ts src/modules/mock-exams/mock-exams.service.spec.ts src/modules/exam-attempts/exam-attempts.service.spec.ts --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/app/student/practice/practice-hub-rise-v4.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 11**

Run: `Set-Location d:\WEB-IELTS; git add Backend/src/app.module.ts Backend/src/database Backend/src/modules/mock-exams Backend/src/modules/exam-attempts Backend/src/modules/lessons frontend/src/lib/api frontend/src/app/student/practice "frontend/src/app/student/exam/[attemptId]" frontend/src/app/teacher/mock-exams; git commit -m "feat(mock-exams): add 90-min combined L+R mock exams, live teacher monitor, and 3-tab practice/forecast hub"`

---

### Task 12: Full-Stack — Dictation 2.0: Transcript Auto-Import, Short Drills, `>25`-Word Splitter, `Alt+Shift` Skip & `80%` Pass Rule (Screens 7 `NgheChepKho`, 8 `NgheChep`, 21 `GVNgheChep`)

**Files:**
- Modify: `Backend/src/database/schemas/dictation-exercise.schema.ts`
- Modify: `Backend/src/database/schemas/dictation-progress.schema.ts`
- Modify: `Backend/src/modules/dictation/dto/dictation.dto.ts`
- Modify: `Backend/src/modules/dictation/dictation.controller.ts`
- Modify: `Backend/src/modules/dictation/dictation.service.ts`
- Modify: `Backend/src/modules/dictation/dictation.service.spec.ts`
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/lib/api/endpoints/dictation.ts`
- Modify: `frontend/src/lib/api/mocks/dictation.ts`
- Modify: `frontend/src/components/dictation/dictation-workspace.tsx`
- Modify: `frontend/src/components/dictation/dictation-workspace.test.tsx`
- Modify: `frontend/src/app/student/dictation/page.tsx`
- Modify: `frontend/src/app/student/dictation/[exerciseId]/page.tsx`
- Modify: `frontend/src/app/teacher/dictation/page.tsx`
- Modify: `frontend/src/components/teacher/dictation-exercise-editor.tsx`
- Modify: `frontend/src/app/student/exam/[attemptId]/result/page.tsx`

**Interfaces:**
- Consumes: `ExamTest` Listening transcripts/audio, `DailyGoal` student today summary from Task 9.
- Produces:
  - `DictationKind = 'LISTENING_SECTION' | 'FULL_TEST' | 'SHORT_DRILL'`.
  - `POST /api/v1/dictation/from-listening` (`{ examTestId: string; partId?: string }`) -> creates `DRAFT` `DictationExercise` with speaker labels & `[Q12]` tags stripped, `[mm:ss]` or word-proportional timings, and `sourceExamTestId`.
  - `splitLongDictationSentence(sentence: { text: string; startTime?: number; endTime?: number }): [SplitPart, SplitPart]` (exposed in teacher editor + `POST /api/v1/dictation/:id/sentences/:sentenceId/split`) and `longSentenceCount` (`wordCount > 25`) on teacher list items.
  - `DictationSentenceStat.skipped?: boolean`, `Alt+Shift` skip shortcut, `autoplayCount: 0 | 1 | 2 | 3` (`Tắt | 1 lần | 2 lần | 3 lần`), and `80%` exercise completion (`isCompleted = allSentencesResolved && completedCount >= Math.ceil(totalSentences * 0.8)`).

- [ ] **Step 1: Write failing Backend & Frontend tests for Transcript Import, `>25`-Word Split, `Alt+Shift` Skip & `80%` Completion**

- In `dictation.service.spec.ts`:
  1. `importFromListeningTest` strips `"Receptionist: "` and `"[Q1]...[/Q1]"`, extracts `[mm:ss]` timings or word-weighted timings across `AudioAsset.durationSeconds` so `R9` passes, and flags sentences with `> 25` words (`longSentenceCount = 1`).
  2. `splitSentence` splits a 30-word sentence at its clause comma into two `<= 20`-word sentences with fresh unique `_id`s and proportional `[startTime, midTime]` / `[midTime, endTime]`.
  3. Skipping 2 of 10 sentences (`skipped: true`) while completing 8/10 accurately yields `completedCount = 8` and `isCompleted = true` (`80%`), whereas completing 7/10 and skipping 3/10 yields `isCompleted = false` (`70% < 80%`).
- In `dictation-workspace.test.tsx`:
  1. Pressing `Alt+Shift` marks the current sentence skipped/incomplete and advances to the next sentence.
  2. `kind === 'SHORT_DRILL'` hides the upper `Đoạn đã chép` paragraph pane.
  3. Selecting autoplay `2 lần` replays the new sentence twice on advance.

- [ ] **Step 2: Run Jest & Vitest to verify RED**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/dictation/dictation.service.spec.ts --runInBand; Set-Location d:\WEB-IELTS\frontend; npx vitest run src/components/dictation/dictation-workspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Dictation 2.0 Backend & Screens 7, 8, 21 (+ Screen 1 Listening `Nghe chép chính tả bài này` CTA)**

Implement `DictationService` additions, Zod/types/mock updates, `DictationWorkspace` (`Alt+Shift`, `Tắt/1/2/3 lần`, `SHORT_DRILL` layout, `FULL_TEST` section filter, daily goal strip), `/student/dictation` (`NgheChepKho` filters `Tất cả | Từ bài đã làm | Full Test | Câu ngắn`), `/teacher/dictation` (`GVNgheChep` 2 tabs + `N câu quá dài` badge + 1-click `Tách thành 2 câu`), and link passed Listening results on Screen 1 (`Main`) to the linked dictation exercise.

- [ ] **Step 4: Run Jest & Vitest to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx jest src/modules/dictation/dictation.service.spec.ts --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/components/dictation/dictation-workspace.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 12**

Run: `Set-Location d:\WEB-IELTS; git add Backend/src/database/schemas/dictation-exercise.schema.ts Backend/src/database/schemas/dictation-progress.schema.ts Backend/src/modules/dictation frontend/src/lib/api frontend/src/components/dictation frontend/src/components/teacher/dictation-exercise-editor.tsx frontend/src/app/student/dictation frontend/src/app/teacher/dictation "frontend/src/app/student/exam/[attemptId]/result"; git commit -m "feat(dictation-v2): add Listening transcript import, >25-word splitter, Alt+Shift skip, 80% pass rule, and RISE 4.0 UI"`

---

### Task 13: Full-Stack — Paragraph `A-B-C` Bilingual Translation (Immediate Sample Unlock) & Web-Native Vocabulary Notebook (Screens 5 `SoTuVung`, 18 `GVChamDich`)

**Files:**
- Modify: `Backend/src/database/schemas/translation-submission.schema.ts`
- Modify: `Backend/src/modules/reading-translations/dto/reading-translation.dto.ts`
- Modify: `Backend/src/modules/reading-translations/reading-translations.service.ts`
- Modify: `Backend/src/modules/reading-translations/reading-translations.service.spec.ts`
- Modify: `Backend/src/modules/translations/dto/review-translation.dto.ts`
- Modify: `Backend/src/modules/translations/translations.service.ts`
- Modify: `Backend/src/modules/translations/translations.service.spec.ts`
- Modify: `Backend/src/modules/vocabulary/vocabulary.service.ts`
- Modify: `Backend/src/modules/vocabulary/vocabulary.service.spec.ts`
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/lib/api/mocks/exam-v2.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`
- Modify: `frontend/src/app/teacher/translations/page.tsx`
- Modify: `frontend/src/app/student/reading/[testId]/translate/[passageId]/page.tsx`
- Modify: `frontend/src/app/student/assignments/[studentAssignmentId]/translation/page.tsx`
- Modify: `frontend/src/app/student/vocab-notebook/page.tsx`
- Create: `frontend/src/app/student/vocab-notebook/vocab-notebook-rise-v4.test.tsx`
- Create: `frontend/src/app/teacher/translations/teacher-translations-rise-v4.test.tsx`

**Interfaces:**
- Consumes: `TranslationSubmission`, `DailyGoal` (`RETRANSLATION`), `UserVocabNotebook`.
- Produces:
  - `TranslationSegment`: `{ key: string; sourceHtml: string; translatedText: string; sampleHtml?: string; status: 'DRAFT' | 'SUBMITTED'; submittedAt?: string }`.
  - `TranslationVerdict = 'APPROVED' | 'NEEDS_REVISION'` (`Đạt` / `Cần dịch lại`) on `PATCH /api/v1/translations/:id/review`.
  - Immediate `sampleTranslationHtml` (and per-segment `sampleHtml`) unlock whenever `status === 'submitted' || status === 'reviewed'` (or `segment.status === 'SUBMITTED'` on a `RETRANSLATION` Daily Goal).
  - `UserVocabNotebookListResponse.summary`: `{ totalCount: number; learningCount: number; masteredCount: number; savedTodayCount: number }`.

- [ ] **Step 1: Write failing Backend & Frontend tests for Bilingual `A-B-C` Translation & Web-Native Vocab Notebook**

- In `reading-translations.service.spec.ts` & `translations.service.spec.ts`:
  1. Passage HTML with `<p>` blocks segments cleanly into `A, B, C...`; submitting immediately returns `sampleTranslationHtml` (User Rule #3) without waiting for teacher review.
  2. Active `RETRANSLATION` Daily Goal allows enrolled student to submit Paragraph `B` incrementally, unlocking Paragraph `B`'s sample immediately while keeping Paragraph `C` editable for tomorrow.
  3. Teacher `reviewTranslation` records `verdict: 'APPROVED' | 'NEEDS_REVISION'` and `teacherComment`.
- In `vocab-notebook-rise-v4.test.tsx`:
  1. `/student/vocab-notebook` renders RISE 4.0 summary stats (`Từ bạn đã lưu`, `Đang học`, `Đã thuộc`, `Lưu hôm nay`), groups entries by Vietnam saved date (`Theo ngày lưu`), toggles `Đang học ↔ Đã thuộc`, filters by search, and renders **zero** Google Sheets buttons or `Đã xuất` badges (User Rule #1).
- In `teacher-translations-rise-v4.test.tsx`:
  1. `/teacher/translations` renders `Chờ chấm` / `Đã chấm` queue + side-by-side `A, B, C` bilingual table (`Đoạn gốc` vs `Bản dịch của học viên`) + `Đạt` / `Cần dịch lại` verdict submission.

- [ ] **Step 2: Run Jest & Vitest to verify RED**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/reading-translations/reading-translations.service.spec.ts src/modules/translations/translations.service.spec.ts src/modules/vocabulary/vocabulary.service.spec.ts --runInBand; Set-Location d:\WEB-IELTS\frontend; npx vitest run src/app/student/vocab-notebook/vocab-notebook-rise-v4.test.tsx src/app/teacher/translations/teacher-translations-rise-v4.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Paragraph `A-B-C` Translation, Immediate Sample Unlock & Web-Native RISE 4.0 Vocab Notebook**

Implement backend segmentation, `RETRANSLATION` goal authorization & incremental submit, teacher `verdict`, vocabulary `summary` counts, Zod/types/mocks, `/teacher/translations` (`GVChamDich`), student translation pages, and `/student/vocab-notebook` (`SoTuVung`).

- [ ] **Step 4: Run Jest & Vitest to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx jest src/modules/reading-translations/reading-translations.service.spec.ts src/modules/translations/translations.service.spec.ts src/modules/vocabulary/vocabulary.service.spec.ts --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run src/app/student/vocab-notebook/vocab-notebook-rise-v4.test.tsx src/app/teacher/translations/teacher-translations-rise-v4.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit Task 13**

Run: `Set-Location d:\WEB-IELTS; git add Backend/src/database/schemas/translation-submission.schema.ts Backend/src/modules/reading-translations Backend/src/modules/translations Backend/src/modules/vocabulary frontend/src/lib/api frontend/src/app/teacher/translations frontend/src/app/student/reading frontend/src/app/student/assignments frontend/src/app/student/vocab-notebook; git commit -m "feat(translation-vocab): add bilingual A-B-C translation grading with immediate sample unlock and web-native RISE 4.0 vocab notebook"`

---

## Final Wave — Secondary Routes Polish & Whole-System Quality Gate

### Task 14: Secondary Pages RISE 4.0 Alignment (`/login`, `/profile`, `/notifications`, `/feedback`, `/admin/*`) & Full Quality Gate

**Files:**
- Modify: `frontend/src/app/login/page.tsx`
- Modify: `frontend/src/app/student/notifications/page.tsx`
- Modify: `frontend/src/app/teacher/notifications/page.tsx`
- Modify: `frontend/src/app/student/profile/page.tsx`
- Modify: `frontend/src/app/teacher/profile/page.tsx`
- Modify: `frontend/src/app/student/feedback/page.tsx`
- Modify: `frontend/src/app/admin/users/page.tsx`
- Modify: `frontend/src/app/admin/courses/page.tsx`
- Modify: `frontend/src/app/admin/feedbacks/page.tsx`
- Modify: `frontend/src/app/admin/audit/page.tsx`
- Modify: `frontend/src/app/admin/settings/page.tsx`

**Interfaces:**
- Consumes: All RISE 4.0 CSS variables (`light`, `dark`, `eye`) and chamfered UI primitives from Tasks 1–2.
- Produces: Cohesive RISE 4.0 visual parity across auth, utility, and admin routes + full 30-collection DB/Jest/Vitest/Build verification.

- [ ] **Step 1: Align secondary Auth, Profile, Notifications, Feedback & Admin pages to RISE 4.0 tokens (`0px` borders, chamfers, `eye` Sepia compatibility)**

Replace remaining hardcoded rounded cards or light-only background classes on `/login`, `/notifications`, `/profile`, `/feedback`, and `/admin/*` with RISE 4.0 CSS surface variables and chamfered primary CTAs without altering admin/auth business logic.

- [ ] **Step 2: Run full Backend quality gate (TypeScript, ESLint, Jest unit suites, Build, and isolated Test DB index sync if MongoDB test instance is active)**

Run:
```powershell
Set-Location d:\WEB-IELTS\Backend; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test -- --runInBand; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build
```
Expected: 100% suites PASS, 0 lint errors, clean NestJS build. (If local test MongoDB on `:27018` is running, also run `npm run init:test-db` and `npm run test:e2e -- --runInBand` to verify all 30 collections & E2E suites.)

- [ ] **Step 3: Run full Frontend quality gate (Typecheck, ESLint, Vitest all files, Next.js production build)**

Run:
```powershell
Set-Location d:\WEB-IELTS\frontend; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run --maxWorkers=3; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build
```
Expected: 100% Vitest files PASS, 0 ESLint errors/warnings, clean Next.js build.

- [ ] **Step 4: Run `git diff --check` and commit Task 14**

Run:
```powershell
Set-Location d:\WEB-IELTS; git diff --check -- ":!docs/full-system-audit/SYSTEM_RETEST_8eebc53_2026-12-12.md"; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; git add frontend/src/app/login frontend/src/app/student/notifications frontend/src/app/teacher/notifications frontend/src/app/student/profile frontend/src/app/teacher/profile frontend/src/app/student/feedback frontend/src/app/admin; git commit -m "feat(rise-v4): align auth, profile, notifications, and admin screens to RISE 4.0 3-theme tokens"
```
Expected: Clean working tree across all 21 Prototype screens + operational routes.
