# Coordinator student information layout

The Coordinator overview now places Advising summary directly below the profile and account fields inside the Student info panel. The heading hierarchy is Student info (h2), Advising summary (h3), and Advisor assignment (h4). Schedule status sits beside the summary heading; advising reasons and credit-hour allowance share a row on desktop and stack on mobile. Existing typography, status badges, spacing, separators, and form controls are reused.

The summary also shows the current blocking step, the actual responsible role (for example, Waiting on Advisor), and Bachelor project eligibility. These values come from the existing summary response rather than fixed example text; an unblocked workflow says Nothing blocking, and completed bachelor projects say Done. Compact eligibility uses the existing badge without repeating the full bachelor explanation. The probation formula explanation is hidden in this Coordinator overview while the server-calculated allowance remains visible. Other views retain their existing allowance explanations.

The combined panel spans the left column. The upper-right panel switches between Schedule history (default), Bachelor project, Mandatory course candidates, and Pending requests. The rounded selector occupies the former Export CSV header position and reuses the existing keyboard-accessible picker and menu styles. Export CSV remains inside the history view. The former separate Bachelor panel is consolidated into this switcher.

The lower-right panel is titled Other student pages using the same panel heading component and placement. Four links open the selected student's Academic history, Extra hours history, Edit schedule draft, and View current schedule pages. They reuse home-page action styling with circular icons, end arrows, hover backgrounds, arrow movement, keyboard focus, and reduced-motion support. Navigation preserves the originating page state. On narrow screens all three panels stack in reading order.

Hidden views remain mounted, preserving history filters and unfinished request-response notes while switching. Mandatory candidates and pending requests reuse the existing presentation and decision handlers from the student details view. Their tables use contained horizontal scrolling on narrow screens. Short desktop screens allow the combined Student info panel to scroll, keeping advisor actions reachable.

Existing summary fetching, account retry, advisor validation, reassignment, history filtering/export, and role restrictions are preserved. No backend, API, schema, or database changes were needed.

## Acceptance verification

| Requirement | Scenario and expected result | Result |
| --- | --- | --- |
| Summary below Student info in one container | Summary follows the profile inside the Student info panel; three outer panels remain | Passed |
| Other student pages | Lower-right position, matching h2 heading, four student-specific routes, icon/arrow pairs, hover/focus behavior, and working draft link | Passed |
| Switchable right-hand content | All four dropdown choices, default history, header placement, styled menu, keyboard selection and visible content | Passed |
| Existing view state and actions | Empty/populated candidates and pending requests, retained response notes, history filters/export, Bachelor status/actions | Passed |
| Workflow and eligibility details | Draft status, Advisor/Coordinator responsibility, blocking description, Nothing blocking, Eligible/Not eligible/Done | Passed |
| Removed probation explanation | Probation allowance remains visible with no formula text or misleading standard-allowance note | Passed |
| Clear hierarchy and established styling | Nested h3/h4 headings, status beside summary, aligned facts, separated advisor form | Passed: DOM assertions and rendered desktop/mobile inspection |
| Advisor assignment remains functional | Empty/invalid email, failed request, retry, successful profile update | Passed |
| Responsive and reachable controls | 1440, 1024, 768, 390 and 375 px widths; 900, 768 and 720 px desktop heights | Passed |
| Existing student workflows | History details/filter/export, draft workspace, account retry, Back, Advisor layout and role boundaries | Passed |

Commands: `npm run build`, `npm run lint`, `node testCoordinatorStudentDetailsStyle.mjs`, and `node testCoordinatorStudentManagement.mjs` from `client`.

The browser suites use isolated API fixtures; no live database writes were performed. Screenshots are generated under `artifacts/coordinator-student-details/` in the workspace root. Human screen-reader evaluation and live backend integration were not performed. Backend validation and database migration checks are not applicable to this presentation change.
