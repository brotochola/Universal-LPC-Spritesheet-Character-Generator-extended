import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** Where the app opens the benchmark ("Benchmark" in the Download panel), next to index.html. */
export const VIEWER_BENCH_URL = "viewer-bench.html";
const HTML = path.join("scripts", "profile", "viewer-bench.html");
/** The page's module, as the HTML names it (a root-relative path, served as is by Vite dev). */
export const VIEWER_BENCH_ENTRY = "/scripts/profile/viewer-bench-ui.ts";

/** The page with its module script pointed at `src`. */
export function viewerBenchHtml(html: string, src: string): string {
  const tag = `src="${VIEWER_BENCH_ENTRY}"`;
  if (!html.includes(tag)) throw new Error(`${HTML} has no <script ${tag}>`);
  return html.replace(tag, `src="${src}"`);
}

/**
 * Publishes the Pixi reader benchmark (`scripts/profile/viewer-bench.html`) next to the app as
 * `viewer-bench.html`. Dev serves the HTML from disk and Vite transforms its TypeScript module;
 * build bundles that module as a chunk of its own and emits the HTML pointing at it. The page is
 * kept out of the app's HTML pipeline (no metadata preloads, no critical CSS).
 */
export function vitePluginViewerBench(): Plugin {
  let root = process.cwd();
  let build = false;
  let chunk = "";
  return {
    name: "viewer-bench",
    configResolved(config) {
      root = config.root;
      build = config.command === "build";
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "").split("?")[0];
        if (!pathname.endsWith(`/${VIEWER_BENCH_URL}`)) return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(fs.readFileSync(path.join(root, HTML)));
      });
    },
    buildStart() {
      if (!build) return;
      chunk = this.emitFile({
        type: "chunk",
        id: path.join(root, VIEWER_BENCH_ENTRY),
        name: "viewer-bench",
      });
    },
    generateBundle() {
      if (!chunk) return;
      this.emitFile({
        type: "asset",
        fileName: VIEWER_BENCH_URL,
        source: viewerBenchHtml(
          fs.readFileSync(path.join(root, HTML), "utf8"),
          `./${this.getFileName(chunk)}`,
        ),
      });
    },
  };
}
