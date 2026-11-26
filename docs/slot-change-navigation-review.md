# Slot-change request navigation state

Requirement: show the new-request navigation only when the current schedule is ready for student review. Otherwise explain the prerequisite, while keeping existing requests accessible. Inspected requirement 40, the schedule page's existing `READY_FOR_STUDENT_REVIEW` condition, the request directory and the shared schedule API client. Applied the previously reviewed UI guidelines for visible eligibility and error feedback.

Changes:

- `client/src/pages/MySlotChangeRequestsPage.jsx`: reads the current schedule using `getStudentSchedule()` independently of request history. Shows the existing link only for `READY_FOR_STUDENT_REVIEW`; other resolved states show “Your schedule must be ready for student review before you can submit a new slot-change request.” Loading and fetch failure have separate feedback. A missing schedule also shows the prerequisite message. Neither requests nor withdrawal are blocked by this read.
- `client/testSlotChangeNavigationState.mjs`: intercepted browser checks, with no database access or writes.

| Acceptance criterion | Scenario and expected result | Actual |
| --- | --- | --- |
| Eligible action | Ready for student review links to `/my/schedule` | Pass |
| Ineligible action | Processed and eight other non-review states show the explanation and no new-request link | Pass |
| Unknown state | Delayed schedule response exposes no premature request link | Pass |
| Missing/error state | Missing schedule explains prerequisite; failed read explains verification failure | Pass |
| Preserve history | Existing pending request and withdrawal remain visible/enabled in every case | Pass |
| Responsive/error regression | Processed case at 390px; no overflow or browser runtime errors across scenarios | Pass |

Commands from `client`: `node testSlotChangeNavigationState.mjs`, `npm run lint`, `npm run build` passed. `git diff --check` passed. Existing bundle-size warning remains.

Backend, Joi, Mongoose, authorization and submission business rules are unchanged and not applicable to this presentation-only change. No database, schema, fixture or migration changes. Tests use intercepted responses rather than live accounts; no live submission was performed. No before/after screenshots or empirical usability study were produced.
