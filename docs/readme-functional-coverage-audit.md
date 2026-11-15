# README coverage audit: functional requirements 1-128

This is a documentation audit against the requirement-number index in [functional-requirements.md](functional-requirements.md), performed on 15 November 2026. Each row identifies the README feature section covering that action. The route families listed below are implementation starting points, not a per-requirement code or test certification. The source specification governs acceptance criteria.

**Interpretation:** `Documented` means the README names the workflow or action. It does not mean the requirement passed a current-commit functional test. See the README Build status and Tests sections for actual execution evidence. External services and production data were not changed for this audit.

| Req. | Stakeholder | Required action | README section | Audit |
|---:|---|---|---|---|
| 1 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | log in using my GUC email and password | Accounts, directories, and terms | Documented |
| 2 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | reset my password using a one-time password sent to my GUC email | Accounts, directories, and terms | Documented |
| 3 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | log out from the system | Accounts, directories, and terms | Documented |
| 4 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | view my profile information applicable to my role | Accounts, directories, and terms | Documented |
| 5 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | view my in-app notifications and mark them as read | Accounts, directories, and terms | Documented |
| 6 | Coordinator / Administrator | view a list of all GUC students and their current scheduling workflow status | Accounts, directories, and terms | Documented |
| 7 | Coordinator / Administrator | search for a GUC student using the student ID, full name or GUC email | Accounts, directories, and terms | Documented |
| 8 | Coordinator / Administrator | filter GUC students by student type, assigned Advisor, major, current semester, academic standing, workflow status, blocking step and account status | Accounts, directories, and terms | Documented |
| 9 | Coordinator / Administrator | view and select a GUC student from the displayed search or filter results to open the student's details | Accounts, directories, and terms | Documented |
| 10 | Administrator | activate or deactivate a user account | Accounts, directories, and terms | Documented |
| 11 | Coordinator | add an advisor using the advisor's GUC email | Accounts, directories, and terms | Documented |
| 12 | Coordinator | remove an advisor from the advising system using the advisor's GUC email | Accounts, directories, and terms | Documented |
| 13 | Advisor | receive an email when I am added to or removed from the advising system | Accounts, directories, and terms | Documented |
| 14 | Coordinator | assign or reassign an advisor to an advising student | Accounts, directories, and terms | Documented |
| 15 | Advising Student | view the name and GUC email of my assigned advisor | Accounts, directories, and terms | Documented |
| 16 | Administrator | create an academic term and define its registration and advising-season dates | Accounts, directories, and terms | Documented |
| 17 | Administrator | update an academic term and its registration and advising-season dates | Accounts, directories, and terms | Documented |
| 18 | Administrator | create a course in the course catalogue | Catalogue, offerings, and standard schedules | Documented |
| 19 | Administrator | view the course catalogue and the details of each course | Catalogue, offerings, and standard schedules | Documented |
| 20 | Administrator | update a course in the course catalogue | Catalogue, offerings, and standard schedules | Documented |
| 21 | Administrator | delete a course from the course catalogue | Catalogue, offerings, and standard schedules | Documented |
| 22 | Administrator | create a course offering and its lecture, tutorial and lab slots | Catalogue, offerings, and standard schedules | Documented |
| 23 | Administrator | view course offerings for an academic term and select an offering to view all of its details and slots | Catalogue, offerings, and standard schedules | Documented |
| 24 | Administrator | duplicate course offerings from a selected previous Winter, Spring or Summer term into a target academic term | Catalogue, offerings, and standard schedules | Documented |
| 25 | Administrator | update a course offering or one of its lecture, tutorial or lab slots | Catalogue, offerings, and standard schedules | Documented |
| 26 | Administrator | delete a course offering or one of its lecture, tutorial or lab slots | Catalogue, offerings, and standard schedules | Documented |
| 27 | Administrator | publish or unpublish course offerings for a term | Catalogue, offerings, and standard schedules | Documented |
| 28 | Coordinator | create a standard schedule template for normal students by major, semester and study group | Catalogue, offerings, and standard schedules | Documented |
| 29 | Coordinator | update a standard schedule template for normal students by major, semester and study group | Catalogue, offerings, and standard schedules | Documented |
| 30 | Coordinator | assign or reassign normal students to a standard schedule group | Catalogue, offerings, and standard schedules | Documented |
| 31 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | view a student's current weekly schedule including course code, course name, lecture, tutorial and lab times and locations | Catalogue, offerings, and standard schedules | Documented |
| 32 | Normal Student / Advising Student | view my registered courses, the credit hours of each course and my total registered credit hours | Catalogue, offerings, and standard schedules | Documented |
| 33 | Normal Student / Advising Student | select a registered course and view its assigned lecture, tutorial and lab details | Catalogue, offerings, and standard schedules | Documented |
| 34 | Normal Student | view eligible destination group numbers and their complete weekly schedules for a whole-schedule swap | Catalogue, offerings, and standard schedules | Documented |
| 35 | Normal Student | submit a whole-schedule swap request by selecting one or more desired group numbers before the deadline | Swaps and slot changes | Documented |
| 36 | Normal Student | view open whole-schedule swap requests that I am eligible to complete | Swaps and slot changes | Documented |
| 37 | Normal Student | complete an eligible open whole-schedule swap request and move into the requester's current group | Swaps and slot changes | Documented |
| 38 | Normal Student | view my submitted or completed whole-schedule swap requests, their group details and statuses | Swaps and slot changes | Documented |
| 39 | Normal Student | withdraw my own open whole-schedule swap request | Swaps and slot changes | Documented |
| 40 | Advising Student | request a change to one assigned lecture, tutorial or lab slot in my completed schedule before it is processed and include an optional preference note | Swaps and slot changes | Documented |
| 41 | Advising Student | view my slot-change requests, their statuses and the Advisor or Coordinator response | Swaps and slot changes | Documented |
| 42 | Advising Student | withdraw my pending slot-change request | Swaps and slot changes | Documented |
| 43 | Advisor / Coordinator | view a list of advising-student slot-change requests | Swaps and slot changes | Documented |
| 44 | Advisor / Coordinator | search advising-student slot-change requests using a student ID, student name or course code | Swaps and slot changes | Documented |
| 45 | Advisor / Coordinator | filter advising-student slot-change requests by request status, Advisor, course and submission date | Swaps and slot changes | Documented |
| 46 | Advisor / Coordinator | view and select an advising-student slot-change request from the displayed search or filter results to open its details | Swaps and slot changes | Documented |
| 47 | Advisor / Coordinator | compare the student's current slot with available alternatives, remaining seats and timetable clashes | Swaps and slot changes | Documented |
| 48 | Advisor / Coordinator | approve or reject an advising-student slot-change request and provide an optional response note | Swaps and slot changes | Documented |
| 49 | Normal Student / Advising Student | download or print my processed schedule | Swaps and slot changes | Documented |
| 50 | Advisor | view a list of advising students | Advising information and draft construction | Documented |
| 51 | Advisor | search for an advising student using the student ID, full name or GUC email | Advising information and draft construction | Documented |
| 52 | Advisor | filter advising students by Advisor, major, advising reason, schedule status and pending-request type | Advising information and draft construction | Documented |
| 53 | Advisor | view and select an advising student from the displayed search or filter results to open the student's advising details | Advising information and draft construction | Documented |
| 54 | Advising Student / Advisor / Coordinator | view a student's academic history organized into completed courses with grades, current courses and remaining courses | Advising information and draft construction | Documented |
| 55 | Advising Student / Advisor / Coordinator | select an attended academic year and view the corresponding transcript | Advising information and draft construction | Documented |
| 56 | Advising Student / Advisor / Coordinator | download the displayed transcript as a PDF | Advising information and draft construction | Documented |
| 57 | Advising Student | submit or update my scheduling preferences before the advising deadline | Advising information and draft construction | Documented |
| 58 | Advisor / Coordinator | view an advising student's submitted scheduling preferences while creating or updating the draft schedule | Advising information and draft construction | Documented |
| 59 | Advisor / Coordinator / Administrator | view an advising student's advising reason, system-calculated credit-hour allowance, schedule status and bachelor-project eligibility | Advising information and draft construction | Documented |
| 60 | Advisor / Coordinator | add the bachelor project to an eligible student's schedule and select whether it will be taken in Winter or Spring | Advising information and draft construction | Documented |
| 61 | Advisor / Coordinator | view an advising student's failed and unattended courses as mandatory-course candidates | Advising information and draft construction | Documented |
| 62 | Advisor / Coordinator | create an open draft schedule for an advising student | Advising information and draft construction | Documented |
| 63 | Advisor / Coordinator | select the mandatory courses to include in an advising student's schedule | Advising information and draft construction | Documented |
| 64 | Advisor | request the removal of a mandatory course and provide the reason | Advising information and draft construction | Documented |
| 65 | Coordinator | view a list of mandatory-course removal requests | Advising information and draft construction | Documented |
| 66 | Coordinator | search mandatory-course removal requests using a student ID, course code or Advisor's name or GUC email | Advising information and draft construction | Documented |
| 67 | Coordinator | filter mandatory-course removal requests by Advisor, request status and submission date | Advising information and draft construction | Documented |
| 68 | Coordinator | view and select a mandatory-course removal request from the displayed search or filter results to open its details | Advising information and draft construction | Documented |
| 69 | Coordinator | approve or reject a mandatory-course removal request and provide a response note | Advising information and draft construction | Documented |
| 70 | Advisor / Coordinator | view the other courses an advising student is eligible to take in the selected term | Advising information and draft construction | Documented |
| 71 | Advisor / Coordinator | add an eligible non-mandatory course to an advising student's draft schedule | Advising information and draft construction | Documented |
| 72 | Advisor / Coordinator | remove a non-mandatory course from an advising student's draft schedule | Advising information and draft construction | Documented |
| 73 | Advisor / Coordinator | view the selected, allowed, extra and remaining credit hours while building an advising student's schedule | Advising information and draft construction | Documented |
| 74 | Advisor / Coordinator | save an advising student's incomplete schedule as a draft and continue editing it later | Advising information and draft construction | Documented |
| 75 | Advisor / Coordinator | select a chosen course and view its available lecture, tutorial and lab slots with remaining capacities | Advising information and draft construction | Documented |
| 76 | Advisor / Coordinator | assign a student's lecture, tutorial and lab slots for a selected course | Advising information and draft construction | Documented |
| 77 | Advisor / Coordinator | change a student's assigned lecture, tutorial or lab slot | Advising information and draft construction | Documented |
| 78 | Advisor / Coordinator | remove a student's assigned lecture, tutorial or lab slot | Advising information and draft construction | Documented |
| 79 | Advisor / Coordinator | view all validation issues in a draft schedule before processing it | Advising information and draft construction | Documented |
| 80 | Advisor / Coordinator | mark a completed and valid advising schedule as Ready for Student Review | Advising information and draft construction | Documented |
| 81 | Advisor / Coordinator | process a valid advising schedule | Advising information and draft construction | Documented |
| 82 | Advisor / Coordinator | reopen a processed advising schedule and provide a reason | Advising information and draft construction | Documented |
| 83 | Advisor | request extra credit hours for an advising student and specify the courses and requested hours | Extra hours and financial records | Documented |
| 84 | Coordinator | view all extra-hours requests and their details | Extra hours and financial records | Documented |
| 85 | Coordinator | search extra-hours requests using a student ID | Extra hours and financial records | Documented |
| 86 | Coordinator | filter extra-hours requests by requesting Advisor, Coordinator decision, settlement option and settlement status | Extra hours and financial records | Documented |
| 87 | Coordinator | approve or reject an extra-hours request and provide a response note | Extra hours and financial records | Documented |
| 88 | Advising Student | view a Coordinator-approved extra-hours request with its courses, credit hours, price per hour, subtotals and total cost | Extra hours and financial records | Documented |
| 89 | Advising Student | view my wallet balance and wallet transaction history | Extra hours and financial records | Documented |
| 90 | Advising Student | choose to pay an approved extra-hours request now or add its amount to my next university installment | Extra hours and financial records | Documented |
| 91 | Advising Student | choose my wallet or a third-party payment gateway and pay the approved extra-hours amount now | Extra hours and financial records | Documented |
| 92 | Advising Student | confirm that the approved extra-hours amount will be added to my next university installment | Extra hours and financial records | Documented |
| 93 | Advising Student | retry a failed or cancelled third-party gateway payment | Extra hours and financial records | Documented |
| 94 | Advising Student | view and download a payment receipt or deferred-payment confirmation | Extra hours and financial records | Documented |
| 95 | Advising Student / Advisor / Coordinator | view the status and decision history of an extra-hours request | Extra hours and financial records | Documented |
| 96 | Advisor | withdraw an extra-hours request before Coordinator approval | Extra hours and financial records | Documented |
| 97 | Advising Student | view my extra-hours payment and deferred-charge history including each record's settlement option and status | Extra hours and financial records | Documented |
| 98 | Coordinator / Administrator | view a list of extra-hours financial records | Extra hours and financial records | Documented |
| 99 | Coordinator / Administrator | search extra-hours financial records using a student ID, request ID, transaction reference or deferred-charge reference | Extra hours and financial records | Documented |
| 100 | Coordinator / Administrator | filter extra-hours financial records by date, settlement option and status | Extra hours and financial records | Documented |
| 101 | Coordinator / Administrator | view and select an extra-hours financial record from the displayed search or filter results to open its details | Extra hours and financial records | Documented |
| 102 | Coordinator / Administrator | refund a paid extra-hours charge or cancel an unpaid deferred charge for an eligible cancelled request | Extra hours and financial records | Documented |
| 103 | Advisor | create a graduation plan and assign every remaining course to the next Winter, Spring or Summer term | Graduation, calendar, and operations | Documented |
| 104 | Advisor | update a graduation plan that I created while it is still a draft | Graduation, calendar, and operations | Documented |
| 105 | Advisor | delete a graduation plan that I created while it is still a draft | Graduation, calendar, and operations | Documented |
| 106 | Advisor | save an unfinished graduation plan as a private draft | Graduation, calendar, and operations | Documented |
| 107 | Advisor | submit a finalized graduation plan | Graduation, calendar, and operations | Documented |
| 108 | Advisor | request an exit exam for an advising student who has exactly one remaining failed course that cannot be repeated before graduation | Graduation, calendar, and operations | Documented |
| 109 | Coordinator | approve or reject an exit-exam request and provide a response note | Graduation, calendar, and operations | Documented |
| 110 | Advisor / Coordinator | view submitted graduation plans and their statuses | Graduation, calendar, and operations | Documented |
| 111 | Coordinator | filter submitted graduation plans by status, Advisor and submission date | Graduation, calendar, and operations | Documented |
| 112 | Coordinator | search submitted graduation plans using a student ID or Advisor's name or GUC email | Graduation, calendar, and operations | Documented |
| 113 | Coordinator | accept or reject a submitted graduation plan and provide a response note | Graduation, calendar, and operations | Documented |
| 114 | Advising Student | view my accepted graduation plan | Graduation, calendar, and operations | Documented |
| 115 | Advising Student | view the status and Coordinator response for an exit-exam request submitted for me | Graduation, calendar, and operations | Documented |
| 116 | Normal Student / Advising Student | connect my account to a supported third-party calendar using OAuth and synchronize my processed schedule | Graduation, calendar, and operations | Documented |
| 117 | Normal Student / Advising Student | receive notifications about open or completed group-based schedule swaps, advising schedule review and slot-change decisions, schedule processing or reopening, extra-hours decisions, payments, deferred charges, refunds, graduation-plan decisions and exit-exam decisions | Graduation, calendar, and operations | Documented |
| 118 | Advising Student | receive a warning email after remaining on probation for two consecutive semesters | Graduation, calendar, and operations | Documented |
| 119 | Advisor | receive notifications when I am assigned an advising student or when an assigned student submits or withdraws a slot-change request | Graduation, calendar, and operations | Documented |
| 120 | Coordinator | receive notifications when a graduation plan is submitted or when an exit-exam, mandatory-course removal, extra-hours or financial-reversal request requires action | Graduation, calendar, and operations | Documented |
| 121 | Advisor / Coordinator | receive reminders before the advising deadline for assigned schedules that remain open | Graduation, calendar, and operations | Documented |
| 122 | Coordinator | view a pending-work dashboard showing every student's workflow status, blocking step and requests awaiting action, grouped by student type, request type and Advisor | Graduation, calendar, and operations | Documented |
| 123 | Coordinator / Administrator | view the automatically recorded history of schedule processing and reopening actions | Graduation, calendar, and operations | Documented |
| 124 | Coordinator / Administrator | filter the schedule activity history by action type and date range | Graduation, calendar, and operations | Documented |
| 125 | Coordinator / Administrator | search the schedule activity history using a student ID or staff member's name or GUC email | Graduation, calendar, and operations | Documented |
| 126 | Coordinator / Administrator | export the displayed schedule activity history | Graduation, calendar, and operations | Documented |
| 127 | Coordinator / Administrator | export filtered extra-hours financial records | Graduation, calendar, and operations | Documented |
| 128 | Administrator | import multiple course records into the course catalogue from a CSV file | Catalogue, offerings, and standard schedules | Documented |

## Implementation cross-check by route family

- **1-17, Accounts, directories, and terms:** server/src/routes/authRoutes.js; coordinatorRoutes.js; academicTermRoutes.js.
- **18-34, Catalogue, offerings, and standard schedules:** server/src/routes/courseRoutes.js; courseOfferingRoutes.js; standardScheduleRoutes.js; scheduleRoutes.js.
- **35-49, Swaps and slot changes:** server/src/routes/scheduleRoutes.js; slotChangeRoutes.js.
- **50-82, Advising information and draft construction:** server/src/routes/advisingStudentRoutes.js; coordinatorRoutes.js.
- **83-102, Extra hours and financial records:** server/src/routes/advisingStudentRoutes.js; coordinatorRoutes.js; financialRecordRoutes.js.
- **103-127, Graduation, calendar, and operations:** server/src/routes/advisingStudentRoutes.js; calendarRoutes.js; scheduleActivityRoutes.js; coordinatorRoutes.js.
- **128-128, Catalogue, offerings, and standard schedules:** server/src/routes/courseRoutes.js.

## Submission gaps outside documentation coverage

- Criterion-level retesting of every requirement on the current commit remains separate work; the README reports only executed suites.
- Postman screenshots are being prepared by the project team and are not claimed in this audit.
- The team must choose and grant a root repository license; dependency license metadata does not grant one.
