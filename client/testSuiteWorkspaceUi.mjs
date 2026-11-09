// Offline presentation checks of the actual JSX. No browser, API or database is used.
// SSR checks markup and route destinations; clicks, focus and visual layout need browser QA.
import assert from "node:assert/strict";
import { getRoleStartPath } from "./src/app/roleNavigation.js";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({
  root,
  cacheDir: "node_modules/.vite-workspace-ssr",
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
});

let passed = 0;
const check = (name, run) => {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
};
const noop = () => {};
const decode = (value) => value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (markup) => decode(markup.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const attributes = (markup) => Object.fromEntries([...markup.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1], decode(match[2])]));
const elements = (markup, tag) => [...markup.matchAll(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, "g"))]
  .map((match) => ({ attributes: attributes(match[1]), text: text(match[2]), markup: match[2] }));
const navigation = (markup) => {
  const nav = elements(markup, "nav").find((entry) => entry.attributes["aria-label"] === "Main navigation");
  assert.ok(nav, "The signed-in workspace must expose a named main navigation.");
  return elements(nav.markup, "a");
};
const includesLink = (links, href) => assert.ok(links.some((entry) => entry.attributes.href === href), `Missing route: ${href}`);
const excludesLink = (links, href) => assert.ok(!links.some((entry) => entry.attributes.href === href), `Unexpected route: ${href}`);
const disclosureButton = (markup, label) => {
  const button = elements(markup, "button").find((entry) => entry.attributes["aria-label"] === label);
  assert.ok(button, `Missing disclosure: ${label}`);
  assert.equal(button.attributes.type, "button");
  assert.equal(button.attributes["aria-expanded"], "false");
  assert.ok(button.attributes["aria-controls"]);
  return button;
};
const collapsedLauncher = (markup) => {
  const button = disclosureButton(markup, "Browse workspace");
  const panel = [...markup.matchAll(/<div\b[^>]*>/g)].map((match) => attributes(match[0]))
    .find((entry) => entry.id === button.attributes["aria-controls"]);
  assert.ok(panel, "The workspace launcher must retain its controlled navigation panel.");
  assert.equal(panel.class, "header-popover-panel");
  assert.equal(panel.hidden, "", "The closed launcher must hide its panel using the native hidden attribute.");
  return panel;
};
const studentProfile = (studentType, scheduleStatus = "NOT_STARTED") => ({ student: {
  studentId: "70-71577", major: "CS", currentSemester: 7, studentType, scheduleStatus,
  advisor: studentType === "ADVISING" ? { fullName: "Advisor Example" } : null,
} });

try {
  const load = (path) => vite.ssrLoadModule(path);
  const [layoutModule, filterModule, shellModule, adminShellModule, homeModule, contextModule,
    profileModule, notificationsModule] = await Promise.all([
    load("/src/components/WorkspaceLayout.jsx"), load("/src/components/FilterPanel.jsx"),
    load("/src/pages/AppPageShell.jsx"), load("/src/pages/AdminPageShell.jsx"), load("/src/pages/HomePage.jsx"),
    load("/src/context/authContext.js"),
    load("/src/pages/ProfilePage.jsx"), load("/src/pages/NotificationsPage.jsx"),
  ]);
  const WorkspaceLayout = layoutModule.default;
  const FilterPanel = filterModule.default;
  const AppPageShell = shellModule.default;
  const AdminPageShell = adminShellModule.default;
  const HomePage = homeModule.default;
  const { AuthContext } = contextModule;

  const render = ({ role = "COORDINATOR", user: userOverrides = {}, profile = null, pathname = "/home", theme = "light",
    Component = AppPageShell, props = { title: "Offline page" }, frame = true, auth: authOverrides = {} } = {}) => {
    const user = role ? { id: "offline-user", role, fullName: "Offline Person", email: "offline@guc.edu.eg", ...userOverrides } : null;
    const auth = { user, isAuthenticated: Boolean(role), logout: noop, studentProfile: profile,
      studentProfileLoading: false, studentProfileError: "", refreshStudentProfile: noop, ...authOverrides };
    const page = h(Component, props);
    return renderToStaticMarkup(h(MemoryRouter, { initialEntries: [pathname] },
      h(AuthContext.Provider, { value: auth }, frame ? h(WorkspaceLayout, { theme, setTheme: noop }, page) : page)));
  };

  check("Coordinator launcher has one Students destination and all coordination pages", () => {
    const markup = render();
    const links = navigation(markup);
    assert.equal(links.filter((entry) => entry.text === "Students").length, 1);
    assert.equal(links.length, 12);
    includesLink(links, "/coordinator/advisors");
    ["/coordinator/students", "/coordinator/standard-schedules", "/advising/slot-change-requests", "/coordinator/extra-hours-requests", "/coordinator/mandatory-course-removal-requests", "/financial-records", "/coordinator/pending-work", "/coordinator/graduation-plans", "/schedule-history", "/coordinator/schedule-history"].forEach((to) => includesLink(links, to));
    excludesLink(links, "/advising/students");
    collapsedLauncher(markup);
  });

  check("Advisor navigation exposes advising students and excludes all-student administration", () => {
    const links = navigation(render({ role: "ADVISOR" }));
    includesLink(links, "/advising/students");
    includesLink(links, "/advising/slot-change-requests");
    includesLink(links, "/advising/graduation-plans");
    ["/coordinator/students", "/admin/students", "/financial-records", "/admin/course-offerings"].forEach((to) => excludesLink(links, to));
  });

  check("Administrator launcher retains overview and every academic management destination", () => {
    const markup = render({ role: "ADMINISTRATOR" });
    const links = navigation(markup);
    assert.equal(links.length, 11);
    ["/home", "/admin/course-offerings", "/courses", "/admin/terms", "/admin/students", "/coordinator/standard-schedules", "/admin/bachelor-projects", "/admin/bachelor-offerings", "/financial-records", "/schedule-history", "/admin/schedule-history"].forEach((to) => includesLink(links, to));
    collapsedLauncher(markup);
  });

  check("Processed normal students see schedule swaps without advising-only account pages", () => {
    const links = navigation(render({ role: "STUDENT", user: { studentType: "NORMAL" }, profile: studentProfile("NORMAL", "PROCESSED") }));
    ["/home", "/my/schedule", "/schedule/swap-groups", "/schedule/swap-requests"].forEach((to) => includesLink(links, to));
    ["/my/scheduling-preferences", "/my/academic-history", "/my/wallet", "/my/payment-history", "/my/extra-hours-requests"].forEach((to) => excludesLink(links, to));
  });

  check("Unprocessed or unknown normal-student schedules do not offer premature swaps", () => {
    for (const scheduleStatus of ["NOT_STARTED", "DRAFT", "READY_FOR_STUDENT_REVIEW", null]) {
      const links = navigation(render({ role: "STUDENT", user: { studentType: "NORMAL" }, profile: studentProfile("NORMAL", scheduleStatus) }));
      includesLink(links, "/my/schedule");
      ["/schedule/swap-groups", "/schedule/swap-requests"].forEach((to) => excludesLink(links, to));
    }
    const unresolved = navigation(render({ role: "STUDENT", user: { studentType: "NORMAL", scheduleStatus: "PROCESSED" } }));
    ["/schedule/swap-groups", "/schedule/swap-requests"].forEach((to) => excludesLink(unresolved, to));
  });

  check("Advising launcher includes study and settlement pages without normal-student swaps", () => {
    const markup = render({ role: "STUDENT", user: { studentType: "ADVISING" } });
    const links = navigation(markup);
    ["/home", "/my/schedule", "/my/scheduling-preferences", "/my/academic-history", "/my/slot-change-requests", "/my/wallet", "/my/payment-history", "/my/extra-hours-requests"].forEach((to) => includesLink(links, to));
    ["/schedule/swap-groups", "/schedule/swap-requests", "/coordinator/students"].forEach((to) => excludesLink(links, to));
    collapsedLauncher(markup);
  });

  for (const type of ["NORMAL", "ADVISING"]) {
    check(`Resolved ${type} profile supplies a missing student type in the session`, () => {
      const links = navigation(render({ role: "STUDENT", profile: studentProfile(type, type === "NORMAL" ? "PROCESSED" : "NOT_STARTED") }));
      includesLink(links, type === "NORMAL" ? "/schedule/swap-groups" : "/my/scheduling-preferences");
      excludesLink(links, type === "NORMAL" ? "/my/scheduling-preferences" : "/schedule/swap-groups");
    });
    check(`Resolved ${type} profile takes precedence over stale session student type`, () => {
      const links = navigation(render({ role: "STUDENT", user: { studentType: type === "NORMAL" ? "ADVISING" : "NORMAL" }, profile: studentProfile(type, type === "NORMAL" ? "PROCESSED" : "NOT_STARTED") }));
      includesLink(links, type === "NORMAL" ? "/schedule/swap-groups" : "/my/scheduling-preferences");
      excludesLink(links, type === "NORMAL" ? "/my/scheduling-preferences" : "/schedule/swap-groups");
    });
  }

  check("An unresolved student type exposes common studies without guessing a specialized workflow", () => {
    const links = navigation(render({ role: "STUDENT" }));
    includesLink(links, "/my/schedule");
    ["/schedule/swap-groups", "/my/wallet", "/my/scheduling-preferences"].forEach((to) => excludesLink(links, to));
  });

  for (const role of ["ADMINISTRATOR", "COORDINATOR", "ADVISOR", "STUDENT"]) {
    for (const [path, Component, heading, loading] of [
      ["/my/profile", profileModule.default, "My profile", "Loading your profile"],
      ["/notifications", notificationsModule.default, "Notifications", "Loading notifications"],
    ]) {
      check(`${role} account page at ${path} retains header disclosures, loading feedback and a return route`, () => {
        const markup = render({ role, pathname: path, Component });
        const links = navigation(markup);
        excludesLink(links, "/my/profile");
        excludesLink(links, "/notifications");
        disclosureButton(markup, "Profile and account");
        disclosureButton(markup, "Notifications");
        assert.equal(elements(markup, "h1")[0]?.text, heading);
        assert.ok(elements(markup, "p").some((entry) => entry.attributes.role === "status" && entry.text.includes(loading)));
        assert.equal(elements(markup, "button").filter((entry) => entry.text === "Log out").length, 0);
        const back = elements(markup, "a").find((entry) => entry.attributes.class === "page-back-button");
        assert.equal(back?.attributes.href, "/home");
      });
    }
  }

  check("Header account disclosures replace the sidebar and retain an accessible content destination", () => {
    const markup = render({ role: "COORDINATOR" });
    assert.equal(elements(markup, "aside").length, 0);
    assert.ok(!markup.includes('class="workspace-sidebar"'));
    assert.ok(!markup.includes('class="workspace-nav-row"'));
    const topbar = elements(markup, "header").find((entry) => entry.attributes.class === "workspace-topbar");
    assert.ok(topbar);
    disclosureButton(topbar.markup, "Profile and account");
    disclosureButton(topbar.markup, "Notifications");
    collapsedLauncher(markup);
    assert.equal(elements(topbar.markup, "button").filter((entry) => entry.text === "Log out").length, 0);
    assert.ok(elements(markup, "a").some((entry) => entry.attributes.href === "#workspace-content" && entry.text === "Skip to content"));
    assert.match(markup, /id="workspace-content"[^>]*tabindex="-1"/);
  });

  check("Custom vector portal identity has an accessible home link", () => {
    const markup = render();
    const brand = elements(markup, "a").find((entry) => entry.attributes["aria-label"] === "Veyra Campus home");
    assert.equal(brand?.attributes.href, "/home");
    const symbol = elements(brand.markup, "svg").find((entry) => entry.attributes.class === "guc-symbol");
    assert.ok(symbol);
    assert.equal(symbol.attributes["aria-hidden"], "true");
    assert.match(text(brand.markup), /veyra/);
    assert.match(text(brand.markup), /Campus/);
  });

  check("Closed launcher is mounted hidden while account and notification previews remain unmounted", () => {
    const markup = render({ role: "ADMINISTRATOR" });
    collapsedLauncher(markup);
    for (const label of ["Profile and account", "Notifications"]) {
      const button = disclosureButton(markup, label);
      assert.ok(!markup.includes(`id="${button.attributes["aria-controls"]}"`));
    }
    assert.ok(!text(markup).includes("Loading notifications"));
    includesLink(navigation(markup), "/financial-records");
  });

  check("Theme control names its available action in both supported themes", () => {
    for (const theme of ["light", "dark"]) {
      const markup = render({ theme });
      const button = elements(markup, "button").find((entry) => entry.attributes["aria-label"] === `Switch to ${theme === "light" ? "dark" : "light"} mode`);
      assert.ok(button);
      assert.equal(button.attributes.type, "button");
    }
  });

  check("Nested work pages retain the correct current navigation entry", () => {
    const markup = render({ pathname: "/coordinator/standard-schedules/fixture-template/edit" });
    const current = navigation(markup).filter((entry) => entry.attributes["aria-current"] === "page");
    assert.equal(current.length, 1);
    assert.equal(current[0].attributes.href, "/coordinator/standard-schedules");
  });

  check("Financial records remains current inside the closed launcher and in the header label", () => {
    const markup = render({ role: "ADMINISTRATOR", pathname: "/financial-records" });
    collapsedLauncher(markup);
    const current = navigation(markup).filter((entry) => entry.attributes["aria-current"] === "page");
    assert.equal(current.length, 1);
    assert.equal(current[0].attributes.href, "/financial-records");
    assert.equal(elements(markup, "span").find((entry) => entry.attributes.class === "workspace-current-page")?.text, "Financial records");
  });

  check("Coordinator advising-student details retain the single active Students destination", () => {
    const links = navigation(render({ pathname: "/advising/students/70-71577" }));
    const active = links.filter((entry) => entry.attributes.class?.split(" ").includes("active"));
    assert.equal(active.length, 1);
    assert.equal(active[0].attributes.href, "/coordinator/students");
    excludesLink(links, "/advising/students");
  });

  check("Unauthenticated content is rendered without signed-in navigation or logout", () => {
    const markup = render({ role: null });
    assert.equal(elements(markup, "nav").length, 0);
    assert.equal(elements(markup, "aside").length, 0);
    assert.equal(elements(markup, "button").filter((entry) => entry.text === "Log out").length, 0);
    assert.equal(elements(markup, "h1")[0]?.text, "Offline page");
  });

  for (const path of ["/login", "/forgot-password", "/reset-password"]) {
    check(`Authentication surface ${path} is not wrapped in the signed-in navigation shell`, () => {
      const markup = render({ pathname: path });
      assert.equal(elements(markup, "aside").length, 0);
      assert.equal(elements(markup, "nav").length, 0);
    });
  }

  check("Filters use a collapsed native disclosure with a named active count and preserved controls", () => {
    const markup = render({ frame: false, Component: FilterPanel, props: { activeCount: 2, onReset: noop,
      children: h("label", null, "Status", h("select", { name: "status", defaultValue: "PENDING" }, h("option", { value: "PENDING" }, "Pending"))) } });
    const details = elements(markup, "details");
    assert.equal(details.length, 1);
    assert.ok(!/\bopen(?:\s|=|>)/.test(markup.match(/<details[^>]*>/)[0]));
    assert.ok(elements(markup, "summary")[0].text.includes("Filters"));
    assert.match(markup, /aria-label="2 active filters"/);
    assert.match(markup, /<option value="PENDING" selected="">Pending<\/option>/);
    assert.equal(elements(markup, "button").find((entry) => entry.text === "Reset filters")?.attributes.type, "button");
  });

  check("Inactive filters omit the active-count badge and optional reset action", () => {
    const markup = render({ frame: false, Component: FilterPanel, props: { children: h("p", null, "Available controls") } });
    assert.ok(!markup.includes("active filters"));
    assert.ok(!elements(markup, "button").some((entry) => entry.text === "Reset filters"));
    assert.equal(elements(markup, "button").find((entry) => entry.text === "Done")?.attributes.type, "button");
  });

  check("Filter reset and close controls cannot submit a parent form during presentation", () => {
    let resetCalls = 0;
    function SearchForm() {
      return h("form", { action: "/offline-search" }, h(FilterPanel, { label: "Refine records", onReset: () => { resetCalls += 1; } },
        h("input", { name: "term", defaultValue: "2026/2027" })), h("button", { type: "submit" }, "Search"));
    }
    const markup = render({ frame: false, Component: SearchForm });
    assert.equal(resetCalls, 0);
    assert.ok(elements(markup, "summary")[0].text.includes("Refine records"));
    const buttons = elements(markup, "button");
    assert.equal(buttons.find((entry) => entry.text === "Reset filters")?.attributes.type, "button");
    assert.equal(buttons.find((entry) => entry.text === "Done")?.attributes.type, "button");
    assert.equal(buttons.find((entry) => entry.text === "Search")?.attributes.type, "submit");
  });

  for (const role of ["COORDINATOR", "ADVISOR"]) {
    check(`${role} starts on its overview with one Home entry and a separate directory`, () => {
      const links = navigation(render({ role }));
      includesLink(links, getRoleStartPath(role));
      assert.equal(links.filter(entry => entry.attributes.href === "/home").length, 1);
      assert.equal(getRoleStartPath(role), "/home");
      includesLink(links, role === "COORDINATOR" ? "/coordinator/students" : "/advising/students");
    });
  }

  check("Administrator retains a single Overview navigation entry for its restored home page", () => {
    const markup = render({ role: "ADMINISTRATOR", Component: HomePage });
    const links = navigation(markup);
    assert.equal(getRoleStartPath("ADMINISTRATOR"), "/home");
    const overview = links.filter((entry) => entry.attributes.href === "/home");
    assert.equal(overview.length, 1);
    assert.equal(overview[0].attributes["aria-current"], "page");
    assert.equal(elements(markup, "h1")[0]?.text, "Your academic workspace");
    assert.ok(elements(markup, "p").some((entry) => entry.attributes.role === "status" && entry.text.includes("Loading course offerings")));
    assert.ok(elements(markup, "p").some((entry) => entry.attributes.role === "status" && entry.text.includes("Loading academic dates")));
  });

  check("Normal-student home shows a three-step journey and only supported study tasks", () => {
    const markup = render({ role: "STUDENT", profile: studentProfile("NORMAL", "PROCESSED"), Component: HomePage, frame: false });
    const steps = elements(markup, "ol")[0];
    assert.equal(elements(steps.markup, "li").length, 3);
    assert.equal((markup.match(/aria-current="step"/g) || []).length, 1);
    includesLink(elements(markup, "a"), "/schedule/swap-groups");
    includesLink(elements(markup, "a"), "/schedule/swap-requests");
    ["/my/wallet", "/my/academic-history", "/my/scheduling-preferences"].forEach((to) => excludesLink(elements(markup, "a"), to));
  });

  check("Unprocessed normal-student home explains assignment without offering a premature swap", () => {
    const markup = render({ role: "STUDENT", profile: studentProfile("NORMAL", "NOT_STARTED"), Component: HomePage, frame: false });
    assert.match(text(markup), /Your coordinator will assign your schedule/);
    excludesLink(elements(markup, "a"), "/schedule/swap-groups");
  });

  check("Resolved advising-student home shows four scheduling steps and the required settlement action", () => {
    const markup = render({ role: "STUDENT", profile: studentProfile("ADVISING", "AWAITING_PAYMENT_CHOICE"), Component: HomePage, frame: false });
    assert.equal(elements(elements(markup, "ol")[0].markup, "li").length, 4);
    assert.equal((markup.match(/aria-current="step"/g) || []).length, 1);
    assert.ok(elements(markup, "a").some((entry) => entry.text === "Choose settlement path" && entry.attributes.href === "/my/extra-hours-requests"));
    ["/my/wallet", "/my/academic-history", "/my/scheduling-preferences", "/my/slot-change-requests", "/my/payment-history"].forEach((to) => includesLink(elements(markup, "a"), to));
    excludesLink(elements(markup, "a"), "/schedule/swap-groups");
  });

  check("Student home exposes profile loading and recovery without inventing scheduling progress", () => {
    const loading = render({ role: "STUDENT", Component: HomePage, frame: false, auth: { studentProfileLoading: true } });
    assert.ok(elements(loading, "p").some((entry) => entry.attributes.role === "status" && entry.text.includes("Loading your semester")));
    assert.equal(elements(loading, "ol").length, 0);
    const failed = render({ role: "STUDENT", Component: HomePage, frame: false, auth: { studentProfileError: "Offline profile error" } });
    assert.match(failed, /role="alert"/);
    assert.equal(elements(failed, "button").find((entry) => entry.text === "Try again")?.attributes.type, "button");
  });

  check("Page shell provides an explicit fallback route without relying on browser history", () => {
    const markup = render({ frame: false, pathname: "/offline-details" });
    const back = elements(markup, "a").find((entry) => entry.attributes.class === "page-back-button");
    assert.equal(back?.attributes.href, "/home");
    assert.match(back.text, /Home/);
  });

  check("Page shell preserves explicit result query parameters in its return route", () => {
    const markup = render({ frame: false, props: { title: "Record", backTo: "/financial-records?status=OUTSTANDING&page=2", backLabel: "Back to results", backState: { source: "offline-results" } } });
    const back = elements(markup, "a").find((entry) => entry.attributes.class === "page-back-button");
    assert.equal(back?.attributes.href, "/financial-records?status=OUTSTANDING&page=2");
    assert.ok(back.text.endsWith("Back to results"));
  });

  for (const role of ["COORDINATOR", "ADVISOR"]) {
    check(`${role} advising-detail return link reaches the appropriate student directory`, () => {
      const markup = render({ role, frame: false, props: { title: "Student details", backTo: "/advising/students", backLabel: "Students" } });
      const back = elements(markup, "a").find((entry) => entry.attributes.class === "page-back-button");
      assert.equal(back?.attributes.href, role === "COORDINATOR" ? "/coordinator/students?studentType=ADVISING" : "/advising/students");
    });
  }

  check("Administrator shell renders authorized content and keeps a clear return link", () => {
    const markup = render({ role: "ADMINISTRATOR", frame: false, Component: AdminPageShell,
      props: { title: "Academic terms", backTo: "/admin/terms", backLabel: "Academic terms", children: h("p", null, "Authorized offline content") } });
    assert.match(text(markup), /Authorized offline content/);
    assert.equal(elements(markup, "a").find((entry) => entry.attributes.class === "page-back-button")?.attributes.href, "/admin/terms");
  });

  check("Administrator shell explains restricted access without rendering protected children for other roles", () => {
    const markup = render({ role: "ADVISOR", frame: false, pathname: "/admin/terms", Component: AdminPageShell,
      props: { title: "Academic terms", children: h("p", null, "Protected offline content") } });
    assert.equal(elements(markup, "h1")[0]?.text, "Access restricted");
    assert.ok(!text(markup).includes("Protected offline content"));
    assert.equal(elements(markup, "a").find((entry) => entry.attributes.class === "page-back-button")?.attributes.href, "/home");
  });

  console.log(`${passed} offline workspace presentation checks passed.`);
  console.log("SSR checks the collapsed launcher's native hidden markup and role-specific links; it does not establish computed visibility or accessibility-tree behavior. Browser checks still cover opening/navigation, lazy account/notification previews, logout, hover/keyboard behavior, focus, theme contrast, responsive layout, API data, persistence and return-link journeys.");
} finally {
  await vite.close();
}
