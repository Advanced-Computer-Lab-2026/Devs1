import assert from "node:assert/strict";
import { getStudentWorkflow } from "./src/pages/studentWorkflowLogic.js";
import { getStudentDirectoryReturn } from "./src/pages/studentNavigation.js";

const links = (journey) => journey.steps.map((step) => step.to).filter(Boolean);
let passed = 0;
function check(name, run) { run(); passed += 1; console.log(`PASS ${name}`); }

check("normal students never receive advising-only academic history or preference links", () => {
  for (const status of ["NO_CURRENT_TERM", "NOT_STARTED", "DRAFT", "PROCESSED"]) {
    const journey = getStudentWorkflow("NORMAL", status);
    assert(!links(journey).includes("/my/academic-history"));
    assert(!links(journey).includes("/my/scheduling-preferences"));
  }
});
check("swap options are offered after a normal schedule is processed", () => {
  assert(!links(getStudentWorkflow("NORMAL", "NOT_STARTED")).includes("/schedule/swap-groups"));
  assert(links(getStudentWorkflow("NORMAL", "PROCESSED")).includes("/schedule/swap-groups"));
});
check("an approved extra-hours request directs the student to their settlement choice", () => {
  assert.deepEqual(getStudentWorkflow("ADVISING", "AWAITING_PAYMENT_CHOICE").action, { to: "/my/extra-hours-requests", label: "Choose settlement path" });
});
check("a pending change directs the student to their own request tracker", () => {
  assert.equal(getStudentWorkflow("ADVISING", "CHANGE_REQUEST_PENDING").action.to, "/my/slot-change-requests");
});
check("drafts are described as advisor preparation without a premature schedule review link", () => {
  const journey = getStudentWorkflow("ADVISING", "DRAFT");
  assert.equal(journey.steps[journey.current].title, "Advisor preparation");
  assert(!links(journey).includes("/my/schedule"));
});
check("a review-ready schedule offers the permitted review step", () => {
  const journey = getStudentWorkflow("ADVISING", "READY_FOR_STUDENT_REVIEW");
  assert.equal(journey.steps[journey.current].title, "Review your timetable");
  assert(links(journey).includes("/my/schedule"));
});
check("a processed advising schedule is the final stage", () => {
  const journey = getStudentWorkflow("ADVISING", "PROCESSED");
  assert.equal(journey.steps[journey.current].title, "Final schedule");
  assert(journey.message.includes("download or print"));
});
check("no current term has an explicit waiting explanation", () => {
  assert(getStudentWorkflow("ADVISING", "NO_CURRENT_TERM").message.includes("has not opened"));
  assert(getStudentWorkflow("NORMAL", "NO_CURRENT_TERM").message.includes("has not opened"));
});
check("unknown states show neutral guidance without inventing completed stages", () => {
  const journey = getStudentWorkflow("ADVISING", "UNKNOWN_FUTURE_STATE");
  assert.equal(journey.current, 0);
  assert(!links(journey).includes("/my/schedule"));
});
check("coordinators return to the exact filtered student directory", () => {
  const origin = "/coordinator/students?studentType=ADVISING&search=61-10001";
  assert.equal(getStudentDirectoryReturn("COORDINATOR", { fromDirectory: origin }), origin);
});
check("return state cannot redirect a coordinator outside their directory", () => {
  for (const origin of ["https://example.com", "//example.com", "/admin/students", "/coordinator/students/../../login", null, {}, "/coordinator/students#other"]) {
    assert.equal(getStudentDirectoryReturn("COORDINATOR", { fromDirectory: origin }), "/coordinator/students");
  }
});
check("advisors preserve a query but cannot substitute an unrelated return path", () => {
  assert.equal(getStudentDirectoryReturn("ADVISOR", { from: "?advisor=me&major=CS" }), "/advising/students?advisor=me&major=CS");
  assert.equal(getStudentDirectoryReturn("ADVISOR", { from: "https://example.com" }), "/advising/students");
});
console.log(`${passed} student workflow checks passed.`);
