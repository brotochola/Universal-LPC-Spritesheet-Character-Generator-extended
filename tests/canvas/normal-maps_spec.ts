import m from "mithril";
import { expect } from "chai";
import { afterEach, describe, it } from "mocha-globals";
import sinon from "sinon";
import { err, ok } from "neverthrow";
import { downloadNormalMaps } from "../../sources/canvas/download.ts";
import { Download } from "../../sources/components/download/Download.ts";
import {
  downloadModelFactory,
  type DownloadModel,
} from "../../sources/models/download.ts";
import { createCatalog } from "../../sources/state/catalog.ts";
import { createState } from "../../sources/state/state.ts";

/** Names of the files the page downloads while `run` runs. */
async function downloads(run: () => Promise<void>): Promise<string[]> {
  const names: string[] = [];
  sinon.stub(URL, "createObjectURL").returns("blob:map");
  sinon.stub(URL, "revokeObjectURL");
  const nativeCreate = document.createElement.bind(document);
  sinon.stub(document, "createElement").callsFake(((tag: string) => {
    const element = nativeCreate(tag);
    if (tag === "a") {
      element.click = () => names.push((element as HTMLAnchorElement).download);
    }
    return element;
  }) as typeof document.createElement);
  await run();
  return names;
}

describe("normal and height maps", () => {
  afterEach(() => sinon.restore());

  it("downloads <name>_n.png and <name>_h.png of the spritesheet", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#c08060";
    ctx.fillRect(4, 2, 8, 12);
    const names = await downloads(() =>
      downloadNormalMaps("hero", () => ok(canvas)),
    );
    expect(names).to.deep.equal(["hero_n.png", "hero_h.png"]);
  });

  it("logs and downloads nothing without a canvas", async () => {
    const error = sinon.stub(console, "error");
    const names = await downloads(() =>
      downloadNormalMaps("hero", () =>
        err({ kind: "canvas-not-initialized" as const }),
      ),
    );
    expect(names).to.deep.equal([]);
    expect(error.called).to.equal(true);
  });

  it("the model does nothing before the renderer exists, and tracks the run", async () => {
    const { reader: catalog } = createCatalog();
    const state = createState();
    const model = downloadModelFactory.create(catalog, state);
    expect(model.normalMapsRunning).to.equal(false);
    const previous = window.canvasRenderer;
    delete (window as { canvasRenderer?: unknown }).canvasRenderer;
    try {
      await model.downloadNormalMaps();
      expect(state.normalMaps.isRunning).to.equal(false);
    } finally {
      window.canvasRenderer = previous;
    }
  });

  it("has a button in the Download panel, busy while it works", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    let calls = 0;
    const model = (running: boolean) =>
      ({
        zipDisabled: false,
        extendedAvailable: false,
        normalMapsRunning: running,
        downloadNormalMaps: async () => {
          calls++;
        },
        rotation: "rotsprite",
        rotationOptions: [],
        setRotation() {},
        saveSpritesheet() {},
        downloadCreditsTxt() {},
        downloadCreditsCsv() {},
        exportJsonToClipboard: async () => ({ kind: "unavailable" }),
        importJsonFromClipboard: async () => ({ kind: "unavailable" }),
      }) as unknown as DownloadModel;
    try {
      m.render(host, m(Download, { createModel: () => model(false) }));
      const button = host.querySelector<HTMLButtonElement>(
        "#download-normal-maps",
      )!;
      expect(button.textContent).to.equal("Normal + height maps");
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(calls).to.equal(1);
      m.render(host, m(Download, { createModel: () => model(true) }));
      const busy = host.querySelector<HTMLButtonElement>(
        "#download-normal-maps",
      )!;
      expect(busy.disabled).to.equal(true);
      expect(busy.classList.contains("is-loading")).to.equal(true);
    } finally {
      m.render(host, null);
      host.remove();
    }
  });
});
