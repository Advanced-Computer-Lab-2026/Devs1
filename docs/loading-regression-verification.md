# Loading indicator regression verification

Verified on 25 November 2026.

## Requirement and investigation

Loading feedback must indicate an active request without changing the underlying data, formatting, filtering, paging, permissions or completed actions. Reviewed the uncommitted loading changes against HEAD, existing request handlers and populated-data rendering. Reviewed the UI/UX guidelines and reused the shared circular spinner and status messages.

The loading changes do not modify API URLs, request payloads, response mappings, calculations, data ordering, filter rules, pagination algorithms or backend permissions. They add visual status and track pending requests. Course-offering forms wait for their existing reference-data requests to finish before rendering the form.

## Follow-up changes

- `client/src/pages/ExtraHoursRequestHistory.jsx`: keep existing history cards mounted while a refresh is pending, alongside the loading indicator. This prevents the newly tracked refresh from temporarily hiding previously loaded history. Existing withdrawal guards, request logic and error handling remain in place.
- `client/testSuiteExtraHoursHistory.mjs`: use the existing dedicated history route for staff checks; retain all previous business assertions. Add a delayed refresh proving cards remain mounted, duplicate withdrawal stays disabled, the saved result appears and loading ends.
- This document records scope, verification and limitations.

## Requirement-to-test matrix

Commands below run from `client`, except `git diff --check` from the repository root. These browser suites use intercepted API fixtures; no shared database writes or real emails are involved.

| Acceptance criterion | Command / scenario | Expected and actual result | Status |
| --- | --- | --- | --- |
| Rows, filters and pagination retain their behavior | `node testDirectoryPagination.mjs` | Six directories preserve 10/25/50 rows, boundaries, final pages, filter reset, shrinking-result clamp and mobile controls | Pass |
| Course-offering data and validation remain correct | `node testCourseOfferingSaveValidation.mjs` | Create/edit loaded values, field/slot validation, save enablement, submission payloads and mobile form work | Pass |
| Student schedule and navigation still render | `node testSuiteAdvisingStudentHome.mjs` | Populated, empty and error layouts work at desktop, tablet and phone sizes; navigation and notification links work | Pass |
| Academic records retain their content | `node testSuiteAcademicPlans.mjs` | Credit totals, course details, exit exams, notes, independent pagination and error recovery work | Pass |
| Pending-work data retains grouping and counts | `node testSuitePendingWork.mjs` | Ten checks cover summary, groupings, refresh, recovery, role restrictions and mobile layout | Pass |
| Slot-change data and decisions remain correct | `node testSuiteSlotChangeRequests.mjs` | Sixteen checks cover assigned slots, meetings, filters, details, decisions, payloads, conflicts and permissions | Pass |
| Extra-hours directory and payment states remain correct | `node testSuiteExtraHoursRequestDirectory.mjs` | Details, pagination, receipts, wallet retry, deferred installments, payment navigation, empty/error states and mobile dialogs work | Pass |
| History stays visible during loading and updates afterward | `node testSuiteExtraHoursHistory.mjs` | Seven checks pass, including delayed-refresh card identity/count, saved withdrawal, receipts, staff permissions and decision timeline | Pass |
| Loading is temporary, descriptive and accessible | `node testLoadingStates.mjs` | 44 role/route combinations show a circular status indicator and stop on error; mobile reduced-motion/empty-success check passes | Pass |
| Application compiles | `npm run build` | Build succeeds; existing large-chunk warning remains | Pass |
| Lint and patch formatting | `npm run lint`; `git diff --check` | No lint errors; two existing hook warnings in EligibleAdvisingCourses; no whitespace errors | Pass |

## Baseline failure and limits

`node testSuiteAdvisorHome.mjs` fails at its old `.advisor-panel-link` count assertion (expects three, finds zero). Running the same test with the committed HEAD version of AdvisorHomePage injected through Vite reproduces the identical failure. The fixture renders the same displayed counts in both runs; this selector failure predates the loading change. The test was not weakened or changed.

The tests cover representative populated, empty, error, refresh and interaction paths, not every possible record or workflow. Financial/payment suites that require a backend fixture harness and live Google OAuth were not executed in this follow-up. No universal end-to-end guarantee is claimed.

Backend validation, Joi, Mongoose, migrations, seeds and database persistence checks are not applicable to this presentation-only change. No database was queried or modified. No new dependencies were added.
