import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import { chromium } from "playwright";

// Render the actual form with isolated API fixtures. No server or database writes.
const course = { id: "a".repeat(24), code: "CSEN 301", name: "Computer Science III", majors: ["CS"], recommendedSemester: 3, offeringSeasons: ["WINTER"], lectureHours: 2, tutorialHours: 2, labHours: 2 };
const year = new Date().getFullYear();
const term = { id: "b".repeat(24), academicYear: `${year}/${year + 1}`, season: "WINTER" };
const offering = {
  id: "c".repeat(24), course: course.id, academicTerm: term.id, courseDetails: course, academicTermDetails: term, publicationStatus: "DRAFT",
  instructors: [{ fullName: "Doctor Test", email: "doctor@guc.edu.eg", role: "DOCTOR" }],
  eligibleGroups: [{ major: "CS", semester: 3, studyGroup: "1" }],
  groups: ["LECTURE", "TUTORIAL", "LAB"].map((type, index) => ({ id: `slot${index}`, type, major: "CS", groupNumber: 1, ...(type === "TUTORIAL" ? { lectureGroupNumber: 1 } : {}), frequency: "WEEKLY", day: ["SUNDAY", "MONDAY", "TUESDAY"][index], startTime: "08:15", endTime: "09:45", room: ["H1", "c2.101", "c2.102"][index], maximumCapacity: 20, assignedStudentCount: 5 })),
};
const formPath = resolve("src/pages/CourseOfferingFormPage.jsx").replaceAll("\\", "/");
const authPath = resolve("src/context/authContext.js").replaceAll("\\", "/");
const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "offering-editor-fixture", enforce: "pre",
    resolveId(id) {
      if (id === "virtual:offering-editor") return "\0editor";
      if (id === "../api/catalogueApi") return "\0catalogue";
      if (id === "../api/courseOfferingApi") return "\0offerings";
      if (id === "../utils/operationToast") return "\0toasts";
    },
    load(id) {
      if (id === "\0catalogue") return `export async function listAcademicTerms(){return {data:{terms:[${JSON.stringify(term)}]}}} export async function listCatalogueCourses(){return {data:{courses:[${JSON.stringify(course)}]}}}`;
      if (id === "\0offerings") return `export const COURSE_OFFERING_REQUEST_TIMEOUT_MS=1000;export const getCourseOfferingErrorMessage=(e,f)=>e.message||f;export async function getCourseOffering(){return{data:{offering:${JSON.stringify(offering)}}}};export async function createCourseOffering(payload){window.writes.push({method:'POST',payload});if(window.failSave)throw Error('Fixture save failed.');return{data:{offering:${JSON.stringify(offering)}}}};export async function updateCourseOffering(id,payload){window.writes.push({method:'PUT',id,payload});return{data:{offering:${JSON.stringify(offering)}}}}`;
      if (id === "\0toasts") return `export const operationToast=Object.fromEntries(['success','error'].map(type=>[type,options=>window.toasts.push({type,...options})]));`;
      if (id === "\0editor") return `
        import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,Routes,Route}from'react-router-dom';
        import Form from '${formPath}';import{AuthContext}from'${authPath}';window.writes=[];window.toasts=[];window.shakes=0;
        const animate=Element.prototype.animate;Element.prototype.animate=function(...args){window.shakes++;return animate.apply(this,args)};
        const form=React.createElement(Form,{modal:!!window.modal,onCancel(){},onCreated(){window.created=true}});
        createRoot(document.getElementById('root')).render(React.createElement(AuthContext.Provider,{value:{user:{role:window.role||'ADMINISTRATOR'}}},
          React.createElement(MemoryRouter,{initialEntries:[window.edit?'/admin/course-offerings/${offering.id}/edit':'/admin/course-offerings/new']},
            React.createElement(Routes,null,React.createElement(Route,{path:'/admin/course-offerings/new',element:form}),
              React.createElement(Route,{path:'/admin/course-offerings/:offeringId/edit',element:form}),
              React.createElement(Route,{path:'/admin/course-offerings',element:React.createElement('p',null,'Offering directory')})))));`;
    },
  }],
  build: { write: false, rollupOptions: { input: "virtual:offering-editor", output: { format: "iife" } } },
});
const js = bundle.output.find((file) => file.type === "chunk").code;
// Include the full production CSS cascade, including styles from other routes.
const css = readFileSync(`dist/assets/${readdirSync("dist/assets").find((file) => file.endsWith(".css"))}`, "utf8").replace(/@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/g, "");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const pageErrors = [];
const open = async ({ width = 1440, height = 900, edit = false, modal = false, reducedMotion = "no-preference", role = "ADMINISTRATOR" } = {}) => {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.setContent(`<html data-theme="light"><body><div class="app-root theme-light">${modal ? '<div class="offering-modal-overlay"><div class="offering-modal">' : ''}<div id="root"></div>${modal ? '</div></div>' : ''}</div></body></html>`);
  await page.addStyleTag({ content: css + "*{animation:none!important;transition:none!important}" });
  await page.evaluate((values) => Object.assign(window, values), { edit, modal, role });
  await page.addScriptTag({ content: js });
  return page;
};
const fillNewOffering = async (page) => {
  await page.locator("#course").selectOption(course.id);
  await page.locator("#academicTerm").selectOption(term.id);
  await page.locator("#instructor-name-0").fill("Doctor Test");
  await page.locator("#instructor-email-0").fill("doctor@guc.edu.eg");
  await page.locator("#eligible-semester-0").fill("3");
  await page.getByRole("button", { name: /Add tutorial for/ }).click();
  for (let index = 0; index < 3; index++) {
    await page.locator(`#group-day-${index}`).selectOption(["SUNDAY", "MONDAY", "TUESDAY"][index]);
    await page.locator(`#group-start-${index}`).selectOption("08:15");
    await page.locator(`#group-room-${index}`).fill(["H1", "c2.101", "c2.102"][index]);
    if (index < 2) await page.locator(`#group-max-${index}`).fill("20");
  }
};
try {
  const page = await open();
  const create = page.getByRole("button", { name: "Create course offering" });
  await create.waitFor();
  assert.equal(await page.locator(".home-header .home-brand").count(), 0);
  assert.equal(await page.locator(".offering-slots-panel .offering-panel-heading .offering-validation-summary").count(), 1);
  assert.equal(await page.locator(".offering-details-panel .advisor-plans-home-cutout .page-back-button").count(), 1);
  assert.equal(await page.locator(".offering-editor-footer .offering-validation-summary").count(), 0);
  assert.equal(await page.locator(".offering-details-panel .offering-editor-footer button[type=submit]").count(), 1);
  const panelStyle = await page.evaluate(() => ({
    shell: getComputedStyle(document.querySelector(".admin-content")).backgroundColor,
    headers: [...document.querySelectorAll(".offering-panel-title")].map(node => ({size: getComputedStyle(node).fontSize, weight: getComputedStyle(node).fontWeight})),
    button: {size: getComputedStyle(document.querySelector(".offering-validation-summary button")).fontSize, weight: getComputedStyle(document.querySelector(".offering-validation-summary button")).fontWeight},
    cutouts: document.querySelectorAll(".offering-panel-heading .advisor-plans-home-cutout").length,
  }));
  assert.equal(panelStyle.shell, "rgba(0, 0, 0, 0)");
  assert(panelStyle.headers.every(header => header.size === "22.4px" && header.weight === "700"));
  assert.deepEqual(panelStyle.button, { size: "14px", weight: "700" });
  assert.equal(panelStyle.cutouts, 2);
  assert.equal(await create.getAttribute("aria-disabled"), "true");
  await create.click({ force: true });
  await page.locator(".has-validation-errors").waitFor();
  await page.waitForFunction(() => getComputedStyle(document.querySelector("#course")).borderTopColor === "rgb(201, 54, 69)");
  assert.equal(await page.evaluate(() => window.writes.length), 0);
  assert(await page.evaluate(() => window.shakes > 0));
  assert.equal(await page.locator("#course").evaluate((node) => getComputedStyle(node).borderTopColor), "rgb(201, 54, 69)");
  assert.notEqual(await page.evaluate(() => document.activeElement.id), "course");
  await page.screenshot({ path: "../artifacts/course-offering-editor-initial.png", fullPage: true });
  await page.getByRole("button", { name: /items need attention/ }).click();
  assert(await page.locator("#offering-save-errors").evaluate((node) => node.matches(":popover-open")));
  assert(await page.locator("#offering-save-errors").evaluate(node => { const bounds = node.getBoundingClientRect(); return bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom <= innerHeight; }));
  await page.keyboard.press("Escape");
  console.log("PASS disabled-looking Create highlights/shakes errors without moving focus or submitting; full issue list remains accessible.");
  await fillNewOffering(page);
  assert.equal(await create.getAttribute("aria-disabled"), "false");
  assert.equal(await page.locator("#group-max-2").inputValue(), "20");
  for (const [width, height] of [[1440, 900], [1366, 768]]) {
  await page.setViewportSize({ width, height });
  const layout = await page.evaluate(() => ({
    documentHeight: document.documentElement.scrollHeight, viewportHeight: innerHeight,
    sidebar: document.querySelector(".offering-editor-sidebar").scrollHeight - document.querySelector(".offering-editor-sidebar").clientHeight,
    slots: document.querySelector(".offering-slot-grid").scrollHeight - document.querySelector(".offering-slot-grid").clientHeight,
  }));
  assert(layout.documentHeight <= layout.viewportHeight + 1, "Desktop must not scroll the page");
  if (width === 1366) await page.screenshot({ path: "../artifacts/course-offering-editor-laptop.png", fullPage: true });
  assert(layout.sidebar <= 1, `Default offering details fit without scrolling: ${JSON.stringify(layout)}`);
  assert(layout.slots <= 1, "Lecture, tutorial and lab fields fit without scrolling");
  console.log(`PASS ${width}x${height}: all default offering fields and slots fit without page or panel scrollbars.`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  mkdirSync("../artifacts", { recursive: true });
  await page.screenshot({ path: "../artifacts/course-offering-editor-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Slot guide", exact: true }).click();
  await page.getByRole("region", { name: "Slot rules and room guide" }).waitFor();
  assert(await page.getByRole("region", { name: "Slot rules and room guide" }).textContent().then(text => text.includes("c5.101") && text.includes("same number and locked capacity")));
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#course").evaluate(node => getComputedStyle(node).appearance), "base-select");
  await page.locator("#course").click();
  await page.waitForFunction(() => document.querySelector("#course").matches(":open"));
  await page.keyboard.press("Escape");
  console.log("PASS styled dropdown opens with keyboard-accessible native options; full slot/room guidance remains available.");
  await page.getByRole("button", { name: "Add instructor", exact: true }).click();
  await page.locator("#instructor-name-1").fill("Second Doctor");
  await page.locator("#instructor-email-1").fill("doctor@guc.edu.eg");
  assert.equal(await create.getAttribute("aria-disabled"), "true", "Duplicate staff emails must block saving");
  await page.locator("#instructor-email-1").fill("second@guc.edu.eg");
  assert.equal(await create.getAttribute("aria-disabled"), "false");
  await page.locator(".offering-instructors .inline-row").last().getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Add group", exact: true }).click();
  assert.equal(await page.locator(".slot-row").count(), 4);
  await page.locator(".offering-eligibility .inline-row").last().getByRole("button", { name: "Remove", exact: true }).click();
  assert.equal(await page.locator(".slot-row").count(), 3);
  assert.equal(await create.getAttribute("aria-disabled"), "false");
  console.log("PASS add/remove instructors and eligible groups, duplicate email validation and generated lecture cleanup.");
  await page.locator("#instructor-email-0").fill("doctor@GUC.EDU.EG");
  assert.equal(await create.getAttribute("aria-disabled"), "false", "Existing case-insensitive staff email validation is preserved");
  assert(await page.locator("#instructor-email-0").evaluate(node => node.checkValidity()));
  await page.locator("#instructor-email-0").fill("doctor@guc.edu.eg");
  for (const [selector, invalid, valid] of [
    ["#instructor-name-0", " ", "Doctor Test"], ["#instructor-email-0", "doctor@example.com", "doctor@guc.edu.eg"],
    ["#eligible-semester-0", "4", "3"], ["#group-room-0", "H21", "H1"], ["#group-max-0", "5001", "20"],
    ["#group-max-1", "10", "20"],
  ]) {
    await page.locator(selector).fill(invalid);
    assert.equal(await create.getAttribute("aria-disabled"), "true", selector);
    await create.click({ force: true });
    assert.equal(await page.evaluate(() => window.writes.length), 0);
    await page.locator(selector).fill(valid);
    assert.equal(await create.getAttribute("aria-disabled"), "false", selector);
  }
  await page.locator("#group-day-1").selectOption("SUNDAY");
  assert.equal(await create.getAttribute("aria-disabled"), "true");
  await page.locator("#group-day-1").selectOption("MONDAY");
  await page.locator("#publicationStatus").selectOption("PUBLISHED");
  await page.evaluate(() => { window.failSave = true; });
  await create.click();
  await page.getByText("Fixture save failed.", { exact: true }).waitFor();
  assert.equal(await page.locator("#group-room-2").inputValue(), "c2.102");
  assert.equal(await page.locator("#instructor-email-0").inputValue(), "doctor@guc.edu.eg");
  await page.evaluate(() => { window.failSave = false; });
  await create.click();
  await page.getByText("Offering directory", { exact: true }).waitFor();
  const writes = await page.evaluate(() => window.writes);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].payload, writes[1].payload, "Failed requests preserve the complete form for retry");
  assert.equal(writes[1].payload.groups.length, 3);
  assert.equal(writes[1].payload.publicationStatus, "PUBLISHED");
  assert.deepEqual(Object.keys(writes[1].payload).sort(), ["academicTerm", "course", "eligibleGroups", "groups", "instructors", "publicationStatus"]);
  console.log("PASS all existing fields/rules, linked lab capacities, invalid email/semester/room/capacity/clashes and unchanged create payload.");
  const edit = await open({ edit: true });
  const save = edit.getByRole("button", { name: "Save course offering" });
  await save.waitFor();
  assert.equal(await save.getAttribute("aria-disabled"), "false");
  await edit.locator("#group-max-0").fill("4");
  assert.equal(await save.getAttribute("aria-disabled"), "true");
  await edit.locator("#group-max-0").fill("20");
  await save.click();
  await edit.waitForFunction(() => window.writes.length === 1);
  const update = await edit.evaluate(() => window.writes[0]);
  assert.equal(update.method, "PUT");
  assert(!("course" in update.payload));
  assert(!("academicTerm" in update.payload));
  console.log("PASS edit retains fixed course/term, assigned-capacity validation and unchanged update payload.");
  const phone = await open({ width: 390, height: 844 });
  await phone.locator("#course").waitFor();
  await fillNewOffering(phone);
  await phone.getByRole("button", { name: "Create course offering" }).scrollIntoViewIfNeeded();
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.equal(await phone.locator(".slot-row").count(), 3);
  await phone.screenshot({ path: "../artifacts/course-offering-editor-mobile.png", fullPage: true });
  console.log("PASS mobile keeps every field accessible without horizontal page overflow.");
  const reduced = await open({ reducedMotion: "reduce", modal: true });
  await reduced.getByRole("button", { name: "Create course offering" }).click({ force: true });
  assert.equal(await reduced.evaluate(() => window.shakes), 0);
  console.log("PASS modal and reduced-motion validation feedback.");
  const dense = await open();
  await dense.locator("#course").waitFor();
  await fillNewOffering(dense);
  for (let index = 0; index < 11; index++) await dense.getByRole("button", { name: "Add group", exact: true }).click();
  assert.equal(await dense.locator(".offering-eligibility .inline-row").count(), 12);
  assert.equal(await dense.locator(".slot-row").count(), 14);
  await dense.locator("#eligible-study-group-11").scrollIntoViewIfNeeded();
  await dense.locator("#group-room-13").scrollIntoViewIfNeeded();
  assert(await dense.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1));
  assert(await dense.locator(".offering-slot-grid").evaluate(node => node.scrollHeight > node.clientHeight));
  console.log("PASS larger offerings keep every repeated row accessible through contained panel scrolling.");
  const denied = await open({ role: "STUDENT" });
  await denied.getByText("Access restricted.", { exact: true }).waitFor();
  assert.equal(await denied.locator("form").count(), 0);
  assert.deepEqual(pageErrors, []);
  console.log("PASS administrator access and no browser runtime errors.");
} finally {
  await browser.close();
}
