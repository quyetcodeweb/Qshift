# QShift UI/UX Redesign Plan

> Kế hoạch dưới đây ghi lại giai đoạn trước. Xem [bản rà soát giao diện QShift hiện tại](./QSHIFT_REDESIGN.md) và [bản mẫu tương tác](./qshift-ui-preview.html).

**Status:** Phase 1 complete; first approved implementation slice complete (design foundation, app shell, ADMIN Dashboard)  
**Scope:** React/Vite/Tailwind frontend only. Existing Express endpoints, MySQL schema, JWT authentication, role authorization, and business rules remain unchanged.

## 1. Architecture audit

### Frontend structure

| Area         | Current implementation                                                                                                     | Audit finding                                                                                                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App shell    | `App.jsx` owns all routes; `Layout.jsx` supplies a desktop `Sidebar`, mobile header/bottom navigation, outlet, and AI chat | Navigation is duplicated across `Layout.jsx` and `Sidebar.jsx`; the two representations can drift. There is no desktop top header.                                                       |
| Routing      | React Router v7, protected root route with nested role guards                                                              | Core access controls are correct. Some legacy URLs redirect (`/userPage`, `/employeeRoles`, `/shiftManagement`) rather than owning pages.                                                |
| Auth         | Login stores JWT and user in `localStorage`; `ProtectedRoute` checks client role; Axios interceptors log out on 401        | Keep this flow intact. Frontend checks improve UX only; server middleware remains the authorization source of truth.                                                                     |
| API client   | `services/api.js` centralizes base URL and JWT interceptor                                                                 | Most pages bypass the configured Axios instance and re-create authorization headers; this duplicates logic in at least 18 places.                                                        |
| Visual layer | Tailwind with Material Tailwind, Heroicons, Lucide, raw CSS, and Motion                                                    | The component vocabulary and icon language are mixed. Use one UI foundation for new shared primitives while preserving working dependencies during migration.                            |
| Pages        | 18 page files, 13 shared components                                                                                        | Many operational screens are 900–1,700 lines and combine fetching, derived business state, modal state and rendering. Refactor presentation incrementally; do not reimplement workflows. |

### Current route and feature inventory

| Audience | Route                 | Existing page / capability                                                                         | Redesign destination                                                       |
| -------- | --------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Admin    | `/`                   | `Dashboard`: schedule stats, employee counts, attendance state, roles, filters and chart-like data | Admin Dashboard                                                            |
| Admin    | `/employeePage`       | `EmployeePage`: employee CRUD, user status, roles and attendance context                           | People / Employee Management, with User access surfaced as a tab           |
| Admin    | `/createSchedule`     | `CreateSchedule`: schedule CRUD, shift definitions, generation controls/drafts                     | Schedule Management + Automatic Scheduling                                 |
| Both     | `/shifts`             | `ShiftsCalendar`: shared calendar, schedule notes, export, supplemental shifts; employee swap tab  | Shared Schedule / My Schedule                                              |
| Admin    | `/shiftSwaps`         | `ShiftSwapManagementPage`: swaps, availability requests and payroll feedback queue                 | Requests Management                                                        |
| Both     | `/availabilityPage`   | `AvailabilityPage`: staff availability and edit-request process                                    | Availability / Leave-style Requests (preserve current terminology and API) |
| Both     | `/attendance`         | `AttendancePage`: check-in/out, GPS settings and late requests                                     | Attendance                                                                 |
| Both     | `/attendance/history` | `AttendanceHistoryPage`: attendance records                                                        | Attendance History                                                         |
| Both     | `/payroll`            | `PayrollPage`: summaries, resolving items, adjustments, feedback, settings                         | Payroll / Payroll History                                                  |
| Admin    | `/statistics`         | `StatisticsPage`: workforce/schedule/attendance/payroll analytics                                  | Operations Analytics                                                       |
| Both     | `/notifications`      | `NotificationPage`: filters, read state, approval actions, bulk deletion                           | Notifications / Action Inbox                                               |
| Employee | `/profile`            | `ProfilePage`: profile, contacts, password, email preferences                                      | Personal Profile                                                           |
| Public   | `/login`              | `Login`: JWT sign-in                                                                               | Login (later polish; no flow change)                                       |

### Functional and data-flow audit

- Authentication is JWT-based. The backend re-checks the user and their current role/status on every protected request; this correctly prevents stale client role claims from authorizing access.
- Admin-only API routes include employee/user CRUD, schedule publishing/generation, attendance settings, availability approval, and privileged payroll actions. UI visibility must continue to follow the same ADMIN/EMPLOYEE boundaries.
- Core workforce model is already present: users, employees, shifts, roles, employee-role assignments, availability, schedules, attendance, payroll, adjustment/feedback, swap requests, notifications, drafts and supplemental-shift requests.
- Scheduling business constraints live in the backend. Existing documentation confirms role-aware assignment, availability checks, one-shift-per-day conflict prevention, load balancing, weekly/monthly limits, drafts and publishing. The redesign will only make those states and constraints easier to understand.
- Existing pages call APIs directly with `axios`; all currently used endpoints and request payloads will be preserved. No mock data will replace live results.

### Reusable UI already present

- `Layout`, `Sidebar`, `ProtectedRoute`, and `AppPopupProvider`
- `OperationalPageHeader` (already used by six operational screens)
- Schedule-related dialogs: automatic generation, drafts, export, settings, preview, add/edit shift
- Global toast and confirmation facilities through `window.appPopup` and `window.appConfirm`

### Issues found

1. **Navigation is duplicated and overloaded.** Desktop and mobile build independent menu arrays; the mobile bottom bar exposes 6–10 items with horizontal scrolling, exceeding the appropriate mobile primary-navigation density. The current active state only compares exact paths and does not express page hierarchy.
2. **No consistent desktop header.** Account, notifications, page context and primary actions move between sidebar and individual pages. This makes operational pages feel unrelated.
3. **Inconsistent visual language.** The application mixes Material Tailwind components, raw Tailwind controls, Heroicons and Lucide. Border radius ranges from `rounded-md` to `rounded-2xl`; colors shift between blue, green, cyan and generic gray as primary action colors.
4. **Repeated infrastructure.** Authorization-header helpers are declared across many pages/components, and page-header/card/table/modal patterns repeat with small visual variations.
5. **Large page files impede safe iteration.** For example, Dashboard (1,553 lines), ShiftsCalendar (1,730), CreateSchedule (1,518), Payroll (1,490) and EmployeePage (1,434) combine business orchestration and view code.
6. **Legacy and missing IA labels.** “User Management” and “Employee Management” currently share one destination; “Shift Management” redirects into scheduling. There is no separate employee dashboard route, standalone Settings route, or dedicated leave-request entity in the currently exposed API. These must be surfaced without inventing data or changing the backend.
7. **Responsive concerns.** Dense tables, calendar controls and action groups need intentional responsive variants. The bottom nav can horizontally scroll and its icon-only controls lack a shared touch-target/interaction contract.
8. **Accessibility and feedback inconsistency.** Some newer screens have labels and error states, but older dialogs still use native alerts and emoji as structural UI icons. Focus management, modal Escape behavior, reduced-motion behavior, consistent `aria-live`, and loading/empty/error states are not systematized.
9. **Dashboard needs hierarchy, not more widgets.** It already has substantial live data but mixes customization, filters, cards, chart controls and operational details with uneven spacing and overly compact controls on smaller breakpoints.

## 2. Target information architecture

The implementation keeps current URLs working. Labels/grouping change first; optional canonical URLs can be introduced only as aliases after all links and deep links are verified.

### Admin navigation

1. Overview — Dashboard
2. Workforce — Employees and user access (one page with explicit tabs)
3. Scheduling — Shared calendar, schedule management, automatic scheduling, availability
4. Operations — Attendance, payroll, requests
5. Insights — Statistics
6. Bottom utilities — Notifications, settings, profile/security, sign out

### Employee navigation (mobile-first)

1. Home — new employee-oriented summary using only existing schedule, attendance and notification data
2. Schedule — calendar plus shift-swap request flow
3. Check in — attendance and history
4. Requests — availability/edit and payroll feedback where supported by existing endpoints
5. More — payroll history, notifications and personal profile

The current employee routes remain usable throughout. A dedicated employee home will be introduced only after the admin foundation is stable and will not require a backend endpoint.

## 3. Design-system specification

This specification follows the UI UX Pro Max audit guidance: semantic tokens, 4/8px spacing rhythm, accessible focus states, 44px minimum touch targets where relevant, responsive content priority, and motion limited to meaningful transform/opacity feedback. The bundled design-system search could not run because Python 3 is unavailable in this environment; no system software was installed.

### Foundations

| Token family     | Direction                                                                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typeface         | Inter if added through the existing frontend asset/loading strategy; system sans fallback until then. Base 16px and 1.5 line-height for body text.       |
| Brand            | Indigo `#4F46E5` primary, `#4338CA` hover, `#EEF2FF` subtle surface. Blue can support data/informational states, not compete as a second primary.        |
| Neutrals         | App canvas `#F8FAFC`; surface `#FFFFFF`; strong text `#0F172A`; secondary text `#475569`; borders `#E2E8F0`.                                             |
| Semantic status  | Success emerald, warning amber, danger rose/red, info blue — always paired with text/icon, never color alone.                                            |
| Radius/elevation | 8px controls, 12px cards, 16px dialogs/sheets; one soft elevation scale and visible neutral borders.                                                     |
| Spacing          | 4, 8, 12, 16, 20, 24, 32, 40, 48px. Dashboard density is deliberately medium-high, with breathing room between sections.                                 |
| Typography       | Display 30/36 semibold; page title 24/32 semibold; section title 18/28 semibold; body 14–16/22–24; labels 12/16 medium. Data values use tabular figures. |
| Focus/motion     | 2–4px indigo focus ring with 3:1 state contrast; 150–220ms opacity/transform transitions; respect `prefers-reduced-motion`.                              |

### Shared primitives to build

- `AppShell`, `DesktopSidebar`, `MobileHeader`, `MobileNavigation`, `TopHeader`
- `PageHeader`, `PageActions`, `Breadcrumbs` (only for deep views)
- `Button`, `IconButton`, `StatusBadge`, `MetricCard`, `EmptyState`, `ErrorState`, `LoadingSkeleton`
- `FormField`, `SelectField`, `DateField`, `FilterBar`, `SearchField`
- `DataTable` shell with responsive card/list fallback, bulk-selection toolbar and empty/error/loading states
- `Dialog` shell with labelled title, Escape/overlay close policy, focus handling and destructive confirmation treatment

No new primitive should alter API calls, payloads, data transformation or permission checks.

## 4. Phased implementation plan

### Phase 1 — Audit (complete)

- Inventory routes, pages, shared components, API integration, JWT flow and database-facing domain logic.
- Document existing duplication, navigation and accessibility issues in this file.

### Phase 2 — Design System (first implementation slice)

- Add semantic CSS variables and Tailwind theme aliases without breaking existing utility classes.
- Add Inter with robust system fallback only if the project’s existing asset strategy supports it; otherwise retain system font until a follow-up decision.
- Create the primitive styles above in a small `components/ui` layer, initially using native semantic HTML plus Tailwind.
- Normalize toast, dialog, loading, empty, error, focus and destructive-action patterns. Migrate native alerts only where the same interaction is touched.

### Phase 3 — App shell (first implementation slice)

- Create a single role-aware navigation configuration consumed by desktop and mobile views.
- Redesign the desktop sidebar with clear groups, active trail, notification badge and separated account/security actions.
- Add a consistent desktop header for page context, notification entry and account menu; retain mobile header.
- Replace the scrolling mobile navigation with a maximum-five-destination primary nav and a More sheet/menu, while retaining access to every existing route.
- Preserve availability access gating and notification count refresh behavior.

### Phase 4A — Admin Dashboard (first implementation slice)

- Keep the five existing live dashboard requests and all filters/card selection logic.
- Establish a clearer page header: time/filter context, one primary action, secondary refresh/customization actions.
- Recompose content as: KPI row → attendance/coverage alert area → workforce trend/data visualization → actionable staff/status lists.
- Use accessible labels, empty/error/retry states, chart text alternative, responsive data density and a compact mobile order that prioritizes exceptions over secondary analytics.
- Extract presentational subcomponents only; retain the existing derived calculations and API result handling unchanged.

### Phase 4B — Remaining admin workflows

1. Workforce: EmployeePage and legacy user/role functionality.
2. Scheduling: CreateSchedule, calendar, shifts, auto-scheduling, drafts, exports and availability.
3. Operations: Attendance, attendance history, payroll and request queues.
4. Insights and notifications.
5. Settings entry points: consolidate existing schedule/payroll/account settings in the UI; do not claim unsupported general settings.

### Phase 4C — Employee portal

1. Employee dashboard from current schedules/attendance/notifications.
2. My schedule and shift swap.
3. Check-in/out and history.
4. Availability/edit requests and payroll feedback.
5. Payroll history, notifications and profile.

### Phase 5 — Responsive/accessibility hardening

- Validate 375px, 768px, 1024px and 1440px layouts, plus mobile landscape.
- Ensure calendar controls retain a touch-friendly alternative to any drag-dependent interaction.
- Verify no horizontal overflow, controls at least 44px where touch is primary, visible keyboard focus, semantic labels, logical heading order and contrast at WCAG AA.
- Verify reduced motion, dialog focus/escape, loading feedback and all empty/error/permission states.

### Phase 6 — QA and rollout

- Build and lint frontend after each slice.
- Smoke-test every route with admin and employee sessions.
- Verify role redirects, protected views, JWT-expiry/logout behavior and every API call touched by a redesign.
- Test destructive actions, schedule draft/publish, attendance actions, swap requests, availability approvals and payroll operations against existing endpoints.
- Report changed files and verification results at the end of every implementation slice.

## 5. First approved implementation boundary

Upon approval, the first code change set is deliberately limited to:

1. Semantic design tokens and shared presentational primitives.
2. A unified responsive app shell: Sidebar, header and mobile navigation.
3. The ADMIN Dashboard visual and responsive restructure.

Out of scope for that first slice: backend files, database/migrations, API contracts, scheduling calculations, attendance/payroll business rules, and redesigning other feature pages.

## 6. Acceptance criteria for the first slice

- Existing ADMIN and EMPLOYEE authentication/authorization paths work exactly as before.
- Current routes and API calls still resolve; no backend change is required.
- Both desktop and mobile navigation expose all destinations allowed for the active role.
- Dashboard displays the same live metrics/data filters as before, with usable loading, empty and error/retry states.
- Keyboard focus, icon labels, semantic headings, color contrast and destructive action feedback meet the design-system rules.
- `npm run lint` and `npm run build` complete successfully in `frontend`.
