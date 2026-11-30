import m from "mithril";
import { expect } from "chai";
import { describe, it, afterEach } from "mocha-globals";
import sinon, { type SinonSpy } from "sinon";
import {
  EXTENDED_VIEWER_URL,
  VIEWER_BENCH_URL,
  extendedExportFiles,
  isExtendedExportAvailable,
  extendedViewerUrl,
  openExtendedViewer,
  openViewerBench,
  viewerBenchUrl,
} from "../../sources/extended/export.ts";
import { Download } from "../../sources/components/download/Download.ts";
import {
  downloadModelFactory,
  type DownloadModel,
} from "../../sources/models/download.ts";
import { createCatalog } from "../../sources/state/catalog.ts";
import { createState } from "../../sources/state/state.ts";
import {
  setExtendedRender,
  type ExtendedRenderState,
} from "../../sources/extended/state.ts";
import {
  initCanvas,
  resetOffscreenCanvasStateForTests,
} from "../../sources/canvas/renderer.ts";

/** Smallest render the document builder accepts: one action, no pieces. */
function fakeRender(): ExtendedRenderState {
  const frames = [{ t: 100, layers: [] }];
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const actions = {
    fall: {
      label: "Fall",
      loop: false,
      directions: { up: frames, left: frames, down: frames, right: frames },
    },
  };
  return {
    region: {
      bodyType: "male",
      canvas,
      bakedHeight: 0,
      atlas: {
        canvas,
        pieces: {},
        frames: {},
        actions,
        order: ["fall"],
        stats: { frames: 0, whole: 0, images: 0 },
      },
      order: ["fall"],
      actions,
      baked: {},
      pieces: {},
      sheetPieces: {},
      parts: {},
      credits: [],
    },
    offsetY: 64,
    sheetWidth: 64,
    sheetHeight: 65,
  } as unknown as ExtendedRenderState;
}

type FakeTab = { location: { href: string }; close: SinonSpy };

describe("extended export: View in Pixi", () => {
  afterEach(() => {
    sinon.restore();
    setExtendedRender(null);
    resetOffscreenCanvasStateForTests();
  });

  it("builds a viewer URL that carries the name, PNG and JSON", () => {
    const url = extendedViewerUrl("male character", "blob:a/1", "blob:a/2");
    expect(url.startsWith(`${EXTENDED_VIEWER_URL}?`)).to.equal(true);
    const query = new URLSearchParams(url.split("?")[1]);
    expect(query.get("name")).to.equal("male character");
    expect(query.get("png")).to.equal("blob:a/1");
    expect(query.get("json")).to.equal("blob:a/2");
  });

  it("is available only for the body type of the render, once its atlas is built", () => {
    expect(isExtendedExportAvailable("male")).to.equal(false);
    const render = fakeRender();
    setExtendedRender(render);
    expect(isExtendedExportAvailable("male")).to.equal(true);
    expect(isExtendedExportAvailable("female")).to.equal(false);
    setExtendedRender({ ...render, region: { ...render.region, atlas: null } });
    expect(isExtendedExportAvailable("male")).to.equal(false);
  });

  it("closes the tab it opened when there is nothing to show", async () => {
    const tab: FakeTab = { location: { href: "" }, close: sinon.spy() };
    sinon.stub(window, "open").returns(tab as unknown as Window);
    await openExtendedViewer("x");
    expect(tab.close.calledOnce).to.equal(true);
    expect(tab.location.href).to.equal("");
  });

  it("opens the viewer with the current PNG and JSON as blob URLs", async () => {
    initCanvas();
    setExtendedRender(fakeRender());
    const files = await extendedExportFiles();
    expect(files?.png.type).to.equal("image/png");
    expect(JSON.parse(files!.json).actions.fall.label).to.equal("Fall");

    const tab: FakeTab = { location: { href: "" }, close: sinon.spy() };
    const open = sinon.stub(window, "open").returns(tab as unknown as Window);
    await openExtendedViewer("male character");
    expect(open.calledOnce).to.equal(true);
    expect(open.args[0]).to.deep.equal(["", "_blank"]);
    const query = new URLSearchParams(tab.location.href.split("?")[1]);
    expect(query.get("png")).to.match(/^blob:/);
    const doc = await (await fetch(query.get("json")!)).json();
    expect(doc.format).to.equal("lpc-extended");

    // a blocked popup falls back to opening the URL directly; old blob URLs are released
    open.restore();
    const fallback = sinon.stub(window, "open").returns(null);
    await openExtendedViewer("again");
    expect(fallback.callCount).to.equal(2);
    expect(String(fallback.args[1][0])).to.match(/^extended-viewer\.html\?/);
  });
});

describe("extended export: Benchmark", () => {
  afterEach(() => {
    sinon.restore();
    setExtendedRender(null);
    resetOffscreenCanvasStateForTests();
  });

  it("builds a benchmark URL with the export, the spritesheet and its baked rows", () => {
    const url = viewerBenchUrl(
      "male character",
      { png: "blob:a/1", json: "blob:a/2", sheet: "blob:a/3" },
      { ids: ["shotgun_walk", "shotgun_run"], y: 5760 },
    );
    expect(url.startsWith(`${VIEWER_BENCH_URL}?`)).to.equal(true);
    const query = new URLSearchParams(url.split("?")[1]);
    expect(query.get("name")).to.equal("male character");
    expect(query.get("png")).to.equal("blob:a/1");
    expect(query.get("json")).to.equal("blob:a/2");
    expect(query.get("sheet")).to.equal("blob:a/3");
    expect(query.get("baked")).to.equal("shotgun_walk,shotgun_run");
    expect(query.get("bakedY")).to.equal("5760");
    // no baked rows is said, not left out: the page would guess otherwise
    const none = viewerBenchUrl(
      "x",
      { png: "a", json: "b", sheet: "c" },
      { ids: [], y: 3456 },
    );
    expect(new URLSearchParams(none.split("?")[1]).get("baked")).to.equal("");
  });

  it("closes the tab it opened when there is no extended render", async () => {
    const tab: FakeTab = { location: { href: "" }, close: sinon.spy() };
    sinon.stub(window, "open").returns(tab as unknown as Window);
    await openViewerBench("x");
    expect(tab.close.calledOnce).to.equal(true);
    expect(tab.location.href).to.equal("");
  });

  it("opens the benchmark with the PNG, the JSON and the spritesheet as blob URLs", async () => {
    initCanvas();
    const render = fakeRender();
    setExtendedRender({
      ...render,
      region: {
        ...render.region,
        baked: {
          fall: {
            up: { y: 0, frames: 1 },
            left: { y: 64, frames: 1 },
            down: { y: 128, frames: 1 },
            right: { y: 192, frames: 1 },
          },
        },
      },
    });
    const tab: FakeTab = { location: { href: "" }, close: sinon.spy() };
    const open = sinon.stub(window, "open").returns(tab as unknown as Window);
    await openViewerBench("male character");
    expect(open.args[0]).to.deep.equal(["", "_blank"]);
    expect(tab.location.href.startsWith(`${VIEWER_BENCH_URL}?`)).to.equal(true);
    const query = new URLSearchParams(tab.location.href.split("?")[1]);
    expect(query.get("name")).to.equal("male character");
    expect(query.get("baked")).to.equal("fall");
    expect(query.get("bakedY")).to.equal("64");
    const sheet = await (await fetch(query.get("sheet")!)).blob();
    expect(sheet.type).to.equal("image/png");
    const doc = await (await fetch(query.get("json")!)).json();
    expect(doc.format).to.equal("lpc-extended");
    expect(query.get("png")).to.match(/^blob:/);

    // opening it again releases the previous files
    const revoke = sinon.spy(URL, "revokeObjectURL");
    await openViewerBench("again");
    expect(revoke.args.map((a) => String(a[0]))).to.include(
      query.get("sheet")!,
    );
  });

  it("has a Benchmark button after View in Pixi, wired to the model", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    let benchmarks = 0;
    const model = {
      zipDisabled: false,
      extendedAvailable: true,
      saveSpritesheet() {},
      downloadCreditsTxt() {},
      downloadCreditsCsv() {},
      exportJsonToClipboard: async () => ({ kind: "unavailable" }),
      importJsonFromClipboard: async () => ({ kind: "unavailable" }),
      rotation: "rotsprite",
      rotationOptions: [{ value: "rotsprite", label: "RotSprite" }],
      setRotation() {},
      openViewerBench: async () => {
        benchmarks++;
      },
    } as unknown as DownloadModel;
    try {
      m.render(host, m(Download, { createModel: () => model }));
      const button =
        host.querySelector<HTMLButtonElement>("#open-viewer-bench")!;
      expect(button.textContent).to.equal("Benchmark");
      const viewer = [...host.querySelectorAll("button")].find(
        (b) => b.textContent === "View in Pixi",
      )!;
      expect(
        viewer.compareDocumentPosition(button) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).to.not.equal(0);
      button.click();
      expect(benchmarks).to.equal(1);

      m.render(
        host,
        m(Download, {
          createModel: () => ({ ...model, extendedAvailable: false }),
        }),
      );
      expect(host.querySelector("#open-viewer-bench")).to.equal(null);
    } finally {
      m.render(host, null);
      host.remove();
    }

    // the factory's command opens the page for the state's body type
    const tab: FakeTab = { location: { href: "" }, close: sinon.spy() };
    sinon.stub(window, "open").returns(tab as unknown as Window);
    const { reader: catalog } = createCatalog();
    await downloadModelFactory.create(catalog, createState()).openViewerBench();
    expect(tab.close.calledOnce).to.equal(true); // no render: nothing to show
  });
});
