# Slot-change validation — 2026-11-18

## Requirement and investigation

Validated requirements 40, 41, 42, 47 and 48 against the existing implementation. Traced the authenticated routes, role middleware, Joi middleware, controller, slot-change and comparison services, Mongoose models, student schedule API, and React request/history/comparison/decision pages. Reused the existing deadline checks, Advisor assignment checks, comparison rules, transaction logic, test fixtures and Playwright setup. Read `UI_UX_GUIDELINES.md`; no application UI redesign was required. Initial Git status was clean.

The schedule label **Ready for Student Review** corresponds to database status `READY_FOR_STUDENT_REVIEW`. Processing sets database status `PROCESSED`. Request statuses are separate: `PENDING`, `APPROVED`, `REJECTED`, `WITHDRAWN`.

## Changes

| File | Purpose |
| --- | --- |
| `server/src/services/slotChangeService.js` | Require the validated schedule version when locking a submission. If an intervening update leaves the schedule under review, return 409 with reload instructions instead of creating a stale request. |
| `server/scripts/tests/testSuiteReq40.js` | Add deterministic stale-submission regression, unopened advising-period and missing-schedule tests. |
| `server/scripts/tests/testSuiteReq40To48Integration.js` | Verify an unresolved request blocks processing even after another request was approved. |
| `server/scripts/tests/testSuiteSlotChangeHistoryIntegration.js` | Add real route/database tests for all history statuses, response/replacement persistence after reconnecting, access restrictions, terminal-state withdrawal refusal and concurrent withdrawals. |
| `client/testSuiteSlotChangeLiveIntegration.mjs` | Extend real browser/API/database journey with withdrawal, reload, Coordinator rejection, response display, unchanged lecture seats and mobile history. |
| `docs/testing/slot-change-validation-report.md` | Record verification evidence and limitations. |

The new stale-submission regression failed before the service fix: expected 409, received 201 and a Pending request. It passed after the fix. Original requirement 40 baseline: 33 passed. No unrelated user work was present or overwritten.

## Validation and database

Existing Joi middleware is connected to create, decide, comparison and withdrawal routes. Tests exercise missing/malformed IDs and fields, invalid components, invalid group numbers, note limits, unexpected fields, forbidden student-selected replacement slots, missing approval replacements and mismatched snapshot details. Mongoose document validation is tested separately for invalid snapshot groups and oversized notes. Decision/schedule updates retain `runValidators: true`.

Business checks verify advising-student identity, ownership, active Advisor assignment, schedule review status, advising dates, actual assigned slot, offering/course/term consistency, available seats and clashes. Approval reuses comparison rules inside a transaction. Conditional seat updates prevent overbooking; failure rolls back earlier seat changes. Withdrawal uses optimistic concurrency so stale saves cannot overwrite a decision.

All mutating database tests used disposable local MongoDB 8.2.6 replica sets, database `slot_change_suite`, created by the existing `slotChangeTestDb` helper. Fixtures include real related users, students, Advisors, assignments, terms, courses, offerings and schedules. The new history suite verifies stored statuses and replacement details after disconnecting and reconnecting. Replica sets are stopped by test cleanup. No shared/Atlas database was connected to, seeded, reset or changed. No schema change, migration or production seed is required.

## Requirement-to-test matrix

| Criterion | Scenarios | Expected result | Actual result / status |
| --- | --- | --- | --- |
| 40: request one assigned component | Lecture/tutorial submissions; lab submission/approval in Req48; optional note; snapshot fields | Pending request references the assigned component; schedule unchanged at submission | As expected — Pass |
| 40: only review-ready, within advising period | Draft/Processed/Reopened/change-pending states; past deadline; before start; missing schedule | Reject without storing a request | As expected — Pass |
| 40: validation and permissions | Invalid/unknown inputs, foreign offering, unassigned component, normal students, staff, anonymous requests | 400/403/401 as applicable | As expected — Pass |
| 40: duplicate/stale submissions | Simultaneous duplicates; schedule changes between validation and transaction | Exactly one duplicate succeeds; stale submission returns 409 with no request | As expected — Pass after fix |
| 41: private persisted history | Empty list; all four statuses; approval/rejection responses; replacement; reconnection; other student | Only own history, with correct response and approved replacement | As expected — Pass |
| 42: pending-only withdrawal | Owner, foreign owner, staff, malformed/missing ID, terminal states, simultaneous withdrawals | One withdrawal succeeds; terminal states cannot be withdrawn; seats/schedule unchanged | As expected — Pass |
| 47: useful live comparison | Current slot, sorted alternatives, major restrictions, multi-meeting groups, remaining seats, full groups, all timetable components including bachelor meetings | Correct alternatives, limiting seat count and clash/restriction explanations; no writes | As expected — Pass |
| 47: invalid/stale context | Missing references; wrong course/term/student; stale snapshot; unauthorized staff | Refuse invalid context/access; warn on changed snapshot | As expected — Pass |
| 48: approve/reject | Exact group; optional response; lecture/tutorial/lab independence; multiple weekly meetings | Only requested component moves; both capacities update; response persists; review status retained | As expected — Pass |
| 48: approval revalidation | Full/clashing/wrong offering/current/nonexistent group; changed assignment/meeting; zero old seat count | Reject; preserve schedule, request and capacities | As expected — Pass |
| 48: concurrent operations | Final-seat contention, double approval, approve/reject, approve/withdraw, stale withdrawal | One winner; consistent request, schedule and capacities | As expected — Pass |
| 48: processing gate | Another Pending request remains after approval; resolve/withdraw and process; process/submission race | Pending blocks processing; resolved valid schedule can process; no Pending request on processed schedule | As expected — Pass |
| Browser workflows | Submission, comparison, approval, history, withdrawal/reload, Coordinator rejection, errors/retry, refresh after 409 | Correct controls, feedback, API payloads and persisted results | As expected — Pass |
| Responsive/accessibility subset | 375px layouts, labels/roles, focus restoration, disabled unavailable actions, error alerts, role guards | Usable widths and tested semantic/focus behavior | As expected — Pass; exhaustive accessibility audit not performed |

## Executed commands and results

From `server`, each command below exited 0:

| Command | Final result |
| --- | --- |
| `node scripts/tests/testSuiteReq40.js` | 36 passed, 0 failed |
| `node scripts/tests/testReq41.js` | 4 reported scenarios passed |
| `node scripts/tests/testReq42.js` | 11 reported scenarios passed |
| `node scripts/tests/testSuiteReq47.js` | 28 passed (isolated model fixtures and HTTP checks) |
| `node scripts/tests/testSuiteReq48.js` | 38 passed, 0 failed |
| `node scripts/tests/testSuiteReq40To48Integration.js` | 11 passed, 0 failed |
| `node scripts/tests/testSuiteSlotChangeHistoryIntegration.js` | 8 passed, 0 failed |
| `node scripts/tests/testSuiteReq81_82.js` | 33 passed, 0 failed; rerun after service fix |

From `client`:

| Command | Final result |
| --- | --- |
| `node testSuiteSlotChangeRequests.mjs` | 15 passed; isolated API responses |
| `node testSuiteSlotComparison.mjs` | 5 passed; isolated API responses |
| `node testSuiteSlotChangeLiveIntegration.mjs` | 5 passed; real browser, Express and MongoDB |
| `npm.cmd run build` | Passed; existing bundle-size warning |
| `npm.cmd run lint` | Passed |

From repository root: `git diff --check` passed.

Environment setup used temporary caches, set in PowerShell before database/browser tests:

```powershell
$env:MONGOMS_DOWNLOAD_DIR = Join-Path $env:TEMP 'devs1-mongodb-binaries'
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $env:TEMP 'devs1-playwright'
```

Initial tests were blocked by the default MongoDB cache location and restricted downloads. Retried successfully with a writable temporary cache and approved download access. Installed browser binaries using `node node_modules/playwright/cli.js install chromium` from `client`. Used `npm.cmd` because PowerShell policy blocks `npm.ps1`. The extended live browser test initially read the options before the schedule loaded; added an explicit wait and assertion, then the complete journey passed.

## Regression verification and limitations

Verified request list/search/filter/details integration, student schedule display, cross-group tutorial/lab independence, schedule processing/versioning, blockers from mandatory removal and extra-hours/payment workflows, processing/reopening, notification assertions already present in the integration suite, and shared timetable/template validation.

No production-data or deployed-server verification was performed. No exhaustive full-repository regression suite, screen-reader/contrast audit, sustained load test, or empirical user study was performed. Browser checks cover the stated journeys and selected failure/mobile/focus states, not every UI state across the application. No screenshots were captured because application presentation did not change. The production build still reports a large JavaScript chunk warning. Backend has no package-level test/lint script; its relevant executable test suites were run directly.
