// Server-render the real role start pages without credentials, remote data or a browser.
// These checks verify navigation and semantic markup, not CSS layout or interactions.
import assert from "node:assert/strict";
import { getRoleStartPath } from "./src/app/roleNavigation.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";

const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-role-ssr", configFile: path.join(root, "vite.config.js"), server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
let passed = 0;
try {
  const { default: HomePage } = await vite.ssrLoadModule("/src/pages/HomePage.jsx");
  const { default: StudentWorkflow } = await vite.ssrLoadModule("/src/pages/StudentWorkflow.jsx");
  const { AuthContext } = await vite.ssrLoadModule("/src/context/authContext.js");
  const renderHome = (role, studentType, scheduleStatus) => renderToStaticMarkup(
    React.createElement(MemoryRouter, { initialEntries: ["/home"] },
      React.createElement(AuthContext.Provider, { value: {
        user: { role, fullName: "Test User", studentType },
        studentProfile: role === "STUDENT" ? { student: { studentType, scheduleStatus, studentId: "61-10001", major: "CS", currentSemester: 7, advisor: null } } : null,
        studentProfileLoading: false, studentProfileError: "", refreshStudentProfile() {},
      } }, React.createElement(HomePage)))
  );
  const check = (name, run) => { run(); passed += 1; console.log(`PASS ${name}`); };
  check("normal start page exposes processed schedule swaps and excludes unsupported advising tasks", () => {
    const markup = renderHome("STUDENT", "NORMAL", "PROCESSED");
    assert(markup.includes('href="/schedule/swap-groups"'));
    assert(!markup.includes('href="/my/academic-history"'));
    assert(!markup.includes('href="/my/wallet"'));
    assert(!markup.includes('href="/my/scheduling-preferences"'));
  });
  check("normal students waiting for assignment are not sent to unavailable swap actions", () => {
    const markup = renderHome("STUDENT", "NORMAL", "NOT_STARTED");
    assert(!markup.includes('href="/schedule/swap-groups"'));
    assert(markup.includes("coordinator will assign"));
  });
  check("advising start page exposes settlement action, history and wallet", () => {
    const markup = renderHome("STUDENT", "ADVISING", "AWAITING_PAYMENT_CHOICE");
    assert(markup.includes("Choose settlement path"));
    assert(markup.includes('href="/my/academic-history"'));
    assert(markup.includes('href="/my/wallet"'));
    assert(!markup.includes('href="/schedule/swap-groups"'));
  });
  check("advisor starts on an overview with a route to the advising directory", () => {
    assert.equal(getRoleStartPath("ADVISOR"), "/home");
    assert(renderHome("ADVISOR").includes('href="/advising/students"'));
  });
  check("coordinator starts on an overview with a route to the unified directory", () => {
    assert.equal(getRoleStartPath("COORDINATOR"), "/home");
    assert(renderHome("COORDINATOR").includes('href="/coordinator/students"'));
  });
  check("administrator starts on a useful overview with real-data loading states", () => {
    assert.equal(getRoleStartPath("ADMINISTRATOR"), "/home");
    const markup = renderHome("ADMINISTRATOR");
    assert(markup.includes('id="admin-overview-title"'));
    assert(markup.includes("Your academic workspace"));
    assert(markup.includes('href="/admin/course-offerings/new"'));
    assert(markup.includes('href="/admin/course-offerings"'));
    assert(markup.includes('href="/admin/terms"'));
    assert(markup.includes("Loading course offerings"));
    assert(markup.includes("Loading academic dates"));
    assert(!markup.includes('aria-label="Course offering totals"'));
  });
  check("student progress is an ordered list with one current step", () => {
    const markup = renderHome("STUDENT", "ADVISING", "READY_FOR_STUDENT_REVIEW");
    assert(markup.includes('<ol class="student-step-list"'));
    assert.equal((markup.match(/aria-current="step"/g) || []).length, 1);
  });
  check("preference-step shortcuts use native in-page anchors", () => {
    const markup = renderToStaticMarkup(React.createElement(StudentWorkflow, { compact: true, journey: { current: 0, message: "Follow these steps", steps: [{ title: "Choose", description: "Choose preferences", to: "#preferences-list", action: "Preferences" }] } }));
    assert(markup.includes('href="#preferences-list"'));
  });
  console.log(`${passed} role workspace server-render checks passed.`);
  console.log("SSR does not fetch administrator data or verify redirects, interactions, responsive layout or visual appearance.");
} finally {
  await vite.close();
}
