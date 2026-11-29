# Shared notification island alerts

## Requirement
Administrator, advising student, normal student, coordinator and advisor islands show a bell icon, "New notification", and a "View notification" button when a new unread notification arrives. The button opens the authenticated user's existing `/notifications` page.

## Implementation and investigation
Reused the existing shared AdvisorNavigationProvider notification polling/deduplication and AdvisorNavigationIsland renderer. All five roles already use these components on their Home and designated navbar pages. The existing exact page scope remains; detail pages do not receive temporary islands.

Changed files:
- `client/src/components/AdvisorNavigationProvider.jsx`: publishes the same notification-specific icon, title and action for new unread notices, including batches. Retains initial baseline detection, seen-ID deduplication, queue behavior, modal/visibility pause and the existing 30-second refresh.
- `client/src/components/AdvisorNavigationIsland.jsx`: renders an outlined bell SVG only for notification messages. Existing success/error/loading icons and actions remain unchanged.
- `client/src/components/advisorNavigationIsland.css`: sizes the bell and allows the notification title to wrap at narrow widths so the full action and text fit.
- `client/testNotificationIslands.mjs`: dedicated all-role tests with intercepted API data.
- Existing advisor, normal-student and advising-student island tests: update expected notification title/action to the requested shared wording.

## Verification matrix
| Criterion | Scenario | Expected | Actual |
| --- | --- | --- | --- |
| All five roles | Home and one navbar subpage per role at 1440px and 320px (20 combinations) | Bell SVG, exact title and action | Passed |
| Destination | Click View notification for each role/page/width | `/notifications` renders through the existing authenticated route | Passed |
| New events only | Existing unread notice on initial load; repeated unchanged polls | No initial replay or duplicate alert | Passed |
| Multiple arrivals | Two new unread notices arrive together | Same requested alert and working View action | Passed |
| Responsive/readable controls | Check icon, complete title, action and dismiss bounds at 320px | All fit within capsule; full title readable | Passed |
| Runtime errors | Collect browser page errors across all cases | None | Passed |

Executed `node testNotificationIslands.mjs`, `npm run build`, targeted ESLint on both changed shared components, and `git diff --check`: passed. Existing build bundle-size warning remains. Rendered and inspected mobile administrator and normal-student alerts; fixtures/screenshots are under `artifacts/notification-islands/` in the ACL project directory.

## Scope and limitations
No API contracts, authorization, Joi/Mongoose validation, database schemas or records changed. Tests use read-only intercepted API fixtures and send no real notifications. The existing 30-second refresh remains, so previews are not push notifications and may take up to about 30 seconds while the tab is visible. Hidden tabs refresh on return. Empirical testing with users and live database delivery were not performed.

## Academic standing warning at login
The existing login handler emitted its warning before the Home island registered its feedback handler, so it became a separate Sileo toast. AuthContext now retains the server-provided probation warning transiently for the current login. AdvisorNavigationProvider consumes it once the advising-student island is available, publishes the keyed warning and clears the transient payload. Logout also clears it. The login page no longer emits the competing toast.

The island preserves the "Academic standing warning" title and View notification action. The full server message remains available to assistive technology, the tooltip and the saved notification page. Warning-specific text wrapping keeps the title/action within the capsule on small screens. Existing server GPA/standing eligibility, email delivery, warning persistence, cooldown and deduplication rules are unchanged; the UI only displays a warning when the login API returns one.

Modified `client/src/context/AuthContext.jsx`, `client/src/pages/auth/AuthPages.jsx`, the shared navigation provider/renderer/styles, and `client/testLoginProbationFeedback.mjs`.

Validation: `node testLoginProbationFeedback.mjs` verifies real sign-in UI with mocked API responses, island warning after the loaded Home navbar is shown, no duplicate Sileo toast, keyboard View action, saved-notification display/read/reload, no replay after reload, dismissal restoring navigation, mobile fit at 390px and 320px, and login without a warning payload. Production build, targeted ESLint and diff checks passed. All API effects are intercepted; no real emails or live database writes were sent. Backend/Joi/Mongoose changes and database testing are not applicable to this presentation-only change.

## Show the page before the login warning
The advising-student Home now reports readiness after its term and schedule requests finish. The login-warning handoff also waits for the notifications skeleton to finish, then leaves the complete normal navbar visible for 1.2 seconds before showing the warning. It cancels/reschedules safely across navigation, unmounts and hidden-tab changes. Other notification/operation feedback timing is unchanged.

`testLoginProbationFeedback.mjs` now holds the schedule response pending for over 1.2 seconds and asserts that the ordinary navbar remains visible with no warning. After releasing the response, it checks that the loaded navbar is still visible before the warning appears, then verifies the existing action, no replay, mobile layouts and no-warning login. All checks, production build, targeted ESLint and diff checks passed. No backend/API/database changes were needed.

Academic standing warnings now auto-dismiss after 5 seconds; existing hover/focus/modal/hidden-tab pause behavior is preserved.

## Avoid duplicate login-warning announcements
The dedicated login warning and regular notification poll could announce the same saved notification twice when the provider retained a prior baseline across a same-app logout/login. The provider now registers the login warning ID as handled before scheduling its display and excludes that ID from generic new-notification announcements. This does not mark the saved notification as read or suppress different notification IDs. Handled IDs are scoped to the user.

Changed `client/src/components/AdvisorNavigationProvider.jsx`; added `client/testLoginWarningDeduplication.mjs`. The new regression signs in without a warning, signs out through the UI, signs back in with a warning without reloading the app, confirms only the dedicated warning appears, advances polling to confirm no duplicate, then introduces a different notification and verifies its generic alert still appears. This and the existing `testLoginProbationFeedback.mjs` passed. Production build, targeted ESLint and diff checks passed. All requests use isolated fixtures; no emails or live records were modified.

## Rotating message border
Added a 2px rotating conic-gradient border whenever any dynamic island displays a message, across all five stakeholder roles. The border is a masked, absolutely positioned pseudo-element inside the existing capsule; it does not add a CSS box border, padding, margin, shadow, or overflow clipping to the content. It follows the existing capsule radius, ignores pointer events, and disappears when navigation returns. A namespaced registered angle property rotates the gradient in place over 3 seconds without rotating or resizing the capsule. Reduced-motion users see the static gradient. Browsers without the required mask support keep their existing appearance.

Modified only `client/src/components/advisorNavigationIsland.css` for implementation; added `client/testIslandMessageBorder.mjs`. Browser checks cover all five roles at 1440px/320px, all message states on coordinator, a changing gradient angle, exact geometry equality with the decoration enabled/disabled, unchanged capsule bounds during rotation, dismissal and reduced motion. Representative capsule screenshots are under `artifacts/island-message-borders/` in the ACL project folder. No backend/API/data changes or new dependencies were needed. Production build and diff checks passed; the pre-existing bundle-size warning remains.

The rotating border gradient now uses only deep teal (`#087F8C`) and cyan (`#36C8D8`), returning to teal for a seamless loop. Blue and lavender stops were removed; animation and layout are unchanged.

## Bell for every new island message
Per the user's selected scope, every newly displayed island message gets a short soft bell, including keyed updates such as loading becoming success/error. Added `client/src/utils/islandSound.js`, which creates one Web Audio context after a trusted pointer/keyboard interaction and synthesizes a quiet sine-based bell with fading harmonics. The provider registers the unlock listeners and tracks displayed message objects with a WeakSet, so queued messages wait, modal/hidden-page pauses do not produce repeated sounds, and hover/focus rerenders do not replay a bell. New notification batches still ring because each published message is a new object, even when its queue key is reused.

No visual/layout, server/API, schema, database, or dependency changes. Browser autoplay rules still apply: a first click or keypress is needed after loading the app before sound can play; unavailable/blocked audio does not block visual alerts. Volume follows the browser/system audio controls.

`node testIslandMessageSound.mjs` passed across administrator, advising student, normal student, coordinator and advisor. Tests instrument the real browser AudioContext/oscillator nodes, verify both pointer and keyboard unlock, no autoplay attempt before interaction, one composite bell per displayed message, loading-to-success updates, queued warning/error behavior, modal pause/resume, no hover/focus replay, and info/notification messages. This verifies the audio graph rather than an empirical listening test. Production build, targeted ESLint and diff checks passed; the existing bundle warning remains. Tests intercept APIs and send no real notifications or database writes.

## One sound per file download and replacement bell
Replaced the original higher-pitched bell with a quieter, lower single-strike bell (659Hz fundamental with fading 1318Hz/2175Hz overtones). All tones begin together; this is one strike rather than a two-note sequence.

File preparation now explicitly requests `soundAt: "start"`, so the bell plays when preparation starts even if the request completes immediately or another message is being displayed. Successful completion messages specify `sound: false` and remain visually unchanged. A new download starts a new sound; unrelated messages and download failures retain their existing audible feedback. Applied to schedule PDFs, transcripts, settlement PDFs, financial CSV exports and schedule-activity CSV exports.

Changed `client/src/utils/islandSound.js`, `client/src/utils/operationToast.js`, `client/src/components/AdvisorNavigationProvider.jsx` and the five existing file-download page handlers. No layout, file-generation/API/backend, or database behavior changed.

Validation: `testIslandDownloadSound.mjs` clicks actual Schedule PDF, Financial Records CSV and Schedule Activity CSV buttons with intercepted file responses. It checks preparation starts one bell, completion starts none, repeated downloads each ring once, immediately completing requests still ring once, and all partials share a single onset. `testIslandMessageSound.mjs` passed across all five roles with the replacement bell and ordinary queue/update behavior. Transcript and settlement handlers received the same explicit sound metadata and passed compilation/lint; these two file flows were not separately exercised in the browser for this change. Production build, targeted ESLint and diff checks were run. No live records or emails were modified.

## Bell audibility follow-up
Raised the quiet replacement bell's levels, added a short level hold and a 35ms scheduling lead-in so the first audible samples are not lost while the audio device starts. The rendered signal has a peak of approximately 0.296 and RMS of 0.052, with clipping headroom. Audio activation now retries on pointer-up/click as well as pointer-down/keyboard input, including interrupted contexts. The unlocked context is retained via a namespaced global Symbol across development module reloads so old/new module references share the same audio output.

`testIslandAudioOutput.mjs` passed: it uses the real synthesis function with OfflineAudioContext to confirm a non-silent signal with headroom, and reimports the module to verify reuse of the unlocked context. `testIslandDownloadSound.mjs` verifies the single-start/silent-success rule remains intact. Production build, targeted ESLint and diff checks passed. These tests verify the browser audio graph/signal; they cannot verify the user's physical speaker volume or whether the browser tab/system output is muted. No layout/backend/database changes.
