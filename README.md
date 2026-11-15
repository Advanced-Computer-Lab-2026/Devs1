# University Schedule Management System

A website that helps a university build and manage student timetables. Staff set up courses and terms, Advisors build schedules for students who need extra help, and students view their timetable, ask for changes and pay for extra credit hours, all in one place.

It was built by **Team Devs1** for the Advanced Computer Lab 2026 course at the GUC. [READMES1.md](READMES1.md) keeps the original Sprint 1 guide.

**Who uses it:**

| User | What they do |
|---|---|
| **Administrator** | Sets up terms, courses, course offerings, student accounts, bachelor projects and payment records. |
| **Coordinator** | Assigns Advisors, creates standard timetables, and approves or rejects student requests. |
| **Advisor** | Builds draft schedules for their students and sends requests to the Coordinator. |
| **Advising Student** | A student who needs a personal schedule (for example, someone repeating a course). Reviews their schedule, asks for slot changes and pays for extra hours. |
| **Normal Student** | A student on a standard timetable. Views it and can swap groups with another student. |

## Motivation

Building student timetables depends on many rules: which courses a student still needs, how many seats a group has, deadlines, approvals and payments. Doing this with spreadsheets and emails is slow and easy to get wrong. This system keeps all of it in one website, so everyone sees the same up-to-date schedule and each person can only do what their role allows.

## Build Status

The project works and is still being improved.

- On 15 November 2026 the frontend built and passed its code checks (`npm run lint`, `npm run build`).
- The Week 1 test script passed 32 out of 32 checks, and the Postman API checks passed 7 out of 7.
- Not every one of the 128 requirements has been retested on the latest version. Older test records are in [docs/testing](docs/testing/).

**Known issues:**

1. **No real online payment.** Paying by card is only simulated. Students can pay from their in-app wallet or add the cost to their next installment.
2. **Page does not refresh after a wallet payment.** On the extra-hours page, the history section keeps showing the old status until you reload the page. The payment itself is saved correctly.
3. **One test account shows an error.** The schedule page shows a permission error for `ahmed.hassan@student.guc.edu.eg`. It works for `mostafa.adel@student.guc.edu.eg`.
4. **Some sample data does not fit together.** A few seed scripts create data that blocks some actions (for example, every course is marked mandatory, so none can be removed). The local test environment (see [Installation](#installation)) fixes this for testing.
5. **Test scripts can write to your real database.** Always point them at a local database (see [Tests](#tests)).
6. **No single test command.** Tests are separate scripts, not one `npm test`.
7. **The server address is fixed.** The frontend always calls `http://localhost:5000`.
8. **Some features need setup.** Email and Google Calendar only work after you add their settings.

## Code Style

- **JavaScript everywhere.** The frontend uses `import`/`export`; the backend uses `require`/`module.exports`.
- **Names:**
  - Pages, components and database models: `PascalCase` (for example `SlotChangeRequestForm.jsx`).
  - Functions and variables: `camelCase` (for example `requestedHours`).
  - Fixed values: `UPPER_SNAKE_CASE` (for example `READY_FOR_STUDENT_REVIEW`). The website shows these as readable text, such as "Ready for Student Review".
  - Web addresses: lowercase with dashes (for example `/api/slot-change-requests`).
- **How a request travels on the server:** route → login and role check → input check (Joi) → controller → business rules (service) → database (Mongoose).
- **Comments** say which requirement the code is for, for example `// Requirement 60: ...`.
- **Formatting:** two spaces, semicolons, and ESLint before every change.

## Screenshots

Taken from the running website on 15 November 2026 using test accounts.

| Screen | Image |
|---|---|
| Login | ![Login page](docs/screenshots/current-login.png) |
| Administrator home | ![Administrator home](docs/screenshots/current-administrator-home.png) |
| Course catalogue | ![Course catalogue](docs/screenshots/current-course-catalogue.png) |
| Course offerings | ![Course offerings](docs/screenshots/current-course-offerings.png) |
| Creating a course offering | ![Course offering form](docs/screenshots/current-course-offering-form.png) |
| Student list | ![Student directory](docs/screenshots/current-student-directory.png) |
| Coordinator's pending work | ![Coordinator pending work](docs/screenshots/current-coordinator-pending-work.png) |
| Advisor home | ![Advisor home](docs/screenshots/current-advisor-home.png) |
| Advisor viewing a student | ![Advisor student detail](docs/screenshots/current-advisor-student-detail.png) |
| Student home | ![Student home](docs/screenshots/current-student-home.png) |
| Student weekly timetable | ![Student weekly schedule](docs/screenshots/current-student-weekly-grid.png) |

More: [completed swap](docs/testing/week1-screenshots/37-completed.png), [extra-hours request](docs/testing/week1-screenshots/83-request.png), [Advisor on mobile](docs/screenshots/advisor-home-mobile.png), and [older screenshots](docs/testing/week1-screenshots/).

## Tech/Framework Used

Built with the **MERN** stack: **M**ongoDB, **E**xpress, **R**eact and **N**ode.js.

| Part | Tools |
|---|---|
| Website (frontend) | [React](https://react.dev/), [React Router](https://reactrouter.com/), [Vite](https://vite.dev/), [Axios](https://axios-http.com/) |
| Server (backend) | [Node.js](https://nodejs.org/), [Express](https://expressjs.com/), [Joi](https://joi.dev/) for input checks, JWT for login, [bcryptjs](https://github.com/dcodeIO/bcrypt.js) for passwords, [PDFKit](https://pdfkit.org/) for PDFs, [Nodemailer](https://nodemailer.com/)/[Resend](https://resend.com/) for email, Google Calendar |
| Database | [MongoDB](https://www.mongodb.com/) with [Mongoose](https://mongoosejs.com/) |
| Testing | Node test scripts, [Supertest](https://github.com/ladjs/supertest), [mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server), [Playwright](https://playwright.dev/), Postman/Newman |

**Where things are:**

```text
client/   The website (React)
server/   The API and database code (Node + Express)
tests/    Browser tests (Playwright)
docs/     Requirements, guides and screenshots
```

## Features

**Accounts and setup**
- Sign in with a GUC email, reset a forgotten password, and see notifications.
- Administrators manage terms, courses (including CSV import), course offerings and student accounts.
- Coordinators add Advisors and assign them to students.

**Timetables**
- Coordinators create standard timetables and put normal students into groups.
- Students see their weekly timetable and can download or print it.
- Normal students can swap their whole group with another student.

**Advising**
- Advisors see each student's grades, remaining courses and how many hours they may take.
- Advisors build a draft schedule, choose groups for each course, and send it to the student for review.
- Students can ask to change one lecture, tutorial or lab slot, and the Advisor or Coordinator approves or rejects it.
- Students can share their scheduling preferences before the deadline.
- Eligible students can take the **bachelor project** in Winter or Spring, with up to four extra courses (at most two core and two humanities).
- Advisors can ask to remove a mandatory course; the Coordinator decides.

**Extra hours and payments**
- Advisors ask for extra credit hours; the Coordinator approves or rejects.
- Students see the cost and pay from their wallet, or add it to their next installment.
- Staff can search payment records and export them.

**Planning and tracking**
- Advisors write graduation plans and can request an exit exam; the Coordinator decides.
- Students can connect Google Calendar.
- The Coordinator has a dashboard of all pending work, and every schedule change is recorded.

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

**2. Each route checks login, role and input before doing anything** (`server/src/routes/courseOfferingRoutes.js`):

```js
router.post("/", authMiddleware, administratorOnly, validateCreateOffering, create);
```

**3. Bachelor project course limits** (`server/src/services/bachelorProjectService.js`):

```js
const COMPANION_LIMITS = { maxCourses: 4, maxCore: 2, maxHumanities: 2 };
```

**4. The website sends the login token with every request** (`client/src/api/axios.js`):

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

**You need:** [Node.js](https://nodejs.org/) 20.19 or newer, and MongoDB (on your computer or on Atlas).

**1. Download the project and start the server**

```powershell
git clone https://github.com/Advanced-Computer-Lab-2026/Devs1.git
cd Devs1/server
npm install
Copy-Item .env.example .env
```

Open `server/.env` and fill in at least `MONGODB_URI` (your database), `JWT_SECRET` (any long secret text) and `PORT` (5000). Set `EMAIL_MODE=console` to print emails instead of sending them. Never upload your `.env` file. Then run:

```powershell
npm start
```

**2. Start the website** (in a second terminal)

```powershell
cd client
npm install
npm run dev
```

Open http://localhost:5173.

**3. Add sample data (optional)**

These scripts fill the database in `MONGODB_URI` with sample data. Run them in this order, and only on your own database:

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

**Easiest way to try it: the local test environment.** One command starts a temporary database on your computer, fills it with test data and starts the server. Nothing touches a shared database, and stopping it throws the data away:

```powershell
cd server
node scripts/tests/serveAdvisingLocal.js
```

Then start the website as in step 2. Every test account's password is `Test1234!`. Accounts and step-by-step walkthroughs are in the [local test guide](docs/testing/advising-local-test-guide.md).

## API Reference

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
| POST | `/api/advising-students/:studentId/schedule/process` | Finalise a schedule (Advisor/Coordinator) |
| POST | `/api/advising-students/me/extra-hours-requests/:requestId/payment` | Pay for approved extra hours (Student) |
| GET | `/api/coordinator/extra-hours-requests` | Extra-hours requests (Coordinator) |
| GET | `/api/coordinator/pending-work` | Coordinator dashboard |
| PATCH | `/api/slot-change-requests/:requestId/decide` | Approve or reject a slot change (Advisor/Coordinator) |
| GET | `/api/financial-records` | Payment records (staff) |
| GET | `/api/notifications` | Your notifications |

## Tests

There are three kinds of tests.

**1. Code checks for the website**

```powershell
cd client
npm run lint
npm run build
```

**2. Server tests.** Each script checks one group of requirements, including wrong inputs and users without permission. Run them from `server/`:

```powershell
node scripts/tests/testRequirements1To10.js
node scripts/tests/testRequirements11To20.js
node scripts/tests/testRequirements21To30.js
node scripts/tests/testWeek1.js
node scripts/tests/testNotificationApiIntegration.js
```

Some examples of what they check:

| What is tested | Expected result | Result |
|---|---|---|
| A deactivated account cannot use the system | Request refused | Passed |
| A course cannot list the same prerequisite twice | Request refused | Passed |
| A course offering in use cannot be deleted | Request refused, nothing deleted | Passed |
| If a swap fails halfway, neither student's schedule changes | Both schedules unchanged | Passed (32/32 run) |
| An old graduation-plan approval cannot go through after the plan was withdrawn | Request refused | Passed (32/32 run) |

The `testSuiteReq*.js` scripts (for example `testSuiteReq60.js`) must use a **local** database, never the shared one. With the local test environment running:

```powershell
cd server
$env:TEST_MONGODB_URI = "mongodb://127.0.0.1:27999/?replicaSet=testset"
$env:MONGODB_URI = $env:TEST_MONGODB_URI
node scripts/tests/testSuiteReq60.js
```

More details: [test matrix](docs/testing/week1-test-matrix.md) and [manual test guide](docs/testing/week1-manual-test-guide.md).

**3. Browser tests (Playwright).** These open a real browser and click through the website. Start the server and website, then from the project folder:

```powershell
npm install --save-dev @playwright/test
npx playwright install chromium
npx playwright test --config=playwright.config.js
```

The 12 tests are in `tests/ui-smoke.spec.js` (login and navigation), `tests/sprint1-ui.spec.js` (eight journeys across all roles) and `tests/whole-schedule-swap.spec.js` (the group swap).

**Postman checks.** Import the [Postman collection](docs/testing/sprint2-readme.postman_collection.json) and set `testEmail` and `testPassword` for a test account. It was run on 15 November 2026 with these results:

| Request | Expected | Actual |
|---|---|---|
| Sign in | 200 and a token | 200, passed |
| Get profile | 200 | 200, passed |
| List courses | 200 | 200, passed |
| Get notifications | 200 | 200, passed |
| Get profile without signing in | 401 | 401, passed |
| Bad notification ID | 400 | 400, passed |
| Sign in with bad data | 400 | 400, passed |

## How to Use?

1. Start the server and website (see [Installation](#installation)) and open http://localhost:5173.
2. Sign in. In the local test environment every password is `Test1234!`.
3. You will see the home page for your role:
   - **Administrator** (`administrator@guc.edu.eg`): set up terms, courses, course offerings and students.
   - **Coordinator** (`coordinator@guc.edu.eg`): create standard timetables, assign Advisors, and approve or reject requests.
   - **Advisor** (`ahmed.advisor@guc.edu.eg`): open a student under **Advising students**, build their draft schedule, then send it to the student for review.
   - **Advising Student** (`mostafa.adel@student.guc.edu.eg`): review your schedule, ask for a slot change, and pay for approved extra hours.
   - **Normal Student**: view your timetable and request a group swap.
4. Sign out from the profile menu.

Step-by-step walkthroughs: [local test guide](docs/testing/advising-local-test-guide.md).

## Contribute

Help is welcome. The [known issues](#build-status) are a good place to start.

1. Make a new branch from `main`.
2. Keep each change small and about one requirement or fix.
3. Add tests for both the working case and the error cases.
4. Run the code checks and tests on a local database.
5. Open a pull request into `main` with your test results (and screenshots for screen changes).

Never upload `.env` files, passwords or real student data.

## Credits

- **Team Devs1**, Advanced Computer Lab 2026, GUC.
- The [MET/DMET curriculum](docs/met-and-dmet-curriculum.md) and the university requirements define the rules.
- Official guides we used: [React](https://react.dev/learn), [React Router](https://reactrouter.com/home), [Vite](https://vite.dev/guide/), [Axios](https://axios-http.com/docs/intro), [Express](https://expressjs.com/en/guide/routing.html), [Mongoose](https://mongoosejs.com/docs/guide.html), [MongoDB](https://www.mongodb.com/docs/), [Joi](https://joi.dev/api/), [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken#readme), [PDFKit](https://pdfkit.org/docs/getting_started.html), [Google Calendar API](https://developers.google.com/calendar/api/guides/overview), [Playwright](https://playwright.dev/docs/intro), [mongodb-memory-server](https://typegoose.github.io/mongodb-memory-server/) and [Newman](https://learning.postman.com/docs/collections/using-newman-cli/command-line-integration-with-newman/).
- README layout based on [Great Learning's README guide](https://www.mygreatlearning.com/blog/readme-file/).

## License

Our own code is under the [ISC License](LICENSE). The libraries we use keep their own licenses:

| Library | License |
|---|---|
| React, React Router, Axios, Vite, Express, Mongoose | MIT |
| jsonwebtoken, PDFKit, Resend, cors, Supertest, mongodb-memory-server | MIT |
| Nodemailer | MIT-0 |
| Joi, bcryptjs | BSD-3-Clause |
| dotenv | BSD-2-Clause |
| Playwright | Apache-2.0 |

The project does not use Stripe or any paid payment service.
