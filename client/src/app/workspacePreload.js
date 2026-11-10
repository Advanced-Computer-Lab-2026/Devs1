import { createWorkspacePreloader } from "./workspacePreloader";

const assetUrl = file => new URL(`${import.meta.env.BASE_URL}${file}`, window.location.origin).href;
const preload = createWorkspacePreloader(async () => {
  const response = await fetch(assetUrl("workspace-preload.json"), { cache: "no-store" });
  if (!response.ok) throw new Error("Workspace preload manifest unavailable.");
  return response.json();
}, (file, retry) => {
  const link = document.createElement("link");
  link.rel = "modulepreload";
  link.href = assetUrl(file);
  link.crossOrigin = "";
  link.addEventListener("error", () => { link.remove(); retry(); }, { once: true });
  document.head.append(link);
});

export function preloadWorkspaceLink(event) {
  // Vite serves transformed JS modules in development and hashed chunks in
  // production. Neither is evaluated here. Respect limited connections.
  const connection = navigator.connection;
  if (connection?.saveData || ["slow-2g", "2g"].includes(connection?.effectiveType)) return;
  const link = event.target.closest?.("a[href]");
  if (!link || link.contains(event.relatedTarget) || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
  const target = new URL(link.href, window.location.href);
  if (target.origin !== window.location.origin || target.pathname === window.location.pathname) return;
  void preload(target.pathname);
}
