# University Schedule Management System

A MERN application for university course registration, standard and advising schedules, student requests, academic planning, notifications, and extra-hours finance. This is the current Sprint 1 and Sprint 2 guide; [READMES1.md](READMES1.md) preserves the Sprint 1 handoff.

The system serves five kinds of users:

- **Administrators** manage the course catalogue, academic terms, course offerings, instructors, student accounts, bachelor projects and financial records.
- **Coordinators** manage advising-student directories, Advisor membership, standard schedule templates and normal-student assignments, and decide extra-hours, mandatory-course removal, exit-exam and graduation-plan requests.
- **Advisors** build advising students' draft schedules, request extra hours or mandatory-course removals, review slot-change requests, and process or reopen schedules.
- **Advising Students** review their completed schedule, request slot changes, submit scheduling preferences, settle approved extra hours, and view their wallet, payments, transcript and notifications.
- **Normal Students** view their processed standard schedule and request whole-schedule swaps.

## Motivation

One student's weekly schedule depends on several records that can change separately: the academic term and its deadlines, the course catalogue and prerequisites, published offerings and group capacities, the student's curriculum and academic standing, and staff decisions on advising requests. A normal student receives a schedule from a Coordinator's standard template; an advising student has an individual draft built and reviewed by an Advisor. A slot change, whole-schedule swap, extra-hours approval, or payment can change what schedule is valid or visible.

The project brings those decisions into one role-based workflow. Students can see their assigned or completed schedule and make eligible requests; Advisors and Coordinators can review the relevant draft, request, capacity, and decision history; Administrators maintain the academic records those workflows depend on. The aim is to avoid conflicting copies of schedules and to make changes, approvals, and financial consequences traceable.

## Build Status

This is an evaluation/development build, with the verified checks and remaining gaps below. Results refer to the checkout examined on **15 November 2026**, not to every requirement in the specification.

| Check | Result on this checkout | Scope and evidence |
|---|---|---|
| Client lint | **Passed**: `cd client; npm run lint` | ESLint completed without errors. |
| Client production build | **Passed with a size warning**: `cd client; npm run build` | Vite built successfully. Main JavaScript bundle was about 1,046 kB, above its 500 kB warning threshold; the login image was about 1,093 kB. |
| API/database regression | **Passed 16/16**: `cd server; node scripts/tests/testRequirements1To10.js` | Requirements 1–10 checks used an isolated in-memory MongoDB. |
| Broader historical testing | **Previously reported, not rerun for this audit** | Project notes report focused suites for requirements 1–30, 51–58, 60, 63, 71–72, 73–82, and 85–90; a 32/32 `testWeek1.js` run; and a passing notification API integration run. [Historical records](docs/testing/) also contain older failures and branch-specific results. |
| Full acceptance and browser testing | **Not established on this checkout** | The 128 requirements were not all retested; the root Playwright journeys and the Postman/Newman collection were not run for this audit. See [Tests](#tests). |

**Known issues and limitations:**

1. **No real payment gateway.** `server/src/services/sandboxPaymentGateway.js` returns `UNAVAILABLE`, so a pay-by-gateway request is refused with *"A verified sandbox gateway is not configured. You can pay from your wallet instead."* Gateway outcomes can only be simulated through the local-only `gateway-sandbox-attempts` endpoint, which is disabled in production. Wallet payment and next-installment deferral work.
2. **Stale history card after a wallet payment.** On `/my/extra-hours-requests`, paying from the wallet does not refresh the *Extra-hours request history* card, so it keeps showing "Awaiting payment choice" until the page is reloaded. The payment itself is saved correctly.
3. **Student schedule permission error.** A 15 November 2026 UI check reported that `ahmed.hassan@student.guc.edu.eg` could sign in, but `/my/schedule` displayed a permission error. The same page reportedly loaded a populated schedule for `mostafa.adel@student.guc.edu.eg`; the Ahmed account/schedule relationship needs investigation. This was not reproduced in the README audit.
4. **Seed-script data conflicts.**
   - `seedScheduleCalendarData.js` marks every draft course as mandatory, so none can be removed.
   - `seedTranscripts.js` records each student's current-semester courses as in progress in the same term being advised, so those courses cannot be requested as extra hours.
   - `seedAdvisingData.js` sets some schedules to *Pending approval* or *Awaiting payment choice* without creating the matching extra-hours requests.
   - `seedNormalSwapData.js` fails unless normal students already exist.

   `server/scripts/tests/serveAdvisingLocal.js` works around the first two for local testing (see [Installation](#installation)).
5. **Test scripts can write to the configured database.** The `server/scripts/tests/testSuiteReq*.js` scripts create a temporary database on `TEST_MONGODB_URI`, falling back to `MONGODB_URI`. If neither points to a local server, they write to the shared database. Always set `TEST_MONGODB_URI` to a local MongoDB.
6. **No single test command.** There is no Jest setup or `npm test` script. Tests are individual Node scripts, Playwright specs and a Postman collection (see [Tests](#tests)).
7. **Hard-coded API URL.** The frontend API base URL is hard-coded to `http://localhost:5000` in `client/src/api/axios.js`.
8. **Optional integrations need configuration.** MongoDB, email delivery, and Google Calendar OAuth require configuration. `EMAIL_MODE=console` supports local email testing.
9. **Browser-test setup is separate.** The root has no `package.json` and does not declare `@playwright/test`, although the root Playwright specs import it. Install the runner at the repository root before running those specs; the client package's `playwright` dependency does not satisfy that import from `tests/`.
10. **Evidence limits.** The 11 current-interface images are committed captures, but their exact capture date and account/database provenance cannot be established from the PNG files alone. The Postman collection is committed, but its claimed 15 November Newman run has no raw report or Postman screenshots in this repository. Historical test records may describe earlier code or fixtures.
11. **Reported client setup failure.** A teammate encountered Vite's `Failed to resolve import "sileo" from "src/App.jsx"` error. `sileo` is declared in both `client/package.json` and `client/package-lock.json`, and the client builds on this checkout. The teammate's installed dependencies and checkout were not inspected, so the cause is unconfirmed. Follow the clean-install check in [Installation](#installation).

## Code Style

- Client code uses **ES modules** (`import`/`export`); server code uses **CommonJS** (`require`/`module.exports`).
- **Naming:**
  - Components, pages and Mongoose models use `PascalCase`, for example `SlotChangeRequestForm.jsx` and `ExtraHoursRequest.js`.
  - Functions, variables and fields use `camelCase`, for example `evaluateBachelorEligibility`, `requestedHours`.
  - Constants generally use `UPPER_SNAKE_CASE`, for example `COMPANION_LIMITS`.
  - API paths use lowercase `kebab-case`, for example `/api/course-offerings` and `/api/slot-change-requests`.
  - Database enum values use `UPPER_SNAKE_CASE`, for example `READY_FOR_STUDENT_REVIEW`. The UI shows readable labels for them, such as "Ready for Student Review".
- **Layering on the server:** `routes → authMiddleware / requireRole → Joi validator → controller → service → Mongoose model`. Joi checks incoming requests, services enforce business rules, and Mongoose validates persisted data.
- **Comments** name the requirement they implement, for example `// Requirement 60: ...`.
- **Formatting:** two-space indentation and semicolons. Follow neighbouring files' formatting and run ESLint (`client/eslint.config.js`) before contributing.

## Screenshots

These 11 committed PNGs show application UI across the main roles. The inspected login and weekly-grid images visibly depict the application's screens, and all 11 files have distinct content hashes. The repository does not contain capture logs proving their exact date, account, backend state, or persistence. They should be treated as visual evidence, not proof that each workflow passed an end-to-end test. The weekly-grid image is a viewport capture and cuts off the lower part of the schedule.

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

## Tech/Framework Used

The project uses the **MERN** stack: MongoDB, Express, React and Node.js.

| Layer | Technology and use |
|---|---|
| Client | [React 19](https://react.dev/) and React DOM render the UI; [React Router 7](https://reactrouter.com/) handles navigation; [Axios](https://axios-http.com/) calls the API; [Sileo](https://www.npmjs.com/package/sileo) displays toast notifications; CSS styles the pages. [Vite 8](https://vite.dev/) with `@vitejs/plugin-react` builds and serves the client. [ESLint](https://eslint.org/) uses JavaScript, React Hooks and React Refresh rules for code checks. |
| Server | [Node.js](https://nodejs.org/) runs [Express 5](https://expressjs.com/); `cors` configures cross-origin requests and `dotenv` loads local environment variables. [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken) signs and verifies JWTs, [bcryptjs](https://github.com/dcodeIO/bcrypt.js) handles password hashing, [Joi](https://joi.dev/) validates requests, and [PDFKit](https://pdfkit.org/) generates PDFs. [Nodemailer](https://nodemailer.com/) sends email; the Google Calendar API uses OAuth when configured. `nodemon` restarts the development server. |
| Data | [MongoDB](https://www.mongodb.com/) stores application data locally or on Atlas; [Mongoose 9](https://mongoosejs.com/) defines models and database validation. |
| Tests | Node requirement suites use `fetch` or [Supertest](https://github.com/ladjs/supertest) and isolated databases from [mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server). [Playwright](https://playwright.dev/) drives Chromium for browser checks; root specs additionally require `@playwright/test` to be installed as described below. A Postman collection is supplied and can be run with the external Newman CLI. |

This lists the direct technologies used by the application and its development workflow, rather than every transitive npm package. `dotenv` is also declared in `client/package.json`, and [Resend](https://resend.com/) in `server/package.json`, but no source imports of either declaration were found in those respective packages. A declared dependency is not evidence that the application uses it.

### Project structure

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
- Staff inspect failed/unattended mandatory candidates, open drafts, select mandatory and eligible non-mandatory courses, and see selected/allowed/extra/remaining hours. Advisors can request mandatory-course removal with a reason; Coordinators list, search by student ID/course/Advisor, filter by Advisor/status/date, inspect details, and approve or reject with a note. Staff can remove non-mandatory selections.
- Bachelor project: added for Winter or Spring for eligible students, with up to four companion courses (at most two core and two humanities) that follow the extra-hours approval and payment flow.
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

## Code Examples

Excerpts copied from the repository. Examples 1, 3, 8, 10, and 11 are complete functions; the other examples show integration points or important branches.

1. Route mounting, `server/src/routes/index.js`:
   ```js
   const mountApiRoutes = (app) => {
     apiRoutes.forEach(([path, router]) => app.use(path, router));
   };
   ```
2. Route validation, `server/src/routes/courseOfferingRoutes.js`:
   ```js
   router.post("/", authMiddleware, administratorOnly, validateCreateOffering, create);
   ```
3. Role-based authorization, `server/src/middleware/roleMiddleware.js`:
   ```js
   const requireRole = (...allowedRoles) => {
     return (req, res, next) => {
       if (!req.user) {
         return res.status(401).json({ message: "Authentication required." });
       }

       if (!allowedRoles.includes(req.user.role)) {
         return res.status(403).json({
           message: `Access denied. Requires one of the following roles: ${allowedRoles.join(", ")}.`,
         });
       }

       next();
     };
   };
   ```
4. Active-account enforcement, `server/src/middleware/authMiddleware.js`:
   ```js
   if (user.accountStatus !== "ACTIVE") {
     return res.status(403).json({ message: "Account is inactive." });
   }
   ```
5. Prerequisite uniqueness, `server/src/services/courseService.js`:
   ```js
   if (new Set(ids).size !== ids.length) {
     const error = new Error("A course cannot list the same prerequisite more than once.");
     error.statusCode = 400;
     throw error;
   }
   ```
6. Referenced offering protection, `server/src/services/courseOfferingService.js`:
   ```js
   const linkedTemplates = await StandardScheduleTemplate.countDocuments({
     "courses.courseOffering": offering._id,
   });
   ```
7. Student-only preference write, `server/src/services/schedulingPreferenceService.js`:
   ```js
   if (viewer?.role !== "STUDENT") {
     throw httpError(403, "Only advising students can submit their own scheduling preferences.");
   }
   ```
8. Bachelor-project companion limits, `server/src/services/bachelorProjectService.js`:
   ```js
   const COMPANION_LIMITS = { maxCourses: 4, maxCore: 2, maxHumanities: 2 };

   const companionLimitMessage = (counts) => {
     if (counts.notAllowed) return "Only core and humanities courses can be taken with the bachelor project.";
     if (counts.total > COMPANION_LIMITS.maxCourses) return "At most four courses can be taken with the bachelor project.";
     if (counts.core > COMPANION_LIMITS.maxCore) return "At most two core courses can be taken with the bachelor project.";
     if (counts.humanities > COMPANION_LIMITS.maxHumanities) {
       return "At most two humanities courses can be taken with the bachelor project.";
     }
     return "";
   };
   ```
9. Frontend API client with the JWT interceptor, `client/src/api/axios.js`:
   ```js
   const api = axios.create({
     baseURL: "http://localhost:5000",
   });

   api.interceptors.request.use((config) => {
     const token = localStorage.getItem("gucToken");
     if (token) {
       config.headers.Authorization = `Bearer ${token}`;
     }
     return config;
   });
   ```
10. Schedule time conversion, `server/src/utils/timetable.js`:
   ```js
   const timeToMinutes = (time) => {
     const match = String(time || "").match(/^(\d{2}):(\d{2})$/);
     return match ? Number(match[1]) * 60 + Number(match[2]) : null;
   };
   ```
11. Course-code matching, `server/src/utils/courseCode.js`:
   ```js
   const courseCodeKey = (value) => normalizeCourseCode(value).replace(/[\s-]/g, "");
   ```

## Installation

**Prerequisites:**
- Node.js 20.19+ or 22.12+ and npm. These versions satisfy the installed Vite 8 engine requirement.
- MongoDB, locally or on Atlas, for the normal server. The optional isolated test environment instead starts its own in-memory MongoDB and may need to download a MongoDB binary on first run.
- Chromium and `@playwright/test` for the root browser tests.

Review [the environment template](server/.env.example) for all settings.

### 1. Backend

```powershell
git clone https://github.com/Advanced-Computer-Lab-2026/Devs1.git
cd Devs1/server
npm install
Copy-Item .env.example .env
```

Set `MONGODB_URI`, a private `JWT_SECRET`, and `PORT` in `server/.env`. Use `EMAIL_MODE=console` for local email. Calendar support additionally needs `CLIENT_ORIGIN`, the Google OAuth client ID, secret and callback URI, and a stable `CALENDAR_TOKEN_ENCRYPTION_KEY`. Never commit credentials. Start the API with `npm start` (or `npm run dev` for auto-restart) from `server/`. The server will not start until MongoDB is reachable; the app also needs valid user data to sign in.

### 2. Frontend

In a second terminal:

```powershell
cd ../client
npm ci
npm run dev
```

Open `http://localhost:5173`; the API defaults to port 5000. The Axios base URL lives in `client/src/api/axios.js`.

If Vite reports `Failed to resolve import "sileo" from "src/App.jsx"`, stop the dev server, confirm you are in `Devs1/client`, and run `npm ci` there. Then run `npm ls sileo --depth=0` to confirm the locked package was installed, followed by `npm run dev`. `sileo` is already declared in the client manifest and lockfile; do not add a second dependency entry. If `npm ci` fails, inspect its error and the installed Node/npm versions before retrying.

### 3. Development data

From the repository root, inspect the seed scripts in `server/scripts/seeds/` before running them, and do not seed a shared database without approval. They write to the database in `MONGODB_URI`, in this order:

```powershell
cd server
node scripts/seeds/seedAcademicTerms.js
node scripts/seeds/seedCourses.js
node scripts/seeds/seedDatabase.js
node scripts/seeds/seedTranscripts.js
node scripts/seeds/seedBachelorProjects.js
node scripts/seeds/seedAdvisingData.js
node scripts/seeds/seedScheduleCalendarData.js
```

### 4. Optional: local test environment

From the repository root, to test without touching Atlas or any shared database:

```powershell
cd server
node scripts/tests/serveAdvisingLocal.js
```

This one command:

1. Starts an in-memory MongoDB.
2. Runs the seeds above.
3. Creates published course offerings for the current term.
4. Adds the test cases from `server/scripts/tests/helpers/advisingLocalScenarios.js`.
5. Starts the API on port 5000.

Then start the frontend with `npm run dev`. All seeded accounts use the password `Test1234!`, and restarting the script gives a fresh copy of the data. Accounts and a step-by-step walkthrough are in [`docs/testing/advising-local-test-guide.md`](docs/testing/advising-local-test-guide.md).

## API Reference

Protected endpoints generally require `Authorization: Bearer <JWT>`. Roles and Joi schemas further constrain requests. Errors return JSON with a `message`, and validation failures also include an `errors` array. All routers are mounted in [server/src/routes/index.js](server/src/routes/index.js). These are representative routes:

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
| POST | `/api/advising-students/:studentId/draft-schedule/bachelor-project` | Advisor/Coordinator adds the bachelor project for Winter or Spring |
| POST | `/api/advising-students/:studentId/mandatory-course-removal-requests` | Advisor requests removal of a mandatory course with a reason |
| POST | `/api/advising-students/:studentId/schedule/process` | Advisor/Coordinator processes the schedule into a final schedule |
| POST | `/api/advising-students/:studentId/schedule/reopen` | Advisor/Coordinator reopens a processed schedule with a reason |
| POST | `/api/advising-students/me/extra-hours-requests/:requestId/payment` | Advising Student pays an approved request from the wallet or gateway |
| GET | `/api/coordinator/extra-hours-requests` | Coordinator request list |
| GET | `/api/coordinator/pending-work` | Coordinator pending-work dashboard |
| PATCH | `/api/slot-change-requests/:requestId/decide` | Advisor/Coordinator approves or rejects a slot change |
| GET | `/api/financial-records` | Staff financial records |
| GET | `/api/financial-records/export.csv` | Financial CSV |
| GET | `/api/notifications` | Own notifications |
| POST | `/api/calendar/google/authorize` | Start Google connection |
| GET | `/api/schedule-activities` | Staff activity history |

Example: `GET /api/profile/me` with `Authorization: Bearer <JWT_FROM_LOGIN>`.

## Tests

```powershell
cd client
npm run lint
npm run build
```

### API and database tests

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

Backend cases cover valid and invalid requests, authorization, stale state, concurrency, and rollback. See the [test matrix](docs/testing/week1-test-matrix.md) and [manual guide](docs/testing/week1-manual-test-guide.md). Historical screenshots and result JSON must be read with their capture date and branch.

These are executable Node API and database integration tests (some use Supertest; others use `fetch`). Five representative cases are:

| Case | Script | Expected result | Recorded result |
|---|---|---|---|
| Inactive account cannot use a valid token | `testRequirements1To10.js` | Protected request denied | Passed in focused suite |
| Duplicate or nonexistent prerequisite rejected | `testRequirements11To20.js` | 400; no invalid course reference | Passed in focused suite |
| Referenced offering cannot be deleted | `testRequirements21To30.js` | Rejection; template and offering remain | Passed in focused suite |
| Swap write failure rolls back both schedules | `testWeek1.js` | Neither schedule partly changes | Passed in 32/32 run |
| Withdrawn graduation plan blocks stale 34-hour approval | `testWeek1.js` | 409; request remains pending | Passed in 32/32 run |

The linked Week 1 matrix includes historical failures from an earlier run; the 32/32 result refers to the later isolated `testWeek1.js` execution after fixes.

Requirement-specific scripts, such as `testSuiteReq59.js`, `testSuiteReq60.js` (19 bachelor-project checks), `testSuiteReq63.js`, `testSuiteReq64_67.js` and `testSuiteReq68.js`, print `PASS <check>` per check. Run them against a **local** replica-set MongoDB, never Atlas (see Known issue 5). The local test environment provides one on port 27999:

```powershell
cd server
$env:TEST_MONGODB_URI = "mongodb://127.0.0.1:27999/?replicaSet=testset"
$env:MONGODB_URI = $env:TEST_MONGODB_URI
node scripts/tests/testSuiteReq60.js
```

### Browser tests (Playwright)

Start both servers. From the repository root, install the runner without changing the project manifests, then run the specs:

```powershell
npm install --no-save --package-lock=false @playwright/test@1.62.1
npx playwright install chromium
npx playwright test --config=playwright.config.js
```

The configuration runs a headed Chromium browser. A desktop session is required unless you explicitly override the configuration for headless execution. The specs depend on the seed accounts and data described in the test files; a passing client build alone does not establish that the browser journeys pass.

The 12 tests are:

| File | Tests |
|---|---|
| `tests/ui-smoke.spec.js` | Login page renders and rejects invalid credentials; administrator login, dashboard navigation and data loading; protected navigation redirects signed-out users to login |
| `tests/sprint1-ui.spec.js` | Eight role journeys: terms, catalogue and offerings (16–23, 25–27); student directory (6–10); coordinator directory and Advisor assignment (11–14, 30); standard schedules (28–29); Advisor list and details (4, 5, 50–53, 58, 61); history and transcript (54–56); advising-student workspace (4, 5, 15, 31–33, 49, 57, 89); normal-student schedule and swap page (31, 34) |
| `tests/whole-schedule-swap.spec.js` | Submits, filters anonymously, completes atomically, records history, withdraws and expires swap requests |

Traces, videos and screenshots are kept for failed tests, and the HTML report is written to `playwright-report/`.

### Postman API checks

Import the [Postman collection](docs/testing/sprint2-readme.postman_collection.json) into Postman, or run it with Newman. Set `testEmail` and `testPassword` as runtime environment variables for an active test account. The collection stores no password or token in the repository and only reads data or sends requests expected to be rejected. Example, with credentials supplied from your local shell environment:

```powershell
npx newman run docs/testing/sprint2-readme.postman_collection.json --env-var "testEmail=$env:TEST_EMAIL" --env-var "testPassword=$env:TEST_PASSWORD"
```

The collection defines seven requests with one assertion each. A prior run was reported against `http://localhost:5000` on 15 November 2026 with an active Administrator test account as **7 requests, 7 assertions, 0 failures**. No Newman JSON report or Postman screenshots are committed, so that recorded result cannot be independently verified from this repository. Rerun the command above and retain its report before submission.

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

## How to Use?

1. Start the backend and frontend (see [Installation](#installation)) and open `http://localhost:5173`.
2. Sign in with a GUC email and password. With the local test environment, every account uses the password `Test1234!`.
3. Navigate through your role's dashboard. Available actions depend on role, term deadline, and persisted workflow state:
   - **Administrator** (`administrator@guc.edu.eg`): manage academic terms, the course catalogue (or import `sample_courses.csv`), course offerings and their groups, students, bachelor projects and financial records.
   - **Coordinator** (`coordinator@guc.edu.eg`): manage standard schedule templates and assign Normal Students; decide extra-hours, mandatory-course removal, exit-exam and graduation-plan requests; use the pending-work dashboard and schedule history.
   - **Advisor** (for example `ahmed.advisor@guc.edu.eg`): open a student from **Advising students**, check the advising summary, and build the draft schedule. Add mandatory courses first, then other courses and, if eligible, the bachelor project. Request extra hours or a mandatory-course removal, mark the schedule ready for review, then process it.
   - **Advising Student** (for example `ahmed.hassan@student.guc.edu.eg`): review the schedule, request a slot change, submit preferences, settle approved extra hours, and view the wallet, payments and transcript.
   - **Normal Student**: view the processed standard schedule and request a whole-schedule swap.
4. Sign out from the profile menu.

Step-by-step walkthroughs with test accounts are in [`docs/testing/advising-local-test-guide.md`](docs/testing/advising-local-test-guide.md) and the [manual guide](docs/testing/week1-manual-test-guide.md).

## Contribute

Contributions are welcome; the [known issues](#build-status) are a good place to start, for example connecting a real sandbox payment gateway.

1. Create a branch from `main` and follow `AGENTS.md` and the [Code Style](#code-style).
2. Keep each change focused on one requirement or fix.
3. Add relevant success and failure tests, for example a `server/scripts/tests` script for API rules and a Playwright or client test for UI behaviour.
4. Run lint, build and the affected suites against a local database.
5. Open a pull request into `main` with the test results and known limitations, and screenshots for UI changes.

Do not commit `.env`, credentials, private student data, or generated dependencies.

## Credits

- **Team Devs1**, Advanced Computer Lab 2026 (GUC).
- The university requirements and [MET/DMET curriculum](docs/met-and-dmet-curriculum.md) inform the business rules.
- The project code was AI generated. The specific AI tool and individual contributors have not been identified in the repository.
- A [YouTube playlist](https://youtube.com/playlist?list=PL4cUxeGkcC9iJ_KkrkBZWZRHVwnzLIoUE) was used as a learning resource.
- Official reference documentation for the technologies used:
  - [React](https://react.dev/learn), [React Router](https://reactrouter.com/home), [Vite](https://vite.dev/guide/) and [Axios](https://axios-http.com/docs/intro)
  - [Express](https://expressjs.com/en/guide/routing.html), [Mongoose](https://mongoosejs.com/docs/guide.html), [MongoDB](https://www.mongodb.com/docs/) and [Joi](https://joi.dev/api/)
  - [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken#readme), [PDFKit](https://pdfkit.org/docs/getting_started.html) and the [Google Calendar API](https://developers.google.com/calendar/api/guides/overview)
  - [Playwright](https://playwright.dev/docs/intro), [mongodb-memory-server](https://typegoose.github.io/mongodb-memory-server/) and [Postman/Newman](https://learning.postman.com/docs/collections/using-newman-cli/command-line-integration-with-newman/)

**Attribution to complete before submission:** add the individual contributors and identify the AI tool used. Confirm whether any other externally sourced code or assets need attribution.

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
| Playwright (browser testing) | **Apache-2.0** | [Playwright license](https://github.com/microsoft/playwright/blob/main/LICENSE) |
| dotenv | BSD-2-Clause | [dotenv license](https://github.com/motdotla/dotenv/blob/master/LICENSE) |
| jsonwebtoken, PDFKit, Resend, cors, Supertest, mongodb-memory-server | MIT | Installed package metadata |

This table describes dependency licenses only. Retain their notices when redistributing applicable code or bundles; the bundled Unslop skill also carries its own license. The project does not use Stripe or any other paid payment SDK; gateway payments are simulated locally (see Known issue 1).
