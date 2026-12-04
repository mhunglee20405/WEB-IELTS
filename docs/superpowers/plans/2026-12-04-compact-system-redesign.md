# Compact System-Wide UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:dispatching-parallel-agents and superpowers:verification-before-completion to implement and verify this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Streamline visual density, navigation grouping, and page layouts across the entire IELTS LMS (`Student`, `Teacher`, and `Admin` portals) so every screen is compact, scannable, and effortless to use while keeping 100% of features and tests green.

**Architecture:** First apply compact design tokens, shell dimensions, and grouped sidebar navigation in shared UI primitives (`globals.css`, `components/layout`, `components/ui`). Then dispatch 3 isolated parallel subagents—one per portal (`Student`, `Teacher`, `Admin`)—with non-overlapping file ownership. Finish with full-suite Vitest, TypeScript, and Next.js production build verification.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS v4, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-compact-system-redesign.md`

## Global Constraints

- Preserve all route URLs, query keys, API calls, form validation schemas, and dark-mode contrast (`html.dark`).
- Preserve all Testing Library selectors (`role`, `aria-label`, `data-testid`, heading text keywords, and `SidebarNav` invariants in `app-shell.test.tsx`).
- Maintain touch accessibility (`@media (pointer: coarse)` keeps `>= 44px` hit targets while desktop pointer gets sleek `36–38px` controls).

## Review Focus

- `app-shell.test.tsx` asserts `min-h-[44px]`, `font-medium`, and `shadow-[inset_3px_0_0_0_#1d4ed8]` on `SidebarNav` links — use `min-h-[44px] lg:min-h-[36px]` so mobile touch & tests pass while desktop renders compact.
- `design-system.test.tsx` asserts `rounded-md` on `MetaTag`/`Badge`, `rounded-full` on `StatusBadge`, `bg-blue-700` on primary `Button`, and `bg-blue-50` on soft `Button` — preserve these exact classes.
- `phase12-features.test.tsx` asserts `/student/feedback` and `/admin/feedbacks` links in portal navigation — preserve all `PORTAL_NAV_ITEMS` hrefs.
- Dark mode contrast on new stat strips and compact list rows must use explicit `dark:` classes or `globals.css` supported tokens.
- Student Practice Library (`quiz-vocab-grammar.test.tsx`, `exam-v2.test.tsx`) asserts `Reading`, `Listening`, `Vocabulary`, `Grammar` tabs and test titles — keep all tab roles and titles intact.

---

### Task 1: Shared Foundation — Compact Tokens, AppShell, Grouped Sidebar & UI Primitives

**Files:**
- Modify: `frontend/src/app/globals.css`
- Modify: `frontend/src/lib/auth/roles.ts`
- Modify: `frontend/src/components/layout/sidebar.tsx`
- Modify: `frontend/src/components/layout/header.tsx`
- Modify: `frontend/src/components/layout/app-shell.tsx`
- Modify: `frontend/src/components/layout/portal-shell.tsx`
- Modify: `frontend/src/components/ui/page-header.tsx`
- Modify: `frontend/src/components/ui/button.tsx`
- Modify: `frontend/src/components/ui/search-input.tsx`

- [ ] **Step 1:** Update `.lms-input`, `.lms-card`, `.lms-card-grid`, `.lms-table`, `.lms-sidebar`, and `.lms-toolbar` in `globals.css` for crisp desktop density with `@media (pointer: coarse)` touch fallback.
- [ ] **Step 2:** Add `group?: string` metadata to `PortalNavEntry` in `roles.ts` (including `/student/vocab-notebook`) and render subtle section group headers in `SidebarNav` (`sidebar.tsx`) with `w-56` desktop sidebar.
- [ ] **Step 3:** Compact `Header` (`h-14`), `AppShell` (`p-3.5 md:p-5 lg:p-6`), `PortalShell` (`showFooter={false}`), `PageHeader` (`text-xl`, `text-xs` subtitle, `pb-3`), `Button` (`min-h-8` / `min-h-9`), and `SearchInput` (`h-9`).
- [ ] **Step 4:** Verify foundation tests (`app-shell.test.tsx`, `role-guard.test.tsx`, `design-system.test.tsx`, `roles.test.ts`).

---

### Task 2: Student Portal Streamlining (Parallel Agent 1)

**Files:**
- Modify: `frontend/src/app/student/dashboard/page.tsx`
- Modify: `frontend/src/app/student/practice/page.tsx`
- Modify: `frontend/src/app/student/practice/[testId]/page.tsx`
- Modify: `frontend/src/app/student/assignments/page.tsx`
- Modify: `frontend/src/components/student/assignment-card.tsx`
- Modify: `frontend/src/app/student/courses/page.tsx`
- Modify: `frontend/src/app/student/calendar/page.tsx`
- Modify: `frontend/src/app/student/extensions/page.tsx`
- Modify: `frontend/src/app/student/penalties/page.tsx`
- Modify: `frontend/src/app/student/notifications/page.tsx`
- Modify: `frontend/src/app/student/feedback/page.tsx`
- Modify: `frontend/src/app/student/vocab-notebook/page.tsx`
- Modify: `frontend/src/app/student/profile/page.tsx`

- [ ] **Step 1:** Convert `student/dashboard` KPI cards into a compact 4-column inline stat strip and tighten section spacing (`space-y-4`).
- [ ] **Step 2:** Redesign `student/practice` from bulky cards into a sleek horizontal row list (matching Teacher Question Bank) + compact recent attempts list; tighten `student/practice/[testId]`.
- [ ] **Step 3:** Compact `AssignmentCard` and tighten spacing/headers across remaining student pages while keeping all labels, headings, and test hooks intact.

---

### Task 3: Teacher Portal Streamlining (Parallel Agent 2)

**Files:**
- Modify: `frontend/src/app/teacher/dashboard/page.tsx`
- Modify: `frontend/src/app/teacher/courses/page.tsx`
- Modify: `frontend/src/app/teacher/students/page.tsx`
- Modify: `frontend/src/app/teacher/students/[id]/page.tsx`
- Modify: `frontend/src/app/teacher/assignments/page.tsx`
- Modify: `frontend/src/app/teacher/assignments/[id]/results/page.tsx`
- Modify: `frontend/src/app/teacher/extensions/page.tsx`
- Modify: `frontend/src/app/teacher/question-bank/full-test-builder/page.tsx`

- [ ] **Step 1:** Convert `teacher/dashboard` KPI cards into a compact stat strip and arrange upcoming lessons + active courses in a clean, tight layout (`space-y-4`).
- [ ] **Step 2:** Streamline `teacher/courses` cards into sleek compact cards with inline metadata (`Band · Học viên`) and single-row footer actions.
- [ ] **Step 3:** Tighten spacing, subtitles, and filter controls (`h-9`) across `students`, `students/[id]`, `assignments`, `assignments/[id]/results`, `extensions`, and `full-test-builder`.

---

### Task 4: Admin Portal Streamlining (Parallel Agent 3)

**Files:**
- Modify: `frontend/src/app/admin/users/page.tsx`
- Modify: `frontend/src/app/admin/courses/page.tsx`
- Modify: `frontend/src/app/admin/feedbacks/page.tsx`
- Modify: `frontend/src/app/admin/audit/page.tsx`
- Modify: `frontend/src/app/admin/settings/page.tsx`
- Modify: `frontend/src/app/admin/profile/page.tsx`

- [ ] **Step 1:** Tighten spacing (`space-y-4`), shorten verbose subtitles, and compact filter selects (`h-9`) across `users`, `courses`, and `feedbacks`.
- [ ] **Step 2:** Compact KPI/health cards and form sections on `audit`, `settings`, and `profile` while preserving all radio inputs, labels, and test selectors.

---

### Task 5: Full Verification (`verification-before-completion`)

- [ ] **Step 1:** Run `npm test` (`vitest run`) in `frontend/` and confirm 32/32 test files pass.
- [ ] **Step 2:** Run `npm run typecheck` (`tsc --noEmit`) and `npm run build` (`next build`) and confirm exit code `0`.
- [ ] **Step 3:** Restart Frontend dev server (`localhost:3000`) and verify live HTTP `200 OK` responses across portals.
