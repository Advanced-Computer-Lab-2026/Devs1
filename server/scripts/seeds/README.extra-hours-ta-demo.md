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

## Showcase using existing accounts

To make the same requirements demonstrable with pre-existing accounts, run this
separate additive seed from `server`:

```powershell
node scripts/seeds/seedExistingExtraHoursShowcase.js
node scripts/seeds/seedExistingExtraHoursShowcase.js --apply
```

It adds 18 request-history fixtures, six linked financial records, and one
installment to the configured `devs1` database. It creates no users and does not
change user profiles, Advisor assignments, schedules, wallet balances, or
existing requests. Synthetic decisions and transaction references are marked
with the `TA-EXTRA-HOURS-EXISTING-USERS-94-96-V1` prefix so they can be
identified in history and financial records. No real payment or refund is made.
The seed is insert-only and safe to rerun.

All 10 pre-existing active Advising Student accounts now have request history.
Student `61-10007` (`kareem.wahby@student.guc.edu.eg`) has all required
settlement outcomes and receipt examples. The current Coordinator account is
`coordinator@guc.edu.eg`; its password is unchanged. Existing student and staff
passwords are unchanged too.

Each active existing Advisor has a pending request that they can withdraw:

| Existing Advisor | Student page with a withdrawable request |
|---|---|
| `ahmed.advisor@guc.edu.eg` | `/advising/students/61-10006` |
| `sara.advisor@guc.edu.eg` | `/advising/students/61-10003` |
| `mohamed.advisor@guc.edu.eg` | `/advising/students/61-10007` |
| `noha.hamid@guc.edu.eg` | `/advising/students/61-10004` |
| `khaled.advisor@guc.edu.eg` | `/advising/students/61-10007` |

Use each account's existing password. The Coordinator can search for
`61-10007` in `/coordinator/extra-hours-requests` to review the Coordinator
decisions and settlement history.
