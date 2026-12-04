# Editable Core Academic Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable Admins to configure the 4 core academic policy parameters (`dailyOpenTimeHm` + `dailyWindowHours`, `passScorePercent`, `maxExtensionsPerMonth`, `overduePenaltyPoints`) on `/admin/settings`, persisted in MongoDB (`system_settings`) and enforced live across Backend & Frontend workflows.

**Architecture:** `SystemSettings` singleton document (`key: 'academic_policy'`) is managed by `SystemService` (`GET /api/v1/system/settings` for authenticated users, `PATCH /api/v1/system/settings` for `ADMIN`) and mirrored into an in-memory runtime config (`getRuntimeAcademicSettings` / `setRuntimeAcademicSettings`) loaded at `onModuleInit` and updated on every `PATCH`. `timezone.util.ts`, `ExtensionsService`, `DeadlinesService`, `DashboardService`, `AssignmentsService`, and `SubmissionsService` read from `getRuntimeAcademicSettings()`, while Frontend `AdminSettingsPage` and `TeacherNewAssignmentPage` consume `systemApi.getSettings()` / `systemApi.updateSettings()`.

**Tech Stack:** NestJS, Mongoose, class-validator, Jest (Backend); Next.js App Router, React 19, TanStack Query, Zod, Vitest (Frontend).

**Spec:** `docs/superpowers/specs/2026-12-04-editable-academic-settings-design.md`

## Global Constraints

- Only the 4 core settings are editable (`dailyOpenTimeHm`, `dailyWindowHours`, `passScorePercent`, `maxExtensionsPerMonth`, `overduePenaltyPoints`); `timezone` (`Asia/Ho_Chi_Minh`) and `oneOnOneMaxStudents` (`1`) remain read-only invariants.
- `PATCH /api/v1/system/settings` requires `@Roles(UserRole.ADMIN)`; non-admins receive `403 Forbidden`.
- When `overduePenaltyPoints === 0`, overdue processing still transitions `StudentAssignment.status` to `OVERDUE` without creating positive `PenaltyTransaction` records.
- Git commits remain deferred until explicit user confirmation.

## Review Focus

1. **Validation bounds:** Reject invalid `dailyOpenTimeHm` (not `00:00..23:59`), `dailyWindowHours` outside `1..168`, `passScorePercent` outside `1..100`, `maxExtensionsPerMonth` outside `0..20`, or `overduePenaltyPoints` outside `0..10`.
2. **Setting `maxExtensionsPerMonth = 0` or `5`:** `ExtensionsService.create` and `getQuota` immediately enforce the updated limit (`0` blocks all extension requests; `5` allows up to 5/month).
3. **Setting `overduePenaltyPoints = 0` or `2`:** `DeadlinesService.processOverdueAssignments` charges `2` points when set to `2`, and skips creating a `PenaltyTransaction` when set to `0`.
4. **Custom daily window (`dailyOpenTimeHm = "08:00"`, `dailyWindowHours = 12`):** `createVnDailyAssignmentBounds("2026-12-10")` produces `08:00+07:00` to `20:00+07:00`.
5. **Existing historical assignments:** Assignments that already saved explicit `targetScorePercent`, `openAt`, or `deadlineAt` keep their saved values.

---

### Task 1: Backend `SystemSettings` Schema, Endpoints & Live Policy Propagation

**Files:**
- Create: `Backend/src/database/schemas/system-settings.schema.ts`
- Create: `Backend/src/modules/system/dto/update-academic-settings.dto.ts`
- Modify: `Backend/src/common/constants/index.ts`
- Modify: `Backend/src/common/utils/timezone.util.ts`
- Modify: `Backend/src/modules/system/system.module.ts`
- Modify: `Backend/src/modules/system/system.controller.ts`
- Modify: `Backend/src/modules/system/system.service.ts`
- Modify: `Backend/src/modules/extensions/extensions.service.ts`
- Modify: `Backend/src/modules/deadlines/deadlines.service.ts`
- Modify: `Backend/src/modules/dashboard/dashboard.service.ts`
- Modify: `Backend/src/modules/assignments/assignments.service.ts`
- Modify: `Backend/src/modules/submissions/submissions.service.ts`
- Test: `Backend/src/modules/system/system.service.spec.ts`

- [ ] **Step 1: Add failing unit tests in `system.service.spec.ts` (RED)**
  - `getAcademicSettings()` returns defaults (`06:00`, `24`, `70`, `3`, `1`) when no DB doc exists, and hydrates runtime settings when DB doc exists.
  - `updateAcademicSettings()` persists updated values, updates `getRuntimeAcademicSettings()`, and updates `createVnDailyAssignmentBounds()` output immediately.
- [ ] **Step 2: Run Jest on `system.service.spec.ts` to verify RED**
- [ ] **Step 3: Implement `SystemSettings` schema, DTO, `GET/PATCH /system/settings`, runtime academic settings store, and wire into `timezone.util`, `ExtensionsService`, `DeadlinesService`, `DashboardService`, `AssignmentsService`, `SubmissionsService`**
- [ ] **Step 4: Run Backend Jest specs to verify GREEN**

---

### Task 2: Frontend API Contracts, Mock Router & Editable `/admin/settings` UI

**Files:**
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/lib/api/query-keys.ts`
- Modify: `frontend/src/lib/api/endpoints/system.ts`
- Modify: `frontend/src/lib/time/vn-time.ts`
- Modify: `frontend/src/lib/api/mocks/data.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`
- Modify: `frontend/src/app/admin/settings/page.tsx`
- Modify: `frontend/src/app/teacher/assignments/new/page.tsx`
- Test: `frontend/src/components/teacher/teacher-admin-portal.test.tsx`

- [ ] **Step 1: Add failing UI test in `teacher-admin-portal.test.tsx` (RED)**
  - `AdminSettingsPage` renders editable inputs for the 4 core academic rules (`Giờ mở bài hằng ngày`, `Thời lượng cửa sổ làm bài (giờ)`, `Ngưỡng qua bài & mở đáp án (%)`, `Hạn mức xin gia hạn (lượt/tháng)`, `Điểm phạt quá hạn`), keeps `Asia/Ho_Chi_Minh (GMT+7)` and `Tối đa 1 học viên hoạt động` read-only, validates & saves via `systemApi.updateSettings`, and displays confirmation feedback.
- [ ] **Step 2: Run Vitest on `teacher-admin-portal.test.tsx` to verify RED**
- [ ] **Step 3: Implement `systemApi.getSettings` / `updateSettings`, Mock Router `/system/settings`, editable `AdminSettingsPage`, and dynamic window preview on `TeacherNewAssignmentPage`**
- [ ] **Step 4: Run full Backend & Frontend test suites and TypeScript checks to verify GREEN**
