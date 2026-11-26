# Normal student home update

## Requirement and implementation

Removed the normal student's Schedule options panel and its academic-history shortcut. Notifications now fill the entire desktop sidebar, use the available height for more notices, and retain the All notifications link. The matching loading state uses six compact notification placeholders without visible loading circles/text. Mobile layouts reserve separate schedule and notification tracks to avoid loading-to-content shifts.

View schedule remains the entry point to New swap request and View swap requests. For non-processed schedules, New swap request is disabled with: “Your schedule must be processed before you can submit a swap request.” Existing-request history remains accessible. Processed schedules retain deadline checks; bachelor-project schedules retain the restriction on creating whole-schedule swaps.

## Investigation and changes

Reviewed `UI_UX_GUIDELINES.md`, normal home data fetching/layout, the shared notification skeleton, schedule swap controls, existing workspace/layout tests, and the backend's current processed-schedule/history rules. Reused current components, routes, styles and data responses. The starting working tree was clean on `propsrc&normstud`; no branch switch or commit was performed.

| File | Change |
| --- | --- |
| `client/src/pages/StandardStudentHomePage.jsx` | Remove options and obsolete fake fourth-notification preview; render notifications in the expanded area; increase this view's skeleton count. |
| `client/src/pages/standardStudentHome.css` | Single full-height sidebar track; remove unused options/preview styles; stable responsive track sizing. |
| `client/src/pages/SchedulePage.jsx` | Keep request history reachable for normal students; show disabled creation action with the processed-schedule explanation when needed. Preserve deadline and bachelor restrictions. |
| `client/testStandardStudentHome.mjs` | New delayed-loading, geometry, navigation, status and error/empty verification with intercepted fixtures. |
| `client/testSuiteScheduleWorkspace.mjs` | Preserve bachelor creation-restriction assertions while allowing access to existing-request history. |
| `docs/screenshots/normal-home/` | Loading, populated and mobile screenshots. Desktop loading/populated screenshots visually inspected. |

## Validation / database

No backend, Joi, Mongoose, authentication or schema changes were required. Existing server checks still enforce processed schedules for submission and completion. Read the existing request-history path to confirm it supports normal students without an eligible current processed schedule. No shared database was queried or modified. Browser tests intercept API responses; no migrations, seeds, emails or real swap submissions.

## Acceptance-to-test matrix

| Acceptance criterion | Expected behavior | Verification |
| --- | --- | --- |
| Remove redundant home controls | No Schedule options heading or direct academic-history/swap links on normal home | Pass: `node testStandardStudentHome.mjs` |
| Expanded notifications | Desktop notice panel aligns with schedule panel at both top and bottom, and displays notices beyond the former three-item limit | Pass: 1440×900 and 1280×600 checks |
| Matching stable skeleton | Six skeleton notices, no visible spinner, identical notification panel bounds before/after response | Pass: five desktop/tablet/mobile sizes |
| Reach swap actions through schedule | Home → View schedule → New swap request / View swap requests reaches both actual routed views | Pass: route journeys plus workspace suite |
| Non-processed restriction | Creation disabled with clear processed-schedule message; existing history stays accessible | Checked for NOT_STARTED, DRAFT, READY_FOR_STUDENT_REVIEW, READY_TO_PROCESS and REOPENED in focused home suite |
| Existing restrictions | Expired/unavailable deadlines disable new requests; bachelor schedules do not expose new whole-schedule requests | Pass: `node testSuiteScheduleWorkspace.mjs` |
| Preserve display and accessibility | Schedule/course rendering, empty/error states, All notifications link, responsive containment, keyboard details and print/download controls | Pass: focused home and workspace suites |
| Stable timetable regression | Timetable loading/populated bounds unchanged on normal and advising home | Pass: `node testSkeletonLayout.mjs /home` |
| Static verification | Lint/build/whitespace checks succeed | `npm run lint`, `npm run build`, `git diff --check` passed; existing bundle-size warning remains |

Commands run from `client`. Focused home viewport sizes: 1440×900, 1280×600, 768×900, 390×844 and 320×568. Geometry tolerates at most one CSS pixel. Existing workspace suite also checks 1024 px desktop layout, deadline errors, keyboard interactions and bachelor restrictions.

## Limits

Tests use controlled fixture data rather than live accounts. Actual swap submission/completion was not re-executed against a live backend because this change modifies navigation/presentation only. Long notification previews remain bounded; All notifications provides the complete feed. No human usability study was performed. Applicable UI checks covered consistency, visible state, navigation, error prevention, accessible labels/status messages, responsive containment and regression behavior; backend/database changes are not applicable.
