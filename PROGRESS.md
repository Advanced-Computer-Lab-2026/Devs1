# Progress and resume notes

Updated: 2026-11-02 (Africa/Cairo).

## Current checkpoint

- **Only requirement73 transferred onto main; checks finished, ready to commit/push.** User committed the original work on exp2 as `470c31e`, then requested only that requirement on main. Target baseline is `801c970`, initially clean and aligned with origin/main. No exp2 merge or experimental UI transfer.
- Original exp2 implementation: 27 controlled API and 15 browser checks passed, affected regressions/lint/build passed, independent source review finished. Real MongoDB integration was blocked by DNS. These are original-branch results; target-main results are recorded below separately. Requirements80/114/115 are not started.
- User confirmed **course-only totals**, with bachelor-project reservation explained separately.
- User requested persistent `PLAN.md` and `PROGRESS.md`; these documentation files should remain after temporary-test cleanup.

## Completed investigation

- Read project rules, all four workbook sheets, current architecture and affected callers.
- Reviewed newer changes and earlier requirement fixes; mapped all 128 requirements. Baseline map: 85 present / 2 partial / 41 missing (presence, not comprehensive test certification).
- Identified shared activation helper used by financial adjustments; preserve its export and per-request IDs.
- Identified stale-counter risk after a successful course/project/removal mutation followed by a failed parent details refresh. Separate refresh revision is necessary.

## Baseline verification before changes

Executed controlled/offline suites from `server`:

| Command | Actual result |
|---|---|
| `node scripts/tests/testSuiteReq62.js` | 21 passed |
| `node scripts/tests/testSuiteReq69.js` | 33 passed |
| `node scripts/tests/testSuiteReq70.js` | 36 passed, including req75 slot reads |
| `node scripts/tests/testSuiteReq71.js` | 49 passed, including req72 |
| `node scripts/tests/testReq86.js` | Passed |
| `node scripts/tests/testReq87.js` | Passed |
| `node scripts/tests/testReq90.js` | Passed |
| `node scripts/tests/testFinancialAdjustments.js` | 1 offline test passed |
| `node scripts/tests/testFinancialRecords.js` | 2 offline tests passed |
| `node scripts/tests/testPaymentHistory.js` | 7 controlled tests passed |
| `node --check src/services/advisingStudentService.js` | Passed |
| Client `npm.cmd run lint` | Passed |

Req59/60/63 suites require a database by default and were not run at baseline. Expected parser/body-size errors printed by negative cases in 69/71 did not fail those suites. No shared database writes or seeds were performed.

## Temporary artifact cleanup

Outside Git: `C:\Users\omars\AppData\Local\Temp\devs1-req73-audit-92f781ce`.

- Temporary artifacts created: `read_workbook.py`, `workbook.json`, `requirements-map.md`, `test_req73.cjs`, `test_req73_ui.mjs`, `req73-desktop.png`, `req73-mobile.png`.
- Workbook map is preserved in PLAN.md; test results are preserved below. Browser/server test processes closed normally. Screenshots inspected at desktop and 390px mobile viewport; four-column/two-column totals were readable without clipping.
- Cleanup completed: removed all seven named task-owned artifacts and their empty directory, using verified absolute paths and non-recursive file deletion. The supplied workbook and existing tracked tests are preserved.
- Final Git-status verification: exactly four modified feature source files plus the two requested Markdown files. No new/untracked tests, fixtures or screenshots; `.env`, package manifests and existing tests are unchanged. `git diff --check` passed.

## Main transfer (2026-11-02)

- Inspected branch history and isolated six-file commit `470c31e`; excluded its experimental UI parent `84848b4`.
- Fetched origin. A proposed fast-forward command was declined and did not run; the user subsequently updated main to `801c970`. The agent did not merge exp2.
- Applied `git cherry-pick --no-commit 470c31e`. Resolved the only conflict in `AdvisingStudentDetailPage.jsx`: retain main's direct component layout and add only the new refreshVersion prop. No experimental disclosure wrapper was imported.
- Service and eligible-course component before the patch matched the original feature's parent byte-for-byte. Main's existing unrelated CSS colors are preserved. Newer main payment/processing/history features remain present.
- PLAN.md's requirement inventory is explicitly historical exp2 evidence, not a current-main completeness claim. Reinspect main dependencies before requirement80.
- Target-main source audit: exactly six authorized files. Service and eligible-course component exactly match the original tested feature. Parent page differs from main by seven added lines; CSS differs by twelve added lines. No experimental layout, colors, dependencies or other feature files were transferred.
- Target-main verification completed as recorded below. No new tests/support files were added; existing tests were preserved. No push performed; the user will push main.

### Target-main verification results

| Command (server unless noted) | Actual result |
|---|---|
| `node scripts/tests/testSuiteReq62.js` | 21 passed |
| `node scripts/tests/testSuiteReq69.js` | 33 passed |
| `node scripts/tests/testSuiteReq70.js` | 36 passed |
| `node scripts/tests/testSuiteReq71.js` | 49 passed |
| `node scripts/tests/testSuiteReq71.js --ui-only` | 21 browser checks passed on main; used existing REQ71_PLAYWRIGHT_MODULE setting for bundled Playwright, without dependency changes |
| `node scripts/tests/testFinancialAdjustments.js` | 1 offline check passed |
| `node scripts/tests/testFinancialRecords.js` | 2 offline checks passed |
| `node scripts/tests/testPaymentHistory.js` | 7 controlled checks passed |
| `node scripts/tests/testReq86.js`, `testReq87.js` | Both passed |
| `node scripts/tests/testReq90.js` | Failed: stale expected query omits main's gateway retry alternatives. Test and target service are unchanged by this transfer; service does not import the changed advising helper |
| `node --check src/services/advisingStudentService.js` | Passed |
| Client `npm.cmd run build` | Passed, 177 modules; existing large-chunk warning |
| Client `npm.cmd run lint` | Failed with three existing set-state-in-effect errors: DuplicateOfferingsModal line25 and SlotChangeRequestsPage lines60/65. Reproduced all three by linting original HEAD blobs; files unchanged |
| Client `node node_modules/eslint/bin/eslint.js src/pages/AdvisingStudentDetailPage.jsx src/pages/EligibleAdvisingCourses.jsx` | Passed for both changed JSX files |

Expected parser/body-size errors printed by negative cases did not fail the advising suites. Newer main81/82 in-memory MongoDB suite was inspected but not executed: declared `supertest` and `mongodb-memory-server` devDependencies are absent locally. No dependency installation, remote database attempt or shared-data write was made during this transfer. The original feature-specific27 API/15 UI results below remain historical evidence, not freshly rerun counts.

## Next actions

1. Commit the six verified requirement73 files on main, then confirm a clean worktree and one feature commit ahead of origin/main. Original exp2 commit remains preserved.
2. Leave pushing to the user. Await explicit continuation before starting80, then114 and115 one at a time.
3. On the next authorized continuation, inspect Git status and reinvestigate main's80 dependencies. Do not rely on the historical exp2 map for current-main presence/absence.

## Original exp2 requirement73 test results

| Acceptance criterion | Scenario and expected result | Actual result | Status |
|---|---|---|---|
| Authorized staff read | Both staff roles, persisted role/account/membership checks, forbidden actors | Real Express/Joi/auth/service route behaved as expected | Pass (controlled models) |
| Correct four totals | Semester boundaries, probation/transcript, no/empty draft, signed negative remaining | Correct totals and draft versions; semesters 1–2 explicitly unavailable | Pass |
| Activated extra hours | Paid/confirmed deferred vs pending/unpaid/reversed; duplicate ceilings; other students/terms; invalid references | Only valid active course-specific grants increased allowance | Pass |
| Bachelor reservation | Current-term project and next-season project; companion grants | Course-only totals, separate standard reservation | Pass |
| Integrity and failure paths | Stale cache, duplicate/orphan/mismatched courses/offerings, missing history, null array/subdocument, malformed grants, private DB errors | Explicit unavailable or generic error; no reads mutated documents | Pass |
| Frontend behavior | Both roles, mutations, manual refresh, stale responses, mobile, failed parent refresh | 15 browser checks passed, including actual course add/remove, bachelor removal, and Coordinator mandatory removal after parent503; persisted resulting entries/totals checked | Pass (controlled API persistence) |
| Database persistence | Randomly named disposable DB with ownership/empty-state checks | Both sandbox and escalated connection failed at SRV DNS lookup, before connection or fixture creation | Blocked |

Actual post-change commands/results:

- `node C:\Users\omars\AppData\Local\Temp\devs1-req73-audit-92f781ce\test_req73.cjs`: **27 passed**, real routes/Joi/auth/services and Mongoose validation with controlled persistence.
- Same command with `--ui-only`: **15 passed**, real React/Vite UI in headless Microsoft Edge against the controlled Express API. HTTP interception was limited to UI failure/loading/stale-response scenarios.
- Same command with `--integration`: sandbox `querySrv ETIMEOUT`; approved escalated retry `querySrv ECONNREFUSED`. No connection, fixtures, migrations, seeds or shared database changes.
- `node scripts/tests/testSuiteReq62.js`: **21 passed**; req69 **33 passed**; req70 **36 passed**; req71 **49 passed** after the changes.
- Financial-adjustments **1**, financial-records **2**, payment-history **7** controlled/offline checks passed after the shared-helper extraction.
- `node scripts/tests/testReq86.js`, `node scripts/tests/testReq87.js`, `node scripts/tests/testReq90.js`: each passed after the changes.
- `node --check src/services/advisingStudentService.js`: passed.
- Client `npm.cmd run lint`: passed. `npm.cmd run build`: passed (180 modules; informational plugin timing message).
- `git diff --check`: passed at this checkpoint.

Regression commands were run from `server`; lint/build from `client`. Temporary harness commands are historical execution evidence; the harnesses are intentionally removed at handoff per the user's instruction.

## Files changed and validation

| File | Purpose |
|---|---|
| `server/src/services/advisingStudentService.js` | Add read-only selected-term credit summary; validate selected course/offering/cache/history integrity; share existing activated approval relationships with addition |
| `client/src/pages/EligibleAdvisingCourses.jsx` | Render four accessible totals, reservation/approval notes, unavailable/over-allowance states, manual refresh and post-mutation invalidation |
| `client/src/pages/AdvisingStudentDetailPage.jsx` | Separate refresh revision after course/project/mandatory-removal changes, including failed parent details reads |
| `client/src/pages/advising.css` | Scoped responsive credit-summary layout using existing theme variables |
| `PLAN.md` | Authorized scope, decisions, dependencies, full baseline requirements map and resume protocol |
| `PROGRESS.md` | Current checkpoint, changes, test matrix, commands, discoveries, blockers and next action |

- Existing eligible-course route authorization and Joi parameter/query middleware are reused unchanged. No new client-controlled input or server-owned mass-assignment path was added.
- Mongoose schemas are unchanged; existing nested/enum/minimum validation tests passed. The summary checks persisted references and totals explicitly because schema validity alone does not establish relationship integrity.
- All feature reads are read-only. Existing mutation `runValidators`, CAS/version conditions, transactions and financial/mandatory serialization locks remain in place.
- Database fixtures existed only in controlled test-model persistence. No production/shared MongoDB records, schema migrations or seeds were created; real MongoDB persistence could not be verified.

## Implementation and discoveries

- Server eligible-course response now includes validated `creditHourSummary`; no endpoint/schema/request contract removed or database write added.
- Extracted the existing approval-reference reader for reuse; invalid legacy shapes/numbers/duplicate items are excluded. This also makes course addition stricter for malformed legacy approvals, preserving its behavior for valid approvals. Exported activation helper and finance request IDs are unchanged.
- Four totals render in the course-selection panel; missing/stale data uses dashes and a clear message. Negative remaining stays negative with a warning. Manual refresh rechecks externally changed grants.
- Parent refresh revision plus child invalidation prevents old totals after committed mutations, including when the independent details read fails.
- A new test found Mongoose permits `Schedule.entries = null` and null nested entries. The read path now passes a safe projection to existing view helpers while the summary validates the original data and reports unavailable. Mutation policy was not relaxed.
- One initial graduation test failed because its fixture snapshot used the ordinary ceiling before the graduation override. Corrected the temporary fixture against the actual schema; production logic did not need a policy change.

## Remaining limitations

- Real MongoDB persistence/transaction integration is unverified in this environment because DNS connection attempts failed. Controlled-model tests do not replace that verification.
- Summary reads are read-only but do not claim a transactionally consistent snapshot across concurrent external schedule/payment writes; refresh retrieves current state.
- Full workbook mapping is a production-path audit. Unrelated workflows, external email and payment gateways have not been exhaustively exercised.
