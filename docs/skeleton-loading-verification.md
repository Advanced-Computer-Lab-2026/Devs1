# Skeleton loading implementation and verification

Date: 25 November 2026 (Africa/Cairo).

## Requirement

Initial content loads display all three elements together: layout-matched skeleton placeholders, the existing spinning circle, and a descriptive loading message. Existing data remains visible during refreshes where it was previously retained; key directory tables now retain their rows during refresh too. Actions and dependent controls continue using their inline spinner and text. Loading stops on success and failure. Reduced-motion preferences disable both animations while preserving visible feedback.

## Investigation and design

Reviewed UI_UX_GUIDELINES.md, existing role-specific page shells, native tables, profile sections, dashboard metrics, timetable constants, request handlers and existing browser tests. Reused existing LoadingIndicator, profile classes, table headers, timetable component and installed React/CSS tooling. No new dependencies.

References and visual examples reviewed:

- [IBM Carbon loading patterns](https://www.carbondesignsystem.com/building-blocks/core/patterns/loading): content-shaped skeletons; preserve actual page/dialog shells; use inline indicators for actions.
- [Carbon data table examples](https://v10.carbondesignsystem.com/components/data-table/usage/): table skeleton and expandable-content loading examples.
- [Material UI skeleton examples](https://mui.com/material-ui/react-skeleton/): text and rectangular shapes, dimensions matching content, and motion options. No Material UI dependency was added.

The user's explicit instruction to retain the circle and text alongside skeletons takes precedence over a skeleton-only pattern.

## Implementation

- Shared content variants cover table columns/rows, catalogue cards, notifications, detail fields, forms, receipts, wallet balance/history, charts and timetable cells.
- Native SkeletonRows fill existing staff table bodies instead of introducing nested tables.
- Student profile uses the same account/student grids; staff profiles only preview their account fields. Dialog close remains usable.
- The timetable skeleton reuses actual weekdays, slot labels and time constants, with non-interactive decorative blocks.
- Loading text uses a status announcement; decorative placeholders are hidden from assistive technology. Text and spinner appear before the skeleton so they remain visible on phones.
- API URLs, payloads, response mappings, calculations, formatting, filter rules, pagination algorithms, validation and permissions were not changed.
- A nullable schedule-activity list discovered in regression testing was guarded before rendering loading feedback. Visual testing also caught and corrected a skeleton table-column styling conflict.

## Files

| File | Purpose |
| --- | --- |
| client/src/components/ContentSkeleton.jsx | Shared content shapes, native skeleton rows, existing spinner/message composition and refresh behavior. |
| client/src/components/contentSkeleton.css | Restrained pulse, spacing, contained table scrolling and reduced-motion styles. |
| client/testLoadingStates.mjs | Verify skeleton + spinner + message together, failure cleanup, actual columns, profile fields, timetable structure, mobile containment and reduced-motion/empty-success behavior; capture screenshots. |
| docs/UI_UX_GUIDELINES.md | Record the requested combined loading pattern. |
| client/src/pages/AcademicHistoryPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/AcademicTermsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/AdvisingStudentDetailPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/AdvisingStudentHomePage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/AdvisingStudentsPage.jsx | Fill native table columns with skeleton rows and retain spinner/text. |
| client/src/pages/AdvisingSummary.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/AdvisorGraduationPlansPage.jsx | Fill native table columns with skeleton rows and retain spinner/text. |
| client/src/pages/AdvisorHomePage.jsx | Match initial metric/chart placeholders to the dashboard; preserve error states. |
| client/src/pages/BachelorCataloguePage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/BachelorOfferingsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CoordinatorExtraHoursRequestDetails.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CoordinatorExtraHoursRequestsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CoordinatorGraduationPlansPage.jsx | Fill native table columns with skeleton rows and retain spinner/text. |
| client/src/pages/CoordinatorHomePage.jsx | Match initial metric/chart placeholders to the dashboard; preserve error states. |
| client/src/pages/CoordinatorMandatoryRemovalRequestsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CoordinatorStudentsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CourseCataloguePage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CourseDetailsPanel.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CourseOfferingDetailPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CourseOfferingFormPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/CourseOfferingListPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/DashboardNotifications.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/EligibleAdvisingCourses.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/EligibleSwapGroupsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/ExtraHoursReceiptPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/ExtraHoursRequestDirectory.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/ExtraHoursRequestHistory.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/FinancialRecordsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/GraduationPlanBuilderPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/MandatoryRemovalRequestDetails.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/MySlotChangeRequestsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/NotificationsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/PaymentHistoryPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/PendingWorkDashboardPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/ProfilePage.jsx | Preview the existing profile grids using authenticated role information. |
| client/src/pages/ScheduleActivityHistoryPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/ScheduleHistoryPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/SchedulePage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/SchedulingPreferencesPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/SlotChangeRequestDetails.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/SlotChangeRequestsPage.jsx | Fill native table columns with skeleton rows and retain spinner/text. |
| client/src/pages/SlotComparison.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/StandardScheduleFormPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/StandardScheduleListPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/StandardStudentHomePage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/StudentExitExamRequestsPanel.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/StudentGraduationPlansPanel.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/StudentScheduleHistory.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/StudentWeeklyTimetable.jsx | Add an optional decorative loading mode; preserve default timetable behavior. |
| client/src/pages/SubmittedGraduationPlanDetails.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/SwapRequestsPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/TranscriptByYear.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |
| client/src/pages/WalletPage.jsx | Use an appropriate content skeleton in the existing loading branch; keep loaded rendering and actions. |

## Requirement-to-test matrix

All Node commands below run from client. Browser data is intercepted by isolated fixtures; no live database or Google authorization was used.

| Criterion | Command / scenario | Expected and actual outcome | Status |
| --- | --- | --- | --- |
| Combined initial feedback and failure cleanup | node testLoadingStates.mjs | 50 role/route/viewport combinations display skeleton + animated circle + status text, then stop on a failed response; no runtime errors | Pass |
| Correct layout and mobile accessibility | Same test | Correct offering columns, student profile field count, five timetable rows, usable close action, contained 390px layouts; reduced motion stops animations and successful empty response clears feedback | Pass |
| Populated tables and paging unchanged | node testDirectoryPagination.mjs | Six directories, 10/25/50 rows, page boundaries, filter reset, shrinking-result clamp and mobile/admin layouts | Pass |
| Form data and validation unchanged | node testCourseOfferingSaveValidation.mjs | Create/edit validation, populated form values, disabled/enabled save behavior and successful payloads | Pass |
| Academic plans/exams unchanged | node testSuiteAcademicPlans.mjs | Course details, credit precision, notes, independent paging, loading/error/empty states and responsive layout | Pass |
| Student home unchanged after load | node testSuiteAdvisingStudentHome.mjs | Populated, empty and error layouts from 1440px down to 320px; navigation and profile/notification links | Pass |
| History remains visible during refresh | node testSuiteExtraHoursHistory.mjs | Seven checks including retained cards during delayed refresh, saved withdrawal, receipts, staff permissions and timeline | Pass |
| Extra-hours directory actions unchanged | node testSuiteExtraHoursRequestDirectory.mjs | Row details, paging, payment/deferral, retries, receipts, empty/error fallback and mobile dialogs | Pass |
| Slot-change data/actions unchanged | node testSuiteSlotChangeRequests.mjs | Sixteen checks for filters, details, comparison, submitted payloads, conflicts and permissions | Pass on isolated rerun |
| Pending-work data unchanged | node testSuitePendingWork.mjs | Counts, groupings, refresh, retry, access restrictions and phone layout | Pass |
| Compile and lint | npm run build; npm run lint | Build succeeds; lint has no errors and two existing hook warnings in EligibleAdvisingCourses; existing large-chunk build warning remains | Pass |
| Patch formatting | git diff --check | No whitespace errors | Pass |

An initial parallel run timed out while the browser modules were cold; the offering and academic-plan tests passed when rerun. The slot-change filter test once observed a missing status query parameter under concurrent runs, then passed all 16 checks on isolated rerun without changing filter code or assertions. This timing sensitivity remains a test limitation.

## Visual verification

Screenshots use test fixtures and were inspected for table column sizing, profile field spacing and dialog containment, dashboard metric placement and timetable structure. Mobile cases also check document overflow. No before screenshots were captured for this task.

- [Course offerings](screenshots/skeletons/administrator--admin-course-offerings-advising-1440.png)
- [Student profile](screenshots/skeletons/student--my-profile-advising-1440.png)
- [Mobile profile](screenshots/skeletons/student--my-profile-advising-390.png)
- [Timetable](screenshots/skeletons/student--my-schedule-advising-1440.png)
- [Advisor dashboard](screenshots/skeletons/advisor--home-advising-1440.png)

## Validation, database and limitations

Backend, Joi, Mongoose, seeds, migrations and database persistence changes: not applicable. No database was queried or modified. Existing business and role restrictions are preserved.

Verification covers representative populated/empty/error/refresh workflows and 50 initial loading combinations, not every possible record and interaction. Live OAuth, backend-harness financial tests and real assistive-technology/user testing were not performed. The previously documented Advisor Home test's obsolete panel-link selector remains outside this task.

Non-content operations (button actions, calendar authorization/sync/disconnect, payment checkout and dependent controls) intentionally retain their spinner/message without a skeleton shell. Layout placeholders represent content structure, not a promised number of records or future data values.
