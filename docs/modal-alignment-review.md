# Modal styling alignment review

Requirement: use administrator modal styling across all roles, without changing content, data, routes, requests, validation or open/close behavior.

Reference review: course catalogue create/edit/error/confirmation/import, academic-term create/edit/error/confirmation, bachelor catalogue/offering dialogs, duplicate offerings, administrator student details and shared profile/confirmation components. Administrator modals have content-specific dimensions rather than one universal width. The catalogue reference provides an 18px radius, 22px bold DM Sans titles, 14px supporting text, subtle border/shadow and a 6px blurred translucent teal backdrop. Academic-term form variants additionally establish rounded inputs and visible teal focus states.

| Modal family | Roles | Before / change |
|---|---|---|
| Profile | All | Already one shared component and stylesheet; retained |
| Student details | Administrator/coordinator | Already shared; retained |
| Shared confirmation | Multiple | Shared behavior already aligned; normalized shell typography, border/shadow and backdrop to catalogue reference outside catalogue/term-specific variants |
| Extra-hours decision/details; mandatory-removal and slot-change details | Coordinator/advisor | Realigned shell, typography, input appearance and backdrop |
| Payment method and insufficient-balance result | Advising student | Realigned shell, title/supporting text and backdrop |
| Course-group selection | Advisor/coordinator | Realigned shell and typography; retains existing header/body/footer layout and scrolling |
| Extra-hours request details | Student/advisor/coordinator | Realigned shell, title, typography and backdrop |
| Financial adjustment | Administrator/coordinator | Realigned shell, typography, inputs and backdrop to catalogue reference |
| Submitted graduation-plan preview and exit-exam picker | Advisor | Realigned shell and titles; retains plan/table layouts |
| Slot comparison | Advisor/coordinator | Realigned shell, heading and backdrop; comparison content retained |
| Template-update confirmation | Coordinator | Realigned shell, title and inputs |
| Scheduling-policy dialog | Advising student/staff | Realigned shell, title and backdrop |
| Swap request, group timetable and course details using SwapDialog | Normal student | Realigned shared shell/title/backdrop; retains widths, expanded variants and animation handlers |

Date-picker/prerequisite popovers and inline processing confirmations are not overlay modals; their functional widget layouts are retained. Existing shared action-button and close-icon colors/interactions are retained.

Implementation files: `client/src/modalAlignment.css` provides shared presentation rules; `client/src/App.jsx` imports it. No other production files changed for this task. Previous uncommitted navigation work is preserved. Backend, Joi, Mongoose, database changes, migrations and fixtures: not applicable; no database writes.

| Acceptance criterion | Verification | Result |
|---|---|---|
| Common shell/title typography | `node testModalAlignment.mjs`: 13 surface families with application styles loaded | Pass |
| Desktop/mobile viewport fit | Same visual fixtures at 1440x1000 and 390x844 | Pass |
| Modal behavior retained | `node testActionCompletionBrowser.mjs`: actual advisor plan and coordinator financial-modal success/failure flows | Pass |
| No component/data changes | Task diff limited to CSS and stylesheet import | Pass |
| Frontend checks | `npm run lint`, `npm run build`, `git diff --check` | Pass |

`docs/screenshots/modal-alignment-mobile.png` is a synthetic financial-modal style fixture, not a screenshot of live student data. Visually inspected. Tests do not exercise every modal's real content, keyboard flow or long-data state; all stakeholder journeys were not tested end to end. Existing dimensions, scrolling and responsive layouts were deliberately retained. Build reports the existing large-bundle warning. No claim of exhaustive accessibility or empirical user testing.
