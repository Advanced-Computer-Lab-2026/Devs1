# Skeleton layout review — 25 November 2026

## Requirement and investigation

Use skeletons without a visible loading circle or loading sentence. Preserve the position and orientation of content as data arrives. Match the actual layout, especially the two swap-request tables, timetable, notification list and coordinator chart. Prevent placeholders from overflowing into adjacent sections or adding scrollbars inside timetable cells.

Reviewed `UI_UX_GUIDELINES.md`, shared skeleton components, their page callers, timetable flex/grid sizing, notification card styles, directory tables and pagination, and existing browser verification. Initial Git state was clean. No backend, API, authorization, Joi, Mongoose or database behavior was changed; those validation layers are not applicable to these presentation changes.

## Changes

| Files | Purpose |
| --- | --- |
| `client/src/components/ContentSkeleton.jsx`, `contentSkeleton.css` | Skeleton-only visual feedback; accessible off-screen announcements; stable timetable layout; bounded dashboard notifications; dedicated notification-feed layout; reusable course placeholders and actual directory table styles. |
| `client/src/pages/SwapRequestsPage.jsx`, `SwapRequestTable.jsx`, `swapRequests.css` | Keep both real table panels, headings, navigation and column groups mounted; replace only the rows/counts. Reserve table space on stacked/mobile layouts. |
| `StudentWeeklyTimetable.jsx`, `StandardStudentHomePage.jsx`, `AdvisingStudentHomePage.jsx`, `standardStudentHome.css` | Remove skeleton-only flex wrappers from layout calculations, prevent placeholder cell overflow, reserve the registered-course strip and schedule tags. Populated timetable cell scrolling remains available. |
| `SchedulePage.jsx` | Use the same schedule/details columns and timetable section while loading; include course and tag placeholders. |
| `CoordinatorHomePage.jsx`, `coordinatorHome.css` | Render placeholders inside the real six-series chart rather than substituting an unrelated three-bar chart; constrain the chart to its panel and retain scrolling in its existing list on small screens. |
| `NotificationsPage.jsx` | Use a skeleton matching notification-feed markers, headings, dates, messages and action area; dashboard notification placeholders remain compact. |
| `AdvisingStudentsPage.jsx`, `AdvisorGraduationPlansPage.jsx`, `AdvisorHomePage.jsx`, `CoordinatorGraduationPlansPage.jsx`, `SlotChangeRequestsPage.jsx` | Hide redundant visible loading announcements when native row/metric skeletons already provide feedback. |
| `AcademicTermsPage.jsx`, `BachelorOfferingsPage.jsx`, `CoordinatorExtraHoursRequestsPage.jsx`, `CoordinatorMandatoryRemovalRequestsPage.jsx`, `CoordinatorStudentsPage.jsx`, `CourseCataloguePage.jsx`, `CourseOfferingListPage.jsx`, `ExtraHoursRequestDirectory.jsx`, `FinancialRecordsPage.jsx`, `ScheduleActivityHistoryPage.jsx`, `StandardScheduleListPage.jsx`, `advisorAdvisingStudents.css` | Reuse real directory table/wrapper classes for placeholders. Fix directory column layout so incoming values do not redistribute column widths. |
| `client/testSkeletonLayout.mjs` | Delayed-success fixtures and measured loading-to-loaded geometry, containment and header checks. |
| `client/testLoadingStates.mjs`, `testUnifiedScheduleHistory.mjs` | Update expectations to skeleton-only feedback. |
| `docs/UI_UX_GUIDELINES.md` | Record the user's updated loading rule, overriding the previous requirement for all three indicators. |
| `docs/screenshots/skeletons/`, `docs/screenshots/skeleton-review/` | Updated loading screenshots and the swap loading/loaded comparison. |

## Requirement-to-test matrix

| Acceptance criterion | Scenario / expected result | Actual result |
| --- | --- | --- |
| Skeletons work across existing routes | 50 role/route/viewport cases; placeholders render, shared skeletons have no visible spinner, animation stops after failure, no runtime errors or horizontal page overflow | Pass: `node testLoadingStates.mjs` |
| Reduced motion and successful empty response | Mobile notifications: no animation under reduced motion; successful empty response removes placeholders | Pass: included in loading-state suite |
| Stable timetable bounds | Normal/advising home and normal student's full schedule, five viewport sizes; x/y/width/height differ by no more than 1 CSS pixel after delayed populated response | Pass: 15 scenarios in `node testSkeletonLayout.mjs` |
| Swap loading matches the real view | Both panels remain mounted with real table headings/columns; three loaded requests; container and every header retain their geometry | Pass: five viewport sizes; `node testSkeletonLayout.mjs /schedule/swap-requests` |
| Coordinator chart stays in its section | Delayed six-series chart; bounds stay stable before/after data; existing list scroll reveals chart where needed | Pass: five viewport sizes in layout suite |
| Directory headers stay in place | Course offerings: table header bounds and individual column header positions/sizes stay stable | Pass: five viewport sizes; `node testSkeletonLayout.mjs /admin/course-offerings` |
| Notification list stays aligned | Feed x/y/width remain stable after delayed response; its height can follow the actual number and length of notifications | Pass: five viewport sizes; `node testSkeletonLayout.mjs /notifications` |
| No per-cell skeleton overflow | Timetable placeholders fit within cells at tested sizes | Pass: checked in layout suite |
| Existing home representation/navigation remains functional | Populated, empty and failed responses at six viewports; navigation menus, keyboard dismissal, profile and notifications destinations | Pass: `node testSuiteAdvisingStudentHome.mjs` |
| Build and static checks | Production build, lint and whitespace checks | Pass: `npm run build`, `npm run lint`, `git diff --check`. Two existing hook warnings in `EligibleAdvisingCourses.jsx`; existing bundle-size warning. |

Layout viewport sizes: 1440×768, 1280×600, 768×600, 390×844 and 320×568. Geometry comparisons use controlled delayed API responses; no shared database was read or written and no emails were sent. Screenshots of swap loading and loaded states were visually inspected, alongside student/coordinator home loading screenshots.

## Scope and limitations

The 50-route audit verifies loading/failure behavior, not every possible populated record on every page. Precise populated geometry checks cover the seven views listed above (35 viewport scenarios). Variable-length text, unknown record counts and conditional business-rule panels can legitimately change content height; no claim is made that every database state has identical dimensions. No full live-backend end-to-end or human usability study was performed. The updated unified-history loading assertions were not separately executed through its backend test harness. Inline spinners remain for actions and dependent controls that do not use skeletons.

Applicable UI checks: consistent shared styles and feedback, skeletons hidden from assistive technology with accessible busy/status semantics, reduced-motion support, stable navigation and headings, responsive containment, error/empty recovery and meaningful data rendering were checked as above. Backend/database checklist items are not applicable.
