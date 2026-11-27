# University Schedule Management System

A website that helps a university build and manage student timetables. Staff set up courses and terms, Advisors build schedules for students who need extra help, and students view their timetable, ask for changes and pay for extra credit hours, all in one place.

It was built by **Team Devs1** for the Advanced Computer Lab 2026 course at the GUC.

**Who uses it:**

| User | What they do |
|---|---|
| **Administrator** | Sets up terms, courses, course offerings, student accounts, bachelor projects and payment records. |
| **Coordinator** | Assigns Advisors, creates standard timetables, and approves or rejects student requests. |
| **Advisor** | Builds draft schedules for their students and sends requests to the Coordinator. |
| **Advising Student** | A student who needs a personal schedule (for example, someone repeating a course). Reviews their schedule, asks for slot changes and pays for extra hours. |
| **Normal Student** | A student on a standard timetable. Views it and can swap groups with another student. |

## Motivation

A student's timetable depends on many things that change separately: term deadlines, which courses they still need, how many seats each group has, and decisions by Advisors and Coordinators. A normal student gets a ready-made timetable, while an advising student needs one built just for them. Doing all of this with spreadsheets and emails is slow and leads to different people holding different copies.

This system keeps everything in one website. Everyone sees the same up-to-date schedule, each person can only do what their role allows, and every change, approval and payment is recorded.

## Build Status

The project works and is still being improved. Results from **26 November 2026**:

| Check | Result |
|---|---|
| Website code check (`npm run lint` in `client`) | Passed |
| Website build (`npm run build` in `client`) | Passed, with a warning that the main file is large |
| Server test scripts (7 scripts, 60 checks, see [Tests](#tests)) | All passed |
| Postman collection (7 requests, see [Tests](#tests)) | All 7 passed |
| Full review of all 128 requirements (API and browser) | Done; the problems found are listed below |

**Known issues.** These were found by testing every requirement and are not fixed yet. "R" numbers refer to [docs/functional-requirements.md](docs/functional-requirements.md).

*Serious*
1. **R25:** moving a course-offering slot to a new time can create a clash in students' timetables; it is saved without a warning.
2. **R26:** a slot that has students can be removed by saving the offering edit form (deleting the slot alone is blocked correctly).
3. **R27:** a course offering that students' schedules use can still be unpublished.

*Medium*
4. **R6:** the Administrator's student list shows each student's GUC email and blocking step only in the **Details** pop-up, not as columns (the Coordinator's list has both columns).
5. **R128 (CSV import):** a file with only the required columns is rejected unless it also has lecture, tutorial and lab hours. Re-importing a course without the majors or prerequisites column erases them.
6. **R35:** if a student submits the swap form several times at the same moment, several open swap requests can be created.
7. **R61:** a failed course that is not offered in the current season is not shown as a mandatory candidate.
8. **R98:** the financial-records table does not show the request ID or the payment reference (they are on the details page).
9. **R102:** a refund or a cancelled deferred charge removes the extra courses but does not free their seats.
10. **R104–R113 (graduation plans):** a second plan can be submitted while one is waiting for a decision; an Advisor stops seeing their plan after the student is reassigned; the plan builder works only by drag and drop; and the rule that a plan must finish within one year is checked only on the Coordinator's screen, not by the server.
11. **Phone layout:** on a narrow screen the Coordinator's student list shows no rows while the summary panel is open.

*Minor*
12. **R2:** one password-reset code can be used by several requests sent at the same moment; opening `/reset-password` directly shows no email field.
13. Some forms show only "Invalid request." instead of saying which field is wrong, and wrong term dates show a raw database message.
14. **R45:** the slot-change date filter uses UTC days while dates are shown in Cairo time.
15. **R40:** before the advising period starts, the "New request" button is still shown; the request is refused only on submit (with a clear message). After the deadline the page already blocks it.
16. **R56:** "Download PDF" always contains the whole academic history, not only the year on screen.
17. **R57:** a student cannot clear all their preferences or save only a note.
18. **Notifications:** payment and refund notifications say "EUR" instead of "EGP"; slot-change decision notifications say "your course" instead of the course code (R117); "Mark all as read" and the notification links were removed; changing the advising deadline also notifies normal students; the first server start sends notifications for old swap events.
19. **R123:** the per-student schedule history and its CSV export do not show the student ID.

**Fixed on 26 November 2026:** the Coordinator's extra-hours list now shows every request, and withdrawn requests are shown as "Withdrawn" (R84–R87). Course eligibility and mandatory courses now follow the semester in the course catalogue instead of the course-code digit (R63, R70). The CSV import now shows row-level errors (R128).

**Fixed after the review (checked again on 27 November 2026):**
- The student list shows the "Reopened", "Ready to Process" and "Deferred to Next Installment" statuses (R6/R8).
- Typing "Not assigned" in the Assigned advisor filter now finds students without an Advisor, and a search of only spaces no longer shows "Invalid request." (R7/R8).
- The pending-work dashboard can be grouped by student type as well as by request type and Advisor (R122).
- Advisors can create an exit-exam request from the graduation-plan builder (R108).
- A plan can no longer be accepted while its exit exam is pending, and rejecting the exit exam returns the plan to the Advisor as a draft.
- The Coordinator's graduation-plan list has an "Accepted / rejected plans" tab (R104–R113).
- After rejecting an exit exam, the Coordinator returns to the plan list with a confirmation instead of a false "not found" error.
- After the advising deadline, the slot-change page explains that requests are closed and blocks new ones (R40).

**Other limits**
- **Card payment works in Stripe test mode only.** Live Stripe keys are refused. Students can also pay from their wallet or add the cost to their next installment.
- **The server address is fixed.** The website always calls `http://localhost:5000`.
- **Email, Google Calendar and Stripe need settings** in `server/.env` (see [Installation](#installation)).
- **No single test command.** Tests are separate scripts, not one `npm test`.
- **No sample-data scripts in the repository.** The scripts were removed; the app expects a database that already holds data (see [Installation](#installation)).

## Code Style

- **JavaScript everywhere.** The website uses `import`/`export`; the server uses `require`/`module.exports`.
- **Names:**
  - Pages, components and database models: `PascalCase` (for example `SlotChangeRequestForm.jsx`).
  - Functions and variables: `camelCase` (for example `requestedHours`).
  - Fixed values: `UPPER_SNAKE_CASE` (for example `READY_FOR_STUDENT_REVIEW`). The website shows these as readable text, such as "Ready for Student Review".
  - Web addresses: lowercase with dashes (for example `/api/slot-change-requests`).
- **How a request travels on the server:** route → login and role check → input check (Joi) → controller → business rules (service) → database (Mongoose).
- **Comments** say which requirement the code is for, for example `// Requirement 60: ...`.
- **Formatting:** two spaces and semicolons. The website is checked with ESLint (`client/eslint.config.js`, run `npm run lint` in `client`). The server has no linter, so new server code follows the existing two-space CommonJS style.

## Screenshots

Screenshots use demonstration data and anonymized account details.

**Sprint 2 screens**

| Screen | Image |
|---|---|
| Advisor building a student's draft schedule | ![Advisor draft schedule builder](docs/screenshots/sprint2/advisor-draft-schedule-builder.png) |
| Coordinator reviewing extra-hours requests | ![Coordinator extra-hours requests](docs/screenshots/readme/coordinator-extra-hours-requests.png) |
| Student choosing how to pay for approved extra hours | ![Student payment choice](docs/screenshots/readme/student-payment-choice.png) |
| Student wallet | ![Student wallet](docs/screenshots/readme/student-wallet.png) |
| Student payment history | ![Student payment history](docs/screenshots/readme/student-payment-history.png) |
| Financial records (Coordinator) | ![Financial records](docs/screenshots/sprint2/financial-records.png) |
| Advisor building a graduation plan | ![Graduation plan builder](docs/screenshots/sprint2/advisor-graduation-plan-builder.png) |
| Coordinator's submitted graduation plans | ![Submitted graduation plans](docs/screenshots/sprint2/coordinator-graduation-plans.png) |
| Coordinator's pending-work dashboard | ![Pending work dashboard](docs/screenshots/current-coordinator-pending-work.png) |
| Schedule activity history | ![Schedule activity history](docs/screenshots/readme/schedule-activity-history.png) |
| Google Calendar connection on the timetable | ![Calendar connection](docs/screenshots/readme/calendar-connection.png) |

**Sprint 1 screens**

| Screen | Image |
|---|---|
| Login | ![Login page](docs/screenshots/current-login.png) |
| Administrator home | ![Administrator home](docs/screenshots/current-administrator-home.png) |
| Course catalogue | ![Course catalogue](docs/screenshots/current-course-catalogue.png) |
| Course offerings | ![Course offerings](docs/screenshots/current-course-offerings.png) |
| Creating a course offering | ![Course offering form](docs/screenshots/current-course-offering-form.png) |
| Student list | ![Student directory](docs/screenshots/current-student-directory.png) |
| Advisor home | ![Advisor home](docs/screenshots/current-advisor-home.png) |
| Student home | ![Student home](docs/screenshots/current-student-home.png) |
| Student weekly timetable (top part) | ![Student weekly schedule](docs/screenshots/current-student-weekly-grid.png) |

More: [completed swap](docs/screenshots/readme/completed-swap.png), [Advisor requesting extra hours](docs/screenshots/readme/advisor-extra-hours-request.png), [Advisor on mobile](docs/screenshots/readme/advisor-home-mobile.png), and [older screenshots from Week 1 testing](docs/testing/week1-screenshots/).

All screenshots above were taken on 27 November 2026 from the current version of the app.

## Tech/Framework Used

Built with the **MERN** stack: **M**ongoDB, **E**xpress, **R**eact and **N**ode.js.

| Part | Tools |
|---|---|
| Website (frontend) | [React](https://react.dev/) for the pages, [React Router](https://reactrouter.com/) for navigation, [Axios](https://axios-http.com/) to talk to the server, [Sileo](https://www.npmjs.com/package/sileo) for pop-up messages, [Vite](https://vite.dev/) to run and build it, [ESLint](https://eslint.org/) for code checks |
| Server (backend) | [Node.js](https://nodejs.org/) and [Express](https://expressjs.com/), [Joi](https://joi.dev/) to check input, JWT for login, [bcryptjs](https://github.com/dcodeIO/bcrypt.js) for passwords, [PDFKit](https://pdfkit.org/) for PDFs, [Nodemailer](https://nodemailer.com/) for email, [nodemon](https://nodemon.io/) while developing |
| Payments | [Stripe Checkout](https://docs.stripe.com/payments/checkout) in **test mode**, called through Stripe's REST API, with signed webhooks to confirm payments |
| Calendar | [Google Calendar API](https://developers.google.com/calendar/api) with OAuth 2.0 |
| Database | [MongoDB](https://www.mongodb.com/) with [Mongoose](https://mongoosejs.com/) |
| Testing | Node test scripts, [Supertest](https://github.com/ladjs/supertest), [mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server), [Postman](https://www.postman.com/), [Playwright](https://playwright.dev/) for website checks |

**Where things are:**

```text
client/   The website (React)
server/   The API and database code (Node + Express)
docs/     Requirements, guides, screenshots and the Postman collection
```

## Features

**Accounts and setup**
- Sign in with a GUC email, reset a forgotten password with a one-time code, and see in-app notifications.
- Administrators manage terms and their deadlines, the course catalogue (including CSV import with a dry run), course offerings and their lecture, tutorial and lab slots, bachelor projects and user accounts.
- Administrators can copy a previous term's course offerings into a new term and publish or unpublish them.
- Coordinators add and remove Advisors and assign them to advising students.

**Timetables**
- Coordinators create standard timetables by major, semester and study group, and put normal students into groups.
- Students see their weekly timetable and can download or print it.
- Normal students can swap their whole group with another student before the swap deadline.
- Students can connect Google Calendar and copy their timetable into it.

**Advising**
- Advisors see each student's academic history, transcript per year (with PDF download), remaining courses and how many hours they may take.
- Students can share their scheduling preferences before the advising deadline.
- Advisors build a draft schedule: they add the mandatory (failed or unattended) courses first, then other eligible courses, and choose a lecture, tutorial and lab group for each.
- Before sending a schedule, the Advisor sees every validation problem (missing courses, clashes, full groups, prerequisites, credit hours). The schedule can then be marked "Ready for Student Review", processed, or reopened with a reason.
- Students can ask to change one lecture, tutorial or lab slot; the Advisor or Coordinator compares alternatives (seats and clashes) and approves or rejects.
- Advisors can ask to remove a mandatory course; the Coordinator decides.
- Eligible students can take the **bachelor project** in Winter or Spring, with up to four extra courses (at most two core and two humanities).

**Extra hours and payments**
- Advisors ask for extra credit hours (EGP 1,000 per repeated hour, EGP 800 per new hour); the Coordinator approves or rejects. The Advisor can withdraw a request before the decision.
- Students see the price breakdown and pay from their wallet, by card through Stripe test mode (with retry after a failed or cancelled payment), or add the cost to their next installment.
- Students download a payment receipt or a deferred-payment confirmation, and see their request and payment history.
- Coordinators and Administrators search, filter and export financial records, and can refund a paid charge or cancel a deferred one.

**Planning and tracking**
- Advisors build graduation plans that place every remaining course in the next Winter, Spring or Summer term, keep them as private drafts, and submit them. The Coordinator accepts or rejects them, and the student sees the accepted plan.
- Advisors can request an exit exam for a student's only remaining failed course from the graduation-plan builder. The Coordinator approves or rejects it on the submitted plan, and students see its status.
- Notifications for students, Advisors and Coordinators, a probation warning email, and reminders before the advising deadline.
- The Coordinator has a dashboard of all pending work (grouped by student type, request type or Advisor), and every schedule change is recorded in a searchable, exportable history.

The full list of all 128 requirements is in [docs/functional-requirements.md](docs/functional-requirements.md).

## Code Examples

**1. Only certain roles may use a page** (`server/src/middleware/roleMiddleware.js`). If you are not signed in you get error 401; if your role is not allowed you get 403.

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

**2. Card payments only accept Stripe test keys** (`server/src/services/stripeGateway.js`). A live key is refused, so no real money can be charged.

```js
const getStripeSecretKey = () => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !key.startsWith("sk_test_")) {
    throw httpError(503, "Stripe test mode is not configured. Set a Stripe test secret key.");
  }
  return key;
};
```

**3. Each course belongs to the semester written in the course catalogue** (`server/src/services/curriculumService.js` and `mandatoryCourseService.js`). A major can have its own semester for a course; otherwise the recommended semester is used.

```js
const semesterForMajor = (course, major) =>
  course.majorSemesters?.find((entry) => entry.major === major)?.semester ??
  course.recommendedSemester ??
  null;

const catalogueSemesterReached = (course, student) => {
  const catalogueSemester = semesterForMajor(course, student.major);
  return !Number.isInteger(catalogueSemester) || catalogueSemester <= student.currentSemester;
};
```

**4. Turning a class time like "08:15" into minutes, to find clashes** (`server/src/utils/timetable.js`):

```js
const timeToMinutes = (time) => {
  const match = String(time || "").match(/^(\d{2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
```

**5. The website sends the login token with every request** (`client/src/api/axios.js`):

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

## Installation

**You need:** [Node.js](https://nodejs.org/) 20.19 or newer, and a MongoDB database (on your computer or on [MongoDB Atlas](https://www.mongodb.com/atlas)). Transactions are used, so the database must be a replica set (Atlas always is).

**1. Download the project and set up the server**

```powershell
git clone https://github.com/Advanced-Computer-Lab-2026/Devs1.git
cd Devs1/server
npm install
Copy-Item .env.example .env
```

Open `server/.env` and fill in the settings below. Never upload your `.env` file.

| Setting | Needed? | What it is for |
|---|---|---|
| `MONGODB_URI` | Yes | Address of your MongoDB database |
| `PORT` | Yes | Server port; use `5000` (the website expects it) |
| `JWT_SECRET` | Yes | Any long secret text, used to sign login tokens |
| `CLIENT_ORIGIN` | Yes | Website address, `http://localhost:5173` (used for CORS and payment return links) |
| `EMAIL_MODE` | Yes | `console` prints emails in the server window; `gmail` sends real emails |
| `EMAIL_USER`, `EMAIL_APP_PASSWORD` | Only for `gmail` | Gmail address and app password used to send emails |
| `STRIPE_SECRET_KEY` | For card payment | Stripe **test** secret key (`sk_test_...`); live keys are refused |
| `STRIPE_WEBHOOK_SECRET` | For card payment | Webhook secret (`whsec_...`) printed by the Stripe CLI (see below) |
| `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REDIRECT_URI` | For calendar sync | OAuth settings from Google Cloud (Calendar API enabled) |
| `CALENDAR_TOKEN_ENCRYPTION_KEY` | For calendar sync | Secret key that encrypts saved calendar tokens; `server/.env.example` shows how to make one |

**Card payments (optional).** Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and, in another terminal, forward Stripe's events to the server:

```powershell
stripe listen --forward-to localhost:5000/api/webhooks/stripe
```

Copy the `whsec_...` value it prints into `STRIPE_WEBHOOK_SECRET`, then restart the server. Pay with the test cards from [Stripe's testing guide](https://docs.stripe.com/testing). Card details are entered on Stripe's own page and are never stored by this app.

**2. Start the server**

```powershell
npm start
```

The server only starts once it can reach the database.

**3. Start the website** (in a second terminal, from the `Devs1` folder)

```powershell
cd client
npm ci
npm run dev
```

Open http://localhost:5173.

If you see `Failed to resolve import "sileo"`, stop the website, make sure you are in the `client` folder, run `npm ci` again, then `npm run dev`.

**4. Data.** The repository has no sample-data scripts. Point `MONGODB_URI` at a database that already holds the university's data (users, courses, terms and students). The team's evaluation database already contains it; ask the team for its address. There is no sign-up page: accounts must already exist in the database.

## API References

The website talks to the server through these addresses. Most need you to be signed in: send the token from login as `Authorization: Bearer <token>`. Errors come back as JSON with a `message`. All routes are listed in [server/src/routes/index.js](server/src/routes/index.js). The main ones:

| Method | Address | What it does |
|---|---|---|
| POST | `/api/auth/login` | Sign in and get a token |
| GET | `/api/profile/me` | Your profile |
| GET | `/api/catalogue/courses` | List courses |
| GET | `/api/academic-terms` | List terms |
| POST | `/api/courses` | Add a course (Administrator) |
| POST | `/api/course-offerings` | Add a course offering (Administrator) |
| GET | `/api/schedules/me/current` | Your timetable |
| GET | `/api/advising-students/me/wallet` | Your wallet and payments |
| POST | `/api/advising-students/:studentId/draft-schedule/bachelor-project` | Add the bachelor project (Advisor/Coordinator) |
| POST | `/api/advising-students/:studentId/schedule/process` | Finalize a schedule (Advisor/Coordinator) |
| POST | `/api/advising-students/me/extra-hours-requests/:requestId/payment` | Pay for approved extra hours from the wallet (Student) |
| POST | `/api/advising-students/me/extra-hours-requests/:requestId/stripe-checkout-session` | Start a Stripe test card payment (Student) |
| POST | `/api/webhooks/stripe` | Stripe tells the server a payment finished (signed) |
| GET | `/api/coordinator/extra-hours-requests` | Extra-hours requests (Coordinator) |
| GET | `/api/coordinator/pending-work` | Coordinator dashboard |
| PATCH | `/api/slot-change-requests/:requestId/decide` | Approve or reject a slot change (Advisor/Coordinator) |
| PUT | `/api/advising-students/:studentId/graduation-plan` | Save or submit a graduation plan (Advisor) |
| GET | `/api/financial-records` | Payment records (staff) |
| GET | `/api/schedule-activities` | Schedule change history (staff) |
| POST | `/api/calendar/synchronize` | Copy your timetable into Google Calendar |
| GET | `/api/notifications` | Your notifications |

## Tests

There are three kinds of tests.

**1. Code checks for the website**

```powershell
cd client
npm run lint
npm run build
```

**2. Server test scripts.** Each script starts its own temporary MongoDB in memory, so it never touches your real database. Run them from `server/`:

```powershell
node scripts/tests/testActivateUser.js
node scripts/tests/testAdminNotifications.js
node scripts/tests/testBachelorStudentDetails.js
node scripts/tests/testLoginProbationWarning.js
node scripts/tests/testStandardTemplateUpdates.js
node scripts/tests/testSwapDeadlineNotifications.js
node scripts/tests/testUnifiedScheduleHistory.js
```

Results on 26 November 2026, all passed (60 checks):

| Script | What it checks | Result |
|---|---|---|
| `testActivateUser.js` | Account lookup by GUC email, input checks, roles, activation and deactivation keep the account's history | Passed |
| `testAdminNotifications.js` | Administrator notifications: no duplicates, all active admins notified, secrets never included | Passed |
| `testBachelorStudentDetails.js` | Bachelor eligibility, input checks, roles, no double booking when two requests arrive at once (26 checks) | Passed |
| `testLoginProbationWarning.js` | Probation warning email on login: sent once per login, not on failed logins, retried if email fails (6 checks) | Passed |
| `testStandardTemplateUpdates.js` | Standard timetable edits update every assigned student, and everything is undone if one step fails (13 checks) | Passed |
| `testSwapDeadlineNotifications.js` | Swap withdrawal and expiry notifications, deadline changes, no duplicates (8 checks) | Passed |
| `testUnifiedScheduleHistory.js` | Schedule history: roles, search, filters, CSV export safety (5 checks) | Passed |

**3. Postman.** Import the [Postman collection](docs/testing/sprint2-readme.postman_collection.json), set `testEmail` and `testPassword` to a test account, and run it with the server running. Results on 26 November 2026:

| Request | Expected | Result |
|---|---|---|
| 01 Sign in with an active account | 200 and a token | 200, passed |
| 02 Get your profile | 200 | 200, passed |
| 03 List courses | 200 | 200, passed |
| 04 Get your notifications | 200 | 200, passed |
| 05 Get a profile without signing in | 401 | 401, passed |
| 06 Mark a notification with a bad ID as read | 400 | 400, passed |
| 07 Sign in with bad data | 400 | 400, passed |

**Postman app run (27 November 2026).** The collection was run in the Postman desktop app's Collection Runner against the local server: 7 tests, 7 passed, 0 failed, 0 errors.

![Postman Collection Runner: 7 tests, 7 passed, 0 failed](docs/screenshots/postman/postman-runner-summary.png)

![Postman Collection Runner: requests 02 to 07 with their PASS results](docs/screenshots/postman/postman-runner-tests.png)

The same collection was also run on **27 November 2026** with [Newman](https://www.npmjs.com/package/newman) (Postman's command-line runner) and the [htmlextra](https://www.npmjs.com/package/newman-reporter-htmlextra) report: 7 requests, 7 assertions, 0 failed.

```powershell
npx newman run docs/testing/sprint2-readme.postman_collection.json --env-var "testEmail=<email>" --env-var "testPassword=<password>" --reporters cli,htmlextra
```

| Summary | All 7 requests passed |
|---|---|
| ![Newman run summary: 7 assertions, 0 failed](docs/screenshots/postman/newman-summary.png) | ![Newman request list: all 7 requests passed](docs/screenshots/postman/newman-requests.png) |

More test records: [test matrix](docs/testing/week1-test-matrix.md) and [manual test guide](docs/testing/week1-manual-test-guide.md).

## How to Use?

1. Start the server and website (see [Installation](#installation)) and open http://localhost:5173.
2. Sign in with an account from your database.
3. You will see the home page for your role:
   - **Administrator:** set up terms, courses, course offerings and students.
   - **Coordinator:** create standard timetables, assign Advisors, and approve or reject requests.
   - **Advisor:** open a student under **Advising students**, build their draft schedule, then send it to the student for review.
   - **Advising Student:** review your schedule, ask for a slot change, and pay for approved extra hours.
   - **Normal Student:** view your timetable and request a group swap.
4. Sign out from the profile menu.

## Contribute

Help is welcome. The [known issues](#build-status) are a good place to start.

1. Make a new branch from `main`.
2. Keep each change small and about one requirement or fix.
3. Add tests for both the working case and the error cases.
4. Run the code checks and tests on a local or in-memory database.
5. Open a pull request into `main` with your test results (and screenshots for screen changes).

Never upload `.env` files, passwords or real student data.

## Credits

- **Team Devs1**, Advanced Computer Lab 2026, GUC. Contributors on GitHub: ziadtarekk1, KareemWahby17, OmarElTahawy7, omarfathalla23, nadeenelshehaby17-bot, iyadkhattab, Ziad-Abdou1, absoluteabs, Youssef-Walidd and the rest of the team.
- Parts of the code, tests and this README were written with the help of AI tools, including Claude Code (Anthropic).
- The [MET/DMET curriculum](docs/met-and-dmet-curriculum.md) and the university requirements define the rules.
- Learning resource: [YouTube playlist](https://youtube.com/playlist?list=PL4cUxeGkcC9iJ_KkrkBZWZRHVwnzLIoUE).
- Official guides we used: [React](https://react.dev/learn), [React Router](https://reactrouter.com/home), [Vite](https://vite.dev/guide/), [Axios](https://axios-http.com/docs/intro), [Express](https://expressjs.com/en/guide/routing.html), [Mongoose](https://mongoosejs.com/docs/guide.html), [MongoDB](https://www.mongodb.com/docs/), [Joi](https://joi.dev/api/), [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken#readme), [PDFKit](https://pdfkit.org/docs/getting_started.html), [Stripe Checkout](https://docs.stripe.com/payments/checkout) and [Stripe webhooks](https://docs.stripe.com/webhooks), [Google Calendar API](https://developers.google.com/calendar/api/guides/overview), [Playwright](https://playwright.dev/docs/intro), [mongodb-memory-server](https://typegoose.github.io/mongodb-memory-server/) and [Postman](https://learning.postman.com/docs/introduction/overview/).

## License

Our own code is under the [ISC License](LICENSE).

**Stripe:** card payments use Stripe in test mode. Stripe's libraries and the Stripe CLI are released under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and use of the Stripe service follows [Stripe's terms](https://stripe.com/legal).

The other libraries we use keep their own licenses:

| Library | License |
|---|---|
| Stripe (libraries and CLI) | Apache-2.0 |
| React, React Router, Axios, Vite, Express, Mongoose, Sileo | MIT |
| jsonwebtoken, PDFKit, cors, nodemon, Supertest, mongodb-memory-server | MIT |
| Nodemailer | MIT-0 |
| Joi, bcryptjs | BSD-3-Clause |
| dotenv | BSD-2-Clause |
| Playwright | Apache-2.0 |
