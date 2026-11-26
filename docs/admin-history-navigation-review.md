# Administrator history navigation

Removed Standard Schedule Templates from administrator navigation and replaced its Scheduling dropdown with a direct **Schedule History** link to `/admin/schedule-history`. Academic, Bachelor and Students menus remain. The existing Scheduling dashboard card remains unchanged, as requested scope was the navbar.

Investigation confirmed requirements 28–30 assign template management to coordinators, while administrator schedule-history access is already supported. Reused the existing NavLink, route, navbar styles, focus behavior, menu dismissal and navigation-height observer.

| File | Change |
| --- | --- |
| `client/src/pages/AdminHomePage.jsx` | Remove Scheduling navigation group and template link; add direct history navigation. |
| `client/src/pages/adminHome.css` | Allow navbar container to fit available width; increase item spacing and padding; keep labels intact and wrap whole items on narrow screens. |
| `client/testAdminHistoryNavigation.mjs` | Focused real-click routing and responsive navigation checks with intercepted read-only API responses. |
| `docs/screenshots/admin-history-navigation/` | Desktop and mobile screenshots, both visually inspected. |

| Acceptance criterion | Expected / actual result |
| --- | --- |
| Remove admin template navigation | No link to standard templates: passed |
| Direct history access | Clicking Schedule History opens `/admin/schedule-history`, renders Schedule Activity History and calls the schedule-activities API: passed |
| No Scheduling dropdown | Three expandable groups remain: Academic, Bachelor, Students; passed |
| Legible responsive spacing | Navbar labels fit without clipped text or horizontal page overflow at 1905, 1440, 1280, 1024, 768, 390 and 320 px: passed |
| Preserve menu interaction | Academic menu opens; Escape dismisses it; passed |
| Static checks | `npm run lint`, `npm run build`, `git diff --check`: passed; existing bundle-size warning remains |

Executed from `client`: `node testAdminHistoryNavigation.mjs`. No runtime errors or mutations in the browser check. Existing unrelated advising-home work was preserved. No backend, permission, Joi, Mongoose, database or dependency changes were needed; those implementation checks are not applicable. No live database was accessed.

Applicable UI checks covered navigation clarity, consistent existing styling, spacing, visible keyboard focus, menu dismissal, responsive labels and actual destination routing. Backend history behavior was not retested because only the entry link changed; the route check used an empty fixture response. No human usability study was performed.
