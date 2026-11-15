# Notification work checkpoint — 2026-11-14

## User request

Append in-app notifications to implemented actions that directly affect another stakeholder, regardless of role, without changing the underlying action. Redesign the Notifications page using the Unslop skill. The user clarified that shared changes should notify only users with an existing schedule, assignment, request, or other directly linked record; do not broadcast to every active account.

The user supplied replacement `AGENTS.md` instructions on 2026-11-14. They require a factual requirement-to-test matrix, explicit limitations, and UI review against `docs/UI_UX_GUIDELINES.md` plus `.agents/skills/unslop/SKILL.md`. Both UI references and the relevant Unslop references were read. No subagents were used. The user's current instruction is to continue and keep this checkpoint current for resumption.

## Work saved in the working tree

- `server/src/services/notificationService.js`: added `notifyAffectedUsers`, which excludes the actor, deduplicates persisted user IDs, sends in batches of 50, and logs delivery failures without changing the action result.
- `server/src/controllers/coordinatorStudentController.js`, `server/src/services/coordinatorStudentService.js`: account-status changes notify the target account; advisor assignments notify the student and former advisor in addition to the existing new-advisor notification; membership changes notify the advisor and students with active assignments.
- `server/src/services/advisingStudentService.js`: successful advising draft/course/slot/bachelor/extra-hours request mutations notify the student and assigned advisor, excluding the actor.
- `server/src/services/schedulingPreferenceService.js`: preference changes notify the student and assigned advisor, excluding the actor.
- `server/src/services/graduationPlanService.js`: submission notifies coordinators and the student; coordinator decision notifies student and creating advisor. Private drafts remain private.
- `server/src/services/mandatoryCourseRemovalService.js`: submission notifies the student in addition to existing coordinator notification; decision notifies student and requesting advisor.
- `server/src/services/coordinatorExtraHoursService.js`: coordinator decision notifies the requesting advisor in addition to existing student notification.
- `server/src/services/extraHoursRequestHistoryService.js`: successful withdrawal notifies the student and active coordinators.
- `server/src/services/slotChangeService.js`: decisions by another staff member notify the assigned advisor in addition to existing student notification.
- `server/src/services/standardScheduleService.js`: template deletion notifies students whose linked schedules were deleted; template name change notifies students with assigned schedules. Existing student notification on schedule assignment remains.
- `server/src/services/courseOfferingService.js`: updates to offerings or slots notify students with linked schedules and their active advisors.
- `server/src/services/courseOfferingService.js`: successful deletion of an unassigned slot also notifies users with linked schedules; upsert compares canonical slot fields so repeating the same slot data does not send a duplicate notice.
- `server/src/services/courseService.js`: catalogue course updates notify students with linked schedules or academic records and their active advisors.
- `server/src/services/courseImportService.js`, `server/src/services/courseService.js`: successful CSV updates to existing courses now share the linked-course recipient path. A single summary notification per directly linked user is sent for changed imported rows; dry runs, invalid imports, and unchanged repeats send none.
- `server/src/services/academicTermService.js`: changed academic term details notify students with linked schedules or academic records and their active advisors.
- `server/src/services/bachelorCatalogueService.js`: changed project details or assigned offering meetings notify the directly assigned student and active advisor.
- `server/src/services/financialAdjustmentService.js`: refunds notify the requesting advisor as well as the existing student/coordinator recipients; deferred-charge cancellation notifies the student and requesting advisor.
- `server/src/services/extraHoursPaymentService.js`, `server/src/services/extraHoursSettlementChoiceService.js`: successful payment, gateway attempts, settlement choice changes and confirmed deferred charges notify the request's advisor.
- `server/src/services/advisingScheduleProcessingService.js`, `server/src/services/advisingScheduleReviewService.js`: processing, reopening and ready-for-review transitions also notify the actively assigned advisor when another staff member acts.
- `server/src/services/notificationService.js`: also has persisted-link helpers for request advisors and assigned schedule advisors.
- `client/src/pages/NotificationsPage.jsx`, `client/src/pages/notifications.css`: redesigned the page as a compact activity list with an unread marker, date, message and Mark as read action; removed raw event codes from display; styled it for every role.
- `client/src/pages/NotificationsPage.jsx`: initial load failures now hide the misleading empty state and offer a working Try again action.
- The page's conditional states were tidied, and the retry control has its own spacing. Latest browser test, targeted ESLint, and production build passed after this change.
- `client/testRoleAlignment.mjs`: updated heading expectation after page copy change.
- New tests: `client/testNotificationsDesign.mjs` and `server/testNotificationDelivery.js`.
- New isolated import test: `server/scripts/tests/testCourseImportNotifications.js`.
- New isolated bachelor test: `server/scripts/tests/testBachelorNotifications.js`.
- New isolated linked-catalogue test: `server/scripts/tests/testLinkedCatalogueNotifications.js`.
- New isolated notification API test: `server/scripts/tests/testNotificationApiIntegration.js`.

## Verification completed

- `client`: `npm.cmd run build` passed after all current changes (Vite bundle-size warning only).
- `client`: `node testNotificationsDesign.mjs` passed for populated, delayed-loading, empty, error/retry, keyboard focus, mark-as-read, 1440/390/320 px widths and all roles after current changes.
- `client`: targeted ESLint of changed notification page and tests passed after the retry state change.
- `client`: `node testRoleAlignment.mjs` passed the administrator, normal student, and advising student responsive route sweeps after the retry change.
- `client`: fresh 1440 px and 390 px screenshots were visually inspected after the latest UI changes; heading, unread marker, card hierarchy, action, and spacing render coherently. Temporary screenshot files were removed.
- `client`: `node testRoleAlignment.mjs` passed after updating the heading expectation.
- `client`: targeted ESLint of changed notification UI/tests passed.
- `server`: `node --test testNotificationDelivery.js` passed 3 tests (actor exclusion, deduplication, delivery failure, changed vs unchanged account status, persisted advisor links).
- `server`: `node scripts/tests/testSuiteReq119.js` passed 9 tests (existing notification workflows).
- `server`: `node scripts/tests/testSuiteReq81_82.js` passed 33 in-memory MongoDB integration tests (schedule processing/reopening, permissions, validation, concurrency, full cycle). The latest rerun also asserts persisted advisor notice on coordinator processing and actor exclusion on advisor reopening. One earlier run's helper force-killed a child process during cleanup after reporting 33 passed; both runs exited 0.
- `server`: `node scripts/tests/testFinancialAdjustments.js --integration --memory` passed 12 isolated in-memory MongoDB checks, including authorization, Joi, refunds, deferred cancellation, rollback, concurrency. The latest rerun asserts persisted student/advisor notices and no duplicate advisor notice on rejected refund retry. Test documents were removed and verified by the suite.
- `server`: `node scripts/tests/testReq93DeferredSettlement.js` passed 6 isolated in-memory MongoDB scenarios after adding persisted-notification assertions for advisor payment/deferred delivery, no-op choice, failed confirmation, and actor exclusion.
- `server`: `node scripts/tests/testReq94_95_96.js --integration` passed 10 isolated in-memory MongoDB checks after adding persisted advisor-notification assertions for failed and successful gateway retries and no duplicate on stale retry.
- `server`: `node scripts/tests/testCourseImportNotifications.js` passed on isolated in-memory MongoDB: linked student/advisor recipients, dry run, invalid import, unchanged repeat. The first run failed because its test CSV omitted required lecture hours; the fixture was corrected and rerun successfully.
- `server`: `node scripts/tests/testBachelorNotifications.js` passed on isolated in-memory MongoDB: assigned student's and advisor's notices for project/meeting changes, no notices on unchanged repeats.
- `server`: `node scripts/tests/testNotificationApiIntegration.js` passed on isolated in-memory MongoDB with real Express routes: authenticated list, recipient isolation, anonymous rejection, Joi malformed ID rejection, cross-user read rejection, and persisted read state.
- `server`: `node scripts/tests/testLinkedCatalogueNotifications.js` passed on isolated in-memory MongoDB: linked student/advisor recipients for course, term, offering, slot update and unassigned-slot deletion; no notices on unchanged repeats or a failed missing-course update. An intermediate offering run failed because the shared fixture omitted required eligible-group/instructor data for the update validator; the isolated fixture was completed and the test passed. A later repeat-slot assertion exposed a field-order comparison problem in the new notification guard, which was corrected and rerun successfully.
- `server`: `node scripts/tests/testSuiteReq24.js` passed 15 existing offering-duplication checks.
- `server`: `node scripts/tests/testSuiteReq22.js` failed in its first existing `assertGroupsAreValid` check because the fixture uses timetable pairs rejected by unchanged approved-slot validation; the notification patch touches only offering update hooks.
- `server`: `node scripts/tests/testSuiteReq40.js` had 29 pass / 1 fail: its test expects a 501-character preference note to return 400, while the currently wired `createSlotChangeBody` Joi schema allows up to 1000 and the duplicate pending request returns 409. Neither the validator nor that test was changed for notifications.
- `server`: syntax checks passed for the new/changed notification, payment, settlement, bachelor, finance, and schedule transition services.
- `git diff --check` passed (line-ending warning for `client/testRoleAlignment.mjs` only).
- Full `client` lint still fails on the same five pre-existing React effect errors in `AdvisorGraduationPlansPage.jsx`, `DuplicateOfferingsModal.jsx`, `GraduationPlanBuilderPage.jsx`, and `SlotChangeRequestsPage.jsx`.
- Latest full `client` `npm.cmd run lint` confirmed the same five errors, with none in changed files.
- Latest `client` `npm.cmd run build` passed after the retry state change (bundle-size warning only).
- A loop of `node --check` over every changed `server/src/services` file passed.
- Final `git diff --check`, all changed-service and new-test `node --check`, and targeted notification-page ESLint passed (only Git's existing LF/CRLF warning for `client/testRoleAlignment.mjs`).
- After the slot-deletion hook and no-op guard fix, `git diff --check` and syntax checks for all changed services and the linked-catalogue test passed again.
- The final browser test now also asserts the unread summary updates after Mark as read; it passed, as did the notification API integration test and `git diff --check` on the last rerun.
- No shared or remote MongoDB and no deployed backend were used. Isolated in-memory MongoDB API integration suites did run; they created disposable records only. No production records, fixtures, migrations, or persistent seed data were created.

## Resume next

1. Consider focused persisted assertions for actor exclusion and duplicate suppression in finance/schedule transitions. The Req93 suite covers changed and no-op settlement choices plus payment/deferred delivery.
2. Audit new notification calls for duplicate delivery, no-ops and changed relationships. `chooseExtraHoursSettlementIntent` uses a prior read to suppress no-op notices; concurrent intent changes merit review.
3. Keyboard focus on the retry action passed a browser test; the read action uses the same focus style. The screenshot and responsive route sweeps passed.
4. Report the two unrelated existing regression-suite mismatches separately from the notification tests.

## Current audit conclusion

The touched workflow families are account/advisor assignment, advising drafts and scheduling preferences, plans and approval requests, schedule transitions, catalogue/course/offering/term updates, extra-hours settlement/payment/financial adjustments, and the notifications page. Direct recipients are resolved from stored user, student, advisor assignment, schedule, request, or academic-record links. A scan of services with database writes found no other user-facing mutation service without either an existing notification or an added parent-workflow notification; the remaining unnotified writers are internal capacity/activity/deferred-link helpers and self-service auth/calendar flows. This is a code-level audit, not proof of exhaustive live delivery. The broad requirement still needs a running-backend walkthrough across roles and record types to be called fully verified.

## Requirement-to-test matrix at checkpoint

| Acceptance criterion | Test or scenario | Expected | Actual | Status |
| --- | --- | --- | --- | --- |
| Exclude actor, deduplicate recipients, preserve action on delivery failure | `node --test testNotificationDelivery.js` | Only distinct other users receive notices; errors are supplemental | 3 tests passed | Pass (unit) |
| Existing notification workflows remain intact | `testSuiteReq119.js` | Assignment, slot-change, list/read still work | 9 passed | Pass (stubbed) |
| Recipients can list/read their own persisted notifications through the API | `testNotificationApiIntegration.js` | Authenticated isolation, Joi ID rejection, cross-user denial, read persistence | Passed | Pass (isolated DB/API) |
| Schedule processing/reopening retains validations and notifies linked advisor | `testSuiteReq81_82.js` | Valid state transitions; advisor notice for coordinator action; no self notice | 33 passed with new persisted assertions | Pass (isolated DB/API) |
| Settlement/payment notifies the request advisor only after accepted changes | `testReq93DeferredSettlement.js` | Changed choice, payment, deferral create notices; no-op/failed attempts do not | 6 passed with persisted assertions | Pass (isolated DB/API) |
| Gateway attempts notify the request advisor after each accepted attempt | `testReq94_95_96.js --integration` | Failed and paid attempts create one notice each; stale retry adds none | 10 passed with persisted assertions | Pass (isolated DB/API) |
| Refund/cancellation retains financial integrity and notifies linked student/advisor | `testFinancialAdjustments.js --integration --memory` | Transactions, rollback, authorization and notices correct | 12 passed with persisted assertions | Pass (isolated DB/API) |
| Course import and catalogue changes notify only linked records | `testCourseImportNotifications.js`, `testLinkedCatalogueNotifications.js` | Linked student/advisor recipients; dry run, invalid, no-op, failed update silent | Both passed | Pass (isolated DB/service) |
| Assigned bachelor edits notify only linked records | `testBachelorNotifications.js` | Assigned student/advisor receive change; no-op silent | Passed | Pass (isolated DB/service) |
| Notifications UI is clear and functional across roles | `testNotificationsDesign.mjs`, `testRoleAlignment.mjs`, build and targeted lint | Populated/loading/empty/error/retry/read states, focus and mobile layout work | All passed | Pass (mocked browser) |
| Every implemented action delivers correctly in a live deployment | Running-backend cross-role walkthrough | Correct persisted recipient for every action | Not performed | Not executed |
| Full client lint and two older regression suites | `npm.cmd run lint`, Req22, Req40 | All pass | Five old effect errors; two pre-existing fixture/schema mismatches | Fail (unrelated baseline) |
5. Report a requirement-to-test matrix and remaining unverified workflows honestly. The broad request is not yet fully verified against a running application/backend.

## Important scope note

The existing notification service already handled several requirement-specific events (swaps, slot-change submissions/withdrawals and decisions, advising review, schedule processing/reopening, some extra-hours and finance events). Preserve those paths and avoid sending duplicate notifications for the same recipient and event.
