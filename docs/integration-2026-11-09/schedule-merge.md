# Schedule/advising merge checkpoint

Target: merge origin/main `fc85ec8` into exp2 `470c31e`, retaining the Veyra interface. Updated 2026-11-09.

Owned scope: `SchedulePage.jsx`, `EligibleAdvisingCourses.jsx`, `AdvisingStudentDetailPage.jsx`, `SlotChangeRequestsPage.jsx`, `MySlotChangeRequestsPage.jsx`, `advising.css` under `client/src/pages`.

Investigation completed: read AGENTS.md; compared HEAD, origin/main and current conflicts. Main adds versioned slot assignment/removal, credit-hour validation/bachelor reservation, schedule readiness/processing/reopening, student slot request creation, staff comparison/decision dialogs and extra-hours/graduation links. Exp2 supplies schedule hover/focus previews, disclosure sections, table-based requests, shared theme and state-aware return links.

In progress: compose both implementations in the assigned files. Shared shell/routes, newly merged component internals and payments are owned by other integration work. No index writes, checkout/reset/commit or database operations performed by this subtask. Verification is pending until conflict composition is complete.
