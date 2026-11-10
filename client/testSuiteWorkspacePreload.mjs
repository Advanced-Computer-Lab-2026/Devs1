import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { collectLazyRoutes } from "./build/workspacePreloadManifest.mjs";
import { createWorkspacePreloader } from "./src/app/workspacePreloader.js";
import { createServer } from "vite";

let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };

await check("Preload coverage is derived from every existing lazy route, including the directory wrapper", async () => {
  const source = await readFile(new URL("./src/App.jsx", import.meta.url), "utf8");
  const routes = collectLazyRoutes(source);
  const lazyNames = [...source.matchAll(/const (\w+) = lazy\(/g)].map(match => match[1]);
  for (const name of lazyNames) {
    const imported = source.match(new RegExp(`const ${name} = lazy\\(\\(\\) => import\\("([^"]+)"\\)`))[1];
    assert(routes.some(route => route.module === imported), `Missing ${name}`);
  }
  assert.equal(routes.find(route => route.path === "/advising/students").module, "./pages/AdvisingStudentsPage");
  assert.equal(routes.find(route => route.path === "/coordinator/standard-schedules/new").module, "./pages/StandardScheduleFormPage");
  assert.equal(routes.find(route => route.path === "/admin/course-offerings/:offeringId/edit").module, "./pages/CourseOfferingFormPage");
  assert(!routes.some(route => ["/login", "/home", "*"].includes(route.path)));
});

await check("Concurrent intentions share the manifest and only preload JS files once", async () => {
  let reads = 0;
  const files = [];
  const preload = createWorkspacePreloader(async () => {
    reads++;
    return { "/students": ["assets/students.js", "assets/shared.js", "assets/styles.css"], "/profile": ["assets/profile.js", "assets/shared.js"] };
  }, file => files.push(file));
  assert.deepEqual(await Promise.all([preload("/students"), preload("/students?search=omar"), preload("/profile")] ), [true, true, true]);
  assert.equal(reads, 1);
  assert.deepEqual(files, ["assets/students.js", "assets/shared.js", "assets/profile.js"]);
});

await check("Dynamic routes, aliases and unknown paths do not preload unrelated workspaces", async () => {
  const files = [];
  const preload = createWorkspacePreloader(async () => ({ "/templates/new": ["form.js"], "/templates/:id": ["details.js"], "/admin/students": ["students.js"], "/coordinator/students": ["students.js"] }), file => files.push(file));
  assert.equal(await preload("/templates/new"), true);
  assert.equal(await preload("/templates/123#details"), true);
  assert.equal(await preload("/admin/students"), true);
  assert.equal(await preload("/coordinator/students"), true);
  assert.equal(await preload("/templates/123/unrecognized"), false);
  assert.deepEqual(files, ["form.js", "details.js", "students.js"]);
});

await check("Failed manifest fetch is harmless and a later intention retries", async () => {
  let attempts = 0;
  const files = [];
  const preload = createWorkspacePreloader(async () => {
    if (++attempts === 1) throw new Error("Offline");
    return { "/students": ["students.js"] };
  }, file => files.push(file));
  assert.equal(await preload("/students"), false);
  assert.equal(await preload("/students"), true);
  assert.equal(attempts, 2);
  assert.deepEqual(files, ["students.js"]);
});

await check("A failed speculative JS request can retry without evaluating any page module", async () => {
  let calls = 0;
  let failed;
  const preload = createWorkspacePreloader(async () => ({ "/students": ["students.js"] }), (_file, retry) => { calls++; failed = retry; });
  await preload("/students");
  failed();
  await preload("/students");
  assert.equal(calls, 2);
});

await check("Vite development serves route hints as transformed-JS URLs without evaluating pages", async () => {
  const server = await createServer({ root: fileURLToPath(new URL(".", import.meta.url)),
    logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
  try {
    await server.listen();
    const response = await fetch(`http://127.0.0.1:${server.httpServer.address().port}/workspace-preload.json`);
    assert.equal(response.status, 200);
    const manifest = await response.json();
    assert.deepEqual(manifest["/coordinator/advisors"], ["src/pages/AdvisorMembershipPage.jsx"]);
    const files = [];
    const preload = createWorkspacePreloader(async () => manifest, file => files.push(file));
    assert.equal(await preload("/coordinator/advisors"), true);
    assert.deepEqual(files, ["src/pages/AdvisorMembershipPage.jsx"]);
  } finally { await server.close(); }
});

console.log(`${passed} workspace preload checks passed. No browser, API or database used.`);
