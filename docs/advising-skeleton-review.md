# Advising student skeleton review

## Requirement and scope

Match loading placeholders to the actual content on every page accessible to an advising student. Preserve the loaded data, routes and actions. Check page and table positions across desktop and narrow screens. Skeletons remain the visual loading indicator; off-screen status text supports assistive technology.

Reviewed `App.jsx`, advising home navigation, each destination's loading and populated markup, shared skeleton/timetable components, and `UI_UX_GUIDELINES.md`. No backend, validation, API contract, permission or database changes were needed. No live database was accessed or modified.

## Changes

| Files | Presentation change |
| --- | --- |
| `client/src/components/StudentDataSkeleton.jsx` (new) | Destination-specific summary tiles, preferences form, graduation season/course grid, exit-exam and slot-change cards, request history, receipt, course catalogue/details and academic-history tables. Reuses destination layout classes and breakpoints. |
| `client/src/components/ContentSkeleton.jsx`, `contentSkeleton.css` | Supports custom skeleton content, matches profile labels/fields and notification title/category/action layout, preserves text-line spacing and reduced-motion behavior. |
| `AcademicHistoryPage.jsx`, `TranscriptByYear.jsx`, `academicHistory.css` | Match selected transcript/current/remaining views, summary tiles, term headings and year selector. Keep controls mounted during loading. Stabilize columns and summary height. |
| `WalletPage.jsx`, `wallet.css` | Include four summary tiles and the transaction panel/header/table in their final locations. Stable column widths. |
| `PaymentHistoryPage.jsx`, `paymentHistory.css` | Put loading table inside the existing tab panel, retain its heading and summary tiles, stabilize columns. |
| `SchedulingPreferencesPage.jsx`, `schedulingPreferences.css` | Match summary, ranked preferences and note panels; reserve the Summary control and narrow-screen value space. |
| `StudentGraduationPlansPanel.jsx`, `StudentExitExamRequestsPanel.jsx` | Replace generic cards with their actual layouts; retain existing records during refresh. |
| `MySlotChangeRequestsPage.jsx`, `ExtraHoursRequestHistory.jsx`, `ExtraHoursReceiptPage.jsx` | Match request metadata, timeline and document fields. Keep a stable receipt page heading and disabled download control while loading; document-specific title remains in the document. |
| `CourseCataloguePage.jsx`, `CourseDetailsPanel.jsx`, `courseOfferingDirectory.css` | Match catalogue card sections and course summary/group details. Apply the same catalogue viewport/grid shell before and after loading instead of waiting for pagination to appear. |
| `SchedulePage.jsx`, `scheduleWorkspace.css` | Keep the advising timetable full width when the review-only slot-change form arrives by placing that form below it. Stack metadata tags consistently on very narrow screens. |
| `client/testAdvisingSkeletons.mjs` (new) | Delayed API fixtures compare loading/populated structure, shell positions, table headers and nested course details. Includes empty-state and checkout-indicator checks without real services. |

Unchanged skeletons reviewed: advising home timetable/registered courses/extended notifications, full notifications shell, extra-hours directory table. The checkout page's transaction confirmation remains an inline operation indicator; it is not a data-table skeleton. Normal-student swaps and staff-only editors are not advising-student features; permissions remain unchanged.

## Verification matrix

| Acceptance criterion | Scenario / expected result | Actual result |
| --- | --- | --- |
| Destination-specific structure | Wallet, payment history, preferences, four academic-history views, graduation/exam columns, slot-change requests, extra-hours directory/history/receipt, notifications, catalogue, profile and schedule | Passed delayed loading → populated comparisons at 1440, 390 and 320 px; 48 page/view comparisons. |
| Stable anchors | Shell x/y/width remain within 1 px; academic/wallet/payment/directory table header positions and widths remain within 1 px | Passed fixture comparisons. |
| Nested course details | Credit/contact-hours summary and assigned-group details replace the matching skeleton in place | Passed at all three widths. |
| Home layout | Existing timetable and notification bounds stay in place at five viewport sizes | `node testSkeletonLayout.mjs /home` passed, including advising student. |
| Normal schedule regression | Shared timetable changes preserve existing normal-student bounds | `node testSkeletonLayout.mjs /my/schedule` passed at five sizes. |
| Empty/error/accessibility | Loading ends; empty/error UI appears; no visible spinner inside skeleton; status available to assistive technology; reduced-motion respected | Nine mobile empty destinations and existing `node testLoadingStates.mjs` passed. |
| Existing interactions | Wallet/payment navbar navigation and tabs; academic-plan pagination/refresh/retry; schedule details/export controls | `node testStudentPaymentsNavigation.mjs`, `node testSuiteAcademicPlans.mjs`, `node testSuiteScheduleWorkspace.mjs` passed. |
| Static checks | ESLint, production compilation, whitespace | `npm run lint`, `npm run build`, `git diff --check` passed. Build retains the existing bundle-size warning. |

Commands run from `client` unless noted. `node testAdvisingSkeletons.mjs --screenshots` saves paired desktop images under `docs/screenshots/advising-skeletons/`. Representative preferences, graduation/exam and academic-history images were visually inspected.

## Limits

The checks use intercepted API fixtures, not live accounts. They verify layout and existing UI behavior, not payment processing or database business rules. Unknown record counts and optional content naturally affect the length of lists; placeholder counts are representative. Every possible long text, optional field combination and browser was not tested. No empirical user usability study was conducted. Existing unrelated working-tree changes were preserved.
