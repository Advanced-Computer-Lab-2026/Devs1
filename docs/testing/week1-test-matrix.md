# Week 1 requirement-to-test matrix

Executed 2026-11-09T00:47:45.883Z; local isolated database: `devs1_week1_test_1794185242672`.

**35 PASS / 2 FAIL / 37 grouped cases.** Each group contains the variants documented in the manual guide. HTTP details, actor keys and generated request IDs are retained in [raw results](week1-results.json). Actor keys map to exact emails/roles in [the guide](week1-manual-test-guide.md#setup-and-accounts).

| Case / requirement | Scenario | Expected | Actual | Status |
|---|---|---|---|---|
| SETUP | All named accounts log in; fixtures and relationships validate | 200 for every login; second seed adds zero | 20 HTTP calls; statuses: 200. All associated response and persistence assertions passed. | **PASS** |
| 35-NEG | Invalid swap payloads and server-owned fields | 400, no request inserted | 9 HTTP calls; statuses: 400. All associated response and persistence assertions passed. | **PASS** |
| 35-AUTH | Anonymous, staff, advising and unprocessed students cannot submit | 401/403/409; no insert | 5 HTTP calls; statuses: 401, 403, 409. All associated response and persistence assertions passed. | **PASS** |
| 35-POS | Submit multiple destinations and lock source schedule | 201; OPEN; source group 1 and complete component snapshot | 2 HTTP calls; statuses: 201, 409. All associated response and persistence assertions passed. | **PASS** |
| 36-POS | Eligible viewers see anonymous complete request | 200; source, desired groups and all three component types; no requester identity | 1 HTTP calls; statuses: 200. All associated response and persistence assertions passed. | **PASS** |
| 36-NEG | Wrong group, subjects, term and draft schedules are hidden | 200 with empty list; advising role 403 | 6 HTTP calls; statuses: 200, 403. All associated response and persistence assertions passed. | **PASS** |
| 37-NEG | Completion revalidates actor, groups, subjects, term and state | 400/403/409; both schedules unchanged and request OPEN | 6 HTTP calls; statuses: 400, 403, 409. All associated response and persistence assertions passed. | **PASS** |
| 37-ROLLBACK | Failure after first schedule write rolls back the transaction | 500 sanitized; no schedule/group/request changes | 1 HTTP calls; statuses: 500. All associated response and persistence assertions passed. | **PASS** |
| 37-STALE | Changes after listing are revalidated at completion | 409 for changed source assignments, recipient processing state or request term; OPEN remains | 3 HTTP calls; statuses: 409. All associated response and persistence assertions passed. | **PASS** |
| 37-POS | Concurrent completion: exactly one winner, full atomic swap | 200 and 409; all slots swapped, course set preserved | 3 HTTP calls; statuses: 200, 409. All associated response and persistence assertions passed. | **PASS** |
| 38-POS | Both participants see completion and unrelated users cannot see it | 200; COMPLETED and participant group details, private history | 3 HTTP calls; statuses: 200. All associated response and persistence assertions passed. | **PASS** |
| 39-POS | Only owner withdraws OPEN; terminal states cannot withdraw | foreign 404; owner 200 WITHDRAWN; repeats/completed 404 | 6 HTTP calls; statuses: 200, 201, 400, 404. All associated response and persistence assertions passed. | **PASS** |
| 35-39-DEADLINE | Deadline blocks creation/completion, expires history and prevents withdrawal | 403; EXPIRED; histories include COMPLETED/WITHDRAWN/EXPIRED | 5 HTTP calls; statuses: 200, 201, 403, 404. All associated response and persistence assertions passed. | **PASS** |
| 72-NEG | Mandatory, stale, missing, malformed, unknown-field and unauthorized removal | 400/401/403/404/409; draft unchanged | 10 HTTP calls; statuses: 400, 401, 403, 404, 409. All associated response and persistence assertions passed. | **PASS** |
| 72-POS | Advisor and Coordinator remove nonmandatory draft course | 200; 12 to 6 hours; mandatory retained; version 2; repeat stale 409 | 4 HTTP calls; statuses: 200, 409. All associated response and persistence assertions passed. | **PASS** |
| 83-NEG | Invalid request input, excessive hours, probation and wrong role | 400/401/403/409; no current-term requests | 15 HTTP calls; statuses: 400, 401, 403, 409. All associated response and persistence assertions passed. | **PASS** |
| 72-83-DEADLINE | Closed advising period rejects removal and extra-hours submission | 409; no extra-hours request inserted | 2 HTTP calls; statuses: 409. All associated response and persistence assertions passed. | **PASS** |
| 83-POS | New-course +3 boundary and duplicate pending request | 201; 33 hours, 3 x EGP800 = EGP2400; pending duplicate 409; draft unchanged | 2 HTTP calls; statuses: 201, 409. All associated response and persistence assertions passed. | **PASS** |
| 83-REPEAT | Repeated course uses EGP1000 per extra hour | 201; 3 hours, EGP3000, REPEATED_COURSE | 1 HTTP calls; statuses: 201. All associated response and persistence assertions passed. | **PASS** |
| 83-GRAD | Accepted plan within one year permits 34-hour boundary | 201; 30+4=34; EGP3200 | 1 HTTP calls; statuses: 201. All associated response and persistence assertions passed. | **PASS** |
| 86-FILTER | Advisor/decision/option/status filters individually and combined | Only matching records; empty combinations return zero | 16 HTTP calls; statuses: 200, 400, 401, 403. All associated response and persistence assertions passed. | **PASS** |
| 87-NEG | Decision requires Coordinator, valid ID, final status and note | 400/401/403/404; request remains pending | 9 HTTP calls; statuses: 400, 401, 403, 404. All associated response and persistence assertions passed. | **PASS** |
| 87-REVALIDATE | New probation blocks approval | 409; pending remains unchanged | 1 HTTP calls; statuses: 409. All associated response and persistence assertions passed. | **PASS** |
| 87-POS | Approve once with note; no activation or draft changes | 200; APPROVED/AWAITING_PAYMENT_CHOICE; second decision409; unchanged schedule | 2 HTTP calls; statuses: 200, 409. All associated response and persistence assertions passed. | **PASS** |
| 87-REJECT | Reject with note keeps settlement locked | 200; REJECTED/NONE; student awaiting list excludes request | 3 HTTP calls; statuses: 200, 201. All associated response and persistence assertions passed. | **PASS** |
| 87-STALE-GRAD | Approval rechecks graduation eligibility after accepted plan is withdrawn | 409: no accepted graduation plan remains, so 34 exceeds the 33-hour limit | HTTP 200; approval recorded using stale graduation snapshot; expected 409. | **FAIL** |
| 90-POS | Choose each path, reload and preserve awaiting status without financial side effects | 200; PAY_NOW then NEXT_INSTALLMENT persist; no charges, wallet/draft changes | 4 HTTP calls; statuses: 200. All associated response and persistence assertions passed. | **PASS** |
| 90-NEG | Cross-user, pending/rejected, invalid and wrong-role choices | 404/409/400/403/401, no state changes | 10 HTTP calls; statuses: 400, 401, 403, 404, 409. All associated response and persistence assertions passed. | **PASS** |
| SCHEMA | Mongoose rejects invalid swap groups, request totals and enum updates | Validation errors; saved data unchanged | Database assertions passed | **PASS** |
| 35-39-UI | Browser submit, anonymous open list, completion, history and withdrawal | Visible persisted full workflow across two normal student accounts | Browser assertions passed; screenshot evidence retained | **PASS** |
| 72-UI | Browser removes nonmandatory course and reloads updated draft | Course disappears from selected draft; hours decrease; mandatory removal unavailable | Browser assertions passed; screenshot evidence retained | **PASS** |
| 83-UI | Browser request rejects over-limit selection and submits valid new course | 34-hour nongraduate selection blocked; 33-hour request submits with EGP2400 | Browser assertions passed; screenshot evidence retained | **PASS** |
| 86-UI | Browser filters advisor, decision, settlement option and status | Filtered wallet/paid row appears; contradictory filters produce empty state | Browser assertions passed; screenshot evidence retained | **PASS** |
| 87-UI | Browser Coordinator approval requires note and persists decision | Blank note disables approval; valid approval succeeds | No accessible Review action: decision table is hidden and visible request cards open a read-only dialog. | **FAIL** |
| 90-SETUP | API approval prepares student UI despite inaccessible Coordinator decision controls | 200; approved UI request ready for Student choice | 1 HTTP calls; statuses: 200. All associated response and persistence assertions passed. | **PASS** |
| 90-UI | Browser Student selects both paths and reloads saved choice | Pay now dialog opens; next installment intent persists with Awaiting Payment Choice | Browser assertions passed; screenshot evidence retained | **PASS** |
| UI-DIAGNOSTICS | No uncaught browser errors during Week 1 workflows | No pageerror events | Browser assertions passed; screenshot evidence retained | **PASS** |

## Requirement-level disposition

| Requirement | Result | Evidence |
|---|---|---|
| 35 ? Submit swap | PASS in tested cases | Valid/multiple destinations, source snapshot, one active request, invalid inputs, roles, deadline, browser |
| 36 ? Eligible anonymous open requests | PASS in tested cases | Identity exclusion and group/subject/term/processed-state filtering |
| 37 ? Complete swap | PASS in tested cases | Atomic assignments, concurrent winner, rollback, fresh state/term checks, browser |
| 38 ? Swap history | PASS in tested cases | Participants, group details, privacy, all four statuses; browser completed/withdrawn reload |
| 39 ? Withdraw swap | PASS in tested cases | Owner-only OPEN mutation, terminal states, malformed ID, browser |
| 72 ? Remove nonmandatory course | PASS in tested cases | Both staff roles, mandatory protection, versions, hours, seat release, deadline; Advisor UI |
| 83 ? Request extra hours | PASS in tested cases | 33/34-hour boundaries, probation, new/repeated pricing, duplicate pending, payload validation and browser |
| 86 ? Filter extra-hours requests | PASS in tested cases | Each filter dimension, combined filters, empty state, unauthorized access and browser |
| 87 ? Coordinator decision | **FAIL** | API happy/negative paths pass; visible UI has no decision action; stale graduation exception accepted |
| 90 ? Choose settlement intent | PASS independently | Both intents persist; ownership/status checks and unchanged finances; UI used explicitly recorded API approval setup |

The full UI chain remains **blocked at requirement 87**. The 90-SETUP row is a test prerequisite workaround, not a UI approval pass. The unreachable note/Approve/Reject UI actions were not executed. No Week 2 settlement/payment action ran.

## Verification limits

Existing mocked tests 86, 87 and 90 passed their assertions; test87 logged notification buffering timeouts. Build passed with a chunk-size warning. Lint failed with 11 existing source errors. See the [full report](week1-manual-test-guide.md#commands-and-results) for commands, database setup, changed files and limitations.
