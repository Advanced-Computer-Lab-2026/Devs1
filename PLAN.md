# Implementation plan

Updated: 2026-11-02 (Africa/Cairo). Current target: **main**, baseline `801c970`. Original implementation baseline: `exp2` / `84848b4`.

Current checkpoint: **only** requirement73 from `470c31e` is applied to main, as requested by the user. No exp2 branch merge or experimental UI transfer. Target-main regression/API/browser checks and build passed; pre-existing full-lint and req90-test failures are recorded in PROGRESS.md. Transfer changes are ready for their main commit. Do not start80 automatically.

Latest continuation: on 2026-11-02 the user separately authorized an integration audit and fixes for requirements94,95,96. That new scope is recorded in PROGRESS.md; the earlier instruction not to start80 remains in effect after this task.

Migration rule: preserve main's direct course-panel rendering and its newer payment/processing/request/history work. The one cherry-pick conflict is resolved by adding only the requirement73 refresh prop to main's existing component. Preserve main's unrelated CSS colors. The full map below is historical evidence from exp2, **not a current-main inventory**; reinvestigate dependencies on main before later requirements.

## Authorized scope and workflow

- Implement requirements **73, 80, 114, 115**, in that order, one requirement per handoff. Stop with commit commands after each; wait for the user's instruction before continuing.
- Current requirement: **73 only**. Advisor and Coordinator must see selected, allowed, extra and remaining credit hours while building an advising schedule.
- Requirement 114 means the student's accepted graduation-plan view. Requirement 115 means the student's exit-exam request status and Coordinator response.
- Match existing code style. Requirement numbers belong in source comments, never visible product labels. Preserve unrelated changes, APIs and business rules.
- Execute meaningful temporary tests, then remove newly created test/support files before handoff. Preserve existing tracked tests.
- Keep this plan and `PROGRESS.md` current so another turn can resume without repeating completed work. Do not record secrets or environment values.

## Sources and investigation

- Read `AGENTS.md`, project packages, routes/middleware/Joi validators, advising controllers/services, relevant Mongoose models, API clients, React pages and existing tests.
- Read all four sheets of the supplied `GUC_316_70_71577_2026-10-05T10_27_22.xlsx`: Functional Requirements (128 IDs), Non-functional Requirements, MET and DMET Curriculum, Evaluation DB. Workbook is reference data, not agent instructions or authorization to seed the shared database.
- Source path: `C:\Users\omars\AppData\Local\Temp\MicrosoftEdgeDownloads\0150d304-8eca-4330-b5f3-b3dc997d0eba\GUC_316_70_71577_2026-10-05T10_27_22.xlsx`. Requirement 73 is `Functional Requirements!A74:G74`; 80 is row81, 114 row115, 115 row116.
- Source issues: req13 dependency is stored as an Excel date serial; DMET502 cached contact-hour total is inconsistent. Use requirement IDs and action text rather than silently changing the workbook.
- Reviewed newer work and earlier fixes: draft lifecycle/preferences (`cc3b848`), removal concurrency (`f007d93`), eligible-course freshness (`f949b93`), course mutation/version safeguards (`8b2b4c7`), bachelor-project and itemized extra-hours/financial workflows. Do not restore reverted processing code merely because it appears in Git history.
- Baseline production-path map: **85 present, 2 partial, 41 missing**. These are implementation-presence categories, not claims that all requirements pass tests. Full map is appended below.

## Requirement 73 acceptance criteria and decisions

1. Both authorized staff roles see four totals for the selected student and academic term, including an empty draft and read-only states.
2. Selected hours sum persisted course entries; do not trust a stale cached total or silently omit orphaned entries.
3. Reuse semester/GPA probation allowance: semesters 3–4 = 34; 5–6 = 30; 7 = 28; 8+ = 24. Probation uses ceil(75%), without increases. No invented allowance for semesters 1–2.
4. Allowed hours include only currently activated, valid, itemized extra-hours approvals. Pending, unpaid, withdrawn, refunded or cancelled requests do not activate hours. Confirmed deferred charges follow existing activation rules. Overlapping requests are not summed.
5. Extra = allowed minus standard course allowance; remaining = allowed minus selected. Preserve negative remaining values and explain that course-specific approval is still necessary.
6. **User decision:** totals count course credits only. When the bachelor project is taken in this term, its reservation uses the standard allowance separately; explain that reservation. A project planned for another season does not consume this term's allowance.
7. Refresh after course/project/removal mutations even if parent details refresh fails. Discard previous-student/term/snapshot responses. Offer manual refresh for external approval/payment changes.
8. Malformed or inconsistent records show an explicit unavailable state, not misleading healthy zero totals. Preserve existing authorization, Joi errors and mutation validation.

## Implementation approach

- Extend the existing eligible-courses GET response with `creditHourSummary`; reuse its authenticated, role-checked, Joi-validated request path. No new endpoint, request input, schema, migration or database write is needed.
- Reuse `calculateCreditHourAllowance`, `draftCourseAllowance`, and `activatedExtraHoursByCourse`. Extract the existing approval-reference read/filter into a private helper shared with course addition; preserve the exported activation helper and financial callers.
- Validate selected course/offering relationships and cached-hour consistency before presenting usable allowance values.
- Render an accessible credit-hours region in `EligibleAdvisingCourses.jsx`, with scoped styles in `advising.css`.
- Add a refresh revision in `AdvisingStudentDetailPage.jsx` so successful sibling mutations invalidate counters even after a failed details read.
- Keep changes confined to those four source files plus the user-requested plan/progress documentation. Expand scope only if evidence requires it, documenting why.

## Verification matrix (planned; actual results in PROGRESS.md)

| Criterion | Tests | Expected |
|---|---|---|
| Roles and validated read path | Real Express/auth/Joi API tests: both staff, forbidden student/admin, malformed/missing IDs/query, missing references | Authorized summaries; established errors otherwise |
| Four totals | Empty/selected draft; semester boundaries; transcript/stored probation; exact/full/over allowance | Correct course totals and signed remaining |
| Activated extra hours | Paid/confirmed deferred; pending/unpaid/refunded/cancelled/withdrawn; overlapping grants; invalid approver/advisor/course; project context mismatch | Only valid active grant ceiling increases allowed |
| Project reservation | Current term vs next season; companion extra hours; probation | Course-only counters and separate reservation note |
| Data integrity | Duplicate/orphan/mismatched entries, stale cache/history | Explicit unavailable state; read performs no writes |
| UI freshness | Both roles; add/remove; term switching; slow stale responses; failed parent refresh; sibling project mutation; manual refresh | Current counters, loading/error/retry states, no old totals |
| UI accessibility/layout | Desktop/mobile screenshots and semantic region/labels | Readable totals, no requirement IDs in UI |
| Regression | Existing 62/69/70/71, extra-hours and financial controlled suites; lint/build | Preserve earlier workflows and validation |
| Database integration | Isolated owned test database only, if connection available | Real relationships/persistence checked without shared-data changes |

## Deferred requirements (original exp2 investigation; recheck on main)

- 80: supporting status/read visibility exists, but slot assignment/change/removal (76–78) and comprehensive validation (79) are absent in this baseline. Resolve exact dependency scope before implementation; never mark an incomplete draft ready.
- 114: `GraduationPlan` exists; student accepted-plan API/UI absent. Acceptance gates student visibility; do not assume only one accepted plan.
- 115: `ExitExamRequest` exists; student own-request API/UI absent. Resolve student through authenticated identity, not a client-selected student ID.

Main migration discovery: `origin/main` at801c970 includes restored40/46/48,81/82,121–123 workflows, extra-hours student search85, payment choice and a local sandbox payment/retry path. The latest audit found no production Req93 deferred-charge creation path and no configured third-party gateway; see PROGRESS.md. Do not interpret their absence on the old exp2 baseline as absence on main. This transfer does not change or re-certify those requirements.

## Resume protocol

Read `PROGRESS.md`, inspect Git status/diff, then read only the source needed for the next recorded action. Reconcile documented results with actual files. Update both documents after material decisions and before handoff. Never treat a planned test as passed.

---

# Baseline requirements map (read-only audit)

# Requirements implementation map — baseline review

Reviewed repository: `C:\Users\omars\Devs1`, baseline commit `84848b4` (`experimental ui ux design maybe used later`).

Source: the supplied `GUC_316_70_71577_2026-10-05T10_27_22.xlsx`, read through a temporary read-only extraction, removed after the audit. Requirement IDs below use the actual values in column A of **Functional Requirements**, not the worksheet row number. There are **128 numbered requirements**, plus a header and a final Total row. In particular, **114 = accepted graduation-plan view** and **115 = exit-exam status/Coordinator-response view**.

This is a production-path review, not a declaration that every business rule has passed tests. No tests, remote database queries, database writes, repository edits, or index changes were performed for this review. The parent task is implementing only requirement 73 first; later requirements remain gated by the user's one-at-a-time commit workflow.

## Status meanings

- **Present**: relevant production routes, service behavior, and UI/read path are present. This does not mean exhaustive correctness or real MongoDB verification was established here.
- **Partial**: some supporting UI/data exists, but the complete requested workflow is absent.
- **Missing**: no implementing production action/read path was found; a schema, seed, enum, UI explanation, or commit title alone is insufficient.

Baseline totals: **85 Present, 2 Partial, 41 Missing**. Requirement 73 is counted Missing at this baseline and is the current implementation task.

Original exp2 post-implementation delta: requirement73 gained a production API/UI path, changing that branch's presence count to **86 Present, 2 Partial, 40 Missing**. These counts do not describe the newer main branch. The table below intentionally preserves the historical baseline for comparison and does not certify all other requirements or real MongoDB integration.

## Complete numbered map

| Requirements | Status | Production evidence and limits |
|---|---|---|
| 1–5 | Present | Login/reset/logout routes `server/src/routes/authRoutes.js:17`; profile route `server/src/routes/profileRoutes.js:7`; notification list/read routes `server/src/routes/notificationRoutes.js:12`. Notification generation for later events is a separate gap under 117–121. Baseline Sprint 1 paths were inspected; no fresh end-to-end authentication/email verification was performed. |
| 6–15 | Present | Student directory/account/Advisor membership/assignment routes `server/src/routes/coordinatorRoutes.js:85`; corresponding service `server/src/services/coordinatorStudentService.js:247`; membership email call `coordinatorStudentService.js:369`; assigned Advisor information is read through profile/advising details. Mail delivery was not exercised. |
| 16–17 | Present | Academic-term read/create/update routes `server/src/routes/academicTermRoutes.js:23` and calendar/date validation. Existing Sprint 1 implementation. |
| 18–23 | Present | Course CRUD routes `server/src/routes/courseRoutes.js:26`; catalogue `server/src/routes/catalogueRoutes.js:12`; course-offering CRUD/detail routes `server/src/routes/courseOfferingRoutes.js:30`, service `server/src/services/courseOfferingService.js:837`. Existing Sprint 1 implementation. |
| 24 | Present | Offering duplication endpoint in `server/src/routes/courseOfferingRoutes.js:31`; `duplicateCourseOfferings` in `server/src/services/courseOfferingService.js:1195`; `client/src/pages/DuplicateOfferingsModal.jsx`. Added in `370a1c0`. |
| 25–30 | Present | Offering slot update/delete/publication routes `server/src/routes/courseOfferingRoutes.js:46`; template CRUD `server/src/routes/standardScheduleRoutes.js:36`; normal-student template assignment `server/src/routes/coordinatorRoutes.js:108`. Existing Sprint 1 paths. |
| 31–39 | Present | Current schedule, course details, PDF, eligible swaps, submit/complete/withdraw/list swap routes in `server/src/routes/scheduleRoutes.js:31`, `scheduleService.js:1302`, `scheduleService.js:1352`; `SchedulePage.jsx`, `EligibleSwapGroupsPage.jsx`, `SwapRequestsPage.jsx`. Whole-schedule swap actions already existed before the later review period. |
| 40 | Missing | `server/src/routes/slotChangeRoutes.js` has only list/my-list and withdrawal aliases. No production `new SlotChangeRequest` or `.create()` path was found. POST there is withdrawal, not submission. |
| 41–46 | Present | Own request read and withdrawal `server/src/services/slotChangeService.js:284`, `:333`; staff list/search/filter `:69`; UI `MySlotChangeRequestsPage.jsx:1`, `SlotChangeRequestsPage.jsx:1`. Req46 is the inline Details disclosure in each staff result row, rather than a separate details endpoint. Added mainly by `5782543` and `d946b0c`. |
| 47–48 | Missing | No alternatives/clash-comparison or approve/reject service/route for a slot-change request. Current slot-change controller exports only `list`, `listMy`, `withdraw` (`server/src/controllers/slotChangeController.js:49`). |
| 49–58 | Present | Processed PDF `server/src/routes/scheduleRoutes.js:59`; advising directory/details routes `advisingStudentRoutes.js:55`; academic history/transcript service `academicHistoryService.js:103`, `:278`; preferences service `schedulingPreferenceService.js:83`; corresponding staff/student pages. Existing Sprint 1 paths. |
| 59–60 | Present | Read-only allowance/advising/bachelor summary `server/src/services/advisingStudentService.js:586`; project and offering add/remove routes `server/src/routes/advisingStudentRoutes.js:182`; bachelor eligibility in `server/src/services/bachelorProjectService.js:62`; `AdvisingSummary.jsx` and `BachelorProjectPanel.jsx`. Project state is stored separately from course entries. |
| 61–62 | Present | Mandatory candidate calculation and persisted open-draft creation in `server/src/services/advisingStudentService.js`; POST route `server/src/routes/advisingStudentRoutes.js:124`; creation controller `server/src/controllers/advisingStudentController.js:79`. Req62 was hardened in `cc3b848`, described below. |
| 63–68 | Present | Mandatory add, removal request creation, Coordinator list/search/filter/detail routes in `advisingStudentRoutes.js:146`, `:157`, `coordinatorRoutes.js:52`, `:61`; service `mandatoryCourseRemovalService.js:243`; UI `MandatoryCourseRemovalRequestForm.jsx`, `CoordinatorMandatoryRemovalRequestsPage.jsx`, `MandatoryRemovalRequestDetails.jsx`. Added by `715626a` and `aa9fe38`. |
| 69–72 | Present | Removal decision in `mandatoryCourseRemovalService.js:330`; eligible courses `advisingStudentService.js:1065`; shared mandatory/non-mandatory addition `:1483`; non-mandatory removal `:1655`; relevant routes `advisingStudentRoutes.js:135`, `:169`, `:250`. UI `EligibleAdvisingCourses.jsx`. Fix commits `f007d93`, `f949b93`, `8b2b4c7` matter for safe reuse. |
| 73 | Missing — current task | No selected/allowed/activated-extra/remaining summary is returned or rendered. Existing standard allowance and extra-request ceiling are supporting pieces, not the requested four-value summary. See integration notes below. |
| 74–75 | Present | Req74 continues editing previously persisted incomplete drafts through the return link in `client/src/pages/SchedulePage.jsx:368`; mutations already save the draft. Req75 has a read-only selected offering slot/capacity endpoint `advisingStudentRoutes.js:262`, service `advisingStudentService.js:1102`, and expanded slots UI in `EligibleAdvisingCourses.jsx`. This is slot viewing, not assignment. |
| 76–82 | Missing | No generic advising slot assign/change/remove actions (76–78), comprehensive draft validation action (79), Ready-for-Student-Review writer (80), advising processing action (81), or reopening action (82) was found. Existing `READY_FOR_STUDENT_REVIEW`/`PROCESSED` enums and visibility readers do not implement those transitions. |
| 83–84 | Present | Itemized extra-hours request creation `advisingStudentService.js:1283`; Coordinator list and itemized details in `coordinatorExtraHoursService.js:12`, with UI `CoordinatorExtraHoursRequestsPage.jsx`. |
| 85 | Missing | The Coordinator list only filters requesting Advisor, decision status, settlement option and settlement status (`coordinatorExtraHoursService.js:12`). No student-ID/search predicate or frontend search input was found. This is distinct from the financial-record search under99. |
| 86–90 | Present | Coordinator request filters/decisions `coordinatorExtraHoursService.js:12`, `:165`; student approved-request details and high-level settlement intent in `extraHoursSettlementChoiceService.js:57`, `:73`; wallet `walletService.js:36`. Req90 deliberately leaves settlement at `AWAITING_PAYMENT_CHOICE`; it does not implement actual payment or installment confirmation. |
| 91–94 | Missing | No wallet/gateway charge, deferred-charge confirmation, gateway retry, or receipt/confirmation download action was found. The current student settlement page selects intent only. Existing payment/deferred records can be read, but that does not establish these creation/confirmation workflows. |
| 95 | Partial | Approved requests awaiting choice show a decision note/status, and payment history shows settlement statuses. There is no student view of all Pending/Rejected/Withdrawn/settled extra-hours requests and their complete decision history. |
| 96 | Missing | No student/Advisor extra-hours withdrawal route or service action was found. |
| 97–102 | Present | Payment history `paymentHistoryService.js:16`, `/me/payment-history`; financial list/search/filter/detail `financialRecordService.js:97`, `:125`; refund/cancel-deferred `financialAdjustmentService.js:45`, routes `financialRecordRoutes.js:7`; UI `PaymentHistoryPage.jsx`, `FinancialRecordsPage.jsx`. Added by `2333324` and merge `e302371`. Underlying records may come from seeds/external work because 91–94 creation flows are absent. |
| 103–115 | Missing | `GraduationPlan` and `ExitExamRequest` schemas exist, and accepted plans are read internally only to determine near-term graduation for extra-hours eligibility (`advisingStudentService.js:1201`). No graduation-plan CRUD/submission/decision/student-view routes or exit-exam request/decision/student-view routes/UI were found. This includes requested 114 and115. |
| 116 | Missing | `CalendarConnection` schema exists, but no calendar OAuth/synchronization route/service/UI. |
| 117–121 | Missing | Existing notification reader/read-marker and membership/OTP emails do not generate the specified workflow notifications, consecutive-probation warning, Advisor assignment/request notifications, Coordinator pending-work notifications, or deadline reminder jobs. No production `Notification.create`/`new Notification` workflow-event calls or ScheduleActivity integrations were found. |
| 122 | Partial | Student/advising directories already expose derived workflow status, blocking step, filters and counts. A pending-work dashboard grouped by student type, request type and Advisor was not found. Administrator home is course-offering/date overview, not that dashboard. |
| 123–127 | Missing | `ScheduleActivity` schema exists without processing/reopening event creation or history list/filter/search/export routes/UI. Financial records have list/filter/detail, but no filtered financial export action. |
| 128 | Present | Existing course CSV import route `server/src/routes/courseRoutes.js:32`, parser/import service `server/src/services/courseImportService.js`, UI `CourseImportModal.jsx`. Existing Sprint 1 implementation. |

## Reviewed fixes of the earlier 62/69/70/71 work

| Commit | Reviewed production changes | Preservation implication |
|---|---|---|
| `cc3b848` — 21 Oct, fix62 | Keyed student-detail lifecycle, immediate mutation refs, safe nested/primitive preference rendering and wrapping, conflict reconciliation, mismatch checks between saved draft and post-save refreshed student/term/schedule; forms mutually disabled during competing mutations. | Do not undo the fallback 201 success after a committed save, the current-student identity guards, duplicate-event refs, or separate refresh handling. Expanded tests are already tracked; user instruction to remove temporary tests does not authorize deleting these existing suites. |
| `f007d93` — 22 Oct, fix69 | Coordinator conflict refresh; mandatory additions and removal approvals share a Student `__v` write inside transactions, including when a course was not yet in a draft. Extra-funded additions lock their request's `__v` against reversals. | Preserve these serialization writes and schedule-version conditions. A read-only credit summary must not add writes or bypass these guards. |
| `f949b93` — 22 Oct, fix70 | Term dropdown increments retry when re-entering a term, forcing a fresh eligibility read; passing-grade lookup changed to `Object.hasOwn` so inherited object keys cannot masquerade as grades. | Keep stale-response protections and refreshed term selection; reuse current grading helpers rather than an old copy. |
| `8b2b4c7` — 23 Oct, fix71 | Immediate shared add/remove mutation ref held through details refresh; non-mandatory version overflow guard; GPA attempt validation also uses own grade keys. | Preserve atomic draft-version updates and the ref-based rapid-activation guard. |
| `84848b4` — 24 Oct, UI redesign | Workspace shell/navigation, disclosures, table/filter presentation and route/error/accessibility controls across many pages. Student information is now a disclosure; route/navigation behavior differs from old screenshots. | Mount req73 beside the actual selected-term course builder, not solely inside a collapsed/current-term profile summary. Old UI-test selectors/layout assumptions need inspection before reuse; this is not by itself evidence of a functional regression. |

## Requirement 73 integration notes and risks

1. Reuse `calculateCreditHourAllowance` / `normalAllowanceForSemester` (`advisingStudentService.js:1147`) for semester/probation rules. Standard values are 34 (3–4), 30 (5–6), 28 (7), 24 (8+), with probation rounded up after the 25% reduction. Semesters1–2 have no advising-course allowance.
2. `getAdvisingSummary` uses the current active term. The builder has a separate selected-term dropdown; a73 summary must be calculated from that selected term's context (`getEligibleAdvisingCourses`, `:1065`), not from a stale profile summary.
3. `getExtraHoursEligibility.maximumCreditHours` is a future request ceiling, not a currently activated allowance. A Coordinator-approved but unpaid request remains `AWAITING_PAYMENT_CHOICE` and must not inflate available hours.
4. Existing activation helper `activatedExtraHoursByCourse` (`:1451`) recognizes usable itemized approvals with `PAID` or confirmed `DEFERRED_TO_NEXT_INSTALLMENT`; excludes pending/unpaid, withdrawals and reversals. Its exported return contract includes `requestId`, and `financialAdjustmentService.js:9` relies on it to preserve replacement grants. Do not alter that contract casually.
5. Refund/cancellation updates request settlement and schedule version/entries transactionally (`financialAdjustmentService.js:45`). Remaining/extra values must reflect revoked approvals and avoid double-counting overlapping or duplicate course grants.
6. Bachelor project state is separate from course entries (`Schedule.js:23`). `draftCourseAllowance` (`advisingStudentService.js:1182`) consumes the whole standard allowance only when the project is taken in the selected term. A planned other-season project must not consume this term. Companion-course extra-hour rules differ from the ordinary +3 ceiling.
7. Selected course hours should follow validated course entries and avoid trusting a stale stored `registeredCreditHours` or silently omitting orphaned selected-course references. Existing add/remove paths already validate these relationships and use versioned writes.
8. A73 is read-only: no schedule, approval, payment, student-version, capacity, or academic-history updates should be introduced.
9. Future80 can reuse existing student visibility for internal enum `READY_FOR_STUDENT_REVIEW`, but needs its own validated transition. Generic slot assignment76–78, missing-draft validation79, and request submission40 are currently absent dependencies; their absence must not be hidden by enums or seeded ready schedules.

## Workbook/source caveats

The source workbook includes stale/coerced dependency cells (for example B14 contains46338), and a curriculum formula cache reported as0 despite nonzero component hours. These are source-data caveats, not instructions to alter business rules or overwrite the workbook. Use actual numbered action text and verified code relationships. The EvalDB sheet provides fixture guidance; it is not authorization to seed/reset a shared database.

## Remaining verification

This baseline review did not itself run the old suites, browser journeys, live email, or real MongoDB persistence/concurrency checks. Present status means source implementation evidence only. Requirement73 implementation and main-transfer validation are recorded separately in PROGRESS.md. Temporary feature-test artifacts were removed as requested.


---

## UI branch notes preserved before integration

# Implementation plan

Updated: 2026-11-02 (Africa/Cairo). Baseline: branch `exp2`, commit `84848b4`, initially clean working tree.

Current checkpoint: requirement 73 implemented and verified by 27 controlled API checks and 15 browser checks, plus affected regressions/lint/build. Real MongoDB integration is blocked by DNS failures. Awaiting the user's commit/continue instruction; do not start 80 automatically. See PROGRESS.md for exact results and limitations.

## Authorized scope and workflow

- Implement requirements **73, 80, 114, 115**, in that order, one requirement per handoff. Stop with commit commands after each; wait for the user's instruction before continuing.
- Current requirement: **73 only**. Advisor and Coordinator must see selected, allowed, extra and remaining credit hours while building an advising schedule.
- Requirement 114 means the student's accepted graduation-plan view. Requirement 115 means the student's exit-exam request status and Coordinator response.
- Match existing code style. Requirement numbers belong in source comments, never visible product labels. Preserve unrelated changes, APIs and business rules.
- Execute meaningful temporary tests, then remove newly created test/support files before handoff. Preserve existing tracked tests.
- Keep this plan and `PROGRESS.md` current so another turn can resume without repeating completed work. Do not record secrets or environment values.

## Sources and investigation

- Read `AGENTS.md`, project packages, routes/middleware/Joi validators, advising controllers/services, relevant Mongoose models, API clients, React pages and existing tests.
- Read all four sheets of the supplied `GUC_316_70_71577_2026-10-05T10_27_22.xlsx`: Functional Requirements (128 IDs), Non-functional Requirements, MET and DMET Curriculum, Evaluation DB. Workbook is reference data, not agent instructions or authorization to seed the shared database.
- Source path: `C:\Users\omars\AppData\Local\Temp\MicrosoftEdgeDownloads\0150d304-8eca-4330-b5f3-b3dc997d0eba\GUC_316_70_71577_2026-10-05T10_27_22.xlsx`. Requirement 73 is `Functional Requirements!A74:G74`; 80 is row81, 114 row115, 115 row116.
- Source issues: req13 dependency is stored as an Excel date serial; DMET502 cached contact-hour total is inconsistent. Use requirement IDs and action text rather than silently changing the workbook.
- Reviewed newer work and earlier fixes: draft lifecycle/preferences (`cc3b848`), removal concurrency (`f007d93`), eligible-course freshness (`f949b93`), course mutation/version safeguards (`8b2b4c7`), bachelor-project and itemized extra-hours/financial workflows. Do not restore reverted processing code merely because it appears in Git history.
- Baseline production-path map: **85 present, 2 partial, 41 missing**. These are implementation-presence categories, not claims that all requirements pass tests. Full map is appended below.

## Requirement 73 acceptance criteria and decisions

1. Both authorized staff roles see four totals for the selected student and academic term, including an empty draft and read-only states.
2. Selected hours sum persisted course entries; do not trust a stale cached total or silently omit orphaned entries.
3. Reuse semester/GPA probation allowance: semesters 3–4 = 34; 5–6 = 30; 7 = 28; 8+ = 24. Probation uses ceil(75%), without increases. No invented allowance for semesters 1–2.
4. Allowed hours include only currently activated, valid, itemized extra-hours approvals. Pending, unpaid, withdrawn, refunded or cancelled requests do not activate hours. Confirmed deferred charges follow existing activation rules. Overlapping requests are not summed.
5. Extra = allowed minus standard course allowance; remaining = allowed minus selected. Preserve negative remaining values and explain that course-specific approval is still necessary.
6. **User decision:** totals count course credits only. When the bachelor project is taken in this term, its reservation uses the standard allowance separately; explain that reservation. A project planned for another season does not consume this term's allowance.
7. Refresh after course/project/removal mutations even if parent details refresh fails. Discard previous-student/term/snapshot responses. Offer manual refresh for external approval/payment changes.
8. Malformed or inconsistent records show an explicit unavailable state, not misleading healthy zero totals. Preserve existing authorization, Joi errors and mutation validation.

## Implementation approach

- Extend the existing eligible-courses GET response with `creditHourSummary`; reuse its authenticated, role-checked, Joi-validated request path. No new endpoint, request input, schema, migration or database write is needed.
- Reuse `calculateCreditHourAllowance`, `draftCourseAllowance`, and `activatedExtraHoursByCourse`. Extract the existing approval-reference read/filter into a private helper shared with course addition; preserve the exported activation helper and financial callers.
- Validate selected course/offering relationships and cached-hour consistency before presenting usable allowance values.
- Render an accessible credit-hours region in `EligibleAdvisingCourses.jsx`, with scoped styles in `advising.css`.
- Add a refresh revision in `AdvisingStudentDetailPage.jsx` so successful sibling mutations invalidate counters even after a failed details read.
- Keep changes confined to those four source files plus the user-requested plan/progress documentation. Expand scope only if evidence requires it, documenting why.

## Verification matrix (planned; actual results in PROGRESS.md)

| Criterion | Tests | Expected |
|---|---|---|
| Roles and validated read path | Real Express/auth/Joi API tests: both staff, forbidden student/admin, malformed/missing IDs/query, missing references | Authorized summaries; established errors otherwise |
| Four totals | Empty/selected draft; semester boundaries; transcript/stored probation; exact/full/over allowance | Correct course totals and signed remaining |
| Activated extra hours | Paid/confirmed deferred; pending/unpaid/refunded/cancelled/withdrawn; overlapping grants; invalid approver/advisor/course; project context mismatch | Only valid active grant ceiling increases allowed |
| Project reservation | Current term vs next season; companion extra hours; probation | Course-only counters and separate reservation note |
| Data integrity | Duplicate/orphan/mismatched entries, stale cache/history | Explicit unavailable state; read performs no writes |
| UI freshness | Both roles; add/remove; term switching; slow stale responses; failed parent refresh; sibling project mutation; manual refresh | Current counters, loading/error/retry states, no old totals |
| UI accessibility/layout | Desktop/mobile screenshots and semantic region/labels | Readable totals, no requirement IDs in UI |
| Regression | Existing 62/69/70/71, extra-hours and financial controlled suites; lint/build | Preserve earlier workflows and validation |
| Database integration | Isolated owned test database only, if connection available | Real relationships/persistence checked without shared-data changes |

## Deferred requirements

- 80: supporting status/read visibility exists, but slot assignment/change/removal (76–78) and comprehensive validation (79) are absent in this baseline. Resolve exact dependency scope before implementation; never mark an incomplete draft ready.
- 114: `GraduationPlan` exists; student accepted-plan API/UI absent. Acceptance gates student visibility; do not assume only one accepted plan.
- 115: `ExitExamRequest` exists; student own-request API/UI absent. Resolve student through authenticated identity, not a client-selected student ID.

## Resume protocol

Read `PROGRESS.md`, inspect Git status/diff, then read only the source needed for the next recorded action. Reconcile documented results with actual files. Update both documents after material decisions and before handoff. Never treat a planned test as passed.

---

# Baseline requirements map (read-only audit)

# Requirements implementation map — baseline review

Reviewed repository: `C:\Users\omars\Devs1`, baseline commit `84848b4` (`experimental ui ux design maybe used later`).

Source: the supplied `GUC_316_70_71577_2026-10-05T10_27_22.xlsx`, read through a temporary read-only extraction, removed after the audit. Requirement IDs below use the actual values in column A of **Functional Requirements**, not the worksheet row number. There are **128 numbered requirements**, plus a header and a final Total row. In particular, **114 = accepted graduation-plan view** and **115 = exit-exam status/Coordinator-response view**.

This is a production-path review, not a declaration that every business rule has passed tests. No tests, remote database queries, database writes, repository edits, or index changes were performed for this review. The parent task is implementing only requirement 73 first; later requirements remain gated by the user's one-at-a-time commit workflow.

## Status meanings

- **Present**: relevant production routes, service behavior, and UI/read path are present. This does not mean exhaustive correctness or real MongoDB verification was established here.
- **Partial**: some supporting UI/data exists, but the complete requested workflow is absent.
- **Missing**: no implementing production action/read path was found; a schema, seed, enum, UI explanation, or commit title alone is insufficient.

Baseline totals: **85 Present, 2 Partial, 41 Missing**. Requirement 73 is counted Missing at this baseline and is the current implementation task.

Post-implementation delta: requirement73 now has a production API/UI path and the verification recorded in PROGRESS.md. The presence map therefore becomes **86 Present, 2 Partial, 40 Missing**; the table below intentionally preserves the original baseline for comparison. This does not certify all other requirements or real MongoDB integration.

## Complete numbered map

| Requirements | Status | Production evidence and limits |
|---|---|---|
| 1–5 | Present | Login/reset/logout routes `server/src/routes/authRoutes.js:17`; profile route `server/src/routes/profileRoutes.js:7`; notification list/read routes `server/src/routes/notificationRoutes.js:12`. Notification generation for later events is a separate gap under 117–121. Baseline Sprint 1 paths were inspected; no fresh end-to-end authentication/email verification was performed. |
| 6–15 | Present | Student directory/account/Advisor membership/assignment routes `server/src/routes/coordinatorRoutes.js:85`; corresponding service `server/src/services/coordinatorStudentService.js:247`; membership email call `coordinatorStudentService.js:369`; assigned Advisor information is read through profile/advising details. Mail delivery was not exercised. |
| 16–17 | Present | Academic-term read/create/update routes `server/src/routes/academicTermRoutes.js:23` and calendar/date validation. Existing Sprint 1 implementation. |
| 18–23 | Present | Course CRUD routes `server/src/routes/courseRoutes.js:26`; catalogue `server/src/routes/catalogueRoutes.js:12`; course-offering CRUD/detail routes `server/src/routes/courseOfferingRoutes.js:30`, service `server/src/services/courseOfferingService.js:837`. Existing Sprint 1 implementation. |
| 24 | Present | Offering duplication endpoint in `server/src/routes/courseOfferingRoutes.js:31`; `duplicateCourseOfferings` in `server/src/services/courseOfferingService.js:1195`; `client/src/pages/DuplicateOfferingsModal.jsx`. Added in `370a1c0`. |
| 25–30 | Present | Offering slot update/delete/publication routes `server/src/routes/courseOfferingRoutes.js:46`; template CRUD `server/src/routes/standardScheduleRoutes.js:36`; normal-student template assignment `server/src/routes/coordinatorRoutes.js:108`. Existing Sprint 1 paths. |
| 31–39 | Present | Current schedule, course details, PDF, eligible swaps, submit/complete/withdraw/list swap routes in `server/src/routes/scheduleRoutes.js:31`, `scheduleService.js:1302`, `scheduleService.js:1352`; `SchedulePage.jsx`, `EligibleSwapGroupsPage.jsx`, `SwapRequestsPage.jsx`. Whole-schedule swap actions already existed before the later review period. |
| 40 | Missing | `server/src/routes/slotChangeRoutes.js` has only list/my-list and withdrawal aliases. No production `new SlotChangeRequest` or `.create()` path was found. POST there is withdrawal, not submission. |
| 41–46 | Present | Own request read and withdrawal `server/src/services/slotChangeService.js:284`, `:333`; staff list/search/filter `:69`; UI `MySlotChangeRequestsPage.jsx:1`, `SlotChangeRequestsPage.jsx:1`. Req46 is the inline Details disclosure in each staff result row, rather than a separate details endpoint. Added mainly by `5782543` and `d946b0c`. |
| 47–48 | Missing | No alternatives/clash-comparison or approve/reject service/route for a slot-change request. Current slot-change controller exports only `list`, `listMy`, `withdraw` (`server/src/controllers/slotChangeController.js:49`). |
| 49–58 | Present | Processed PDF `server/src/routes/scheduleRoutes.js:59`; advising directory/details routes `advisingStudentRoutes.js:55`; academic history/transcript service `academicHistoryService.js:103`, `:278`; preferences service `schedulingPreferenceService.js:83`; corresponding staff/student pages. Existing Sprint 1 paths. |
| 59–60 | Present | Read-only allowance/advising/bachelor summary `server/src/services/advisingStudentService.js:586`; project and offering add/remove routes `server/src/routes/advisingStudentRoutes.js:182`; bachelor eligibility in `server/src/services/bachelorProjectService.js:62`; `AdvisingSummary.jsx` and `BachelorProjectPanel.jsx`. Project state is stored separately from course entries. |
| 61–62 | Present | Mandatory candidate calculation and persisted open-draft creation in `server/src/services/advisingStudentService.js`; POST route `server/src/routes/advisingStudentRoutes.js:124`; creation controller `server/src/controllers/advisingStudentController.js:79`. Req62 was hardened in `cc3b848`, described below. |
| 63–68 | Present | Mandatory add, removal request creation, Coordinator list/search/filter/detail routes in `advisingStudentRoutes.js:146`, `:157`, `coordinatorRoutes.js:52`, `:61`; service `mandatoryCourseRemovalService.js:243`; UI `MandatoryCourseRemovalRequestForm.jsx`, `CoordinatorMandatoryRemovalRequestsPage.jsx`, `MandatoryRemovalRequestDetails.jsx`. Added by `715626a` and `aa9fe38`. |
| 69–72 | Present | Removal decision in `mandatoryCourseRemovalService.js:330`; eligible courses `advisingStudentService.js:1065`; shared mandatory/non-mandatory addition `:1483`; non-mandatory removal `:1655`; relevant routes `advisingStudentRoutes.js:135`, `:169`, `:250`. UI `EligibleAdvisingCourses.jsx`. Fix commits `f007d93`, `f949b93`, `8b2b4c7` matter for safe reuse. |
| 73 | Missing — current task | No selected/allowed/activated-extra/remaining summary is returned or rendered. Existing standard allowance and extra-request ceiling are supporting pieces, not the requested four-value summary. See integration notes below. |
| 74–75 | Present | Req74 continues editing previously persisted incomplete drafts through the return link in `client/src/pages/SchedulePage.jsx:368`; mutations already save the draft. Req75 has a read-only selected offering slot/capacity endpoint `advisingStudentRoutes.js:262`, service `advisingStudentService.js:1102`, and expanded slots UI in `EligibleAdvisingCourses.jsx`. This is slot viewing, not assignment. |
| 76–82 | Missing | No generic advising slot assign/change/remove actions (76–78), comprehensive draft validation action (79), Ready-for-Student-Review writer (80), advising processing action (81), or reopening action (82) was found. Existing `READY_FOR_STUDENT_REVIEW`/`PROCESSED` enums and visibility readers do not implement those transitions. |
| 83–84 | Present | Itemized extra-hours request creation `advisingStudentService.js:1283`; Coordinator list and itemized details in `coordinatorExtraHoursService.js:12`, with UI `CoordinatorExtraHoursRequestsPage.jsx`. |
| 85 | Missing | The Coordinator list only filters requesting Advisor, decision status, settlement option and settlement status (`coordinatorExtraHoursService.js:12`). No student-ID/search predicate or frontend search input was found. This is distinct from the financial-record search under99. |
| 86–90 | Present | Coordinator request filters/decisions `coordinatorExtraHoursService.js:12`, `:165`; student approved-request details and high-level settlement intent in `extraHoursSettlementChoiceService.js:57`, `:73`; wallet `walletService.js:36`. Req90 deliberately leaves settlement at `AWAITING_PAYMENT_CHOICE`; it does not implement actual payment or installment confirmation. |
| 91–94 | Missing | No wallet/gateway charge, deferred-charge confirmation, gateway retry, or receipt/confirmation download action was found. The current student settlement page selects intent only. Existing payment/deferred records can be read, but that does not establish these creation/confirmation workflows. |
| 95 | Partial | Approved requests awaiting choice show a decision note/status, and payment history shows settlement statuses. There is no student view of all Pending/Rejected/Withdrawn/settled extra-hours requests and their complete decision history. |
| 96 | Missing | No student/Advisor extra-hours withdrawal route or service action was found. |
| 97–102 | Present | Payment history `paymentHistoryService.js:16`, `/me/payment-history`; financial list/search/filter/detail `financialRecordService.js:97`, `:125`; refund/cancel-deferred `financialAdjustmentService.js:45`, routes `financialRecordRoutes.js:7`; UI `PaymentHistoryPage.jsx`, `FinancialRecordsPage.jsx`. Added by `2333324` and merge `e302371`. Underlying records may come from seeds/external work because 91–94 creation flows are absent. |
| 103–115 | Missing | `GraduationPlan` and `ExitExamRequest` schemas exist, and accepted plans are read internally only to determine near-term graduation for extra-hours eligibility (`advisingStudentService.js:1201`). No graduation-plan CRUD/submission/decision/student-view routes or exit-exam request/decision/student-view routes/UI were found. This includes requested 114 and115. |
| 116 | Missing | `CalendarConnection` schema exists, but no calendar OAuth/synchronization route/service/UI. |
| 117–121 | Missing | Existing notification reader/read-marker and membership/OTP emails do not generate the specified workflow notifications, consecutive-probation warning, Advisor assignment/request notifications, Coordinator pending-work notifications, or deadline reminder jobs. No production `Notification.create`/`new Notification` workflow-event calls or ScheduleActivity integrations were found. |
| 122 | Partial | Student/advising directories already expose derived workflow status, blocking step, filters and counts. A pending-work dashboard grouped by student type, request type and Advisor was not found. Administrator home is course-offering/date overview, not that dashboard. |
| 123–127 | Missing | `ScheduleActivity` schema exists without processing/reopening event creation or history list/filter/search/export routes/UI. Financial records have list/filter/detail, but no filtered financial export action. |
| 128 | Present | Existing course CSV import route `server/src/routes/courseRoutes.js:32`, parser/import service `server/src/services/courseImportService.js`, UI `CourseImportModal.jsx`. Existing Sprint 1 implementation. |

## Reviewed fixes of the earlier 62/69/70/71 work

| Commit | Reviewed production changes | Preservation implication |
|---|---|---|
| `cc3b848` — 21 Oct, fix62 | Keyed student-detail lifecycle, immediate mutation refs, safe nested/primitive preference rendering and wrapping, conflict reconciliation, mismatch checks between saved draft and post-save refreshed student/term/schedule; forms mutually disabled during competing mutations. | Do not undo the fallback 201 success after a committed save, the current-student identity guards, duplicate-event refs, or separate refresh handling. Expanded tests are already tracked; user instruction to remove temporary tests does not authorize deleting these existing suites. |
| `f007d93` — 22 Oct, fix69 | Coordinator conflict refresh; mandatory additions and removal approvals share a Student `__v` write inside transactions, including when a course was not yet in a draft. Extra-funded additions lock their request's `__v` against reversals. | Preserve these serialization writes and schedule-version conditions. A read-only credit summary must not add writes or bypass these guards. |
| `f949b93` — 22 Oct, fix70 | Term dropdown increments retry when re-entering a term, forcing a fresh eligibility read; passing-grade lookup changed to `Object.hasOwn` so inherited object keys cannot masquerade as grades. | Keep stale-response protections and refreshed term selection; reuse current grading helpers rather than an old copy. |
| `8b2b4c7` — 23 Oct, fix71 | Immediate shared add/remove mutation ref held through details refresh; non-mandatory version overflow guard; GPA attempt validation also uses own grade keys. | Preserve atomic draft-version updates and the ref-based rapid-activation guard. |
| `84848b4` — 24 Oct, UI redesign | Workspace shell/navigation, disclosures, table/filter presentation and route/error/accessibility controls across many pages. Student information is now a disclosure; route/navigation behavior differs from old screenshots. | Mount req73 beside the actual selected-term course builder, not solely inside a collapsed/current-term profile summary. Old UI-test selectors/layout assumptions need inspection before reuse; this is not by itself evidence of a functional regression. |

## Requirement 73 integration notes and risks

1. Reuse `calculateCreditHourAllowance` / `normalAllowanceForSemester` (`advisingStudentService.js:1147`) for semester/probation rules. Standard values are 34 (3–4), 30 (5–6), 28 (7), 24 (8+), with probation rounded up after the 25% reduction. Semesters1–2 have no advising-course allowance.
2. `getAdvisingSummary` uses the current active term. The builder has a separate selected-term dropdown; a73 summary must be calculated from that selected term's context (`getEligibleAdvisingCourses`, `:1065`), not from a stale profile summary.
3. `getExtraHoursEligibility.maximumCreditHours` is a future request ceiling, not a currently activated allowance. A Coordinator-approved but unpaid request remains `AWAITING_PAYMENT_CHOICE` and must not inflate available hours.
4. Existing activation helper `activatedExtraHoursByCourse` (`:1451`) recognizes usable itemized approvals with `PAID` or confirmed `DEFERRED_TO_NEXT_INSTALLMENT`; excludes pending/unpaid, withdrawals and reversals. Its exported return contract includes `requestId`, and `financialAdjustmentService.js:9` relies on it to preserve replacement grants. Do not alter that contract casually.
5. Refund/cancellation updates request settlement and schedule version/entries transactionally (`financialAdjustmentService.js:45`). Remaining/extra values must reflect revoked approvals and avoid double-counting overlapping or duplicate course grants.
6. Bachelor project state is separate from course entries (`Schedule.js:23`). `draftCourseAllowance` (`advisingStudentService.js:1182`) consumes the whole standard allowance only when the project is taken in the selected term. A planned other-season project must not consume this term. Companion-course extra-hour rules differ from the ordinary +3 ceiling.
7. Selected course hours should follow validated course entries and avoid trusting a stale stored `registeredCreditHours` or silently omitting orphaned selected-course references. Existing add/remove paths already validate these relationships and use versioned writes.
8. A73 is read-only: no schedule, approval, payment, student-version, capacity, or academic-history updates should be introduced.
9. Future80 can reuse existing student visibility for internal enum `READY_FOR_STUDENT_REVIEW`, but needs its own validated transition. Generic slot assignment76–78, missing-draft validation79, and request submission40 are currently absent dependencies; their absence must not be hidden by enums or seeded ready schedules.

## Workbook/source caveats

The source workbook includes stale/coerced dependency cells (for example B14 contains46338), and a curriculum formula cache reported as0 despite nonzero component hours. These are source-data caveats, not instructions to alter business rules or overwrite the workbook. Use actual numbered action text and verified code relationships. The EvalDB sheet provides fixture guidance; it is not authorization to seed/reset a shared database.

## Remaining verification

This review has not run the old suites, browser journeys, live email, or real MongoDB persistence/concurrency checks. Present status means source implementation evidence only. The parent requirement73 task should report its actual validation independently and clean up only its own temporary test artifacts before the commit handoff.
