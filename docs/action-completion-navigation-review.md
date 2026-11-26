# Action completion navigation review

## Requirement and design

Leave completed standalone create/edit forms and completed decision dialogs after confirmed success. Return to the relevant list, retain useful list context, and keep failed submissions open with their input. Preserve ongoing workspaces and multistep operations. This follows UI_UX_GUIDELINES.md guidance on predictable navigation, feedback, efficiency and error recovery. No visual layout, color or control semantics changed.

## Changed controls and destinations

| Control | Origin | Successful completion |
|---|---|---|
| Save course offering | `/admin/course-offerings/:offeringId/edit` | `/admin/course-offerings`, restoring originating list filters, search, page size and page; direct entry focuses on the offering's term |
| Delete offering | `/admin/course-offerings/:offeringId` | Same list route as before; now retains originating list context or the offering's term |
| Save draft; Submit plan | `/advising/students/:studentId/graduation-plan` | `/advising/graduation-plans` |
| Submit swap request | `/schedule/swap-groups` | `/schedule/swap-requests` |
| Submit slot-change request | Embedded in `/my/schedule` | `/my/slot-change-requests` |
| Approve/reject slot change | Details dialog in `/advising/slot-change-requests` | Closes dialog and refreshes parent list; retains its search/filter query |
| Approve/reject mandatory-course removal | Details dialog in `/coordinator/mandatory-course-removal-requests` | Closes dialog and refreshes parent list |
| Submit acceptance/rejection of graduation plan | `/coordinator/graduation-plans/:planId` | `/coordinator/graduation-plans`, retaining the query; previously only the DRAFT response returned |
| Refund to wallet; Cancel deferred charge | `/financial-records/:recordId` | `/financial-records`, retaining search/filter/page query |
| Import now | Course CSV dialog in `/courses` | Refreshes catalogue, shows success summary toast and closes dialog; validation preview and row errors stay available |
| Duplicate to Target Term | Duplication dialog in `/admin/course-offerings` | Refreshes target-term list and closes dialog when clean; conflict results remain open for review |

No route definitions were added, removed or renamed. Navigation follows successful API confirmation, not the initial click. Existing success notifications remain. Failed API requests do not invoke the new exits.

## Investigation and unchanged workflows

Reviewed App.jsx route guards, form handlers, parent dialog callbacks, async API clients, directory state, and relevant existing tests. Existing academic-term, course catalogue, bachelor-project/offering forms already close after saving. Standard-template saves and offering creation already return to their lists; their behavior is retained. Extra-hours decision/payment dialogs and swap completion/withdrawal already close when completed.

Preferences, searches, filters, synchronization, export/print, inline student-management controls and schedule-building panels stay in their current workspace. A pending exit-exam decision that still requires a graduation-plan decision remains in the plan review; otherwise its existing return behavior is retained. Duplication conflict reports and CSV validation previews remain available rather than being dismissed before users can act on them. Payment-method selection retains the next payment step.

## Files

- `CourseOfferingFormPage.jsx`: adds successful edit redirect; existing create/modal-create paths retained.
- `CourseOfferingListPage.jsx`: passes and restores list context through details/edit navigation.
- `CourseOfferingDetailPage.jsx`: carries list context to editing and deletion return.
- `GraduationPlanBuilderPage.jsx`: exits successful draft save or submission.
- `EligibleSwapGroupsPage.jsx`: exits successful request creation.
- `SlotChangeRequestForm.jsx`: opens request history after success.
- `SlotChangeRequestDetails.jsx`, `MandatoryRemovalRequestDetails.jsx`: close completed decision dialogs through existing parent callbacks.
- `CoordinatorGraduationPlanDetail.jsx`: returns after either final review decision.
- `FinancialRecordsPage.jsx`: returns after successful refund/cancellation.
- `CourseImportModal.jsx`, `DuplicateOfferingsModal.jsx`: close clean successful bulk operations while retaining actionable validation/conflict states.
- `testActionCompletionRouting.mjs`: executes extracted production handlers with isolated API mocks and checks actual registered route guards.
- `testActionCompletionBrowser.mjs`: browser checks for advisor plans and coordinator financial completion/failure flows.
- `testCourseOfferingSaveValidation.mjs`: extends existing browser checks with failure preservation, success redirect and real list/edit/list context restoration.

All page filenames above are under `client/src/pages`; test files are under `client`.

## Verification matrix

| Acceptance criterion | Scenario | Expected / actual result | Status |
|---|---|---|---|
| Correct exits | Changed handlers with successful mocked responses | Correct list navigation or dialog-close callback | Pass |
| Failure recovery | Changed handlers with rejected mocked requests | No new redirect/close | Pass |
| No premature exit | Delayed offering update | Remains until response resolves | Pass |
| Validation preserved | Invalid offering submission | No API request or navigation | Pass |
| Modal creation retained | Existing offering modal callback branch | Inspected unchanged | Reviewed |
| Destination access | Registered routes and role guards | All tested destinations exist and permit originating actor | Pass |
| Context retained | Browser list search, page 2, edit, save | Same query and page restored | Pass |
| Offering regression | Browser create/edit validation and phone layout | Existing disabled/enabled and layout checks pass | Pass |
| Failure input retained | Browser failed offering save and failed refund | Form/dialog remains with entered values | Pass |
| Continued access | Advisor draft/save and submit; coordinator refund | Destination list renders without runtime errors | Pass |
| Bulk exception | Mocked conflict/row-error responses | Results remain open | Pass |

Commands run from `client`: `node testActionCompletionRouting.mjs` (43 checks), `node testCourseOfferingSaveValidation.mjs`, `node testActionCompletionBrowser.mjs`, `npm run lint`, `npm run build`. Also ran `git diff --check` from repository root. Browser fixtures intercept APIs; no shared database writes or live financial transactions.

Backend/Joi/Mongoose/schema/authorization changes, migrations and seeds: not applicable. Existing API payloads and validations remain intact.

## Limitations

Tests use isolated mock responses. Every role workflow was not exercised end to end against a live server/database; handler and registered-route checks cover paths beyond the focused browser journeys. No empirical user study or screenshots were needed for these navigation-only changes. Build succeeds with the existing bundle-size warning above 500 kB. Untouched workspace, accessibility and responsive behavior were not exhaustively retested.
