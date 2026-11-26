# Local student schedule history controls

Requested: staff-only search, collapsible search/filter controls, and CSV export in student details. Global history unchanged.

Changed `StudentScheduleHistory.jsx` to export the currently loaded filtered entries with a student-specific filename. Export is disabled during loading/errors/empty results. Added `studentHistoryCsv.js` (quoted CSV cells, escaped quotes/newlines, spreadsheet-formula protection and UTF-8 BOM) and `studentScheduleHistory.css` (compact heading/disclosure layout). Changed `ScheduleHistoryFilters.jsx`, used only by local history, to put all controls inside a native details/summary disclosure, collapsed initially. Existing search icon, action choices, UTC date ranges, clear/apply controls and date validation remain.

Changed only `getStudentScheduleHistory` in `scheduleActivityService.js` to search staff snapshot name/email using an escaped case-insensitive literal regex. Student scoping remains mandatory. Global search implementation is unchanged. Existing route role restrictions, student parameter validation and Joi query validation are reused. No schema/write paths changed. CSV uses the unpaginated local response, so all matching entries are exported without a new endpoint or broader permissions.

| Criterion | Verification | Actual |
|---|---|---|
| Local staff search only | Isolated backend integration: name/email match; student ID and regex punctuation do not | Pass |
| Student scope, global behavior and authorization retained | Existing unified-history integration suite | Pass |
| Date validation retained | Reversed local date range rejected; existing inclusive/global checks | Pass |
| Collapsible controls | Browser: initially hidden, expand, search/apply, collapse/reopen retains query | Pass |
| CSV | Browser download filename/content; formula/quote/newline escaping; empty header-only utility | Pass |
| Export disabled without rows | Browser empty-result check | Pass |
| Responsive rendering | Browser controls at 390px | Pass |
| Frontend compatibility | npm run lint; npm run build; git diff --check | Pass |

Commands: `node server/scripts/tests/testUnifiedScheduleHistory.js` from repository root; `node testLocalScheduleHistory.mjs`, `npm run lint`, `npm run build` from client. Test fixtures use isolated test storage and intercepted browser API responses; no shared database records were changed. Build succeeds with the existing large-chunk warning. Every stakeholder page was not tested against the live server; the shared local-history component was tested directly. Previous modal work was preserved.

Follow-up: aligned Export CSV and Search and filters in one shared toolbar with equal control heights. The expanded form uses the full available width beneath the toolbar. Coordinator/admin student details already call the same StudentScheduleHistory through AdvisingSummary, so both receive the staff-only search, collapsible filters, CSV export and fitted table. No separate coordinator history implementation or routing change was required. Browser assertions passed for both roles inside student-details modal styling at 1440px/390px, collapsed and expanded; existing CSV/search/empty/overflow checks also passed. Modified ScheduleHistoryFilters.jsx, StudentScheduleHistory.jsx, studentScheduleHistory.css and testLocalScheduleHistory.mjs. No backend/database changes in this follow-up.
