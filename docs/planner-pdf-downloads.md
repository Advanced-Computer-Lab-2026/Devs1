# Planner PDF downloads

Normal and advising students can open Download on Plan or Download beside the Focus task-date controls. Both use the planner dialog and render every page of the generated PDF before enabling Download PDF. The download uses the preview's original bytes. Changing options cancels the prior request and prevents downloading stale previews; errors offer Retry preview.

Plan offers Daily (A4 portrait) and Weekly (A4 landscape), a date picker, and an option to apply the current calendar filters. Weeks run Sunday through Saturday. Classes remain included when task filters are applied. Calendar blocks are numbered and full titles/times/rooms are preserved in event-detail pages. Events crossing midnight are shown on each relevant day.

Focus exports the date selected in the right-hand task list, preserving its selection and ordering across every pagination page. Each A4 landscape page has colored task cards on the left and ruled notes on the right. Cards use the calendar category colors, scheduled times, planned durations, and circular completion indicators. Empty dates can also be downloaded. The download action uses a circular icon and the modal has a paged preview without the introductory subtitle.

## API

- `POST /api/planner/exports/plan/pdf`: `{ date: "YYYY-MM-DD", view: "daily" | "weekly", filters?: { ...calendar task filters } }`.
- `POST /api/planner/exports/focus/pdf`: `{ date: "YYYY-MM-DD" }`.

Both require authenticated normal/advising student access, validate inputs with Joi, select the signed-in student's data, and return `application/pdf` with no-store caching. They make no database changes. Official calendar classes require a processed schedule; personal tasks remain available while an advising schedule is awaiting processing. No schema changes, migrations, or new dependencies are required.

## Verification

From `server`, run:

```powershell
node scripts/tests/testPlannerPdf.js
node scripts/tests/testPlanner.js
node scripts/tests/testPlannerFilters.js
node scripts/tests/testPlannerFocus.js
node scripts/tests/testPlannerAdvising.js
```

The PDF suite uses disposable local MongoDB and writes sample documents under the workspace-level `artifacts/planner-pdf` folder. Run it before the browser suite, which uses those documents as intercepted API fixtures.

From `client`, run:

```powershell
node testSuitePlannerExport.mjs
npx eslint src/pages/PlannerExportDialog.jsx src/pages/PlannerPage.jsx src/pages/PlannerFocus.jsx src/api/plannerApi.js testSuitePlannerExport.mjs
npm run build
```

The browser suite checks previews, identical download bytes, stale-download prevention, filter options, day/month defaults, retry, modal close, selected Focus dates, and modal containment at 1440, 390 and 320 pixels. It takes no screenshots and makes no live database writes.
