# Auto-Approved Extensions (3/Month) & Teacher Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Automatically approve student assignment extension requests within a strict 3-requests/month (`Asia/Ho_Chi_Minh`) quota, block requests once exhausted, notify the course teacher, and streamline the Teacher UI by removing manual extension approval from the sidebar in favor of a Header Notification Bell + `/teacher/notifications` inbox.

**Architecture:** `ExtensionsService.create` executes quota verification (`< 3` in VN month), `ExtensionRequest` creation (`status = APPROVED`), `StudentAssignment.effectiveDeadlineAt` update, `OVERDUE` status + penalty reversal inside a single MongoDB transaction locked on `StudentProfile`, then dispatches an in-app notification to `course.teacherId`. On the frontend, Mock & Live API layers normalize notification fields (`message`, `read`, `targetUrl`, `totalPages`), `/student/extensions` reflects instant auto-approval, `/teacher/extensions` becomes a read-only history log removed from the left sidebar, and `TeacherPortalShell` mounts the Header bell + `/teacher/notifications`.

**Tech Stack:** NestJS, Mongoose, Jest (Backend); Next.js App Router, React 19, TanStack Query, Tailwind CSS, Vitest + Testing Library (Frontend).

**Spec:** `docs/superpowers/specs/2026-12-04-auto-approved-extensions-design.md`

## Global Constraints

- Quota is strictly **3 extension requests per student per calendar month** in `Asia/Ho_Chi_Minh` (`createVnMonthBounds`), resetting on day `01` of the next month.
- Valid requests (`usedCount < 3`, not `passed`, `requestedDeadlineAt > effectiveDeadlineAt` and in the future) are immediately saved with `status = ExtensionRequestStatus.APPROVED` and `grantedDeadlineAt = requestedDate` — never `PENDING`.
- Teachers do **not** manually approve/reject extensions; `/teacher/extensions` is hidden from `PORTAL_NAV_ITEMS.teacher`, and the Header bell (`notificationsHref="/teacher/notifications"`) delivers teacher notifications.
- Git commits are deferred until explicit user confirmation (working tree holds multi-feature session changes).

## Review Focus

1. **4th request in same VN month:** Rejected with `400 Bad Request` (`usedCount >= 3`); `StudentAssignment.effectiveDeadlineAt` remains unchanged and no teacher notification is sent.
2. **Auto-approving an `OVERDUE` assignment with an active penalty:** Reverts `StudentAssignment.status` from `OVERDUE` to `NOT_STARTED` (or `SUBMITTED` if `lastSubmittedAt` exists), reverses active `PenaltyTransaction` (`deltaPoints: -activePenalty.deltaPoints`), and decrements `StudentProfile.penaltyPointsCache`.
3. **Requested deadline not strictly after current `effectiveDeadlineAt`:** Rejected with `400 Bad Request` before opening transaction or consuming monthly quota.
4. **Live Backend vs Frontend notification shape mismatch (`body`/`isRead`/`payload.targetUrl` vs `message`/`read`/`targetUrl`):** Normalized in both `NotificationsService.formatNotification` and `notificationsApi.list` so unread badges, body text, pagination `totalPages`, and `targetUrl` work in Live MongoDB mode and Mock mode alike.
5. **Cross-portal or external `targetUrl` in teacher notifications:** `sanitizeNextPath(item.targetUrl, ["teacher"])` strips `/admin/...`, `/student/...`, or `https://...` URLs.

---

### Task 1: Backend Auto-Approval Transaction, Penalty Reversal & Notification Normalization

**Files:**
- Modify: `Backend/src/modules/extensions/extensions.service.ts`
- Modify: `Backend/src/modules/extensions/extensions.controller.ts`
- Modify: `Backend/src/modules/notifications/notifications.service.ts`
- Modify: `Backend/src/modules/dashboard/dashboard.service.ts`
- Test: `Backend/src/modules/extensions/extensions.service.spec.ts`
- Test: `Backend/src/modules/notifications/notifications.service.spec.ts`

**Interfaces:**
- Produces:
  - `POST /api/v1/extension-requests` (and `POST /api/v1/student-assignments/:id/extensions`) returning `ExtensionRequest` with `status: 'approved'`, `grantedDueAt: string`, `reviewNote: string`.
  - `GET /api/v1/notifications` returning `{ items: Array<{ id, type, title, body, message, isRead, read, targetUrl?, payload?, createdAt }>, total, totalPages, unreadCount, page, limit }`.
  - `GET /api/v1/dashboard/teacher` including `unreadNotificationsCount: number`.

- [ ] **Step 1: Update Backend unit tests in `extensions.service.spec.ts` and `notifications.service.spec.ts` (RED)**

Add/update tests in `Backend/src/modules/extensions/extensions.service.spec.ts`:
- `auto-approves extension request when within monthly quota (< 3), updates effectiveDeadlineAt, reverses active overdue penalties, and notifies course teacher`
- `throws BadRequestException when student has already used 3 requests in current VN month`
- `throws BadRequestException before transaction when requestedDeadlineAt <= effectiveDeadlineAt`

Add test in `Backend/src/modules/notifications/notifications.service.spec.ts`:
- `maps message, read, targetUrl, and totalPages in findMyNotifications for frontend compatibility`

- [ ] **Step 2: Run Backend Jest specs to verify RED failure**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/extensions/extensions.service.spec.ts src/modules/notifications/notifications.service.spec.ts`
Expected: FAIL (`expected "approved", received "pending"` and missing `message`/`totalPages`).

- [ ] **Step 3: Implement auto-approval in `ExtensionsService.create`, payload normalization in `NotificationsService`, and `unreadNotificationsCount` in `DashboardService.getTeacherDashboard`**

In `Backend/src/modules/extensions/extensions.service.ts`:
- Load `course = await this.courseModel.findById(assignment.courseId).exec()`.
- Inside `session.withTransaction`:
  - Lock `StudentProfile` (`metadata.lastExtensionQuotaCheckAt`).
  - Count monthly requests in VN month bounds (`usedCount`); throw `BadRequestException` if `usedCount >= 3`.
  - Save `ExtensionRequest` with `status: ExtensionRequestStatus.APPROVED`, `grantedDeadlineAt: requestedDate`, `reviewedAt: now`, `reviewNote: \`Hệ thống tự động duyệt (${usedCount + 1}/3 lượt trong tháng)\``.
  - Update `studentAssignment.originalDeadlineAt ??= studentAssignment.effectiveDeadlineAt`, `studentAssignment.effectiveDeadlineAt = requestedDate`, revert `OVERDUE` status to `SUBMITTED` / `NOT_STARTED`, reverse active overdue `PenaltyTransaction`s (`actorId: student._id`), and `await studentAssignment.save({ session })`.
- Post-transaction: notify `course.teacherId` (`type: NotificationType.EXTENSION_REVIEWED`, `title: \`Học viên gia hạn bài tập (${usedCount + 1}/3 lượt tháng)\``, `body` with student name + assignment title + new VN deadline + reason, `payload.targetUrl: \`/teacher/assignments/${extractObjectId(assignment._id)}/results\``) and log `EXTENSION_AUTO_APPROVED` to `AuditService`.

In `Backend/src/modules/notifications/notifications.service.ts`:
- Add `totalPages: Math.max(1, Math.ceil(total / limit))` in `findMyNotifications`.
- Add `message: raw.body`, `read: Boolean(raw.isRead)`, `targetUrl: raw.payload?.targetUrl` in `formatNotification`.

In `Backend/src/modules/dashboard/dashboard.service.ts`:
- Query `unreadNotificationsCount` for `teacher._id` (`isRead: false`) in `getTeacherDashboard` and include it in both empty-courses and normal return objects.

- [ ] **Step 4: Run Backend test suites to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\Backend; npx jest src/modules/extensions/extensions.service.spec.ts src/modules/notifications/notifications.service.spec.ts src/modules/dashboard/dashboard.service.spec.ts`
Expected: PASS (all suites exit `0`).

---

### Task 2: Frontend API Contracts, Mock Auto-Approval & Notification Normalization

**Files:**
- Modify: `frontend/src/lib/api/types.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/lib/api/query-keys.ts`
- Modify: `frontend/src/lib/api/endpoints/notifications.ts`
- Modify: `frontend/src/lib/api/endpoints/extensions.ts`
- Modify: `frontend/src/lib/api/mocks/data.ts`
- Modify: `frontend/src/lib/api/mocks/router.ts`
- Test: `frontend/src/lib/api/contracts.test.ts`

**Interfaces:**
- Consumes: Task 1 live API shapes (`/extension-requests`, `/notifications`, `/dashboard/teacher`).
- Produces:
  - `extensionsApi.listAll(query?: { page?: number; limit?: number }): Promise<PaginatedResponse<ExtensionRequestItem>>`
  - `notificationsApi.markAllAsRead(): Promise<{ modifiedCount: number }>`
  - `teacherKeys.notificationsRoot`, `teacherKeys.notificationsList(filter, page)`, `teacherKeys.notificationsUnreadCount`, `teacherKeys.extensionsAll(page)`
  - `TeacherDashboardResponse.unreadNotificationsCount?: number`

- [ ] **Step 1: Update `contracts.test.ts` to assert auto-approval, deadline advancement, and 3/month quota enforcement (RED)**

Update `frontend/src/lib/api/contracts.test.ts`:
- Submitting extension on `sa-03` and `sa-04` returns `status: "approved"`, sets `grantedDueAt`, advances `sa.effectiveDueAt`, and records a notification.
- 4th request in the same VN month (`sa-05`, given 1 initial mock extension + 2 new) rejects with `400` and `code: "EXTENSION_MONTHLY_LIMIT_REACHED"`.

- [ ] **Step 2: Run `contracts.test.ts` to verify RED failure**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/lib/api/contracts.test.ts`
Expected: FAIL (`expected 'pending' to be 'approved'`).

- [ ] **Step 3: Implement API types, query keys, endpoint normalizers, and Mock Router auto-approval**

- Add `unreadNotificationsCount?: number` to `TeacherDashboardResponse` in `types.ts` and `TeacherDashboardResponseSchema` in `schemas.ts`.
- Add `notificationsRoot`, `notificationsList`, `notificationsUnreadCount`, and `extensionsAll` to `teacherKeys` in `query-keys.ts`.
- Normalize live response items in `endpoints/notifications.ts` (`list`, `markAsRead`, and new `markAllAsRead` via `PATCH /notifications/read-all`).
- Add `listAll` in `endpoints/extensions.ts` (`GET /extensions` in mock, `GET /extension-requests` in live).
- Update `mocks/data.ts` (`ext-01` initialized as `"approved"` with `grantedDueAt` and system `decisionNote`) and `mocks/router.ts` (`POST /student-assignments/:id/extensions` validates `requestedDueAt > sa.effectiveDueAt`, enforces `usedThisMonth < 3`, saves `status: "approved"`, updates `sa.effectiveDueAt`, reverses active penalties on `saId`, pushes teacher notification, supports `GET /extensions` and `PATCH /notifications/read-all`, and returns `unreadNotificationsCount` in `/teacher/dashboard`).

- [ ] **Step 4: Run `contracts.test.ts` to verify GREEN**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/lib/api/contracts.test.ts`
Expected: PASS.

---

### Task 3: Student Auto-Approval UX & Teacher Notification Inbox + Sidebar Cleanup (Cách 1)

**Files:**
- Modify: `frontend/src/app/student/extensions/page.tsx`
- Modify: `frontend/src/lib/auth/roles.ts`
- Modify: `frontend/src/components/layout/portal-shell.tsx`
- Create: `frontend/src/components/teacher/teacher-portal-shell.tsx`
- Modify: `frontend/src/app/teacher/layout.tsx`
- Create: `frontend/src/app/teacher/notifications/page.tsx`
- Modify: `frontend/src/app/teacher/dashboard/page.tsx`
- Modify: `frontend/src/app/teacher/extensions/page.tsx`
- Test: `frontend/src/components/student/student-execution.test.tsx`
- Test: `frontend/src/components/teacher/teacher-admin-portal.test.tsx`

**Interfaces:**
- Consumes: Task 2 `extensionsApi.listAll`, `notificationsApi.list` / `markAsRead` / `markAllAsRead`, `teacherKeys`, `TeacherDashboardResponse.unreadNotificationsCount`.
- Produces:
  - Updated `/student/extensions` auto-approval copy & exhausted lockout.
  - `/teacher/notifications` page + `TeacherPortalShell` unread badge in Header + streamlined `PORTAL_NAV_ITEMS.teacher` (without `/teacher/extensions`).
  - Read-only `/teacher/extensions` history table.

- [ ] **Step 1: Update Student & Teacher portal tests for auto-approval and Teacher notifications/nav (RED)**

- In `frontend/src/components/student/student-execution.test.tsx`: assert submitting a valid extension displays auto-approval confirmation (`/Hệ thống đã tự động duyệt gia hạn/i`) and exhausting `3/3` disables the submit button.
- In `frontend/src/components/teacher/teacher-admin-portal.test.tsx`: assert `getPortalNavItems("teacher")` does NOT include `/teacher/extensions`, `TeacherExtensionsPage` renders read-only auto-approved history without `"Phê duyệt"` / `"Từ chối"` buttons, and `TeacherNotificationsPage` renders unread notifications, strips cross-portal/external `targetUrl`, and marks notifications as read.

- [ ] **Step 2: Run Student & Teacher portal tests to verify RED failure**

Run: `Set-Location d:\WEB-IELTS\frontend; npx vitest run src/components/student/student-execution.test.tsx src/components/teacher/teacher-admin-portal.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Student Extensions UX, Teacher Sidebar/Header Bell, `/teacher/notifications`, `/teacher/dashboard`, and read-only `/teacher/extensions`**

- `frontend/src/app/student/extensions/page.tsx`: update copy to reflect instant system auto-approval (max 3/month GMT+7), show `"Hệ thống"` label on system notes, and lock inputs/button when `usedThisMonth >= maxPerMonth`.
- `frontend/src/lib/auth/roles.ts`: remove `{ href: "/teacher/extensions", label: "Duyệt gia hạn" }` from `PORTAL_NAV_ITEMS.teacher`; add `"/teacher/notifications": "Thông báo giảng dạy"` and update `"/teacher/extensions": "Lịch sử gia hạn bài tập"` in `EXACT_ROUTE_TITLES`.
- `frontend/src/components/layout/portal-shell.tsx`: enable `notificationsHref` for `"teacher"` (`"/teacher/notifications"`).
- `frontend/src/components/teacher/teacher-portal-shell.tsx` & `frontend/src/app/teacher/layout.tsx`: query unread count via `teacherKeys.notificationsUnreadCount` and pass to `<PortalShell portal="teacher" unreadNotificationsCount={unreadCount}>`.
- `frontend/src/app/teacher/notifications/page.tsx`: build Teacher Notifications inbox with filter tabs (`all`/`unread`/`read`), `"Đánh dấu tất cả đã đọc"`, per-item `"Đánh dấu đã đọc"`, and safe detail links (`sanitizeNextPath(item.targetUrl, ["teacher"])`).
- `frontend/src/app/teacher/dashboard/page.tsx`: replace `"Gia hạn chờ duyệt"` KPI card with `"Thông báo chưa đọc"` linking to `/teacher/notifications`.
- `frontend/src/app/teacher/extensions/page.tsx`: replace manual decision modal/buttons with clean read-only `"Lịch sử học viên gia hạn"` table (`extensionsApi.listAll`).

- [ ] **Step 4: Run full Backend & Frontend verification suites to confirm GREEN**

Run:
- `Set-Location d:\WEB-IELTS\Backend; npm test; if ($LASTEXITCODE -eq 0) { npm run build }`
- `Set-Location d:\WEB-IELTS\frontend; npx vitest run; if ($LASTEXITCODE -eq 0) { npm run typecheck }`
Expected: PASS (`0` test failures, `0` TypeScript/build errors).
