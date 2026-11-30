import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** Where the app opens the benchmark ("Luz 2.5D" in the Download panel), next to index.html. */
export const LIGHT_VIEWER_URL = "light-viewer.html";
const HTML = path.join("scripts", "profile", "light-viewer.html");
/** The page's module, as the HTML names it (a root-relative path, served as is by Vite dev). */
export const LIGHT_VIEWER_ENTRY = "/scripts/profile/light-viewer.ts";

/** The page with its module script pointed at `src`. */
export function lightViewerHtml(html: string, src: string): string {
  const tag = `src="${LIGHT_VIEWER_ENTRY}"`;
  if (!html.includes(tag)) throw new Error(`${HTML} has no <script ${tag}>`);
  return html.replace(tag, `src="${src}"`);
}

/**
 * Publishes the lit 2.5D viewer (`scripts/profile/light-viewer.html`) next to the app as
 * `light-viewer.html`. Dev serves the HTML from disk and Vite transforms its TypeScript module;
 * build bundles that module as a chunk of its own and emits the HTML pointing at it. The page is
 * kept out of the app's HTML pipeline (no metadata preloads, no critical CSS).
 */
export function vitePluginLightViewer(): Plugin {
  let root = process.cwd();
  let build = false;
  let chunk = "";
  return {
    name: "light-viewer",
    configResolved(config) {
      root = config.root;
      build = config.command === "build";
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "").split("?")[0];
        if (!pathname.endsWith(`/${LIGHT_VIEWER_URL}`)) return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(fs.readFileSync(path.join(root, HTML)));
      });
    },
    buildStart() {
      if (!build) return;
      chunk = this.emitFile({
        type: "chunk",
        id: path.join(root, LIGHT_VIEWER_ENTRY),
        name: "light-viewer",
      });
    },
    generateBundle() {
      if (!chunk) return;
      this.emitFile({
        type: "asset",
        fileName: LIGHT_VIEWER_URL,
        source: lightViewerHtml(
          fs.readFileSync(path.join(root, HTML), "utf8"),
          `./${this.getFileName(chunk)}`,
        ),
      });
    },
  };
}
