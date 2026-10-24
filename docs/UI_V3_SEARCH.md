# V3 search and filter checkpoint

Updated 2026-10-24. UI-only work; user acceptance and browser verification remain separate from implementation/lint checks.

## Student directories — implemented

- `client/src/pages/AdvisingStudentsPage.jsx`: search draft is associated with its router location; history navigation displays the search belonging to the destination URL. Pending debounce is cancelled on location changes/unmount and checks its original address before updating. Selecting/removing a filter commits pending typing together with the filter; reset preserves the current search. Loading now follows the last completed query, including history navigation. Superseded responses are ignored. Added removable filter chips with server-provided option labels, advisor names, “My assigned students”/“Not assigned” semantics and uppercase majors. Existing one-search-plus-FilterPanel pattern remains.
- `client/src/pages/CoordinatorStudentsPage.jsx`: active filter chips preserve uppercase majors and use a known advisor's full name instead of email/ID. Existing human-readable workflow/blocker labels remain intact; enum values receive readable capitalization and good standing matches its option label.
- Both search inputs now use the short placeholder `Student ID, name or email`.

### Investigation / API scope

Read both pages, the existing `FilterPanel`, API clients and advising-service filter option construction. Advising requests remain `GET /api/advising-students` with existing `search`, `advisor`, `major`, `advisingReason`, `scheduleStatus`, `pendingRequestType` parameters. Coordinator requests retain `/api/coordinator/students` and all existing keys/values. Chip formatting changes display labels only. No authorization, validation, business rules, models, endpoints or database records were changed. No database connection or fixture writes were performed.

### Checks

2026-10-24: `npx.cmd eslint src/pages/AdvisingStudentsPage.jsx src/pages/CoordinatorStudentsPage.jsx` passed (exit 0). Root owns browser integration; this subtask has not run a browser. Pending browser scenarios: Back/Forward restores search; typing then immediately navigating does not reapply a stale query; choosing a filter while typing keeps both values; individual chip removal preserves the remaining search/filters; reset preserves search; advisor/major/status chip text stays readable.

Selectors: existing `.directory-search-toolbar`, `.coordinator-search input`, `.filter-panel`, `.directory-active-filters`; remove chips use `aria-label="Remove <filter label> filter"`.

## Course catalogue — implemented

- `client/src/pages/CourseCataloguePage.jsx`: combined results heading/count, search, filters, applied filter chips and table in one catalogue surface. The visible “Search courses” label accompanies a shorter placeholder. A clear action returns keyboard focus to the search field and preserves filters. Removable chips show readable course types, uppercase majors and the selected semester. Loading/error count text is truthful. Existing inline Details, edit/delete dialogs, CSV import, creation form and all validation/payload construction remain intact.
- `client/src/pages/courseCatalogue.css`: replaces the separate padded toolbar card with an integrated search row, puts Filters directly beside the search, styles clear/chip actions, and joins the table visually to its controls. Uses current light/dark theme tokens and responsive wrapping; filter popovers remain unclipped. No additional preview panel was added because inline course details already provide that information.
- The user's clarification identified the unwanted “selector” as top navigation/More, not course filter controls. Root owns that navigation change; these filters keep their existing native selects.

Read the existing filtering logic and `courseApi.js`. Search remains local case-insensitive course code/title matching over the existing `GET /api/courses` response. Type/major/semester filtering rules, create/update/delete/import API contracts and existing business/form validation were not changed.

2026-10-24: `npx.cmd eslint src/pages/AdvisingStudentsPage.jsx src/pages/CoordinatorStudentsPage.jsx src/pages/CourseCataloguePage.jsx` passed after the final directory navigation adjustment. `git diff --check -- client/src/pages/AdvisingStudentsPage.jsx client/src/pages/CoordinatorStudentsPage.jsx client/src/pages/CourseCataloguePage.jsx client/src/pages/courseCatalogue.css docs/UI_V3_SEARCH.md` passed. Browser/build validation remains with root. No browser or backend database was accessed by this subtask.

### Catalogue selectors / pending browser checks

- H1: `Course catalogue`; unchanged H2: `#catalogue-results-heading` / `Course records`.
- `.catalogue-results-section` now contains the whole search/results surface; `.catalogue-controls-card` was removed from this page.
- `.catalogue-search-toolbar`, `.catalogue-search-field`, `#catalogue-search`, `.catalogue-search-clear` / accessible name `Clear course search`.
- Existing `.filter-panel`, `#catalogue-type`, `#catalogue-major`, `#catalogue-semester` remain. Chips are under `.catalogue-active-filters`, with accessible names `Remove course type filter`, `Remove major filter`, `Remove semester filter`.
- `.catalogue-table-scroll`, `.catalogue-table`, `.catalogue-details-btn`, `.edit-course-btn`, `.delete-course-btn` remain unchanged.
- Pending browser scenarios: search and filter composition; clear search retains filters/focus; removing one chip preserves other filters; reset filters preserves search; empty/loading/error/retry states; inline details and form open/close; keyboard/touch/desktop and narrow viewports in both themes.

## Requirement-to-check matrix

| Requirement | Expected result | Check / current result |
| --- | --- | --- |
| Advisor history consistency | A pending draft cannot overwrite navigation or reappear when revisiting an old history key | Location-bound draft, discarded on navigation; timer cancellation/address check implemented; focused lint passed; browser pending |
| Preserve combined search/filter state | Typing then selecting/removing a filter retains both changes | Same URL update commits draft and filter; source review passed; browser pending |
| Readable selected filters | CS/DMET uppercase; known advisor names; understandable status/type labels | Existing option/record labels reused; source review passed; browser pending |
| Connected catalogue layout | Search, adjacent filter button, active chips and records form one compact surface | Scoped JSX/CSS implemented; lint passed; screenshot review pending |
| Efficient corrections | Explicit search clear and individual filter removal preserve other criteria | Local state handlers preserve other criteria; focus return implemented; browser pending |
| Existing catalogue flow retained | Details, edit, delete, import, validation and APIs keep their existing behavior | Action handlers/payloads/validation untouched; interaction regression run pending root |
| No backend/data expansion | No endpoint, authorization, Joi/Mongoose or database change | No backend files or data touched |
