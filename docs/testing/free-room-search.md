# Free-room search — implementation and verification

Implemented 3 December 2026. Scope: Part 1 only; no reservation requests, approvals, payments or reservation notifications.

## Use the feature

1. Start the application normally. As administrator, open **Campus → Manage Rooms** (`/admin/rooms`).
2. Click **Import campus rooms**. This adds the 247 supplied rooms to the configured MongoDB database's `rooms` collection. Repeating the import adds only missing rooms, preserving existing visibility, active settings and timestamps.
3. Uncheck **Visible to students** to hide a room from both normal and advising students. Active hidden rooms remain searchable by advisors, coordinators and administrators. Uncheck **Active** to exclude a room from everyone's availability search. Neither operation changes existing class timetables.
4. All signed-in roles can open **Find a Room** (`/rooms`) from their home navigation. Choose a date, first/last consecutive timetable slots, and optional building/section/floor filters.

The application database has **not** been populated during development. Importing from the administrator page is the activation step. All automated database writes and browser checks used a disposable local MongoDB replica set, which was stopped afterward.

## Data and implementation

Only `Rooms.room_name` was read from `campus.db`; no other table was inspected for this implementation. The source has 247 names and no capacity data. `node server/scripts/extractCampusRooms.js` reads SQLite in read-only mode and produces `server/data/campusRooms.json`; it requires Node with `node:sqlite` (tested on Node 24). The application import itself uses this bundled JSON, not SQLite, so deployment does not require the original database file. SHA256 before/after extraction confirmed `campus.db` was unchanged.

Room fields: `code`, nullable `building`, `section`, `floor`, `roomNumber`, `isActive`, `isVisibleToStudents`, timestamps and MongoDB `_id`. Codes are trimmed and normalized to uppercase. For example, B2.202 means building B, section 2, floor 2, room 02. Annotated names remain intact (for example, C7.101 CAD LAB); matching occupancy treats recognized suffixes as the same physical numbered room. Unknown floors in B1.01, C5.BASE and similar labels remain null. H1 is preserved without inventing a building/floor. G.103 has building G, floor 1, room 03, but no section.

Availability uses published course offering groups and published bachelor meetings in all terms whose teaching dates include the requested date. It considers the entire selected interval, including breaks between consecutive slots. Room matching is case-insensitive, including recognizable room tokens inside bachelor location text. Biweekly lectures block both weeks because week parity is not recorded. Draft, unpublished and cancelled offerings do not occupy rooms. Classroom occupancy is independent of enrolled-student count.

Reused authentication/role middleware, common Joi validation, timetable slot constants and overlap helpers; existing academic-term and offering models supply occupancy. The new frontend uses the existing API client, protected routes, AppPageShell, DatePicker and shared button/theme styles. Added navigation to all existing roles. No existing offering schema or room validation rules were broadened.

### New API surface

| Endpoint | Access | Input / result |
| --- | --- | --- |
| GET `/api/rooms/metadata` | Active authenticated users | Role-scoped building/section/floor choices, slot times, Cairo today's date |
| GET `/api/rooms/available` | Active authenticated users | Required `date` (YYYY-MM-DD), `firstSlot`, `lastSlot`; optional `building`, `section`, `floor`, `page`, `limit`. Returns available rooms, total and pagination |
| GET `/api/rooms` | Administrator | Paginated catalogue, including inactive and hidden rooms; optional location filters |
| POST `/api/rooms/import` | Administrator | Empty JSON body; returns inserted/existing/source totals |
| PATCH `/api/rooms/:id` | Administrator | Only strict boolean `isActive` and/or `isVisibleToStudents`; returns persisted room |

Joi rejects malformed IDs, impossible calendar dates, missing dates/slots, invalid or reversed slot ranges, invalid pagination and unknown fields. Cairo local time rejects already-started selections. Role filters are constructed on the server and cannot be overridden by query parameters. Mongoose validates imported data before writes, maintains the unique room-code index, and runs update validators. The API exposes controlled error messages rather than internal stack traces.

## Changed files

| File | Purpose |
| --- | --- |
| `server/src/models/Room.js` | Room collection, normalization and constraints |
| `server/src/utils/roomCode.js` | Parse identifiers and match annotated locations |
| `server/src/services/roomService.js` | Import, availability, metadata, pagination and settings |
| `server/src/validators/roomValidator.js` | Query/body/parameter validation |
| `server/src/controllers/roomController.js` | Response and error handling |
| `server/src/routes/roomRoutes.js` | Authentication and administrator authorization |
| `server/src/routes/index.js` | Mount room APIs |
| `server/scripts/extractCampusRooms.js` | Repeatable read-only SQLite extraction |
| `server/data/campusRooms.json` | Source-derived room names |
| `client/src/api/roomApi.js` | Existing Axios-client integration |
| `client/src/pages/RoomsPage.jsx` | Search and administrator management screens |
| `client/src/pages/rooms.css` | Scoped responsive layout and focus styles |
| `client/src/App.jsx` | Protected search/admin routes |
| `client/src/components/administratorNavigation.js` | Administrator search and management links |
| `client/src/components/coordinatorNavigation.js` | Coordinator search link |
| `client/src/components/advisingStudentNavigation.js` | Advising-student search link |
| `client/src/components/NormalStudentNavigationRow.jsx` | Normal-student search link |
| `client/src/components/AdvisorNavigationIsland.jsx` | Advisor search link |
| `server/scripts/tests/testRooms.js` | Real API/MongoDB tests and optional browser orchestration |
| `client/testRoomsUi.mjs` | Real-backend browser journeys and screenshots |
| This report and `docs/testing/rooms-screenshots/` | Verification and rendered evidence |

## Acceptance-to-test matrix

| Acceptance criterion | Scenario | Expected | Actual / status |
| --- | --- | --- | --- |
| Import actual source rooms | Import 247 names; read back parsed room properties | All source names persist without invented metadata | PASS |
| Safe repeat import | Reimport after hiding a room | No duplicates; settings preserved | PASS API and browser |
| Students cannot see hidden rooms | Both student types search; staff search same room | Hidden for students, available to staff | PASS |
| Inactive rooms excluded | Disable room, search as admin, inspect admin catalogue | Search excludes it; management retains it | PASS |
| Only administrators manage rooms | Student/advisor/coordinator attempt import/list/update | 403 | PASS |
| Authentication enforced | Missing token and inactive user | 401 / 403 | PASS |
| Validate requests | Unknown fields, invalid IDs/booleans/dates/slots/pagination | Controlled 400/404; no mass assignment | PASS |
| Correct timetable occupancy | Published lecture, lowercase tutorial room, multi-slot interval | Occupied room excluded; distinct H10 not confused with H1 | PASS |
| Correct publication rules | Draft/unpublished/cancelled offerings | Do not exclude rooms | PASS |
| Conservative biweekly behavior | Successive weeks | Room blocked both weeks | PASS |
| Bachelor meeting locations | Published meeting in C7.101, annotated catalogue room | Annotated room excluded; draft meeting ignored | PASS |
| Teaching-date boundaries | Teaching end date and following week | End date blocked; following week free | PASS |
| Pagination and filters | Two pages, building/section/floor intersection | Consistent counts, no repeated page entries, correct matching | PASS |
| Model integrity | Blank room name and normalized duplicate | Validation/unique-index rejection | PASS |
| Search interaction | Real browser form with real backend | Correct results and location details | PASS |
| Visibility persists | Toggle, reload and reimport in browser | Hidden state retained; student/staff views differ | PASS |
| Empty/error recovery | Nonmatching location; injected API 503 then retry | Clear empty/error states; input retained and recovery succeeds | PASS |
| Responsive and keyboard basics | 390px viewports, keyboard submit, React error log | No horizontal overflow, working submit, no uncaught errors | PASS |

Final commands/results:

- Server: `node scripts/tests/testRooms.js --ui` — **21 backend groups and 6 browser groups passed**, exit 0. All normal browser requests use real Express/MongoDB. One injected 503 tests recovery; external fonts are stubbed.
- Server: `node scripts/tests/testStandardTemplateUpdates.js` — **13 integration scenarios passed**, including schedule persistence, capacity rollback and concurrent updates.
- Client: `node testSuiteCourseOfferingGroups.mjs` — **4 existing group-logic regression scenarios passed**.
- Client: targeted `npx.cmd eslint` on every changed frontend JS/JSX file — **passed**.
- Client: `npm.cmd run build` — **passed**, existing large-bundle warning remains.
- Root: `git diff --check` and syntax checks of the new backend service/test and browser runner — **passed**.
- Client baseline: `npm.cmd run lint` — **failed before changes** with seven existing errors: four set-state-in-effect errors in AdminStudentDetailsPage.jsx; unused selectStudent in CoordinatorStudentsPage.jsx; unused HistoryBackLink/location in GraduationPlanBuilderPage.jsx. These were not changed.

Earlier runs exposed fixture assumptions (a nonexistent sample room and a tutorial on a different weekday) and UI-test assumptions about labels/asynchronous checkbox updates. They were corrected; the final complete run above passed.

## UI review and limitations

Screenshots: [desktop search](rooms-screenshots/search-desktop.png), [mobile search](rooms-screenshots/search-mobile.png), [mobile management](rooms-screenshots/management-mobile.png). All three were visually inspected. The screens use consistent page framing, plain labels, visible feedback, native selects/checkboxes, focus indicators and stacked mobile forms/cards. No prior room page existed, so there is no before screenshot. No full screen-reader, browser-matrix or empirical user study was performed.

Availability is a snapshot of recorded published classes, not a physical occupancy sensor or booking guarantee. Missing/unrecognizable bachelor locations and unrecorded events cannot be excluded reliably; this limitation is stated on the search page. There is no capacity data or capacity filter. Room catalogue names outside the existing course-offering validator remain imported and searchable, but this work does not expand which rooms can be assigned by the existing offering editor. A shared/production timetable-data reconciliation was not performed. Reservations and temporary room closures are deferred to Part 2; administrators can deactivate a room globally in Part 1.
