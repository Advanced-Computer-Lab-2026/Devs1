# University Schedule Management System

A MERN application for university course registration, standard and advising schedules, student requests, academic planning, notifications, and extra-hours finance. This is the current Sprint 1 and Sprint 2 guide; [READMES1.md](READMES1.md) preserves the Sprint 1 handoff.

## Motivation

Scheduling depends on curriculum, term deadlines, group capacity, student status, Advisor decisions, and payments. This system keeps those rules and records together so each role works from the same persisted schedule.

## Build status

- On 15 November 2026, `npm run lint` and `npm run build` passed in `client/`. Vite reports a main bundle over 500 kB; this is a size warning.
- The functional-fix work ran focused suites for requirements 1–30, 51–58, 60, 63, 71–72, 73–82, and 85–90. After the latest merge, `testWeek1.js` passed 32/32 and the notification API integration test passed.
- This is not a claim that all 128 requirements were retested on the current commit. [Historical test records](docs/testing/) include older failures and branch-specific results.
- MongoDB, email delivery, and Google Calendar OAuth require configuration. `EMAIL_MODE=console` supports local email testing. Payment gateway behavior must be evaluated against the configured local implementation; an external provider charge is not implied.
- During the 15 November 2026 screenshot capture, `ahmed.hassan@student.guc.edu.eg` could sign in, but `/my/schedule` displayed a permission error. The same page loaded a populated schedule for `mostafa.adel@student.guc.edu.eg`; the Ahmed account/schedule relationship needs investigation.
- The repository's original project code is licensed under ISC; see [License](#license).

## Screenshots

These screenshots were captured from the running application on 15 November 2026 with seeded test accounts. They show the current interface and persisted data across the main roles.

| Screen | Image |
|---|---|
| Login | ![Current login page](docs/screenshots/current-login.png) |
| Administrator home: academic, bachelor, student and schedule management | ![Current administrator home](docs/screenshots/current-administrator-home.png) |
| Course catalogue | ![Current course catalogue](docs/screenshots/current-course-catalogue.png) |
| Course offerings and term filters | ![Current course offerings](docs/screenshots/current-course-offerings.png) |
| New offering with instructors and publication status | ![Current course offering form](docs/screenshots/current-course-offering-form.png) |
| Student directory with advising workflow states | ![Current administrator student directory](docs/screenshots/current-student-directory.png) |
| Coordinator pending work and blocking steps | ![Current coordinator pending work](docs/screenshots/current-coordinator-pending-work.png) |
| Advisor home with advising and graduation-plan summaries | ![Current advisor home](docs/screenshots/current-advisor-home.png) |
| Advisor student detail and schedule status | ![Current advisor student detail](docs/screenshots/current-advisor-student-detail.png) |
| Student home: schedule, academic progress and payments | ![Current student home](docs/screenshots/current-student-home.png) |
| Registered courses and weekly schedule | ![Current student weekly schedule](docs/screenshots/current-student-weekly-grid.png) |

For additional workflow evidence, see the [completed whole-schedule swap](docs/testing/week1-screenshots/37-completed.png), [extra-hours request](docs/testing/week1-screenshots/83-request.png), [older mobile Advisor view](docs/screenshots/advisor-home-mobile.png), and [other historical captures](docs/testing/week1-screenshots/). The historical `87-missing-decision-actions.png` depicts an old defect, not the current approval UI.

## Technology and code style

| Layer | Stack |
|---|---|
| Client | React 19, React Router 7, Vite 8, Axios, CSS, ESLint |
| Server | Node.js, Express 5, JWT, bcryptjs, Joi, PDFKit, Nodemailer/Resend |
| Data | MongoDB, Mongoose 9 |
| Tests | Node requirement suites, Supertest, `mongodb-memory-server`, Playwright/Chromium |

Client code uses ES modules and server code uses CommonJS. Components and models use PascalCase; functions and fields use camelCase; constants generally use UPPER_SNAKE_CASE. API paths use lowercase kebab-case. Joi checks incoming requests, services enforce business rules, and Mongoose validates persisted data. Follow neighboring files' formatting and run ESLint before contributing.

## Features

### Accounts, directories, and terms (requirements 1–17)

- GUC-email login, one-time-password reset, logout, role-specific profiles, and in-app notification reading and mark-as-read. Protected requests recheck the persisted account status.
- Coordinator/Administrator student directory with ID, name and email search; type, Advisor, major, semester, standing, workflow, blocking-step, and account-status filters; student details; Administrator account activation/deactivation.
- Coordinator Advisor add/remove by GUC email and assignment/reassignment to advising students. The Advisor receives membership email, and the student sees the assigned Advisor's name and email.
- Administrator academic-term creation and editing, including registration and advising dates.

### Catalogue, offerings, and standard schedules (18–34, 128)

- Administrator course create/view/update/delete, prerequisites, and multi-course CSV import. Courses record credit and component hours, major, semester, and offering seasons.
- Administrator offering create/view/update/delete, including individual slots, copy from an earlier Winter/Spring/Summer term, and publish/unpublish. Lecture, tutorial and lab groups include instructors, cohort eligibility, weekly meetings, rooms, assigned counts, capacity, and structural/clash checks. Referenced offerings are protected from deletion.
- Coordinator standard-schedule template creation and editing by major, semester, and study group; normal-student group assignment/reassignment.
- Authorized current weekly schedule with course code/name and lecture, tutorial and lab times/locations; students see each registered course's credit hours, the total, and its assigned component details. Normal students see eligible destination group numbers and their complete weekly schedules for swaps.

### Swaps and slot changes (35–49)

- Normal students submit one or more desired swap groups, see eligible anonymous open requests, complete an atomic whole-schedule swap, review submitted/completed history, and withdraw their own open requests before the deadline.
- Advising students request one lecture/tutorial/lab slot change in a completed, unprocessed schedule with an optional note, inspect its status and staff response, or withdraw while pending. Advisors/Coordinators list, search by student ID/name or course code, filter by status/Advisor/course/submission date, open details, and compare requests against live alternatives, remaining seats, and clashes before approving or rejecting with a response note.
- Students download or print their processed schedule.

### Advising information and draft construction (50–82)

- Advisors list/search/filter all advising students and open details. Students and authorized staff view completed/current/remaining courses, attended-year transcript sections and PDF, advising reason, calculated allowance, schedule status, and bachelor-project eligibility.
- Advising students submit/update ranked scheduling preferences before the deadline; staff can read them while building a draft but cannot write them for the student.
- Staff inspect failed/unattended mandatory candidates, open drafts, select mandatory and eligible non-mandatory courses, and see selected/allowed/extra/remaining hours. Advisors can request mandatory-course removal with a reason; Coordinators list, search by student ID/course/Advisor, filter by Advisor/status/date, inspect details, and approve or reject with a note. Staff can remove non-mandatory selections. Bachelor-project placement follows eligibility and Winter/Spring rules.
- Staff save incomplete drafts, inspect published course groups and capacity, assign/change/remove individual slots, preview readiness issues, mark a complete draft Ready for Student Review, process it, or reopen a processed schedule with a reason. Student visibility follows the schedule state.

### Extra hours and financial records (83–102)

- Advisors request itemized extra credit hours and can withdraw a request before Coordinator approval. Coordinators list, search by student ID, filter by requesting Advisor, decision, settlement option and settlement status, open details, and approve or reject with a note; approval rechecks current eligibility.
- Advising students view approved courses, hours, per-hour prices, subtotals and total cost, plus their wallet and transactions. They choose immediate wallet/gateway payment or confirm the next-installment charge, can retry a failed/cancelled gateway attempt, view/download a paid receipt or deferred confirmation, and inspect request decisions, settlement options/statuses, payment, and deferred-charge history.
- Coordinators/Administrators list, search financial records by student ID/request ID/transaction or deferred reference, filter by date/settlement option/status, open details, and export the filtered list. Eligible cancelled requests can trigger a paid-charge refund or cancellation of an unpaid deferred charge.

### Graduation, calendar, and operations (103–127)

- Advisors create, edit, delete, privately save, and submit graduation plans that place remaining courses across future Winter/Spring/Summer terms. They can request an exit exam when exactly one failed course remains and it cannot be repeated before graduation.
- Coordinators decide exit-exam requests and submitted graduation plans with response notes; staff list plan statuses, while Coordinators search by student ID or Advisor name/email and filter by status, Advisor, and date. Students see accepted plans and the status/Coordinator response for exit-exam requests.
- Students can connect Google Calendar using OAuth and synchronize a processed schedule when integration credentials are configured.
- Students receive relevant open/completed swap, schedule review/processing/reopening, slot-change decision, extra-hours decision/payment/deferment/refund, graduation, and exit-exam notifications. Advisors receive assignment and assigned-student slot-request submission/withdrawal notices. Coordinators receive graduation, exit-exam, mandatory-removal, extra-hours, and financial-reversal action notices. Warning email after two consecutive probation semesters and pre-deadline reminders for open assigned schedules are scheduled services.
- Coordinator pending-work dashboard groups each student's workflow/blocking step and waiting requests by student type, request type, and Advisor. Schedule processing/reopening actions are recorded automatically; Coordinators/Administrators can filter that history by action/date, search by student ID or staff name/email, and export it. Filtered extra-hours financial records are exportable.

The [functional requirements](docs/functional-requirements.md) define the full acceptance criteria. The [requirement-by-requirement README audit](docs/readme-functional-coverage-audit.md) maps all 128 actions to these sections. Documentation coverage and code presence are distinct from a passing functional test.

## Project structure

```text
client/src/api/       Axios clients
client/src/context/   Authentication state
client/src/pages/     Role pages and styles
server/src/routes/    Express endpoints
server/src/validators/ Joi schemas
server/src/services/  Business rules and integrations
server/src/models/    Mongoose schemas
server/scripts/       Seeds, migrations, requirement tests
tests/                Playwright browser tests
docs/                 Requirements, guides, screenshots, evidence
```

## Installation and use

Prerequisites: Node.js 20.19+ or 22.12+, npm, MongoDB locally or Atlas, and Chromium for browser tests. These Node versions satisfy the installed Vite 8 engine requirement. Review [the environment template](server/.env.example) for all settings.

```powershell
git clone https://github.com/Advanced-Computer-Lab-2026/Devs1.git
cd Devs1/server
npm install
Copy-Item .env.example .env
```

Set `MONGODB_URI`, `JWT_SECRET`, and `PORT` in `server/.env`. Use `EMAIL_MODE=console` for local email. Calendar support additionally needs `CLIENT_ORIGIN`, Google OAuth client ID/secret and callback URI, and a stable `CALENDAR_TOKEN_ENCRYPTION_KEY`. Never commit credentials. Start the API with `npm start` from `server/`. In a second terminal:

```powershell
cd ../client
npm install
npm run dev
```

Open `http://localhost:5173`; the API defaults to port 5000. The Axios base URL lives in `client/src/api/axios.js`. Inspect seed scripts in `server/scripts/seeds/` before running them; do not seed a shared database without approval. After login, navigate through the role dashboard. Available actions depend on role, term deadline, and persisted workflow state.

## API reference

Protected endpoints generally require `Authorization: Bearer <JWT>`. Roles and Joi schemas further constrain requests. These representative routes are mounted in [server/src/routes/index.js](server/src/routes/index.js).

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/login` | Obtain JWT |
| GET | `/api/profile/me` | Signed-in profile |
| GET | `/api/catalogue/courses` | Browse catalogue |
| GET | `/api/academic-terms` | List terms |
| POST | `/api/courses` | Administrator creates course |
| POST | `/api/course-offerings` | Administrator creates offering |
| GET | `/api/standard-schedules` | Browse templates |
| GET | `/api/schedules/me/current` | Student schedule |
| GET | `/api/advising-students/me/academic-history` | Student history |
| GET | `/api/advising-students/me/wallet` | Wallet and transactions |
| GET | `/api/coordinator/extra-hours-requests` | Coordinator request list |
| GET | `/api/financial-records` | Staff financial records |
| GET | `/api/financial-records/export.csv` | Financial CSV |
| GET | `/api/notifications` | Own notifications |
| POST | `/api/calendar/google/authorize` | Start Google connection |
| GET | `/api/schedule-activities` | Staff activity history |

Example: `GET /api/profile/me` with `Authorization: Bearer <JWT_FROM_LOGIN>`.

## Code examples

Short excerpts from the repository:

1. Route mounting, `server/src/routes/index.js`:
   ```js
   apiRoutes.forEach(([path, router]) => app.use(path, router));
   ```
2. Route validation, `server/src/routes/courseOfferingRoutes.js`:
   ```js
   router.post("/", authMiddleware, administratorOnly, validateCreateOffering, create);
   ```
3. Active-account enforcement, `server/src/middleware/authMiddleware.js`:
   ```js
   if (user.accountStatus !== "ACTIVE") {
     return res.status(403).json({ message: "Account is inactive." });
   }
   ```
4. Prerequisite uniqueness, `server/src/services/courseService.js`:
   ```js
   if (new Set(ids).size !== ids.length) {
     const error = new Error("A course cannot list the same prerequisite more than once.");
     error.statusCode = 400;
     throw error;
   }
   ```
5. Referenced offering protection, `server/src/services/courseOfferingService.js`:
   ```js
   const linkedTemplates = await StandardScheduleTemplate.countDocuments({
     "courses.courseOffering": offering._id,
   });
   ```
6. Student-only preference write, `server/src/services/schedulingPreferenceService.js`:
   ```js
   if (viewer?.role !== "STUDENT") {
     throw httpError(403, "Only advising students can submit their own scheduling preferences.");
   }
   ```

## Tests

```powershell
cd client
npm run lint
npm run build
```

From `server/`, focused API/database tests include:

```powershell
node scripts/tests/testRequirements1To10.js
node scripts/tests/testRequirements11To20.js
node scripts/tests/testRequirements21To30.js
node scripts/tests/testRequirements51To58.js
node scripts/tests/testRequirements73To80.js
node scripts/tests/testSuiteReq81_82.js
node scripts/tests/testWeek1.js
node scripts/tests/testNotificationApiIntegration.js
```

For browser tests, start both servers, then run `npx playwright test --config=playwright.config.js` from the root. The suite covers login, role journeys, and swaps. Backend cases cover valid and invalid requests, authorization, stale state, concurrency, and rollback. See the [test matrix](docs/testing/week1-test-matrix.md) and [manual guide](docs/testing/week1-manual-test-guide.md). Historical screenshots and result JSON must be read with their capture date and branch.

These are executable Node/Supertest API and database integration tests. Five representative cases are:

| Case | Script | Expected result | Recorded result |
|---|---|---|---|
| Inactive account cannot use a valid token | `testRequirements1To10.js` | Protected request denied | Passed in focused suite |
| Duplicate or nonexistent prerequisite rejected | `testRequirements11To20.js` | 400; no invalid course reference | Passed in focused suite |
| Referenced offering cannot be deleted | `testRequirements21To30.js` | Rejection; template and offering remain | Passed in focused suite |
| Swap write failure rolls back both schedules | `testWeek1.js` | Neither schedule partly changes | Passed in 32/32 run |
| Withdrawn graduation plan blocks stale 34-hour approval | `testWeek1.js` | 409; request remains pending | Passed in 32/32 run |

The linked Week 1 matrix includes historical failures from an earlier run; the 32/32 result refers to the later isolated `testWeek1.js` execution after fixes.

### Postman API checks

Import the [Postman collection](docs/testing/sprint2-readme.postman_collection.json) into Postman, or run it with Newman. Set `testEmail` and `testPassword` as runtime environment variables for an active test account. The collection stores no password or token in the repository and only reads data or sends requests expected to be rejected. Example, with credentials supplied from your local shell environment:

```powershell
npx newman run docs/testing/sprint2-readme.postman_collection.json --env-var "testEmail=$env:TEST_EMAIL" --env-var "testPassword=$env:TEST_PASSWORD"
```

The collection was executed against `http://localhost:5000` on 15 November 2026 with an active Administrator test account. **7 requests, 7 assertions, 0 failures:**

| Postman request | Expected | Actual |
|---|---|---|
| Login with active account | 200 and JWT | 200, passed |
| Authenticated profile | 200 and JSON profile | 200, passed |
| Course catalogue | 200 and JSON result | 200, passed |
| Own notifications | 200 and JSON result | 200, passed |
| Anonymous profile access | 401 | 401, passed |
| Malformed notification ID | 400 | 400, passed |
| Invalid login payload | 400 | 400, passed |

This is API smoke evidence, not a full acceptance test for every requirement. Newman was invoked through `npx`; the same collection can be run in the Postman VS Code extension.

## Contributing

Create a branch, follow `AGENTS.md`, keep the change focused, add relevant success and failure tests, run lint/build and affected suites, and open a pull request with results and known limitations. Do not commit `.env`, credentials, private student data, or generated dependencies.

## Credits

The university requirements and [MET/DMET curriculum](docs/met-and-dmet-curriculum.md) inform the business rules. Frameworks and libraries are listed above. The README structure follows [Great Learning's README guide](https://www.mygreatlearning.com/blog/readme-file/). The team should add any individual authors and further external references before submission; none are inferred here.

## License

The repository's original project code is licensed under the [ISC License](LICENSE), consistent with the existing `server/package.json` declaration. The copyright notice names the Devs1 contributors. Third-party dependencies, assets, and bundled tools remain under their own licenses; this project license does not replace their notices.

Installed direct dependencies have their own licenses. Representative licenses were checked against installed package metadata and the linked upstream project records:

| Dependency | License | Upstream evidence |
|---|---|---|
| React | MIT | [React package](https://github.com/facebook/react/blob/main/packages/react/package.json) |
| React Router | MIT | [React Router package](https://github.com/remix-run/react-router/blob/main/packages/react-router/package.json) |
| Axios | MIT | [Axios package](https://github.com/axios/axios/blob/v1.x/package.json) |
| Vite | MIT | [Vite license](https://github.com/vitejs/vite/blob/main/packages/vite/LICENSE.md) |
| Express | MIT | [Express package](https://github.com/expressjs/express/blob/master/package.json) |
| Mongoose | MIT | [Mongoose project](https://github.com/Automattic/mongoose) |
| Joi | BSD-3-Clause | [Joi package](https://github.com/hapijs/joi/blob/master/package.json) |
| bcryptjs | BSD-3-Clause | [bcrypt.js license](https://github.com/dcodeio/bcrypt.js/blob/main/LICENSE) |
| Nodemailer | MIT-0 | [Nodemailer package](https://github.com/nodemailer/nodemailer/blob/master/package.json) |

This table describes dependency licenses only. Retain their notices when redistributing applicable code or bundles; the bundled Unslop skill also carries its own license.
