# Exit-exam graduation-plan student

The exit-exam fixture creates Ahmed Sameh Ibrahim Lasheen as an advising
student in the `devs1` database. It uses the real course catalogue and transcript
validator to build a semester 1–10 DMET transcript with one outstanding failed
course, `DMET 904`. The seed assigns Noha Hamid and creates a pending exit-exam
request for Coordinator review and a submitted graduation plan that includes
that pending request. This lets the Coordinator exercise the decision directly
from the plan's Exit exam panel.

From `server`, run a no-write validation first, then apply the fixture:

```powershell
node scripts/seeds/seedExitExamStudent.js
node scripts/seeds/seedExitExamStudent.js --apply
```

The script refuses to run against a database other than `devs1`. It is
insert-only: rerunning it does not reset the password or overwrite transcript,
assignment, request, or draft changes made after seeding. It requires the
catalogue, Noha Hamid's active Advisor account, an active Coordinator account,
and future academic terms to exist first. Run `seedDatabase.js`,
`seedCourses.js`, and `seedAcademicTerms.js` to create that base data as needed.

## Fixture account

| Role | Email | Password | Student ID |
|---|---|---|---|
| Advising student | `ahmed.sameh.lasheen@student.guc.edu.eg` | `Test1234!` | `99-99115` |

Sign in to the Coordinator view and open Ahmed's submitted graduation plan.
The pending `DMET 904` request appears in the plan's Exit exam panel, where it
can be approved or rejected with a response note. The seed creates this
submitted fixture state so that the embedded decision flow can be exercised.

The pending request and submitted plan are test fixture data; the seed supplies
them so the Coordinator can exercise the embedded decision flow without
creating a request through the Advisor interface.
