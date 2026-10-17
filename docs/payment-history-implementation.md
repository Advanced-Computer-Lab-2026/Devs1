# Payments and deferred charges — implementation report

## Requirement and behavior

Advising students can open **Payments & Deferred Charges** from Home at
`/my/payment-history`, or follow **View payment history** from Wallet and
Extra-hours requests. The page is read-only and has two keyboard-accessible tabs:

- Extra-hours payments: financial charges, refunds, and reversals.
- Deferred charges: the recorded charge on each extra-hours request, including withdrawn requests.

Records show date, term, request identifier, transaction/installment reference,
amount, settlement option, and their existing status. Payment statuses are not
mapped into deferred-charge statuses, as confirmed by the user. Missing dates,
amounts, or relationships display as unavailable. Each tab includes loading,
empty, and persistent error/retry behavior. Tables scroll horizontally on mobile.

## Investigation and reuse

Inspected the student routes, authentication and role middleware, Joi validators,
Wallet service/page, settlement-choice service/page and its requirement-90 tests,
Home cards, shared page shell, themes, and Student, User, AcademicTerm,
FinancialRecord and ExtraHoursRequest schemas. Reused the existing API client,
page shell, currency convention, date/term formatters, styling tokens, and test
adapter. Existing course-catalogue edits were present before this work and were
left unchanged.

FinancialRecord owns ledger statuses; ExtraHoursRequest.deferredCharge owns
Outstanding/Removed/Settled. Deferred ledger records are excluded from the
payment tab to avoid displaying the same deferred obligation twice.

## Files

| File | Change |
|---|---|
| `client/src/pages/PaymentHistoryPage.jsx` | New history tabs, tables, status labels, retry and keyboard controls. |
| `client/src/pages/paymentHistory.css` | Scoped theme styling, readable tabs, mobile scrolling, persistent error panel. |
| `client/src/App.jsx` | Student history route. |
| `client/src/api/advisingApi.js` | History GET client. |
| `client/src/pages/HomePage.jsx` | Advising-only Home card. |
| `client/src/pages/WalletPage.jsx` | History link. |
| `client/src/pages/ExtraHoursSettlementChoicePage.jsx` | History link. |
| `server/src/services/paymentHistoryService.js` | Read-only queries and explicit public response fields. |
| `server/src/controllers/paymentHistoryController.js` | Endpoint response and safe errors. |
| `server/src/routes/advisingStudentRoutes.js` | Authenticated student GET endpoint before dynamic student routes. |
| `server/src/validators/advisingStudentValidator.js` | Reject unsupported query parameters. |
| `server/scripts/tests/testPaymentHistory.js` | Controlled-model API tests and disposable MongoDB integration tests. |
| `client/testSuitePaymentHistory.mjs` | Browser tests against the isolated API. |
| `docs/payment-history-implementation.md` | This report. |

## Validation and authorization

`GET /api/advising-students/me/payment-history` requires a valid token, student
role, active persisted student account, and linked advising profile. Ownership
comes from the authenticated account; no client student identifier is accepted.
Both queries filter by that profile. Populated request references also match the
owner, preventing cross-student relationship disclosure. Joi rejects unknown
query fields. Existing Mongoose constraints remain unchanged; tests verify enum
rejection. There are no model writes, schema changes, migrations, or new payment actions.

## Requirement-to-test matrix

| Acceptance criterion | Scenario and expected result | Actual result |
|---|---|---|
| Payment history | Own ledger records, exact options/statuses, dates, amounts and terms; newest first | Pass: controlled API, MongoDB and browser |
| Deferred history | All three statuses, retained withdrawn records, missing values, no duplicate ledger charges | Pass: controlled API, MongoDB and browser; database verifies nested date ordering |
| Access restrictions | Unauthenticated 401; other roles, inactive accounts and normal students 403; missing profile 404 | Pass: controlled API and MongoDB |
| Student isolation | Each student receives only their own rows; supplied identifiers rejected with 400 | Pass: controlled API and MongoDB |
| Broken relationships | Missing/cross-student request references expose no related request or term | Pass: MongoDB |
| Read-only behavior | Repeated reads preserve documents and wallet balances; PATCH is unavailable | Pass: controlled API and MongoDB; browser sends no writes |
| Safe failures | Internal database details replaced by generic 500 response | Pass: API tests in both modes |
| Validation | Invalid settlement/status enums rejected | Pass: Mongoose validation in both modes |
| Discoverability | Home card and links from Wallet and Extra-hours requests open history | Pass: browser |
| Interaction | Tabs, keyboard navigation, loading, error/retry, empty states | Pass: browser |
| Mobile/theme support | Contained horizontal scrolling at 390px; readable light/dark tabs; no runtime errors | Pass: browser and mobile screenshot inspection |

Commands executed from their respective server/client directories:

- `node scripts/tests/testPaymentHistory.js --ui`: **12 checks passed** using controlled models and headless Edge. Set `PAYMENT_HISTORY_PLAYWRIGHT_MODULE` to an installed Playwright module if needed; the bundled runtime was used here.
- `node scripts/tests/testPaymentHistory.js --integration`: **8 checks passed** against real MongoDB.
- `node scripts/tests/testReq90.js`: **passed**, preserving the existing settlement-intent workflow.
- `npm run build`: **passed**; existing bundle-size warning remains.
- `npm run lint`: **passed**.
- `git diff --check` for modified feature files: **passed**. Whole-worktree checking also finds pre-existing whitespace in the unrelated course-catalogue edits.

## Database and remaining limits

MongoDB fixtures were created only in randomly named isolated test databases.
The successful final run used `ph_fd061bf507e144eda7c36169fea86b69`; the earlier
run used `ph_6875e2651a3140f394236323c821851c`. All fixture documents in both
databases were deleted and their collections verified empty. The account does
not permit dropping databases, so empty database/collection shells may remain.
Application records were not seeded, migrated, or modified.

Real database tests verified persisted references, ordering, isolation and
unchanged financial records/requests/balances. Browser tests used the isolated
API with controlled models; a browser session against the shared application
database was not run. History depends on existing financial and embedded
deferred-charge records; this requirement does not create payments or backfill
missing historical ledger data. Results currently load for all terms without
pagination.
