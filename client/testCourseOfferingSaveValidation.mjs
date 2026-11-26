import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const course = { id: "a".repeat(24), code: "CSEN 301", name: "Test Course", majors: ["CS"], recommendedSemester: 3, offeringSeasons: ["WINTER"], lectureHours: 2, tutorialHours: 2, labHours: 2 };
  const term = { id: "b".repeat(24), academicYear: `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`, season: "WINTER" };
  const id = "c".repeat(24);
  const offering = { id, course: course.id, academicTerm: term.id, courseDetails: course, academicTermDetails: term, publicationStatus: "DRAFT",
    instructors: [{ fullName: "Doctor Test", email: "doctor@guc.edu.eg", role: "DOCTOR" }],
    eligibleGroups: [{ major: "CS", semester: 3, studyGroup: "1" }],
    groups: ["LECTURE", "TUTORIAL", "LAB"].map((type, i) => ({ id: `slot${i}`, type, major: "CS", groupNumber: 1, ...(type === "TUTORIAL" ? { lectureGroupNumber: 1 } : {}), frequency: "WEEKLY", day: ["SUNDAY", "MONDAY", "TUESDAY"][i], startTime: "08:15", endTime: "09:45", room: ["H1", "c2.101", "c2.102"][i], maximumCapacity: 20, assignedStudentCount: 5 })) };
  let writes = 0;
  let failSave = false;
  let showList = false;
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ role: "ADMINISTRATOR", fullName: "Test Admin" }));
  });
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", route => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    let json = { offerings: [], courses: [course], terms: [{ ...term, _id: term.id }] };
    if (path.endsWith(id)) json = { offering };
    if (showList && path === "/api/course-offerings") json = { offerings: Array.from({ length: 27 }, (_, i) => ({ ...offering, id: i === 10 ? id : i.toString(16).padStart(24, "0") })) };
    if (["POST", "PUT"].includes(route.request().method())) {
      writes++;
      if (failSave) return route.fulfill({ status: 503, headers, json: { message: "Temporary save failure" } });
      json = { offering };
    }
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(origin + "/admin/course-offerings/new");
  const create = page.getByRole("button", { name: "Create course offering" });
  await create.waitFor();
  assert(await create.isDisabled());
  await page.getByRole("button", { name: /items need attention/ }).click();
  await page.getByText(/Complete all required fields and slots/).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await create.evaluate(el => getComputedStyle(el).cursor), "not-allowed");
  assert.equal(await create.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(8, 127, 140)");
  assert.equal(await create.evaluate(el => getComputedStyle(el).color), "rgb(255, 255, 255)");
  assert.equal(await create.evaluate(el => getComputedStyle(el).opacity), "0.6");
  await page.locator("#course").selectOption(course.id);
  await page.locator("#academicTerm").selectOption(term.id);
  await page.locator("#instructor-name-0").fill("Doctor Test");
  await page.locator("#instructor-email-0").fill("doctor@guc.edu.eg");
  await page.locator("#eligible-semester-0").fill("3");
  await page.getByRole("button", { name: /Add tutorial for/ }).click();
  for (let i = 0; i < 3; i++) {
    await page.locator(`#group-day-${i}`).selectOption(["SUNDAY", "MONDAY", "TUESDAY"][i]);
    await page.locator(`#group-start-${i}`).selectOption("08:15");
    await page.locator(`#group-room-${i}`).fill(["H1", "c2.101", "c2.102"][i]);
    if (i < 2) await page.locator(`#group-max-${i}`).fill("20");
  }
  assert(await create.isEnabled());
  const invalidThenRestore = async (selector, invalid, valid) => {
    await page.locator(selector).fill(invalid);
    assert(await create.isDisabled(), selector + " must disable Create");
    await page.locator(selector).fill(valid);
    assert(await create.isEnabled(), selector + " must reenable Create after correction");
  };
  await invalidThenRestore("#instructor-name-0", " ", "Doctor Test");
  await invalidThenRestore("#instructor-email-0", "doctor@example.com", "doctor@guc.edu.eg");
  await invalidThenRestore("#eligible-semester-0", "4", "3");
  await invalidThenRestore("#group-room-2", "", "c2.102");
  await invalidThenRestore("#group-room-0", "H21", "H1");
  await invalidThenRestore("#group-max-0", "5001", "20");
  await invalidThenRestore("#group-max-0", "20.5", "20");
  await invalidThenRestore("#group-max-1", "10", "20");
  await page.locator("#group-day-1").selectOption("SUNDAY");
  assert(await create.isDisabled(), "Lecture/tutorial overlap must block saving");
  await page.locator("#group-day-1").selectOption("MONDAY");
  assert(await create.isEnabled());
  await page.getByRole("button", { name: "Add instructor", exact: true }).click();
  assert(await create.isDisabled(), "A new incomplete instructor must block saving");
  await page.locator("#instructor-name-1").fill("Second Doctor");
  await page.locator("#instructor-email-1").fill("doctor@guc.edu.eg");
  assert(await create.isDisabled(), "Duplicate instructor email must block saving");
  await page.locator("#instructor-email-1").fill("second@guc.edu.eg");
  assert(await create.isEnabled());
  assert.equal(writes, 0, "Invalid edits must not send writes");
  await page.locator("#publicationStatus").selectOption("PUBLISHED");
  assert(await create.isEnabled());
  await create.click();
  await page.waitForURL("**/admin/course-offerings");
  assert.equal(writes, 1);
  console.log("PASS Create: missing fields/slots, staff email, duplicates, semester, room, capacity bounds, clashes and published valid submission");
  await page.goto(origin + `/admin/course-offerings/${id}/edit`);
  const save = page.getByRole("button", { name: "Save course offering" });
  await save.waitFor();
  assert(await save.isEnabled());
  await page.locator("#group-room-2").fill("");
  assert(await save.isDisabled());
  await page.locator("#group-room-2").fill("c2.102");
  assert(await save.isEnabled());
  await page.locator("#group-max-0").fill("4");
  assert(await save.isDisabled(), "Cannot reduce capacity below assigned students");
  await page.locator("#group-max-0").fill("20");
  assert(await save.isEnabled());
  await page.setViewportSize({ width: 390, height: 844 });
  await save.scrollIntoViewIfNeeded();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  failSave = true;
  await save.click();
  await page.getByText("Temporary save failure", { exact: true }).waitFor();
  assert(page.url().endsWith(`/admin/course-offerings/${id}/edit`));
  assert.equal(await page.locator("#group-room-2").inputValue(), "c2.102", "Failed save must preserve input");
  failSave = false;
  const response = page.waitForResponse(r => r.request().method() === "PUT");
  await save.click();
  await response;
  await page.waitForURL("**/admin/course-offerings");
  assert.equal(writes, 3);
  assert.deepEqual(errors, []);
  console.log("PASS Edit: valid loaded form, live disable/reenable, assigned capacity, phone layout, failed-save input preservation and successful redirect");
  showList = true;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + "/admin/course-offerings");
  await page.getByRole("button", { name: "Search course offerings", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search offerings by course code or title" }).fill("Test Course");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByText("Page 2 of 3", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Edit CSEN 301", exact: true }).first().click();
  await page.waitForURL(`**/admin/course-offerings/${id}/edit`);
  await page.getByRole("button", { name: "Save course offering" }).click();
  await page.waitForURL("**/admin/course-offerings");
  await page.getByText("Page 2 of 3", { exact: true }).waitFor();
  assert.equal(await page.getByRole("searchbox", { name: "Search offerings by course code or title" }).inputValue(), "Test Course");
  assert.deepEqual(errors, []);
  console.log("PASS List round trip: search and page 2 restored after editing and saving");
} finally {
  await browser?.close();
  await server.close();
}
