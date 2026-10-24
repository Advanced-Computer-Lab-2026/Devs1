# UI redesign v2 — live progress

> **RESUMED at the user's explicit request, 2026-10-23 ("complete").** Final UI review and verification are in progress. All changes are saved locally and remain uncommitted. The stop checkpoint below is historical; v1 was rejected and is not the approved design direction.

## Stop checkpoint — read first

### Saved implementation

- Official GUC logo downloaded from the university website after explicit authorization: `client/public/guc-logo.png`. Reusable `GucBrand.jsx` displays it on white in both themes. Google was a visual reference only; user explicitly did **not** request OAuth.
- Login, forgot-password and reset-password redesigned in `pages/auth/AuthPages.jsx` and scoped `auth.css`: responsive teal identity, clear labels, show/hide passwords, busy/error states, reversible recovery, email entry for direct reset URLs, theme controls throughout.
- Original administrator palette restored through shared tokens: light teal `#16758b`, pale teal outer frame `#a6c9ce`, restrained surfaces; charcoal dark with cyan `#28bdd2`. Shared sidebar, tables, spacing, typography, official branding and mobile layout refined.
- Unnecessary staff dashboards removed from active flow. `/home` redirects administrator to Course offerings, coordinator to unified Students, advisor to Advising students. `app/roleNavigation.js` owns this mapping; sidebar no longer duplicates staff Home links. Student home remains for meaningful next-step guidance.
- Student home uses purposeful task cards and scheduling steps. Only the current step's explanation is expanded; “How scheduling works” preserves all explanations. Existing role restrictions, links and API contracts retained.
- Fixed coordinator row actions touching each other, dark destructive-action contrast, and a real mobile overflow bug: table wrappers now establish a positioned containing block so offscreen accessible labels stay inside the table's scroll area.
- No server, database, dependency or lockfile changes in v2. Existing uncommitted v1 work remains; no wholesale rollback occurred.

### Verification actually performed

- `npm.cmd run build` PASS after auth/palette changes. **Not rerun after all subsequent edits.**
- `npm.cmd run lint` PASS after shared frame/role-entry/card changes. **Not rerun after latest timeline/table CSS changes.**
- `node testSuiteRoleWorkspaces.mjs`: 7 PASS; `npm.cmd run test:workspace`: 43 PASS after direct staff-entry changes. These tests were updated to check the new route behavior, not retired dashboard markup. **Not rerun after latest timeline polish.**
- Added `client/testSuiteUiBrowser.mjs`: real installed Edge headless with CDP, isolated temporary profile and intercepted sample API responses. No database reads/writes and no software installation. The script uses actual pointer events and focus emulation.
- Last full browser run passed **15 checks through mobile navigation**, then stopped at schedule focus because the headless document was not focused. Fixed the harness with `Emulation.setFocusEmulationEnabled`.
- After that correction, `node testSuiteUiBrowser.mjs --schedule-only` passed **3 checks**: keyboard preview/Escape, course-details open/close/focus restoration, and no browser exceptions or unmocked requests. **The full suite has not yet been rerun with this final correction.**
- Screenshots are in `docs/screenshots/ui-v2/`. Inspected login light/dark/mobile; admin offerings light/dark; coordinator directory; student home/light/mobile; schedule/preview; course detail dialog. Screenshots use clearly isolated synthetic fixtures, not real student data.
- `verification.json` currently represents the **schedule-only 3-check run**, not full-suite completion. `failure.png` is diagnostic from an earlier failed run, not a final design screenshot.

### Exact next steps on resume

1. Re-read user's original requirements and this v2 direction. Preserve original admin colours; light mode priority; 2–3 UI colour families; do not reintroduce decorative dashboards or backend scope.
2. Fix the visual issues found in the latest screenshot review, **not yet edited**:
   - Weekly schedule currently wraps six days onto the first row and Saturday alone onto a second row at 1440px. Improve the seven-day desktop layout while preserving readable slots, mobile behavior and hover/focus previews.
   - Course-details dialog has an unintended narrower inner white panel and heavy nested shadow, likely shared `.modal-content` CSS collision. Scope the course dialog's content styles so it fills its dialog naturally. Inspect `CourseDetailsModal.jsx`, `schedule.css`, `workspace.css` and other `.modal-content` rules before editing.
   - Consider whether mobile student guidance needs further compression; all stages now fit much sooner, but task cards still follow below.
3. Rerun full `node testSuiteUiBrowser.mjs` (installed Edge requires approved unsandboxed execution; a narrow command rule was requested). Do not download Playwright. Vite must be running on `127.0.0.1:5173`.
4. Run final lint/build, 7 role SSR checks, 43 workspace checks, 12 student-workflow checks and existing 4 offering-group + 3 standard-template checks. Record actual counts/results and any limitations.
5. Review remaining page-specific forms/details in both themes; current work gives all pages shared styling but does not prove every populated workflow has been visually verified. Expand browser fixtures only as needed, keeping all backend calls intercepted.
6. Update the final v2 report and changed-file inventory. Do not claim user acceptance or full completion before review.

### Runtime / handoff

- Branch `exp2`; changes uncommitted. Do not overwrite unrelated work or reset the tree.
- Vite was started with `npm.cmd run dev -- --host 127.0.0.1`, exec session `91458`. It may terminate when the user closes; restart if needed.
- Browser test processes are closed by the harness. No active delegated work remains; palette subagent returned useful findings, then hit its usage limit.
- The user also retains the instruction: if they report 2% remaining, checkpoint and stop immediately.

## Current direction (2026-10-23)

User resumed and authorized redesign after rejecting v1. Restore the original administrator teal/charcoal identity; simplify crowding; administrator records in tables. Other roles may use purposeful cards. Light mode is the priority; dark mode must be designed deliberately. Preserve existing functionality and role journeys. UI only; backend corrections remain deferred.

Save this file after each completed step. If the user says 2% remains, checkpoint and stop.

## Completed steps

1. **Investigation:** reviewed existing uncommitted v1 changes, auth pages and API calls, route/theme loading, shared workspace, original theme and admin palette in Git. Original light accent `#16758b`, canvas `#a6c9ce`, dark accent `#28bdd2`, charcoal `#101112`. No existing Google OAuth route/client implementation found. Existing email/password and reset-code flows must remain available.
2. **Reference review:** read Google's official sign-in branding guidance and GOV.UK password input guidance. Use clear persistent labels, show/hide password, visible error feedback, restrained hierarchy. Do not add a pretend working OAuth flow. User's GUC logo reference supplies institutional identity.

## Implementation plan / acceptance

- Replace blue workspace palette with original teal identity, coordinated white/teal light surfaces and charcoal dark surfaces; retain clear focus/hover states.
- Redesign login and recovery pages around GUC branding, concise sign-in form, visible password controls and reversible recovery. Preserve API contracts.
- Rework admin landing into uncluttered grouped table navigation; improve shared sidebar, spacing, typography and page surfaces.
- Improve student/staff entry screens with clear priority and role-specific task grouping; preserve scheduling steps and advising restrictions.
- Review rendered screens in both themes and small widths if browser tooling is available; run lint/build and relevant existing UI checks. Record limitations rather than implying visual approval.

3. **Palette implemented:** restored original teal actions and charcoal dark surfaces in shared tokens, with a quieter pale teal light canvas. Existing token-based pages inherit it.
4. **Official identity:** downloaded and inspected `client/public/guc-logo.png` from `https://www.guc.edu.eg/img/guc_logo.png` with user authorization. Original image on white in both themes. User clarified Google means visual simplicity, not OAuth.
5. **Auth implemented:** replaced login and recovery with scoped responsive styles, university branding, quiet schedule illustration, persistent labels, show/hide password, busy/error feedback and recovery navigation. Recovery keeps theme controls and accepts email on direct entry. Existing endpoints unchanged. No backend/database changes.
6. **Dashboard decision:** keep useful role landing tasks and student scheduling steps, remove decorative metrics/redundant panels. Administrator uses grouped tables; other roles may use purposeful task cards.
7. **Rendered login inspected:** captured actual Edge headless screenshot at 1440×1000. Official logo loads correctly; form and illustration fit, legible light theme. Build and lint passed for auth/token changes. Edge works when run outside sandbox; no new software installed.
8. **Shared frame and role entry screens:** restored pale teal outer frame, quieter rounded workspace, official sidebar logo, readable tables, no self-return link on home. Removed redundant administrator notification panel. Student/advisor/coordinator tasks now use compact purposeful cards with restrained hover; student steps and existing links/permissions remain intact. Admin stays tabular with larger text, spacing and side actions.
9. **Browser review refinement:** the staff landing pages duplicated navigation and added a click before actual work. Removed them from the active flow: `/home` resolves to offerings for administrator, unified Students for coordinator, Advising students for advisor. Student home remains for actual scheduling guidance. Main work pages omit their self-return link. Reduced sidebar repetition and scrollbar distraction.
10. **First browser checks:** first 11 checks passed (login fields, password visibility, failed-login feedback, theme persistence, mobile login, direct reset/confirmation, recovery navigation, admin table, offering search/empty state, filter Escape/focus and coordinator directory). Run stopped at an incorrect test selector for advisor table (`advising-table`, not `coordinator-table`); correcting the harness and extending review. No backend requests were sent outside isolated fixtures.
11. **Visual polish after screenshots:** admin now opens actual offerings and fits more comfortably; removed duplicate sidebar role heading. Fixed coordinator row actions running together. Improved dark-mode destructive-action contrast. Student timeline now emphasizes current-step explanation; other explanations remain in “How scheduling works” so mobile users reach useful actions sooner. Updated SSR tests to verify direct staff entry instead of retired landing tables; 7 role + 43 workspace checks and lint passed before this polish.
12. **Browser harness correction:** the mobile focus check used JavaScript `.click()`, which does not focus the trigger like a physical click. Switched the harness to real browser pointer events; keeping the focus-restoration assertion intact.

## Next step

**Paused.** On explicit resume, follow the Stop checkpoint above. Native computer-use helper was unavailable; installed Edge headless successfully provided browser review and interaction checks without installing software.

## Sources

- https://developers.google.com/identity/branding-guidelines
- https://design-system.service.gov.uk/components/password-input/

## Verification

See the Stop checkpoint for exact executed checks and remaining verification. V1 test results do not establish v2 correctness or design acceptance; neither do screenshots imply user approval.

## Resumed completion pass — 2026-10-23

- User explicitly resumed with "complete". Re-read saved checkpoint and inspected current branch; preserved all uncommitted work.
- Completed schedule polish: seven day columns at wide widths, compact day rows on smaller screens, no duplicate Days Off panel when calendar already shows it. Previews remain within viewport and can flip above a slot. Scoped course-dialog CSS and replaced inherited modal-content with a full-width scrollable body.
- Completed audit fixes: CSV help/duplication results/preferences/prerequisites use theme tokens; clipboard reports actual awaited success/failure; financial filters and essential table columns simplified; template metadata and actions refined. See UI_V2_MODAL_AUDIT.md and UI_V2_FINANCIAL_AUDIT.md.
- Expanded positioned table containment to all shared table wrappers to prevent hidden-label mobile overflow.
- Fixed local verification cache interference by giving both SSR harnesses separate Vite cache directories; restarted development server with --force. Initial browser retries failed on stale dependency 504 responses, not application exceptions.
- Real Edge schedule-only run: **5 PASS** (seven-day desktop layout, keyboard preview/Escape and viewport bounds, full-width dialog and focus restore, mobile bounds, no uncaught exceptions/unmocked API requests). Visually inspected updated schedule and course dialog light/dark screenshots. Full browser suite and final static checks still pending below.
