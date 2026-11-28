import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** Where the app opens the viewer ("View in Pixi"), next to index.html. */
export const EXTENDED_VIEWER_URL = "extended-viewer.html";
const SOURCE = path.join("tools", "extended-viewer", "index.html");

/**
 * Publishes the Pixi v8 reader page (`tools/extended-viewer/index.html`) next to the app as
 * `extended-viewer.html`, byte for byte: the page shows its own reader source, so it must not be
 * bundled or minified. Dev serves it from disk; build emits it as an asset.
 */
export function vitePluginExtendedViewer(): Plugin {
  let root = process.cwd();
  return {
    name: "extended-viewer",
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "").split("?")[0];
        if (!pathname.endsWith(`/${EXTENDED_VIEWER_URL}`)) return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(fs.readFileSync(path.join(root, SOURCE)));
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: EXTENDED_VIEWER_URL,
        source: fs.readFileSync(path.join(root, SOURCE), "utf8"),
      });
    },
  };
}
