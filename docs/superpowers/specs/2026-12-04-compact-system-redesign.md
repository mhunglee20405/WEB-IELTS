# Compact System-Wide UI Redesign — Design Spec (Approach A)

**Date:** 2026-12-04  
**Scope:** Full Frontend LMS (`Student`, `Teacher`, `Admin` portals + shared Design System & AppShell)

## 1. Problem & Goal
Across all 38 routes, excessive padding (`20px` cards, `32px` page gutters), oversized desktop controls (`48px` inputs, `44px` buttons), verbose two-line subtitles on every `PageHeader`, flat ungrouped 10-item sidebars, bulky KPI cards, and multi-row list cards create visual clutter and excessive scrolling.

**Goal:** Deliver a crisp, high-density, modern SaaS EdTech interface across the entire system while preserving **100% of existing features, URLs, accessibility semantics, dark mode contrast, and automated tests**.

## 2. Design Architecture (Two Layers)

### Layer 1: Shared Design System & AppShell (`globals.css`, `components/layout`, `components/ui`)
1. **Desktop-Compact / Mobile-Touch Controls**:
   - `.lms-input`: `min-height: 38px`, `padding: 0.4375rem 0.75rem`, `font-size: 0.875rem` on desktop (`@media (pointer: fine)`), automatically expanding to `min-height: 46px` and `16px` font on touch devices (`@media (pointer: coarse)`) to prevent iOS zoom.
   - `Button` (`buttonVariants`): `sm` → `min-h-8 px-2.5 py-1 text-xs`, `md` → `min-h-9 px-3.5 py-1.5 text-sm`, `lg` → `min-h-10 px-4 py-2 text-sm`.
   - `SearchInput`: sleek `h-9` height matching toolbar selects/buttons.
2. **Cards, Tables & Grids**:
   - `.lms-card`: compact `padding: 0.9375rem 1rem` (`15px 16px`), `gap: 0.5rem`, `border-radius: 0.625rem`.
   - `.lms-card-grid`: tighter `gap: 0.75rem` and `minmax(min(100%, 310px), 1fr)`.
   - `.lms-table`: tighter header (`0.5rem 0.875rem`, `0.75rem` uppercase/semibold) and body cell padding (`0.5625rem 0.875rem`, `0.8125rem` text).
3. **AppShell, Header, Sidebar & PageHeader**:
   - `Header`: `h-14` (`56px`) sleek stationary bar; compact user/logout/role-switcher controls.
   - `Sidebar`: `w-56` (`224px`) desktop width; `SidebarNav` supports optional `group` headers (`Học tập`, `Theo dõi & Hỗ trợ`, `Giảng dạy`, `Đề thi & Bài tập`, `Hệ thống`) with `lg:min-h-[36px] lg:py-1.5` compact desktop items (preserving `min-h-[44px]` for mobile touch & layout-shift tests).
   - `PortalShell`: omit redundant bottom `Footer` inside all authenticated portals (`showFooter={false}`) so workspace height is 100% dedicated to content.
   - `PageHeader`: `text-xl` bold title, single-line muted `text-xs` subtitle, tight `pb-3` bottom border.

### Layer 2: Portal-by-Portal Page Streamlining (3 Parallel Domains)
1. **Student Portal (`/student/**`)**:
   - `dashboard`: replace tall 4-card KPI grid with a sleek 4-cell inline stat strip; tighten spacing (`space-y-4`) and concise header copy.
   - `practice` & `practice/[testId]`: convert bulky card grid into a scannable horizontal row list (matching the redesigned Teacher Question Bank) with inline skill pill, difficulty, question/duration stats, and 1-click *Luyện tập* CTA; compact recent-attempts strip.
   - `assignments` & `AssignmentCard`: sleek single-row split layout with concise metadata and single primary CTA.
   - Remaining student pages (`courses`, `calendar`, `extensions`, `penalties`, `notifications`, `feedback`, `vocab-notebook`, `profile`): tighten vertical rhythm (`space-y-4`), concise subtitles, compact form/filter rows.
2. **Teacher Portal (`/teacher/**`)**:
   - `dashboard`: sleek horizontal KPI stat strip + compact 2-column layout for upcoming lessons & active courses.
   - `courses`: compact cards/rows with inline code, format, band target, student count, and single-row footer actions.
   - `students` & `students/[id]`: compact student directory toolbar & inline stat strip on student detail.
   - `assignments`, `assignments/[id]/results`, `extensions`, `question-bank/full-test-builder`: tighten vertical spacing (`space-y-4`), concise headers, compact filter selects (`h-9`).
3. **Admin Portal (`/admin/**`)**:
   - `users`, `courses`, `feedbacks`, `audit`, `settings`, `profile`: tighten page spacing (`space-y-4`), concise single-line subtitles, compact stat strips on `audit`/`settings`, sleeker toolbar selects (`h-9`), preserving all accessible labels, radio roles, and dialogs.
