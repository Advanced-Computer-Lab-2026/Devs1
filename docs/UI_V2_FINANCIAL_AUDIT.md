# UI v2 — financial records and schedule-template polish

Completed implementation checkpoint: 2026-10-23. Scope is presentation and interaction only; no backend or database changes.

## Investigation and acceptance criteria

Read `AGENTS.md`, the financial list/detail components, API client, financial query validator, shared FilterPanel and its callers, workspace form-action styles, standard-template form and payload helpers, and existing offline/browser test sources. Existing query names, statuses, API calls, URL filter preservation, page navigation, adjustment actions, template eligibility and payload validation are preserved.

- One Search action in the financial toolbar; explicit Apply filters in a disclosure with reset and recoverable date-range validation.
- Six essential table columns, with full request IDs and supporting information retained on the details page.
- Details link wording, consistent restrained status styling, responsive table scrolling, and theme tokens.
- Standard-template offering choices show useful academic metadata instead of database IDs; final actions align with the shared form pattern.

## Completed changes

1. `client/src/components/FilterPanel.jsx`: optional `onApply` and `applyLabel`; validation may return `false` to keep the panel open. Existing instant-filter pages still receive the same Done action. Successful Apply closes and returns focus to the trigger.
2. `client/src/pages/FinancialRecordsPage.jsx`: single search toolbar, one filter apply action, applied-filter count, date-error focus and accessible description. Consolidated nine columns to Student / Payment / Amount / Reference / Date and status / Details. Request ID remains in the full record details, and all identifiers remain searchable.
3. `client/src/pages/financialRecords.css`: aligned toolbar, contained horizontal scrolling, narrower essential table, restrained status tags, theme-aware error border, mobile toolbar wrapping.
4. `client/src/pages/StandardScheduleFormPage.jsx`: offering metadata now credit hours and study group; primary save action sits to the right after Cancel using shared `form-actions`; assignment note uses the teal theme token.
5. Focus follow-up: removed the query-keyed remount of the financial search form. A guarded query-state synchronization updates draft controls and clears stale errors when the URL changes (including Back/Forward), while preserving the DOM node receiving focus after Apply. Enter submission from a filter also closes the panel and returns focus to its trigger. Existing query names and navigation remain unchanged. Focused lint was rerun successfully after this follow-up; browser focus/history checks remain with the root test pass.
6. Student payment-history follow-up: `client/src/pages/PaymentHistoryPage.jsx` now presents both tabs with five essential columns: Date and term / Payment and reference / Amount / Settlement and status / Details. A native Details disclosure reveals the complete related request ID; reference and request-ID searching still work, and the existing tab Arrow/Home/End behavior, filters, loading/error/retry states and API call are unchanged. The caption reflects a selected term. `paymentHistory.css` narrows the table's scrolling minimum from 950px to 700px, contains overflow, and uses restrained theme-aware status labels and disclosure styling.

## Validation checkpoint

| Acceptance criterion | Scenario / expected result | Actual result | Status |
| --- | --- | --- | --- |
| Valid React implementation | ESLint on the three modified JSX modules | No errors or warnings | Pass |
| Existing FilterPanel callers preserved | Native disclosure, optional reset, Done action, non-submit controls | Existing shared checks pass within 43 workspace presentation checks | Pass (SSR) |
| Role navigation and reversible links retained | All role-shell and explicit return-route presentation checks | 43 workspace presentation checks pass | Pass (SSR) |
| Template payload and eligibility unchanged | Canonical group and offering IDs, eligibility, repeated slots and timetable clashes | All three existing template tests pass | Pass |
| Financial search, Apply, date error recovery | Real browser interaction must apply the same query, keep invalid range open, and focus the date field | Delegated to root browser pass | Not executed in this subtask |
| Six-column financial table and responsive themes | Populated light/dark/mobile rendering and complete detail navigation | Delegated to root browser pass | Not executed in this subtask |
| Five-column student payment history | ESLint and diff inspection confirm valid JSX; both payment/deferred maps retain all record data and tab/filter handlers | Focused lint passes; tab/disclosure interactions require browser pass | Pass (lint), browser not executed in this subtask |

Commands executed successfully:

```text
npx.cmd eslint src/components/FilterPanel.jsx src/pages/FinancialRecordsPage.jsx src/pages/StandardScheduleFormPage.jsx
npx.cmd eslint src/pages/PaymentHistoryPage.jsx
node testSuiteWorkspaceUi.mjs                  # 43 passed
node testSuiteStandardScheduleTemplate.mjs     # 3 passed
git diff --check -- client/src/components/FilterPanel.jsx client/src/pages/FinancialRecordsPage.jsx client/src/pages/financialRecords.css client/src/pages/StandardScheduleFormPage.jsx
```

The npm/Node commands ran from `client`; Git ran from the repository root. No browser, backend integration, persistence, or finance-adjustment mutation was exercised by these checks. Full-app build and browser verification remain owned by the root redesign task.

Backend Joi/Mongoose validation and database records are unchanged. No database was connected or modified. The financial query validator was read only to preserve the 160-character search limit, enum/query names, and ordered date-range rule.

The old backend-dependent `client/testSuiteFinancialRecords.mjs` uses pre-redesign selectors (`Search & filter`, `View details`, an always-visible filter layout, old home links). It has not been executed for this checkpoint and needs adaptation before future backend integration runs. The redesign's isolated browser harness is the current UI verification path.

Likewise, `client/testSuitePaymentHistory.mjs` expects old home-card labels and individual status/settlement cells from the eight-column layout. It was inspected but not run; its fixtures and assertions should be updated before its future backend integration run. No test was removed or weakened.
