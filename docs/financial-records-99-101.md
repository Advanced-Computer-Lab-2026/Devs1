# Extra-hours financial records — requirements 99–101

## Scope and acceptance criteria

Coordinators and Administrators can open **Extra-hours financial records** from
their respective Home pages at `/financial-records`. The read-only list includes
charges, deferred charges, refunds, and reversals from the existing FinancialRecord
model, providing the records needed for requirements 99–101.

- Search by student ID, full request ID, transaction reference, or deferred-charge reference.
- Combine search with date-from/date-to, settlement-option and status filters.
- Select a displayed record to open its details, then return to the same filters and page.
- Prevent students, advisors, inactive accounts and stale unauthorized role claims from accessing records.
- Preserve financial data, academic requests, schedules and wallet balances.

Student IDs and references support case-insensitive literal substring matching.
Request IDs use complete 24-character identifiers. Search alternatives are ORed;
search and selected filters are ANDed. Regular-expression characters in search
text are escaped. Dates filter FinancialRecord.relevantDate and include the whole
selected local day in Africa/Cairo, with daylight-saving transitions handled.
Either date boundary can be omitted. Results are sorted newest first with a stable
ID tiebreaker, default to 20 per page, and accept at most 100 per page.

## Investigation and reused modules

Inspected repository instructions, initial Git changes, FinancialRecord,
ExtraHoursRequest, Student, User, Advisor, Course and AcademicTerm models,
coordinator routes/services/validators, authentication and role middleware,
shared validation helpers, student payment history, both Home screens,
AppPageShell, route guards and existing API/test conventions.

The implementation reuses those models, shared Joi middleware, authenticated
Axios client, page shell, term formatter and theme styles. Schema enums remain
the source of allowed backend settlement/status values. No schema changes,
migrations, payment execution or refund actions are introduced.

The student-history work and unrelated course-catalogue edits already existed
at the start of this request and were preserved.

## Files changed

| File | Purpose |
|---|---|
| `server/src/services/financialRecordService.js` | Staff authorization, search/filter query, Cairo date boundaries, pagination, public record/detail DTOs and bulk relationship loading. |
| `server/src/controllers/financialRecordController.js` | Success responses and safe error handling. |
| `server/src/validators/financialRecordValidator.js` | Real calendar dates, ordered ranges, bounded search/pagination, exact enum values and record IDs. |
| `server/src/routes/financialRecordRoutes.js` | Authenticated Coordinator/Administrator GET list and detail endpoints. |
| `server/src/routes/index.js` | Mount `/api/financial-records`. |
| `client/src/api/financialRecordApi.js` | Authenticated list/detail client functions. |
| `client/src/pages/FinancialRecordsPage.jsx` | Search/filter form, URL-preserved results, pagination, detail view, error/retry/empty/loading states. |
| `client/src/pages/financialRecords.css` | Scoped theme styles, responsive forms, details and contained table scrolling. |
| `client/src/App.jsx` | Staff-only list and detail routes. |
| `client/src/pages/HomePage.jsx` | Coordinator financial-records card. |
| `client/src/pages/AdminHomePage.jsx` | Administrator financial-records quick action. |
| `server/scripts/tests/testFinancialRecords.js` | Offline validation/date tests and isolated MongoDB/API fixtures/tests. |
| `client/testSuiteFinancialRecords.mjs` | Browser journeys for both staff roles, filters, details, pagination, errors and mobile layouts. |
| `docs/financial-records-99-101.md` | Implementation and verification report. |

## Validation and access

Both endpoints require a valid JWT and Coordinator/Administrator role. The service
also reads the current persisted account to enforce an active allowed role.
Joi rejects unknown fields, invalid enum/date values, reversed date ranges,
malformed IDs, nested query objects and unsupported pagination values. Mongoose
schemas are unchanged and all fixture writes use their actual validation rules.

Record responses explicitly select public fields. Missing student/request/course
references render as unavailable instead of crashing. If a financial record's
request belongs to another student, request details are withheld while retaining
the original request ID. Detail responses include record identity, student,
amount, method, references, relevant/created/updated dates, actor, related term,
request statuses and itemized course costs, and an original-record link for a
reversal when available. Internal database errors produce generic 500 responses.

## Requirement-to-test matrix

| Requirement or criterion | Scenario | Expected result | Actual result |
|---|---|---|---|
| 99 — identifiers | Each search input, uppercase request ID, partial references | Only matching financial rows | Pass: API/MongoDB and browser |
| 99 — literal search | References containing `.`, `[`, `+`, and unmatched metacharacters | Literal matching, no regex injection | Pass: API/MongoDB and browser |
| 100 — options and statuses | Every persisted option/status; combined search/status/option | Filters intersect correctly | Pass: API/MongoDB and browser |
| 100 — dates | Whole Cairo date, either open end, exact beginning/end instants | Include both boundary records; exclude adjacent-day records | Pass: API/MongoDB and browser |
| 100 — calendar validity | Leap days, invalid dates, reversed ranges, transition days | Reject invalid input; handle Cairo date transitions | Pass: offline/API/browser |
| 101 — details | Select from results; load direct URL; refresh | Correct student, request, itemized costs and financial data | Pass: API/MongoDB and browser |
| 101 — return navigation | Open detail from filtered/paginated results, then return | Preserve URL filters and page | Pass: browser |
| Staff navigation | Coordinator Home card and Administrator quick action | Both can open list and details | Pass: browser |
| Pagination | Stable pages, empty result, page beyond last page | No duplicate rows; empty-page recovery | Pass: API/MongoDB and browser |
| Authorization | Missing token, students/advisors, inactive staff, stale role claim | 401 or 403; browser redirects unauthorized roles | Pass: API/MongoDB and browser |
| Missing/bad identifiers | Malformed ID, nonexistent record | 400 or 404 with visible error | Pass: API/MongoDB and browser |
| Missing relationships | Missing student/request; cross-student request reference | Readable record without incorrect request details | Pass: API/MongoDB |
| Failure handling | Simulated database failure, browser retry/loading | Generic server error; working retry | Pass: API/browser |
| Read-only operation | Repeated list/search/filter/detail requests | Identical records, requests, balances and schedules; no browser writes | Pass: API/MongoDB and browser |
| Presentation | Desktop/mobile, light/dark, form reset | Contained layout, no runtime errors, reset clears draft input | Pass: browser and screenshot inspection |

## Verification commands and database

Run from `server`:

```powershell
node scripts/tests/testFinancialRecords.js
node scripts/tests/testFinancialRecords.js --integration --ui
node scripts/tests/testPaymentHistory.js
node scripts/tests/testReq90.js
```

The browser test accepts `FINANCIAL_RECORDS_PLAYWRIGHT_MODULE` for an existing
Playwright installation and `FINANCIAL_RECORDS_SCREENSHOT_DIR` for optional
screenshots. Verification used the bundled Playwright runtime and headless Edge.
Integration tests use TEST_MONGODB_URI, falling back to MONGODB_URI, but always
override the database name with a randomly generated `fr_` test name. They create
valid role/account/student/advisor/course/term/request/financial fixtures only in
that isolated database, then delete and verify the fixture collections are empty.

From `client`, `npm run build` and `npm run lint` are also required. Build/lint
baselines passed; the existing build warning about a bundle over 500 kB remains.

Final results on 2026-10-17:

- `testFinancialRecords.js --integration --ui`: **21 checks passed**, including 2 offline checks, 11 MongoDB/API groups and 8 browser groups. The final run used `fr_4a719a7316824a12912d0d0f8fb9940b`; all fixture documents were deleted and verified absent. Earlier runs used `fr_ae77f44aa82c4e5099b0bfa6d3314825` and `fr_90d19503df2e4878ba86727e7524db9d`, also verified empty afterward.
- `testPaymentHistory.js`: **7 existing student-history checks passed** with controlled models and the actual local API router.
- `testReq90.js`: **passed**, preserving the existing settlement-choice behavior.
- `npm run build`: **passed**, with the pre-existing chunk-size warning.
- `npm run lint`: **passed**.
- Node syntax checks for every new server module/test and feature-file `git diff --check`: **passed**.
- Desktop list, mobile list and mobile detail screenshots were inspected. Forms and details remain within the viewport; wide tables scroll within their panels.

No tests populated the shared application database. The cluster account permits
document deletion but not dropping databases, so empty isolated test collections
may remain. No shared fixtures were added and the previously removed demo data
was not recreated.

## Remaining limits

This feature reads persisted FinancialRecord documents. It does not create
settlements, execute gateway payments, modify the existing student-history data
source, export records, or perform refunds. Shared application data is not seeded
or modified by verification. Missing historical ledger records are not fabricated.
