# Coordinator student-directory consolidation

## Requirement

Keep Student Directory's existing functionality, add every coordinator-facing feature from the Advising Students list, and return coordinators to the consolidated directory. Preserve the Advisor's list and all advising workspaces/permissions.

## Implemented

- Retained normal/advising students, original search/filter fields, pagination, detail modal, account controls, advisor membership/assignment, standard schedule assignment and bachelor-project controls.
- Added advising-reason, advising-schedule-status and pending-request-type filters (including no pending requests), advisor suggestions/unassigned selection, summary counters/current term, waiting-on indicator and relative update time alongside the existing exact timestamp.
- Added direct Advising details and Academic history links for advising rows. Existing Schedule and Details controls remain.
- Advising-only filters intersect the original directory results; they intentionally exclude normal students when active. They reuse the existing advising endpoint's validated filtering rather than duplicating business rules in a new backend.
- Added query-string persistence to directory filters and preserved that query when returning from advising details or direct academic-history navigation.
- Removed the coordinator's redundant Advising Students dashboard/rail entry. The Advisor's navigation is unchanged.

## Routes

| Context | Coordinator destination |
|---|---|
| Old `/advising/students` list/bookmarks | Redirects to `/coordinator/students`, retaining query |
| Back from advising details or other-details page | `/coordinator/students`, with originating directory filters |
| Back from academic history | `/coordinator/students`, with supplied originating filters |
| Schedule notification list action | `/coordinator/students` |
| Student notification without a specific student | `/coordinator/students` |

Specific advising details, academic history, schedule, removal/request and preference routes remain intact. Entity-specific notification links still open the relevant student's workspace. Existing coordinator schedule back-navigation already targeted Student Directory and is retained. Advisor paths still use `/advising/students`.

## Investigation and reuse

Compared AdvisingStudentsPage, CoordinatorStudentsPage, both directory APIs, advising filter options/summary fields, CoordinatorHomePage and all literal references to the advising list. Reused listCoordinatorStudents plus coordinator-authorized listAdvisingStudents, existing summaries and workflow metadata, existing role guards, layout, filter controls, pagination and student-details routes. Directory and advising responses are coordinated with request serials to prevent stale updates. If advising metadata fails, baseline directory results remain available with feedback; if an advising-specific filter is active, failure shows an error rather than incorrectly exposing unfiltered results.

## Files

- `client/src/pages/CoordinatorStudentsPage.jsx`: feature consolidation and persistent filter context.
- `client/src/pages/coordinatorStudentDirectory.css`: scoped mobile summary/search/title layout.
- `client/src/pages/CoordinatorHomePage.jsx`: remove duplicate coordinator navigation entry.
- `client/src/pages/AdvisingStudentsPage.jsx`: coordinator compatibility redirect; Advisor list retained.
- `client/src/pages/AdvisingStudentDetailPage.jsx`: coordinator return destination/context.
- `client/src/pages/AcademicHistoryPage.jsx`: coordinator return destination/context.
- `client/src/pages/NotificationsPage.jsx`: coordinator list fallback destinations.
- `client/testCoordinatorDirectoryConsolidation.mjs`: isolated actual-application browser checks.

## Verification

| Criterion | Test | Result |
|---|---|---|
| Existing management retained | Original normal-student details/modal and schedule-assignment control remain accessible | Pass |
| Extra advising features | Summary, direct links, reason/pending/status filters | Pass |
| Combined filters | Original directory rows intersect advising results; extra parameters sent only to advising endpoint | Pass |
| Navigation/context | Details and Back; old list redirect retains query | Pass |
| Failure safety | Advising API failure with active filter does not show unfiltered rows | Pass |
| Role separation | Administrator directory and Advisor advising list remain accessible; no coordinator redirect for Advisor | Pass |
| Responsive layout | 1440px and 390px screenshots reviewed; mobile summary control overlap corrected | Pass |
| Runtime/compatibility | No browser runtime errors; lint/build/diff checks | Pass |

Commands from `client`: `node testCoordinatorDirectoryConsolidation.mjs`, `npm run lint`, `npm run build`. Repository root: `git diff --check`.

Screenshots: `docs/screenshots/coordinator-directory/1440.png` and `390.png` use isolated fixture data. No live logins, remote database queries, writes, migrations, schema or authorization changes. Existing backend Joi validation and permissions remain responsible for both read endpoints; no new backend request contract was added. Mongoose changes: not applicable.

Limitations: tests intercept APIs and cover routing/UI, not live database transactions or every original mutation. Those mutation handlers and endpoints were not changed. The unified coordinator view performs an additional existing advising read to obtain advising metadata. Build succeeds with the existing large-chunk warning. Work remains on the current branch; no merge or push performed for this task.

Follow-up: removed the redundant Advising details row shortcut. View details remains; its modal's Manage advising draft link reaches the advising workspace. Academic history and Schedule shortcuts remain. The focused browser test now verifies this retained path and passes.
