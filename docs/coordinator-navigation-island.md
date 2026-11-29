# Coordinator navigation island

## Requirement and investigation
Extend the existing left-aligned Home navbar to its nine destinations, preserving Home dimensions, grouped items, spacing and rounded surrounding panels. Reused the shared AdvisorNavigationProvider/AdvisorNavigationIsland message system and AdvisingStudentNavigationRow grouped navigation. Reviewed AGENTS.md and UI_UX_GUIDELINES.md.

## Scope and changes
- `client/src/components/coordinatorNavigation.js`: one source for Home and nine destination paths, retaining existing menu order and labels.
- `client/src/components/CoordinatorNavigationRow.jsx`: shared coordinator navbar and mobile notification/profile utilities to match Home positioning.
- `client/src/components/coordinatorNavigationIsland.css`: scoped Home geometry, typography, shadow, responsive wrapping, shadow-free capsules, solid dropdown layers and rounded container joins.
- `client/src/components/AdvisingStudentNavigationRow.jsx`: accepts optional groups/accessible label; existing student defaults retained.
- `client/src/components/AdvisorNavigationProvider.jsx`: enables existing notification polling, operation feedback, animation, queue, pause and focus restoration on the ten exact coordinator routes.
- `client/src/pages/CoordinatorHomePage.jsx`: replaces duplicate navigation with the shared island and notification count.
- `client/src/pages/AdvisingDirectoryLayout.jsx`: coordinator-only shared header integration for pending work, students, schedule history, templates, extra-hours requests and financial records.
- `client/src/pages/CoordinatorGraduationPlansPage.jsx`, `CoordinatorMandatoryRemovalRequestsPage.jsx`, `SlotChangeRequestsPage.jsx`: coordinator island integration in custom headers.
- `client/testCoordinatorNavigationIsland.mjs`, `testCoordinatorHomeNavigation.mjs`, `testAdvisorNavigationIsland.mjs`: geometry, interaction and role-scope coverage.

The nine destinations are Pending work, Mandatory-course removals, Student Directory, Graduation Plans, Schedule activity history, Standard Schedule Templates, Slot-Change Requests, Extra-hours requests, and Extra-hours Financial Records. Detail/editor routes keep their existing navigation and feedback.

## Design and accessibility
The capsule keeps Home height (44px desktop, 84px when wrapped), item spacing and left position. Desktop container joins use radial corner cutouts rather than rectangular layers below the navbar. Narrow screens keep Home utility controls above the capsule, with separate rounded content below. Menus are opaque white, above page content, and constrained to the viewport. Native details/summary supports keyboard activation; Escape closes and restores focus. Only the current group receives the active background. The shared message island keeps accessible status/alert announcements, dismissal, reduced-motion support, and pauses messages during modal interactions.

## Validation and database
Presentation-only: Joi, Mongoose, database persistence, migrations, and server business rules are not applicable. No backend/API/schema changes and no database writes. Browser tests use intercepted API fixtures, including empty and failed list states, with no live records modified.

## Verification

Production build, targeted ESLint, coordinator Home checks, coordinator filter checks, advisor regression suite, and advising-student regression suite passed. Final coordinator suite also checks that every item fits inside its capsule, including subpixel rounding at 1280px.
| Criterion | Scenario | Expected | Result |
| --- | --- | --- | --- |
| Same placement and size | Home plus nine paths at 1440x900, 1280x600, 768x900, 390x844 and 320x568 | Geometry matches Home within 1px | Passed |
| Dropdowns above content | Every group on every path at desktop/390/320 | Opaque white; elementFromPoint reaches each link; no horizontal overflow | Passed |
| Navigation | All nine links, current group, Escape/outside dismissal | Correct route and restored controls | Passed |
| Dynamic feedback | Operation message enters and returns | Width morph, constant height, usable navigation restored | Passed |
| Existing Home | Left alignment, seven viewports, grouped menus | Preserved appearance and interactions | Passed |

Commands: `npm run build`; targeted ESLint on changed components/pages; `node testCoordinatorNavigationIsland.mjs`; `node testCoordinatorHomeNavigation.mjs`; `node testAdvisorNavigationIsland.mjs`; `node testAdvisingStudentNavigationIsland.mjs`; `node .cache/checkCoordinatorIslandFilters.mjs`; `git diff --check`.

Screenshots: `artifacts/coordinator-islands/` and `artifacts/coordinator-home-navigation/` under the ACL project directory. Actual screens were inspected at desktop/mobile sizes. Build retains the pre-existing large-bundle warning. Live database workflows and backend authorization were not retested because their code is unchanged. Loading, empty/error fixture states, keyboard behavior, role boundaries and responsive layout are covered by browser checks.

## Navbar width and shadow follow-up
Widened the coordinator capsule to 600px where space allows, with the same width on Home and all destinations. The capsule grows with wrapped content on narrower screens so Extra Hours cannot fall outside its background. Removed the capsule drop shadow for coordinator only. Verified item containment and matching Home geometry at 1440, 1280, 1101, 768, 390 and 320px, plus message restoration; production build passed. The width/shadow checks use `.cache/checkCoordinatorNavbarWidth.mjs` and `.cache/checkCoordinatorNavbarShadow.mjs`.

## Compact navbar edges
Changed coordinator capsule width from a fixed 600px to the content width, capped by the available space. This keeps 4px padding at each end on a single row while preserving gaps between items. The capsule still grows around wrapped content, and messages retain the original height. The existing focused browser checks passed at 1440, 1280, 1101, 768, 390 and 320px; production build passed. Inspected the rendered Home screenshot to confirm both compact ends and Extra Hours containment. Other roles are unaffected.

## Mandatory-course removal header
Removed the visible loaded/total request count and removed the unused third grid column that kept the search away from the right edge. The existing mobile single-column layout remains. Scoped search styling affects only this page. `.cache/checkRemovalHeader.mjs` passed at 1440px and 390px with both collapsed and expanded search controls; no horizontal overflow or runtime errors. Backend and database validation are not applicable.

## Removal table top spacing
Added 16px top padding to the mandatory-course removal list body so the table has space below its header. The selector is scoped to this page; request data and table behavior are unchanged.

## Slot-change requests navbar spacing
Removed vertical padding from the coordinator-only title/search strip so the header no longer adds excess space below the navbar. The desktop navbar-to-content gap is now 8px. `.cache/checkSlotRequestNavbarGap.mjs` passed at 1440px and 390px, checking the desktop gap and horizontal overflow. Other roles and pages are unaffected.

## Smooth coordinator navigation return
The menu previously reflowed with the animating capsule width, briefly sending Extra Hours onto a second row. The coordinator menu now retains its content width (capped by the available viewport space), independently of the capsule width. On return it fades in after the 300ms expansion, preserving compact edge padding and the existing item gaps. Reduced-motion users receive the navigation immediately. Styling is scoped to coordinator; shared components, backend, authorization and database behavior are unchanged.

`node testCoordinatorIslandAnimation.mjs` passed. The browser samples every animation frame on Home, Slot-change requests and Graduation Plans at 1440px and 390px. Assertions verify unchanged item coordinates relative to the menu, no temporary wrapping, constant capsule height, visibility only after expansion, full opacity on completion, reduced motion and keyboard focus restoration. Production build and `git diff --check` passed. The existing large bundle warning remains.
