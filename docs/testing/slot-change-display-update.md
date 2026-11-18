# Request details and AM/PM display — 2026-11-18

## Requirement

- Identify who approved or rejected a slot-change request, including the person's name and Advisor/Coordinator role.
- Label existing withdrawal information. Per the user's clarification, do not add a withdrawal reason or reason-entry section.
- Display clock times and timestamps in 12-hour AM/PM form across the application, including time entry and exported documents.

## Investigation and implementation

Read `docs/UI_UX_GUIDELINES.md`. Inspected the request routes, controller, Joi validators, Mongoose request schema, service population/response mapping, student history and staff detail dialog. Inspected display sites, time selectors, timestamp formatters, PDFs and calendar event generation.

Reused the existing `decidedBy` User reference and existing decision writes. Student history and staff list responses now include a limited `{ fullName, role }` object. Existing staff request details retain their responder information. No client-supplied identity is accepted. Approval/rejection response headings make the outcome explicit, even when no response note was supplied. Legacy decisions without an available responder show a fallback instead of crashing.

Student history and staff details now show **Withdrawal details**, containing existing withdrawal attribution/time. No reason field, input, schema change or migration was added.

Clock rendering uses a shared frontend helper; backend display strings use an equivalent helper. All stored/API clock values remain `HH:mm`; timestamps retain existing timezone semantics. Sorting, timetable comparisons, capacity checks, calendar start/end ISO values and request payloads retain their existing formats. Existing timestamp formatters explicitly request a 12-hour clock. Native time/datetime controls were replaced with accessible hour/minute/AM-PM selects and a date input so a device's 24-hour locale cannot override the requested display. Existing offering time selects retain their raw values and receive formatted labels.

## Changed files

Paths below are relative to `client/src/pages` unless otherwise stated. Files already modified by the preceding validation task were preserved.

| Files | Purpose |
| --- | --- |
| `server/src/services/slotChangeService.js` | Populate and return responder name/role; retain earlier stale-submission fix. |
| `MySlotChangeRequestsPage.jsx`, `SlotChangeRequestDetails.jsx` | Explicit approval/rejection response and withdrawal headings; identity and formatted times. |
| `client/src/utils/timeFormat.js`, `server/src/utils/timeFormat.js` | Display-only clock formatting; frontend timestamp formatting with invalid-value handling. |
| `client/src/components/TimeInput.jsx`, `client/src/components/DateTimeInput.jsx`, `client/src/components/timeInput.css` | Reusable AM/PM inputs, date/time composition and compact responsive styling. |
| `AcademicTermsPage.jsx`, `SchedulingPreferencesPage.jsx` | AM/PM time-entry controls and readable preset/deadline labels. |
| `AdvisingStudentDetailPage.jsx` | Format time-range preferences in staff views. |
| `BachelorOfferingChoices.jsx`, `BachelorOfferingsPage.jsx`, `CourseDetailsModal.jsx`, `CourseOfferingDetailPage.jsx`, `CourseOfferingListPage.jsx`, `CourseOfferingFormPage.jsx`, `EligibleAdvisingCourses.jsx`, `EligibleSwapGroupsPage.jsx` | Format meeting displays, offering select labels and conflict explanations. |
| `SchedulePage.jsx`, `StudentWeeklyTimetable.jsx`, `SwapRequestsPage.jsx`, `SlotChangeRequestForm.jsx`, `SlotChangeDecisionForm.jsx`, `SlotChangeRequestsPage.jsx`, `SlotComparison.jsx`, `standardScheduleTemplateFormLogic.js` | Format schedule, swap, request and comparison times, including all weekly meetings; preserve raw values used for calculations/requests. |
| `AdvisingScheduleProcessingPanel.jsx`, `CalendarConnectionPanel.jsx`, `CoordinatorExtraHoursRequestDetails.jsx`, `CoordinatorMandatoryRemovalRequestsPage.jsx`, `CoordinatorStudentsPage.jsx`, `ExtraHoursReceiptPage.jsx`, `FinancialRecordsPage.jsx`, `MandatoryRemovalRequestDetails.jsx`, `NotificationsPage.jsx`, `PendingWorkDashboardPage.jsx`, `ScheduleActivityHistoryPage.jsx`, `ScheduleHistoryTable.jsx`, `advisingFormat.js` | Explicit 12-hour timestamp formatting. |
| `auth/AuthPages.jsx` | AM/PM labels in the static schedule illustration. |
| `server/src/services/calendarEvents.js`, `server/src/services/courseOfferingService.js`, `server/src/validators/standardScheduleValidator.js` | Format calendar descriptions and user-facing conflict text without changing calendar event times or validation rules. |
| `server/src/services/deadlineService.js`, `server/src/services/advisingDeadlineReminderService.js`, `server/src/services/schedulePdfService.js`, `server/src/services/transcriptPdfService.js`, `server/src/services/extraHoursReceiptPdfService.js` | AM/PM deadlines, reminders, PDF meetings and generation/payment timestamps. |
| `client/testSuiteTimeFormat.mjs`, `client/testSuiteTimeInputs.mjs`, `client/test-fixtures/timeInputHarness.jsx`, `server/scripts/tests/testTimePresentation.js` | Clock boundaries, timestamps, actual time-control interactions, PDF rendering and calendar scheduling compatibility. |
| `client/testSuiteAcademicTerms.mjs`, `client/testSuiteSlotChangeRequests.mjs`, `client/testSuiteSlotChangeLiveIntegration.mjs`, `server/scripts/tests/testSuiteSlotChangeHistoryIntegration.js` | Update display expectations; verify persisted AM/PM entries, named responses, withdrawal labels and legacy fallback. |
| `docs/testing/slot-change-display-update.md` | This report. |

## Validation and database

No incoming request fields, Joi rules, Mongoose schemas or permissions changed. The change exposes the existing responder reference through authorized history/list paths. The student ownership filter and active Advisor assignment checks remain in place. Actual database tests verify role restrictions, cross-student isolation, response persistence after reconnecting and legacy missing-responder behavior.

Database verification used disposable local MongoDB replica sets (`slot_change_suite` and a uniquely named `devs1_week1_test_*` database for academic-term browser tests). Existing fixtures create valid users, assignments, terms, courses, offerings, requests and schedules. Replica sets are stopped by test cleanup. No production/shared database writes or migration were performed.

## Requirement-to-test matrix

| Acceptance criterion | Test scenario / expected result | Actual result |
| --- | --- | --- |
| Identify approvals and rejections | Persist decisions by an Advisor and Coordinator; history returns correct names/roles after reconnecting | Pass |
| Legacy responder data | Decision without `decidedBy` retains its response/replacement and returns null identity | Pass |
| Show identity in UI | Live browser displays `Assigned Advisor (Advisor)` and `Main Coordinator (Coordinator)` under correct response headings | Pass |
| Label withdrawal information | Withdraw and reload; show Withdrawal details; no withdrawal-reason entry field | Pass |
| AM/PM clock boundaries | Midnight, noon, morning, afternoon, last minute of day, malformed/missing input | Pass: 15 cases against both helpers |
| AM/PM timestamps | Midnight/noon, Cairo timezone and invalid dates | Pass |
| Locale-independent entry | Browser locale en-GB; change AM/PM, arbitrary minutes and noon/midnight; emitted values remain 24-hour | Pass |
| Date/time composition | Choose PM before selecting date; combine values and clear optional date | Pass |
| Persist entered deadlines | Create/edit academic term through browser; stored 9 AM and 5 PM values equal intended timestamps | Pass |
| Preserve API payloads | Slot request UI shows AM/PM but posts unchanged HH:mm snapshot | Pass |
| PDF/calendar compatibility | Render real schedule/payment PDFs with AM/PM; calendar descriptions formatted while event start/end stay ISO | Pass |
| Capacity and state regressions | Approval, rejection, final-seat race, withdrawal race and processing integration | Pass |
| Mobile/accessibility subset | History, dialogs and explicit time controls at 375px; semantic labels, disabled controls and existing focus/error paths | Pass for tested cases |

## Commands and actual results

From `client`:

- `node testSuiteTimeFormat.mjs` — passed: 15 clock cases in both helpers, plus 5 timestamp assertions.
- `node testSuiteTimeInputs.mjs` — 4 browser checks passed.
- `node testSuiteAcademicTerms.mjs` — 6 real browser/API/database checks passed, including persisted AM/PM values.
- `node testSuiteSlotChangeLiveIntegration.mjs` — 5 real browser/API/database journey checks passed, including the new response and withdrawal assertions.
- `node testSuiteSlotChangeRequests.mjs` — 15 checks passed.
- `node testSuiteSlotComparison.mjs` — 5 checks passed.
- `node testSuiteStandardScheduleTemplate.mjs` — 3 checks passed.
- `node testSuiteCourseOfferingGroups.mjs` — 4 checks passed.
- `npm.cmd run build` — passed, with existing bundle-size warning.
- `npm.cmd run lint` — passed after fixing a test-harness export warning.

From `server`:

- `node scripts/tests/testSuiteSlotChangeHistoryIntegration.js` — 9 passed, 0 failed.
- `node scripts/tests/testSuiteReq48.js` — 38 passed, 0 failed.
- `node scripts/tests/testSuiteReq40To48Integration.js` — 11 passed, 0 failed.
- `node scripts/tests/testReq41.js` — 4 reported scenarios passed.
- `node scripts/tests/testReq42.js` — 11 reported scenarios passed.
- `node scripts/tests/testSuiteReq47.js` — 28 passed.
- `node scripts/tests/testTimePresentation.js` — 3 checks passed; real PDF rendering and calendar event generation, no database needed.

`git diff --check` passed. Browser/database commands used the temporary caches established during the prior testing task:

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $env:TEMP 'devs1-playwright'
$env:MONGOMS_DOWNLOAD_DIR = Join-Path $env:TEMP 'devs1-mongodb-binaries'
```

A legacy Req34 runner was started but stopped while connecting because it loads the configured remote database; it produced no test results and is not counted as verification. The connection did not reach its success log. Other initial browser failures were outdated 24-hour text expectations, a non-exact label selector, and an assertion for a lecture time on a tutorial-only history item; corrected those assertions and the final journeys passed.

## UI/UX verification and limitations

Reused existing request cards, response/info blocks, staff detail lists, form styling and alerts. Explicit headings support recognition and visible state (H1/H2/H6); consistent formatting and shared controls support H4 and Mandel's consistency rule. Disabled controls preserve existing editing restrictions. Optional date clearing and existing error recovery remain available.

Rendered and visually inspected final mobile history and academic-term form screenshots in the temporary directory: `devs1-slot-change-history-mobile.png` and `devs1-academic-term-edit-mobile.png`. The term test also captures `devs1-academic-term-edit-desktop.png`. No before screenshot was captured. The changed history and date/time controls fit tested mobile widths.

This was not a complete visual/accessibility audit of every page. Contrast, screen-reader behavior, all browser engines and empirical user testing remain untested. Not every page receiving timestamp formatting was exercised individually. No deployed-server or live Google synchronization test was performed. Existing saved calendar descriptions receive the new formatting on a subsequent synchronization; structured event times remain unchanged. Existing free-text notes are preserved verbatim. The production bundle-size warning remains.
