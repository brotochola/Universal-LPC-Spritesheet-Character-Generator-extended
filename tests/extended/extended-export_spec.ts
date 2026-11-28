import { expect } from "chai";
import { describe, it, afterEach } from "mocha-globals";
import sinon, { type SinonSpy } from "sinon";
import {
  EXTENDED_VIEWER_URL,
  extendedExportFiles,
  isExtendedExportAvailable,
  extendedViewerUrl,
  openExtendedViewer,
} from "../../sources/extended/export.ts";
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
