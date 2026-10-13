# University Schedule Management System

## Project overview

The University Schedule Management System is a role-based academic planning platform for managing the course catalogue, academic terms, course offerings, advising workflows, standard schedules, student schedules, and whole-schedule swaps.

The Sprint 1 implementation supports four main stakeholder groups:

- Administrators manage catalogue courses, academic terms, course offerings, instructors, eligible student groups, and student accounts.
- Coordinators manage advising-student directories, advisor membership, standard schedule templates, and normal-student schedule assignments.
- Advisors review advising students, preferences, mandatory-course candidates, academic history, transcripts, pending requests, and schedules.
- Students use role-specific views. Normal students see their processed standard schedule and eligible whole-schedule swaps. Advising students see their own ready-for-review or processed schedule, preferences, wallet, notifications, history, and transcript information.

## Motivation

Course registration and advising require several connected rules: courses must be offered in the correct term, lecture/tutorial/lab groups must be structurally consistent, students must see only schedules appropriate to their workflow state, and administrators and advisors need different levels of access. This project centralizes those rules in one system so that schedules, advising decisions, capacity, deadlines, and student-facing views remain consistent.

## Build status

Sprint 1 is implemented and ready for submission based on the current verification results.

- The backend API, Joi request validation, Mongoose validation, authorization middleware, and MongoDB connectivity were tested.
- The final headed Playwright regression run passed **11/11 tests**.
- The browser run reported no console errors, uncaught page errors, or failed network requests.
- The earlier focused API/database suite passed **71 Sprint 1 checks**.
- Client lint/build and server syntax checks passed during the verification work.
- The application servers were reused during testing at `http://localhost:5173` and `http://localhost:5000`.

The UI checks are deliberately non-destructive: they navigate, search, filter, inspect forms, open detail pages, and verify access. Creation, update, deletion, validation, authorization, and edge-case behavior were covered through the backend/API and database validation suites. Sprint 2 requirements are outside the current scope.

## Screenshots

The following screenshots were captured from the running Sprint 1 application.

### Login

![Login screen](docs/screenshots/01-login.png)

### Administrator dashboard

![Administrator dashboard](docs/screenshots/02-administrator-dashboard.png)

### Course catalogue

![Course catalogue](docs/screenshots/03-course-catalogue.png)

### Course offering form

![Course offering form](docs/screenshots/04-course-offering-form.png)

### Advising student weekly schedule

![Student weekly schedule](docs/screenshots/05-student-weekly-schedule.png)

## Technology and frameworks

### Frontend

- React 19
- Vite 8
- React Router 7
- Axios
- ESLint
- Responsive CSS components and role-specific page shells

### Backend

- Node.js
- Express 5
- MongoDB with Mongoose 9
- Joi request validation
- JWT authentication and role-based authorization
- bcryptjs for password hashing
- PDFKit for schedule and transcript PDF generation
- Nodemailer/Resend integration with console email mode available for development

### Testing and supporting tools

- Playwright with Chromium for headed browser testing
- MongoDB Atlas or a local MongoDB instance
- Seed and migration scripts for academic terms, courses, advising data, transcripts, schedules, and legacy offering reconciliation

## Sprint 1 features

### Authentication and access control

- Login, logout, password reset request, and password reset flow.
- JWT-protected API requests.
- Role checks for Administrator, Coordinator, Advisor, and Student users.
- Separate Normal Student and Advising Student schedule visibility rules.

### Academic terms and course catalogue

- Academic-term creation, listing, editing, deadline configuration, status calculation, and deletion.
- Course catalogue browsing, searching, filtering, course creation, course editing, course deletion, prerequisite handling, and CSV import.
- Course-code uniqueness validation during creation and editing.
- Curriculum fields for credit hours, lecture hours, tutorial hours, lab hours, majors, recommended semester, and offering seasons.
- Early-semester major handling and MET/DMET curriculum alignment.

### Course offerings

- An offering connects one catalogue course to one academic term.
- Administrators assign instructors as Doctor or TA.
- Administrators define eligible major, semester, and study-group combinations.
- Lecture, tutorial, and lab slots have type, group number, lecture-group relationship, frequency, day, time, room, maximum capacity, assigned count, and calculated remaining capacity.
- Lecture numbers identify lecture groups. Tutorial numbers identify tutorial groups, and tutorials explicitly select their lecture group.
- Tutorial numbers are unique within an offering, including across lecture groups.
- Multiple slots describing the same repeated group use the same group number.
- Lecture weekly/biweekly rules, tutorial/lab hour rules, capacity relationships, duplicate-slot checks, time clashes, zero-hour component visibility, and curriculum structure checks are applied during both creation and editing.
- A published offering is required before a course can be scheduled.

### Standard schedules and normal students

- Coordinator-created standard schedule templates by term, major, semester, and study group.
- Template course selection with course-group assignment and complete weekly schedule data.
- Normal-student assignment and reassignment to published standard schedule groups.
- Template deletion through the UI.
- Deleting a template also removes linked schedules for assigned Normal Students; advising-student schedules are not treated as template schedules.

### Advising workflows

- Advisor directory search and filters.
- Coordinator advisor membership lookup, add, and remove controls.
- Advisor access to all advising students, not only students assigned to that advisor.
- Advising-student detail pages with workflow state, blocking step, preferences, mandatory-course candidates, pending requests, and schedule access.
- Scheduling preferences and mandatory-course candidate information.
- Academic history, transcript views, transcript PDF controls, wallet information, and notifications.

### Student schedules and swaps

- Weekly calendar display with course code, course name, component type, time, room, and days off.
- Advising students can see a completed draft after it is marked Ready for Student Review and can continue viewing the processed schedule.
- Normal students can view only their own processed standard schedule.
- Course details show lecture, tutorial, and lab information for registered courses.
- A normal student can view eligible destination groups for a whole-schedule swap only when the term and registered course-code set match exactly.
- Schedule and transcript PDF endpoints are protected by role and workflow state.

## Project structure

```text
Devs1/
├── client/
│   └── src/
│       ├── api/             # Axios API clients
│       ├── context/         # Authentication context/hooks
│       └── pages/           # React pages and page styles
├── server/
│   ├── src/
│   │   ├── config/          # Database configuration
│   │   ├── controllers/     # Request handlers
│   │   ├── middleware/      # Authentication and role checks
│   │   ├── models/          # Mongoose models
│   │   ├── routes/          # Express route registration
│   │   ├── services/        # Domain services and PDF/email helpers
│   │   └── validators/      # Joi validation schemas
│   └── seed*.js             # Development data scripts
├── docs/                    # Curriculum and non-functional references
├── tests/                   # Playwright smoke and Sprint 1 UI tests
├── playwright.config.js     # Headed Chromium configuration
└── sample_courses.csv       # Example catalogue import file
```

## Code style and conventions

- JavaScript is used throughout the client and server.
- Server files use CommonJS modules; client files use ES modules.
- React components use PascalCase names, functions and variables use camelCase, and constants use UPPER_SNAKE_CASE where appropriate.
- API paths use lowercase kebab-case, for example `/api/course-offerings`.
- MongoDB model fields and JSON payload fields use descriptive camelCase names.
- Validation and authorization are kept close to the route boundary, while reusable business rules are kept in controllers/services/models.
- Existing client lint rules are run with ESLint. The code uses two-space indentation and semicolons.

## Installation

### Prerequisites

- Node.js 20 or newer is recommended.
- npm.
- MongoDB locally or a MongoDB Atlas connection string.
- Chromium for Playwright browser tests.

### Backend setup

```powershell
cd server
npm install
Copy-Item .env.example .env
```

Edit `server/.env` with the database and authentication settings:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/devs1
PORT=5000
JWT_SECRET=replace_with_a_local_secret
EMAIL_MODE=console
EMAIL_USER=
EMAIL_APP_PASSWORD=
```

For a shared development environment, `MONGODB_URI` may point to MongoDB Atlas. Do not commit `.env` or expose credentials in the repository.

### Frontend setup

```powershell
cd client
npm install
```

The current Axios client targets `http://localhost:5000`. If the backend runs elsewhere, update the API base URL in `client/src/api/axios.js` or configure the project before starting the frontend.

### Development data

The server contains seed and migration scripts for development data. Run only the scripts required for a local environment and review their contents before running them against shared data.

Examples include:

```powershell
cd server
node scripts/seeds/seedDatabase.js
node scripts/seeds/seedAcademicTerms.js
node scripts/seeds/seedCourses.js
node scripts/seeds/seedAdvisingData.js
```

Development scripts are grouped under `server/scripts`: seeders are in
`scripts/seeds`, data migrations and reconciliation tools are in
`scripts/migrations`, and requirement-focused test suites are in
`scripts/tests`.

### Run the application

Start the backend in one terminal:

```powershell
cd server
npm start
```

Start the frontend in another terminal:

```powershell
cd client
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The API is available at `http://localhost:5000`.

## API references

All protected routes require the JWT returned by `/api/auth/login`, normally sent as a Bearer token.

| Method | Endpoint | Purpose | Main access |
|---|---|---|---|
| `POST` | `/api/auth/login` | Authenticate a user and return a session token | Public |
| `GET` | `/api/profile/me` | Load the signed-in user profile and role-specific details | Authenticated |
| `GET` | `/api/catalogue/courses` | Search and filter the course catalogue | Authenticated |
| `GET` | `/api/academic-terms` | List academic terms and calculated deadline/status information | Authenticated |
| `GET` | `/api/course-offerings` | List offerings using term, course, status, major, semester, and study-group filters | Administrator, Coordinator |
| `POST` | `/api/course-offerings` | Create a validated course offering | Administrator |
| `PUT` | `/api/course-offerings/:offeringId` | Edit a validated course offering | Administrator |
| `GET` | `/api/schedules/me/current` | Load the signed-in student’s current schedule | Authenticated |
| `GET` | `/api/schedules/me/courses/:courseId` | Load lecture, tutorial, and lab details for a registered course | Authenticated |
| `GET` | `/api/schedules/me/swap-groups` | List eligible whole-schedule swap destinations | Student |
| `GET` | `/api/advising-students` | Search and filter advising students | Advisor, Coordinator |
| `GET` | `/api/advising-students/:studentId/academic-history` | View an advising student’s academic history | Advisor, Coordinator |
| `GET` | `/api/standard-schedules` | List standard schedule templates | Coordinator, Administrator |
| `POST` | `/api/standard-schedules` | Create a standard schedule template | Coordinator |
| `DELETE` | `/api/standard-schedules/:templateId` | Delete a template and linked Normal-student schedules | Coordinator |
| `GET` | `/api/notifications` | Load notifications for the signed-in user | Authenticated |

## Code examples

### 1. MongoDB connection

```js
const connectDB = async () => {
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  });
};
```

### 2. Express route mounting

```js
app.use('/api/course-offerings', courseOfferingRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/standard-schedules', standardScheduleRoutes);
```

### 3. Role-protected offering creation

```js
router.post(
  '/',
  authMiddleware,
  administratorOnly,
  validateCreateOffering,
  create
);
```

### 4. Joi validation for instructor roles

```js
const instructorSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(120).required(),
  email: staffEmailSchema.required(),
  role: Joi.string().trim().uppercase().valid('DOCTOR', 'TA').default('DOCTOR'),
});
```

### 5. Frontend API client for offerings

```js
export const listCourseOfferings = (params) =>
  api.get('/api/course-offerings', { params });

export const updateCourseOffering = (offeringId, payload) =>
  api.put(`/api/course-offerings/${offeringId}`, payload);
```

### 6. Frontend schedule lookup

```js
export const getStudentSchedule = (studentId) =>
  api.get(
    studentId
      ? `/api/schedules/${encodeURIComponent(studentId)}/current`
      : '/api/schedules/me/current'
  );
```

### 7. Playwright login helper

```js
async function login(page, email) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /log in/i }).click();
  await expect(page).toHaveURL(/\/home$/);
}
```

## Tests and verification

### Static checks

```powershell
cd client
npm run lint
npm run build
```

### Playwright setup

From the repository root, install Playwright if it is not already available:

```powershell
npm install --save-dev @playwright/test
npx playwright install chromium
```

The repository configuration launches headed Chromium and reuses the already-running frontend and backend:

```powershell
npx playwright test --config=playwright.config.js
```

The current suite contains:

- `tests/ui-smoke.spec.js`: login, administrator navigation/data loading, and protected-route redirect.
- `tests/sprint1-ui.spec.js`: administrator, coordinator, advisor, advising-student, and normal-student Sprint 1 workflows.

The current verified result is **11 passed**. Test traces, videos, and screenshots are retained automatically for failures. The HTML report is generated in `playwright-report/`.

Backend/API validation additionally checked route methods, authorization, Joi validation, Mongoose validation, course-offering structure, curriculum alignment, schedule visibility, template behavior, and MongoDB connectivity.

## Contributing

1. Create a feature branch from the current development branch.
2. Keep changes limited to the requirement being implemented.
3. Add or update API and UI tests for new behavior.
4. Run lint, build, backend checks, and Playwright tests locally.
5. Do not commit `.env` files, credentials, generated `node_modules`, or private database data.
6. Open a pull request with a short description, test results, screenshots for UI changes, and any known limitations.

## Credits

This project uses React, Express, MongoDB/Mongoose, Joi, Axios, JWT, bcryptjs, PDFKit, Vite, ESLint, and Playwright. The MET and DMET curriculum information and the Sprint 1 requirements supplied for the project were used to align course catalogue, offering, and scheduling rules. The visual identity and page styling are maintained in the project’s React/CSS implementation.

## License

The server package currently declares the **ISC License** in `server/package.json`. A top-level `LICENSE` file should be added if the project is distributed outside the course repository or if the team selects a different license. Third-party packages remain subject to their own licenses.
