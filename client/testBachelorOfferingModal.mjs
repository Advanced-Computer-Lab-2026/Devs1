import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

// Routed UI with isolated persisted fixtures; never contacts a live database.
const studentId = "61-00001";
const term = { id: "term1", _id: "term1", academicYear: "2026/2027", season: "WINTER" };
const course = { courseId: "course1", courseOfferingId: "course-offering1", code: "CSEN 501", name: "Introduction to Databases", courseType: "CORE", creditHours: 4 };
const projects = [
  { offeringId: "bp1", projectId: "project1", code: "BP-001", title: "Development of a phase-modulated DCF77 receiver" },
  { offeringId: "bp2", projectId: "project2", code: "BP-002", title: "Autonomous navigation" },
].map(project => ({ ...project, description: "Build and evaluate a working research prototype.", majors: ["CS"], supervisor: { fullName: "Prof. Dr.-Ing. Marc Adrat", email: "marc@guc.edu.eg" }, meetingsPerWeek: 5,
  meetings: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY"].map(day => ({ day, startTime: "10:00", endTime: "11:30", location: "C1.301" })) }));
let selectedId = null;
let version = 1;
let canChange = true;
let failAdd = false;
let failRemove = false;
let addGate;
let addCalls = 0;
let removeCalls = 0;
const offerings = () => projects.map(project => ({ ...project, inDraft: project.offeringId === selectedId }));
const student = () => ({ studentId, fullName: "Fixture Student", enrollmentStatus: "ACTIVE", studentType: "ADVISING", currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", schedule: { id: "draft1", status: "DRAFT", version }, workflow: { status: "DRAFT", label: "Draft" }, advisingReasons: [], pendingRequests: [] });
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  await mkdir("../../artifacts/bachelor-offering-modal", { recursive: true });
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "staff", role: "COORDINATOR", fullName: "Fixture Coordinator" }));
  });
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ body: "", contentType: "text/css" }));
  await page.route("http://localhost:5000/api/**", async route => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,DELETE,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const path = new URL(route.request().url()).pathname;
    let json = {};
    const selected = offerings().find(project => project.inDraft);
    const draft = { id: "draft1", status: "DRAFT", version, courseIds: [course.courseId] };
    if (path.endsWith("/bachelor-offering")) {
      const payload = route.request().postDataJSON();
      assert.equal(payload.version, version);
      assert.equal(payload.academicTerm, term.id);
      if (route.request().method() === "POST") {
        addCalls++;
        if (failAdd) { failAdd = false; return route.fulfill({ headers, status: 503, json: { message: "Project is temporarily unavailable." } }); }
        if (addGate) await addGate;
        selectedId = payload.bachelorOffering;
      } else {
        removeCalls++;
        if (failRemove) { failRemove = false; return route.fulfill({ headers, status: 503, json: { message: "Unable to remove this project right now." } }); }
        selectedId = null;
      }
      version++;
      json = { message: "Draft project updated.", draft: { ...draft, version } };
    } else if (path === `/api/advising-students/${studentId}`) json = { student: student(), academicTerm: term, preferences: null, bachelorProject: null, labels: { advisingReasons: {} }, mandatoryCourses: { candidates: [], removedByApproval: [] } };
    else if (path === "/api/academic-terms") json = { terms: [term] };
    else if (path.endsWith("/current")) json = { academicTermId: term.id, scheduleId: "draft1", status: "DRAFT", courses: [], weeklyActivities: [], daysOff: [] };
    else if (path.endsWith("/eligible-courses")) json = {
      academicTerm: term, currentSemester: 5, count: 0, courses: [], selectedCourses: [course], mandatoryCourses: [],
      selection: { canAddCourses: canChange, draft },
      creditHourSummary: { available: true, draftVersion: version, selected: 4, allowed: 32, standardForCourses: 0, extra: 4, remaining: 0, reservedForBachelor: 28 },
      extraHours: null, bachelorProject: { selected: { takenThisTerm: true, offering: selected } }, bachelorOfferings: offerings(),
    };
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const url = `${origin}/coordinator/students/${studentId}/draft-schedule`;
  const projectTable = page.getByRole("table", { name: "Bachelor project offerings", exact: true });
  const rowButton = code => projectTable.getByRole("button", { name: `View details for ${code}`, exact: true });
  const modal = page.getByRole("dialog", { name: "BP-001", exact: true });
  const card = page.locator(".bachelor-draft-course");
  const open = async () => { await page.goto(url); await rowButton("BP-001").waitFor(); };
  await open();
  const scheduleLayout = await page.locator('.advising-draft-schedule-panel').evaluate(panel => {
    const panelBounds = panel.getBoundingClientRect();
    const table = panel.querySelector('.student-home-timetable').getBoundingClientRect();
    const roster = panel.querySelector('.advising-draft-roster').getBoundingClientRect();
    return { panelBottom: panelBounds.bottom, tableHeight: table.height, rosterTop: roster.top, rosterBottom: roster.bottom, tableBottom: table.bottom };
  });
  assert(scheduleLayout.tableHeight > 450, 'Schedule expands vertically in the desktop workspace');
  assert(scheduleLayout.rosterTop - scheduleLayout.tableBottom < 20, 'Draft courses remain directly below the schedule');
  assert(scheduleLayout.panelBottom - scheduleLayout.rosterBottom < 30, 'Schedule uses remaining space above draft courses');
  assert.deepEqual(await projectTable.locator("th").allTextContents(), ["Bachelor projects"]);
  assert.equal(await page.locator('.bachelor-choices').getByRole('heading', { name: 'Bachelor project', exact: true }).count(), 0);
  assert.equal(await projectTable.getByText("Prof. Dr.-Ing. Marc Adrat", { exact: true }).count(), 0);
  const resting = await projectTable.locator("tbody td").first().evaluate(el => getComputedStyle(el).backgroundColor);
  await rowButton("BP-001").hover();
  assert.notEqual(await projectTable.locator("tbody td").first().evaluate(el => getComputedStyle(el).backgroundColor), resting);
  await rowButton("BP-001").focus();
  await rowButton("BP-001").press("Enter");
  await modal.getByText("marc@guc.edu.eg", { exact: true }).waitFor();
  await modal.getByText(projects[0].description, { exact: true }).waitFor();
  assert.equal(await modal.locator("li").count(), 5);
  assert.equal(await modal.getByRole('button', { name: /^(Cancel|Close)$/ }).count(), 0);
  const actionBounds = await modal.getByRole('button', { name: 'Add to draft', exact: true }).boundingBox();
  const modalBounds = await modal.boundingBox();
  assert(Math.abs(actionBounds.x + actionBounds.width - (modalBounds.x + modalBounds.width)) < 40);
  assert.equal(await modal.locator('.bachelor-meeting-card-day').count(), 5);
  await page.screenshot({ path: "../../artifacts/bachelor-offering-modal/details-1440.png", fullPage: true });
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  assert(await rowButton("BP-001").evaluate(el => el === document.activeElement));
  await projectTable.locator("tbody tr").first().click();
  failAdd = true;
  await modal.getByRole("button", { name: "Add to draft", exact: true }).click();
  await modal.getByRole("alert").getByText("Project is temporarily unavailable.", { exact: true }).waitFor();
  assert.equal(await card.count(), 0);
  let release;
  addGate = new Promise(resolve => { release = resolve; });
  await modal.getByRole("button", { name: "Add to draft", exact: true }).click();
  const adding = modal.getByRole("button", { name: "Adding...", exact: true });
  await adding.waitFor();
  assert(await adding.isDisabled());
  await adding.evaluate(button => { button.click(); button.click(); });
  assert.equal(addCalls, 2);
  release(); addGate = null;
  await modal.waitFor({ state: "hidden" });
  await card.getByText("BP-001", { exact: true }).waitFor();
  await rowButton("BP-001").getByText('In draft', { exact: true }).waitFor();
  assert.equal(await projectTable.locator('.is-in-draft').count(), 1);
  assert.equal(await rowButton("BP-002").getByText('In draft', { exact: true }).count(), 0);
  const regular = page.locator(".advising-draft-course").filter({ hasText: course.code });
  const firstBox = await card.boundingBox();
  const regularBox = await regular.boundingBox();
  assert(Math.abs(firstBox.width - regularBox.width) < 1 && Math.abs(firstBox.height - regularBox.height) < 1, "Bachelor card matches the existing course card dimensions");
  await page.screenshot({ path: "../../artifacts/bachelor-offering-modal/draft-card-1440.png", fullPage: true });
  const stepList = page.locator('.draft-picker-step-list');
  await page.getByRole("navigation", { name: "Draft selection steps" }).getByRole("button", { name: "Courses", exact: true }).click();
  await stepList.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)); });
  const moved = await stepList.evaluate(el => ({ left: parseFloat(getComputedStyle(el, '::before').left), width: el.clientWidth }));
  assert(Math.abs(moved.left - moved.width * .75) < 1, 'Teal indicator moves to the Courses circle');
  await page.getByRole("navigation", { name: "Draft selection steps" }).getByRole("button", { name: "Bachelor", exact: true }).click();
  await stepList.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)); });
  const returned = await stepList.evaluate(el => ({ left: parseFloat(getComputedStyle(el, '::before').left), width: el.clientWidth }));
  assert(Math.abs(returned.left - returned.width * .25) < 1, 'Teal indicator returns to the Bachelor circle');
  await page.getByRole("navigation", { name: "Draft selection steps" }).getByRole("button", { name: "Courses", exact: true }).click();
  await card.getByRole("button", { name: "View details for BP-001 in draft", exact: true }).click();
  await modal.getByRole("button", { name: "Remove from draft", exact: true }).waitFor();
  await modal.getByRole("button", { name: "Close project details", exact: true }).click();
  await page.reload();
  await card.getByText("BP-001", { exact: true }).waitFor();
  await rowButton("BP-001").getByText('In draft', { exact: true }).waitFor();
  await rowButton("BP-002").click();
  const secondModal = page.getByRole("dialog", { name: "BP-002", exact: true });
  assert(await secondModal.getByRole("button", { name: "Add to draft", exact: true }).isDisabled());
  await secondModal.getByText("Remove the current bachelor project from the draft before choosing another.", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await card.getByRole("button", { name: "View details for BP-001 in draft", exact: true }).click();
  failRemove = true;
  await modal.getByRole("button", { name: "Remove from draft", exact: true }).click();
  await modal.getByRole("alert").getByText("Unable to remove this project right now.", { exact: true }).waitFor();
  assert.equal(await card.count(), 1);
  await modal.getByRole("button", { name: "Remove from draft", exact: true }).click();
  await card.waitFor({ state: "detached" });
  assert.equal(await projectTable.getByText('In draft', { exact: true }).count(), 0);
  assert.equal(removeCalls, 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  await rowButton("BP-001").click();
  await modal.waitFor();
  const bounds = await modal.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.height <= 844);
  await page.screenshot({ path: "../../artifacts/bachelor-offering-modal/details-390.png", fullPage: true });
  await modal.getByRole("button", { name: "Add to draft", exact: true }).click();
  await card.waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: "../../artifacts/bachelor-offering-modal/draft-card-390.png", fullPage: true });
  await card.getByRole("button", { name: "Remove BP-001 from draft", exact: true }).click();
  await card.waitFor({ state: "detached" });
  canChange = false;
  await open();
  await rowButton("BP-001").click();
  assert(await modal.getByRole("button", { name: "Add to draft", exact: true }).isDisabled());
  await page.keyboard.press("Escape");
  projects.push(...Array.from({ length: 35 }, (_, index) => ({ ...projects[0], offeringId: `many-${index}`, projectId: `many-project-${index}`, code: `BP-${100 + index}`, title: `Research project ${index + 1}` })));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open();
    const scroll = page.getByRole('region', { name: 'Bachelor projects table', exact: true });
    assert(await scroll.evaluate(el => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto'));
    assert(await scroll.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius) >= 12));
    const panelBox = await page.locator('.advising-course-picker').boundingBox();
    const tableBox = await scroll.boundingBox();
    assert(tableBox.width >= panelBox.width - 32, 'Table uses the wider panel area');
    const headerBefore = await projectTable.locator('th').boundingBox();
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const headerAfter = await projectTable.locator('th').boundingBox();
    assert(Math.abs(headerAfter.y - headerBefore.y) < 2, JSON.stringify({ width, headerBefore, headerAfter, style: await projectTable.locator('th').evaluate(el => ({ position: getComputedStyle(el).position, top: getComputedStyle(el).top })) }));
    const lastButton = rowButton('BP-134');
    await lastButton.focus();
    await lastButton.press('Enter');
    const lastModal = page.getByRole('dialog', { name: 'BP-134', exact: true });
    await lastModal.waitFor();
    await page.keyboard.press('Escape');
    assert(await lastButton.evaluate(el => el === document.activeElement));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `../../artifacts/bachelor-offering-modal/scrolling-table-${width}.png`, fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log("PASS single-column project table, hover/keyboard modal, focus return, failed/retried add/remove, duplicate-click protection, persisted matching-size draft card, hidden-step details, mobile layout, and read-only actions");
} finally {
  await browser?.close();
  await server.close();
}
