# University Scheduling System Requirements

**Source:** `CSEN704 - University Scheduling System Requirements (Project) (2).xlsx`

> Faithful cell-level conversion of the workbook. Every non-empty cell in every worksheet is included with its original Excel coordinate. Formula expressions are preserved as formulas; blank cells are omitted from the cell inventory but their original row/column coordinates remain identifiable. The source workbook's wording and apparent inconsistencies are preserved rather than silently corrected.

## Workbook inventory

| Worksheet | Visibility | Used range | Non-empty cells | Merged ranges |
|---|---|---:|---:|---:|
| Functional Requirements | visible | A1:G130 | 861 | 0 |
| Non-functional Requirements | visible | A1:F1000 | 60 | 1 |
| MET and DMET Curriculum | visible | A1:AA999 | 805 | 21 |
| Evaluation DB | visible | A1:Z9 | 7 | 0 |

---

## Worksheet: Functional Requirements

### Requirement number index

The **Req. No.** column below is the requirement ID used by the application and tests. The cell inventory that follows uses Excel coordinates: for example, requirement **118** is on Excel row **119** (`A119`), and requirement **127** is on row **128** (`A128`).

| Req. No. | Excel row | Depends on | Stakeholder | Action |
|---:|---:|---|---|---|
| 1 | 2 | — | Normal Student / Advising Student / Advisor / Coordinator / Administrator | log in using my GUC email and password |
| 2 | 3 | 1 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | reset my password using a one-time password sent to my GUC email |
| 3 | 4 | 1 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | log out from the system |
| 4 | 5 | 1 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | view my profile information applicable to my role |
| 5 | 6 | 1 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | view my in-app notifications and mark them as read |
| 6 | 7 | 1 | Coordinator / Administrator | view a list of all GUC students and their current scheduling workflow status |
| 7 | 8 | 6 | Coordinator / Administrator | search for a GUC student using the student ID, full name or GUC email |
| 8 | 9 | 6 | Coordinator / Administrator | filter GUC students by student type, assigned Advisor, major, current semester, academic standing, workflow status, blocking step and account status |
| 9 | 10 | 6,7 | Coordinator / Administrator | view and select a GUC student from the displayed search or filter results to open the student's details |
| 10 | 11 | 9 | Administrator | activate or deactivate a user account |
| 11 | 12 | 1 | Coordinator | add an advisor using the advisor's GUC email |
| 12 | 13 | 1 | Coordinator | remove an advisor from the advising system using the advisor's GUC email |
| 13 | 14 | 2026-11-12 00:00:00 | Advisor | receive an email when I am added to or removed from the advising system |
| 14 | 15 | 11 | Coordinator | assign or reassign an advisor to an advising student |
| 15 | 16 | 14 | Advising Student | view the name and GUC email of my assigned advisor |
| 16 | 17 | 1 | Administrator | create an academic term and define its registration and advising-season dates |
| 17 | 18 | 16 | Administrator | update an academic term and its registration and advising-season dates |
| 18 | 19 | 1 | Administrator | create a course in the course catalogue |
| 19 | 20 | 1 | Administrator | view the course catalogue and the details of each course |
| 20 | 21 | 19 | Administrator | update a course in the course catalogue |
| 21 | 22 | 19 | Administrator | delete a course from the course catalogue |
| 22 | 23 | 16, 18 | Administrator | create a course offering and its lecture, tutorial and lab slots |
| 23 | 24 | 1 | Administrator | view course offerings for an academic term and select an offering to view all of its details and slots |
| 24 | 25 | 16, 23 | Administrator | duplicate course offerings from a selected previous Winter, Spring or Summer term into a target academic term |
| 25 | 26 | 23 | Administrator | update a course offering or one of its lecture, tutorial or lab slots |
| 26 | 27 | 23 | Administrator | delete a course offering or one of its lecture, tutorial or lab slots |
| 27 | 28 | 16,26 | Administrator | publish or unpublish course offerings for a term |
| 28 | 29 | 26 | Coordinator | create a standard schedule template for normal students by major, semester and study group |
| 29 | 30 | 27 | Coordinator | update a standard schedule template for normal students by major, semester and study group |
| 30 | 31 | 27 | Coordinator | assign or reassign normal students to a standard schedule group |
| 31 | 32 | 1 | Normal Student / Advising Student / Advisor / Coordinator / Administrator | view a student's current weekly schedule including course code, course name, lecture, tutorial and lab times and locations |
| 32 | 33 | 30 | Normal Student / Advising Student | view my registered courses, the credit hours of each course and my total registered credit hours |
| 33 | 34 | 30 | Normal Student / Advising Student | select a registered course and view its assigned lecture, tutorial and lab details |
| 34 | 35 | 30, 31 | Normal Student | view eligible destination group numbers and their complete weekly schedules for a whole-schedule swap |
| 35 | 36 | 31,34 | Normal Student | submit a whole-schedule swap request by selecting one or more desired group numbers before the deadline |
| 36 | 37 | 30, 31 | Normal Student | view open whole-schedule swap requests that I am eligible to complete |
| 37 | 38 | 35 | Normal Student | complete an eligible open whole-schedule swap request and move into the requester's current group |
| 38 | 39 | 34 | Normal Student | view my submitted or completed whole-schedule swap requests, their group details and statuses |
| 39 | 40 | 16, 32, 79 | Normal Student | withdraw my own open whole-schedule swap request |
| 40 | 41 | 30, 32 | Advising Student | request a change to one assigned lecture, tutorial or lab slot in my completed schedule before it is processed and include an optional preference note |
| 41 | 42 | 39 | Advising Student | view my slot-change requests, their statuses and the Advisor or Coordinator response |
| 42 | 43 | 39 | Advising Student | withdraw my pending slot-change request |
| 43 | 44 | 39 | Advisor / Coordinator | view a list of advising-student slot-change requests |
| 44 | 45 | 42 | Advisor / Coordinator | search advising-student slot-change requests using a student ID, student name or course code |
| 45 | 46 | 42 | Advisor / Coordinator | filter advising-student slot-change requests by request status, Advisor, course and submission date |
| 46 | 47 | 42, 43, 44 | Advisor / Coordinator | view and select an advising-student slot-change request from the displayed search or filter results to open its details |
| 47 | 48 | 45 | Advisor / Coordinator | compare the student's current slot with available alternatives, remaining seats and timetable clashes |
| 48 | 49 | 46 | Advisor / Coordinator | approve or reject an advising-student slot-change request and provide an optional response note |
| 49 | 50 | 30 | Normal Student / Advising Student | download or print my processed schedule |
| 50 | 51 | 1 | Advisor | view a list of advising students |
| 51 | 52 | 49 | Advisor | search for an advising student using the student ID, full name or GUC email |
| 52 | 53 | 49 | Advisor | filter advising students by Advisor, major, advising reason, schedule status and pending-request type |
| 53 | 54 | 49, 50, 51 | Advisor | view and select an advising student from the displayed search or filter results to open the student's advising details |
| 54 | 55 | 1 | Advising Student / Advisor / Coordinator | view a student's academic history organized into completed courses with grades, current courses and remaining courses |
| 55 | 56 | 53 | Advising Student / Advisor / Coordinator | select an attended academic year and view the corresponding transcript |
| 56 | 57 | 54 | Advising Student / Advisor / Coordinator | download the displayed transcript as a PDF |
| 57 | 58 | 31 | Advising Student | submit or update my scheduling preferences before the advising deadline |
| 58 | 59 | 52, 57 | Advisor / Coordinator | view an advising student's submitted scheduling preferences while creating or updating the draft schedule |
| 59 | 60 | 58,61 | Advisor / Coordinator / Administrator | view an advising student's advising reason, system-calculated credit-hour allowance, schedule status and bachelor-project eligibility |
| 60 | 61 | 58 | Advisor / Coordinator | add the bachelor project to an eligible student's schedule and select whether it will be taken in Winter or Spring |
| 61 | 62 | 53 | Advisor / Coordinator | view an advising student's failed and unattended courses as mandatory-course candidates |
| 62 | 63 | 52, 58 | Advisor / Coordinator | create an open draft schedule for an advising student |
| 63 | 64 | 60, 61 | Advisor / Coordinator | select the mandatory courses to include in an advising student's schedule |
| 64 | 65 | 60 | Advisor | request the removal of a mandatory course and provide the reason |
| 65 | 66 | 63 | Coordinator | view a list of mandatory-course removal requests |
| 66 | 67 | 64 | Coordinator | search mandatory-course removal requests using a student ID, course code or Advisor's name or GUC email |
| 67 | 68 | 64 | Coordinator | filter mandatory-course removal requests by Advisor, request status and submission date |
| 68 | 69 | 64, 65, 66 | Coordinator | view and select a mandatory-course removal request from the displayed search or filter results to open its details |
| 69 | 70 | 70 | Coordinator | approve or reject a mandatory-course removal request and provide a response note |
| 70 | 71 | 61, 62 | Advisor / Coordinator | view the other courses an advising student is eligible to take in the selected term |
| 71 | 72 | 69 | Advisor / Coordinator | add an eligible non-mandatory course to an advising student's draft schedule |
| 72 | 73 | 61 | Advisor / Coordinator | remove a non-mandatory course from an advising student's draft schedule |
| 73 | 74 | 62, 70 | Advisor / Coordinator | view the selected, allowed, extra and remaining credit hours while building an advising student's schedule |
| 74 | 75 | 26,61 | Advisor / Coordinator | save an advising student's incomplete schedule as a draft and continue editing it later |
| 75 | 76 | 70 | Advisor / Coordinator | select a chosen course and view its available lecture, tutorial and lab slots with remaining capacities |
| 76 | 77 | 75 | Advisor / Coordinator | assign a student's lecture, tutorial and lab slots for a selected course |
| 77 | 78 | 75 | Advisor / Coordinator | change a student's assigned lecture, tutorial or lab slot |
| 78 | 79 | 61 | Advisor / Coordinator | remove a student's assigned lecture, tutorial or lab slot |
| 79 | 80 | 62, 70, 75 | Advisor / Coordinator | view all validation issues in a draft schedule before processing it |
| 80 | 81 | 78 | Advisor / Coordinator | mark a completed and valid advising schedule as Ready for Student Review |
| 81 | 82 | 79 | Advisor / Coordinator | process a valid advising schedule |
| 82 | 83 | 80 | Advisor / Coordinator | reopen a processed advising schedule and provide a reason |
| 83 | 84 | 72 | Advisor | request extra credit hours for an advising student and specify the courses and requested hours |
| 84 | 85 | 82 | Coordinator | view all extra-hours requests and their details |
| 85 | 86 | 83 | Coordinator | search extra-hours requests using a student ID |
| 86 | 87 | 83 | Coordinator | filter extra-hours requests by requesting Advisor, Coordinator decision, settlement option and settlement status |
| 87 | 88 | 83 | Coordinator | approve or reject an extra-hours request and provide a response note |
| 88 | 89 | 86 | Advising Student | view a Coordinator-approved extra-hours request with its courses, credit hours, price per hour, subtotals and total cost |
| 89 | 90 | 1 | Advising Student | view my wallet balance and wallet transaction history |
| 90 | 91 | 87 | Advising Student | choose to pay an approved extra-hours request now or add its amount to my next university installment |
| 91 | 92 | 88, 89 | Advising Student | choose my wallet or a third-party payment gateway and pay the approved extra-hours amount now |
| 92 | 93 | 89 | Advising Student | confirm that the approved extra-hours amount will be added to my next university installment |
| 93 | 94 | 90 | Advising Student | retry a failed or cancelled third-party gateway payment |
| 94 | 95 | 90, 91 | Advising Student | view and download a payment receipt or deferred-payment confirmation |
| 95 | 96 | 82 | Advising Student / Advisor / Coordinator | view the status and decision history of an extra-hours request |
| 96 | 97 | 90 | Advisor | withdraw an extra-hours request before Coordinator approval |
| 97 | 98 | 90 | Advising Student | view my extra-hours payment and deferred-charge history including each record's settlement option and status |
| 98 | 99 | 90, 91 | Coordinator / Administrator | view a list of extra-hours financial records |
| 99 | 100 | 97 | Coordinator / Administrator | search extra-hours financial records using a student ID, request ID, transaction reference or deferred-charge reference |
| 100 | 101 | 97 | Coordinator / Administrator | filter extra-hours financial records by date, settlement option and status |
| 101 | 102 | 100 | Coordinator / Administrator | view and select an extra-hours financial record from the displayed search or filter results to open its details |
| 102 | 103 | 100 | Coordinator / Administrator | refund a paid extra-hours charge or cancel an unpaid deferred charge for an eligible cancelled request |
| 103 | 104 | 53 | Advisor | create a graduation plan and assign every remaining course to the next Winter, Spring or Summer term |
| 104 | 105 | 102 | Advisor | update a graduation plan that I created while it is still a draft |
| 105 | 106 | 102 | Advisor | delete a graduation plan that I created while it is still a draft |
| 106 | 107 | 102 | Advisor | save an unfinished graduation plan as a private draft |
| 107 | 108 | 102 | Advisor | submit a finalized graduation plan |
| 108 | 109 | 53 | Advisor | request an exit exam for an advising student who has exactly one remaining failed course that cannot be repeated before graduation |
| 109 | 110 | 107 | Coordinator | approve or reject an exit-exam request and provide a response note |
| 110 | 111 | 106 | Advisor / Coordinator | view submitted graduation plans and their statuses |
| 111 | 112 | 109 | Coordinator | filter submitted graduation plans by status, Advisor and submission date |
| 112 | 113 | 109 | Coordinator | search submitted graduation plans using a student ID or Advisor's name or GUC email |
| 113 | 114 | 109 | Coordinator | accept or reject a submitted graduation plan and provide a response note |
| 114 | 115 | 112 | Advising Student | view my accepted graduation plan |
| 115 | 116 | 30 | Advising Student | view the status and Coordinator response for an exit-exam request submitted for me |
| 116 | 117 | 1 | Normal Student / Advising Student | connect my account to a supported third-party calendar using OAuth and synchronize my processed schedule |
| 117 | 118 | 5 | Normal Student / Advising Student | receive notifications about open or completed group-based schedule swaps, advising schedule review and slot-change decisions, schedule processing or reopening, extra-hours decisions, payments, deferred charges, refunds, graduation-plan decisions and exit-exam decisions |
| 118 | 119 | 53 | Advising Student | receive a warning email after remaining on probation for two consecutive semesters |
| 119 | 120 | 5 | Advisor | receive notifications when I am assigned an advising student or when an assigned student submits or withdraws a slot-change request |
| 120 | 121 | 5 | Coordinator | receive notifications when a graduation plan is submitted or when an exit-exam, mandatory-course removal, extra-hours or financial-reversal request requires action |
| 121 | 122 | 6 | Advisor / Coordinator | receive reminders before the advising deadline for assigned schedules that remain open |
| 122 | 123 | 1 | Coordinator | view a pending-work dashboard showing every student's workflow status, blocking step and requests awaiting action, grouped by student type, request type and Advisor |
| 123 | 124 | 1 | Coordinator / Administrator | view the automatically recorded history of schedule processing and reopening actions |
| 124 | 125 | 122 | Coordinator / Administrator | filter the schedule activity history by action type and date range |
| 125 | 126 | 122 | Coordinator / Administrator | search the schedule activity history using a student ID or staff member's name or GUC email |
| 126 | 127 | 122 | Coordinator / Administrator | export the displayed schedule activity history |
| 127 | 128 | 99 | Coordinator / Administrator | export filtered extra-hours financial records |
| 128 | 129 | 18 | Administrator | import multiple course records into the course catalogue from a CSV file |


- **Visibility:** `visible`
- **Used range:** `A1:G130`
- **Dimensions:** 130 rows × 7 columns
- **Merged ranges:** None

Each entry below records one non-empty cell at its original Excel coordinate. Formulas are retained verbatim; where Excel has a cached result available, it is included separately.

| Cell | Value / formula | Cached formula result (if available) | Data type | Hyperlink | Comment |
|---|---|---|---|---|---|
| `A1` | Req. No. |  | s |  |  |
| `B1` | Depends on |  | s |  |  |
| `C1` | As a<br> [stakeholder] |  | s |  |  |
| `D1` | I should be able to<br> [action] |  | s |  |  |
| `E1` | Extra comments / Advising rules you MUST follow |  | s |  |  |
| `F1` | Sprint |  | s |  |  |
| `G1` | Marks |  | s |  |  |
| `A2` | 1 |  | n |  |  |
| `B2` | — |  | s |  |  |
| `C2` | Normal Student / Advising Student / Advisor / Coordinator / Administrator |  | s |  |  |
| `D2` | log in using my GUC email and password |  | s |  |  |
| `E2` | There is no sign-up. Credentials already exist in the database. Advisor, Coordinator and Administrator emails end in @guc.edu.eg. Student emails end in @student.guc.edu.eg. Only active accounts may log in. |  | s |  |  |
| `F2` | 1 |  | n |  |  |
| `G2` | 5 |  | n |  |  |
| `A3` | 2 |  | n |  |  |
| `B3` | 1 |  | n |  |  |
| `C3` | Normal Student / Advising Student / Advisor / Coordinator / Administrator |  | s |  |  |
| `D3` | reset my password using a one-time password sent to my GUC email |  | s |  |  |
| `F3` | 1 |  | n |  |  |
| `G3` | 5 |  | n |  |  |
| `A4` | 3 |  | n |  |  |
| `B4` | 1 |  | n |  |  |
| `C4` | Normal Student / Advising Student / Advisor / Coordinator / Administrator |  | s |  |  |
| `D4` | log out from the system |  | s |  |  |
| `F4` | 1 |  | n |  |  |
| `G4` | 5 |  | n |  |  |
| `A5` | 4 |  | n |  |  |
| `B5` | 1 |  | n |  |  |
| `C5` | Normal Student / Advising Student / Advisor / Coordinator / Administrator |  | s |  |  |
| `D5` | view my profile information applicable to my role |  | s |  |  |
| `E5` | Every user sees their full name, GUC email and role. Student profiles also show student ID, student type, major, current semester, academic standing, assigned Advisor when applicable and schedule status. Each user may view only their own profile. |  | s |  |  |
| `F5` | 1 |  | n |  |  |
| `G5` | 5 |  | n |  |  |
| `A6` | 5 |  | n |  |  |
| `B6` | 1 |  | n |  |  |
| `C6` | Normal Student / Advising Student / Advisor / Coordinator / Administrator |  | s |  |  |
| `D6` | view my in-app notifications and mark them as read |  | s |  |  |
| `F6` | 1 |  | n |  |  |
| `G6` | 5 |  | n |  |  |
| `A7` | 6 |  | n |  |  |
| `B7` | 1 |  | n |  |  |
| `C7` | Coordinator / Administrator |  | s |  |  |
| `D7` | view a list of all GUC students and their current scheduling workflow status |  | s |  |  |
| `E7` | The list includes Normal Students and Advising Students and shows full name, GUC email, student ID, student type, major, current semester, assigned Advisor when applicable, workflow status, blocking step and last update time. The status is calculated from completed workflow actions; Advisors do not manually overwrite it. Normal-student statuses include Schedule Assigned, Swap Request Open, Swap Completed, Swap Withdrawn and Swap Expired. Advising-student statuses include Not Started, Draft, Ready for Student Review, Change Request Pending, Pending Approval, Awaiting Payment Choice, Deferred to Next Installment, Ready to Process, Processed and Reopened. |  | s |  |  |
| `F7` | 1 |  | n |  |  |
| `G7` | 4 |  | n |  |  |
| `A8` | 7 |  | n |  |  |
| `B8` | 6 |  | n |  |  |
| `C8` | Coordinator / Administrator |  | s |  |  |
| `D8` | search for a GUC student using the student ID, full name or GUC email |  | s |  |  |
| `F8` | 1 |  | n |  |  |
| `G8` | 4 |  | n |  |  |
| `A9` | 8 |  | n |  |  |
| `B9` | 6 |  | n |  |  |
| `C9` | Coordinator / Administrator |  | s |  |  |
| `D9` | filter GUC students by student type, assigned Advisor, major, current semester, academic standing, workflow status, blocking step and account status |  | s |  |  |
| `F9` | 1 |  | n |  |  |
| `G9` | 4 |  | n |  |  |
| `A10` | 9 |  | n |  |  |
| `B10` | 6,7 |  | s |  |  |
| `C10` | Coordinator / Administrator |  | s |  |  |
| `D10` | view and select a GUC student from the displayed search or filter results to open the student's details |  | s |  |  |
| `F10` | 1 |  | n |  |  |
| `G10` | 4 |  | n |  |  |
| `A11` | 10 |  | n |  |  |
| `B11` | 9 |  | n |  |  |
| `C11` | Administrator |  | s |  |  |
| `D11` | activate or deactivate a user account |  | s |  |  |
| `E11` | Deactivation prevents login without deleting the user's academic, scheduling or audit history. |  | s |  |  |
| `F11` | 1 |  | n |  |  |
| `G11` | 2 |  | n |  |  |
| `A12` | 11 |  | n |  |  |
| `B12` | 1 |  | n |  |  |
| `C12` | Coordinator |  | s |  |  |
| `D12` | add an advisor using the advisor's GUC email |  | s |  |  |
| `E12` | When a valid email is entered, the advisor's full name is displayed. |  | s |  |  |
| `F12` | 1 |  | n |  |  |
| `G12` | 2 |  | n |  |  |
| `A13` | 12 |  | n |  |  |
| `B13` | 1 |  | n |  |  |
| `C13` | Coordinator |  | s |  |  |
| `D13` | remove an advisor from the advising system using the advisor's GUC email |  | s |  |  |
| `E13` | Removing an advisor does not delete the advisor's previous actions from the schedule activity history. |  | s |  |  |
| `F13` | 1 |  | n |  |  |
| `G13` | 2 |  | n |  |  |
| `A14` | 13 |  | n |  |  |
| `B14` | 2026-11-12T00:00:00 |  | d |  |  |
| `C14` | Advisor |  | s |  |  |
| `D14` | receive an email when I am added to or removed from the advising system |  | s |  |  |
| `F14` | 1 |  | n |  |  |
| `G14` | 2 |  | n |  |  |
| `A15` | 14 |  | n |  |  |
| `B15` | 11 |  | n |  |  |
| `C15` | Coordinator |  | s |  |  |
| `D15` | assign or reassign an advisor to an advising student |  | s |  |  |
| `E15` | Reassignment preserves the student's schedule, requests, plans and advisor history. |  | s |  |  |
| `F15` | 1 |  | n |  |  |
| `G15` | 2 |  | n |  |  |
| `A16` | 15 |  | n |  |  |
| `B16` | 14 |  | n |  |  |
| `C16` | Advising Student |  | s |  |  |
| `D16` | view the name and GUC email of my assigned advisor |  | s |  |  |
| `F16` | 1 |  | n |  |  |
| `G16` | 2 |  | n |  |  |
| `A17` | 16 |  | n |  |  |
| `B17` | 1 |  | n |  |  |
| `C17` | Administrator |  | s |  |  |
| `D17` | create an academic term and define its registration and advising-season dates |  | s |  |  |
| `E17` | The dates include the term start and end, teaching start and end, advising deadline and normal-student whole-schedule-swap deadline. Affected actions are blocked after their applicable deadline. |  | s |  |  |
| `F17` | 1 |  | n |  |  |
| `G17` | 2 |  | n |  |  |
| `A18` | 17 |  | n |  |  |
| `B18` | 16 |  | n |  |  |
| `C18` | Administrator |  | s |  |  |
| `D18` | update an academic term and its registration and advising-season dates |  | s |  |  |
| `E18` | The dates include the term start and end, teaching start and end, advising deadline and normal-student whole-schedule-swap deadline. Affected actions are blocked after their applicable deadline. |  | s |  |  |
| `F18` | 1 |  | n |  |  |
| `G18` | 2 |  | n |  |  |
| `A19` | 18 |  | n |  |  |
| `B19` | 1 |  | n |  |  |
| `C19` | Administrator |  | s |  |  |
| `D19` | create a course in the course catalogue |  | s |  |  |
| `E19` | Each course includes its code, name, credit hours, course type (core, elective, huma), faculty/major, recommended semester, offering season and prerequisites. Electives are managed through the same course catalogue. Refer to the MET and DMET Curriculum sheet. |  | s |  |  |
| `F19` | 1 |  | n |  |  |
| `G19` | 2 |  | n |  |  |
| `A20` | 19 |  | n |  |  |
| `B20` | 1 |  | n |  |  |
| `C20` | Administrator |  | s |  |  |
| `D20` | view the course catalogue and the details of each course |  | s |  |  |
| `E20` | Each course includes its code, name, credit hours, course type (core, elective, huma),faculty/major, recommended semester, offering season and prerequisites. Electives are managed through the same course catalogue. Refer to the MET and DMET Curriculum sheet. |  | s |  |  |
| `F20` | 1 |  | n |  |  |
| `G20` | 2 |  | n |  |  |
| `A21` | 20 |  | n |  |  |
| `B21` | 19 |  | n |  |  |
| `C21` | Administrator |  | s |  |  |
| `D21` | update a course in the course catalogue |  | s |  |  |
| `E21` | Each course includes its code, name, credit hours, course type (core, elective, huma), faculty/major, recommended semester, offering season and prerequisites. Electives are managed through the same course catalogue. Refer to the MET and DMET Curriculum sheet. |  | s |  |  |
| `F21` | 1 |  | n |  |  |
| `G21` | 2 |  | n |  |  |
| `A22` | 21 |  | n |  |  |
| `B22` | 19 |  | n |  |  |
| `C22` | Administrator |  | s |  |  |
| `D22` | delete a course from the course catalogue |  | s |  |  |
| `F22` | 1 |  | n |  |  |
| `G22` | 2 |  | n |  |  |
| `A23` | 22 |  | n |  |  |
| `B23` | 16, 18 |  | s |  |  |
| `C23` | Administrator |  | s |  |  |
| `D23` | create a course offering and its lecture, tutorial and lab slots |  | s |  |  |
| `E23` | A course offering is a catalogue course delivered in one academic term. It includes the academic year and term, assigned instructor(s), eligible major/semester groups, publication status, and all lecture, tutorial and lab groups. Every group records its type, group number, day, start and end times, room, maximum capacity, assigned-student count and system-calculated remaining capacity. A course without a published offering in the selected term cannot be scheduled. Refer to the MET and DMET Curriculum sheet. |  | s |  |  |
| `F23` | 1 |  | n |  |  |
| `G23` | 2 |  | n |  |  |
| `A24` | 23 |  | n |  |  |
| `B24` | 1 |  | n |  |  |
| `C24` | Administrator |  | s |  |  |
| `D24` | view course offerings for an academic term and select an offering to view all of its details and slots |  | s |  |  |
| `E24` | A course offering is a catalogue course delivered in one academic term. It includes the academic year and term, assigned instructor(s), eligible major/semester groups, publication status, and all lecture, tutorial and lab groups. Every group records its type, group number, day, start and end times, room, maximum capacity, assigned-student count and system-calculated remaining capacity. A course without a published offering in the selected term cannot be scheduled. Refer to the MET and DMET Curriculum sheet. |  | s |  |  |
| `F24` | 1 |  | n |  |  |
| `G24` | 2 |  | n |  |  |
| `A25` | 24 |  | n |  |  |
| `B25` | 16, 23 |  | s |  |  |
| `C25` | Administrator |  | s |  |  |
| `D25` | duplicate course offerings from a selected previous Winter, Spring or Summer term into a target academic term |  | s |  |  |
| `E25` | The Administrator selects the source academic year and season and an existing target term. The system copies the offered courses, assigned instructors, eligible major and semester groups, and lecture, tutorial and lab group structures including their days, times, rooms and maximum capacities. Every copy is created as an unpublished draft in the target term. Do not copy enrolled students, assigned-student counts, remaining-capacity values, schedule assignments, swap or change requests, publication status or activity history. Recalculate remaining capacity from the copied maximum capacity, flag room or instructor conflicts, and skip rather than overwrite any course offering that already exists in the target term. The Administrator must review and publish the copied offerings before scheduling uses them. |  | s |  |  |
| `F25` | 2 |  | n |  |  |
| `G25` | 2 |  | n |  |  |
| `A26` | 25 |  | n |  |  |
| `B26` | 23 |  | n |  |  |
| `C26` | Administrator |  | s |  |  |
| `D26` | update a course offering or one of its lecture, tutorial or lab slots |  | s |  |  |
| `E26` | A course offering is a catalogue course delivered in one academic term. It includes the academic year and term, assigned instructor(s), eligible major/semester groups, publication status, and all lecture, tutorial and lab groups. Every group records its type, group number, day, start and end times, room, maximum capacity, assigned-student count and system-calculated remaining capacity. A course without a published offering in the selected term cannot be scheduled. Updating a slot must not create a timetable conflict or reduce capacity below its assigned-student count. Refer to the MET and DMET Curriculum sheet. |  | s |  |  |
| `F26` | 1 |  | n |  |  |
| `G26` | 2 |  | n |  |  |
| `A27` | 26 |  | n |  |  |
| `B27` | 23 |  | n |  |  |
| `C27` | Administrator |  | s |  |  |
| `D27` | delete a course offering or one of its lecture, tutorial or lab slots |  | s |  |  |
| `E27` | A course offering is a catalogue course delivered in one academic term. It includes the academic year and term, assigned instructor(s), eligible major/semester groups, publication status, and all lecture, tutorial and lab groups. Every group records its type, group number, day, start and end times, room, maximum capacity, assigned-student count and system-calculated remaining capacity. A course without a published offering in the selected term cannot be scheduled. An offering or slot with assigned students cannot be deleted until those assignments are moved or removed. Refer to the MET and DMET Curriculum sheet. |  | s |  |  |
| `F27` | 1 |  | n |  |  |
| `G27` | 2 |  | n |  |  |
| `A28` | 27 |  | n |  |  |
| `B28` | 16,26 |  | s |  |  |
| `C28` | Administrator |  | s |  |  |
| `D28` | publish or unpublish course offerings for a term |  | s |  |  |
| `E28` | Only published offerings appear during schedule creation, graduation planning or slot-change requests. Unpublishing is blocked when it would invalidate an active or processed schedule. |  | s |  |  |
| `F28` | 1 |  | n |  |  |
| `G28` | 2 |  | n |  |  |
| `A29` | 28 |  | n |  |  |
| `B29` | 26 |  | n |  |  |
| `C29` | Coordinator |  | s |  |  |
| `D29` | create a standard schedule template for normal students by major, semester and study group |  | s |  |  |
| `F29` | 1 |  | n |  |  |
| `G29` | 2 |  | n |  |  |
| `A30` | 29 |  | n |  |  |
| `B30` | 27 |  | n |  |  |
| `C30` | Coordinator |  | s |  |  |
| `D30` | update a standard schedule template for normal students by major, semester and study group |  | s |  |  |
| `F30` | 1 |  | n |  |  |
| `G30` | 2 |  | n |  |  |
| `A31` | 30 |  | n |  |  |
| `B31` | 27 |  | n |  |  |
| `C31` | Coordinator |  | s |  |  |
| `D31` | assign or reassign normal students to a standard schedule group |  | s |  |  |
| `E31` | A student's processed schedule is created from the assigned group's published template. |  | s |  |  |
| `F31` | 1 |  | n |  |  |
| `G31` | 2 |  | n |  |  |
| `A32` | 31 |  | n |  |  |
| `B32` | 1 |  | n |  |  |
| `C32` | Normal Student / Advising Student / Advisor / Coordinator / Administrator |  | s |  |  |
| `D32` | view a student's current weekly schedule including course code, course name, lecture, tutorial and lab times and locations |  | s |  |  |
| `E32` | A Normal Student may view only their own processed standard schedule. An Advising Student may view their own completed draft after an Advisor or Coordinator marks it Ready for Student Review, and may continue to view the final processed schedule. A completed draft has every required course and lecture, tutorial and lab slot assigned, has no blocking validation issue, and is not yet final. Incomplete drafts remain hidden from the student. Advisors and Coordinators may view an advising student's draft, review-ready or processed schedule, and Administrators have read-only access. The schedule is displayed as a weekly calendar and shows days off. |  | s |  |  |
| `F32` | 1 |  | n |  |  |
| `G32` | 5 |  | n |  |  |
| `A33` | 32 |  | n |  |  |
| `B33` | 30 |  | n |  |  |
| `C33` | Normal Student / Advising Student |  | s |  |  |
| `D33` | view my registered courses, the credit hours of each course and my total registered credit hours |  | s |  |  |
| `F33` | 1 |  | n |  |  |
| `G33` | 2 |  | n |  |  |
| `A34` | 33 |  | n |  |  |
| `B34` | 30 |  | n |  |  |
| `C34` | Normal Student / Advising Student |  | s |  |  |
| `D34` | select a registered course and view its assigned lecture, tutorial and lab details |  | s |  |  |
| `F34` | 1 |  | n |  |  |
| `G34` | 2 |  | n |  |  |
| `A35` | 34 |  | n |  |  |
| `B35` | 30, 31 |  | s |  |  |
| `C35` | Normal Student |  | s |  |  |
| `D35` | view eligible destination group numbers and their complete weekly schedules for a whole-schedule swap |  | s |  |  |
| `E35` | Show only standard schedule groups for the same term whose registered course-code set exactly matches the student's subjects, with no additional or missing subject. Display each group number and its complete lecture, tutorial and lab schedule. |  | s |  |  |
| `F35` | 1 |  | n |  |  |
| `G35` | 2 |  | n |  |  |
| `A36` | 35 |  | n |  |  |
| `B36` | 31,34 |  | s |  |  |
| `C36` | Normal Student |  | s |  |  |
| `D36` | submit a whole-schedule swap request by selecting one or more desired group numbers before the deadline |  | s |  |  |
| `E36` | The system auto-populates the student's current group number and complete current schedule from the processed record; the student cannot edit them. The student selects one or more eligible desired groups and may have only one active swap request. |  | s |  |  |
| `F36` | 2 |  | n |  |  |
| `G36` | 2 |  | n |  |  |
| `A37` | 36 |  | n |  |  |
| `B37` | 30, 31 |  | s |  |  |
| `C37` | Normal Student |  | s |  |  |
| `D37` | view open whole-schedule swap requests that I am eligible to complete |  | s |  |  |
| `E37` | A request is visible only when the viewer's current group is one of the requester's desired groups, both students have the exact same registered course-code set and term, and both schedules are processed. Show the requester's current group, complete schedule and desired group options, but do not reveal the requester's identity. |  | s |  |  |
| `F37` | 2 |  | n |  |  |
| `G37` | 2 |  | n |  |  |
| `A38` | 37 |  | n |  |  |
| `B38` | 35 |  | n |  |  |
| `C38` | Normal Student |  | s |  |  |
| `D38` | complete an eligible open whole-schedule swap request and move into the requester's current group |  | s |  |  |
| `E38` | Immediately before completion, revalidate the deadline, request status, desired-group membership, exact subject match, term and both processed schedules. Then atomically exchange the two students' group assignments and every lecture, tutorial and lab slot. Do not apply a partial swap or change either student's registered subjects. Only the first valid completion may succeed. |  | s |  |  |
| `F38` | 2 |  | n |  |  |
| `G38` | 2 |  | n |  |  |
| `A39` | 38 |  | n |  |  |
| `B39` | 34 |  | n |  |  |
| `C39` | Normal Student |  | s |  |  |
| `D39` | view my submitted or completed whole-schedule swap requests, their group details and statuses |  | s |  |  |
| `E39` | Statuses are Open, Completed, Withdrawn and Expired. |  | s |  |  |
| `F39` | 2 |  | n |  |  |
| `G39` | 2 |  | n |  |  |
| `A40` | 39 |  | n |  |  |
| `B40` | 16, 32, 79 |  | s |  |  |
| `C40` | Normal Student |  | s |  |  |
| `D40` | withdraw my own open whole-schedule swap request |  | s |  |  |
| `E40` | A completed, withdrawn or expired request cannot be withdrawn. |  | s |  |  |
| `F40` | 2 |  | n |  |  |
| `G40` | 2 |  | n |  |  |
| `A41` | 40 |  | n |  |  |
| `B41` | 30, 32 |  | s |  |  |
| `C41` | Advising Student |  | s |  |  |
| `D41` | request a change to one assigned lecture, tutorial or lab slot in my completed schedule before it is processed and include an optional preference note |  | s |  |  |
| `E41` | This action is available only while the completed schedule is Ready for Student Review and before the advising deadline. The request identifies the course, component type and current slot. The preference note may mention a preferred group or day. The student cannot directly change the slot. |  | s |  |  |
| `F41` | 2 |  | n |  |  |
| `G41` | 2 |  | n |  |  |
| `A42` | 41 |  | n |  |  |
| `B42` | 39 |  | n |  |  |
| `C42` | Advising Student |  | s |  |  |
| `D42` | view my slot-change requests, their statuses and the Advisor or Coordinator response |  | s |  |  |
| `E42` | Statuses are Pending, Approved, Rejected and Withdrawn. The response identifies any approved replacement slot. |  | s |  |  |
| `F42` | 2 |  | n |  |  |
| `G42` | 2 |  | n |  |  |
| `A43` | 42 |  | n |  |  |
| `B43` | 39 |  | n |  |  |
| `C43` | Advising Student |  | s |  |  |
| `D43` | withdraw my pending slot-change request |  | s |  |  |
| `E43` | Only a Pending request may be withdrawn. A request that has already been approved, rejected or withdrawn cannot be withdrawn again. |  | s |  |  |
| `F43` | 2 |  | n |  |  |
| `G43` | 2 |  | n |  |  |
| `A44` | 43 |  | n |  |  |
| `B44` | 39 |  | n |  |  |
| `C44` | Advisor / Coordinator |  | s |  |  |
| `D44` | view a list of advising-student slot-change requests |  | s |  |  |
| `E44` | An Advisor sees requests from assigned advising students. A Coordinator may see all advising-student requests. |  | s |  |  |
| `F44` | 2 |  | n |  |  |
| `G44` | 2 |  | n |  |  |
| `A45` | 44 |  | n |  |  |
| `B45` | 42 |  | n |  |  |
| `C45` | Advisor / Coordinator |  | s |  |  |
| `D45` | search advising-student slot-change requests using a student ID, student name or course code |  | s |  |  |
| `F45` | 2 |  | n |  |  |
| `G45` | 4 |  | n |  |  |
| `A46` | 45 |  | n |  |  |
| `B46` | 42 |  | n |  |  |
| `C46` | Advisor / Coordinator |  | s |  |  |
| `D46` | filter advising-student slot-change requests by request status, Advisor, course and submission date |  | s |  |  |
| `F46` | 2 |  | n |  |  |
| `G46` | 4 |  | n |  |  |
| `A47` | 46 |  | n |  |  |
| `B47` | 42, 43, 44 |  | s |  |  |
| `C47` | Advisor / Coordinator |  | s |  |  |
| `D47` | view and select an advising-student slot-change request from the displayed search or filter results to open its details |  | s |  |  |
| `F47` | 2 |  | n |  |  |
| `G47` | 2 |  | n |  |  |
| `A48` | 47 |  | n |  |  |
| `B48` | 45 |  | n |  |  |
| `C48` | Advisor / Coordinator |  | s |  |  |
| `D48` | compare the student's current slot with available alternatives, remaining seats and timetable clashes |  | s |  |  |
| `F48` | 2 |  | n |  |  |
| `G48` | 4 |  | n |  |  |
| `A49` | 48 |  | n |  |  |
| `B49` | 46 |  | n |  |  |
| `C49` | Advisor / Coordinator |  | s |  |  |
| `D49` | approve or reject an advising-student slot-change request and provide an optional response note |  | s |  |  |
| `E49` | Approval selects the exact replacement slot. Revalidate capacity and timetable clashes, then update the completed schedule and both slot capacities atomically so the same final seat cannot be assigned twice. The schedule remains Ready for Student Review until all pending requests are resolved and it is processed. |  | s |  |  |
| `F49` | 2 |  | n |  |  |
| `G49` | 4 |  | n |  |  |
| `A50` | 49 |  | n |  |  |
| `B50` | 30 |  | n |  |  |
| `C50` | Normal Student / Advising Student |  | s |  |  |
| `D50` | download or print my processed schedule |  | s |  |  |
| `F50` | 1 |  | n |  |  |
| `G50` | 2 |  | n |  |  |
| `A51` | 50 |  | n |  |  |
| `B51` | 1 |  | n |  |  |
| `C51` | Advisor |  | s |  |  |
| `D51` | view a list of advising students |  | s |  |  |
| `E51` | Advisors can view all advising students, including students assigned to other Advisors. Show each student's assigned Advisor, workflow status, blocking step and last update time. Student IDs use the XX-XXXX format, for example 64-12345. |  | s |  |  |
| `F51` | 1 |  | n |  |  |
| `G51` | 2 |  | n |  |  |
| `A52` | 51 |  | n |  |  |
| `B52` | 49 |  | n |  |  |
| `C52` | Advisor |  | s |  |  |
| `D52` | search for an advising student using the student ID, full name or GUC email |  | s |  |  |
| `E52` | Search covers all advising students. Student IDs use the XX-XXXX format, for example 64-12345. |  | s |  |  |
| `F52` | 1 |  | n |  |  |
| `G52` | 2 |  | n |  |  |
| `A53` | 52 |  | n |  |  |
| `B53` | 49 |  | n |  |  |
| `C53` | Advisor |  | s |  |  |
| `D53` | filter advising students by Advisor, major, advising reason, schedule status and pending-request type |  | s |  |  |
| `E53` | Filters may be combined and cleared. An Advisor can choose themselves in the Advisor filter to display 'My assigned students', but may also view students assigned to other Advisors. |  | s |  |  |
| `F53` | 1 |  | n |  |  |
| `G53` | 2 |  | n |  |  |
| `A54` | 53 |  | n |  |  |
| `B54` | 49, 50, 51 |  | s |  |  |
| `C54` | Advisor |  | s |  |  |
| `D54` | view and select an advising student from the displayed search or filter results to open the student's advising details |  | s |  |  |
| `E54` | Any Advisor may open a student from the displayed results to view the academic and advising information permitted by the remaining requirements. |  | s |  |  |
| `F54` | 1 |  | n |  |  |
| `G54` | 2 |  | n |  |  |
| `A55` | 54 |  | n |  |  |
| `B55` | 1 |  | n |  |  |
| `C55` | Advising Student / Advisor / Coordinator |  | s |  |  |
| `D55` | view a student's academic history organized into completed courses with grades, current courses and remaining courses |  | s |  |  |
| `E55` | Show the student's Advisor, major, GPA, completed hours and current semester. Every remaining course shows its credit hours, prerequisites and offering season. An Advising Student may view only their own academic history. Advisors and Coordinators may view any advising student. |  | s |  |  |
| `F55` | 1 |  | n |  |  |
| `G55` | 3 |  | n |  |  |
| `A56` | 55 |  | n |  |  |
| `B56` | 53 |  | n |  |  |
| `C56` | Advising Student / Advisor / Coordinator |  | s |  |  |
| `D56` | select an attended academic year and view the corresponding transcript |  | s |  |  |
| `E56` | The transcript includes Winter, Spring, Summer, first-makeup and second-makeup results where applicable. An Advising Student may view only their own transcript. |  | s |  |  |
| `F56` | 1 |  | n |  |  |
| `G56` | 3 |  | n |  |  |
| `A57` | 56 |  | n |  |  |
| `B57` | 54 |  | n |  |  |
| `C57` | Advising Student / Advisor / Coordinator |  | s |  |  |
| `D57` | download the displayed transcript as a PDF |  | s |  |  |
| `E57` | An Advising Student may download only their own transcript. |  | s |  |  |
| `F57` | 1 |  | n |  |  |
| `G57` | 3 |  | n |  |  |
| `A58` | 57 |  | n |  |  |
| `B58` | 31 |  | n |  |  |
| `C58` | Advising Student |  | s |  |  |
| `D58` | submit or update my scheduling preferences before the advising deadline |  | s |  |  |
| `E58` | Preferences may include preferred or avoided days, preferred or avoided time ranges, preferred groups, desired days off and an optional note. The student may rank preferences by priority. Preferences are not guaranteed and cannot override mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules. |  | s |  |  |
| `F58` | 1 |  | n |  |  |
| `G58` | 2 |  | n |  |  |
| `A59` | 58 |  | n |  |  |
| `B59` | 52, 57 |  | s |  |  |
| `C59` | Advisor / Coordinator |  | s |  |  |
| `D59` | view an advising student's submitted scheduling preferences while creating or updating the draft schedule |  | s |  |  |
| `E59` | Show the latest submitted preferences, their priority order and last update time. The Advisor or Coordinator may satisfy them when feasible but must preserve all academic and scheduling rules. A student who submitted no preferences may still receive a schedule. |  | s |  |  |
| `F59` | 1 |  | n |  |  |
| `G59` | 2 |  | n |  |  |
| `A60` | 59 |  | n |  |  |
| `B60` | 58,61 |  | s |  |  |
| `C60` | Advisor / Coordinator / Administrator |  | s |  |  |
| `D60` | view an advising student's advising reason, system-calculated credit-hour allowance, schedule status and bachelor-project eligibility |  | s |  |  |
| `E60` | Advising reasons are probation, more than two failed courses in a season, unattended courses, undeclared CS or DMET major, or transfer from another major/university. Standard allowances are 34 hours for semesters 3-4, 30 for semesters 5-6, 28 for semester 7, and 24 from semester 8 onward. On the GUC scale, probation is GPA 3.70 or above; probation students receive 25% less hours than normal student (any decimal points to be rounded up) hours and cannot receive an increase. Workflow status is calculated automatically from the student's draft, pending approvals, settlement decision and processing actions; it is not manually selected by an Advisor. Bachelor-project eligibility requires completion of all courses from semesters 1-6 and all English courses including RPW. A student with only one or two failed courses from semesters 1-6 remains eligible if all English courses including RPW are complete. |  | s |  |  |
| `F60` | 2 |  | n |  |  |
| `G60` | 3 |  | n |  |  |
| `A61` | 60 |  | n |  |  |
| `B61` | 58 |  | n |  |  |
| `C61` | Advisor / Coordinator |  | s |  |  |
| `D61` | add the bachelor project to an eligible student's schedule and select whether it will be taken in Winter or Spring |  | s |  |  |
| `E61` | A bachelor student may take up to four courses with the project: at most two core courses and two humanities. Humanities are German courses, Seminar, Introduction to Management and Project Management. These courses are treated as extra hours and follow the extra-hours approval and payment flow. |  | s |  |  |
| `F61` | 2 |  | n |  |  |
| `G61` | 4 |  | n |  |  |
| `A62` | 61 |  | n |  |  |
| `B62` | 53 |  | n |  |  |
| `C62` | Advisor / Coordinator |  | s |  |  |
| `D62` | view an advising student's failed and unattended courses as mandatory-course candidates |  | s |  |  |
| `E62` | Failed and unattended courses are mandatory unless an approved removal applies. |  | s |  |  |
| `F62` | 1 |  | n |  |  |
| `G62` | 2 |  | n |  |  |
| `A63` | 62 |  | n |  |  |
| `B63` | 52, 58 |  | s |  |  |
| `C63` | Advisor / Coordinator |  | s |  |  |
| `D63` | create an open draft schedule for an advising student |  | s |  |  |
| `E63` | Display any submitted scheduling preferences while the draft is created. Preferences are optional and their absence does not block schedule creation. |  | s |  |  |
| `F63` | 2 |  | n |  |  |
| `G63` | 4 |  | n |  |  |
| `A64` | 63 |  | n |  |  |
| `B64` | 60, 61 |  | s |  |  |
| `C64` | Advisor / Coordinator |  | s |  |  |
| `D64` | select the mandatory courses to include in an advising student's schedule |  | s |  |  |
| `E64` | Mandatory courses are selected before other courses and consume the student's available credit hours. If mandatory courses consume all allowed hours, no other course may be added without approved extra hours. |  | s |  |  |
| `F64` | 2 |  | n |  |  |
| `G64` | 2 |  | n |  |  |
| `A65` | 64 |  | n |  |  |
| `B65` | 60 |  | n |  |  |
| `C65` | Advisor |  | s |  |  |
| `D65` | request the removal of a mandatory course and provide the reason |  | s |  |  |
| `E65` | Valid cases include an incorrect mandatory designation due to first- or second-makeup eligibility, or deferral when the student completed more than 157 hours or would otherwise take restricted pairs of CS, Math or Physics courses in the same term. Students always receive a first makeup. A second makeup is available only when the student has one or two failed courses. |  | s |  |  |
| `F65` | 2 |  | n |  |  |
| `G65` | 2 |  | n |  |  |
| `A66` | 65 |  | n |  |  |
| `B66` | 63 |  | n |  |  |
| `C66` | Coordinator |  | s |  |  |
| `D66` | view a list of mandatory-course removal requests |  | s |  |  |
| `F66` | 2 |  | n |  |  |
| `G66` | 2 |  | n |  |  |
| `A67` | 66 |  | n |  |  |
| `B67` | 64 |  | n |  |  |
| `C67` | Coordinator |  | s |  |  |
| `D67` | search mandatory-course removal requests using a student ID, course code or Advisor's name or GUC email |  | s |  |  |
| `F67` | 2 |  | n |  |  |
| `G67` | 2 |  | n |  |  |
| `A68` | 67 |  | n |  |  |
| `B68` | 64 |  | n |  |  |
| `C68` | Coordinator |  | s |  |  |
| `D68` | filter mandatory-course removal requests by Advisor, request status and submission date |  | s |  |  |
| `F68` | 2 |  | n |  |  |
| `G68` | 2 |  | n |  |  |
| `A69` | 68 |  | n |  |  |
| `B69` | 64, 65, 66 |  | s |  |  |
| `C69` | Coordinator |  | s |  |  |
| `D69` | view and select a mandatory-course removal request from the displayed search or filter results to open its details |  | s |  |  |
| `F69` | 2 |  | n |  |  |
| `G69` | 2 |  | n |  |  |
| `A70` | 69 |  | n |  |  |
| `B70` | 70 |  | n |  |  |
| `C70` | Coordinator |  | s |  |  |
| `D70` | approve or reject a mandatory-course removal request and provide a response note |  | s |  |  |
| `E70` | Approval removes the course from the mandatory list and any unprocessed draft schedule. Rejection leaves it mandatory. |  | s |  |  |
| `F70` | 2 |  | n |  |  |
| `G70` | 2 |  | n |  |  |
| `A71` | 70 |  | n |  |  |
| `B71` | 61, 62 |  | s |  |  |
| `C71` | Advisor / Coordinator |  | s |  |  |
| `D71` | view the other courses an advising student is eligible to take in the selected term |  | s |  |  |
| `E71` | Exclude completed courses, courses with unmet prerequisites and courses not offered in the selected season. Eligibility follows the student's semester progression and published course offerings. |  | s |  |  |
| `F71` | 2 |  | n |  |  |
| `G71` | 2 |  | n |  |  |
| `A72` | 71 |  | n |  |  |
| `B72` | 69 |  | n |  |  |
| `C72` | Advisor / Coordinator |  | s |  |  |
| `D72` | add an eligible non-mandatory course to an advising student's draft schedule |  | s |  |  |
| `F72` | 2 |  | n |  |  |
| `G72` | 4 |  | n |  |  |
| `A73` | 72 |  | n |  |  |
| `B73` | 61 |  | n |  |  |
| `C73` | Advisor / Coordinator |  | s |  |  |
| `D73` | remove a non-mandatory course from an advising student's draft schedule |  | s |  |  |
| `F73` | 2 |  | n |  |  |
| `G73` | 4 |  | n |  |  |
| `A74` | 73 |  | n |  |  |
| `B74` | 62, 70 |  | s |  |  |
| `C74` | Advisor / Coordinator |  | s |  |  |
| `D74` | view the selected, allowed, extra and remaining credit hours while building an advising student's schedule |  | s |  |  |
| `F74` | 2 |  | n |  |  |
| `G74` | 2 |  | n |  |  |
| `A75` | 74 |  | n |  |  |
| `B75` | 26,61 |  | s |  |  |
| `C75` | Advisor / Coordinator |  | s |  |  |
| `D75` | save an advising student's incomplete schedule as a draft and continue editing it later |  | s |  |  |
| `F75` | 2 |  | n |  |  |
| `G75` | 4 |  | n |  |  |
| `A76` | 75 |  | n |  |  |
| `B76` | 70 |  | n |  |  |
| `C76` | Advisor / Coordinator |  | s |  |  |
| `D76` | select a chosen course and view its available lecture, tutorial and lab slots with remaining capacities |  | s |  |  |
| `F76` | 2 |  | n |  |  |
| `G76` | 4 |  | n |  |  |
| `A77` | 76 |  | n |  |  |
| `B77` | 75 |  | n |  |  |
| `C77` | Advisor / Coordinator |  | s |  |  |
| `D77` | assign a student's lecture, tutorial and lab slots for a selected course |  | s |  |  |
| `E77` | The action must prevent overlapping slots and must update remaining capacity atomically so two users cannot take the same final seat. |  | s |  |  |
| `F77` | 2 |  | n |  |  |
| `G77` | 4 |  | n |  |  |
| `A78` | 77 |  | n |  |  |
| `B78` | 75 |  | n |  |  |
| `C78` | Advisor / Coordinator |  | s |  |  |
| `D78` | change a student's assigned lecture, tutorial or lab slot |  | s |  |  |
| `E78` | The action must prevent overlapping slots and must update remaining capacity atomically so two users cannot take the same final seat. |  | s |  |  |
| `F78` | 2 |  | n |  |  |
| `G78` | 4 |  | n |  |  |
| `A79` | 78 |  | n |  |  |
| `B79` | 61 |  | n |  |  |
| `C79` | Advisor / Coordinator |  | s |  |  |
| `D79` | remove a student's assigned lecture, tutorial or lab slot |  | s |  |  |
| `E79` | The action must prevent overlapping slots and must update remaining capacity atomically so two users cannot take the same final seat. |  | s |  |  |
| `F79` | 2 |  | n |  |  |
| `G79` | 4 |  | n |  |  |
| `A80` | 79 |  | n |  |  |
| `B80` | 62, 70, 75 |  | s |  |  |
| `C80` | Advisor / Coordinator |  | s |  |  |
| `D80` | view all validation issues in a draft schedule before processing it |  | s |  |  |
| `E80` | Validation covers missing mandatory courses, missing required slots, prerequisites, unpublished offerings, timetable clashes, capacity and allowed or approved credit hours. |  | s |  |  |
| `F80` | 2 |  | n |  |  |
| `G80` | 2 |  | n |  |  |
| `A81` | 80 |  | n |  |  |
| `B81` | 78 |  | n |  |  |
| `C81` | Advisor / Coordinator |  | s |  |  |
| `D81` | mark a completed and valid advising schedule as Ready for Student Review |  | s |  |  |
| `E81` | The action is allowed only when every required course and lecture, tutorial and lab slot is assigned and no blocking validation issue remains. It gives the Advising Student read-only access to the completed schedule and enables pre-processing slot-change requests. |  | s |  |  |
| `F81` | 2 |  | n |  |  |
| `G81` | 4 |  | n |  |  |
| `A82` | 81 |  | n |  |  |
| `B82` | 79 |  | n |  |  |
| `C82` | Advisor / Coordinator |  | s |  |  |
| `D82` | process a valid advising schedule |  | s |  |  |
| `E82` | Processing finalizes the schedule. It is blocked while any slot-change request is Pending or while a required approval or payment choice remains unresolved. After processing, the student may view and download the final schedule but cannot submit a new pre-processing slot-change request. |  | s |  |  |
| `F82` | 2 |  | n |  |  |
| `G82` | 4 |  | n |  |  |
| `A83` | 82 |  | n |  |  |
| `B83` | 80 |  | n |  |  |
| `C83` | Advisor / Coordinator |  | s |  |  |
| `D83` | reopen a processed advising schedule and provide a reason |  | s |  |  |
| `E83` | Reopening returns the schedule to Draft status and hides it from the student until it is completed, validated and marked Ready for Student Review again. A reason is required. |  | s |  |  |
| `F83` | 2 |  | n |  |  |
| `G83` | 4 |  | n |  |  |
| `A84` | 83 |  | n |  |  |
| `B84` | 72 |  | n |  |  |
| `C84` | Advisor |  | s |  |  |
| `D84` | request extra credit hours for an advising student and specify the courses and requested hours |  | s |  |  |
| `E84` | Probation students cannot receive extra hours. Other students may not exceed 34 total hours. A student not graduating within one year may add at most three hours above the standard allowance. A student graduating within one year may add hours up to the 34-hour maximum. Repeated-course hours cost EGP 1,000 each; new-course hours cost EGP 800 each. |  | s |  |  |
| `F84` | 2 |  | n |  |  |
| `G84` | 2 |  | n |  |  |
| `A85` | 84 |  | n |  |  |
| `B85` | 82 |  | n |  |  |
| `C85` | Coordinator |  | s |  |  |
| `D85` | view all extra-hours requests and their details |  | s |  |  |
| `E85` | Each request shows the student, requesting Advisor, requested courses and hours, eligibility checks, itemized cost, Coordinator decision, settlement status and submission date. |  | s |  |  |
| `F85` | 2 |  | n |  |  |
| `G85` | 2 |  | n |  |  |
| `A86` | 85 |  | n |  |  |
| `B86` | 83 |  | n |  |  |
| `C86` | Coordinator |  | s |  |  |
| `D86` | search extra-hours requests using a student ID |  | s |  |  |
| `F86` | 2 |  | n |  |  |
| `G86` | 2 |  | n |  |  |
| `A87` | 86 |  | n |  |  |
| `B87` | 83 |  | n |  |  |
| `C87` | Coordinator |  | s |  |  |
| `D87` | filter extra-hours requests by requesting Advisor, Coordinator decision, settlement option and settlement status |  | s |  |  |
| `F87` | 2 |  | n |  |  |
| `G87` | 2 |  | n |  |  |
| `A88` | 87 |  | n |  |  |
| `B88` | 83 |  | n |  |  |
| `C88` | Coordinator |  | s |  |  |
| `D88` | approve or reject an extra-hours request and provide a response note |  | s |  |  |
| `E88` | Approval confirms the eligibility rules and itemized cost, then makes the request available for the student to settle. Approval alone does not activate the extra hours or add the courses to the usable schedule. |  | s |  |  |
| `F88` | 2 |  | n |  |  |
| `G88` | 2 |  | n |  |  |
| `A89` | 88 |  | n |  |  |
| `B89` | 86 |  | n |  |  |
| `C89` | Advising Student |  | s |  |  |
| `D89` | view a Coordinator-approved extra-hours request with its courses, credit hours, price per hour, subtotals and total cost |  | s |  |  |
| `F89` | 2 |  | n |  |  |
| `G89` | 2 |  | n |  |  |
| `A90` | 89 |  | n |  |  |
| `B90` | 1 |  | n |  |  |
| `C90` | Advising Student |  | s |  |  |
| `D90` | view my wallet balance and wallet transaction history |  | s |  |  |
| `E90` | The history shows refund credits and payment debits with the amount, date, related request or payment, and resulting balance. |  | s |  |  |
| `F90` | 1 |  | n |  |  |
| `G90` | 2 |  | n |  |  |
| `A91` | 90 |  | n |  |  |
| `B91` | 87 |  | n |  |  |
| `C91` | Advising Student |  | s |  |  |
| `D91` | choose to pay an approved extra-hours request now or add its amount to my next university installment |  | s |  |  |
| `E91` | The request remains Awaiting Payment Choice until one option is confirmed. |  | s |  |  |
| `F91` | 2 |  | n |  |  |
| `G91` | 2 |  | n |  |  |
| `A92` | 91 |  | n |  |  |
| `B92` | 88, 89 |  | s |  |  |
| `C92` | Advising Student |  | s |  |  |
| `D92` | choose my wallet or a third-party payment gateway and pay the approved extra-hours amount now |  | s |  |  |
| `E92` | Wallet payment requires a sufficient balance; split payments are not required. The gateway is a sandbox, and the platform must not store card numbers, CVVs or gateway passwords. Apply the approved hours and courses only after successful payment. |  | s |  |  |
| `F92` | 2 |  | n |  |  |
| `G92` | 2 |  | n |  |  |
| `A93` | 92 |  | n |  |  |
| `B93` | 89 |  | n |  |  |
| `C93` | Advising Student |  | s |  |  |
| `D93` | confirm that the approved extra-hours amount will be added to my next university installment |  | s |  |  |
| `E93` | Confirmation records an outstanding deferred charge and immediately activates the approved hours and courses. If an upcoming installment exists, link the charge to the earliest one; otherwise, retain it as unassigned and add it automatically to the student's first upcoming installment when that installment is created. The amount must not also be charged to the wallet or gateway. |  | s |  |  |
| `F93` | 2 |  | n |  |  |
| `G93` | 2 |  | n |  |  |
| `A94` | 93 |  | n |  |  |
| `B94` | 90 |  | n |  |  |
| `C94` | Advising Student |  | s |  |  |
| `D94` | retry a failed or cancelled third-party gateway payment |  | s |  |  |
| `F94` | 2 |  | n |  |  |
| `G94` | 2 |  | n |  |  |
| `A95` | 94 |  | n |  |  |
| `B95` | 90, 91 |  | s |  |  |
| `C95` | Advising Student |  | s |  |  |
| `D95` | view and download a payment receipt or deferred-payment confirmation |  | s |  |  |
| `E95` | A paid receipt includes the payment method and transaction reference. A deferred-payment confirmation includes the related installment, amount due and confirmation date and must not be labelled as a paid receipt. |  | s |  |  |
| `F95` | 2 |  | n |  |  |
| `G95` | 2 |  | n |  |  |
| `A96` | 95 |  | n |  |  |
| `B96` | 82 |  | n |  |  |
| `C96` | Advising Student / Advisor / Coordinator |  | s |  |  |
| `D96` | view the status and decision history of an extra-hours request |  | s |  |  |
| `E96` | The history shows the Coordinator decision and whether the request is Awaiting Payment Choice, Paid, Deferred to Next Installment, Failed, Cancelled or Refunded. |  | s |  |  |
| `F96` | 2 |  | n |  |  |
| `G96` | 3 |  | n |  |  |
| `A97` | 96 |  | n |  |  |
| `B97` | 90 |  | n |  |  |
| `C97` | Advisor |  | s |  |  |
| `D97` | withdraw an extra-hours request before Coordinator approval |  | s |  |  |
| `E97` | An approved, rejected, paid or deferred request cannot be withdrawn. Approved requests use the cancellation or refund flow. |  | s |  |  |
| `F97` | 2 |  | n |  |  |
| `G97` | 2 |  | n |  |  |
| `A98` | 97 |  | n |  |  |
| `B98` | 90 |  | n |  |  |
| `C98` | Advising Student |  | s |  |  |
| `D98` | view my extra-hours payment and deferred-charge history including each record's settlement option and status |  | s |  |  |
| `F98` | 2 |  | n |  |  |
| `G98` | 2 |  | n |  |  |
| `A99` | 98 |  | n |  |  |
| `B99` | 90, 91 |  | s |  |  |
| `C99` | Coordinator / Administrator |  | s |  |  |
| `D99` | view a list of extra-hours financial records |  | s |  |  |
| `E99` | Each record shows the student, request, amount, settlement option, transaction or deferred-charge reference, relevant date and status. |  | s |  |  |
| `F99` | 2 |  | n |  |  |
| `G99` | 2 |  | n |  |  |
| `A100` | 99 |  | n |  |  |
| `B100` | 97 |  | n |  |  |
| `C100` | Coordinator / Administrator |  | s |  |  |
| `D100` | search extra-hours financial records using a student ID, request ID, transaction reference or deferred-charge reference |  | s |  |  |
| `F100` | 2 |  | n |  |  |
| `G100` | 4 |  | n |  |  |
| `A101` | 100 |  | n |  |  |
| `B101` | 97 |  | n |  |  |
| `C101` | Coordinator / Administrator |  | s |  |  |
| `D101` | filter extra-hours financial records by date, settlement option and status |  | s |  |  |
| `F101` | 2 |  | n |  |  |
| `G101` | 4 |  | n |  |  |
| `A102` | 101 |  | n |  |  |
| `B102` | 100 |  | n |  |  |
| `C102` | Coordinator / Administrator |  | s |  |  |
| `D102` | view and select an extra-hours financial record from the displayed search or filter results to open its details |  | s |  |  |
| `F102` | 2 |  | n |  |  |
| `G102` | 4 |  | n |  |  |
| `A103` | 102 |  | n |  |  |
| `B103` | 100 |  | n |  |  |
| `C103` | Coordinator / Administrator |  | s |  |  |
| `D103` | refund a paid extra-hours charge or cancel an unpaid deferred charge for an eligible cancelled request |  | s |  |  |
| `E103` | A paid amount is refunded to the student's wallet and cannot be refunded twice. An unpaid deferred charge is removed from the next installment without crediting the wallet. In both cases, revoke the related extra hours and unapplied schedule additions and retain the reversal history. |  | s |  |  |
| `F103` | 2 |  | n |  |  |
| `G103` | 4 |  | n |  |  |
| `A104` | 103 |  | n |  |  |
| `B104` | 53 |  | n |  |  |
| `C104` | Advisor |  | s |  |  |
| `D104` | create a graduation plan and assign every remaining course to the next Winter, Spring or Summer term |  | s |  |  |
| `E104` | Every remaining course must be assigned. Course offering seasons and prerequisite order must be respected. Each term must remain within the student's standard or separately approved credit-hour limit. An approved exit exam may replace the single failed course covered by that approval. |  | s |  |  |
| `F104` | 2 |  | n |  |  |
| `G104` | 2 |  | n |  |  |
| `A105` | 104 |  | n |  |  |
| `B105` | 102 |  | n |  |  |
| `C105` | Advisor |  | s |  |  |
| `D105` | update a graduation plan that I created while it is still a draft |  | s |  |  |
| `E105` | A submitted plan cannot be updated. |  | s |  |  |
| `F105` | 2 |  | n |  |  |
| `G105` | 2 |  | n |  |  |
| `A106` | 105 |  | n |  |  |
| `B106` | 102 |  | n |  |  |
| `C106` | Advisor |  | s |  |  |
| `D106` | delete a graduation plan that I created while it is still a draft |  | s |  |  |
| `E106` | A submitted plan cannot be deleted. |  | s |  |  |
| `F106` | 2 |  | n |  |  |
| `G106` | 2 |  | n |  |  |
| `A107` | 106 |  | n |  |  |
| `B107` | 102 |  | n |  |  |
| `C107` | Advisor |  | s |  |  |
| `D107` | save an unfinished graduation plan as a private draft |  | s |  |  |
| `E107` | A draft is visible only to the Advisor who created it. It is not visible to the Coordinator, student or other Advisors until submitted. |  | s |  |  |
| `F107` | 2 |  | n |  |  |
| `G107` | 2 |  | n |  |  |
| `A108` | 107 |  | n |  |  |
| `B108` | 102 |  | n |  |  |
| `C108` | Advisor |  | s |  |  |
| `D108` | submit a finalized graduation plan |  | s |  |  |
| `E108` | Submission is allowed only when every remaining course is assigned to the next Winter, Spring or Summer term, or when the only unassigned failed course has an approved exit-exam request. The submitted plan becomes read-only while awaiting the Coordinator's decision. |  | s |  |  |
| `F108` | 2 |  | n |  |  |
| `G108` | 2 |  | n |  |  |
| `A109` | 108 |  | n |  |  |
| `B109` | 53 |  | n |  |  |
| `C109` | Advisor |  | s |  |  |
| `D109` | request an exit exam for an advising student who has exactly one remaining failed course that cannot be repeated before graduation |  | s |  |  |
| `E109` | The request identifies the course and explains why it cannot be placed in the next Winter, Spring or Summer term, such as the course not being offered or no valid placement remaining. |  | s |  |  |
| `F109` | 2 |  | n |  |  |
| `G109` | 2 |  | n |  |  |
| `A110` | 109 |  | n |  |  |
| `B110` | 107 |  | n |  |  |
| `C110` | Coordinator |  | s |  |  |
| `D110` | approve or reject an exit-exam request and provide a response note |  | s |  |  |
| `E110` | Approval allows the course to be represented by an exit exam in the graduation plan. Rejection requires the Advisor to place the course in a valid term before submitting the plan. |  | s |  |  |
| `F110` | 2 |  | n |  |  |
| `G110` | 2 |  | n |  |  |
| `A111` | 110 |  | n |  |  |
| `B111` | 106 |  | n |  |  |
| `C111` | Advisor / Coordinator |  | s |  |  |
| `D111` | view submitted graduation plans and their statuses |  | s |  |  |
| `E111` | An Advisor sees plans they submitted. A Coordinator sees all submitted plans. Private drafts remain visible only to their creating Advisor. |  | s |  |  |
| `F111` | 2 |  | n |  |  |
| `G111` | 2 |  | n |  |  |
| `A112` | 111 |  | n |  |  |
| `B112` | 109 |  | n |  |  |
| `C112` | Coordinator |  | s |  |  |
| `D112` | filter submitted graduation plans by status, Advisor and submission date |  | s |  |  |
| `E112` | Private drafts are excluded because they are visible only to their creating Advisor. |  | s |  |  |
| `F112` | 2 |  | n |  |  |
| `G112` | 2 |  | n |  |  |
| `A113` | 112 |  | n |  |  |
| `B113` | 109 |  | n |  |  |
| `C113` | Coordinator |  | s |  |  |
| `D113` | search submitted graduation plans using a student ID or Advisor's name or GUC email |  | s |  |  |
| `F113` | 2 |  | n |  |  |
| `G113` | 2 |  | n |  |  |
| `A114` | 113 |  | n |  |  |
| `B114` | 109 |  | n |  |  |
| `C114` | Coordinator |  | s |  |  |
| `D114` | accept or reject a submitted graduation plan and provide a response note |  | s |  |  |
| `E114` | Acceptance confirms that the student can complete the remaining graduation requirements within one year. Rejection returns the plan to its creating Advisor as a private draft that can be corrected and resubmitted. |  | s |  |  |
| `F114` | 2 |  | n |  |  |
| `G114` | 2 |  | n |  |  |
| `A115` | 114 |  | n |  |  |
| `B115` | 112 |  | n |  |  |
| `C115` | Advising Student |  | s |  |  |
| `D115` | view my accepted graduation plan |  | s |  |  |
| `E115` | The plan becomes visible to the student only after Coordinator acceptance. |  | s |  |  |
| `F115` | 2 |  | n |  |  |
| `G115` | 2 |  | n |  |  |
| `A116` | 115 |  | n |  |  |
| `B116` | 30 |  | n |  |  |
| `C116` | Advising Student |  | s |  |  |
| `D116` | view the status and Coordinator response for an exit-exam request submitted for me |  | s |  |  |
| `F116` | 2 |  | n |  |  |
| `G116` | 2 |  | n |  |  |
| `A117` | 116 |  | n |  |  |
| `B117` | 1 |  | n |  |  |
| `C117` | Normal Student / Advising Student |  | s |  |  |
| `D117` | connect my account to a supported third-party calendar using OAuth and synchronize my processed schedule |  | s |  |  |
| `E117` | Support at least one provider, such as Google Calendar or Microsoft Outlook Calendar. The platform must not request or store the calendar password. Create recurring events for the teaching period using the university timezone. Each event includes course code and name, slot type, time, room and instructor when available. |  | s |  |  |
| `F117` | 2 |  | n |  |  |
| `G117` | 4 |  | n |  |  |
| `A118` | 117 |  | n |  |  |
| `B118` | 5 |  | n |  |  |
| `C118` | Normal Student / Advising Student |  | s |  |  |
| `D118` | receive notifications about open or completed group-based schedule swaps, advising schedule review and slot-change decisions, schedule processing or reopening, extra-hours decisions, payments, deferred charges, refunds, graduation-plan decisions and exit-exam decisions |  | s |  |  |
| `E118` | Only events relevant to the student's type and own requests are sent. |  | s |  |  |
| `F118` | 2 |  | n |  |  |
| `G118` | 4 |  | n |  |  |
| `A119` | 118 |  | n |  |  |
| `B119` | 53 |  | n |  |  |
| `C119` | Advising Student |  | s |  |  |
| `D119` | receive a warning email after remaining on probation for two consecutive semesters |  | s |  |  |
| `E119` | The email is sent to the student's GUC email after the second consecutive probation semester. It is also sent on every successful login while the active Advising Student remains on probation after at least two consecutive completed probation semesters. Failed logins do not send warnings. After successful email delivery, save a persistent in-app notification confirming the warning email was sent and asking the student to check their inbox; display the same confirmation as a Sileo warning during login. Failed email delivery must not display a sent confirmation. It warns that if the student does not leave probation in the following semester, the student may be exposed to termination from the university. |  | s |  |  |
| `F119` | 2 |  | n |  |  |
| `G119` | 2 |  | n |  |  |
| `A120` | 119 |  | n |  |  |
| `B120` | 5 |  | n |  |  |
| `C120` | Advisor |  | s |  |  |
| `D120` | receive notifications when I am assigned an advising student or when an assigned student submits or withdraws a slot-change request |  | s |  |  |
| `F120` | 2 |  | n |  |  |
| `G120` | 2 |  | n |  |  |
| `A121` | 120 |  | n |  |  |
| `B121` | 5 |  | n |  |  |
| `C121` | Coordinator |  | s |  |  |
| `D121` | receive notifications when a graduation plan is submitted or when an exit-exam, mandatory-course removal, extra-hours or financial-reversal request requires action |  | s |  |  |
| `F121` | 2 |  | n |  |  |
| `G121` | 2 |  | n |  |  |
| `A122` | 121 |  | n |  |  |
| `B122` | 6 |  | n |  |  |
| `C122` | Advisor / Coordinator |  | s |  |  |
| `D122` | receive reminders before the advising deadline for assigned schedules that remain open |  | s |  |  |
| `F122` | 2 |  | n |  |  |
| `G122` | 4 |  | n |  |  |
| `A123` | 122 |  | n |  |  |
| `B123` | 1 |  | n |  |  |
| `C123` | Coordinator |  | s |  |  |
| `D123` | view a pending-work dashboard showing every student's workflow status, blocking step and requests awaiting action, grouped by student type, request type and Advisor |  | s |  |  |
| `E123` | Statuses are system-derived from completed actions and cannot be manually overwritten by an Advisor. The dashboard includes open and completed normal-student group swaps and advising-student draft, review, change-request, approval, settlement and processing states. |  | s |  |  |
| `F123` | 2 |  | n |  |  |
| `G123` | 2 |  | n |  |  |
| `A124` | 123 |  | n |  |  |
| `B124` | 1 |  | n |  |  |
| `C124` | Coordinator / Administrator |  | s |  |  |
| `D124` | view the automatically recorded history of schedule processing and reopening actions |  | s |  |  |
| `E124` | The system records entries automatically. From a selected student's advising details, show that student's history; from the global history page, show all advising students. Each entry shows the student ID, action, schedule version, staff member's full name, GUC email and role, date and time, and reopening reason when applicable. |  | s |  |  |
| `F124` | 2 |  | n |  |  |
| `G124` | 2 |  | n |  |  |
| `A125` | 124 |  | n |  |  |
| `B125` | 122 |  | n |  |  |
| `C125` | Coordinator / Administrator |  | s |  |  |
| `D125` | filter the schedule activity history by action type and date range |  | s |  |  |
| `F125` | 2 |  | n |  |  |
| `G125` | 4 |  | n |  |  |
| `A126` | 125 |  | n |  |  |
| `B126` | 122 |  | n |  |  |
| `C126` | Coordinator / Administrator |  | s |  |  |
| `D126` | search the schedule activity history using a student ID or staff member's name or GUC email |  | s |  |  |
| `F126` | 2 |  | n |  |  |
| `G126` | 4 |  | n |  |  |
| `A127` | 126 |  | n |  |  |
| `B127` | 122 |  | n |  |  |
| `C127` | Coordinator / Administrator |  | s |  |  |
| `D127` | export the displayed schedule activity history |  | s |  |  |
| `F127` | 2 |  | n |  |  |
| `G127` | 4 |  | n |  |  |
| `A128` | 127 |  | n |  |  |
| `B128` | 99 |  | n |  |  |
| `C128` | Coordinator / Administrator |  | s |  |  |
| `D128` | export filtered extra-hours financial records |  | s |  |  |
| `F128` | 2 |  | n |  |  |
| `G128` | 4 |  | n |  |  |
| `A129` | 128 |  | n |  |  |
| `B129` | 18 |  | n |  |  |
| `C129` | Administrator |  | s |  |  |
| `D129` | import multiple course records into the course catalogue from a CSV file |  | s |  |  |
| `E129` | The CSV includes course code, name, credit hours, course type (core, elective, huma), faculty/major, recommended semester, offering season and prerequisites. Before importing, the system validates the required columns and values and shows row-level errors. New course codes are created and existing course codes are updated without creating duplicates. If any row is invalid, no rows are imported until the file is corrected. |  | s |  |  |
| `F129` | 1 |  | n |  |  |
| `G129` | 2 |  | n |  |  |
| `F130` | Total  |  | s |  |  |
| `G130` | `=SUM(G2:G129)` | 341 | formula |  |  |

---

