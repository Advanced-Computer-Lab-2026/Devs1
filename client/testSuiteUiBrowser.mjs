// Real-browser UI review using the installed Edge binary and built-in Node APIs.
// All localhost:5000 API requests are intercepted. No account or database is changed.
// Start Vite on 127.0.0.1:5173, then: node testSuiteUiBrowser.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

let origin;
let previewServer;
{
  const { createServer, preview } = await import("vite");
  const root = fileURLToPath(new URL(".", import.meta.url));
  if (process.argv.includes("--production")) previewServer = await preview({ root, logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
  else {
    previewServer = await createServer({ root, cacheDir: "node_modules/.vite-browser-review", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
    await previewServer.listen();
  }
  origin = `http://127.0.0.1:${previewServer.httpServer.address().port}`;
}
const output = process.argv.includes("--no-screenshots") ? await mkdtemp(join(tmpdir(), "campus-ui-review-")) : fileURLToPath(new URL("../docs/screenshots/workspace-polish/", import.meta.url));
await mkdir(output, { recursive: true });
const profileDir = await mkdtemp(join(tmpdir(), "guc-ui-review-"));
const browser = spawn(process.env.EDGE_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", [
  "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--remote-debugging-port=0", `--user-data-dir=${profileDir}`, "about:blank",
], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
let launchErrors = "";
browser.stderr.on("data", (chunk) => { launchErrors = (launchErrors + chunk).slice(-2000); });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
let nextId = 0;
const pending = new Map();
const events = new Map();
const errors = [];
const diagnostics = [];
const unexpected = [];
let passed = 0;
let unavailableFeatureFixtures = false;
let selectedUser = null;
let profileType = "ADVISING";
let profileStatus = "READY_FOR_STUDENT_REVIEW";
let homeStudentsUnavailable = false;
let manyHomeStudents = false;
let membershipFixtures = false;
let rosterUnavailable = false;
let advisorRemoved = false;
let injectedScript;
const filterRequests = [];
const membershipActions = [];
const apiRequests = [];
const term = { deadlineStatus: { advising: { isOpen: false, isPassed: true } }, _id: "term-ui-fixture", academicYear: "2026/2027", season: "WINTER", teachingStartDate: "2026-09-20", teachingEndDate: "2027-01-15", advisingDeadline: "2026-11-05" };
const oldTerm = { _id: "old-term-ui", academicYear: "2025/2026", season: "WINTER", teachingStartDate: "2025-09-20", teachingEndDate: "2026-01-15", advisingDeadline: "2025-11-05" };
const financialRecord = { id: "aaaaaaaaaaaaaaaaaaaaaaaa", student: { fullName: "Mariam Ahmed", studentId: "70-10001" }, requestId: "bbbbbbbbbbbbbbbbbbbbbbbb", academicTerm: term, recordType: "CHARGE", amount: 1500, settlementOption: "WALLET", status: "PAID", transactionReference: "TX-2026-001", deferredChargeReference: null, relevantDate: "2026-10-20T10:00:00Z" };
let preferences = { studentGucId: "70-10001", studentName: "Mariam Ahmed", academicTerm: term, advisingDeadline: "2026-11-05T21:59:00Z", isDeadlineOpen: true, note: "Please keep Thursday free where possible.", preferences: [
  { type: "DESIRED_DAY_OFF", value: "THURSDAY", priority: 1 },
  { type: "PREFERRED_TIME_RANGE", value: { start: "08:30", end: "13:30" }, priority: 2 },
  { type: "PREFERRED_GROUP", value: { courseCode: "CSEN 701", componentType: "TUTORIAL", groupNumber: 2 }, priority: 3 },
] };
const advisor = { id: "advisor-ui", _id: "advisor-ui", fullName: "Dr. Salma Hassan", email: "salma@guc.edu.eg", isMe: true };
const students = [
  { id: "student-ui-1", studentId: "70-10001", fullName: "Mariam Ahmed", major: "CS", currentSemester: 7, studentType: "ADVISING", accountStatus: "ACTIVE", advisor, workflow: { status: "DRAFT", label: "Draft", blockingStep: "Advisor preparation", waitingOn: "ADVISOR" }, isMyStudent: true },
  { id: "student-ui-2", studentId: "70-10002", fullName: "Youssef Karim", major: "MET", currentSemester: 5, studentType: "NORMAL", accountStatus: "ACTIVE", advisor: null, workflow: { status: "SCHEDULE_ASSIGNED", label: "Schedule assigned", blockingStep: "" } },
  { id: "student-ui-3", studentId: "70-10003", fullName: "Nour Mahmoud", major: "CS", currentSemester: 7, studentType: "ADVISING", accountStatus: "ACTIVE", advisor, workflow: { status: "READY_FOR_STUDENT_REVIEW", label: "Ready for student review", blockingStep: "Student review", waitingOn: "STUDENT" }, isMyStudent: true },
  { id: "student-ui-4", studentId: "70-10004", fullName: "Adam Mostafa", major: "IET", currentSemester: 3, studentType: "NORMAL", accountStatus: "INACTIVE", advisor: null, workflow: { status: "NOT_STARTED", label: "Not started", blockingStep: "" } },
];
const manyStudents = Array.from({ length: 18 }, (_, index) => ({ ...students[0], id: `home-student-${index}`, studentId: `70-${10001 + index}`, fullName: index === 0 ? "Mariam Ahmed with a deliberately long family name" : `Advising student ${index + 1}` }));
const membershipAdvisors = Array.from({ length: 6 }, (_, index) => ({ id: `member-${index}`, fullName: `Dr. Advisor ${index + 1}`, email: `advisor${index + 1}@guc.edu.eg`, removed: false }));
const standardTemplates = Array.from({ length: 10 }, (_, index) => ({ _id: `template-ui-${index}`, groupNumber: index + 1, name: `CS Semester 7 — Group ${index + 1}`, major: "CS", semester: 7, academicTerm: term, publicationStatus: "PUBLISHED", registeredCreditHours: 3, assignedStudentsCount: index === 0 ? 1 : 0, courses: [{ course: { _id: "course-ui", code: "CSEN 701", name: "Computer Systems Architecture" }, creditHours: 3, lectureGroupNumber: 1 }] }));
const offerings = [
  ["CSEN 701", "Computer Systems Architecture", "PUBLISHED", 105, 120],
  ["CSEN 703", "Software Engineering", "PUBLISHED", 92, 100],
  ["CSEN 704", "Database Systems", "DRAFT", 0, 120],
  ["MATH 501", "Numerical Analysis", "PUBLISHED", 74, 90],
  ["HUMA 101", "Communication & Presentation Skills", "DRAFT", 0, 60],
].map(([code, name, publicationStatus, assigned, capacity], index) => ({ id: `offering-ui-${index}`, courseDetails: { code, name }, academicTermDetails: term, publicationStatus, totalAssignedStudents: assigned, totalCapacity: capacity, totalRemainingCapacity: capacity - assigned, curriculum: { isComplete: publicationStatus === "PUBLISHED" }, conflictFlags: [], curriculumWarnings: [] }));
const scheduledCourses = offerings.slice(0, 3).map((entry, index) => ({ courseId: `course-ui-${index}`, code: entry.courseDetails.code, name: entry.courseDetails.name, creditHours: 3, isMandatory: true, lectures: [], tutorials: [], labs: [] }));
const weeklyActivities = [
  [0, "Sunday", "LECTURE", "08:15", "09:45", "C3.201"], [1, "Sunday", "TUTORIAL", "10:00", "11:30", "D4.102"],
  [1, "Monday", "LECTURE", "10:00", "11:30", "C7.301"], [2, "Tuesday", "LECTURE", "08:15", "09:45", "C3.202"],
  [0, "Wednesday", "LAB", "11:45", "13:15", "D1.103"], [2, "Thursday", "TUTORIAL", "10:00", "11:30", "C5.201"],
].map(([index, dayName, type, startTime, endTime, room]) => ({ courseId: scheduledCourses[index].courseId, courseCode: scheduledCourses[index].code, courseName: scheduledCourses[index].name, dayName, type, startTime, endTime, room, frequency: "WEEKLY", groupNumber: 1 }));
function apiReply(request) {
  const url = new URL(request.url);
  apiRequests.push(request.method + " " + url.pathname);
  if (request.method === "OPTIONS") return { status: 204, body: "" };
  if (url.pathname === "/api/auth/login") return { status: 401, body: { message: "Email or password is incorrect. Please try again." } };
  if (url.pathname === "/api/notifications") return { body: { notifications: [{ _id: "notification-ui", title: "Schedule ready for review", message: "Your academic schedule is ready. Review your classes and share any changes with your advisor.", isRead: false, createdAt: "2026-10-24T08:00:00Z" }] } };
  if (url.pathname === "/api/calendar") return { body: { configured: false, status: "DISCONNECTED", lastSynchronizedAt: null } };
  if (url.pathname === "/api/slot-change-requests/me") return { body: { requests: [] } };
  if (url.pathname === "/api/auth/forgot-password" || url.pathname === "/api/auth/reset-password") return { body: { message: "Completed in isolated UI test." } };
  if (url.pathname === "/api/academic-terms") return { body: { terms: [term, oldTerm] } };
  if (url.pathname === "/api/academic-terms/active") return { body: { term } };
  if (url.pathname === "/api/bachelor-projects") return { body: { projects: [] } };
  if (url.pathname === "/api/bachelor-offerings") { filterRequests.push(url); return { body: { offerings: [] } }; }
  if (url.pathname === "/api/standard-schedules") {
    filterRequests.push(url);
    return { body: { templates: standardTemplates } };
  }
  if (url.pathname === "/api/coordinator/advisors/lookup") return url.searchParams.get("email").startsWith("missing")
    ? { status: 404, body: { message: "Advisor email address not found." } } : { body: { advisor } };
  if (url.pathname === "/api/coordinator/advisors") {
    membershipActions.push({ method: request.method, body: JSON.parse(request.postData) });
    advisorRemoved = request.method === "DELETE";
    return { body: { advisor: { ...advisor, advisingSystemStatus: request.method === "POST" ? "ACTIVE" : "REMOVED" } } };
  }
  if (!unavailableFeatureFixtures && url.pathname === "/api/coordinator/schedule-history") { filterRequests.push(url); return { body: { count: 0, entries: [] } }; }
  if (!unavailableFeatureFixtures && url.pathname === "/api/schedule-activities") { filterRequests.push(url); return { body: { activities: [] } }; }
  if (!unavailableFeatureFixtures && url.pathname === "/api/coordinator/graduation-plans") { filterRequests.push(url); return { body: { plans: [], advisors: [], total: 0 } }; }
  if (url.pathname === "/api/courses") return { body: { courses: [{ _id: "course-ui", code: "CSEN 701", name: "Computer Systems Architecture", courseType: "CORE", faculty: "MET", majors: ["CS"], recommendedSemester: 7, creditHours: 3, lectureHours: 2, tutorialHours: 2, labHours: 0, offeringSeasons: ["WINTER"], prerequisites: [] }] } };
  if (url.pathname === "/api/course-offerings/duplicate") return { status: 201, body: { message: "2 offerings copied; 1 skipped.", copiedCount: 2, skippedCount: 1, copied: [{ id: "copy-1", courseCode: "CSEN 701", courseName: "Computer Systems Architecture", conflictFlags: [] }, { id: "copy-2", courseCode: "CSEN 703", courseName: "Microprocessors", conflictFlags: ["ROOM_CONFLICT"] }], skipped: [{ courseCode: "CSEN 601", reason: "Course offering already exists in the target term." }] } };
  if (url.pathname === "/api/course-offerings") return { body: { offerings: offerings.filter((entry) => !url.searchParams.get("publicationStatus") || entry.publicationStatus === url.searchParams.get("publicationStatus")) } };
  if (url.pathname === "/api/profile/me") return { body: { ...selectedUser, student: { ...students[0], studentType: profileType, scheduleStatus: profileStatus, advisor } } };
  if (url.pathname === "/api/financial-records") return { body: { records: [financialRecord], total: 1, page: 1, pageSize: 20, totalPages: 1 } };
  if (url.pathname === "/api/financial-records/" + financialRecord.id) return { body: { ...financialRecord, createdAt: financialRecord.relevantDate, updatedAt: financialRecord.relevantDate, availableActions: [], adjustments: [], createdBy: "Finance Office", request: { requestStatus: "OPEN", decisionStatus: "APPROVED", settlementStatus: "PAID", totalRequestedHours: 3, totalCost: 1500, items: [{ code: "CSEN 701", name: "Computer Systems Architecture", requestedHours: 3, pricePerHour: 500, subtotal: 1500 }] } } };
  if (url.pathname === "/api/advising-students/me/scheduling-preferences") {
    if (request.method === "POST") preferences = { ...preferences, ...JSON.parse(request.postData), lastSubmittedAt: "2026-10-23T18:00:00Z", lastUpdatedAt: "2026-10-23T18:00:00Z" };
    return { body: preferences };
  }
  if (url.pathname === "/api/advising-students/me/wallet") return { body: { student: students[0], walletBalance: 2000, totals: { totalRefunds: 3500, totalPayments: 1500 }, transactions: [{ id: "wallet-ui", type: "PAYMENT_DEBIT", transactionDate: financialRecord.relevantDate, reference: financialRecord.transactionReference, description: "Extra-hours payment", amount: 1500, balanceAfterTransaction: 2000 }] } };
  if (url.pathname === "/api/advising-students/me/payment-history") return { body: { payments: [{ id: "payment-ui", date: financialRecord.relevantDate, reference: financialRecord.transactionReference, recordType: "CHARGE", amount: 1500, settlementOption: "WALLET", status: "PAID", relatedRequest: { id: financialRecord.requestId, academicTerm: term } }], deferredCharges: [] } };
  if (url.pathname === "/api/advising-students/me/extra-hours-requests") return { body: { requests: [] } };
  if (url.pathname === "/api/advising-students/me/extra-hours-requests/history") return { body: { requests: [{ requestId: "bbbbbbbbbbbbbbbbbbbbbbbb", academicTerm: term, submittedAt: financialRecord.relevantDate, requestStatus: "OPEN", requestStatusLabel: "Open", totalRequestedHours: 2, totalCost: 1600, decision: { status: "APPROVED", label: "Approved", actorRole: "ADVISOR", actor: "Dr. Salma Hassan", date: financialRecord.relevantDate, note: "Approved for this term." }, settlement: { status: "PAID", label: "Paid" }, requestedItems: [{ code: "CSEN 701", name: "Computer Systems Architecture", requestedHours: 2, subtotal: 1600 }], statusHistory: [{ type: "SUBMITTED", label: "Submitted to Coordinator", date: financialRecord.relevantDate }, { type: "PAYMENT_RECORD", label: "Payment confirmed", method: "GATEWAY", amount: 1600, date: financialRecord.relevantDate }], receiptType: "PAYMENT_RECEIPT" }] } };
  if (url.pathname === "/api/schedules/me/current") return { body: { status: "READY_FOR_STUDENT_REVIEW", type: "ADVISING", studentName: "Mariam Ahmed", studentGucId: "70-10001", registeredCreditHours: 9, courses: scheduledCourses, weeklyActivities, daysOff: ["Friday", "Saturday"] } };
  if (url.pathname.startsWith("/api/schedules/me/courses/")) return { body: { ...scheduledCourses[0], lectureHours: 2, tutorialHours: 2, labHours: 0 } };
  if (url.pathname === "/api/coordinator/students") return homeStudentsUnavailable ? { status: 503, body: { message: "Student overview temporarily unavailable." } } : { body: { students: (manyHomeStudents ? manyStudents : students).filter((student) => !url.searchParams.get("studentType") || student.studentType === url.searchParams.get("studentType")) } };
  if (url.pathname === "/api/advising-students") return rosterUnavailable ? { status: 503, body: { message: "Advisor list temporarily unavailable." } } : { body: { students: (manyHomeStudents ? manyStudents : students).filter((student) => student.studentType === "ADVISING").map(({ studentType: _type, ...student }) => student), total: 2, summary: { assignedToMe: 2, waitingOnStep: 1 }, academicTerm: term, filterOptions: { advisors: membershipFixtures ? [{ ...advisor, removed: advisorRemoved }, ...membershipAdvisors, { id: "removed-member", fullName: "Dr. Former Member", email: "former@guc.edu.eg", removed: true }] : [advisor], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] } } };
  if (unavailableFeatureFixtures && ["/api/coordinator/pending-work", "/api/coordinator/schedule-history", "/api/coordinator/graduation-plans", "/api/advising-students/", "/api/schedule-activities"].some(prefix => url.pathname.startsWith(prefix))) return { status: 503, body: { message: "Temporarily unavailable in this isolated UI check. Please try again." } };
  unexpected.push(request.method + " " + url.pathname);
  return { status: 404, body: { message: "No UI test fixture for this route." } };
}
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, method === "Page.captureScreenshot" ? 45000 : 12000);
    pending.set(id, { resolve, reject, timeout });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text + ": " + response.exceptionDetails.exception?.description);
  return response.result.value;
}
async function ready(selector) {
  for (let count = 0; count < 160; count++) {
    if (await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) { await sleep(120); return; }
    await sleep(120);
  }
  throw new Error("Not rendered: " + selector);
}
async function click(selector) {
  const point = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const rect = el.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; })()`);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
  await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  await sleep(120);
}
async function input(selector, value) {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const set = Object.getOwnPropertyDescriptor(el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(120);
}
async function viewport(width, height = 1000) {
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  // Responsive row fitting runs after layout. Check the painted viewport,
  // rather than the old row count immediately after the protocol response.
  await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
}
async function screenshot(name) {
  if (process.argv.includes("--no-screenshots")) return;
  if (process.argv.includes("--review-captures") && !["admin-compact-light", "coordinator-home-compact-light", "advisor-home-compact-light", "student-compact-light", "return-catalogue-light", "return-mobile", "templates-compact-light", "templates-compact-dark", "templates-compact-mobile", "membership-compact-light", "membership-compact-dark", "membership-compact-mobile", "coordinator-home-filled-light", "coordinator-home-filled-large", "extra-hours-collapsed-light", "extra-hours-expanded-light"].includes(name)) return;
  await sleep(150);
  const { data } = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  await writeFile(join(output, name + ".png"), Buffer.from(data, "base64"));
}
async function check(name, fn) { await fn(); passed++; console.log("PASS " + name); }
async function load(role, path, theme = "light", width = 1440, height = 1000) {
  selectedUser = role ? { id: "user-ui-test", fullName: role === "STUDENT" ? "Mariam Ahmed" : role === "ADVISOR" ? advisor.fullName : role === "COORDINATOR" ? "Omar Hassan" : "Dr. Ahmed Hassan", role, studentType: role === "STUDENT" ? profileType : undefined } : null;
  if (injectedScript) await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: injectedScript });
  const source = `localStorage.clear(); localStorage.setItem('guc-theme', ${JSON.stringify(theme)}); ${selectedUser ? `localStorage.setItem('gucUser', ${JSON.stringify(JSON.stringify(selectedUser))}); localStorage.setItem('gucToken','isolated-ui-fixture');` : ""}`;
  injectedScript = (await cdp("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
  await viewport(width, height);
  await cdp("Page.navigate", { url: origin + path });
  await ready(role ? ".workspace-frame" : ".portal-auth");
  await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: injectedScript });
  injectedScript = null;
}
try {
  let port;
  for (let count = 0; count < 100; count++) {
    try { port = Number((await readFile(join(profileDir, "DevToolsActivePort"), "utf8")).split("\n")[0]); if (port) break; } catch {}
    await sleep(100);
  }
  assert(port, "Edge did not start: " + launchErrors);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find((entry) => entry.type === "page");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const operation = pending.get(message.id);
      if (!operation) return;
      clearTimeout(operation.timeout); pending.delete(message.id);
      message.error ? operation.reject(new Error(message.error.message)) : operation.resolve(message.result);
    } else events.get(message.method)?.(message.params);
  };
  events.set("Runtime.exceptionThrown", (event) => errors.push(event.exceptionDetails.exception?.description || event.exceptionDetails.text));
  events.set("Log.entryAdded", ({ entry }) => { if (entry.level === "error") diagnostics.push(entry.text); });
  events.set("Network.loadingFailed", (event) => diagnostics.push(event.errorText));
  events.set("Fetch.requestPaused", async ({ requestId, request }) => {
    try {
      const reply = apiReply(request);
      await cdp("Fetch.fulfillRequest", { requestId, responseCode: reply.status || 200, responseHeaders: [
        { name: "Content-Type", value: "application/json" }, { name: "Access-Control-Allow-Origin", value: origin },
        { name: "Access-Control-Allow-Headers", value: "Authorization,Content-Type" }, { name: "Access-Control-Allow-Methods", value: "GET,POST,PATCH,DELETE,OPTIONS" },
      ], body: Buffer.from(typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body)).toString("base64") });
    } catch (error) { errors.push(error.message); }
  });
  await cdp("Page.enable"); await cdp("Runtime.enable"); await cdp("Log.enable"); await cdp("Network.enable");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Fetch.enable", { patterns: [{ urlPattern: "*://localhost:5000/*" }] });
  if (!process.argv.includes("--schedule-only")) {
  await load(null, "/login");
  await check("Login renders the custom Veyra identity beside labelled sign-in fields", async () => {
    await ready(".guc-brand svg.guc-symbol");
    assert(await evaluate("Boolean(document.querySelector('.guc-brand svg.guc-symbol'))"));
    assert.match(await evaluate("document.querySelector('.guc-brand').textContent"), /veyra/);
    assert.equal(await evaluate("document.querySelector('#email').autocomplete"), "username");
    assert.equal(await evaluate("document.querySelector('#password').type"), "password");
  });
  await screenshot("login-light");
  await check("Show/hide password is reversible without submitting", async () => {
    await input("#password", "SamplePassword123");
    await click(".portal-password button"); assert.equal(await evaluate("document.querySelector('#password').type"), "text");
    await click(".portal-password button"); assert.equal(await evaluate("document.querySelector('#password').type"), "password");
  });
  await check("Empty email prevents submission; failed login has persistent recovery feedback", async () => {
    assert.equal(await evaluate("document.querySelector('.portal-form').checkValidity()"), false);
    await input("#email", "sample@guc.edu.eg"); await click(".portal-submit");
    await ready('[role="alert"]');
    assert.match(await evaluate("document.querySelector('[role=alert]').textContent"), /incorrect/);
    assert.equal(await evaluate("document.querySelector('.portal-submit').disabled"), false);
  });
  await check("Theme changes persist and dark form remains usable", async () => {
    await click(".portal-theme"); assert.equal(await evaluate("document.documentElement.dataset.theme"), "dark");
    assert.equal(await evaluate("localStorage.getItem('guc-theme')"), "dark");
    await cdp("Page.reload"); await ready(".portal-auth");
    assert.equal(await evaluate("document.documentElement.dataset.theme"), "dark");
  });
  await screenshot("login-dark");
  await load(null, "/login", "light", 390, 844);
  await check("Mobile login fits without horizontal scrolling", async () => assert(await evaluate("document.documentElement.scrollWidth <= innerWidth")));
  await screenshot("login-mobile");
  await load(null, "/reset-password");
  await check("Direct reset entry includes email, one-time-code autocomplete and password confirmation", async () => {
    assert(await evaluate("Boolean(document.querySelector('#recovery-email'))"));
    await input("#recovery-email", "sample@guc.edu.eg"); await input("#otp", "123456"); await input("#new-password", "PasswordExample1"); await input("#confirm-password", "DifferentExample1"); await click(".portal-submit");
    await ready('[aria-invalid="true"]');
    assert.equal(await evaluate("document.activeElement.id"), "confirm-password");
    assert.equal(await evaluate("document.querySelector('#otp').autocomplete"), "one-time-code");
  });
  await screenshot("reset-light");
  await check("Password recovery is reversible and keeps entered email for the reset step", async () => {
    await click(".portal-resend"); await ready("#reset-email");
    await input("#reset-email", "sample@guc.edu.eg"); await click(".portal-submit"); await ready("#recovery-email");
    assert.equal(await evaluate("document.querySelector('#recovery-email').value"), "sample@guc.edu.eg");
  });
  await load("ADMINISTRATOR", "/home");
  await ready(".admin-overview-table tbody tr");
  await screenshot("admin-light");
  await click(".theme-switch"); await screenshot("admin-dark");
  await check("Admin overview restores real offering tables without a left sidebar or self-return", async () => {
    assert.equal(await evaluate("location.pathname"), "/home");
    const count = await evaluate("document.querySelector('.admin-overview-table tbody').rows.length");
    assert(count >= 3 && count <= 5, `Offering preview adapts to available height: ${count}`);
    assert.equal(await evaluate("document.querySelectorAll('.workspace-sidebar').length"), 0);
    assert.equal(await evaluate("document.querySelectorAll('.page-back-button').length"), 0);
  });
  await check("Administrator overview fits a 1366 by 768 desktop with Quick access first", async () => {
    await viewport(1366,768);
    assert.equal(await evaluate("document.querySelector('.admin-overview-support').firstElementChild.classList.contains('admin-overview-quick-access')"), true);
    const layout = await evaluate("({ height: document.documentElement.scrollHeight, viewport: innerHeight, quick: document.querySelector('.admin-overview-quick-access').getBoundingClientRect().bottom })");
    assert(layout.height <= layout.viewport + 1, JSON.stringify(layout));
    assert(layout.quick < layout.viewport);
    await screenshot("admin-compact-dark");
    await click(".theme-switch"); await screenshot("admin-compact-light");
    await viewport(1440,1000);
  });
  await check("Workspace flyout supports hover, compact grouping, click pin and outside dismissal", async () => {
    const point = await evaluate("(() => { const r=document.querySelector('.workspace-launcher > button').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()");
    await cdp("Input.dispatchMouseEvent", {type:"mouseMoved", ...point}); await sleep(230);
    assert.equal(await evaluate("document.querySelector('.workspace-launcher > button').getAttribute('aria-expanded')"), "true");
    assert.equal(await evaluate("document.querySelectorAll('.workspace-launcher-group').length"), 2);
    assert(await evaluate("(() => { const r=document.querySelector('.workspace-launcher .header-popover-panel').getBoundingClientRect(); return r.width <= 740 && r.height < 500 && r.left >= 0 && r.right <= innerWidth; })()"));
    await click(".workspace-launcher > button");
    await cdp("Input.dispatchMouseEvent", {type:"mouseMoved", x:1100,y:700}); await sleep(250);
    assert.equal(await evaluate("document.querySelector('.workspace-launcher > button').getAttribute('aria-expanded')"), "true");
    await click(".admin-overview-welcome h1");
    assert.equal(await evaluate("document.querySelector('.workspace-launcher > button').getAttribute('aria-expanded')"), "false");
  });
  await check("Profile preview opens on hover and dismisses with Escape and focus return", async () => {
    const point = await evaluate("(() => { const r = document.querySelector('.profile-popover > button').getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 }; })()");
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point }); await sleep(250); await ready(".profile-preview");
    assert(await evaluate("Boolean(document.querySelector('.profile-popover a[href=\"/my/profile\"]'))"));
    await screenshot("profile-preview-dark");
    await evaluate("document.querySelector('.profile-popover > button').focus()");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(120);
    assert.equal(await evaluate("document.querySelectorAll('.profile-preview').length"), 0);
    assert(await evaluate("document.activeElement.matches('.profile-popover > button')"));
  });
  await check("Desktop workspace launcher groups every administrator destination without a tab row", async () => {
    await click(".workspace-launcher > button");
    assert.equal(await evaluate("document.querySelector('.workspace-launcher .header-popover-panel').hidden"), false);
    assert.equal(await evaluate("document.querySelectorAll('.workspace-launcher nav a').length"), 11);
    await screenshot("workspace-menu-desktop"); await click(".workspace-launcher > button");
  });
  await check("Notification preview shows response content and opens by click", async () => {
    await click(".notification-popover > button"); await ready(".notification-preview-list");
    assert.match(await evaluate("document.querySelector('.notification-preview-list').textContent"), /Schedule ready/);
    await screenshot("notifications-preview-dark");
    await click(".notification-popover > button");
    assert.equal(await evaluate("document.querySelectorAll('.notification-preview-list').length"), 0);
  });
  await check("Administrator draft shortcut opens the existing offering list filtered to drafts", async () => {
    await load("ADMINISTRATOR", "/home"); await ready(".admin-draft-shortcut a");
    await click(".admin-draft-shortcut a"); await ready(".offerings-table tbody tr");
    assert.equal(await evaluate("document.querySelector('select[name=publicationStatus]').value"), "DRAFT");
    assert.equal(await evaluate("document.querySelectorAll('.offerings-table tbody tr').length"), 2);
    assert.equal(await evaluate("document.querySelector('#offering-preview').hidden"), true);
  });
  await load("ADMINISTRATOR", "/admin/course-offerings");
  await ready(".offerings-table");
  await screenshot("offerings-light");
  await check("Offering results use the full width until Details is requested", async () => {
    const geometry = await evaluate("(() => { const workbench=document.querySelector('.offering-workbench').getBoundingClientRect(); const results=document.querySelector('.offering-results-surface').getBoundingClientRect(); return {width:workbench.width,results:results.width,hidden:document.querySelector('#offering-preview').hidden}; })()");
    assert(geometry.hidden, JSON.stringify(geometry));
    assert(Math.abs(geometry.width - geometry.results) < 2, JSON.stringify(geometry));
    assert.equal(await evaluate("document.querySelectorAll('.offering-preview-empty').length"), 0);
  });
  await check("Offering search reduces results and exposes a recoverable empty state", async () => {
    await input('input[type="search"]', "Software");
    assert.equal(await evaluate("document.querySelectorAll('.offerings-table tbody tr').length"), 1);
    await input('input[type="search"]', "unmatched-fixture");
    await ready(".table-empty-state"); assert.match(await evaluate("document.querySelector('.table-empty-state').textContent"), /No matching/);
    await input('input[type="search"]', "");
  });
  await check("Filters open, apply status, close with Escape and restore trigger focus", async () => {
    await click(".filter-trigger"); assert.equal(await evaluate("document.querySelector('.filter-panel').open"), true);
    await input('select[name="publicationStatus"]', "PUBLISHED"); await sleep(200);
    assert.equal(await evaluate("document.querySelectorAll('.offerings-table tbody tr').length"), 3);
    await evaluate("document.querySelector('.filter-popover select').focus()");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    assert.equal(await evaluate("document.querySelector('.filter-panel').open"), false);
    assert(await evaluate("document.activeElement.classList.contains('filter-trigger')"));
  });
  await check("Offering Details previews the selected course without losing search and Escape restores focus", async () => {
    await input("#offering-search", "Software"); await ready(".offering-preview-button");
    await click(".offering-preview-button"); await ready("#offering-preview-title");
    assert.equal(await evaluate("document.querySelector('#offering-preview').hidden"), false);
    assert.match(await evaluate("document.querySelector('.offering-preview-name').textContent"), /Software Engineering/);
    assert.equal(await evaluate("document.querySelector('#offering-search').value"), "Software");
    await screenshot("offering-search-preview-light");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(120);
    assert(await evaluate("document.activeElement.classList.contains('offering-preview-button')"));
    assert.equal(await evaluate("document.querySelector('#offering-preview').hidden"), true);
    await click(".offering-search-input > button");
    assert.equal(await evaluate("document.querySelector('#offering-search').value"), "");
  });
  await click(".filter-trigger"); await screenshot("offerings-filters-light");
  await click(".filter-popover-heading button");
  await check("Filter reset recovers all records; mobile filter panel stays inside the viewport", async () => {
    await sleep(200); assert.equal(await evaluate("document.querySelectorAll('.offerings-table tbody tr').length"), 5);
    await viewport(390, 844);
    assert(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    assert(await evaluate("document.querySelector('.filter-popover').getBoundingClientRect().right <= innerWidth"));
  });
  await screenshot("offerings-filters-mobile");
  await check("Offering preview opens on demand on mobile and closing restores the full-width list", async () => {
    await click(".filter-popover-footer button");
    await input("#offering-search", "Software"); await click(".offering-preview-button"); await ready("#offering-preview-title");
    assert.equal(await evaluate("document.querySelector('#offering-preview').hidden"), false);
    assert(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    await click(".theme-switch");
    assert.equal(await evaluate("document.documentElement.dataset.theme"), "dark");
    await click('.offering-preview-top button');
    assert.equal(await evaluate("document.querySelector('#offering-preview').hidden"), true);
    assert.equal(await evaluate("document.querySelector('#offering-search').value"), "Software");
    assert(await evaluate("document.activeElement.classList.contains('offering-preview-button')"));
  });
  await load("COORDINATOR", "/coordinator/students"); await ready(".coordinator-table tbody tr");
  await screenshot("coordinator-students-light");
  await check("Coordinator sees both student types under one navigation destination", async () => {
    assert.equal(await evaluate("document.querySelectorAll('nav a[href=\"/coordinator/students\"]').length"), 1);
    assert.equal(await evaluate("document.querySelectorAll('nav a[href=\"/advising/students\"]').length"), 0);
    assert.match(await evaluate("document.querySelector('.coordinator-table').textContent"), /Advising/);
    assert.match(await evaluate("document.querySelector('.coordinator-table').textContent"), /Normal/);
  });
  await load("COORDINATOR", "/home"); await ready(".staff-home-table tbody tr"); assert.equal(await evaluate("location.pathname"), "/home"); await screenshot("coordinator-home-light");
  await check("Coordinator home uses the admin welcome and relevant daily shortcuts", async () => {
    assert.match(await evaluate("document.querySelector('.workspace-welcome h1').textContent"), /coordination workspace/);
    assert.equal(await evaluate("document.querySelectorAll('.role-workspace-quick-access a').length"), 5);
    assert(await evaluate("Boolean(document.querySelector('.role-workspace-quick-access a[href=\"/coordinator/advisors\"]'))"));
    await viewport(1366,768);
    assert(await evaluate("document.documentElement.scrollHeight <= innerHeight + 1"));
    await screenshot("coordinator-home-compact-light");
    await click(".theme-switch"); await screenshot("coordinator-home-dark"); await click(".theme-switch");
  });
  await load("ADVISOR", "/home"); await ready(".staff-home-table tbody tr");
  await screenshot("advisor-students-light");
  await check("Advisor directory shows advising fixture students and no normal-student navigation", async () => {
    assert.equal(await evaluate("document.querySelectorAll('.staff-home-table tbody tr').length"), 2);
    assert.equal(await evaluate("location.pathname"), "/home");
    assert.equal(await evaluate("document.querySelector('.staff-home-table tbody a').getAttribute('href')"), "/advising/students/70-10001");
    assert.equal(await evaluate("document.querySelectorAll('nav a[href=\"/coordinator/students\"]').length"), 0);
  });
  await check("Advisor home shares the welcome style with advising-only shortcuts", async () => {
    assert.match(await evaluate("document.querySelector('.workspace-welcome h1').textContent"), /advising workspace/);
    assert.equal(await evaluate("document.querySelectorAll('.role-workspace-quick-access a').length"), 3);
    await viewport(1366,768);
    assert(await evaluate("document.documentElement.scrollHeight <= innerHeight + 1"));
    await screenshot("advisor-home-compact-light");
    await click(".role-home-overview .admin-overview-section-link"); await ready(".advising-table tbody tr");
    assert.equal(await evaluate("document.querySelector('.page-back-button').textContent.trim()"), "←Home");
    await click(".page-back-button"); await ready(".staff-home-table tbody tr");
    await click(".theme-switch"); await screenshot("advisor-home-dark"); await viewport(390,844);
    assert(await evaluate("document.documentElement.scrollWidth <= innerWidth")); await screenshot("advisor-home-mobile");
  });
  await load("STUDENT", "/home"); await ready(".student-workflow");
  await screenshot("student-light");
  await click(".theme-switch"); await screenshot("student-dark");
  await check("Student guidance has one current step and role-specific tasks", async () => {
    assert.equal(await evaluate("document.querySelectorAll('[aria-current=step]').length"), 1);
    assert(await evaluate("Boolean(document.querySelector('a[href=\"/my/academic-history\"]'))"));
  });
  await check("Student everyday overview fits desktop without losing any destinations", async () => {
    await viewport(1366,768);
    const layout = await evaluate("({height:document.documentElement.scrollHeight, viewport:innerHeight})");
    assert(layout.height <= layout.viewport + 1, JSON.stringify(layout));
    assert.equal(await evaluate("document.querySelectorAll('.student-home-workspace .role-task-link').length"), 9);
    await screenshot("student-compact-dark");
    await click(".theme-switch"); await screenshot("student-compact-light");
  });
  await viewport(390, 844); await screenshot("student-mobile");
  await check("Mobile account preview stays inside the viewport and opens on tap", async () => {
    await click(".profile-popover > button"); await ready(".profile-preview");
    assert(await evaluate("(() => { const r=document.querySelector('.profile-popover .header-popover-panel').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()"));
    await screenshot("profile-preview-mobile"); await click(".profile-popover > button");
  });
  await check("Mobile workspace launcher exposes all pages and restores focus on Escape", async () => {
    assert(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    await click(".workspace-launcher > button");
    assert(await evaluate("Boolean(document.querySelector('.workspace-launcher a[href=\"/my/academic-history\"]'))"));
    assert(await evaluate("document.querySelector('.workspace-launcher .header-popover-panel').getBoundingClientRect().right <= innerWidth"));
    await screenshot("workspace-menu-mobile");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(120);
    assert.equal(await evaluate("document.querySelector('.workspace-launcher .header-popover-panel').hidden"), true);
    assert(await evaluate("document.activeElement.matches('.workspace-launcher > button')"));
  });
  }
  await load("STUDENT", "/my/schedule"); await ready(".activity-slot");
  await check("Desktop schedule keeps all seven days on one row", async () => {
    assert.equal(await evaluate("new Set([...document.querySelectorAll('.calendar-day')].map(el => Math.round(el.getBoundingClientRect().top))).size"), 1);
    assert(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
  });
  await screenshot("schedule-light");
  await check("Schedule slots show details on keyboard focus and dismiss previews with Escape", async () => {
    await evaluate("document.querySelector('.schedule-activity > button').focus()");
    await ready('[role="tooltip"]');
    assert.match(await evaluate("document.querySelector('[role=tooltip]').textContent"), /Computer Systems Architecture/);
    assert(await evaluate("(() => { const r = document.querySelector('[role=tooltip]').getBoundingClientRect(); return r.left >= 15 && r.right <= innerWidth - 15 && r.top >= 15 && r.bottom <= innerHeight - 15; })()"));
    await screenshot("schedule-preview-light");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    assert.equal(await evaluate("document.querySelectorAll('[role=tooltip]').length"), 0);
  });
  await check("Selecting a schedule slot opens course details and Close returns focus", async () => {
    await click(".activity-slot"); await ready('[role="dialog"]');
    await ready(".modal-section"); await screenshot("course-details-light");
    assert(await evaluate("Math.abs(document.querySelector('.schedule-course-body').clientWidth - document.querySelector('.schedule-course-dialog').clientWidth) < 3"));
    await click(".modal-close");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 0);
    assert(await evaluate("document.activeElement.classList.contains('activity-slot')"));
  });
  await click(".theme-switch"); await evaluate("window.scrollTo(0,0)"); await screenshot("schedule-dark");
  await click(".activity-slot"); await ready(".modal-section"); await screenshot("course-details-dark"); await click(".modal-close");
  await viewport(390, 844); await evaluate("window.scrollTo(0,0)"); await screenshot("schedule-mobile");
  await check("Mobile schedule and course dialog fit the viewport", async () => {
    assert(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    await click(".activity-slot"); await ready(".modal-section");
    assert(await evaluate("(() => { const r = document.querySelector('.schedule-course-dialog').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()"));
    await screenshot("course-details-mobile"); await click(".modal-close");
  });
  if (!process.argv.includes("--schedule-only")) {
    await load("ADMINISTRATOR", "/courses", "dark"); await ready(".import-course-header-btn");
    await check("Catalogue search clears without losing keyboard focus", async () => {
      await input("#catalogue-search", "unmatched-fixture");
      await click(".catalogue-search-clear");
      assert.equal(await evaluate("document.querySelector('#catalogue-search').value"), "");
      assert.equal(await evaluate("document.activeElement.id"), "catalogue-search");
      assert(await evaluate("[...document.querySelectorAll('.catalogue-row-actions > button')].every(el => el.getBoundingClientRect().width >= 40 && el.getBoundingClientRect().width < 100)"));
      assert.equal(await evaluate("getComputedStyle(document.querySelector('#catalogue-search')).boxShadow"), "none");
      await screenshot("catalogue-dark");
    });
    await check("CSV help is readable in dark mode and clipboard feedback reflects success or failure", async () => {
      await click(".import-course-header-btn"); await ready(".import-modal");
      await click(".import-modal .modal-footer button:last-child"); await ready('.import-modal .feedback-error[role="alert"]');
      assert.match(await evaluate("document.querySelector('.import-modal .feedback-error').textContent"), /Choose a CSV/);
      assert(await evaluate("document.activeElement.classList.contains('import-file-input')"));
      await click(".import-help > summary");
      await evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } })");
      await click(".import-sample-btn"); await ready(".import-copy-feedback[role=status]");
      await screenshot("import-dark");
      await evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Denied by isolated fixture'); } } })");
      await click(".import-sample-btn"); await ready(".import-copy-feedback[role=alert]");
      await click(".import-modal .modal-close-btn");
      assert(await evaluate("document.activeElement.classList.contains('import-course-header-btn')"));
    });
    await load("ADMINISTRATOR", "/admin/course-offerings"); await ready(".page-heading-actions > .secondary-button");
    await check("Duplicate results distinguish copied, conflicted and skipped offerings", async () => {
      await click(".page-heading-actions > .secondary-button"); await ready("#sourceTermId");
      await input("#sourceTermId", oldTerm._id); await input("#targetTermId", term._id);
      await click(".duplicate-submit-button[type=submit]"); await ready(".duplicate-result-row.is-skipped");
      assert.match(await evaluate("document.querySelector('.duplicate-result-row.is-skipped').textContent"), /CSEN 601/);
      assert.equal(await evaluate("document.querySelectorAll('.duplicate-result-row').length"), 3);
      await screenshot("duplicate-results-light");
    });
    await load("COORDINATOR", "/financial-records"); await ready(".financial-table-scroll tbody tr");
    await check("Financial records use six essential columns and validate filter dates without losing focus", async () => {
      assert.equal(await evaluate("document.querySelectorAll('.financial-table-scroll thead th').length"), 6);
      await click(".filter-trigger"); await input("#financial-date-from", "2026-10-20"); await input("#financial-date-to", "2026-10-01");
      await click(".filter-popover-footer button"); await ready("#financial-date-error");
      assert.equal(await evaluate("document.activeElement.id"), "financial-date-to");
      assert(await evaluate("document.querySelector('.filter-panel').open"));
      await input("#financial-date-to", "2026-10-23"); await click(".filter-popover-footer button");
      await ready(".financial-table-scroll tbody tr");
      assert.equal(await evaluate("new URLSearchParams(location.search).get('dateFrom')"), "2026-10-20");
      assert(await evaluate("document.activeElement.classList.contains('filter-trigger')"));
      await screenshot("financial-light");
    });
    await check("Financial details retain request information and a reversible return to filtered results", async () => {
      await click(".financial-table-scroll tbody a"); await ready(".financial-details-grid");
      assert.match(await evaluate("document.body.innerText"), new RegExp(financialRecord.requestId));
      await screenshot("financial-details-light");
      await click(".page-back-button"); await ready(".financial-table-scroll tbody tr");
      assert.equal(await evaluate("document.querySelector('#financial-date-from').value"), "2026-10-20");
    });
    await viewport(390,844); await screenshot("financial-mobile");
    await check("Mobile financial table scroll stays within its page", async () => assert(await evaluate("document.documentElement.scrollWidth <= innerWidth")));
    await load("STUDENT", "/my/scheduling-preferences", "dark"); await ready(".pref-card-row");
    await check("Students can reorder preferences with labelled controls", async () => {
      assert.equal(await evaluate("document.querySelectorAll('.pref-card-row').length"), 3);
      await click("button[aria-label='Move preference 2 up']");
      assert.equal(await evaluate("document.querySelector('#pref-type-0').value"), "PREFERRED_TIME_RANGE");
      await screenshot("preferences-dark");
    });
    await click(".theme-switch"); await evaluate("window.scrollTo(0,0)"); await screenshot("preferences-light");
    await load("STUDENT", "/my/profile"); await ready("#profile-account-heading");
    await check("Profile displays account data and return navigation", async () => {
      assert.match(await evaluate("document.querySelector('.profile-grid').textContent"), /Mariam Ahmed/);
      assert(await evaluate("Boolean(document.querySelector('.page-back-button'))"));
      await screenshot("profile-light");
    });
    await load("STUDENT", "/my/wallet"); await ready(".wallet-page tbody tr"); await screenshot("wallet-light");
    await load("STUDENT", "/my/payment-history"); await ready("#history-panel tbody tr");
    await check("Payment history tabs work by keyboard and show an honest empty state", async () => {
      await evaluate("document.querySelector('#tab-payments').focus()");
      await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
      await sleep(120);
      assert.equal(await evaluate("document.activeElement.id"), "tab-deferredCharges");
      assert.match(await evaluate("document.querySelector('#history-panel').textContent"), /No deferred charges/);
      await click("#tab-payments"); await screenshot("payments-light");
    });
  }
  if (!process.argv.includes("--schedule-only")) {
    for (const [role, path, shot] of [["ADMINISTRATOR", "/courses", "catalogue"], ["ADMINISTRATOR", "/admin/terms", "terms"], ["COORDINATOR", "/coordinator/graduation-plans", "graduation"]]) await check(`Shared Home cutout uses a full-width heading without an empty side column: ${path}`, async () => {
      await load(role, path); await ready(".page-return-row");
      const alignment = await evaluate("(() => { const frame=document.querySelector('.page-heading-frame').getBoundingClientRect(); const heading=document.querySelector('.page-heading-frame h1').getBoundingClientRect(); return {offset:heading.left-frame.left}; })()");
      assert(Math.abs(alignment.offset - 24) < 2, JSON.stringify(alignment));
      assert.equal(await evaluate("document.querySelector('.page-back-button').getAttribute('href')"), "/home");
      await screenshot("return-" + shot + "-light");
      if (shot === "graduation") { await viewport(390,844); assert(await evaluate("document.documentElement.scrollWidth <= innerWidth")); await screenshot("return-mobile"); }
    });
    await check("Normal-student Home fits desktop and offers processed-schedule actions only", async () => {
      profileType = "NORMAL"; profileStatus = "PROCESSED";
      await load("STUDENT", "/home", "light", 1366,768); await ready(".student-home-normal-focus");
      assert.equal(await evaluate("document.querySelectorAll('.student-home-workspace .student-step-list').length"), 0);
      assert(await evaluate("document.documentElement.scrollHeight <= innerHeight + 1"));
      assert.equal(await evaluate("document.querySelectorAll('.student-home-workspace .role-task-link').length"), 3);
      assert(await evaluate("Boolean(document.querySelector('.student-home-workspace a[href=\"/schedule/swap-groups\"]'))"));
      profileType = "ADVISING"; profileStatus = "READY_FOR_STUDENT_REVIEW";
    });
    await check("Staff Home shows a recoverable load error and retries without leaving Home", async () => {
      homeStudentsUnavailable = true;
      await load("COORDINATOR", "/home"); await ready('.role-home-overview [role="alert"]');
      assert.match(await evaluate("document.querySelector('.role-home-overview [role=alert]').textContent"), /temporarily unavailable/);
      homeStudentsUnavailable = false; await click(".role-home-overview .admin-overview-state button"); await ready(".staff-home-table tbody tr");
      assert.equal(await evaluate("location.pathname"), "/home");
    });
    await check("Hover downloads the next page code without changing styles or fetching records", async () => {
      await load("COORDINATOR", "/home"); await ready(".staff-home-table tbody tr"); await sleep(200);
      const cssBefore = await evaluate("JSON.stringify([...document.querySelectorAll('link[rel=stylesheet]')].map(link=>link.href).sort())");
      const before = apiRequests.length;
      const point = await evaluate("(() => { const rect=document.querySelector('.role-workspace-quick-access a[href=\"/coordinator/advisors\"]').getBoundingClientRect(); return {x:rect.x+rect.width/2,y:rect.y+rect.height/2}; })()");
      await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
      await ready('link[rel="modulepreload"][href*="AdvisorMembershipPage"]');
      for (let count=0; count<60 && !await evaluate("performance.getEntriesByType('resource').some(entry=>entry.name.includes('AdvisorMembershipPage') && entry.responseEnd>0)"); count++) await sleep(50);
      assert(await evaluate("performance.getEntriesByType('resource').some(entry=>entry.name.includes('AdvisorMembershipPage') && entry.responseEnd>0)"));
      assert.equal(await evaluate("location.pathname"), "/home"); assert.equal(apiRequests.length, before);
      assert.equal(await evaluate("JSON.stringify([...document.querySelectorAll('link[rel=stylesheet]')].map(link=>link.href).sort())"), cssBefore);
      assert.equal(await evaluate("document.querySelectorAll('.advisor-lookup-form').length"), 0);
      await click('.role-workspace-quick-access a[href="/coordinator/advisors"]'); await ready(".advisor-lookup-form");
      assert.equal(await evaluate("location.pathname"), "/coordinator/advisors");
    });
    for (const role of ["COORDINATOR", "ADVISOR"]) await check(`${role} Home fills available desktop space and adapts after resize`, async () => {
      manyHomeStudents = true;
      await load(role, "/home", "light", 1366, 768); await ready(".staff-home-table tbody tr"); await sleep(300);
      const measure = () => evaluate("(() => { const table=document.querySelector('.staff-home-table'); return { count:table.tBodies[0].rows.length, height:document.documentElement.scrollHeight, viewport:innerHeight, gap:document.querySelector('.workspace-footer').getBoundingClientRect().top-table.getBoundingClientRect().bottom, caption:document.querySelector('.admin-overview-counts').textContent }; })()");
      const compact = await measure();
      assert(compact.count >= 3, JSON.stringify(compact)); assert(compact.height <= compact.viewport + 1, JSON.stringify(compact));
      assert(compact.gap < 110, JSON.stringify(compact)); assert.match(compact.caption, new RegExp(`Showing ${compact.count} of 18`));
      if (role === "COORDINATOR") await screenshot("coordinator-home-filled-light");
      await viewport(1920,1080); await sleep(350); const large = await measure();
      assert(large.count > compact.count, JSON.stringify({ compact, large })); assert(large.height <= large.viewport + 1, JSON.stringify(large)); assert(large.gap < 110, JSON.stringify(large));
      if (role === "COORDINATOR") await screenshot("coordinator-home-filled-large");
      await viewport(1366,768); await sleep(350); assert.equal((await measure()).count, compact.count);
      manyHomeStudents = false;
    });
    await check("Template filters share the results toolbar and preserve all query controls", async () => {
      await load("COORDINATOR", "/coordinator/standard-schedules", "light", 1366,768); await ready(".standard-template-list tbody tr");
      const geometry = await evaluate("(() => { const frame=document.querySelector('.page-heading-frame').getBoundingClientRect(); return { height:frame.height, tableTop:document.querySelector('.standard-template-list thead').getBoundingClientRect().top, emptyBars:document.querySelectorAll('.directory-toolbar').length, inside:!!document.querySelector('.standard-template-toolbar .filter-trigger') }; })()");
      assert(geometry.inside); assert.equal(geometry.emptyBars, 0); assert(geometry.height < 150, JSON.stringify(geometry)); assert(geometry.tableTop < 370, JSON.stringify(geometry));
      assert.equal(await evaluate("document.querySelectorAll('.standard-template-list tbody tr').length"), 10);
      await screenshot("templates-compact-light");
      await click(".filter-trigger"); await ready(`select[name=academicTerm] option[value="${oldTerm._id}"]`);
      await input('select[name="academicTerm"]', oldTerm._id); await input('select[name="major"]', "CS"); await input('select[name="semester"]', "7"); await input('select[name="publicationStatus"]', "PUBLISHED"); await click(".filter-popover-footer button");
      assert(filterRequests.some(url => url.pathname === "/api/standard-schedules" && url.searchParams.get("academicTerm") === oldTerm._id && url.searchParams.get("major") === "CS" && url.searchParams.get("semester") === "7" && url.searchParams.get("publicationStatus") === "PUBLISHED"));
      await click(".request-row-details summary"); assert.match(await evaluate("document.querySelector('.request-row-details[open]').textContent"), /CSEN 701/);
      assert.equal(await evaluate("document.querySelector('.standard-template-list a[href$=\"/edit\"]').getAttribute('href')"), "/coordinator/standard-schedules/template-ui-0/edit");
      await click(".request-row-details summary"); await click(".theme-switch"); await screenshot("templates-compact-dark");
      await viewport(390,844); assert(await evaluate("document.documentElement.scrollWidth <= innerWidth")); await click(".filter-trigger");
      assert(await evaluate("document.querySelector('.filter-popover').getBoundingClientRect().right <= innerWidth")); await screenshot("templates-compact-mobile");
    });
    await check("Coordinator membership has its own workspace and preserves lookup/add/remove feedback", async () => {
      membershipFixtures = true;
      await load("COORDINATOR", "/coordinator/students"); await ready(".coordinator-table tbody tr");
      assert.equal(await evaluate("document.querySelectorAll('.directory-membership').length"), 0);
      await click(".workspace-launcher > button"); await click('a[href="/coordinator/advisors"]'); await ready(".advisor-lookup-form");
      await ready(".membership-table tbody tr");
      assert.equal(await evaluate("document.querySelector('.page-back-button').getAttribute('href')"), "/home");
      assert.equal(await evaluate("document.querySelectorAll('.membership-table tbody tr').length"), 6);
      assert(await evaluate("document.querySelector('.advisor-lookup-form input').getBoundingClientRect().width < 600"));
      assert(await evaluate("document.querySelector('.page-heading-frame').getBoundingClientRect().height < 115"));
      await click(".membership-roster-footer button:last-child"); assert.equal(await evaluate("document.querySelectorAll('.membership-table tbody tr').length"), 1);
      await input('.membership-search input', "Salma"); assert.equal(await evaluate("document.querySelectorAll('.membership-table tbody tr').length"), 1);
      assert.equal(await evaluate("document.querySelector('.membership-table tbody td:nth-child(3)').textContent.trim()"), "2");
      await click(".membership-table .text-link"); await ready(".advisor-preview");
      assert.match(await evaluate("document.querySelector('.advisor-preview').textContent"), /Active member/);
      await screenshot("membership-compact-light");
      await click(".theme-switch"); await screenshot("membership-compact-dark"); await click(".theme-switch");
      await viewport(390,844); assert(await evaluate("document.documentElement.scrollWidth <= innerWidth")); await screenshot("membership-compact-mobile"); await viewport(1366,768);
      await input('.advisor-lookup-form input[type="email"]', "missing@guc.edu.eg"); await click(".advisor-lookup-form button"); await ready('.feedback-error[role="alert"]');
      assert.match(await evaluate("document.querySelector('.feedback-error').textContent"), /not found/);
      await input('.advisor-lookup-form input[type="email"]', "salma@guc.edu.eg"); await click(".advisor-lookup-form button"); await ready(".advisor-preview");
      await click(".advisor-preview button:first-of-type"); await ready('.feedback-success[role="status"]');
      assert.equal(membershipActions.at(-1).method, "POST"); assert.equal(membershipActions.at(-1).body.email, "salma@guc.edu.eg");
      await click(".advisor-preview button:last-of-type"); await sleep(200);
      assert.equal(membershipActions.at(-1).method, "DELETE"); assert.equal(await evaluate("document.querySelectorAll('.advisor-preview').length"), 0);
      await click(".filter-trigger"); await input(".filter-popover select", "REMOVED"); await click(".filter-popover-footer button"); await ready(".membership-table tbody tr");
      assert.match(await evaluate("document.querySelector('.membership-table tbody').textContent"), /Salma/);
      assert.match(await evaluate("document.querySelector('.membership-scope-note').textContent"), /only while/);
      await input('.membership-search input', "no matching advisor"); assert.match(await evaluate("document.querySelector('.membership-state').textContent"), /No advisors match/);
      await click(".page-back-button"); await ready(".role-home-overview"); assert.equal(await evaluate("location.pathname"), "/home");
      membershipFixtures = false;
      await screenshot("advisor-membership-light");
    });
    await check("Membership roster failure leaves lookup usable and can retry", async () => {
      rosterUnavailable = true;
      await load("COORDINATOR", "/coordinator/advisors"); await ready('.membership-state[role="alert"]');
      assert(await evaluate("!document.querySelector('.advisor-lookup-form input').disabled"));
      rosterUnavailable = false; await click(".membership-state button"); await ready(".membership-table tbody tr");
    });
    await check("Extra-hours history starts compact and expands and collapses without navigation", async () => {
      await load("STUDENT", "/my/extra-hours-requests"); await ready(".extra-hours-history-card");
      assert.equal(await evaluate("document.querySelector('.extra-hours-history-card').open"), false);
      assert(await evaluate("document.querySelector('.extra-hours-history-detail').getBoundingClientRect().height === 0"));
      assert.match(await evaluate("document.querySelector('.extra-hours-history-card summary').textContent"), /1,600/); await screenshot("extra-hours-collapsed-light");
      await click(".extra-hours-history-card summary"); assert.equal(await evaluate("document.querySelector('.extra-hours-history-card').open"), true);
      assert(await evaluate("document.querySelector('.extra-hours-history-detail').getBoundingClientRect().height > 0"));
      assert.match(await evaluate("document.querySelector('.extra-hours-history-timeline').textContent"), /Payment confirmed/);
      assert.equal(await evaluate("document.querySelector('.extra-hours-history-actions a').getAttribute('href')"), "/my/extra-hours-requests/bbbbbbbbbbbbbbbbbbbbbbbb/receipt");
      await screenshot("extra-hours-expanded-light");
      // The audited history suite separately exercises native Enter/Space and
      // touch. Use a pointer here rather than an incomplete CDP key sequence.
      await click(".extra-hours-history-card summary");
      assert.equal(await evaluate("document.querySelector('.extra-hours-history-card').open"), false);
    });
    for (const role of ["ADMINISTRATOR", "ADVISOR", "STUDENT"]) await check(`Advisor membership route excludes ${role}`, async () => {
      await load(role, "/coordinator/advisors"); await sleep(300);
      assert.notEqual(await evaluate("location.pathname"), "/coordinator/advisors");
      assert.equal(await evaluate("document.querySelectorAll('.advisor-lookup-form').length"), 0);
    });
    await check("Processing history uses the Students filter pattern and retains date-error focus", async () => {
      await load("COORDINATOR", "/schedule-history"); await ready(".history-filter-toolbar");
      await click(".filter-trigger"); await input('input[name="occurredFrom"]', "2026-11-10"); await input('input[name="occurredTo"]', "2026-11-01");
      await click(".filter-popover-footer button");
      assert.equal(await evaluate("document.activeElement.name"), "occurredTo"); assert(await evaluate("document.querySelector('.filter-panel').open"));
      await input('input[name="occurredTo"]', "2026-11-20"); await input('select[name="action"]', "PROCESSED"); await click(".filter-popover-footer button");
      assert.equal(await evaluate("document.querySelector('.filter-panel').open"), false);
      assert(filterRequests.some(url => url.pathname.endsWith("/schedule-history") && url.searchParams.get("occurredTo") === "2026-11-20" && url.searchParams.get("action") === "PROCESSED"));
      await screenshot("processing-history-filters-light");
    });
    await check("Audit-log filters preserve search and all existing query parameter names", async () => {
      await load("ADMINISTRATOR", "/admin/schedule-history"); await ready("#activity-search");
      await input("#activity-search", "61-10001"); await click('.directory-search button[type="submit"]');
      await click(".filter-trigger"); await input(".filter-popover select", "REOPENED"); await input("#filter-from", "2026-11-01"); await click(".filter-popover-footer button");
      assert.equal(await evaluate("new URLSearchParams(location.search).get('search')"), "61-10001");
      assert.equal(await evaluate("new URLSearchParams(location.search).get('action')"), "REOPENED");
      assert.equal(await evaluate("new URLSearchParams(location.search).get('from')"), "2026-11-01");
      await click(".filter-trigger"); await screenshot("audit-log-filters-light"); await click(".filter-popover-heading button");
      assert.equal(await evaluate("new URLSearchParams(location.search).get('action')"), null);
      assert.equal(await evaluate("new URLSearchParams(location.search).get('search')"), "61-10001");
    });
    await check("Graduation-plan review uses the shared Filters disclosure", async () => {
      await load("COORDINATOR", "/coordinator/graduation-plans"); await ready(".filter-trigger");
      await click(".filter-trigger"); await input('select[name="status"]', "SUBMITTED"); await input('input[name="submittedFrom"]', "2026-11-01"); await sleep(300);
      assert(filterRequests.some(url => url.pathname.endsWith("/graduation-plans") && url.searchParams.get("status") === "SUBMITTED" && url.searchParams.get("submittedFrom") === "2026-11-01"));
      await screenshot("graduation-plan-filters-light"); await click(".filter-popover-footer button");
    });
    await check("Bachelor-offering filters retain the selected academic-term context", async () => {
      await load("ADMINISTRATOR", "/admin/bachelor-offerings"); await ready(".filter-trigger");
      await ready(`.filter-popover option[value="${oldTerm._id}"]`);
      await click(".filter-trigger"); await input(".filter-popover select", oldTerm._id); await click(".filter-popover-footer button");
      for (let count = 0; count < 30 && !filterRequests.some(url => url.pathname.endsWith("/bachelor-offerings") && url.searchParams.get("academicTerm") === oldTerm._id); count++) await sleep(50);
      assert(filterRequests.some(url => url.pathname.endsWith("/bachelor-offerings") && url.searchParams.get("academicTerm") === oldTerm._id));
      assert.equal(await evaluate("document.querySelectorAll('.directory-toolbar').length"), 0);
      assert.match(await evaluate("document.querySelector('.bachelor-offerings-heading .panel-title').textContent"), /2025\/2026/);
      assert(await evaluate("Boolean(document.querySelector('.bachelor-offerings-heading .filter-trigger'))"));
    });
    unavailableFeatureFixtures = true;
    const planId = "111111111111111111111111";
    const pages = [
      ["ADMINISTRATOR", "/schedule-history"], ["ADMINISTRATOR", "/admin/schedule-history"],
      ["COORDINATOR", "/coordinator/pending-work"], ["COORDINATOR", "/coordinator/graduation-plans"],
      ["COORDINATOR", `/coordinator/graduation-plans/${planId}`], ["COORDINATOR", "/coordinator/schedule-history"],
      ["ADVISOR", "/advising/graduation-plans"], ["ADVISOR", `/advising/graduation-plans/${planId}`],
      ["ADVISOR", "/advising/students/70-10001/graduation-plan"], ["STUDENT", "/my/graduation-plans"],
      ["STUDENT", "/my/exit-exam-requests"], ["STUDENT", `/my/extra-hours-requests/${planId}/receipt`],
      ["STUDENT", `/my/extra-hours-payment/${planId}`],
    ];
    for (const [role, path] of pages) await check(`Imported route renders a recoverable unavailable state: ${path}`, async () => {
      await load(role, path); await ready("h1"); await sleep(300);
      assert.equal(await evaluate("location.pathname"), path);
      assert.equal(await evaluate("document.querySelectorAll('.route-load-error').length"), 0);
      assert.match(await evaluate("document.querySelector('#workspace-content').textContent"), /unavailable|Unable|Failed|Retry|try again/i);
      assert(await evaluate("Boolean(document.querySelector('.page-back-button'))"));
    });
    unavailableFeatureFixtures = false;
  }
  await check("No unhandled browser exceptions or unmocked API requests", async () => { assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); });
  const verification = JSON.stringify({ passed, mode: process.argv.includes("--production") ? "production preview" : "development", scope: process.argv.includes("--schedule-only") ? "schedule only" : "full UI suite", browser: "installed Microsoft Edge headless", api: "isolated fixtures only; clipboard success/failure simulated", database: "not used", screenshots: "auth/admin/offerings/directories/student/schedule/dialogs/finance/preferences/profile/payments; light/dark/mobile", errors, unexpected }, null, 2);
  await writeFile(join(output, "verification.json"), verification);
  await writeFile(join(output, `verification-${process.argv.includes("--production") ? "production" : "development"}.json`), verification);
  console.log(`${passed} browser UI checks passed. Screenshots: ${output}`);
} catch (error) {
  if (socket?.readyState === WebSocket.OPEN) {
    try {
      await screenshot("failure");
      console.log("LAYOUT", await evaluate("JSON.stringify({ viewport: innerWidth, page: document.documentElement.scrollWidth, oversized: [...document.querySelectorAll('body *')].map(el => ({ tag: el.tagName, className: el.className, width: el.getBoundingClientRect().width, right: el.getBoundingClientRect().right })).filter(el => el.right > innerWidth + 2 && el.width > 0).slice(0, 15) })"));
      console.log("EXCEPTIONS", JSON.stringify(errors));
      console.log("DIAGNOSTICS", JSON.stringify(diagnostics));
    } catch {}
  }
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) { try { await cdp("Browser.close"); } catch {} socket.close(); }
  if (browser.exitCode === null) browser.kill();
  await previewServer?.close();
}
