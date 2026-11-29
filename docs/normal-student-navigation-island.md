# Normal student navigation island

Normal students now have Home and Schedule navigation at `/home` and `/my/schedule`. It replaces the welcome capsule on Home and the back button on Schedule. Both pages use identical island position, width, and responsive height. The capsule, typography, link padding, active state, cutout spacing, feedback queue, and notification polling reuse the advisor implementation. Two destinations use a compact 184px navigation capsule; feedback can expand up to 420px within the viewport.

On Home, Schedule is in the upper header beside navigation and metadata. Registered courses use their natural height with no section scrollbar, leaving remaining space to the timetable. The Home body can shrink within its panel so expanded course lists do not overlap Notifications on mobile.

The Home timetable, registered courses, notification sidebar, profile controls, and Schedule course details, calendar integration, export controls, and swap actions remain available. The main content has a rounded upper-left corner below navigation. Header caps are rounded, and the shared cutout uses an unclipped capsule shadow to avoid the rectangular/wedge artifacts found during the advisor implementation. Small screens stack schedule metadata below navigation; short screens use matching outer padding on both pages.

Only authenticated `STUDENT` accounts with `studentType: NORMAL` receive this island, and only at the two exact routes. Deeper pages retain existing toast feedback. Advising students use their separate grouped island; administrators and coordinators retain their existing pages; advisor routes continue using their original four destinations. Backend routes, API contracts, schemas, and stored data are unchanged. No dependencies were added.

Both normal and advising student My Schedule timetables sizes its rows to the existing table height rather than imposing an 80px minimum on every row. Content-aware rows and compact card/header padding at smaller heights fit all five slots, including stacked class cards, without vertical table scrolling. Staff viewers retain their original timetable rules. Horizontal access to weekdays on narrow screens is preserved.

## Verification

Run from `client`:

```powershell
node testNormalStudentNavigationIsland.mjs
node testAdvisorNavigationIsland.mjs
npm run build
npx eslint src/components/AdvisorNavigationIsland.jsx src/components/AdvisorNavigationProvider.jsx src/components/advisorNavigationContext.js src/components/NormalStudentNavigationRow.jsx src/pages/StandardStudentHomePage.jsx src/pages/SchedulePage.jsx
```

Both browser suites use isolated Vite servers and intercepted API fixtures without live database writes. Screenshots are saved at workspace-level `artifacts/normal-student-navigation-island` and `artifacts/advisor-navigation-island`.

| Acceptance criterion | Scenario / expected result | Actual |
| --- | --- | --- |
| Matching placement and dimensions | Home and Schedule at 1440, 1280, 1024, 768, 390 and 320px; same geometry and advisor height, no horizontal overflow | Pass |
| Matching styling | Compare advisor and normal student computed font, weight, padding and radius | Pass |
| Rounded surroundings | Rounded content corner below navigation, no clipped rectangular shadow, desktop/mobile screenshots inspected | Pass |
| Timetable and courses | All five populated slots plus stacked cards fit at seven desktop/mobile sizes; six Home course cards are fully contained with no section scrolling | Pass |
| Existing actions and feedback | Schedule link, PDF loading/success/failure/retry, no duplicate toast; island hidden for print | Pass |
| Data states | Navigation remains available with empty schedules and schedule-load errors | Pass |
| Notifications and scope | New unread notification preview and View action; deeper-page toast fallback; no student island for advising students or administrators | Pass |
| Advisor regression | Existing four-page responsive placement, filters, search, summary, modal feedback, notifications and animation | Pass |

The existing normal Home workflow checks also passed in a reduced-motion browser context, covering notifications, skeletons, course/schedule actions, swap destinations, and error/empty states. Their original default-motion run measured the notification panel during its entrance animation and failed the static-position assertion; the rerun disabled entrance animation for stable measurements. Test screenshots were kept outside the tracked documentation screenshots.

Production build and targeted ESLint pass. The existing large-bundle warning remains. Live notification delivery and production PDF generation were not exercised; those browser flows used fixtures. Backend/database validation and persistence testing are not applicable to this presentation change.
