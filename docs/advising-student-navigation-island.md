# Advising student navigation island

Advising student Home and its eight grouped destinations now share one navigation component:

| Group | Destination |
| --- | --- |
| Schedule | `/my/schedule` |
| Schedule | `/my/scheduling-preferences` |
| Schedule | `/my/slot-change-requests` |
| Academic | `/my/academic-history` |
| Academic | `/my/graduation-plans-and-exit-exams` |
| Payments | `/my/extra-hours-requests` |
| Payments | `/my/payment-history` |
| Payments | `/my/wallet` |

The navbar retains Home, Schedule, Academic, and Payments, their existing destinations, dropdown styling, 36px controls, four-pixel outer padding, and responsive gaps. The shared capsule has identical dimensions and position on all nine pages: 44px high, wrapping to 84px on the narrowest screens. Its maximum width is 400px, constrained by the viewport. The current group is highlighted, its destination is marked in the dropdown, and Escape/outside interaction closes menus. Dropdowns use an opaque white surface and an elevated header stacking context, so timetable headers and summary cards cannot paint over menu links. Home retains the left-aligned academic term, Full schedule, profile, timetable, courses, and notifications.

The implementation reuses the existing island frame, feedback queue, modal detection, focus handling, reduced-motion support, and notification polling. Existing operation feedback morphs the navbar into a message and restores navigation after dismissal or timeout. Background notification checks use the existing endpoint every 30 seconds while visible. Newly received unread notifications have a View action. Scheduling-preference validation and save failures use the island. Other failed actions retain their inline recovery messages as well; messages wait while a dialog is open.

Role and path gating limits this variant to `STUDENT` accounts with `studentType: ADVISING` at these exact routes and Home. Existing Home/Back buttons are replaced; other actions, summaries, filters, refresh, export, payment, and form controls remain. Deeper history/receipt pages retain existing navigation and toast feedback. Advisor and normal student islands keep their own destinations and geometry. No routes, API contracts, authorization rules, financial logic, database schemas, or stored data were changed.

The surrounding layout uses rounded upper header corners and a rounded content corner below navigation, including pages without summary cards and collapsed summaries. Cutout backgrounds are transparent, only the inside join is painted, and the capsule shadow is unclipped to avoid wedges and rectangular backing artifacts. Narrow layouts place page controls below navigation rather than covering it. Wallet and Payments actions use a separate control row where needed, overriding the legacy mobile placement; connected lower sections avoid duplicate rounded joins. The graduation panel's upper-right cap is rounded as well.

## Verification

Run from `client`:

```powershell
node testAdvisingStudentNavigationIsland.mjs
node testSuiteAdvisingStudentHome.mjs
node testAdvisorNavigationIsland.mjs
node testNormalStudentNavigationIsland.mjs
npm run build
npx eslint src/components/AdvisorNavigationIsland.jsx src/components/AdvisorNavigationProvider.jsx src/components/AdvisingStudentNavigationRow.jsx src/components/advisingStudentNavigation.js src/pages/AdvisingStudentHomePage.jsx src/pages/AdvisingDirectoryLayout.jsx src/pages/SchedulePage.jsx src/pages/SchedulingPreferencesPage.jsx src/pages/AdvisingAcademicPlansPage.jsx
```

| Criterion | Scenario / expected result | Result |
| --- | --- | --- |
| Matching placement | Home plus all eight destinations at 1440×900, 1280×600, 768×900, 390×844 and 320×568; matching x/y/width/height | Pass |
| Consistent surrounding layout | Rounded caps and content joins, no clipped navbar shadow or horizontal page overflow; desktop/mobile screenshots inspected | Pass |
| Grouped navigation | All eight actual menu links navigate correctly; current group updates and menus close | Pass |
| Mobile menus | Schedule, Academic and Payments dropdowns remain within 390px and 320px viewports | Pass |
| Dynamic feedback | Visible width animation without height change, automatic restoration, preference save success, inline failure and retry, schedule PDF outcome without duplicate toast | Pass |
| Notifications and failures | Navbar remains available after endpoint failures; new unread notification preview and View action; no island on deeper history/notifications | Pass |
| Existing Home behavior | Populated, empty and error states across six sizes; notification containment, course display, keyboard menus, profile and notifications link | Pass |
| Other islands | Advisor and normal student regression suites retain their placement, filters, feedback, notifications and timetable behavior | Pass |

Browser verification uses isolated Vite servers and intercepted API fixtures, with no live database writes. The new suite uses populated/empty response fixtures where supplied and an explicit academic-history load failure fixture; it also tests all eight pages under API failure. Preference POSTs and PDF downloads are fixture-backed. Screenshots are saved in workspace-level `artifacts/advising-student-islands`.

Production build and targeted ESLint pass; the existing large-bundle warning remains. Live payment transactions, academic-history data, PDF generation, notification delivery, and external calendar connections were not exercised. Backend/Joi/Mongoose/persistence changes are not applicable.

Dropdown layering was additionally verified on Home and all eight destinations at 1440px and 390px: all three menus had opaque backgrounds, and hit testing confirmed every link was above page content. The production build passed after this adjustment.

## Header density and schedule sizing

The five directory destinations use a 52px title row, giving the navbar an 8px lower gap instead of reserving an unused 60px row. Graduation plans shares the navbar's top row on wider screens and stacks below it on narrow screens. Both student types now use the fitted My Schedule timetable rows, with compact spacing at smaller sizes; all five populated slots and stacked cards were checked without vertical table scrolling at seven desktop/mobile sizes. The table's existing height is preserved.

When a schedule action row contains only one action, it spans both grid columns. The advising student's View requests link therefore fills the row, while two-action rows retain equal widths. Fixture browser checks confirmed both cases. Header gap checks passed at 1440px and 1280px; mobile layout checks passed at 390px and 320px. No data or backend logic changed.

## Invalid action feedback

Completely blank scheduling-preference submissions now show an island validation message before any request is sent. A note-only submission remains valid. Missing preference values, invalid time ranges, missing group course codes, native number constraints, and server-rejected saves also use the island. Entered values remain intact. Loading, error, retry, and success share one keyed message; load failures still appear inline. Backend validation and API contracts are unchanged.

Rejected slot-change submissions/withdrawals, extra-hours choices/payments, and calendar actions also publish island errors when an island is active. Existing inline/dialog feedback is retained for correction and recovery. Successful retries replace the corresponding keyed error instead of queuing behind it.

Focused fixture checks passed for empty-save suppression, missing group codes, native group-number errors, note-only saves, server failures, preserved values, and retries. The existing slot-change modal conflict/retry test passed. Calendar failure and retry were checked with intercepted responses. No live financial transactions or database writes were performed. Production build, targeted lint, and whitespace checks passed.
