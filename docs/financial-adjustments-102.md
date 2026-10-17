# Extra-hours refunds and deferred-charge cancellation

## Requirement and agreed scope

Active Coordinators and Administrators can refund a paid extra-hours charge to
the student's wallet, or cancel an outstanding unpaid deferred charge. Both
actions revoke the request's usable extra-hours approval, remove attributable
unapplied course additions, and retain linked adjustment history. Refunds cannot
be applied twice.

As explicitly instructed, cancellation eligibility and schedule reopening are
external decisions. This implementation introduces no cancellation-policy checks
or processed-schedule prerequisite. A processed schedule does not block a refund
or cancellation; its already applied entries and processing status remain intact.

## Behavior

The existing financial-record details page shows the supported action and an
audit-reason field. A paid CHARGE with Wallet or Gateway settlement offers
**Refund to wallet**. An outstanding DEFERRED_CHARGE offers **Cancel deferred
charge** when its linked request's amount, installment reference and unpaid state
agree. Invalid/missing relationships, contradictory settlement state, and
previous adjustments prevent an inconsistent financial write.

Refund atomically:

- Marks the original charge and request settlement Refunded.
- Increments Student.walletBalance by the original charge amount.
- Creates one REFUND_CREDIT wallet transaction with the resulting balance.
- Creates a REFUND financial record with Wallet settlement, Refunded status,
  original-charge link, staff member, reason, date and a deterministic reference.

Deferred cancellation atomically:

- Marks the original financial charge and request settlement Cancelled.
- Marks the embedded installment obligation Removed, retaining its reference and amount for history.
- Creates a REVERSAL financial record with Deferred settlement, Cancelled status,
  original-charge link, staff member, reason, date and references.
- Creates no wallet transaction and does not change the wallet balance.

Both actions remove linked extra-hour entries from unprocessed advising schedules,
recalculate registered hours and advance the schedule version. When entries are
removed, the unprocessed schedule returns to Draft for normal validation. Other
courses are preserved; a matching valid surviving approval can retain and take
ownership of an entry. Older entries without a request link are matched using
their existing addedThroughExtraHours flag and itemized course identity.

The project currently has no separate installment service or external installment
API. The financial record and the request's embedded deferred-charge state are
the persisted installment obligation; cancellation updates both together. No
external installment-provider operation is claimed.

## Investigation and reuse

Inspected existing models, the read-only staff financial service/API/details page,
student payment history and wallet service, course addition/removal logic,
activated approval calculation, request settlement choices, validators and test
conventions. Reused authenticated role guards, persisted account verification,
Mongoose transactions, existing financial/wallet types and request settlement
statuses, and the exact activatedExtraHoursByCourse calculation.

The existing request-eligibility logic excludes Refunded/Cancelled settlements,
so changing the settlement revokes the grant without modifying historical request
prices or academic approval notes. There is no new Withdrawn request state for
these actions.

## Changes by file

| File | Change |
|---|---|
| `server/src/services/financialAdjustmentRules.js` | Shared pure settlement-consistency/action rules for UI detail responses and mutation enforcement. |
| `server/src/services/financialAdjustmentService.js` | Transactional refund/cancellation, wallet/audit writes, source claims, request revocation and unapplied-entry cleanup. |
| `server/src/services/financialRecordService.js` | Session-aware shared active-staff check; available actions and linked adjustment history on details. |
| `server/src/controllers/financialRecordController.js` | Refund/cancellation response handlers with safe failures. |
| `server/src/validators/financialRecordValidator.js` | Required trimmed reason, length limit and rejection of client-owned fields such as amounts. |
| `server/src/routes/financialRecordRoutes.js` | Staff-only POST refund and cancel-deferred endpoints with parameter/body validation. |
| `server/src/models/Schedule.js` | Optional extraHoursRequest provenance on course entries; existing entries remain valid. |
| `server/src/services/advisingStudentService.js` | Persist approval provenance; share a transaction write lock with revocation when committing an extra-hours addition; export existing grant calculation for reuse. |
| `server/src/services/paymentHistoryService.js` | Keep Deferred reversal entries out of the student payment tab; deferred history still shows the embedded Removed status. |
| `client/src/api/financialRecordApi.js` | Refund and deferred-cancellation API functions. |
| `client/src/pages/FinancialRecordsPage.jsx` | Reason/action form, duplicate-click guard, pending/error/success handling, audit links, refreshed state and history. |
| `client/src/pages/financialRecords.css` | Scoped action form, feedback and adjustment-history styling. |
| `server/scripts/tests/testFinancialAdjustments.js` | Real MongoDB/API transaction, authorization, consistency, rollback, schedule and concurrency tests. |
| `client/testSuiteFinancialAdjustments.mjs` | Browser refund/cancellation flows and resulting student wallet/history checks. |
| `docs/financial-adjustments-102.md` | This report. |

No migration is required. The optional schedule provenance field is populated on
new extra-hours selections; legacy entries remain supported. Existing unrelated
course-catalogue work and earlier feature changes were preserved.

## Validation, duplicate protection and transactions

Authentication and Coordinator/Administrator role middleware protect both POST
endpoints. The service rechecks the active persisted staff account inside its
transaction. Joi validates the record ID and accepts only a trimmed nonempty
reason of at most 2,000 characters. Amount, student, actor, status and references
are derived server-side. New history documents use existing Mongoose validation;
schedule updates validate the proposed full document and enforce its version.

The source financial status is claimed conditionally, the request settlement is
changed conditionally, and any existing refund/reversal link prevents a second
adjustment. All balance, wallet, financial, request and schedule changes use the
same transaction. A write failure rolls back the entire operation. Simultaneous
submissions retry against current state, resulting in one success and one 409.
Extra-hours course additions also lock their approving request while committing
the schedule, preventing a refunded grant from being used by a concurrent add.

## Requirement-to-test matrix

| Criterion | Scenario | Expected | Actual |
|---|---|---|---|
| Paid charge refund | Wallet and Gateway originals, both staff roles | Credit wallet exactly once; original/request Refunded; linked REFUND and REFUND_CREDIT | Pass: MongoDB/API/browser |
| Deferred cancellation | Outstanding linked installment obligation | Original/request Cancelled, embedded Removed, linked REVERSAL, no wallet credit | Pass: MongoDB/API/browser |
| Repeat protection | Retry after success; two staff submit concurrently | One adjustment and at most one wallet credit | Pass: MongoDB/API/browser |
| Revoke academic benefit | Refund request and query activated grants | Refunded request grants no usable extra hours | Pass: MongoDB/API |
| Unapplied additions | Linked and legacy extra-hours entries | Remove only attributable entries; update hours, version and Draft status | Pass: MongoDB/API |
| Other approval preserved | Another valid approval covers the same course | Retain course and relink its provenance | Pass: MongoDB/API |
| Processed schedule | Refund with a processed schedule | Action succeeds; applied schedule stays intact | Pass: MongoDB/API |
| Future course additions | Add with live grant, refund, try to add again | Provenance persists; revoked grant cannot authorize another addition | Pass: MongoDB/API |
| Concurrent course edit | Add and refund simultaneously | No unapplied revoked course remains after completion | Pass: MongoDB/API |
| Authorization | Missing token, students/advisors, inactive staff, stale role claim | 401/403 and no changes | Pass: API |
| Input and consistency | Bad reasons/IDs, client amount, wrong types/states/amounts/owner/reference, prior adjustment | 400/404/409 without credit | Pass: offline/API/MongoDB |
| Rollback | Wallet-history write fails, or schedule cleanup fails after financial writes | Balances, statuses, audit and schedule return to original state | Pass: MongoDB/API |
| Audit history | Open original, then linked refund | Staff/reason/date and original-record link persist | Pass: browser/API |
| UI behavior | Empty reason, rapid double click, server error/retry, refresh, mobile | Valid action once, preserved input on failure, updated history/actions, contained layout | Pass: browser and screenshot inspection |
| Student integration | View wallet after refund; deferred history and wallet after cancellation | Credit visible; Removed visible; no cancellation credit | Pass: browser against real API/MongoDB |

## Verification and database

Executed from `server`:

```powershell
node scripts/tests/testFinancialAdjustments.js --integration --ui
node scripts/tests/testFinancialRecords.js --integration --ui
node scripts/tests/testPaymentHistory.js
node scripts/tests/testReq90.js
node scripts/tests/testSuiteReq71.js
```

The new suite uses a randomly named `fa_` database, overriding the database in
TEST_MONGODB_URI or MONGODB_URI. It creates role/account/student/course/offering/
term/request/financial/schedule fixtures only there. Browser tests use the real
isolated API and database with headless Edge; only the UI error-response case is
intercepted deliberately. All created fixture documents are deleted and their
collections verified empty afterward. Application balances and financial records
were not changed by verification.

The first transaction run passed 10 groups in
`fa_33329d126e764878821168389a7e0384`; the final run passed **14 groups**, including
the additional concurrent course-addition check and three browser groups, in
`fa_89a7f43de1d14e19826cb5786945cbbc`. Both databases were verified empty after cleanup.

Student-history regression: **7 checks passed** with controlled models and the
actual local API router. Settlement-choice requirement-90 checks passed.
The staff search/filter/detail regression suite passed **21 checks** in isolated
database `fr_a55b4b6575694253a0ee215eb944d4b0`, including both role journeys and
mobile/error/navigation cases. Its fixture documents were removed and verified absent.
Client `npm run build` and `npm run lint` passed. The existing bundle-size warning
and Mongoose's legacy `new`-option deprecation warnings do not fail these checks.

## Remaining verification limitation

The existing `testSuiteReq71.js` passed its first eight groups, then stopped while
constructing an invalid existing fixture at line 323. Its approval helper uses a
34-hour standard allowance plus two extra hours for semester 3, yielding 36
allowed hours. The unchanged ExtraHoursRequest schema correctly rejects an
eligible snapshot above 34. That fixture fails before reaching the course-add
operation under test; the unrelated test was not weakened or modified.

The new integration suite independently verifies the modified course-addition
path with a valid 28-to-30-hour grant, revocation, and simultaneous addition/refund.
The full legacy course-edit suite therefore remains incomplete, as reported.
