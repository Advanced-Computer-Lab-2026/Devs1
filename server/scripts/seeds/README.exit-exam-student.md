# Exit-exam graduation-plan student

The exit-exam fixture creates Ahmed Sameh Ibrahim Lasheen as an advising
student in the `devs1` database. It uses the real course catalogue and transcript
validator to build a semester 1–10 DMET transcript with one outstanding failed
course, `DMET 904`. The seed also assigns Noha Hamid, adds a synthetic approved
exit-exam request for that course, and creates an unsubmitted graduation-plan
draft that uses the exit exam.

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

Sign in to the Advisor view with Noha Hamid's existing account, open Ahmed's
student detail, and use the graduation-plan builder to inspect the draft or
save changes. The fixture is set up so `DMET 904` is the only remaining course
and the approved request makes it eligible for the exit-exam option. The
preseeded plan remains `DRAFT`; the seed never submits it.

The approved request is test fixture data: the current application exposes the
student's request history and graduation-plan use of an approved request, while
this seed supplies the approved state needed to exercise that path.
