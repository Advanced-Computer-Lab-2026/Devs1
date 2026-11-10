import { readFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { normalizePath } from "vite";

// Derive preloading hints from the existing routes, rather than maintaining a
// second set of URL patterns. This does not change routing or authorization.
export function collectLazyRoutes(source) {
  const imports = [...source.matchAll(/const (\w+) = lazy\(\(\) => import\("([^"]+)"\)\);/g)]
    .map(([, name, module]) => ({ name, module }));
  const routes = [];
  for (const [, path, element] of source.matchAll(/<Route path="([^"]+)" element=\{([^\n]+)/g)) {
    const page = imports.find(entry => new RegExp(`<${entry.name}(?:\\s|/|>)`).test(element))
      // This wrapper redirects Coordinators and renders the Advisor directory.
      || (element.includes("<AdvisingDirectory") && imports.find(entry => entry.name === "AdvisingStudentsPage"));
    if (page) routes.push({ path, module: page.module });
  }
  return routes;
}

export default function workspacePreloadManifest() {
  let root;
  let base;
  return {
    name: "workspace-preload-manifest",
    configResolved(config) { root = config.root; base = config.base; },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (request.url?.split("?", 1)[0] !== `${base}workspace-preload.json`) return next();
        try {
          const routes = collectLazyRoutes(await readFile(resolve(root, "src/App.jsx"), "utf8"));
          const manifest = Object.fromEntries(routes.map(route => [route.path, [
            `src/${route.module.replace(/^\.\//, "")}${extname(route.module) ? "" : ".jsx"}`,
          ]]));
          response.setHeader("Content-Type", "application/json");
          response.setHeader("Cache-Control", "no-store");
          response.end(JSON.stringify(manifest));
        } catch (error) { next(error); }
      });
    },
    async generateBundle(_options, bundle) {
      const app = resolve(root, "src/App.jsx");
      const routes = collectLazyRoutes(await readFile(app, "utf8"));
      const chunks = Object.values(bundle).filter(entry => entry.type === "chunk");
      const manifest = {};
      for (const route of routes) {
        const modulePath = resolve(dirname(app), route.module + (extname(route.module) ? "" : ".jsx"));
        const chunk = chunks.find(entry => entry.facadeModuleId && normalizePath(entry.facadeModuleId) === normalizePath(modulePath));
        if (!chunk) this.error(`Missing workspace chunk for ${route.path}`);
        const files = new Set();
        const visit = file => {
          if (files.has(file) || !file.endsWith(".js")) return;
          files.add(file);
          for (const dependency of bundle[file]?.imports || []) visit(dependency);
        };
        visit(chunk.fileName);
        manifest[route.path] = [...files];
      }
      this.emitFile({ type: "asset", fileName: "workspace-preload.json", source: JSON.stringify(manifest) });
    },
  };
}
