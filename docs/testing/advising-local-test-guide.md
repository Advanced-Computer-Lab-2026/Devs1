# Local test environment: advising requirements

Covers requirements 40, 46, 48, 59, 60, 63–68, 81, 82 and 121–123. Everything runs on your machine. The database is an in-memory MongoDB that is created on start and discarded on stop. **Atlas and the team database are never touched.**

## Start

```bash
cd server
node scripts/tests/serveAdvisingLocal.js
```

Wait for `Server running on port 5000`, then in a second terminal:

```bash
cd client
npm run dev
```

Open http://localhost:5173. Every account's password is `Test1234!`.

Stop with Ctrl+C. The next start is a clean copy of the same data, so a walkthrough can be repeated as many times as needed.

To test the deadline reminders (requirement 121), start with `DEADLINE_DAYS=2 node scripts/tests/serveAdvisingLocal.js`.

## What the script loads

1. The project seeds, in order: academic terms, courses, users and students (`seedDatabase.js`), transcripts, bachelor projects, advising data and schedule calendar data.
2. A published course offering for every course of the current term (Winter 2026/2027). Offerings are created through the app's own `createCourseOffering` service.
3. The extra cases in `server/scripts/tests/helpers/advisingLocalScenarios.js`. The project seeds alone cannot produce these:

| Case | Why | Requirements |
|---|---|---|
| 61-10001's draft courses are optional | The calendar seed marks every course mandatory, so nothing could be removed | 59, 60, 63 |
| 61-10001's in-progress records for this term are cleared | Courses in progress cannot be requested as extra hours, so no companion course was possible | 60 |
| 61-10010 failed CSEN 301 | A failed mandatory course that is offered this term | 63, 64 |
| MATH 501 has CS tutorial group 3 (Thu 15:45, c7.310) | A free group to move a slot to | 40, 48 |
| 61-10005's schedule is Ready for Student Review | The student can request slot changes; staff can process it | 40, 46, 48, 81, 82 |
| Bachelor offering BP-001 is published (Sun 08:15, C7.201) | The project needs a published offering in the term | 60 |
| 61-10001 has EGP 20,000 in the wallet and installment `LOCAL-INST-61-10001` due in 30 days | Lets the companion extra hours be paid from the wallet or deferred to the next installment | 60 |

## Accounts

| Role | Email | Use |
|---|---|---|
| Advisor | `ahmed.advisor@guc.edu.eg` | Advisor of 61-10001 (bachelor project) |
| Advisor | `sara.advisor@guc.edu.eg` | 61-10005 and 61-10010 |
| Advisor | `khaled.advisor@guc.edu.eg` | 61-10002 (mandatory courses) |
| Coordinator | `coordinator@guc.edu.eg` | Approvals, removal requests, history, dashboard |
| Administrator | `administrator@guc.edu.eg` | Students, history, bachelor catalogue |
| Student | `ahmed.hassan@student.guc.edu.eg` | 61-10001: semester 7, eligible for the bachelor project |
| Student | `mostafa.adel@student.guc.edu.eg` | 61-10005: schedule ready for review |
| Student | `youssef.ali@student.guc.edu.eg` | 61-10003: semester 7, eligible (Spring planning) |
| Student | `mahmoud.tarek@student.guc.edu.eg` | 61-10008: semester 7, **not** eligible |

## Requirement 60 walkthrough: bachelor project

> Advisor / Coordinator: add the bachelor project to an eligible student's schedule and select whether it will be taken in Winter or Spring. A bachelor student may take up to four courses with the project: at most two core courses and two humanities. These courses are treated as extra hours and follow the extra-hours approval and payment flow.

1. Sign in as `ahmed.advisor@guc.edu.eg` and open `/advising/students/61-10001`. The Bachelor project panel shows **Eligible** with **Winter (this term)** and **Spring (planned for the next Spring term)**.
2. Taking the project this term requires an empty draft. Click **Remove from draft** on CSEN 701.
3. Choose **Winter** and click **Add bachelor project to this term**. The panel shows *In draft · Winter* and *Courses with the project: 0 / 4 · core 0 / 2 · humanities 0 / 2*. The credit-hour allowance becomes 0, because the project uses the whole standard allowance.
4. Under **Bachelor project offerings**, click **Add to draft** for BP-001.
5. Click **Add to draft** on CSEN 702. This is refused, because a companion course needs approved and settled extra hours first.
6. In **Request extra credit hours**, tick CSEN 701, CSEN 702 and CSEN 703. *At most two core courses can be taken with the bachelor project* appears. Untick CSEN 703; the summary reads *10 extra hours · estimated cost EGP 8,000*. Click **Submit extra-hours request**.
7. Sign in as `coordinator@guc.edu.eg`, open `/coordinator/extra-hours-requests`, click **Review** on 61-10001's request, enter a note and click **Approve request**.
8. Sign in as `ahmed.hassan@student.guc.edu.eg` and open `/my/extra-hours-requests`. Settle the request one of two ways:
   - **Pay now → Wallet**: paid at once, and the wallet drops from 20,000 to 12,000.
   - **Add to next university installment → Confirm EGP 8,000 on next installment**: an outstanding charge is added to `LOCAL-INST-61-10001` and the wallet is not charged.
9. As the Advisor, add CSEN 701, then CSEN 702. Both are accepted and the panel shows *core 2 / 2*. Adding CSEN 703 is refused with the two-core message.
10. The project cannot be removed while the companion courses are in the draft.
11. Open `/advising/students/61-10008`. It shows **Not eligible**, the missing semester 1–6 courses, and no add button.
12. Sign in as `coordinator@guc.edu.eg`, open `/advising/students/61-10003`, choose **Spring** and click **Plan bachelor project for Spring**. The Winter draft keeps its normal allowance.

**Humanities limit.** In Winter no humanities course is open to this student: German 1–4 are already passed, and Introduction to Management and Project Management run in Spring. The two-humanities and four-course limits are therefore covered by the automated suite below rather than by the walkthrough.

## Automated checks

Run these with the local environment started.

```bash
cd client
node testE2EBachelorProject.mjs
```

This runs steps 1–12 in a real browser against the running app (12 checks). It changes the data, so restart `serveAdvisingLocal.js` before running it again.

```bash
cd server
TEST_MONGODB_URI="mongodb://127.0.0.1:27999/?replicaSet=testset" MONGODB_URI="mongodb://127.0.0.1:27999/?replicaSet=testset" node scripts/tests/testSuiteReq60.js
```

This runs the API and database checks (19 checks), including the two-humanities and four-course limits. It uses its own temporary database on the local server and drops it afterwards. Set **both** variables, so the suite cannot fall back to the Atlas URI in `.env`.
