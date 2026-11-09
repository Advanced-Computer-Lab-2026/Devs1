# Main → exp2 integration — live checkpoint

## Authorized objective

Bring the newer main history and all its implemented workflows into `exp2`, preserving the Veyra UI/UX, role restrictions, forms, tables, search, previews, responsive light/dark themes and existing behavior. Resolve conflicts deliberately; verify the combined result. Additional hover polish is allowed where it improves usability. No shared database changes, destructive seeds, pushes or changes to the local main branch are needed.

## Baseline — 2026-11-09, Africa/Cairo

- Current branch: `exp2`; starting HEAD `470c31e` (req73 credit-hour totals). UI commit: `84848b4`.
- Shared base: `8b2b4c77a51f0fe4cc3d88c8154b8138c988e052`.
- Local main before fetch: `963d56ebb1291d9c372d3c06b8546db1230c9c88`; 71 main commits vs 2 exp2-only commits.
- Fetch completed successfully. Remote main advanced to `fc85ec8`; integrate the fetched `origin/main` target, leaving local `main` untouched.
- Tracked files and index were clean. Eight pre-existing untracked audit documents are user work and must remain untouched: `all8-regression-2026-11-08.md`, `req114-fresh-audit-2026-11-08.md`, `req115-fresh-audit-2026-11-08.md`, `req73-fresh-audit-2026-11-07.md`, `req73-pull-audit-2026-11-08.md`, `req80-fresh-audit-2026-11-07.md`, `requirements-audit-2026-11-03.md`, `requirements-implementation-map.md` (all under docs).

## Investigation findings

- Incoming work includes processing/reopening advising schedules, slot-change submit/review/compare, payment/receipt/history and financial adjustments, whole-schedule swaps, graduation plans, exit-exam statuses, pending-work queues, schedule/activity history, calendar connection and notifications/reminders.
- Exp2's only backend divergence is req73 in `advisingStudentService.js`. Main already contains that feature plus later fixes; preserve main's session-aware approval validation and req80 review checks when resolving.
- Swap creation now uses `desiredTemplateIds`; keeping the older group-number UI unchanged would break the new contract.
- Main's application shell/auth/theme changes must be composed with the Veyra shell, not replace it. New destinations must be reachable through the role-specific launcher and useful home/task links.
- Do not run all server test scripts indiscriminately: several legacy suites load configured databases and mutate records. Prefer verified offline suites and isolated owned fixtures.

## Plan and acceptance

1. Save a local backup branch, hash existing untracked work and record baseline lint/build/offline tests.
2. Merge fetched main without committing; inspect every conflict. Bring server contracts/validation/features forward and retain UI-specific framing.
3. Assign disjoint frontend conflict groups; adapt incoming new pages to shared components/tokens/navigation. Preserve every new workflow and guard.
4. Run syntax/build/lint, safe backend and frontend regression suites, then browser interaction checks with isolated responses. Use only an owned temporary database if needed and available; never configured/shared data.
5. Confirm no conflict markers, all target commits are ancestors, local main unchanged, existing untracked document hashes unchanged; save a concrete report and integration commit when verified.

## Current status

Transfer implementation and verification completed; saving the merge commit next. UI follow-up begins only after that commit.

## Transfer checkpoint — 2026-11-10

- Local backup branch confirmed at original470c31e. `origin/main` target fc85ec8 contains74 incoming commits; local main963d56e remains untouched.
- Merge started without commit. All source conflict markers are resolved in the working files; index conflict records will be cleared together after verification. Backend application source `server/src` is identical to target main, including req73 and later fixes.
- All main routes retained (automated missing-route list empty). Added role launcher links for pending work, graduation/exit-exam workflows and both distinct history families. Retained lazy pages, Veyra shell, reversible links and dark/light theme.
- Composed functional slot changes/review/compare/process/reopen, template-based swaps, gateway/deferred/wallet/receipt/history and financial CSV into existing tables/disclosures. Restored the visible coordinator request table instead of main's duplicate hidden-table/card rendering.
- Client lint/build passed after resolving incoming pre-existing React lifecycle/unused-variable problems. React data reads remain asynchronous; activity-history loading is keyed to query to avoid stale rows.
- Main's default controlled backend suites initially exposed outdated expectations69/70/117. Aligned contact-hour response fields and notification wording; req69 still checks every business field and unrelated offering, while permitting updatedAt only on affected reservation writes. Req69,70,117 now pass individually. Original failure logs retained.
- Isolated Mongo runner initially used misspelled environment prefixes and tried to fetch a default Mongo binary; stopped it. Corrected to MONGOMS_ per installed source/official docs and added fail-closed config assertions. Corrected runs use the cached6.0.14 executable and owned temporary replicas, with shared URI variables blank.
- Corrected real Mongo runs46,48,81/82,116,118/127 have passed so far. Req40 exposed a stale500-character test boundary after main increased the allowed preference note to1000; updated rejection test to1001 characters. Remaining isolated runs and corrected40 rerun pending.
- Browser regression running with isolated responses: existing flows plus recoverable error rendering of all13 newly imported routes. Screenshots go to docs/screenshots/main-integration; prior UI evidence preserved.
- Delegated agents exhausted their usage after initial conflict work; root owns all remaining files. No overlapping writes remain.

## UI follow-up — explicitly after transfer

User's latest instruction: finish transfer first, then improve admin Quick access placement, make all Administration label/panel joins curved, smooth/compact the opened workspace menu, and reduce desktop page scrolling without hiding controls. These changes have not been forgotten and are not yet applied at this checkpoint.

## Transfer verification completed ? 2026-11-10

- All 11 isolated Mongo suites passed (207 assertions): 40,46,48,81/82,116,118/127,121,122,123,124,125. Cached Mongo6.0.14 only; no shared database used. Corrected req122 completed-swap fixture to include the newly required exact resulting schedule and template.
- All 15 controlled backend suites passed after the documented stale expectation updates. Final corrected69/70/117 logs and result JSON replace their earlier failed final entries; initial failure records remain in backend-results.json.
- Client lint/build,73 existing offline checks and47 isolated browser checks passed. Browser cases include all13 incoming route error/recovery states; populated checkout/graduation browser journeys remain outside this verification.
- Every main route is present; server/src has no differences from origin/main. Eight pre-existing untracked audit documents match their SHA256 baseline. Local main and backup branch hashes are unchanged.
- Latest UI reference: compact Home pill in a teal curved cutout beside the content surface; use it for explicit return navigation and smoothly joined administrator heading.
