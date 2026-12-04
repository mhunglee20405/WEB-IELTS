# Teacher Calendar Lesson Deletion & Real-Time Status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable teachers/admins to permanently delete scheduled lessons and automatically compute real-time lesson statuses (`scheduled` / `live` / `completed`) while hiding past lessons by default on the Teacher Calendar.

**Architecture:** Backend computes real-time lesson status deterministically in `LessonsService.mapLesson` (preserving explicit `cancelled` status) and exposes hard deletion via `DELETE /api/v1/lessons/:id` (`LessonsService.remove`) alongside optional `hidePast` filtering. Frontend shares a pure `computeLiveLessonStatus` / `isPastLesson` helper, ticks current time every 30s on `TeacherCalendarPage`, hides past lessons by default with a compact toggle when past lessons exist, and adds confirmed lesson deletion in both `TeacherCalendarPage` and `LessonModal`.

**Tech Stack:** NestJS, Mongoose, Jest (Backend); Next.js, React Query, Tailwind CSS, Vitest (Frontend).

**Spec:** User request — Teacher Calendar: (1) add ability to delete created lessons, (2) make lesson status update automatically in real time and hide past lessons.

## Global Constraints

- Preserve `PATCH /api/v1/lessons/:id/cancel` soft-cancel behavior and all existing RBAC/ownership checks (only Admin or owning course Teacher may mutate/delete a lesson).
- Explicitly `cancelled` lessons must remain `cancelled` regardless of current time.
- All display times and date grouping remain in `Asia/Ho_Chi_Minh` (GMT+7).
- Use `ConfirmDialog` before deleting a lesson (never delete on a single accidental click).

## Review Focus

- Deleting a lesson owned by another teacher must return `403 Forbidden`; invalid ObjectId or non-existent lesson must return `404 NotFoundException`.
- A lesson whose `startAt <= now < endAt` must automatically show `live` (`Đang diễn ra`) even if persisted DB `status` is still `scheduled`.
- A lesson whose `endAt <= now` must automatically show `completed` (`Đã kết thúc`) and be hidden by default on the Teacher Calendar.
- When all lessons in the current week are in the past, the calendar must cleanly show empty state + the compact count toggle (`Hiện N buổi đã qua`) rather than looking broken.
- Deleting a lesson from `LessonModal` or `TeacherCalendarPage` must invalidate `["teacher", "lessons"]` and `teacherKeys.dashboard` queries immediately.

---

### Task 1: Backend — Real-time lesson status, `hidePast` filter, and `DELETE /lessons/:id`

**Files:**
- Modify: `Backend/src/modules/lessons/dto/lesson-query.dto.ts`
- Modify: `Backend/src/modules/lessons/lessons.service.ts`
- Modify: `Backend/src/modules/lessons/lessons.controller.ts`
- Test: `Backend/src/modules/lessons/lessons.service.spec.ts`

**Interfaces:**
- Produces:
  - `computeEffectiveLessonStatus(persistedStatus: LessonStatus, startAt: Date, endAt: Date, now?: Date): LessonStatus`
  - `LessonsService.remove(id: string, actor: UserDocument): Promise<{ deleted: true; id: string }>`
  - `DELETE /api/v1/lessons/:id` → `{ deleted: true, id: string }`
  - `LessonQueryDto.hidePast?: boolean`

- [ ] **Step 1:** Add unit tests in `lessons.service.spec.ts` covering real-time status (`scheduled`, `live`, `completed`, `cancelled` preserved), `remove()` ownership check + deletion, and `hidePast` filter.
- [ ] **Step 2:** Implement `computeEffectiveLessonStatus`, `hidePast` query filter, and `remove()` in `lessons.service.ts`, `lesson-query.dto.ts`, and `lessons.controller.ts`.
- [ ] **Step 3:** Run `npx jest src/modules/lessons/lessons.service.spec.ts` and `npm run build` in `Backend/`.

---

### Task 2: Frontend — Real-time lesson status helper, delete API endpoint, and `LessonCard` / `LessonModal` updates

**Files:**
- Create: `frontend/src/lib/time/lesson-status.ts`
- Modify: `frontend/src/lib/api/endpoints/lessons.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`
- Modify: `frontend/src/components/student/lesson-card.tsx`
- Modify: `frontend/src/components/teacher/lesson-modal.tsx`
- Test: `frontend/src/lib/api/lesson-contract.test.ts`

**Interfaces:**
- Produces:
  - `computeLiveLessonStatus(lesson: Pick<Lesson, "status" | "startTime" | "startAt" | "endTime" | "endAt">, nowMs?: number): LessonStatus`
  - `isPastLesson(lesson: Pick<Lesson, "status" | "startTime" | "startAt" | "endTime" | "endAt">, nowMs?: number): boolean`
  - `lessonsApi.remove(id: string): Promise<{ deleted: boolean; id: string }>`

- [ ] **Step 1:** Create `frontend/src/lib/time/lesson-status.ts` and add unit tests in `lesson-contract.test.ts`.
- [ ] **Step 2:** Add `lessonsApi.remove(id)` and mock `DELETE /lessons/:id` handler in `mocks/router.ts`.
- [ ] **Step 3:** Update `LessonCard` to render live status via `computeLiveLessonStatus` and hide Meet join button when `completed` or `cancelled`.
- [ ] **Step 4:** Update `LessonModal` to display automatic real-time status (with optional cancel toggle instead of stale manual status) and add a `"Xóa buổi học"` danger button with `ConfirmDialog`.

---

### Task 3: Frontend — Teacher Calendar real-time clock, hide past lessons by default, and delete button

**Files:**
- Modify: `frontend/src/app/teacher/calendar/page.tsx`
- Test: `frontend/src/components/teacher/teacher-admin-portal.test.tsx`

- [ ] **Step 1:** Add 30-second real-time `nowMs` tick in `TeacherCalendarPage`.
- [ ] **Step 2:** Filter out past lessons (`isPastLesson(lesson, nowMs)`) by default, showing a compact toggle button when `hiddenPastCount > 0`.
- [ ] **Step 3:** Show live status badge on lesson cards/pills and add a `"Xóa"` button with `ConfirmDialog` next to `"Chỉnh sửa"` on each lesson card.
- [ ] **Step 4:** Run full Backend + Frontend tests, typecheck, and builds (`verification-before-completion`).
