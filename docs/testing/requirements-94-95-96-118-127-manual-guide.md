# Manual test guide: requirements 94, 95, 96, 118 and 127

This guide uses the requirement numbers in the Excel **Req. No.** column. The
Markdown cell inventory uses Excel row numbers, so these requirements appear in
cells `A95`, `A96`, `A97`, `A119` and `A128` respectively.

## Environment and accounts

The configured application database is `devs1` on MongoDB Atlas. Open the client
at `http://localhost:5173` after starting the server and client from separate
terminals (`cd server; npm run dev` and `cd client; npm run dev`). The following
existing active accounts were checked against the documented password
`Test1234!` on 10 November 2026. No user accounts were created or changed.

| Role | Email | Student ID / purpose |
|---|---|---|
| Advising Student | `kareem.wahby@student.guc.edu.eg` | 61-10007; receipts and full request history |
| Advising Student | `omar.eltahawy@student.guc.edu.eg` | 61-10001; paid history and financial records |
| Advising Student | `ziad.hussien@student.guc.edu.eg` | 61-10003; deferred history and financial records |
| Advising Student | `ahmed.sadikaly@student.guc.edu.eg` | 61-10005; probation warning recipient |
| Advisor | `khaled.advisor@guc.edu.eg` | Withdrawable request for 61-10007 |
| Coordinator | `coordinator@guc.edu.eg` | Request history and financial export |
| Administrator | `administrator@guc.edu.eg` | Financial export |

## 94 — View and download a receipt or deferred confirmation

1. Sign in as Kareem and open `/my/extra-hours-requests`.
2. Choose a **View payment receipt** action. Check that the page says payment
   receipt and includes the payment method and transaction reference. Download
   the PDF and check the same details there.
3. Return to the history and choose **View deferred-payment confirmation**.
   Check the installment reference, due date, amount due and confirmation date.
   Download the PDF. It must say deferred-payment confirmation, not paid receipt.
4. Open a Failed, Cancelled, or pending request. It must not offer a confirmed
   receipt. As Omar, try Kareem's receipt URL; it must not expose Kareem's data.

The database audit found two paid-receipt links and one deferred-confirmation
link for Kareem. The deferred example has a linked installment.

## 95 — Extra-hours status and decision history

1. As Kareem, open `/my/extra-hours-requests`. Review the status and decision
   timeline, including Coordinator decisions, Awaiting Payment Choice, Deferred
   to Next Installment, Failed, Cancelled, Refunded, and Withdrawn.
2. As Omar, open the same page to see **Paid**. As Ziad, inspect a deferred
   charge and its decision history. These examples together cover every
   settlement status named in the requirement.
3. As Khaled, open `/advising/students/61-10007` and inspect **Extra-hours
   request history**. As Coordinator, open that same student page to inspect
   the decisions; `/coordinator/extra-hours-requests` also links to the student.
4. As Omar, confirm Kareem's requests do not appear in Omar's own history.

The database audit found Coordinator decision events for Kareem and Ziad, and
all required settlement statuses across Kareem, Omar, and Ziad.

## 96 — Advisor withdrawal before Coordinator approval

1. Sign in as Khaled and open `/advising/students/61-10007`.
2. In **Extra-hours request history**, find the request with **Awaiting
   Coordinator Decision** and a **Withdraw request** button. Click it once.
3. Confirm the request becomes **Withdrawn**, records a withdrawal time, and
   no longer offers withdrawal. The student should also see the withdrawn
   event in `/my/extra-hours-requests`.
4. Confirm Khaled cannot withdraw approved or rejected requests. A different
   Advisor or a student must not be able to withdraw Khaled's request.

This is a one-time manual fixture. Before use, the database audit found exactly
one pending request and confirmed `canWithdraw` for Khaled. Do not run the
existing-account showcase seed again to replenish it: its stable IDs collide
with older requests from a different term. Create a new request through the
normal Advisor workflow for a later repeat, if the current term allows it.

## 118 — Probation warning email

The warning is sent automatically after the second completed consecutive
probation semester. It is an **email**, not an in-app notification. Ask the
owner of `ahmed.sadikaly@student.guc.edu.eg` to check that mailbox for subject
**GUC Academic Probation Warning**. The email should name the two semesters and
say that remaining on probation in the following semester may expose the
student to termination from the university.

The database contains one `PROBATION_WARNING_EMAIL` record for that existing
student with delivery status `SENT`, timestamp 2 November 2026 20:48 UTC.
That status proves the mail transport accepted the send; only mailbox access can
confirm inbox receipt. Four existing students have `SENT` warning records.
Do not alter grades or trigger the live email job just to repeat this test.
The isolated `testSuiteReq118_127.js` suite covers the two-semester threshold,
deduplication, retries, stale warnings, and message formatting.

## 127 — Export filtered extra-hours financial records

1. Sign in as Coordinator or Administrator and open `/financial-records`.
2. Search for `PAYMENT-HISTORY-DEMO-V1:` and click **Search & filter**. The
   database has 34 matching demo records across students 61-10001 and
   61-10003. Move to page 2, click **Export CSV**, and open the download. It
   should contain **all 34 matching records**, not just the current page.
3. Set **Settlement option** to Wallet and **Status** to Paid, apply the filters,
   and export again. Check that every exported row matches both filters.
4. Search for `61-10001`, then for
   `PAYMENT-HISTORY-DEMO-V1:61-10001:WALLET:PAID`. Each export should reflect
   the active search. Try a date range and check that its boundary dates are
   included. Reset filters and confirm the full list returns.
5. A Student or Advisor account must not be able to open `/financial-records`
   or download the export API.

The existing `testSuiteReq118_127.js --ui` suite passed its browser download,
filtered-row, authorization, invalid-input, and error-display checks against
an isolated in-memory database. The 34 live demo rows were verified by a
read-only database audit; the manual download above remains for the tester.

## Database changes during preparation

The only new application-database document was one pending `ExtraHoursRequest`
for existing student 61-10007 and existing Advisor Khaled. The additive
showcase command stopped on a stable-ID collision after that insert. It did not
create users or add financial records. A follow-up audit verified the request
is pending and withdrawable. The existing receipts, warning outbox records,
and 34 financial demo records were already present.
