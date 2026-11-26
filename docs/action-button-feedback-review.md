# Text action button feedback review

Requested: pending labels for text actions; 2px hover lift and a slightly darker teal; preserve navigation and icon controls.

Inspected and reused existing button classes, async pending flags, confirmation dialogs, and API handlers. Shared opt-in styling in client/src/actionButtons.css is imported by App.jsx. Action buttons across the pages listed below opt into this style. Missing pending labels were added to course/term deletion, publication, advisor membership, exit-exam decisions, extra-hours decisions, wallet payment, schedule updates and CSV import/copy. Deletion dialogs remain open and disabled during their existing request so the pending label is visible. Instant local actions do not simulate a loading delay.

No backend, Joi, Mongoose, API, authorization or database changes. No fixtures or database writes. Existing validation and request payloads retained.

| Acceptance criterion | Verification | Result |
|---|---|---|
| 2px lift and darker teal | Headless Edge computed hover styles on shared CSS | Pass |
| Disabled actions remain stationary | Headless Edge disabled hover check | Pass |
| Navigation excluded | Opt-in selector and unmarked navigation control browser check | Pass |
| Reduced motion respected | Headless Edge reduced-motion check | Pass |
| Pending labels | Source review of existing state transitions and added labels | Reviewed; individual live operations not executed |
| Frontend compatibility | npm run lint; npm run build | Pass |
| Clean patch | git diff --check | Pass |

Accessibility: existing labels and disabled semantics retained; reduced-motion users do not receive movement. The hover transform does not alter layout dimensions. Responsive screens and every individual role workflow were not browser-tested. No screenshots captured. Build reports a bundle-size warning above 500 kB; build succeeds.

Modified files and roles:
- actionButtons.css: shared action-only hover and reduced-motion styling.
- App.jsx: imports shared styles.
- Page/component files below: opt-in action classes; pending labels/state where described above. Navigation routes and icon controls remain outside the new selector.
client/src/App.jsx
client/src/pages/AcademicHistoryPage.jsx
client/src/pages/AcademicTermForm.jsx
client/src/pages/AcademicTermsPage.jsx
client/src/pages/AdvisingAcademicPlansPage.jsx
client/src/pages/AdvisingScheduleProcessingPanel.jsx
client/src/pages/AdvisingStudentDetailPage.jsx
client/src/pages/AdvisingStudentsPage.jsx
client/src/pages/AdvisingSummary.jsx
client/src/pages/AdvisorGraduationPlansPage.jsx
client/src/pages/BachelorCataloguePage.jsx
client/src/pages/BachelorOfferingChoices.jsx
client/src/pages/BachelorOfferingsPage.jsx
client/src/pages/BachelorProjectPanel.jsx
client/src/pages/CalendarConnectionPanel.jsx
client/src/pages/ConfirmDialog.jsx
client/src/pages/CoordinatorExtraHoursRequestsPage.jsx
client/src/pages/CoordinatorGraduationPlanDetail.jsx
client/src/pages/CoordinatorGraduationPlansPage.jsx
client/src/pages/CoordinatorMandatoryRemovalRequestsPage.jsx
client/src/pages/CoordinatorStudentsPage.jsx
client/src/pages/CourseCataloguePage.jsx
client/src/pages/CourseImportModal.jsx
client/src/pages/CourseOfferingDetailPage.jsx
client/src/pages/CourseOfferingFormPage.jsx
client/src/pages/CourseOfferingListPage.jsx
client/src/pages/EligibleAdvisingCourses.jsx
client/src/pages/EligibleSwapGroupsPage.jsx
client/src/pages/ExtraHoursPaymentWindow.jsx
client/src/pages/ExtraHoursReceiptPage.jsx
client/src/pages/ExtraHoursRequestDirectory.jsx
client/src/pages/ExtraHoursRequestHistory.jsx
client/src/pages/ExtraHoursSettlementChoicePage.jsx
client/src/pages/ExtraHoursStripeCheckoutPage.jsx
client/src/pages/FinancialRecordsPage.jsx
client/src/pages/GraduationPlanBuilderPage.jsx
client/src/pages/MandatoryCourseRemovalDecision.jsx
client/src/pages/MandatoryCourseRemovalRequestForm.jsx
client/src/pages/NormalBachelorProjectPanel.jsx
client/src/pages/NotificationsPage.jsx
client/src/pages/PaymentHistoryPage.jsx
client/src/pages/PendingWorkDashboardPage.jsx
client/src/pages/ScheduleActivityHistoryPage.jsx
client/src/pages/ScheduleHistoryFilters.jsx
client/src/pages/SchedulePage.jsx
client/src/pages/SchedulingPreferencesPage.jsx
client/src/pages/SlotChangeDecisionForm.jsx
client/src/pages/SlotChangeRequestForm.jsx
client/src/pages/SlotChangeRequestsPage.jsx
client/src/pages/SlotComparison.jsx
client/src/pages/StandardScheduleFormPage.jsx
client/src/pages/StandardScheduleListPage.jsx
client/src/pages/StudentExitExamRequestsPanel.jsx
client/src/pages/StudentGraduationPlansPanel.jsx
client/src/pages/StudentScheduleHistory.jsx
client/src/pages/SwapRequestDetails.jsx
client/src/pages/SwapRequestsPage.jsx
client/src/pages/auth/AuthPages.jsx
