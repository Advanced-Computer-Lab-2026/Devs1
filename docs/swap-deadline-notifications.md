# Persistent swap and deadline notifications

## Requirement / acceptance criteria

1. A requester receives a persistent confirmation after withdrawing a swap request.
2. Active normal students linked to an academic term receive persistent deadline-change notices, including those without swap requests or processed schedules.
3. When the normal-student swapping deadline passes, requesters and affected destination students receive persistent expiry notices.
4. Preserve swap eligibility, authorization, successful completion, template invalidation, and deadline-extension behavior; prevent duplicate deliveries and retry storage failures.

## Investigation and implementation

Traced the authenticated schedule routes through Joi, controllers, swap services and Mongoose models; academic-term administrator update validation and model date constraints; notification persistence/privacy; and existing background-job conventions. Initially, expiry was reconciled by swap-page reads/actions only. Term edits already generated generic linked-stakeholder notices, while withdrawal notices reached destination holders only.

Prior uncommitted normal-home changes were left intact. This task changes backend notification behavior and adds browser verification, without altering UI layout or introducing dependencies.

| File | Change |
| --- | --- |
| `server/src/services/swapDeadlineService.js` | Shared recipient lookup, deadline change descriptions, transactional lifecycle delivery, expiry/revival reconciliation, durable pending-event retries, legacy-request fallback and periodic job. |
| `server/src/services/scheduleService.js` | Reuse lifecycle reconciliation on read/action paths and for historical terms. Withdrawal uses a conditional atomic state change and queues persistent requester/recipient notices. Late completion attempts reconcile expiry before returning the existing failure. |
| `server/src/services/academicTermService.js` | Commit actual deadline edits and normal-student notices in one MongoDB transaction; keep existing advising/advisor notices without sending normal students a redundant generic notice. Reconcile swap expiry/revival after edits. |
| `server/src/models/WholeScheduleSwapRequest.js` | Optional delivery timestamps for withdrawal and deadline expiry; no destructive migration. |
| `server/src/server.js` | Start the expiry/retry job once at startup and then every 60 seconds. |
| `server/scripts/tests/testSwapDeadlineNotifications.js` | Real Express/auth/Joi/Mongoose and disposable-replica integration tests, including negative and concurrency cases. |
| `client/testSwapDeadlineNotifications.mjs` | Actual inbox rendering, persistence after reload and mark-as-read verification against the disposable backend. |

## Behavior and recipient rules

- **Withdrawal:** the requester receives a personal success confirmation. Matching destination students retain withdrawal notices. Previously notified destination students are included even if they have since changed schedule.
- **Deadline changes:** registration end, advising deadline, schedule swapping deadline, and term start/end changes generate one detailed notice per recipient per edit. Messages show old/new dates in Cairo time without seconds. Identical values do not create notices. Term membership comes from persisted schedules, academic records, or swap requests; no swap participation or processed status is required. Inactive enrollment/accounts and unrelated terms are excluded.
- **Expiry:** requesters, current processed-schedule destination holders and previously notified affected students receive an expiry notice. Completed/withdrawn requests and template-invalidated expirations are excluded. No read/page visit is needed: the running backend checks at startup and every minute. Existing read/action reconciliation also works immediately.
- **Extensions:** retain the established behavior of reopening the latest deadline-expired request if its requester has no other open request. Template-invalidated requests remain closed. A later genuine expiry creates a new notice; repeated checks of the same expiry do not.
- All notices use the existing persistent **IN_APP** notification collection and private inbox. No email delivery was added.

## Validation, security and database

Existing administrator-only term updates and student-only swap routes retain their Joi validators. Unknown fields, malformed IDs and dates remain rejected. AcademicTerm document validation still enforces date relationships before commit. Request status/option updates use `runValidators: true`; notification insertions and delivery-marker saves run Mongoose validation.

Recipient identities come from stored relationships, with normal-student, enrollment, account and term checks. Only the requester can withdraw their request. The atomic OPEN→WITHDRAWN condition prevents a concurrent completion/withdrawal from being overwritten. Delivery uses transactions, saved delivery timestamps and the existing unique notification `dedupeKey` index. Failed lifecycle delivery leaves its marker unset for retry, without rolling back a successful withdrawal/expiry. Failed deadline-notice storage rolls back the deadline edit itself.

Tests create related users, students, terms, offerings, templates, schedules and requests using actual models in a **disposable local MongoDB replica set** through the existing fixture helper. No configured Atlas/shared database, live student records or email service was accessed. Fixture relationships and saved results were asserted. No shared seeds or migrations were performed.

## Requirement-to-test matrix

| Acceptance criterion | Scenario / expected result | Actual result |
| --- | --- | --- |
| Requester withdrawal notice | One requester and five destination holders; persistent unread IN_APP records and ownership-specific message | Pass |
| Safe withdrawal | Anonymous, staff, malformed ID and other-student attempts rejected; concurrent duplicate withdrawals yield one success and no duplicate notices | Pass |
| Persistent private inbox | Notice appears through real authenticated API; another student cannot mark it read | Pass |
| Deadline change recipients | Seven active linked normal students, including a nonparticipant with NOT_STARTED schedule; inactive/other-term students excluded | Pass |
| All relevant deadlines | Swapping, registration and advising changes; combined edit creates one notice per recipient; identical updates create none | Pass |
| Term update validation | Unauthorized edits, malformed dates and dates outside term boundaries rejected without notices | Pass |
| Deadline atomicity | Simulated notice-storage failure rolls back the term edit | Pass |
| Automatic expiry | Exact boundary remains open under existing rules; deadline+1ms expires and updates option states without a page visit | Pass |
| Recipient continuity | Former destination holder still notified; unrelated students excluded | Pass |
| Idempotency | Concurrent reconciliation, repeated background runs and restart-style initial run do not duplicate notices | Pass |
| Extensions / second expiry | Expired request reopens on extension; shortening to the past closes it immediately and produces one new round of notices | Pass |
| Durable retry | Storage failure leaves delivery pending; later run persists notices and marker | Pass |
| Old records and terminal states | Legacy requests without destination snapshots supported; completed requests and template invalidation do not produce deadline-expiry notices | Pass |
| Swap regression | Successful processed-schedule exchange and both original completion notices still work; a late completion attempt triggers expiry notices and fails | Pass |
| Existing stakeholder notices | Advising students and advisors retain generic term-update notices; normal students do not receive duplicate generic notices | Pass |
| Inbox UI | All three notice types display, survive reload, and support persistent mark-as-read | Pass |
| Existing template workflow | Authorization/Joi, update confirmation, capacity rollback, assignment, invalidation, display/export and concurrent template edits | Pass: 13 existing integration scenarios |

Commands executed:

- From `server`: `node scripts/tests/testSwapDeadlineNotifications.js --ui` — passed.
- From `server`: `node scripts/tests/testStandardTemplateUpdates.js` — 13 scenarios passed.
- From `client`: `npm run lint` and `npm run build` — passed; existing bundle-size warning remains.
- Backend syntax checks and `git diff --check` — passed.

The deliberately simulated lifecycle storage outage logs a retry message during tests; this is expected test output.

## Operational limits

Automatic expiry runs while the backend is running, with up to approximately one minute of polling delay; startup catches pending expirations. Deliveries are processed in bounded batches and retried after storage failures. Existing deadline-expired/withdrawn records without delivery timestamps are eligible for startup delivery. MongoDB transactions require the replica-set support already used by whole-schedule completion in this application.

Students with no persisted link to a term cannot be assigned to that term by these notifications; the schema has no separate student-term enrollment field. Browser feedback timing still follows the application's existing notification-fetch behavior; this change adds no push transport. Real production accounts, deployment/restart and external services were not tested. UI layout/style/accessibility redesign checks are not applicable; existing inbox rendering and read interaction were verified.
