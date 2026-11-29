# Administrator navigation island

## Requirement and acceptance criteria
Keep the Home navbar in its existing top-center position. Add the same navbar at the top left of the eight existing destinations. Translate the live navbar smoothly between Home and subpages without moving its items, changing dimensions, breaking dropdown layering, or creating sharp/stray shapes in surrounding container corners. Preserve existing page data, controls and workflows.

## Investigation and implementation
Reviewed AGENTS.md and UI_UX_GUIDELINES.md, measured the existing Home navbar, and traced all eight routes to AdvisingDirectoryLayout. Reused AdvisorNavigationProvider/AdvisorNavigationIsland for feedback, notifications, accessible announcements, queuing, modal pause and focus restoration. Extended the existing grouped-navigation component with optional inline rendering, trailing links and a class name, retaining the student/coordinator defaults.

The menu retains Home, Academic, Bachelor, Students, and the direct Schedule History link. The eight destinations are:

- Academic Terms (`/admin/terms`)
- Course Catalogue (`/courses`)
- Course Offerings (`/admin/course-offerings`)
- Bachelor Catalogue (`/admin/bachelor-projects`)
- Bachelor Offerings (`/admin/bachelor-offerings`)
- Student Directory (`/admin/students`)
- Financial Records (`/financial-records`)
- Schedule History (`/admin/schedule-history`)

Only these routes and Home enable administrator feedback islands. Detail/editor/profile/notification pages retain their existing navigation and feedback.

## Changed files
- `client/src/components/administratorNavigation.js`: shared exact route/menu definitions.
- `client/src/components/AdministratorNavigationRow.jsx`: renders the same grouped menu inline on Home and in the curved directory header on subpages.
- `client/src/components/AdministratorNavigationMotion.jsx`: observes the current capsule and translates the new live capsule from its previous route position with a 420ms easing animation. Handles pointer/keyboard navigation and browser history; skips movement for reduced motion, direct entry, role changes and viewport changes.
- `client/src/components/administratorNavigationIsland.css`: scoped Home-matching dimensions, wrapping, typography, item spacing, dropdown layers, rounded joins and message transitions. Disables the central Home card rise animation that otherwise moves the navbar target during translation. Other Home cards retain their existing entrance animation.
- `client/src/components/AdvisingStudentNavigationRow.jsx`: optional groups, trailing direct links, inline frame and navigation class; existing defaults preserved.
- `client/src/components/AdvisorNavigationProvider.jsx`: enables the shared feedback/notification behavior for the nine exact administrator routes.
- `client/src/pages/AdminHomePage.jsx`: shared navbar replaces duplicate menu code; keeps the original centered slot and control-height measurement.
- `client/src/pages/AdvisingDirectoryLayout.jsx`: administrator-only header integration shared by all eight pages.
- `client/src/App.jsx`: mounts the route-position controller inside the existing provider.
- `client/testAdministratorNavigationIsland.mjs`, `client/testAdministratorIslandMotion.mjs`: dedicated layout/menu/animation tests.
- `client/testAdvisorNavigationIsland.mjs`: updates role isolation expectation for the newly authorized administrator navbar.

## Design and accessibility
Home measurements were preserved within 1px at 1440, 1280, 1101, 1024, 768, 390 and 320px. The desktop capsule is 40px high with 32px controls, 4px padding, 1px gaps and 13px/600 item text, matching the original. Existing Home wrapping and mobile geometry remain. The subpages use matching dimensions with rounded title/content edges and no mobile filler strip. Dropdowns are opaque white and above content. Native details/summary, exclusive opening, Escape/outside dismissal, current destination styling, focus restoration and reduced motion remain supported. Message content stays at its settled menu width during capsule morphs to avoid temporary wrapping.

## Verification matrix
| Acceptance criterion | Scenario | Expected result | Actual |
| --- | --- | --- | --- |
| Preserve Home placement/style | Compare against measurements captured before implementation at seven widths | Same x/y/width/height within 1px and same control metrics | Passed |
| Eight subpage navbars | Each destination at seven widths, including wrapped/tablet/mobile | Matching Home dimensions, consistent top-left position, no overflow or item escape | Passed |
| Menus and filters | Every menu on all nine routes at 1440/390/320px; expand/close filters | Solid menus in viewport; elementFromPoint reaches every menu link; keyboard dismissal and filters work | Passed |
| Translation | Click all eight actual destinations and return to Home; sample animation frames | Begin at previous coordinates, end at left/center respectively; constant dimensions and relative item positions | Passed |
| History/reduced motion | Browser Back/Forward and reduced-motion navigation | Correct final positions; reduced motion skips translation | Passed |
| Dynamic feedback | Home message morph/return, error dismissal, queued message during term dialog | Original Home geometry restored, no row jump; modal pause and keyboard focus work | Passed |
| API failures and notifications | Failed requests on all nine routes; new notification poll; View action | Navigation remains usable; new notice enters island; notification page uses existing feedback | Passed |
| Preserve Home workflows | Existing testAdminHomeNotifications suite | Overview, notifications, term/offering links, menus and account activation continue working | Passed |
| Other roles | Coordinator animation and advising-student island suites | Existing placement, grouping, feedback and animations preserved | Passed |

Commands executed successfully:

- `npm run build` (existing large-bundle warning remains).
- Targeted `npx eslint` on App, the new administrator components/config and changed shared/page modules.
- `node testAdministratorNavigationIsland.mjs`.
- `node testAdministratorIslandMotion.mjs`.
- `node .cache/checkFinalAdministratorGeometry.mjs` after final styling refinements.
- `node .cache/checkAdministratorIslandStates.mjs`.
- `node testAdminHomeNotifications.mjs`.
- `node testCoordinatorIslandAnimation.mjs`.
- `node testAdvisingStudentNavigationIsland.mjs`.
- `git diff --check`.

Screenshots were rendered and inspected at desktop/mobile sizes; final fixture screenshots are under `artifacts/administrator-islands/` in the ACL project folder. The test fixtures intentionally include empty lists and failure states, with no live database mutations.

## Backend, database and limitations
This is a presentation/navigation change. API contracts, authorization, Joi/Mongoose validation, schemas, persistence and business rules are unchanged; no database writes, migrations or seed records were needed. Browser tests intercept API responses. Live database workflows and empirical testing with users were not performed. Existing build-size warnings remain; no new dependencies were introduced.

## Top-right corner follow-up
Applied the existing 18px container radius to the list body on all eight administrator subpages and extended the rounded join below the right-hand controls into the body, preventing both a sharp shelf and an exposed seam. Home and other roles are unaffected. `.cache/checkAdministratorRightCorners.mjs` passed on all eight routes at 1440px and 390px. Inspected the student-directory corner and verified the final join with `.cache/checkAdministratorRightCornerJoin.mjs`. Production build passed; no backend or data changes.

The control join overlaps the body by the existing 18px radius without changing header spacing. It ignores pointer events so underlying table actions remain accessible. The repaired join was rendered and inspected in the Student Directory, and the corner/overflow checks were rerun across all eight subpages at desktop and mobile sizes.

## Preserve tables beneath the corner join
Moved the rounded connector behind the list body and kept the navbar/dropdowns above it. This closes the seam without painting over table headers or changing table dimensions, padding, or data. `testAdministratorHeaderCorners.mjs` compares visible table-header screenshots with the connector visible and hidden, including a populated Student Directory fixture; table-header pixels are identical. Checks passed across all eight pages at 1440px and 390px, including dropdown hit testing, corner radius and overflow checks. Production build and diff checks passed. No backend or database changes.
