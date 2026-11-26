# Advising student home update

## Requirement

Remove the Payments & Wallet home section while preserving every destination in the existing navbar. Extend Notifications into the freed space and match its skeleton to the expanded panel without loading-to-content movement.

## Investigation and changes

Reviewed the project UI guidelines, advising home layout and navigation, shared dashboard notifications/skeleton components, student routes, and existing responsive/geometry tests. Initial working tree was clean on `advisingstudentpage`.

| File | Purpose |
| --- | --- |
| `client/src/pages/AdvisingStudentHomePage.jsx` | Remove the duplicate payment action panel; retain `paymentLinks` in the navbar; request six notification skeleton cards for this view. |
| `client/src/pages/advisingStudentDashboard.css` | Extend desktop Notifications from the header through the final grid row; remove obsolete payment-panel placement and hiding rules. |
| `client/src/pages/DashboardNotifications.jsx` | Allow a view-specific skeleton count, retaining the default of three for other callers. |
| `client/testSuiteAdvisingStudentHome.mjs` | Assert panel removal, full-height notification alignment, preserved navbar links, containment and existing home interactions; save populated screenshot. |
| `client/testSkeletonLayout.mjs` | Assert six advising placeholders and unchanged notification bounds after data arrives; save loading screenshot. |
| `docs/screenshots/advising-home/` | Populated/loading screenshots for visual review. |

Preserved navbar destinations under **Payments**:

- Extra-Hours Requests → `/my/extra-hours-requests`
- Payments & Deferred Charges → `/my/payment-history`
- My Wallet → `/my/wallet`

## Verification matrix

| Acceptance criterion | Expected result | Actual result |
| --- | --- | --- |
| Remove redundant section | No Payments & Wallet heading or payment action panel in the home DOM | Passed for populated, empty and error states |
| Preserve access | Each of the three navbar links appears once, is visible when Payments opens, and retains its existing route | Passed |
| Fill freed space | Desktop Notifications aligns with the top greeting row and bottom of the timetable/course panel | Passed at 1440×1000, 1440×768 and 1280×600 |
| Responsive layout | Panels and notification footer stay within the viewport; no page overflow | Passed at the three desktop sizes plus 768×600, 390×844 and 320×568 |
| Match loading layout | Six notification placeholders; notification x/y/width/height unchanged after response, within one CSS pixel | Passed at five viewport sizes |
| Preserve home behavior | Schedule/course rendering, notification empty/error states, grouped navigation, Escape/outside dismissal, profile and All notifications | Passed |
| Shared-component regression | Normal-student home and coordinator chart layout checks remain successful | Passed in focused `/home` geometry suite |
| Static checks | Lint, build and whitespace checks | Passed; existing bundle-size warning remains |

Commands run from `client`: `node testSuiteAdvisingStudentHome.mjs --screenshots`, `node testSkeletonLayout.mjs /home`, `npm run lint`, `npm run build`. Also ran `git diff --check`.

The populated advising-home screenshot was visually inspected. Tests use intercepted fixture responses. Backend/API contracts, authorization, Joi, Mongoose and database changes are not applicable; no live database was queried or modified. Payment transactions and live payment-provider flows were not executed because only duplicate home navigation was removed. No dependencies were added, and no commit was created.

Applicable UI checks covered consistency, reduced navigation clutter, visible loading/empty/error states, preserved keyboard menu behavior, accessible existing navigation labels, responsive containment and stable layout. No human usability study or exhaustive browser/zoom testing was performed.
