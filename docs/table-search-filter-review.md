# Catalogue search and filter design propagation

## Requirement

Use the admin course catalogue as the presentation reference. Move general table search out of filter panels into an expandable header icon. Apply its filter-panel and field styling throughout the relevant directories. Preserve searchable fields, filter fields/options, query parameters, debounce timing, explicit submission, reset behavior, pagination and permissions.

## Pages covered

| Page | Roles / routes | Change |
| --- | --- | --- |
| Course catalogue | All roles, `/courses` | Reference search extracted into the shared component; existing code/title matching retained. |
| Student directory | Admin `/admin/students`; Coordinator `/coordinator/students` | General student search moved to header; original attribute filters remain in panel. |
| Advising students | Advisor / Coordinator `/advising/students` | Student search moved to header; original debounce and filters retained. |
| Bachelor projects | Admin `/admin/bachelor-projects` | Code/title/supervisor search moved to header; major filter retained. |
| Bachelor offerings | Admin `/admin/bachelor-offerings` | Existing academic-term selector moved into the separate filter panel. No search added. |
| Course offerings | Admin `/admin/course-offerings` | Shared catalogue panel/field styling; existing fields and matching logic unchanged. No search added. |
| Standard schedule templates | `/coordinator/standard-schedules` | Shared catalogue filter styling; term/major/semester/publication filters retained. No search added. |
| Standard template create/edit | Coordinator `/coordinator/standard-schedules/new`, `/:templateId/edit` | Available-course search moved beside its course-picker heading; selection/component filters remain in panel. |
| Submitted graduation plans | Coordinator `/coordinator/graduation-plans` | Search moved to table header; advisor/date filters retained. |
| Mandatory-course removal requests | Coordinator `/coordinator/mandatory-course-removal-requests` | Search moved to table header; advisor/status/date filters retained. |
| Slot-change requests | Advisor / Coordinator `/advising/slot-change-requests` | Search moved to table header; explicit submit/clear retained, alongside the original filter fields. |
| Schedule activity history | Admin `/admin/schedule-history`; Coordinator `/coordinator/schedule-history`, including legacy redirects | Search moved to table header; action/date filtering and CSV behavior retain existing state/handlers. |
| Student's local schedule history | Advisor / Coordinator student details | Search separated from a compact filter disclosure; staged Apply/Clear and date validation retained. |
| Extra-hours requests | Coordinator `/coordinator/extra-hours-requests` | Catalogue filter styling/reset icon; existing student-ID and requesting-advisor **field filters** remain separate, with their original semantics. No combined search added. |
| Financial records | Admin / Coordinator `/financial-records` | Existing separate search now uses shared catalogue styling; 300ms debounce retained. |
| Notifications | All signed-in roles `/notifications` | Although a list rather than a table, its general search was separated consistently; status/category filtering retained. |

Tables with no search/filter facility were not given new business functionality. Grouping/view-navigation controls and form-specific prerequisite selection were not converted into general table searches.

## Investigation and implementation

Read `UI_UX_GUIDELINES.md`, the catalogue JSX/CSS, shared directory layout, custom directory headers, and every existing search/filter input and handler. Reused the original input props, values and callbacks rather than introducing new matching or query logic.

New files:

- `client/src/components/TableSearch.jsx`: presentation-only wrapper for the existing input. Same 30px magnifier, expanding rounded field up to 340px, active teal state, autofocus, Escape/focus return, retained query and reduced-motion support. Explicit-submit pages retain an Apply-search action and their existing submit callback.
- `client/src/components/tableSearch.css`: reference dimensions/colors, header placement, narrow-screen layout and compact embedded-history filter presentation.
- `client/testTableSearchDesign.mjs`: intercepted UI fixtures covering roles, header search, panel styling, original query parameters, keyboard behavior and local staged filtering.

Shared files:

- `AdvisingDirectoryLayout.jsx`: common search/header placement and catalogue panel class across roles; existing reset callbacks exposed through the reference reset icon.
- `adminFilters.css`: existing catalogue filter styles extended to all affected roles, including 320px desktop panels, 44px rounded fields, focus and picker styling.
- `courseOfferingDirectory.css`: strengthened existing non-admin catalogue viewport rules so theme margins do not displace the pagination footer.

Page integrations are in the files matching the page names above; course offerings and the template list inherit the change through the shared layout. `ScheduleHistoryFilters.jsx` provides the embedded-history integration.

Updated `testDirectoryPagination.mjs` and `testNotificationsDesign.mjs` to open the relocated search control before entering text; their result assertions were retained.

## Validation and database

Backend routes, authorization, Joi/Mongoose validation, schemas and API contracts are unchanged. No database connection, writes, fixtures, seeds or migrations were required. Browser tests intercept API requests; no real payments or emails are involved.

## Requirement-to-test matrix

| Acceptance criterion | Test / expected behavior | Result |
| --- | --- | --- |
| General search outside filters | 13 role/route cases at 1440px and 390px: search exists outside the filter panel | Passed 26 comparisons. |
| Match catalogue search design | 30px icon; usable expanded width; query remains after collapse/reopen | Passed. |
| Match filter styling | 320px desktop panels, fields at least 44px high with 14px radius; four additional filter-only routes checked | Passed. |
| Preserve search semantics | Existing search query keys receive entered value; submitted pages require their existing submit callback; debounced pages retain their handler | Passed intercepted request checks. |
| Preserve embedded-history semantics | Enter staged search, select action, Apply; trimmed search/action output matches original; Clear returns empty filters | Passed component UI check. |
| Preserve actual filtering/paging | Existing populated directory test: 10/25/50 rows, boundaries, filtered result and page reset, desktop/mobile controls | `node testDirectoryPagination.mjs` passed. |
| Preserve notifications | Populated list filtering, category/status/search, read actions, loading/empty/error/retry, responsive layout | `node testNotificationsDesign.mjs` passed. |
| Keyboard and accessibility | Focus input on expansion, Escape collapses and returns focus, hidden field inert, descriptive input names | Passed. |
| Responsive layout | No page overflow in tested role/route cases; search remains usable with filters open | Passed. |
| Static verification | `npm run lint`, `npm run build`, `git diff --check` | Passed; existing bundle-size warning remains. |

Commands run from `client` except `git diff --check`. The main UI command is `node testTableSearchDesign.mjs --screenshots`; `--local-only` runs the embedded-history check independently.

## Visual verification and limits

### Follow-up: search controls and course offerings

- Removed the additional custom clear and Enter buttons from `TableSearch.jsx`. All callers now use `type="search"` with its single native clear control, including inputs previously rendered as plain text. Existing explicit-submit handlers still run when Enter is pressed; clearing a submitted search reuses its existing clear handler.
- Added course-code/title search to `CourseOfferingListPage.jsx`. Like the catalogue, it performs trimmed, case-insensitive substring matching in the loaded collection, after existing server filters and before pagination. Search changes/clearing return to page one; filtered counts and a no-results message are shown. Backend filtering fields and API contracts are unchanged.
- `testTableSearchDesign.mjs` passed its desktop/mobile checks with an added assertion that the magnifier is the only search-bar button. `testDirectoryPagination.mjs --offerings-only` passed title/code search, no results, clearing, pagination and responsive footer checks. Lint/build passed; the existing build-size warning remains. All tests use intercepted APIs and make no database changes.

After-change images are in `docs/screenshots/table-search/`. Desktop catalogue and mobile catalogue/removal-request images were visually inspected, including open filter panels. These are fixture-based screenshots, not live account evidence. No before screenshots were captured for every destination.

The same handlers and filter options are retained, but every production record combination and browser was not tested. No backend business-rule audit or empirical usability study was performed. UI consistency, grouping, visible focus and keyboard control follow the applicable project guidelines; this is not a claim that unrelated screens have been redesigned or audited.
