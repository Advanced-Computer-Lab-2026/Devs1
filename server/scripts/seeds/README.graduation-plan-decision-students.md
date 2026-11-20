# Graduation-plan decision students

This seed creates four transcript-validated advising-student profiles in
`devs1`, each assigned to Noha Hamid. Their semester 1–10 histories are built
from the actual catalogue and checked with the transcript validator.

| Student | ID | Starting workflow state | Test path |
|---|---|---|---|
| Ibrahim Amr | `99-99301` | Submitted, completable within one year | Coordinator can accept |
| Hana Sherif | `99-99302` | Eligible, no graduation plan | Advisor can create and submit |
| Seif Mohamed | `99-99303` | Submitted, completable within one year | Coordinator can reject |
| Jana Ramy | `99-99304` | Semester 8, completed semesters 1–7, no plan | Advisor can create a graduation plan |

Emails are `ibrahim.amr.graduation@student.guc.edu.eg`,
`hana.sherif.graduation@student.guc.edu.eg`, and
`seif.mohamed.graduation@student.guc.edu.eg`, and
`jana.ramy.graduation@student.guc.edu.eg`. All use `Test1234!`.

From `server`, preview the identity, transcript, and plan validation:

```powershell
node scripts/seeds/seedGraduationPlanDecisionStudents.js
```

After reviewing the dry-run output, insert the fixtures:

```powershell
node scripts/seeds/seedGraduationPlanDecisionStudents.js --apply
```

The script refuses databases other than `devs1`. It requires the course
catalogue, active Noha Hamid and Coordinator accounts, and the next three
future academic terms. Existing fixture data and plan edits are not overwritten.
