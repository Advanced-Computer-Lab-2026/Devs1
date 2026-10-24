# UI redesign v3 — current direction and checkpoint

## User direction — 2026-10-24

V2 visual direction rejected. User requests original administrator design from `main`, less crowding, NO left sidebar for any role, custom creative portal logo, Google-like login composition with logo beside form, profile and notifications at top right, useful hover interactions, and better role-specific search. Light first, deliberate dark mode. Earlier role/workflow/access requirements remain. Backend correctness is deferred.

## Safety and baseline

- Work only on `exp2`; read `main` through `git show` only. Main hash before this pass: `8b2b4c77a51f0fe4cc3d88c8154b8138c988e052`.
- Preserve existing uncommitted work. No checkout/reset, database operations or dependency installs.
- V2 lint/build and 69 offline checks passed before v3. V2 full browser run was interrupted; do not claim a final full browser pass.
- User asks frequent checkpoints at low quota; if they signal 2%, immediately save and stop.

## Decisions and completed investigation

1. Read original main AdminHomePage, AdminPageShell, adminHome.css and theme. Preserve teal/charcoal, rounded panels and compact top-right controls; remove fake progress/service claims and decorative dashboard filler.
2. Reviewed active shell, login/recovery, profile/notification API, shared table/search styles and role routes.
3. Reference review: W3C content-on-hover/focus guidance (dismissible, hoverable, persistent); USWDS search guidance (clear label/action). Sources: https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html and https://designsystem.digital.gov/components/search/ .

## In progress

- Root: custom vector portal logo, horizontal shell, top-right hover/click previews, common spacing/search treatment, routing/tests/screenshots.
- Auth delegate: centered two-column login/recovery with brand beside form, no decorative mock timetable.
- Admin delegate: useful main-inspired overview using actual offering/term responses, table rather than decorative cards.

## Verification

V3 not yet verified. Prior results do not establish v3 behavior or visual acceptance. All browser reviews use intercepted synthetic responses and no database.

## Completed auth step — 2026-10-24

- Rebuilt `AuthLayout` in `client/src/pages/auth/AuthPages.jsx` as one centered, two-column sign-in panel: custom GUC brand and account context beside the form on desktop, above it on mobile. Removed the marketing heading, decorative timetable, duplicated brand text and profile glyph. The theme control remains at the top right; recovery screens retain explicit sign-in links.
- Replaced `client/src/pages/auth/auth.css` with scoped styling for the new panel: white/light and charcoal/dark surfaces using the shared teal palette, labelled 51px fields, restrained dividers, visible keyboard focus, responsive wrapping and reduced-motion support. Brand rendering/styles remain owned by the shared `GucBrand` component.
- Preserved login, reset-code request, reset validation, mismatch focus, password visibility, loading/error/success states, route state and theme handlers. No backend, database, OAuth or dependency changes.
- Verification: `npx.cmd eslint src/pages/auth/AuthPages.jsx` from `client` passed; scoped `git diff --check` passed. Browser rendering and interaction verification remains with the root v3 pass. The old image-only brand assertion in the browser harness needs the root's corresponding vector-logo update.

## Saved stage — shell and identity

- Custom vector G portal mark with a raised timetable slot is used through GucBrand on every signed-in page and beside the login form. The official asset remains; custom mark identifies the portal.
- Persistent left sidebar replaced with horizontal primary navigation and More disclosure. Profile/account/logout and notification previews are at the top right. Hover/click/Enter/ArrowDown/Escape/outside click supported; only one header popover opens at a time.
- Notification previews use the existing API on open, without marking items read on hover. Shell is keyed by signed-in account to avoid stale account previews.
- Added portalShell.css: rounded original teal frame, charcoal dark surfaces, wider work area, table hover, labelled search/filter toolbars and responsive navigation.
- Restored admin /home overview, rendered offering table and actual counts, academic dates. Auth layout complete. Root lint passed after shell edits; admin delegate final checks still running.
- Browser verification pending; old v2 sidebar/logo assertions being updated. No user-acceptance claim. Vite session49432 on127.0.0.1:5173.

## Latest steering and saved changes — 2026-10-24

- User clarified rejected selector = top navigation/More, not filter fields. Replaced entire tab row with one Browse workspace launcher: all role destinations together in an accessible expandable grid; no sidebar, no More menu.
- User requested independent software-company identity. Product brand now **Veyra Campus**, custom folded-V vector mark, favicon and browser title. University references remain only where they describe real academic data/credentials, not company branding.
- Read Carbon UI shell header and GOV.UK service navigation references for coherent header zones and predictable navigation. Sources: https://www.carbondesignsystem.com/building-blocks/core/components/ui-shell-header/specifications and https://design-system.service.gov.uk/components/service-navigation/ .
- Admin overview now has a restrained 290px right support column: actual academic dates (max2 terms) and one Quick access card. Tables/counts remain main content; cards stack below on smaller screens.
- Directory search fixes and catalogue integrated search/filter/results are saved (UI_V3_SEARCH.md).
- Course-offering search now has one connected result surface, visible label, clear action and a side preview. Details inspect setup/capacity while preserving search. Open/edit/delete moved to the preview; Delete retains existing confirmation. Preview keyboard focus/Escape behavior implemented. New offeringWorkspace.css.
- V3 browser run passed22 checks through CSV import before a stale harness selector (`.offering-duplicate-button`, actual button class secondary-button) stopped the run. Correcting the harness, not calling this full-suite completion.
- Full lint passed before latest launcher/branding/offering changes. Earlier V3 SSR8+46 passed before final launcher revision. Final checks still required; don't carry previous counts forward as final.

## Verified checkpoint — before final visual polish

- Full installed-Edge fixture suite: **31 PASS**, no uncaught exceptions or unexpected API calls. Tested auth/recovery, themes/mobile, restored admin tables, profile hover/Escape, notifications, filtered course preview/focus restore, coordinator/advisor/student navigation, weekly schedule/dialog, import clipboard success/failure, duplicate results, finance dates/detail return, preferences, profile and payment tabs.
- Visually reviewed Veyra login, admin overview with restrained right cards, course preview and other role pages. Corrected search-icon/text overlap and native delete-button styling found in screenshots. Header gets an app-grid icon and aligned page context after reviewing Carbon/GOV.UK references.
- `main` hash rechecked unchanged; no server diff. Full lint/build passed; SSR8+46 passed. Final CSS/icon polish and expanded browser checks are now running.
