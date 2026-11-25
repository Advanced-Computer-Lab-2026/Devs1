# Unified Schedule Activity History

Implemented 25 November 2026.

## Requirement and result

Requirements 123–126 now use one global Schedule Activity History implementation with:

- Student name and ID, academic term, action, schedule version, staff name/GUC email/role, date/time and applicable reopening reason.
- Student ID or recorded staff name/email search, action/date filters and newest-first ordering.
- Inclusive UTC date boundaries, combined filters and existing 10/25/50 client pagination.
- CSV export of **all filtered records across pages**, with the displayed data fields, proper quoting and spreadsheet-formula protection.
- Refresh, persistent inline errors, retry, empty results and existing skeleton/circle/loading text.
- Coordinator/Administrator access; the local student history remains scoped to that student.

The canonical page is available at `/coordinator/schedule-history` and `/admin/schedule-history`. `/schedule-history` redirects according to role and preserves search/action filters, translating legacy `occurredFrom`/`occurredTo` to `from`/`to`. Each dashboard now offers one history destination.

## Investigation and reuse

Reviewed functional requirements, UI_UX_GUIDELINES.md, both frontend implementations, their API clients, routes, authentication/role middleware, Joi validators, ScheduleActivity/Student/Schedule/AcademicTerm schemas and both service query paths. Both implementations already used ScheduleActivity records. Reused the existing directory shell, pagination hook/component, loading component, status styles and Sileo CSV-operation feedback.

The service now shares its filter and populated-record query between canonical list/export and compatibility/local APIs. Old API URLs and response shapes remain available. Staff audit snapshots remain unchanged; academic term is populated from the associated schedule. Existing automatic audit writers are untouched.

## Files

| File | Change |
| --- | --- |
| `client/src/pages/ScheduleActivityHistoryPage.jsx` | Add academic term, full readable field labels, refresh/retry and invalid-range feedback; retain export, URL filters and paging. |
| `client/src/pages/ScheduleHistoryPage.jsx` | Replace duplicate UI/query implementation with a role-aware compatibility redirect that translates old filter names. |
| `client/src/pages/AdminHomePage.jsx` | Keep one correctly named history destination. |
| `client/src/pages/CoordinatorHomePage.jsx` | Remove the duplicate history destination. |
| `server/src/services/scheduleActivityService.js` | Share filter/population/ordering logic, populate term, enrich CSV and protect spreadsheet text cells. Preserve compatibility response shapes and scoped history. |
| `server/src/validators/scheduleActivityValidator.js` | Reject null-character search and unknown/nested query fields while retaining valid search/action/date/student filters. |
| `server/scripts/tests/testUnifiedScheduleHistory.js` | Add real routes/Joi/Mongoose/authorization/CSV tests with disposable database fixtures and optional real UI integration. |
| `client/testUnifiedScheduleHistory.mjs` | Test the actual page against that isolated backend, including downloads, redirects, errors/retry/refresh and mobile layout. |
| `client/testSuiteScheduleHistory.mjs` | Update global-page fixtures/selectors for the consolidated UI; retain all ten global/local/role regression checks. |
| `client/testDirectoryPagination.mjs` | Update the old URL's expected unified pagination and Refresh accessible names. |
| `docs/screenshots/unified-history/desktop.png` | Actual rendered desktop view with test records. |
| `docs/screenshots/unified-history/mobile.png` | Actual rendered phone view with filters open. |

## Validation and database

Both canonical list and export routes still run authentication, Coordinator/Administrator authorization and Joi validation before the controller/service. Invalid actions, impossible dates, reversed ranges, null/oversized searches, nested student-ID parameters and unknown parameters are rejected. Literal search text is regex-escaped. Existing legacy/local validators remain connected to their routes.

No schema, migration, production seed, schedule mutation or audit-writing behavior changed. Tests use the existing fixture helper to launch a disposable local MongoDB replica set (`bachelor_student_details` database). Valid fixture users, two advising students, one academic term, two schedules and 27 linked audit records are created through Mongoose. They verify persistence/relationships and unchanged record count. The temporary database is stopped afterward; shared/Atlas configuration is not loaded or queried.

## Requirement-to-test matrix

| Criterion | Scenario | Expected / actual result | Status |
| --- | --- | --- | --- |
| Complete fields and consistent records | Compare canonical and legacy list IDs/order and academic term; inspect actual UI columns and field values | Same audit records, newest first; all seven columns present | Pass |
| Search | Student ID, case-insensitive staff name/email and unmatched text | Matching records only; empty result where appropriate | Pass |
| Filters | Combined search/action/date and end-of-day UTC boundary | Intersecting results; 23:59:59.999 included and next midnight excluded | Pass |
| Local history | Query one selected student's history and exercise local UI | Only that student's records; local empty/error/retry retained | Pass |
| Access control | Unauthenticated, Advisor, Student, Coordinator and Administrator on list/export | 401/403 for excluded actors; 200 for allowed roles | Pass |
| Invalid input | Actions, impossible/reversed dates, oversized/null/nested/unknown query parameters | 400 on list and export; existing error format | Pass |
| Mongoose safeguards | Invalid action/version/staff role | Existing model validation rejects invalid audit record | Pass |
| CSV | Download filtered results and all records from page three; quoted/newline/formula text and empty results | Correct fields/filter parity; all 27 matching rows exported, safe quoting, header-only empty file | Pass |
| Navigation | Both dashboard roles and legacy URL with date/search parameters | One destination per dashboard; correct role URL and translated filters | Pass |
| Feedback/recovery | Delayed response, error/retry, invalid range and Refresh | Skeleton + circle + text; persistent clickable recovery; export disabled for errors | Pass |
| Responsive UI | Desktop and 390px phone with filters | No document-width overflow; table scroll remains contained and controls usable | Pass |
| Pagination regression | Six directory routes, page-size changes, boundaries, filter reset and shrinking results | Existing paging behavior retained, including old history URL | Pass |

Commands actually executed:

- From `server`: `node scripts/tests/testUnifiedScheduleHistory.js --ui` — all API/database and real React-to-API integration checks passed.
- From `client`: `node testSuiteScheduleHistory.mjs` — all ten global/local history and role regression checks passed.
- From `client`: `node testDirectoryPagination.mjs` — all directory/paging checks passed.
- From `client`: `node testLoadingStates.mjs` — all 50 role/route/viewport loading checks plus reduced-motion/empty-success check passed.
- From `client`: `npm run lint` — no errors; two existing EligibleAdvisingCourses hook-dependency warnings.
- From `client`: `npm run build` — passed; existing large-bundle warning remains.
- Repository root: `git diff --check` — passed.

## UI review and limitations

Removed duplicate navigation, preserved familiar controls and added the missing term data. Rendered desktop/mobile screenshots were inspected. Retry is inline rather than inside the application's transient `.feedback` style, whose pointer-events behavior prevents embedded controls from being clicked. Semantic column headers, status feedback, keyboard-accessible native controls and contained table scrolling are retained.

The tests use isolated data and do not certify every existing shared-database record, every possible user sequence or real assistive-technology behavior. The full unrelated project test suite and older optional external harnesses were not executed. No new dependencies or unrelated user changes were introduced.
