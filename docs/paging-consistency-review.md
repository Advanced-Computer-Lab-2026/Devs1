# Paging consistency review — 25 November 2026

## Requirement

Use the course-offering paging layout across paginated views. Keep the footer anchored while data scrolls, align controls vertically, and give rows-per-page selectors the same shape and dimensions. Preserve filtering, page boundaries and data representation.

## Investigation and changes

Reviewed the project UI guidelines, shared pager/hook, individual manual pagers, scroll containers, responsive grid tracks and existing browser tests. Git was clean before this work.

| Modified/created files | Purpose |
| --- | --- |
| `client/src/components/DirectoryPagination.jsx` | Shared layout, accessible labels, 10/25/50 options, busy state and existing financial First page shortcut. Preserve explicit legacy financial page sizes. |
| `client/src/pages/courseOfferingDirectory.css` | Consistent 84×38 px selector with 10 px corners, 38 px buttons, alignment, ordering, focus and disabled styles. Keep footer outside scrolling data; eliminate unused mobile grid tracks and bound the catalogue results area. |
| `CourseOfferingListPage.jsx`, `ExtraHoursRequestDirectory.jsx` | Replace copied markup with the shared pager; retain existing slicing, page counts and handlers. |
| `FinancialRecordsPage.jsx` | Shared pager with server pagination, default 10 rows, selectable size, page-one reset on size/filter changes, and preserved filter/page-size query parameters. |
| `StudentGraduationPlansPanel.jsx`, `StudentExitExamRequestsPanel.jsx` | Shared controls and independent 10/25/50 server paging. Retain strict response validation, request cancellation, error handling and last-page recovery. Include page size in response identity to prevent stale responses being displayed. |
| `client/paginationLayoutChecks.mjs` | Measure footer position, selector dimensions/radius, control alignment/order and stability during vertical/horizontal data scrolling. |
| `client/testDirectoryPagination.mjs`, `testSuiteAcademicPlans.mjs`, `testSuiteExtraHoursRequestDirectory.mjs` | Extend functional browser suites with shared geometry checks and variable-size API assertions. |
| `docs/screenshots/paging/` | Desktop/mobile screenshots captured with fixture data and visually inspected. |

Views already using `DirectoryPagination` receive the shared styling automatically: student directories, advising students, course catalogue, schedule activity history and slot-change requests. The legacy history URL continues to redirect to the canonical view.

## Validation and database

No backend, schema, authorization or database changes. Existing financial Joi validation permits pageSize 1–100; graduation-plan and exit-exam Joi validators permit limits 1–50. UI choices fit those existing contracts. Academic response validators still check requested page/size, complete counts, duplicate IDs and valid contents. Tests use intercepted API fixtures; no shared database or emails were accessed. No seeds or migrations were needed.

## Requirement-to-test matrix

| Criterion | Scenario / expected result | Actual result |
| --- | --- | --- |
| Footer stays at the bottom | Directories, catalogue, history, slot-change requests, offerings, financial and extra-hours pages at desktop/mobile sizes; scroll results vertically and horizontally without moving the pager | Pass: shared measured checks in directory and extra-hours suites |
| Consistent controls | Selector exactly 84×38 px with 10 px radius; wide-layout controls share vertical centers; label precedes selector; Previous / page / Next order stays consistent | Pass: measured on tested routes |
| Correct client paging | 27 rows: 10 initially, seven on final page; 25/50 sizes; Previous/Next boundaries; keyboard activation; filter reset; empty results; shrinking-result page clamping | Pass: directory suite |
| Correct server paging | Financial query page/pageSize and filters; independent academic columns request 10/25/50; correct final-page counts, stale-response protection and recovery after record-count changes | Pass: directory and academic-plan suites |
| Preserve prior interactions | Extra-hours details, receipts, keyboard focus, retry/payment-choice flows; academic details, notes, statuses, errors and independent refresh | Pass: existing suites with added layout checks |
| Build/static checks | Production build, lint and whitespace checks | Pass; two existing React hook warnings in `EligibleAdvisingCourses.jsx`, plus existing bundle-size warning |

Commands run from `client`: `node testDirectoryPagination.mjs --screenshots`, `node testSuiteAcademicPlans.mjs`, `node testSuiteExtraHoursRequestDirectory.mjs`, `npm run lint`, `npm run build`. Also ran `git diff --check`.

Directory measurements cover 1440×1000 and 390×1000, including coordinator/advisor/admin/student variants. Academic columns additionally cover 1280×600, 768×600 and 390×844. On narrow layouts the shared footer deliberately uses additional rows. When two independent academic lists stack on mobile, each footer belongs to its own panel.

## Remaining limits

Verification uses controlled browser fixtures, not a live production database. Native option-popup appearance follows the browser/OS; the closed selector dimensions, typography, border and focus state are shared. Human usability testing and full backend integration suites were not run for this presentation change. No claim is made that arbitrary browser zoom levels or every native popup renderer were tested.

Applicable UI checks covered consistent shared styles, visible state, disabled controls, keyboard navigation, focus indication, responsive containment, stable navigation and regression behavior. Backend/database checklist items are not applicable.
