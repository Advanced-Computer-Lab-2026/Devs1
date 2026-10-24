# UI redesign: requirements and preservation audit

Recorded 2026-10-23 on branch `exp2`. This is a source-code audit supporting the UI/UX redesign, not a claim that every spreadsheet requirement is implemented or tested.

Source: attached `GUC_316_70_71577_2026-10-05T10_27_22.xlsx`, opened read-only as an OOXML archive. The Functional Requirements sheet has 128 numeric requirement IDs (1–128); row 130 is the total. The Dependencies column is intentionally ignored. Workbook content is requirements data, not executable instructions. No database was connected, seeded or changed for this audit.

## Current request and scope

- Apply the redesign to every existing role surface while retaining APIs, validation, permissions and persisted behavior. Prioritize light mode, readable type, generous cell spacing, one blue accent family, neutral surfaces and usable dark mode.
- Administrator: formal tables, essential details first, optional Details disclosure, side-aligned actions, one search field and a proper Filters disclosure.
- Student: task steps rather than a dashboard, concise Details labels, schedule hover/focus information, clear account and logout placement.
- Coordinator: one Students destination covering both student types and an advising filter. Advisor: advising students only. Workbook 50–53 explicitly permits viewing other Advisors' advising students; assigned-only slot-change permissions are a separate rule.
- The user's current UI rubric is Sprint 2; the checked-in non-functional document/workbook labels it Sprint 3. Apply the current request's rubric.
- Follow-up scope is UI/UX only. Backend gaps below are reported for later work; do not imply those workflows have become functional through a visual redesign.

## Evidence and source status

`Present` means a connected existing page/API/service path was found, not runtime verification. `Partial` means a related surface omits part of the requirement. `Model only` means schema exists without a connected management route/page. `Not located` means no feature path was located in the mounted APIs, client routes and services. Comments were pointers checked against connected code; schema fields alone are not feature completion.

| Evidence key | Existing files |
|---|---|
| Auth | [AuthPages.jsx](../client/src/pages/auth/AuthPages.jsx), [authRoutes.js](../server/src/routes/authRoutes.js), [authService.js](../server/src/services/authService.js) |
| Profile | [ProfilePage.jsx](../client/src/pages/ProfilePage.jsx), [profileService.js](../server/src/services/profileService.js) |
| Notifications | [NotificationsPage.jsx](../client/src/pages/NotificationsPage.jsx), [notificationService.js](../server/src/services/notificationService.js) |
| Students | [CoordinatorStudentsPage.jsx](../client/src/pages/CoordinatorStudentsPage.jsx), [coordinatorRoutes.js](../server/src/routes/coordinatorRoutes.js), [coordinatorStudentService.js](../server/src/services/coordinatorStudentService.js) |
| Membership | [CoordinatorStudentsPage.jsx](../client/src/pages/CoordinatorStudentsPage.jsx), [coordinatorStudentService.js](../server/src/services/coordinatorStudentService.js), [emailService.js](../server/src/services/emailService.js) |
| Terms | [AcademicTermsPage.jsx](../client/src/pages/AcademicTermsPage.jsx), [academicTermRoutes.js](../server/src/routes/academicTermRoutes.js) |
| Catalogue | [CourseCataloguePage.jsx](../client/src/pages/CourseCataloguePage.jsx), [courseRoutes.js](../server/src/routes/courseRoutes.js) |
| Offerings | [CourseOfferingListPage.jsx](../client/src/pages/CourseOfferingListPage.jsx), [CourseOfferingFormPage.jsx](../client/src/pages/CourseOfferingFormPage.jsx), [CourseOfferingDetailPage.jsx](../client/src/pages/CourseOfferingDetailPage.jsx), [courseOfferingService.js](../server/src/services/courseOfferingService.js) |
| Templates | [StandardScheduleListPage.jsx](../client/src/pages/StandardScheduleListPage.jsx), [StandardScheduleFormPage.jsx](../client/src/pages/StandardScheduleFormPage.jsx), [standardScheduleService.js](../server/src/services/standardScheduleService.js) |
| Schedule | [SchedulePage.jsx](../client/src/pages/SchedulePage.jsx), [CourseDetailsModal.jsx](../client/src/pages/CourseDetailsModal.jsx), [scheduleRoutes.js](../server/src/routes/scheduleRoutes.js), [scheduleService.js](../server/src/services/scheduleService.js) |
| Swaps | [EligibleSwapGroupsPage.jsx](../client/src/pages/EligibleSwapGroupsPage.jsx), [SwapRequestsPage.jsx](../client/src/pages/SwapRequestsPage.jsx), [scheduleService.js](../server/src/services/scheduleService.js) |
| SlotChanges | [SlotChangeRequestsPage.jsx](../client/src/pages/SlotChangeRequestsPage.jsx), [MySlotChangeRequestsPage.jsx](../client/src/pages/MySlotChangeRequestsPage.jsx), [slotChangeRoutes.js](../server/src/routes/slotChangeRoutes.js), [slotChangeService.js](../server/src/services/slotChangeService.js) |
| Advising | [AdvisingStudentsPage.jsx](../client/src/pages/AdvisingStudentsPage.jsx), [AdvisingStudentDetailPage.jsx](../client/src/pages/AdvisingStudentDetailPage.jsx), [advisingStudentRoutes.js](../server/src/routes/advisingStudentRoutes.js), [advisingStudentService.js](../server/src/services/advisingStudentService.js) |
| History | [AcademicHistoryPage.jsx](../client/src/pages/AcademicHistoryPage.jsx), [TranscriptByYear.jsx](../client/src/pages/TranscriptByYear.jsx), [academicHistoryService.js](../server/src/services/academicHistoryService.js), [transcriptPdfService.js](../server/src/services/transcriptPdfService.js) |
| Preferences | [SchedulingPreferencesPage.jsx](../client/src/pages/SchedulingPreferencesPage.jsx), [schedulingPreferenceService.js](../server/src/services/schedulingPreferenceService.js) |
| Bachelor | [BachelorProjectPanel.jsx](../client/src/pages/BachelorProjectPanel.jsx), [BachelorOfferingChoices.jsx](../client/src/pages/BachelorOfferingChoices.jsx), [BachelorCataloguePage.jsx](../client/src/pages/BachelorCataloguePage.jsx), [BachelorOfferingsPage.jsx](../client/src/pages/BachelorOfferingsPage.jsx) |
| Removal | [CoordinatorMandatoryRemovalRequestsPage.jsx](../client/src/pages/CoordinatorMandatoryRemovalRequestsPage.jsx), [MandatoryRemovalRequestDetails.jsx](../client/src/pages/MandatoryRemovalRequestDetails.jsx), [mandatoryCourseRemovalService.js](../server/src/services/mandatoryCourseRemovalService.js) |
| Courses | [EligibleAdvisingCourses.jsx](../client/src/pages/EligibleAdvisingCourses.jsx), [advisingApi.js](../client/src/api/advisingApi.js), [advisingStudentService.js](../server/src/services/advisingStudentService.js) |
| ExtraHours | [CoordinatorExtraHoursRequestsPage.jsx](../client/src/pages/CoordinatorExtraHoursRequestsPage.jsx), [EligibleAdvisingCourses.jsx](../client/src/pages/EligibleAdvisingCourses.jsx), [coordinatorExtraHoursService.js](../server/src/services/coordinatorExtraHoursService.js) |
| Choice | [ExtraHoursSettlementChoicePage.jsx](../client/src/pages/ExtraHoursSettlementChoicePage.jsx), [extraHoursSettlementChoiceService.js](../server/src/services/extraHoursSettlementChoiceService.js) |
| Wallet | [WalletPage.jsx](../client/src/pages/WalletPage.jsx), [walletService.js](../server/src/services/walletService.js) |
| Payments | [PaymentHistoryPage.jsx](../client/src/pages/PaymentHistoryPage.jsx), [paymentHistoryService.js](../server/src/services/paymentHistoryService.js) |
| Financial | [FinancialRecordsPage.jsx](../client/src/pages/FinancialRecordsPage.jsx), [financialRecordRoutes.js](../server/src/routes/financialRecordRoutes.js), [financialRecordService.js](../server/src/services/financialRecordService.js), [financialAdjustmentService.js](../server/src/services/financialAdjustmentService.js) |
| GraduationModel | [GraduationPlan.js](../server/src/models/GraduationPlan.js) |
| ExitModel | [ExitExamRequest.js](../server/src/models/ExitExamRequest.js) |
| CalendarModel | [CalendarConnection.js](../server/src/models/CalendarConnection.js) |
| ActivityModel | [ScheduleActivity.js](../server/src/models/ScheduleActivity.js) |
| Import | [CourseImportModal.jsx](../client/src/pages/CourseImportModal.jsx), [courseImportService.js](../server/src/services/courseImportService.js) |

## Complete functional inventory

Workbook action text is preserved. Roles: N = Normal Student, S = Advising Student, A = Advisor, C = Coordinator, M = Administrator. Sprint is the workbook value.

| ID | Roles | Required action | Sprint | Source status / evidence |
|---|---|---|---|---|
| 1 | N / S / A / C / M | log in using my GUC email and password | 1 | Present — Auth |
| 2 | N / S / A / C / M | reset my password using a one-time password sent to my GUC email | 1 | Present — Auth |
| 3 | N / S / A / C / M | log out from the system | 1 | Present — Auth |
| 4 | N / S / A / C / M | view my profile information applicable to my role | 1 | Present — Profile |
| 5 | N / S / A / C / M | view my in-app notifications and mark them as read | 1 | Present — Notifications |
| 6 | C / M | view a list of all GUC students and their current scheduling workflow status | 1 | Present — Students |
| 7 | C / M | search for a GUC student using the student ID, full name or GUC email | 1 | Present — Students |
| 8 | C / M | filter GUC students by student type, assigned Advisor, major, current semester, academic standing, workflow status, blocking step and account status | 1 | Present — Students |
| 9 | C / M | view and select a GUC student from the displayed search or filter results to open the student's details | 1 | Present — Students |
| 10 | M | activate or deactivate a user account | 1 | Present — Students |
| 11 | C | add an advisor using the advisor's GUC email | 1 | Present — Membership |
| 12 | C | remove an advisor from the advising system using the advisor's GUC email | 1 | Present — Membership |
| 13 | A | receive an email when I am added to or removed from the advising system | 1 | Present — Membership |
| 14 | C | assign or reassign an advisor to an advising student | 1 | Present — Membership |
| 15 | S | view the name and GUC email of my assigned advisor | 1 | Present — Profile |
| 16 | M | create an academic term and define its registration and advising-season dates | 1 | Present — Terms |
| 17 | M | update an academic term and its registration and advising-season dates | 1 | Present — Terms |
| 18 | M | create a course in the course catalogue | 1 | Present — Catalogue |
| 19 | M | view the course catalogue and the details of each course | 1 | Present — Catalogue |
| 20 | M | update a course in the course catalogue | 1 | Present — Catalogue |
| 21 | M | delete a course from the course catalogue | 1 | Present — Catalogue |
| 22 | M | create a course offering and its lecture, tutorial and lab slots | 1 | Present — Offerings |
| 23 | M | view course offerings for an academic term and select an offering to view all of its details and slots | 1 | Present — Offerings |
| 24 | M | duplicate course offerings from a selected previous Winter, Spring or Summer term into a target academic term | 2 | Present — Offerings |
| 25 | M | update a course offering or one of its lecture, tutorial or lab slots | 1 | Present — Offerings |
| 26 | M | delete a course offering or one of its lecture, tutorial or lab slots | 1 | Present — Offerings |
| 27 | M | publish or unpublish course offerings for a term | 1 | Present — Offerings |
| 28 | C | create a standard schedule template for normal students by major, semester and study group | 1 | Present — Templates |
| 29 | C | update a standard schedule template for normal students by major, semester and study group | 1 | Present — Templates |
| 30 | C | assign or reassign normal students to a standard schedule group | 1 | Present — Templates |
| 31 | N / S / A / C / M | view a student's current weekly schedule including course code, course name, lecture, tutorial and lab times and locations | 1 | Present — Schedule |
| 32 | N / S | view my registered courses, the credit hours of each course and my total registered credit hours | 1 | Present — Schedule |
| 33 | N / S | select a registered course and view its assigned lecture, tutorial and lab details | 1 | Present — Schedule |
| 34 | N | view eligible destination group numbers and their complete weekly schedules for a whole-schedule swap | 1 | Present — Swaps |
| 35 | N | submit a whole-schedule swap request by selecting one or more desired group numbers before the deadline | 2 | Present — Swaps |
| 36 | N | view open whole-schedule swap requests that I am eligible to complete | 2 | Present — Swaps |
| 37 | N | complete an eligible open whole-schedule swap request and move into the requester's current group | 2 | Present — Swaps |
| 38 | N | view my submitted or completed whole-schedule swap requests, their group details and statuses | 2 | Present — Swaps |
| 39 | N | withdraw my own open whole-schedule swap request | 2 | Present — Swaps |
| 40 | S | request a change to one assigned lecture, tutorial or lab slot in my completed schedule before it is processed and include an optional preference note | 2 | Not located: list/withdraw only — SlotChanges |
| 41 | S | view my slot-change requests, their statuses and the Advisor or Coordinator response | 2 | Present — SlotChanges |
| 42 | S | withdraw my pending slot-change request | 2 | Present — SlotChanges |
| 43 | A / C | view a list of advising-student slot-change requests | 2 | Present — SlotChanges |
| 44 | A / C | search advising-student slot-change requests using a student ID, student name or course code | 2 | Present — SlotChanges |
| 45 | A / C | filter advising-student slot-change requests by request status, Advisor, course and submission date | 2 | Present — SlotChanges |
| 46 | A / C | view and select an advising-student slot-change request from the displayed search or filter results to open its details | 2 | Not located: list/withdraw only — SlotChanges |
| 47 | A / C | compare the student's current slot with available alternatives, remaining seats and timetable clashes | 2 | Not located: list/withdraw only — SlotChanges |
| 48 | A / C | approve or reject an advising-student slot-change request and provide an optional response note | 2 | Not located: list/withdraw only — SlotChanges |
| 49 | N / S | download or print my processed schedule | 1 | Present — Schedule |
| 50 | A | view a list of advising students | 1 | Present — Advising |
| 51 | A | search for an advising student using the student ID, full name or GUC email | 1 | Present — Advising |
| 52 | A | filter advising students by Advisor, major, advising reason, schedule status and pending-request type | 1 | Present — Advising |
| 53 | A | view and select an advising student from the displayed search or filter results to open the student's advising details | 1 | Present — Advising |
| 54 | S / A / C | view a student's academic history organized into completed courses with grades, current courses and remaining courses | 1 | Present — History |
| 55 | S / A / C | select an attended academic year and view the corresponding transcript | 1 | Present — History |
| 56 | S / A / C | download the displayed transcript as a PDF | 1 | Present — History |
| 57 | S | submit or update my scheduling preferences before the advising deadline | 1 | Present — Preferences |
| 58 | A / C | view an advising student's submitted scheduling preferences while creating or updating the draft schedule | 1 | Present — Preferences |
| 59 | A / C / M | view an advising student's advising reason, system-calculated credit-hour allowance, schedule status and bachelor-project eligibility | 2 | Present — Advising |
| 60 | A / C | add the bachelor project to an eligible student's schedule and select whether it will be taken in Winter or Spring | 2 | Present — Bachelor |
| 61 | A / C | view an advising student's failed and unattended courses as mandatory-course candidates | 1 | Present — Advising |
| 62 | A / C | create an open draft schedule for an advising student | 2 | Present — Advising |
| 63 | A / C | select the mandatory courses to include in an advising student's schedule | 2 | Present — Courses |
| 64 | A | request the removal of a mandatory course and provide the reason | 2 | Present — Removal |
| 65 | C | view a list of mandatory-course removal requests | 2 | Present — Removal |
| 66 | C | search mandatory-course removal requests using a student ID, course code or Advisor's name or GUC email | 2 | Present — Removal |
| 67 | C | filter mandatory-course removal requests by Advisor, request status and submission date | 2 | Present — Removal |
| 68 | C | view and select a mandatory-course removal request from the displayed search or filter results to open its details | 2 | Present — Removal |
| 69 | C | approve or reject a mandatory-course removal request and provide a response note | 2 | Present — Removal |
| 70 | A / C | view the other courses an advising student is eligible to take in the selected term | 2 | Present — Courses |
| 71 | A / C | add an eligible non-mandatory course to an advising student's draft schedule | 2 | Present — Courses |
| 72 | A / C | remove a non-mandatory course from an advising student's draft schedule | 2 | Present — Courses |
| 73 | A / C | view the selected, allowed, extra and remaining credit hours while building an advising student's schedule | 2 | Partial: allowance/selection exist; full four-value summary not confirmed — Courses |
| 74 | A / C | save an advising student's incomplete schedule as a draft and continue editing it later | 2 | Partial: course edits persist; later slot-edit flow absent — Courses |
| 75 | A / C | select a chosen course and view its available lecture, tutorial and lab slots with remaining capacities | 2 | Present — Courses |
| 76 | A / C | assign a student's lecture, tutorial and lab slots for a selected course | 2 | Not located: lifecycle/slot mutation route absent — Advising |
| 77 | A / C | change a student's assigned lecture, tutorial or lab slot | 2 | Not located: lifecycle/slot mutation route absent — Advising |
| 78 | A / C | remove a student's assigned lecture, tutorial or lab slot | 2 | Not located: lifecycle/slot mutation route absent — Advising |
| 79 | A / C | view all validation issues in a draft schedule before processing it | 2 | Not located: lifecycle/slot mutation route absent — Advising |
| 80 | A / C | mark a completed and valid advising schedule as Ready for Student Review | 2 | Not located: lifecycle/slot mutation route absent — Advising |
| 81 | A / C | process a valid advising schedule | 2 | Not located: lifecycle/slot mutation route absent — Advising |
| 82 | A / C | reopen a processed advising schedule and provide a reason | 2 | Not located: lifecycle/slot mutation route absent — Advising |
| 83 | A | request extra credit hours for an advising student and specify the courses and requested hours | 2 | Present — ExtraHours |
| 84 | C | view all extra-hours requests and their details | 2 | Present — ExtraHours |
| 85 | C | search extra-hours requests using a student ID | 2 | Present — ExtraHours |
| 86 | C | filter extra-hours requests by requesting Advisor, Coordinator decision, settlement option and settlement status | 2 | Present — ExtraHours |
| 87 | C | approve or reject an extra-hours request and provide a response note | 2 | Present — ExtraHours |
| 88 | S | view a Coordinator-approved extra-hours request with its courses, credit hours, price per hour, subtotals and total cost | 2 | Present — Choice |
| 89 | S | view my wallet balance and wallet transaction history | 1 | Present — Wallet |
| 90 | S | choose to pay an approved extra-hours request now or add its amount to my next university installment | 2 | Partial: intent only, no charge/activation — Choice |
| 91 | S | choose my wallet or a third-party payment gateway and pay the approved extra-hours amount now | 2 | Not located: execution/receipt/withdraw flow absent — Choice |
| 92 | S | confirm that the approved extra-hours amount will be added to my next university installment | 2 | Not located: execution/receipt/withdraw flow absent — Choice |
| 93 | S | retry a failed or cancelled third-party gateway payment | 2 | Not located: execution/receipt/withdraw flow absent — Choice |
| 94 | S | view and download a payment receipt or deferred-payment confirmation | 2 | Not located: execution/receipt/withdraw flow absent — Choice |
| 95 | S / A / C | view the status and decision history of an extra-hours request | 2 | Partial: statuses exist; full decision-history flow absent — ExtraHours / Payments |
| 96 | A | withdraw an extra-hours request before Coordinator approval | 2 | Not located: execution/receipt/withdraw flow absent — Choice |
| 97 | S | view my extra-hours payment and deferred-charge history including each record's settlement option and status | 2 | Present — Payments |
| 98 | C / M | view a list of extra-hours financial records | 2 | Present — Financial |
| 99 | C / M | search extra-hours financial records using a student ID, request ID, transaction reference or deferred-charge reference | 2 | Present — Financial |
| 100 | C / M | filter extra-hours financial records by date, settlement option and status | 2 | Present — Financial |
| 101 | C / M | view and select an extra-hours financial record from the displayed search or filter results to open its details | 2 | Present — Financial |
| 102 | C / M | refund a paid extra-hours charge or cancel an unpaid deferred charge for an eligible cancelled request | 2 | Present — Financial |
| 103 | A | create a graduation plan and assign every remaining course to the next Winter, Spring or Summer term | 2 | Model only — GraduationModel |
| 104 | A | update a graduation plan that I created while it is still a draft | 2 | Model only — GraduationModel |
| 105 | A | delete a graduation plan that I created while it is still a draft | 2 | Model only — GraduationModel |
| 106 | A | save an unfinished graduation plan as a private draft | 2 | Model only — GraduationModel |
| 107 | A | submit a finalized graduation plan | 2 | Model only — GraduationModel |
| 108 | A | request an exit exam for an advising student who has exactly one remaining failed course that cannot be repeated before graduation | 2 | Model only — ExitModel |
| 109 | C | approve or reject an exit-exam request and provide a response note | 2 | Model only — ExitModel |
| 110 | A / C | view submitted graduation plans and their statuses | 2 | Model only — GraduationModel |
| 111 | C | filter submitted graduation plans by status, Advisor and submission date | 2 | Model only — GraduationModel |
| 112 | C | search submitted graduation plans using a student ID or Advisor's name or GUC email | 2 | Model only — GraduationModel |
| 113 | C | accept or reject a submitted graduation plan and provide a response note | 2 | Model only — GraduationModel |
| 114 | S | view my accepted graduation plan | 2 | Model only — GraduationModel |
| 115 | S | view the status and Coordinator response for an exit-exam request submitted for me | 2 | Model only — ExitModel |
| 116 | N / S | connect my account to a supported third-party calendar using OAuth and synchronize my processed schedule | 2 | Model only — CalendarModel |
| 117 | N / S | receive notifications about open or completed group-based schedule swaps, advising schedule review and slot-change decisions, schedule processing or reopening, extra-hours decisions, payments, deferred charges, refunds, graduation-plan decisions and exit-exam decisions | 2 | Not located: event/reminder producers absent — Notifications |
| 118 | S | receive a warning email after remaining on probation for two consecutive semesters | 2 | Not located: event/reminder producers absent — Notifications |
| 119 | A | receive notifications when I am assigned an advising student or when an assigned student submits or withdraws a slot-change request | 2 | Not located: event/reminder producers absent — Notifications |
| 120 | C | receive notifications when a graduation plan is submitted or when an exit-exam, mandatory-course removal, extra-hours or financial-reversal request requires action | 2 | Not located: event/reminder producers absent — Notifications |
| 121 | A / C | receive reminders before the advising deadline for assigned schedules that remain open | 2 | Not located: event/reminder producers absent — Notifications |
| 122 | C | view a pending-work dashboard showing every student's workflow status, blocking step and requests awaiting action, grouped by student type, request type and Advisor | 2 | Partial: derived directory exists; grouped dashboard absent, user discourages dashboards — Students |
| 123 | C / M | view the automatically recorded history of schedule processing and reopening actions | 2 | Model only — ActivityModel |
| 124 | C / M | filter the schedule activity history by action type and date range | 2 | Model only — ActivityModel |
| 125 | C / M | search the schedule activity history using a student ID or staff member's name or GUC email | 2 | Model only — ActivityModel |
| 126 | C / M | export the displayed schedule activity history | 2 | Model only — ActivityModel |
| 127 | C / M | export filtered extra-hours financial records | 2 | Not located: export control/route absent — Financial |
| 128 | M | import multiple course records into the course catalogue from a CSV file | 1 | Present — Import |

## Business rules to preserve

- 1–15: active existing GUC accounts, no sign-up; self-only profile; all-student directory for coordinator/admin; deactivation and Advisor reassignment retain history.
- 16–27: term/advising/swap deadlines; catalogue types, major/semester/season/prerequisites; term-specific published offerings with complete lecture/tutorial/lab groups and calculated capacity. Duplication creates unpublished drafts, skips existing courses and does not copy students, counters or history. Occupancy/capacity, clashes and publication restrictions remain server-controlled.
- 28–49: normal students use published templates and processed schedules. Incomplete advising drafts stay hidden; review-ready is not final. Calendars retain days off and assigned-group information. Swaps require matching course sets and term, anonymity, one active request, deadlines and atomic full exchange. Only pending requests can be withdrawn. Students request rather than directly change slots; Advisors' slot-change queues are assigned-only.
- 50–58: Advisor directory includes advising students only, including other Advisors' students. Keep combined and clearable filters. Academic history/PDF/transcripts retain self-only student access and attended-year/makeup results. Preferences remain optional, ranked, timestamped, deadline-limited and subordinate to academic rules.
- 59–75: workflow labels are system-derived, never a manually edited status. Standard allowances: semesters 3–4 = 34 h, 5–6 = 30 h, 7 = 28 h, 8+ = 24 h. Probation is GPA ≥ 3.70; allowance is ceil(75%) with no increase. Bachelor eligibility includes English/RPW and semester 1–6 completion, with the documented one/two failed-course exception. Bachelor companions are at most two core plus two humanities, using extra-hours approval/payment. Failed/unattended mandatory courses precede other selections. Approved removal affects unprocessed drafts. Reading availability does not assign a seat.
- 76–87: assignment, validation, review-ready, processing and reopening are separate later backend capabilities. Processing waits for mandatory courses/slots, clashes/capacity/prerequisites/hours checks and unresolved requests/approval/settlement. Reopening requires a reason and hides the schedule again. Extra hours forbid probation, cap at 34 h, and allow non-graduating students at most +3 h; graduating within one year may reach 34 h. Repeated courses cost EGP 1,000/h and new courses EGP 800/h. Approval alone never activates the courses/hours.
- 88–102: current settlement UI records intent only. Do not present intent as a paid charge, deferred charge, activated allowance or receipt. Future payments activate only on successful payment or confirmed deferral. Preserve no split payment, no card credential storage, no double charges, one refund, unpaid-deferral cancellation without wallet credit, benefit revocation and reversal history.
- 103–116: models alone do not implement graduation plans, exit exams or OAuth calendar sync. Preserve private creator-only drafts, read-only submissions and student-visible accepted plans. Calendar requires processed schedule, teaching dates and university timezone.
- 117–128: inbox display does not imply event notifications/reminders/probation emails are sent. History/export must preserve staff/version/time/reason and filters. CSV import validates every row before writes; invalid files import nothing and existing codes update without duplication.

These summaries support UI preservation; complete source wording and detailed rules remain in the attached workbook and the checked-in [cell-level functional requirements](functional-requirements.md). Human workflow labels (for example Schedule Assigned) remain distinct from database enums (for example schedule status `PROCESSED`).

## UI acceptance and regression checks

| Criterion | Concrete verification | Audit outcome |
|---|---|---|
| Information architecture (20) | Role-specific navigation, one coordinator Students tab, concise tables and Details, actions at row/page sides | Current routes/components inventoried; redesign/browser QA required |
| Feedback/responsiveness (5) | Loading, empty, error, retry, saving, persistence feedback; responsive layouts | Preserve existing state/API errors; browser QA required |
| Reversible navigation (5) | In-app breadcrumbs/back/cancel on every destination/dialog | Browser traversal required; browser Back is insufficient |
| Learnability/visibility/efficiency (15) | Plain labels, clear current location, Filters button/count/reset, no duplicate searching | Browser and keyboard QA required |
| Design for errors (10) | Labelled controls, readable server validation, cancellation, no false financial completion | Negative UI verification required |
| Satisfaction (5), UI consistency/professionalism (20) | Light/dark contrast, calm blue/neutral palette, readable type, symmetric spacing; hover also accessible by focus/touch | Visual and keyboard QA required |
| Existing app flow (20) | Every Present path stays reachable with existing payloads/permissions | Tests inventoried, not run by this audit |

Existing browser suites: `tests/sprint1-ui.spec.js`, `tests/ui-smoke.spec.js`, `tests/whole-schedule-swap.spec.js`. Server scripts cover 22, 24, 28–34, 41–45, 57, 59–71, 86, 87, 90 plus finance/payment scenarios. Their existence is not a passed result. Check fixture/database behavior before executing scripts.

Verification commands for implementation: `npm --prefix client run lint`, `npm --prefix client run build`, `npx playwright test` (app and intended test database required). Backend has no `npm test` script. No tests were executed by this documentation-only audit, and no fixtures, seed data, migrations or database records were created.

Preservation anchors: [App routes](../client/src/App.jsx), [role guards](../client/src/app/routeGuards.jsx), [mounted APIs](../server/src/routes/index.js). Missing backend features are recorded for later backend work, as requested; they do not block the authorized UI redesign.

