import { matchPath } from "react-router-dom";

// Download/parse JS only. Unlike import(), modulepreload does not evaluate page
// modules, activate their CSS, mount components, or run their API effects.
export function createWorkspacePreloader(loadManifest, preloadFile) {
  let manifest;
  const files = new Set();
  return async pathname => {
    try {
      manifest ||= Promise.resolve().then(loadManifest).catch(error => {
        manifest = undefined;
        throw error;
      });
      const routes = await manifest;
      const path = pathname.split(/[?#]/, 1)[0];
      const pattern = Object.keys(routes).find(pattern => matchPath(pattern, path));
      if (!pattern) return false;
      for (const file of routes[pattern]) {
        if (!/\.(?:m?js|jsx)$/.test(file) || files.has(file)) continue;
        files.add(file);
        preloadFile(file, () => files.delete(file));
      }
      return true;
    } catch {
      // A speculative download must never interrupt the current page.
      return false;
    }
  };
}
