# TA demo data for extra-hours requirements 94–96

The additive seed creates dedicated accounts and workflow fixtures in the `devs1`
database. It does not change existing users, students, courses, schedules, or
requests. The script refuses any database name other than `devs1` and does not
delete records.

From `server`, the seed can be checked without writing, then applied:

```powershell
node scripts/seeds/seedExtraHoursTaDemo.js
node scripts/seeds/seedExtraHoursTaDemo.js --apply
```

## Demo accounts

On first creation, all three accounts use password `Test1234!`. The insert-only
seed does not reset a password if a team member changes it later.

| Role | Email | Student ID |
|---|---|---|
| Student | `ta-extra-hours-demo-student@student.guc.edu.eg` | `99-94960` |
| Advisor | `ta-extra-hours-demo-advisor@guc.edu.eg` | — |
| Coordinator | `ta-extra-hours-demo-coordinator@guc.edu.eg` | — |

## Walkthrough

1. Sign in as the Advisor. From **Home → Advising Students**, open student
   `99-94960`. In **Eligible Courses**, the demo draft has 24 hours and shows
   `ELCT 401` as an extra-hours option. Select it and click **Submit
   extra-hours request**. The request is for two extra hours and costs EGP 1,600.
2. The student detail page includes **Extra-hours request history**. As the same
   Advisor, withdraw the newly submitted request before Coordinator approval.
   The historical `pending-withdrawal` fixture is also withdrawable. An already
   approved or rejected fixture must not show a withdraw action.
3. To exercise the decision path, submit another request after withdrawing the
   first, then sign in as the Coordinator and open
   `/coordinator/extra-hours-requests`. Search for student `99-94960` and approve
   or reject the new pending request. The student and staff histories show the
   recorded Coordinator decision.
4. Sign in as the Student and open `/my/extra-hours-requests`. The history has
   fixtures for Awaiting Payment Choice, Paid, Deferred to Next Installment,
   Failed, Cancelled, Refunded, Rejected, pending Coordinator decision, and
   Withdrawn. Open and download the seeded paid receipt and deferred-payment
   confirmation. The deferred confirmation links to an actual installment
   record with a due date.

The historical fixtures use the completed `SUMMER 2025/2026` term. The live
submission uses the current term and an open advising draft. A repeat seed is
insert-only: it preserves any fixture state changed during the demo, including a
request that has been withdrawn or decided.

One current-term request was submitted and withdrawn through the live service
during setup. It is retained as a verified `Withdrawn` example and does not leave
a request awaiting a Coordinator decision, so another live submission can be
demonstrated in the UI.
