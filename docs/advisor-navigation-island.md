# Advisor navigation island

Advisor Home and the three advisor list pages now share one navbar with Home, Advising students, Graduation plans, and Slot-change requests. The navbar preserves the original Home position, height, colors, and rounded cutout, with a wider desktop capsule and the original horizontal link padding to accommodate Home comfortably. List containers curve around it instead of showing a separate Home button. Subpage navbar wrappers have transparent backgrounds and an unclipped capsule shadow so they cannot draw extra backing shapes beneath the capsule. A corner-only fill keeps the surrounding panel curve smooth on the right. Filter controls no longer enlarge the navbar row. On small screens, filters sit below the navbar to avoid covering links, with the surrounding panel extending continuously below them.

The island applies only to an authenticated advisor at these exact paths:

- `/home`
- `/advising/students`
- `/advising/graduation-plans`
- `/advising/slot-change-requests`

Existing `operationToast` calls on those pages morph the navbar into feedback without changing its height. Keyed loading messages update to success or failure in place; other messages queue. Dismissal or timeout restores navigation. Timers pause during hover, keyboard focus, an open modal, or a hidden browser tab. Feedback waits while a modal is open; draft deletion failures also appear inside the confirmation dialog so retry remains available.

Notifications use the existing notifications endpoint every 30 seconds while an eligible page is visible. Existing unread notifications establish the initial baseline; newly received unread notifications display a preview and a View action. Deeper pages retain existing toast feedback. Other roles, APIs, database schemas, and data are unchanged. No new dependencies were added.

## Subpage headers

On wide screens, Advising Students places Summary, the page title, and search beside the navbar; summary cards remain full-width below. Slot-change requests places its left-aligned title and search in that same top row and omits the header request count for advisors. Filters and expanded searches remain available. At 1100 pixels and below, controls wrap below navigation to keep every control usable. Submitted and unsubmitted graduation plan headings and tables align in the two-column layout; the stacked mobile layout adds no spacer.

## Verification

Run from `client`:

```powershell
node testAdvisorNavigationIsland.mjs
npm run build
npx eslint src/App.jsx src/components/AdvisorNavigationIsland.jsx src/components/AdvisorNavigationProvider.jsx src/components/advisorNavigationContext.js src/pages/AdvisingDirectoryLayout.jsx src/pages/AdvisorGraduationPlansPage.jsx src/pages/AdvisorHomePage.jsx src/pages/ConfirmDialog.jsx src/pages/SlotChangeRequestsPage.jsx src/utils/operationFeedback.js src/utils/operationToast.js
```

The browser suite starts an isolated Vite server, uses headless Edge, and intercepts API requests with fixtures. It does not write to a live database. Screenshots are saved in the workspace-level `artifacts/advisor-navigation-island` directory.

| Criterion | Scenario and expected result | Result |
| --- | --- | --- |
| Consistent size and position | Four pages at 1440, 1280, 1024, 768, 390 and 320 pixels; geometry matches Home and preserves original height | Pass |
| Subpage headers | Desktop title/search/summary share the navbar row; graduation headings align; slot title is left-aligned and header count is absent | Pass |
| Clear navigation | Four working links, current-page indication, no redundant Home button, no overlapping link/filter hit areas | Pass |
| Feedback animation | Loading updates to success, width morphs and restores automatically, queued results dismiss sequentially, no duplicate toast | Pass |
| Accessible interaction | Focus transfers from hidden links to dismissal and returns to navigation; reduced-motion support | Pass |
| Modal recovery | Draft deletion failure, retry, and success; feedback waits until the dialog closes | Pass |
| Existing filters | Desktop and mobile filter controls open/close; major and request status update URL filters | Pass |
| Notifications | New notification preview, View action, background polling suspended | Pass |
| Scope | No island on schedule details or notifications; existing deeper-page toast; coordinator/admin unaffected | Pass |

Production build and targeted ESLint pass. The build retains its existing large-bundle warning. Browser checks cover fixture-backed interactions; live notification delivery and live database workflows were not exercised. Backend, Joi, Mongoose, and persistence changes are not applicable.
