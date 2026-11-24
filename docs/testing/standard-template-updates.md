# Requirements 29–30: editing assigned standard templates

Implemented behavior: a coordinator can edit an assigned template's major, semester, study group, courses, component groups, and title. The form asks **Update schedules / Cancel**. Assigned students retain their academic major and semester. New assignments and reassignments still require a matching cohort. Assigned templates must remain published in the same academic term; moving terms or unpublishing remains outside this change.

## Investigation and reuse

Traced the template form and coordinator student assignment UI through their API clients, role-protected routes, Joi middleware, controllers, standard schedule service, template validator, and Mongoose models. Inspected timetable/course-detail/download builders, calendar download-data reuse, seat counts, swap eligibility/completion/history, notifications, and schedule activity history. Read docs/UI_UX_GUIDELINES.md. Working tree was clean before editing. Existing template-form tests passed before implementation.

## Changed files

| File | Purpose |
| --- | --- |
| client/src/pages/StandardScheduleFormPage.jsx | Unlock cohort/group inputs; add impact confirmation, keyboard focus handling, and confirmation-required API recovery. Retain term/publication locks. |
| client/src/pages/coordinator.css | Responsive dialog using existing design tokens and button classes. |
| server/src/routes/standardScheduleRoutes.js | Connect update-specific Joi middleware. |
| server/src/validators/standardScheduleApiValidator.js | Strict optional confirmation boolean, accepted only for updates. |
| server/src/validators/standardScheduleValidator.js | Use the update transaction for reference, offering, and duplicate reads. |
| server/src/controllers/standardScheduleController.js | Return the actual assigned count when confirmation is missing. |
| server/src/services/standardScheduleService.js | Atomically update template, all linked schedules, current-term study groups, capacities, audit entries and stale swap states. Notify after commit. Serialize assignment with template edits. |
| server/src/services/scheduleService.js | Resolve groups from the assigned template; keep swaps working for existing mismatched students; prevent invalidated swaps from reviving; validate destination snapshots and preserve snapshot group majors. |
| server/src/services/scheduleActivityService.js | Reuse existing audit recorder with an optional transaction session. |
| server/src/models/WholeScheduleSwapRequest.js | Optional invalidatedAt prevents deadline extensions from reviving invalidated requests. Optional snapshot groupMajor preserves historical group lookup. |
| server/scripts/tests/testStandardTemplateUpdates.js | Real API/Joi/Mongoose/transaction tests against disposable local MongoDB. |
| client/testSuiteTemplateUpdateUi.mjs | Real routed UI/API checks in Edge, including confirmation, keyboard behavior, error recovery and persistence. |
| docs/testing/standard-template-updates.md | Implementation decisions, verification matrix and limitations. |

## Validation and database integrity

Coordinator authorization remains required. Joi validates IDs, body fields, enums, bounds, nested course entries and a strict boolean confirmation; unknown fields are rejected. Existing business validation still checks references, offering publication and term, eligible cohort, component relationships, clashes and duplicate templates. A published template must contain courses.

Only linked processed STANDARD schedules belonging to NORMAL students, without bachelor projects, are propagated. Mongoose document save validation runs for templates, schedules, students, seat-count updates, audit entries and swaps. All writes in the update commit together or roll back together. Capacity is recalculated from actual schedules, including advising reservations. Group lookup for standard schedules uses their template's major; advising schedules retain their student's major. Academic profiles are not transferred or promoted. Historical-term edits do not overwrite the current profile study group.

New assignments/reassignments still enforce active enrollment, matching major/semester, current term and published templates. A template revision write prevents an assignment from committing a stale template selection during an edit.

No shared/remote database was queried or modified. Tests used the existing in-memory replica-set helper and its disposable `bachelor_student_details` database. Test documents and references were read back and verified; the replica set was stopped after each run. No production seed or migration is required. New optional swap fields are populated for relevant records during edits; existing documents remain readable.

## Requirement-to-test matrix

| Acceptance criterion | Scenario | Expected result | Actual result / status |
| --- | --- | --- | --- |
| Coordinator-only updates | No token, admin and student requests | 401/403, no update | Matched — PASS |
| Request validation | Bad ID, semester, confirmation type, unknown fields and nested IDs | 400 | Matched — PASS |
| Explicit impact confirmation | Edit assigned template without boolean confirmation | 409 plus assigned count, no writes | Matched — PASS |
| Propagate cohort changes | Two students assigned, CS/5 template changed to DMET/7 | Both schedules updated, profiles unchanged, versions/audit/notifications recorded | Persisted as expected — PASS |
| Accurate timetable and download | Read student schedule/course details/download data after mismatch | DMET slots rather than CS slots | Matched — PASS |
| Stale swap safety/history | Edit template referenced by swap, read history before deadline | Permanently expired; original snapshot major retained | Matched — PASS |
| Preserve Req 30 matching | Assign CS/5 student to DMET/7 template | Reject mismatch | 400 — PASS |
| Atomic capacity enforcement | Move two assigned students to a one-seat group | Roll back template, schedules, counts, profiles and history | Verified — PASS |
| Group propagation | Change assigned study group | Update seats, course group and profile studyGroup; preserve academic cohort and advising schedules | Verified — PASS |
| Term/publication safety | Move assigned template to another term or draft | Reject | 409 — PASS |
| Reference integrity | Select nonexistent offering | Reject | 404 — PASS |
| Swap regression | Existing mismatched student requests and completes a swap with a matching course set | Correct schedules exchanged; profile major unchanged | Verified — PASS |
| Unassigned template regression | Edit unused draft; attempt duplicate identity | Edit succeeds; duplicate rejected | 200/409 — PASS |
| Course changes | Add clashing course, then valid course, then remove it | Clash rejected; credit total recalculated; removed seats released | Verified — PASS |
| Concurrent assignment/edit | Assignment races with template update | Successful linked schedules match final template; stale assignment may return 409 | Verified — PASS |
| UI confirmation/accessibility | Desktop/mobile warning, Cancel, Escape, keyboard cycling and focus restoration | Clear message, safe cancellation, retained form values, usable keyboard behavior | Edge 1440px and 390px — PASS |
| UI submission/error recovery | Full group rejection followed by valid confirmed save and reload | Show server error, retain values, persist successful edit | Verified — PASS |
| Existing bachelor workflows | Existing integration suite | No regression | 25 checks — PASS |
| Existing template form logic | Existing unit script | Eligibility/payload/component/clash checks pass | PASS |
| Existing swap workspace UI | Existing browser script | Workspace selection/submission/error flows remain usable | PASS at 1440/1024/768/390/320px |
| Existing swap request UI | Existing browser script | No modal overflow | FAIL at 320px: 263px container vs 266px content; reproduced with pre-change frontend files |
| Production build | Vite build | Successful build | PASS, existing large-bundle warning |
| Changed component lint | ESLint on StandardScheduleFormPage.jsx | No findings | PASS |
| Whole-client lint | Existing lint command | No errors | FAIL: unchanged CalendarConnectionPanel.jsx:33; two warnings in EligibleAdvisingCourses.jsx |

Commands (from the appropriate client/server directory):

```powershell
# Server integration and routed browser checks
$env:TEMPLATE_UI_TEST='1'
node scripts/tests/testStandardTemplateUpdates.js
# 13 integration scenarios plus real API browser walkthrough
node scripts/tests/testBachelorStudentDetails.js
# 25 checks

# Client
node testSuiteStandardScheduleTemplate.mjs
node testSuiteSwapRequests.mjs
node testSuiteSwapWorkspace.mjs
npm.cmd run build
npm.cmd run lint
node node_modules/eslint/bin/eslint.js src/pages/StandardScheduleFormPage.jsx

# Repository
 git diff --check
```

PowerShell blocked npm.ps1, so build/lint were run successfully through npm.cmd. Initial test-development failures (invalid test room names and an exact label selector) were corrected to match existing schema and DOM. Browser verification exposed a focus-cycle issue, which was fixed and retested. The unchanged swap-request overflow was reproduced by loading HEAD versions of both modified frontend source files in a temporary Vite test; it is not caused by the template dialog. Calling testSuiteCalendarConnection.mjs alone only loads its exported helper and does not execute its calendar tests; it is not counted as passing calendar coverage.

## UI/UX checks

Reused existing page layout, buttons, feedback, form validation, and design tokens. The assigned-template notice now explains what will happen instead of claiming cohort fields are locked. The confirmation uses the agreed mismatch wording when the cohort changes. Cancel/Escape preserves input; focus returns to the triggering action; Tab remains in the dialog. Error recovery and mobile dialog bounds were browser-tested. Screenshots: `.cache/template-updates/confirmation-desktop.png` and `.cache/template-updates/confirmation-mobile.png`.

Applicable functional, feedback, control/cancellation, consistency, keyboard, responsive-dialog and recovery checks passed. No new dependencies. Screen-reader/user studies and exhaustive color-contrast auditing were not performed; no claim of empirical usability validation.

## Remaining limits

- Full client lint and the 320px swap-request overflow remain failing in unchanged code.
- Academic-term movement and unpublishing assigned templates remain intentionally blocked.
- Calendar synchronization consumes the verified processed schedule data, but external Google OAuth/sync and actual email delivery were not exercised. In-app notification persistence was verified.
- Large-cohort performance/load testing and exhaustive concurrent-operation stress testing were not performed.
- Production/shared database behavior was not tested or modified.
