# Test guide: Omar & Youssef's requirements (Iyad's part)

Requirements: **6, 7, 8, 9** (Sprint 1) and **75, 76, 77, 78, 114, 115** (Sprint 2).

## Before you start

- **Code:** `main` at `280a85d` ("dates algined"), plus the three small fixes listed at the end, which are not committed yet. Restart the server after pulling.
- **Database:** Youssef's team database (`cluster0…/devs1`, 111 students). Your `server/.env` must point to it.
- **Login:** every account uses the password `Test1234!`.
  - If every page fails after switching databases, **log out and log in again**. Accounts have different IDs in each database, so an old login is rejected with "Invalid or expired token."
- **Data:** names and numbers below were read on 27 November 2026, Winter 2026/2027 term. Seat counts change as people test, so check them relative to what you see before you act ("drops by one", "goes back").
- **Undo:** steps that change data have an **Undo** line. Do it if you're testing on the shared database.
- **Where schedules are built:** open the student, then click **Manage schedule →** to reach the **Schedule workspace**.

| Who | Email | Used for |
|---|---|---|
| Coordinator | `coordinator@guc.edu.eg` | 6–9, 114–115 decisions |
| Administrator | `administrator@guc.edu.eg` | 6–9 |
| Advisor Noha Hamid | `noha.hamid@guc.edu.eg` | 75–78 (Bassel's draft) |
| Advisor Ahmed | `ahmed.advisor@guc.edu.eg` | Wrong-role checks |
| Bassel Hany, 63-30027 | `demo.bassel.hany@student.guc.edu.eg` | 75–78 (open draft, DMET, semester 5) |
| Nadeen Amr, 61-10004 | `nadeen.elshehaby@student.guc.edu.eg` | 76 last-seat race (second student) |
| Yasmin Badr, 63-30024 | `demo.yasmin.badr@student.guc.edu.eg` | 114, 115 (accepted plan, approved exam) |
| Hossam Ezz, 63-30025 | `demo.hossam.ezz@student.guc.edu.eg` | 114, 115 (rejected exam, plan back to draft) |
| Mohamed Fekry, 63-30023 | `demo.mohamed.fekry@student.guc.edu.eg` | 114, 115 live check (submitted plan, pending exam) |
| Sara Lotfy, 63-30022 | `demo.sara.lotfy@student.guc.edu.eg` | 114 (plan rejected back to draft), 115 (no requests) |
| Ziad Mostafa, 61-10009 | `ziad.abdelghaffar@student.guc.edu.eg` | 114 (accepted plan, no exit exam) |

---

## Requirement 6

**The requirement (Excel):**
> **As a** Coordinator / Administrator, **I should be able to** view a list of all GUC students and their current scheduling workflow status.
>
> The list includes Normal Students and Advising Students and shows full name, GUC email, student ID, student type, major, current semester, assigned Advisor when applicable, workflow status, blocking step and last update time. The status is calculated from completed workflow actions; Advisors do not manually overwrite it. Normal-student statuses include Schedule Assigned, Swap Request Open, Swap Completed, Swap Withdrawn and Swap Expired. Advising-student statuses include Not Started, Draft, Ready for Student Review, Change Request Pending, Pending Approval, Awaiting Payment Choice, Deferred to Next Installment, Ready to Process, Processed and Reopened.

**Steps**

1. Sign in as **Coordinator**. On the home page, click **Student Directory → View Students** (`/coordinator/students`).
2. **Count and summary:**
   - The header says **111 students** (65 Advising, 46 Normal).
   - **Advising summary** shows 64 advising students, 0 assigned to me, 49 waiting on a step, 1 without an advisor, and Winter 2026/2027.
3. **Columns:** Student (name, ID, email), Type / major, Semester / standing, Advisor (name and email), Workflow status, Blocking step, Last update, Account.
4. **One student per status:**

| Student | Type | Workflow status | Blocking step |
|---|---|---|---|
| 61-10001 Omar Samir | Advising | Processed | Nothing blocking |
| 61-10002 Omar Sameh | Advising | Change Request Pending | Advisor or Coordinator to resolve 1 pending slot-change request |
| 61-10003 Ziad Abdou | Advising | Draft | Advisor to complete the draft and send it for student review |
| 61-10007 Kareem Ahmed | Advising | Ready For Student Review | Student to review the completed schedule |
| 61-10010 Youssef Walid | Advising | Reopened | Advisor to update the reopened schedule |
| 61-10011 Inactive Test User | Advising | Not Started | Advisor to create a draft schedule (account **Inactive**) |
| 63-30006 Salma Fathy | Advising | Deferred To Next Installment | Advisor or Coordinator to process the schedule |
| 63-30012 Rana Ehab | Advising | Awaiting Payment Choice | Student to choose how to settle the approved extra hours |
| 63-30014 Farida Gamal | Advising | Ready To Process | Advisor or Coordinator to process the schedule |
| 62-20001 Nour Normal | Normal | Swap Request Open | Student to complete or withdraw the swap request |
| 62-20002 Salma Normal | Normal | Swap Withdrawn | Nothing blocking |
| 62-21001 Habiba Mahmoud | Normal | Swap Completed | Nothing blocking |
| 62-21004 Adham Sherif | Normal | Schedule Assigned | Nothing blocking |
| 62-22013 Mahmoud Shaker | Normal | Not Started | Coordinator to assign a schedule |

5. **The status is calculated, not typed:** there is no control anywhere to type or pick a student's status.
6. **It follows real actions:** when an Advisor changes Bassel's draft (requirement 76), his **Last update** moves to now and his status stays **Draft**.
7. **Administrator view:** sign in as **Administrator** and click **Student Directory** (`/admin/students`).
   - The same 111 students appear. The columns are Student, Semester / major, Type / standing, Advisor, Workflow status, Last update, Account and Actions.
   - The student's **GUC email** and **Blocking step** are not columns in this list. Click **Details** on a row and the pop-up shows both, with the advisor's email (team decision, 27 Nov 2026).
8. **Wrong role:** as **Advisor Ahmed**, and then as any student, go to `/coordinator/students`. You're sent to `/home`, and the server answers 403.
9. **Not in the data:** no student is currently **Pending Approval** or **Swap Expired**. Both labels are still in the Workflow status filter list (requirement 8).

---

## Requirement 7

**The requirement (Excel):**
> **As a** Coordinator / Administrator, **I should be able to** search for a GUC student using the student ID, full name or GUC email.

**Steps** (as **Coordinator** on `/coordinator/students`; click the magnifier, placeholder "Student ID, name, or GUC email")

1. **ID:** `61-10006` gives only **Iyad Ahmed**.
2. **Name, any capitals:** `omar` and `OMAR` both give **5 students**: Omar Samir, Omar Sameh, Lojain Omar, Omar Nabil and Omar Shawky.
3. **Email:** `demo.bassel.hany@student.guc.edu.eg` gives only **Bassel Hany**.
4. **Partial ID:** `62-2` gives the **46** Normal students.
5. **No match:** `zzz999` shows "No students match these search and filter values."
6. **Only spaces:** three spaces shows all **111** students (this was the fix for 7). Spaces after real text, such as `62-2   `, are ignored.
7. **Refresh:** the search stays after a refresh, because it is kept in the URL.
8. **Administrator:** repeat steps 1–3 on `/admin/students`.

---

## Requirement 8

**The requirement (Excel):**
> **As a** Coordinator / Administrator, **I should be able to** filter GUC students by student type, assigned Advisor, major, current semester, academic standing, workflow status, blocking step and account status.

**Steps** (as **Coordinator**): click **Open filters**. Apply each filter alone and check the count, then click **Reset filters**.

| Filter | Set to | Expected |
|---|---|---|
| Student type | Normal / Advising | 46 / 65 |
| Assigned advisor | `sara` | 14 |
| Assigned advisor | `khaled.advisor@guc.edu.eg` | 12 |
| Assigned advisor | type **`Not assigned`**, or pick it from the list | 48 (46 Normal, plus 61-10011 and 63-30036) — this was the fix |
| Major | DMET | 45 |
| Semester | 9 / 1 | 18 / 5 |
| Academic standing | Probation | 6 |
| Workflow status | Draft / Processed / Not Started | 18 / 15 / 15 |
| Workflow status | Ready for Student Review / Schedule Assigned / Swap Request Open | 11 / 34 / 6 |
| Workflow status | Change Request Pending / Ready to Process / Deferred to Next Installment | 1 each (61-10002 / 63-30014 / 63-30006) |
| Workflow status | Reopened / Awaiting Payment Choice / Swap Completed / Swap Withdrawn | 2 / 2 / 4 / 1 |
| Workflow status | Pending Approval / Swap Expired | 0 (the empty message) |
| Blocking step | `slot-change` | 1 (61-10002) |
| Account status | Inactive | 2 (61-10011, 62-22014) |

Then check:

1. **Two filters together:** DMET plus Probation gives 61-10002, 61-10008 and 61-10010.
2. **Filter plus search:** Advising plus the search `normal` gives the empty message.
3. **Reset:** **Reset filters** brings back all 111.
4. **Status list:** the Workflow status dropdown lists all 15 statuses from the Excel.
5. **Bad values** sent in the address bar (semester 11, major EE, a search over 100 characters) are refused by the server.

---

## Requirement 9

**The requirement (Excel):**
> **As a** Coordinator / Administrator, **I should be able to** view and select a GUC student from the displayed search or filter results to open the student's details.

**Steps**

1. **Normal student:** as **Coordinator**, search `62-21004` and click **View details →**.
   - A pop-up shows Adham Sherif's email · ID, type NORMAL, DMET, semester 5, standing, Advisor "Not assigned", Workflow "Schedule Assigned", Blocking step "Nothing blocking", Account and Last update.
   - Close it with **Close**, and again with the Escape key.
2. **Advising student:** filter Workflow status = **Deferred to Next Installment** and click **View details →** on **Salma Fathy (63-30006)**.
   - It opens `/advising/students/63-30006`, showing Student info, Schedule history, Bachelor project and Advising summary, with **Manage schedule →**.
   - **Back** returns to the directory with the filter still applied (1 student).
3. **Administrator:** search a student and click **Details**. A pop-up opens showing the email and blocking step.
4. **Errors:**
   - `/advising/students/99-99999` shows "No advising student with ID 99-99999 was found."
   - `/advising/students/abc` shows "Invalid advising student identifier."

---

## Requirement 75

**The requirement (Excel):**
> **As an** Advisor / Coordinator, **I should be able to** select a chosen course and view its available lecture, tutorial and lab slots with remaining capacities.

**Steps**

1. Sign in as **Noha**. Open **Bassel Hany (63-30027)** and click **Manage schedule →** (`/advising/students/63-30027/draft-schedule`).
   - **Courses in draft:** CHEMT 102 (Mandatory).
   - Totals: Selected 4, Allowed 30, Extra 0, Remaining 26.
   - **Courses to add:** "Core courses for semester 5" and "Other eligible courses", 6 eligible in total: CSEN 501, CSEN 503, CSEN 605, DMET 501, DMET 502, MATH 501.
2. On **CSEN 501**, click **Choose groups**. The pop-up reads "Data Base I · CSEN 501 · 6 credit hours", with 15 rows, each showing "X remaining of Y". For example:

| Row | Day / time | Remaining |
|---|---|---|
| Lecture 1 | Tuesday 11:45–1:15 | 44 of 50 |
| Tutorial 1 | Wednesday 3:45–5:15 | 22 of 25 |
| Lab 1 | Saturday 10:00–11:30 | 21 of 25 |
| Lecture 3, Tutorials 5–6, Labs 5–6 | | **0 — Full** |

3. **Dropdowns:** options read "Group N (X seats remaining)". The full groups (Lecture 3, Tutorial 5 and 6, Lab 5 and 6) are **greyed out**.
4. **Course with no lab:** **CSEN 503** has no Lab dropdown, and its tutorial rows show which lecture group they belong to.
5. **Coordinator:** `/coordinator/students/63-30027/draft-schedule` shows the same.
6. **Wrong role:** Bassel (a student) going to that page is sent to `/home`, and the server answers 403.

---

## Requirement 76

**The requirement (Excel):**
> **As an** Advisor / Coordinator, **I should be able to** assign a student's lecture, tutorial and lab slots for a selected course.
>
> The action must prevent overlapping slots and must update remaining capacity atomically so two users cannot take the same final seat.

### A. Normal assignment (as Noha, in Bassel's workspace)

1. **Add stays disabled until every group is chosen:** on **CSEN 501**, click **Choose groups**, pick only Lecture 1 and click **Done**. **Add to draft** stays **disabled**.
2. Pick **Lecture 1, Tutorial 1, Lab 1**, click **Done**, then **Add to draft**.
   - CSEN 501 moves to **Courses in draft**, and the timetable shows its three slots.
   - Each chosen row shows **Assigned** and drops by one: Lecture 1 **43**/50, Tutorial 1 **21**/25, Lab 1 **20**/25.
   - Totals: Selected **10**.
3. Add **CSEN 503** with **Lecture 1** (Wednesday 11:45) and **Tutorial 2** (Sunday 10:00). Selected becomes **14**.
4. **A full group can't be booked:** its options are greyed out. Even if forced through, the server refuses with "The selected lecture group is now full. Reload the available slots and try another group."
5. **Other refusals:**
   - A lab on CSEN 503, which has no lab: "CSEN 503 has no lab hours, so that group must be empty."
   - A group that doesn't exist: "CSEN 501 lecture group 9 does not contain all required meetings."

### B. Last seat: two users at the same moment

1. **The setup.** On the local copy, CSEN 605 Group 3 was left with exactly 1 seat. On real data, look for any group showing "1 remaining".
2. Two staff, in two windows, add that same group at the same moment:
   - **Noha** for **Bassel**.
   - **Coordinator** for **Nadeen (61-10004)**.
3. **Expected:**
   - Exactly **one** succeeds.
   - The other gets "The selected lecture group is now full…" and the course is not added.
   - The group shows **0 remaining · Full**.
4. **Undo:** **Delete** the course from the winner's draft.

---

## Requirement 77

**The requirement (Excel):**
> **As an** Advisor / Coordinator, **I should be able to** change a student's assigned lecture, tutorial or lab slot.
>
> The action must prevent overlapping slots and must update remaining capacity atomically so two users cannot take the same final seat.

**Steps** (after 76 A, as Noha in Bassel's workspace; click **Change groups** on CSEN 501)

1. **Change a slot:** change **Lab** 1 → **2** (Tuesday 8:15) and click **Done**.
   - Message: "CSEN 501 slots assigned · Course slot assignment updated successfully."
   - Lab 1 goes back up (20 → **21**), and Lab 2 drops by one (23 → **22**).
2. **Clash with another course:** change Lab to **4** (Wednesday 11:45) and click **Done**.
   - Refused: "CSEN 501 lab group 4 clashes with CSEN 503 lecture group 1 on Wednesday."
   - Lab 4 stays at 23. No seat is taken.
3. **Overlap within the same course:** with Lab 2 (Tuesday 8:15), change Tutorial to **4** (Tuesday 8:15).
   - Refused: "CSEN 501 selected groups overlap on TUESDAY."
4. **No change:** change nothing and click **Done**. The pop-up just closes.
5. **Two people editing the same draft:** two windows on Bassel's draft. Save a change in window 1, then save a different change in window 2 without refreshing.
   - Window 2 is refused: "The draft has changed. Reload the eligible courses before changing course slots."
6. **Course not in the draft:** changing groups for a course that isn't in the draft is refused: "This course is not in the draft schedule."

---

## Requirement 78

**The requirement (Excel):**
> **As an** Advisor / Coordinator, **I should be able to** remove a student's assigned lecture, tutorial or lab slot.
>
> The action must prevent overlapping slots and must update remaining capacity atomically so two users cannot take the same final seat.

**Steps** (as Noha in Bassel's workspace, on **Change groups** for CSEN 501)

1. **Remove a slot:** click **Remove tutorial slot (group N)**.
   - Message: "CSEN 501 slot removed".
   - The tutorial's seats go back up by one, and the Tutorial dropdown becomes empty.
   - **CSEN 501 stays in the draft.**
2. **Only assigned slots can be removed:** only the lecture and lab still have remove buttons.
3. **Refusals:**
   - Removing a slot that isn't assigned: "No tutorial slot is assigned to this course."
   - Using an old version of the draft: "The draft has changed. Reload the eligible courses before removing a slot."
   - A course not in the draft: "This course is not in the draft schedule."
4. **Coordinator sees it:** as Coordinator, Bassel's workspace shows the same draft.
5. **Undo:** pick the tutorial again and click **Done**, or **Delete** the courses you added.

---

## Requirement 114

**The requirement (Excel):**
> **As an** Advising Student, **I should be able to** view my accepted graduation plan.
>
> The plan becomes visible to the student only after Coordinator acceptance.

**Steps** (each student opens **Graduation Plans & Exit Exams**, `/my/graduation-plans-and-exit-exams`)

1. **Accepted plan with an exit exam: Yasmin Badr (63-30024).**
   - She sees **Accepted plan 1** (19 Nov 2026), 34 planned hours and the courses.
   - **DMET 602** has the **Exit exam** tag.
   - Coordinator note: "Accepted with the approved exit exam."
2. **Accepted plan without an exam: Ziad Mostafa (61-10009).**
   - He sees his accepted plan (CSEN 1001–1004 and HUMA 1001, 18 hours).
   - Coordinator note: "Accepted: all remaining requirements fit within Spring 2026/2027."
3. **Not accepted: Sara Lotfy (63-30022) and Hossam Ezz (63-30025).** Both plans went back to Draft. Each sees "No accepted graduation plan is available yet. Your plan will appear here after Coordinator acceptance."
4. **Live check: Mohamed Fekry (63-30023).** His plan is Submitted.
   1. Before: he sees **no plan**.
   2. As **Coordinator**, open **Graduation plans → Mohamed Fekry**. Approve his exit exam (see 115 step 5).
   3. Then write a plan note, choose **Accept plan** and click **Submit acceptance**.
   4. Now Fekry sees **Accepted plan 1** with your note.
   - A plan whose exit exam is still pending can't be accepted: "Every exit-exam request in the plan must be approved before accepting the plan."
5. **Wrong role:** staff opening `/my/graduation-plans-and-exit-exams` are sent to `/home`, and the server answers 403.

---

## Requirement 115

**The requirement (Excel):**
> **As an** Advising Student, **I should be able to** view the status and Coordinator response for an exit-exam request submitted for me.

**Steps**

1. **Approved: Yasmin Badr (63-30024).**
   - **DMET 602**, status **Approved**, decided 18 Nov 2026.
   - Response: "Approved: the student may sit the exit exam in place of the course."
2. **Rejected: Hossam Ezz (63-30025).**
   - **CSEN 704**, status **Rejected**, decided 18 Nov 2026.
   - Response: "Rejected: the course is offered in Winter 2026/2027, which is inside the plan window; place it in the plan."
3. **Pending: Mohamed Fekry (63-30023), before the live check.**
   - **CSEN 604**, status **Pending**.
   - Decision date: "Awaiting Coordinator decision". Response: "No Coordinator response yet."
4. **None: Sara Lotfy (63-30022) or Omar Sameh (61-10002).** Each sees "No exit-exam requests have been submitted for you yet."
5. **Live check:**
   1. As **Coordinator**, open Fekry's submitted plan. **Accept exit exam** is disabled until a **Decision note** is typed.
   2. Type "Approved: only remaining failed course." and click **Accept exit exam**.
   3. Fekry now sees **Approved**, today's decision date, and that note.
   - Deciding the same request again is refused: "This exit-exam request has already been decided."
6. **Privacy:** each student only sees their own requests, and the page has no student ID in the URL. Adding `student=` to the request is refused.
7. **Wrong role:** staff are sent to `/home`, and the server answers 403.
8. **Paging** (needs a student with more than 10 requests; none exist in the shared data, so I added 12 test requests to Omar Sameh on the local copy, then removed them):
   - **Expect:** the header says **12 requests**, page 1 shows **10** cards newest first, and the footer reads "1–10 of 12 requests · Page 1 of 2".
   - **Next** shows the last **2**, "11–12 of 12", and **Next** becomes disabled.
   - **Rows per page = 25** shows all **12** on one page ("Page 1 of 1").
   - A limit over 50, page 0, or extra parameters are refused (400). A page past the end returns no rows, but the count stays right.
9. **A request whose course was deleted** (one of the 12 test requests pointed at a course that doesn't exist):
   - **Expect:** the card shows **Course unavailable** and "The course details are unavailable. Contact your advising team for help."
   - The status, dates and Coordinator response still show normally.

---

## Results (run by Claude, 27 Nov 2026)

**Setup**
- `main` `280a85d` plus the three fixes below.
- Run against a **local copy** of Youssef's team database (6,005 records). Nothing was written to the real database.
- Checks were done in the browser UI, with the same API calls the pages make used for the bulk filter checks and the races.

**Data changed on the local copy only:**
- Bassel's draft now holds CSEN 501, CSEN 503 and DMET 502 (he took DMET 502's last Group 3 seat).
- CSEN 605 Group 3 seat counts were changed for the race.
- Fekry's exit exam was approved and his plan accepted.
- Hossam got three more CSEN 704 exit exams for the Coordinator checks (two rejected, one approved). His plan is now Submitted, with the exam approved and the plan not yet decided.
- 12 test exit-exam requests were added to Omar Sameh for paging, then removed.

| Req | Result | What was checked |
|---|---|---|
| 6 | **Pass** | 111 students. All 15 Excel statuses used correctly (13 present in the data, 2 with no students). Coordinator columns all present. The Administrator list shows the GUC email and blocking step in **Details**, not as columns. The team chose to keep this, so no change was made. Wrong roles get 403 / `/home`. |
| 7 | **Pass** (after fix 2) | ID, name in any capitals, email, partial ID, no match, kept in the URL, Administrator search. **A spaces-only search showed "Invalid request." — fixed.** |
| 8 | **Pass** (after fix 1) | 40 automatic checks: every filter and all 15 statuses compared with the full list — 0 mismatches. Combined filters, Reset, bad values refused. **Typing "Not assigned" returned 0 students — fixed.** |
| 9 | **Pass** | Normal pop-up (Close and Escape), Advising full page, **Back** keeps the filter, Administrator **Details**, unknown and bad IDs. |
| 75 | **Pass** | 15 CSEN 501 rows with "X remaining of Y". Full groups show **Full** and are disabled. No lab dropdown for courses without labs. The Coordinator sees the same. A student gets 403. |
| 76 | **Pass** | Add disabled until all groups are picked. Seats drop by one. Full group, no-lab and bad group are refused. **Last-seat race: 5 out of 5 rounds had exactly one winner**, and seats never went below 0. |
| 77 | **Pass** | Old seat released and new seat taken. Clash with another course refused. Overlap within the course refused. No change just closes. Stale version refused. |
| 78 | **Pass** | Seat given back, course kept in the draft, remove buttons only for assigned slots. Unassigned slot, stale version, bad type and course not in draft are each refused. |
| 114 | **Pass** | Accepted plans show with notes and exit-exam tags. Submitted and draft plans are hidden. Live: Fekry's plan appeared only after acceptance. A plan with a pending exam can't be accepted. Staff get 403. |
| 115 | **Pass** | Approved, Rejected, Pending and none all show the right status, date and response. Live approval and live rejection both appeared for the student. A second decision is refused. Staff get 403. **Paging** (12 test requests: 10 per page, Next/Previous, Rows per page 25) and **Course unavailable** for a deleted course both work. |

**Fixes made (on `main`, not committed):**
1. `server/src/services/coordinatorStudentService.js` — the Assigned advisor filter accepts "Not assigned" (any capitals and spacing) as well as "unassigned" (req 8).
2. `client/src/pages/CoordinatorStudentsPage.jsx` — search and filter values that are only spaces are no longer sent, so all students show (req 7).
3. `client/src/pages/CoordinatorGraduationPlanDetail.jsx` — after **Reject exit exam**, the Coordinator is taken back to **Graduation plans** with the message "The exit exam was rejected and the graduation plan was returned to the Advisor as a draft." instead of the false "Submitted graduation plan not found." error. **Accept exit exam** is unchanged: the page stays open, the exam shows Approved, and the plan can then be decided. Both were tested in the UI on Hossam's plan.

**Found outside these requirements:**
1. **Coordinator exit-exam page — now fixed (fix 3 above). What it was:**
   - **Steps:** Noha submitted Hossam's plan (63-30025) with a new CSEN 704 exit exam. The Coordinator typed a note and clicked **Reject exit exam**.
   - **What happens:** the page shows "Submitted graduation plan not found." and **keeps showing the exam as Pending**, with the buttons still active. The Coordinator would think it failed.
   - **The rejection was saved:** Hossam sees **Rejected** with the note, the plan is back to Draft for Noha, and clicking again says "already been decided".
   - **Cause:** after saving, the page reloads the plan, but the rejected plan is now a Draft, which the Coordinator can't open.
2. **Graduation plans (seen on the earlier database, not re-checked here):** the server accepts a plan that the page marks as not fitting within one year. The rule is only checked on the screen.
