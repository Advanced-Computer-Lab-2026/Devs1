# Week 1 manual test guide and execution report

Test date: **9 November 2026, Africa/Cairo**. Scope: **35, 36, 37, 38, 39, 72, 83, 86, 87, 90 only**, from `docs/functional-requirements.md` and the supplied Week 1 list.

**Result: 35 of 37 grouped checks passed; 2 failed.** Requirement 87 has an inaccessible Coordinator decision UI and an approval eligibility revalidation failure. The complete Advisor → Coordinator → Student journey is therefore blocked at the Coordinator UI. API approval was explicitly used to independently verify requirement 90. No application implementation was changed.

Evidence:

- [Case-by-case requirement-to-test matrix](week1-test-matrix.md): all 37 cases, expected/actual results and status.
- [Raw executed results](week1-results.json): accounts, generated request IDs, HTTP results and assertion failures.
- [Persistent manual fixture manifest](week1-manual-fixtures.json): exact account emails, student IDs, course IDs, schedule IDs and every inserted record.
- [Screenshots](week1-screenshots/87-missing-decision-actions.png), including the inaccessible decision UI.

## Setup and accounts

The manual environment is available at **http://127.0.0.1:5174**. It uses API **http://127.0.0.1:5101** and local database **`devs1_week1_manual`**, on MongoDB port **27028**. It does not use `server/.env` or the existing application database. The existing application at ports 5173/5000 was not repointed.

If the test environment is stopped, start it from the repository root:

```powershell
Set-Location server
node scripts/tests/serveWeek1.js
```

Keep this terminal open. Do not start a second copy while the first is running. Stop a foreground copy with Ctrl+C. MongoDB files are retained under the `dbPath` in the manifest. The seed is insert-only: restarting preserves decisions, removed courses, passwords and other manual changes. The guide below assumes the initial fixtures; it is intended to be followed in order. Restarting is not a reset. The automated suite always creates a fresh, separate database and can be rerun without disturbing manual work.

All newly created fixture accounts use **`Week1Test123!`**. These are local test credentials, not passwords for existing users. When a step says to switch accounts, log out, then log in using the listed email. Use separate browser profiles/private windows when testing two students concurrently.

| Account key used below | Exact email | Role / subtype | Student ID | Initial purpose/state |
|---|---|---|---|---|
| coordinator | `week1.coordinator@guc.edu.eg` | Coordinator | — | Review/filter extra-hours; remove draft courses |
| advisor | `week1.advisor@guc.edu.eg` | Active Advisor | — | All advising setup and submissions |
| advisor2 | `week1.advisor2@guc.edu.eg` | Active Advisor | — | Distinct requester for filter tests |
| admin | `week1.admin@guc.edu.eg` | Administrator | — | Forbidden removal test |
| swap-a | `week1.swap-a@student.guc.edu.eg` | Student / Normal | `98-10001` | Group 1, processed |
| swap-b | `week1.swap-b@student.guc.edu.eg` | Student / Normal | `98-10002` | Group 2, processed |
| swap-c | `week1.swap-c@student.guc.edu.eg` | Student / Normal | `98-10003` | Group 2, competing recipient |
| swap-same | `week1.swap-same@student.guc.edu.eg` | Student / Normal | `98-10004` | Group 1, ineligible viewer for a request targeting 2/3 |
| swap-mismatch | `week1.swap-mismatch@student.guc.edu.eg` | Student / Normal | `98-10005` | Group 2, different registered subject |
| swap-draft | `week1.swap-draft@student.guc.edu.eg` | Student / Normal | `98-10006` | Group 2, database schedule status `DRAFT` |
| swap-old | `week1.swap-old@student.guc.edu.eg` | Student / Normal | `98-10007` | Processed schedule in previous term only |
| remove | `week1.remove@student.guc.edu.eg` | Student / Advising | `98-10008` | 12-hour draft, one removable and one mandatory course |
| remove-coordinator | `week1.remove-coordinator@student.guc.edu.eg` | Student / Advising | `98-10009` | Same, with three reserved lecture meetings |
| extra | `week1.extra@student.guc.edu.eg` | Student / Advising | `98-10010` | 30-hour draft; not graduating within one year |
| repeat | `week1.repeat@student.guc.edu.eg` | Student / Advising | `98-10011` | 30-hour draft; failed WONE 524, otherwise good standing |
| graduate | `week1.graduate@student.guc.edu.eg` | Student / Advising | `98-10012` | 30-hour draft; accepted plan ending within one year |
| probation | `week1.probation@student.guc.edu.eg` | Student / Advising | `98-10013` | Probation; extra hours prohibited |
| reject | `week1.reject@student.guc.edu.eg` | Student / Advising | `98-10014` | Separate 30-hour draft for rejection |
| ui-extra | `week1.ui-extra@student.guc.edu.eg` | Student / Advising | `98-10015` | Spare 30-hour draft; used by browser automation |
| ui-remove | `week1.ui-remove@student.guc.edu.eg` | Student / Advising | `98-10016` | Spare 12-hour removal draft; used by browser automation |

Staff act on the listed students; do not log in as the student to remove courses or submit Advisor requests. All nine advising students are assigned to `week1.advisor@guc.edu.eg`. The existing application allows active advising staff to work with other Advisors' students; assignment is not an exclusive access boundary.

### Exact records

Current term: **WINTER 2026/2027**, ID **`89868abf7322a7a7b1d718b8`**. Previous term: **WINTER 2025/2026**. Current term and open deadlines are generated relative to seed creation. After the initial 20-day window, use the documented local setup commands to reopen the deadlines; much later, a new test environment is needed because term dates also age.

| Code / name | Hours | Use |
|---|---:|---|
| WONE 501 / Week1 swap | 6: lecture 2 + tutorial 2 + lab 2 | All matching normal schedules; templates `Week1 g1`, `Week1 g2`, `Week1 g3` |
| WONE 502 / Week1 different | 6 | `swap-mismatch`, same group number but different course-code set |
| WONE 511 / Week1 base1 | 6 | Removable draft course |
| WONE 512 / Week1 base2 | 6 | Mandatory failed course in removal fixtures |
| WONE 513–515 / Week1 base3–base5 | 6 each | Together with WONE 511–512, form the 30-hour extra-hours drafts |
| WONE 521 / Week1 new3 | 3 | Non-graduating +3 boundary, EGP 2,400 |
| WONE 522 / Week1 new4 | 4 | Non-graduating rejection / graduating 34-hour boundary, EGP 3,200 |
| WONE 523 / Week1 new5 | 5 | 35-hour absolute-limit rejection |
| WONE 524 / Week1 repeat | 3 | Repeated-course price, EGP 3,000 |
| WONE 525 / Week1 passed | 6 | Prior passing record supporting non-probation GPA |

For WONE 501, group 1 meets Sunday/Monday/Tuesday 08:15–09:45; group 2 uses the same days 10:00–11:30; group 3 uses 11:45–13:15. These are lecture/tutorial/lab respectively. Rooms are H1 / c2.101 / c2.101. Normal schedules retain the same subject and six credit hours after a swap.

Six historical synthetic extra-hours fixtures for student `98-10010`, previous term, cover Pending/None, Approved/Awaiting Payment Choice, Rejected/None, Wallet/Paid, Gateway/Failed, and Deferred/Deferred to Next Installment. Only the rejected fixture belongs to Advisor 2. They exercise **filtering**, not payment processing, and do not represent executed payments or installment charges. Their exact IDs are in `filterRequests` in the manifest. Current-term requests are created by the workflows below.

## Optional API helper for negative and concurrency cases

UI controls intentionally cannot send many invalid payloads. The API cases below can be reproduced from DevTools Console on the **test UI**. Paste this once. `as('key')` authenticates the exact fixture account from the table for subsequent API calls; it does not switch the visible UI account. Refreshing the page loses these Console variables, so paste again when necessary.

```javascript
var base = 'http://127.0.0.1:5101';
var fx = await fetch(base + '/__week1/fixtures').then(r => r.json());
var token = '';
var call = async (method, route, body, overrideToken = token) => {
  const r = await fetch(base + '/api' + route, {
    method,
    headers: {'Content-Type': 'application/json', ...(overrideToken ? {Authorization: 'Bearer ' + overrideToken} : {})},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})
  });
  const result = {status: r.status, data: await r.json()};
  console.log(result);
  return result;
};
var as = async key => {
  const r = await call('POST', '/auth/login', {email: fx.accounts[key].email, password: 'Week1Test123!'}, '');
  token = r.data.token;
  return token;
};
var sw = '/schedules/me/swap-requests';
var extraPath = key => '/advising-students/' + fx.accounts[key].studentId + '/extra-hours-requests';
var extraBody = (course = 'new3', hours = 3) => ({academicTerm: fx.term, version: 1, items: [{course: fx.courses[course].id, requestedHours: hours}]});
var removePath = (key, course = 'base1') => '/advising-students/' + fx.accounts[key].studentId + '/draft-schedule/courses/' + fx.courses[course].id;
var draftBody = {academicTerm: fx.term, version: 1};
var decide = requestId => '/coordinator/extra-hours-requests/' + requestId + '/decision';
var choose = requestId => '/advising-students/me/extra-hours-requests/' + requestId + '/settlement-choice';
```

Use `GET sw` as the requester to recover generated request IDs after a refresh. Use the Coordinator list to recover extra-hours request IDs, matching **student ID plus current term**. The historical fixtures must not be confused with newly submitted requests.

## 35 — Submit a whole-schedule swap request before the deadline

**35-POS, 35-39-UI — PASS (API/database and browser).**

1. Log in as **`week1.swap-a@student.guc.edu.eg` — Normal Student**.
2. Open `/schedule/swap-groups`. Check source group 1 and complete current WONE 501 lecture/tutorial/lab schedule. There must be no editable source-group or source-schedule control.
3. With no destination checked, confirm **Submit swap request** is disabled. Check **Group 2, Tutorial 2** and **Group 3, Tutorial 3**, then submit.
4. Expected: HTTP 201, one `OPEN` request, desired groups `[2,3]`, source group 1 and its full component snapshot persisted. The page says an open request already exists. Refresh; it remains open.
5. In Console, `await as('swap-a'); var R = (await call('GET', sw)).data.requests.find(r => r.status === 'OPEN').requestId;`. Keep `R` for requirements 36–39.
6. Repeat `await call('POST', sw, {desiredGroupNumbers:[2]})`. Expected/actual: **409**, still only one open request.

**35-NEG / 35-AUTH — PASS (API).** Before creating the valid request, or with a separate fresh fixture, authenticate `swap-a` and POST each body to `sw`:

| Input or actor | Expected and actual |
|---|---|
| `{}`, `{desiredGroupNumbers:[]}`, `[2,2]`, `[0]`, `[1000]`, `[2.5]` as destination arrays | 400 |
| `{desiredGroupNumbers:[2],currentGroupNumber:9}` | 400; client cannot overwrite source |
| `{desiredGroupNumbers:[1]}` or `[999]` | 400; own/nonexistent group ineligible |
| No token: `call('POST',sw,{desiredGroupNumbers:[2]},'')` | 401 |
| `as('advisor')` or `as('extra')`, same POST | 403 |
| `as('swap-draft')` or `as('swap-old')`, same POST | 409; no processed current-term schedule |

Actual: invalid requests inserted no swap records. When testing destination eligibility, run those checks before 35-POS; otherwise the existing-open-request check can return 409 first.

## 36 — View eligible open whole-schedule swap requests anonymously

**36-POS / 36-NEG — PASS (API/database; positive UI also passed).** Keep 35's request OPEN.

1. Switch to **`week1.swap-b@student.guc.edu.eg` — Normal Student**, open `/schedule/swap-requests`.
2. Under **Open requests you can complete**, find source group 1, desired groups 2/3 and WONE 501's complete schedule. Expected/actual: visible, with no requester name, email, student ID or user/student database ID. The request identifier itself is permitted.
3. Switch in turn to **swap-same**, **swap-mismatch**, **swap-draft**, **swap-old**, then **swap-a**, using the exact emails above. Open the same page. Expected/actual API result: 200 with an empty eligible list; none can complete this request. Reasons: undesired group, different course set, unprocessed schedule, other term only, and own request respectively.
4. Authenticate **`week1.extra@student.guc.edu.eg` — Advising Student** in Console and run `await call('GET',sw+'/open')`. Expected/actual: 403.

## 37 — Complete an eligible whole-schedule swap atomically

**37-POS / 35-39-UI — PASS.** Keep request `R` OPEN.

1. As **`week1.swap-b@student.guc.edu.eg` — Normal Student**, open `/schedule/swap-requests` and click **Complete swap into group 1**.
2. Expected/actual: 200, completion message, `COMPLETED` history, **You accepted this request.**, resulting group 1. Open `/schedule`: all three component groups/times now match former group 1.
3. Switch to **`week1.swap-a@student.guc.edu.eg`**, open `/schedule`: group 2's entire schedule is assigned. WONE 501 and six hours are preserved for both students.
4. Expected/actual persistence: templates, every lecture/tutorial/lab assignment, student study groups and schedule versions exchanged consistently; no subject additions/removals.

**37-NEG — PASS (API).** Run before successful completion. `as(actor)`, then `call('POST',sw+'/'+R+'/complete')`:

| Exact account key | Expected/actual |
|---|---|
| swap-a | 400, cannot complete own request |
| swap-same | 403, group not desired |
| swap-mismatch | 409, subject set mismatch |
| swap-draft / swap-old | 409, both processed schedules in current term required |

Schedules and OPEN request remained unchanged after these failures.

**37-POS concurrency — PASS (real MongoDB transactions).** This is an alternative to the single completion, not an action to run after it. While `R` is OPEN, paste:

```javascript
var b = await as('swap-b');
var c = await as('swap-c');
await Promise.all([b,c].map(t => call('POST',sw+'/'+R+'/complete',undefined,t)));
```

Expected/actual: exactly one **200** and one **409**. Either account may win. Switch the UI to the winner and requester to inspect the exchanged schedules; the losing student's schedule remains unchanged. All later references to swap-b mean the winning recipient if you chose this alternative.

**37-STALE / 37-ROLLBACK — PASS (API/database).** These exceptional cases use controlled fixture changes/fault injection, not normal user controls:

1. Before completion, change requester schedule `entries[0].lectureGroupNumber` from 1 to 3 in the dedicated test database; attempt completion as swap-b; expect/actual 409. Restore it to 1.
2. Change swap-b schedule `status` to `DRAFT`; retry; expect/actual 409. Restore `PROCESSED`.
3. Temporarily change `R.academicTerm` to the previous term; retry; expect/actual 409. Restore the current term. Exact schedule and term IDs are in the manifest.
4. For rollback, the suite temporarily throws on the recipient schedule's second save inside the transaction. Run `node scripts/tests/testWeek1.js --ui` from `server` to reproduce `37-ROLLBACK`. Expected/actual: sanitized 500, both schedules unchanged, request OPEN. The injected exception in the server log is expected and is not a spontaneous production failure. This failure cannot be induced through normal UI input.

## 38 — View submitted/completed swaps, group details and statuses

**38-POS / 35-39-UI / 35-39-DEADLINE — PASS.**

1. As **swap-a**, open `/schedule/swap-requests` after completion. Under **My submitted requests**, inspect source/desired groups, complete schedule, term, `COMPLETED` and **Your group after completion: 2**.
2. Switch to the successful **swap-b/swap-c** recipient. Expected/actual: that request appears in their history too, **You accepted this request.**, resulting group 1.
3. Switch to **swap-same** before using that account for any separate workflow. Expected/actual: it cannot see another student's private history; API returns an empty list.
4. Follow requirement 39 to add `WITHDRAWN`, then the deadline case below to add `EXPIRED`. The first submitted request initially supplied `OPEN`. Expected/actual API history: all applicable statuses and group details present. Browser verified completed/withdrawn history across reload; expiration was verified through API/database, not a separate browser assertion.

The UI currently displays uppercase swap enum values (`OPEN`, `COMPLETED`, `WITHDRAWN`, `EXPIRED`), corresponding to the requirement's human-readable Open, Completed, Withdrawn and Expired.

## 39 — Withdraw your own open swap request

**39-POS / 35-39-UI — PASS.**

1. After the successful swap, log in as **swap-a** (now group 2), open `/schedule/swap-groups`, select **Group 1, Tutorial 1**, submit a new request.
2. Retrieve its ID as `W` from `GET sw` as swap-a, selecting the OPEN row.
3. Before withdrawing, authenticate **swap-same** in Console; `await call('DELETE',sw+'/'+W)`. Expected/actual: 404; foreign request untouched.
4. In the UI as **swap-a**, open `/schedule/swap-requests`, click **Withdraw request**. Expected/actual: 200 and `WITHDRAWN`; reload retains it. Schedule stays in group 2.
5. As swap-a, repeat DELETE for `W`, then the completed `R`. Expected/actual: 404 for both. `DELETE sw+'/invalid'` returns 400.

**35-39-DEADLINE — PASS (API/database).**

1. As swap-a, submit another OPEN request targeting group 1; save its ID as `E`.
2. In a second PowerShell terminal at `server`, run `node scripts/tests/week1ManualState.js expire-swaps`.
3. As **swap-same**, POST a new request targeting group 2: expected/actual **403**. Attempt `POST sw+'/'+E+'/complete'`: expected/actual **403**, request becomes `EXPIRED`.
4. As **swap-a**, DELETE `E`: expected/actual **404**. GET `sw`: history includes `COMPLETED`, `WITHDRAWN`, `EXPIRED`.
5. Restore the test deadline: `node scripts/tests/week1ManualState.js open-swaps`. This does not resurrect expired requests.

## 72 — Remove a non-mandatory course from an advising draft

**72-POS / 72-UI — PASS (API/database; browser verified Advisor removal).**

1. Log in as **`week1.advisor@guc.edu.eg` — Advisor**. Open `/advising/students/98-10008` for **Week1 remove**. Initial draft: WONE 511 and mandatory WONE 512, 12 hours, database status `DRAFT`, version 1.
2. In **Other eligible courses**, use **Remove from draft** for **WONE 511**. Expected/actual: 200, WONE 511 no longer selected, six hours remain, WONE 512 remains mandatory, version becomes 2. Refresh to confirm persistence. The equivalent browser test used spare student `98-10016`.
3. Switch to **`week1.coordinator@guc.edu.eg` — Coordinator**, open `/advising/students/98-10009`, remove **WONE 511**. Expected/actual API: same result. Its three reserved lecture meeting seats decrease from 1 to 0. The Coordinator UI interaction itself was not separately automated.

**72-NEG — PASS (API).** Before the successful removals, authenticate Advisor and use `DELETE removePath('remove',course)`:

| Input / setup | Expected/actual |
|---|---|
| `course='base2'`, body `draftBody` | 409, mandatory course protected |
| `course='new3'`, body `draftBody` | 404, not selected |
| `course='base1'`, `{...draftBody,version:2}` | 409, stale version |
| Body `{}`, `{...draftBody,version:'1'}`, `{...draftBody,unexpected:true}` | 400 |
| No token / `as('extra')` / `as('admin')` | 401 / 403 / 403 |
| Temporarily set this schedule's status to `PROCESSED` in the isolated DB | 409; restore `DRAFT` before positive test |
| Repeat original version-1 removal after success | 409 |

Actual: rejected operations did not change the draft. Mandatory status is supported by real failed academic records, not just a UI label.

**72-83-DEADLINE — PASS (API).** On an untouched removal draft, run `node scripts/tests/week1ManualState.js close-advising`, then attempt Advisor removal with its current version. Expected/actual 409. Restore with `open-advising`. Use `ui-remove` if the primary removal students have already been exercised.

## 83 — Advisor requests extra hours, courses and requested hours

**83-POS / 83-UI — PASS (API/database and browser).**

1. Log in as **Advisor `week1.advisor@guc.edu.eg`**, open `/advising/students/98-10010` for **Week1 extra**. Five selected six-hour courses total 30; semester 5 standard allowance is 30, maximum for this non-graduating student is 33.
2. In **Request extra credit hours**, select **WONE 522** (four hours). Expected/actual browser: exceeds allowed limit; submit disabled. Uncheck it.
3. Select **WONE 521** (three hours). Expected/actual: three extra hours, EGP 2,400 estimate, 33 resulting/allowed hours. Click **Submit extra-hours request**.
4. Expected/actual: 201; `decisionStatus=PENDING`, `settlementStatus=NONE`, total requested 3, total allowed 33, item `NEW_COURSE`, 800/hour, subtotal/total 2,400. The draft remains 30 hours and does not yet include WONE 521.
5. As Coordinator in Console, list `/coordinator/extra-hours-requests?studentId=98-10010`. Save the **current-term** request's `id` as `X`; do not select a historical fixture. A repeated Advisor POST for this student/term returns 409.

For direct API submission: `await as('advisor'); var X = (await call('POST',extraPath('extra'),extraBody())).data.request.requestId;`. Use this instead of UI submission, not in addition to it.

**83-REPEAT — PASS (API/database).** As the same Advisor, open student **98-10011**, select **WONE 524** in extra-hours options and submit. API equivalent: `call('POST',extraPath('repeat'),extraBody('repeat',3))`. Expected/actual: 201, `REPEATED_COURSE`, three extra hours at EGP 1,000, total EGP 3,000. Keep this request pending for requirement 90's negative case. Its failed and passing transcript records yield non-probation standing. Browser repetition of this specific pricing variant was not separately executed.

**83-GRAD — PASS (API/database).** As Advisor, open student **98-10012**, select **WONE 522**. Its accepted graduation plan ends within one year. Submit four hours: `var G=(await call('POST',extraPath('graduate'),extraBody('new4',4))).data.request.requestId;`. Expected/actual 201, 34 total allowed, EGP 3,200, graduation eligibility true. Keep `G` pending for the failing 87 revalidation case.

**83-NEG / 72-83-DEADLINE — PASS (API).** Run before submitting that student's valid request where practical:

| Advisor request or actor | Expected/actual |
|---|---|
| extra student + WONE 522 / 4 requested hours | 409; non-graduating +3 cap |
| graduate student + WONE 523 / 5 hours | 409; absolute 34-hour cap |
| probation student + WONE 521 / 3 | 409; probation prohibited |
| Body `{}`, empty items, hours 0, 9, or string `'3'`, or unknown top-level `price` | 400 |
| `version:2` with unchanged version-1 draft | 409 |
| WONE 521 but requested hours 2 | 409; requested hours must match actual additional need |
| Duplicate WONE 521 items | 409 |
| No token / Coordinator / Advising Student | 401 / 403 / 403 |
| `close-advising`, attempt submission, then `open-advising` | 409; no request inserted |

## 86 — Filter extra-hours requests

**86-FILTER / 86-UI — PASS (API/database and browser).**

1. Log in as **`week1.coordinator@guc.edu.eg` — Coordinator**, open `/coordinator/extra-hours-requests`.
2. Enter **`week1.advisor@guc.edu.eg`** in **Requesting Advisor**. Open **More filters**, select **Approved**, **Wallet**, **Paid**. Close the drawer. Expected/actual: exactly one request card in the initial fixtures, for **Week1 extra / 98-10010 / WINTER 2025/2026**. Open it to inspect EGP 2,400 and saved details.
3. Change only Coordinator decision to **Rejected** while keeping Wallet/Paid. Expected/actual: **No extra-hours requests match these filters.**
4. Clear filters. Filter Advisor **`week1.advisor2@guc.edu.eg`**. Expected/actual API: only its rejected historical fixture.
5. Test each decision/settlement filter separately via the UI or `GET /coordinator/extra-hours-requests?...`. Executed API variants: `decisionStatus=REJECTED`; `settlementOption=NOT_SELECTED`, `WALLET`, `GATEWAY`, `DEFERRED`; `settlementStatus=NONE`, `AWAITING_PAYMENT_CHOICE`, `PAID`, `FAILED`, `DEFERRED_TO_NEXT_INSTALLMENT`. Each returned nonempty matching records with no mismatches. The combined four-filter query also passed.
6. Send `decisionStatus=INVALID`: expected/actual 400. Switch to **Advisor** and GET the list: 403. Remove token: 401.

Human labels and database values differ: **Not selected** means no `settlementOption`; the filter uses `NOT_SELECTED`. **Deferred** corresponds to option `DEFERRED`; **Deferred to Next Installment** corresponds to status `DEFERRED_TO_NEXT_INSTALLMENT`. Student intent `NEXT_INSTALLMENT` is a separate field and is not that option enum.

## 87 — Coordinator approves/rejects with a response note

### 87-UI — FAIL; full UI workflow blocked

1. Create a current-term pending request in requirement 83 (student `98-10010`, or spare `98-10015`).
2. Switch to **Coordinator `week1.coordinator@guc.edu.eg`**. Open `/coordinator/extra-hours-requests`, search the exact student ID, click its current-term card.
3. Expected: an accessible Review action leading to response-note input and Approve/Reject buttons; blank note prevents decision.
4. **Actual:** the card opens **Extra-hours request details**, with only **Close**. There is no accessible Review, response-note, Approve or Reject control. The table that contains Review is hidden by `.coordinator-table-panel:has(.extra-hours-request-table) { display: none; }` in `client/src/pages/coordinator.css`. The card detail component has no decision action.
5. Evidence: [screenshot](week1-screenshots/87-missing-decision-actions.png). Blank-note button disabling and successful browser approval/rejection are **not executed**, because the decision dialog cannot be reached normally. Do not reveal hidden DOM controls to count this as a UI pass.

### 87-NEG / 87-REVALIDATE / 87-POS / 87-REJECT — PASS through API

Use the Console helper to continue independently of the UI defect. This is a workaround for testing, not proof of a working end-to-end UI.

1. Before approval, `await as('coordinator')`; PATCH `decide(X)` with missing note, whitespace note, status `PENDING`, 2,001-character note, or extra `totalCost` field. Expected/actual: 400. Malformed ID gives 400; nonexistent 24-character ID gives 404. As Advisor the same valid PATCH gives 403; anonymous gives 401.
2. Run `node scripts/tests/week1ManualState.js probation-extra`. As Coordinator, PATCH `decide(X)` with `{status:'APPROVED',responseNote:'Recheck eligibility'}`. Expected/actual: 409, request still pending. Restore with `restore-extra`.
3. As Coordinator, `await call('PATCH',decide(X),{status:'APPROVED',responseNote:'Week1 verified 33 hours and EGP2400'})`. Expected/actual: 200; saved Coordinator identity/note; `APPROVED` and `AWAITING_PAYMENT_CHOICE`. Schedule remains at 30 hours; no financial record or active extra-hours course is added. Repeat decision: 409.
4. To test rejection, switch API actor to Advisor, submit WONE 521 for **student 98-10014**: `var J=(await call('POST',extraPath('reject'),extraBody())).data.request.requestId;`.
5. Switch API actor to Coordinator; `await call('PATCH',decide(J),{status:'REJECTED',responseNote:'Week1 rejected for test'})`. Expected/actual: 200, `REJECTED/NONE` and note persisted. Switch UI to **`week1.reject@student.guc.edu.eg`**, open `/my/extra-hours-requests`: it is not an approved request awaiting choice. The empty awaiting-list API result was verified.

### 87-STALE-GRAD — FAIL, stale graduation eligibility

1. Complete 83-GRAD as Advisor to obtain pending request `G`: student **98-10012**, WONE 522, 30 + 4 = 34 hours.
2. Run `node scripts/tests/week1ManualState.js reject-graduation-plan`. This deliberately changes the isolated accepted-plan fixture to `REJECTED`; it does not claim that the normal graduation-plan UI offers this transition.
3. Switch API actor to **Coordinator**, PATCH `decide(G)` with `{status:'APPROVED',responseNote:'Week1 stale graduation eligibility check'}`.
4. **Expected:** 409, because no accepted plan now supports the within-one-year exception; the non-graduating limit is 33. This expectation applies requirement 83's eligibility rule at requirement 87 approval.
5. **Actual:** 200, request approved and moved to `AWAITING_PAYMENT_CHOICE` using saved `eligibilitySnapshot.graduatingWithinOneYear=true`. `verifyExtraHoursRequestForApproval` checks the snapshot but does not reload graduation-plan eligibility. No application fix was made.
6. Restore the plan with `accept-graduation-plan`. Approval already recorded by the failing case remains recorded; the setup command does not undo the decision.

## 90 — Advising Student chooses pay now or next installment

**90-POS / 90-UI — PASS independently; depends on API approval due to 87-UI failure.**

1. Ensure current-term request `X` was approved through 87's API path. Switch the **UI** to **`week1.extra@student.guc.edu.eg` — Advising Student**. Open `/my/extra-hours-requests`.
2. Select the **WINTER 2026/2027** card for WONE 521 and EGP 2,400, not the historical previous-term approved fixture. Expected/actual: **Awaiting payment choice** and both choices visible.
3. Click **Pay now**. Expected/actual: 200, saved `settlementIntent=PAY_NOW`, payment-method dialog opens. Close it without choosing Wallet or Credit/Debit.
4. Click **Add to next university installment**. Expected/actual: 200, `settlementIntent=NEXT_INSTALLMENT`; confirmation button appears. Reload; the intent and **Awaiting payment choice** remain.
5. Stop before payment or deferred-charge confirmation: those execute Week 2 requirements 91–93. Expected/actual in Week 1: no wallet debit, installment charge, financial record or draft course activation. The API suite reread the database to verify this.
6. Equivalent API calls as `as('extra')`: PATCH `choose(X)` with `{settlementIntent:'PAY_NOW'}`, then `{settlementIntent:'NEXT_INSTALLMENT'}`; GET `/advising-students/me/extra-hours-requests` to verify persistence.

**90-NEG — PASS (API).**

| Actor / action | Expected/actual |
|---|---|
| reject Student selects a path on extra Student's `X` | 404; cross-student access denied |
| repeat Student chooses on their own still-pending request | 409 |
| reject Student chooses on their own rejected `J` | 409 |
| extra Student sends `{}`, `{settlementIntent:'WALLET'}`, or `{settlementIntent:'PAY_NOW',amount:1}` | 400 |
| extra Student uses malformed request ID | 400 |
| Advisor / Normal Student swap-a / anonymous | 403 / 403 / 401 |

The database status remains `AWAITING_PAYMENT_CHOICE` after merely selecting either intent. This is intentional: the requirement says it remains awaiting until a path is confirmed. Week 2 payment/deferral confirmation was not executed.

## Investigation, validation and database report

Inspected requirement cells, Git baseline, package files, existing tests/seeds, authentication/role middleware, route validators, controllers, services, Mongoose models, API clients and relevant React screens. The real route chains reused are `scheduleRoutes → scheduleValidator → scheduleController → scheduleService`, `advisingStudentRoutes → advisingStudentValidator → advisingStudentController → advisingStudentService`, `coordinatorRoutes → coordinatorValidator → coordinatorExtraHoursController → coordinatorExtraHoursService`, and the Student settlement-choice routes/controller/service. The test server mounts the existing route registry; it does not replace business services.

Joi paths were exercised through authenticated HTTP requests, including unknown fields, required fields, IDs, arrays, strict number types where defined and enum validation. Mongoose creation validation was used for all fixtures. Every populated reference was checked, offering curriculum rules were checked, duplicate swap groups and bad item totals were rejected, and enum update validation was tested with `runValidators:true`. Actual MongoDB transactions verified concurrency and rollback. Fault injection was limited to the named rollback case and restored immediately afterward.

**Added 110 records to the local manual test database:** 20 Users, 16 Students, 2 Advisors, 9 AdvisorAssignments, 2 AcademicTerms, 12 Courses, 13 CourseOfferings, 5 StandardScheduleTemplates, 16 Schedules, 8 AcademicRecords, 1 GraduationPlan and 6 historical ExtraHoursRequests. The account/record tables identify their cases; the manifest enumerates all exact IDs. No migration or production/shared data change occurred. Separate automated runs created the same fixtures in disposable databases and removed their owned temporary data on completion. Manual records were retained. Reconnecting and rerunning the manual seed created **zero additional records**, and schema/reference validation passed. No seed reset or broad deletion was used.

### Files created

| File | Purpose |
|---|---|
| `server/scripts/tests/helpers/week1Fixtures.js` | Deterministic insert-only records, schema/reference/curriculum verification |
| `server/scripts/tests/helpers/week1Environment.js` | Owned local replica set and actual API routes; isolated Vite instance with runtime test API URL |
| `server/scripts/tests/testWeek1.js` | Week 1 HTTP/database suite, grouped assertions, JSON evidence |
| `server/scripts/tests/serveWeek1.js` | Persistent manual test server and fixture manifest |
| `server/scripts/tests/week1ManualState.js` | Whitelisted exceptional fixture changes, restricted to local manual database |
| `client/testWeek1Ui.mjs` | Actual Edge/Playwright browser workflows and screenshots |
| `docs/testing/week1-manual-test-guide.md` | This report and reproducible workflows |
| `docs/testing/week1-test-matrix.md` | Full requirement-to-test matrix generated from executed results |
| `docs/testing/week1-results.json` | Raw final-run evidence |
| `docs/testing/week1-manual-fixtures.json` | Created manual accounts/records and connection details |
| `docs/testing/week1-screenshots/*.png` | Eleven browser evidence images |

Application source, schemas, routes, package dependencies and the pre-existing user modification to `sprint2chatlogs.txt` were left unchanged.

### Commands and results

| Command / working directory | Result |
|---|---|
| `node scripts/tests/testReq86.js` / server | PASS; existing mocked tests |
| `node scripts/tests/testReq87.js` / server | Exit 0, assertions PASS; three existing notification database buffering timeouts logged because its model mocks do not cover that side effect |
| `node scripts/tests/testReq90.js` / server | PASS; existing mocked tests |
| `node scripts/tests/testWeek1.js --ui` / server | **35 PASS, 2 FAIL, exit 1**, real local replica set and headless installed Microsoft Edge |
| `node scripts/tests/serveWeek1.js` / server | Running at 5174/5101; 110 records added and retained |
| `week1ManualState.js reject-graduation-plan`, then `accept-graduation-plan` / server | Both saved and reread; manual plan restored |
| Repeat `seedWeek1()` after a new DB connection | PASS, 0 insertions, schema/reference checks passed |
| `npm run build` / client | PASS; existing warning for a JS chunk over 500 kB |
| `npm run lint` / client | FAIL: 11 errors in existing application files; includes unused variables and React effect state updates; no application source changed |
| `node --check` on all six new JS/MJS scripts | PASS |
| `git diff --check` | PASS |

Early test-development runs exposed incorrect fixture cohorts and outdated browser locator expectations; these were corrected in the test setup/tests and the final run rerun. They are not counted as application defects. Playwright's bundled Chromium was unavailable; the final browser run used the installed Microsoft Edge channel. No external payment, SMTP or scheduled notification worker was invoked. In-app notifications can be created as normal route side effects; their delivery requirements were outside scope.

### Regression verification and remaining limits

Week 1 interactions were verified together: submission → anonymous discovery → atomic completion → history/withdrawal/expiration; draft removal → updated hours/seats; request pricing → decision → Student choice. Original mocked suites for 86/87/90 also ran. Tests for other weeks were not run. The build/lint are repository checks, not a claim that other functional requirements were tested.

Requirement 87 remains failed. Its UI decision controls must become accessible, and approval must recheck current graduation eligibility (or the business owner must explicitly define immutable approval eligibility). Full UI completion of the Advisor → Coordinator → Student chain is blocked at that screen. Requirement 90 passed using an explicitly recorded API-approval setup.

The manual guide is backed by automated UI/API execution; it is not a claim that a human performed every listed variation. Negative API cases, stale data, expiration and fault injection are identified by test layer. Slow-network/loading permutations, every possible filter enum combination, prolonged stress, every transaction-failure location and other browsers were not exhaustively tested. No Week 2 payment/deferral operation was tested. Existing lint failures remain. The manual database uses local temporary-directory storage, so OS cleanup can remove it; rerunning the insert-only seed recreates missing fixtures without touching shared data.
