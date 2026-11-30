import m from "mithril";
import { expect } from "chai";
import { afterEach, describe, it } from "mocha-globals";
import sinon from "sinon";
import {
  atlasPngBytes,
  currentLpcFile,
} from "../../sources/extended/export.ts";
import { decodeLpc, encodeLpc } from "../../sources/extended/lpc-file.ts";
import {
  setExtendedRender,
  type ExtendedRenderState,
} from "../../sources/extended/state.ts";
import { resetOffscreenCanvasStateForTests } from "../../sources/canvas/renderer.ts";
import { Download } from "../../sources/components/download/Download.ts";
import {
  downloadModelFactory,
  type DownloadModel,
} from "../../sources/models/download.ts";
import { createCatalog } from "../../sources/state/catalog.ts";
import { createState } from "../../sources/state/state.ts";
import { seedCatalog } from "../browser-catalog-fixture.js";

/** A canvas filled with `colours` distinct opaque colours, one per pixel. */
function canvasWith(colours: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = Math.ceil(colours / 32);
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  for (let i = 0; i < colours; i++) {
    img.data.set([i & 255, i >> 8, 7, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** The PNG colour type (IHDR byte 25): 3 indexed, 6 RGBA. */
const colourType = (png: Uint8Array) => png[25];

/** Smallest render the document builder accepts: one action, no pieces. */
function fakeRender(canvas: HTMLCanvasElement): ExtendedRenderState {
  const frames = [{ t: 100, layers: [] }];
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

const CHARACTER = {
  version: 2,
  bodyType: "female",
  selections: {},
  selectedAnimation: "idle",
};

describe(".lpc character file", () => {
  afterEach(() => {
    sinon.restore();
    setExtendedRender(null);
    resetOffscreenCanvasStateForTests();
  });

  it("writes the atlas as an indexed PNG only when the pixels fit a palette", async () => {
    expect(colourType(await atlasPngBytes(canvasWith(40)))).to.equal(3);
    expect(colourType(await atlasPngBytes(canvasWith(300)))).to.equal(6);
  });

  it("holds the export and the editor configuration of the current character", async () => {
    const { reader: catalog, writer } = createCatalog();
    seedCatalog(writer, {});
    const state = createState();
    expect(await currentLpcFile(catalog, state)).to.equal(null);

    setExtendedRender(fakeRender(canvasWith(40)));
    state.bodyType = "male";
    const bytes = await currentLpcFile(catalog, state);
    const { doc, png, character } = await decodeLpc(bytes!);
    expect(doc.format).to.equal("lpc-extended");
    expect(Object.keys(doc.actions as object)).to.deep.equal(["fall"]);
    expect([...png.subarray(1, 4)]).to.deep.equal([80, 78, 71]); // "PNG"
    expect(colourType(png)).to.equal(3);
    expect(character?.bodyType).to.equal("male");
    expect(character?.version).to.equal(2);
    expect(character).to.not.have.property("layers");
  });

  it("downloads as character_<body>_<time>.lpc", async () => {
    const { reader: catalog, writer } = createCatalog();
    seedCatalog(writer, {});
    const state = createState();
    state.bodyType = "male";
    sinon.stub(URL, "createObjectURL").returns("blob:lpc");
    sinon.stub(URL, "revokeObjectURL");
    const names: string[] = [];
    const nativeCreate = document.createElement.bind(document);
    sinon.stub(document, "createElement").callsFake(((tag: string) => {
      const element = nativeCreate(tag);
      if (tag === "a") {
        element.click = () =>
          names.push((element as HTMLAnchorElement).download);
      }
      return element;
    }) as typeof document.createElement);

    const model = downloadModelFactory.create(catalog, state);
    await model.downloadLpc(); // nothing rendered yet: nothing to download
    expect(names).to.deep.equal([]);
    setExtendedRender(fakeRender(canvasWith(40)));
    await model.downloadLpc();
    expect(names).to.have.length(1);
    expect(names[0]).to.match(/^character_male_.+\.lpc$/);
  });

  it("opens a .lpc file in the editor, editable", async () => {
    const { reader: catalog, writer } = createCatalog();
    seedCatalog(writer, {});
    const state = createState();
    sinon.stub(console, "error");
    const model = downloadModelFactory.create(catalog, state);
    const png = Uint8Array.from([137, 80, 78, 71]);
    const file = async (character?: Record<string, unknown>) =>
      new Blob([
        (await encodeLpc({
          doc: { format: "lpc-extended" },
          png,
          character,
        })) as BlobPart,
      ]);

    expect(await model.openLpc(await file(CHARACTER))).to.deep.equal({
      kind: "success",
    });
    expect(state.bodyType).to.equal("female");
    expect(state.selectedAnimation).to.equal("idle");

    const bare = await model.openLpc(await file());
    expect(bare.kind).to.equal("failure");
    expect(String((bare as { error: unknown }).error)).to.match(/no character/);
    const junk = await model.openLpc(new Blob(["not a character"]));
    expect(junk.kind).to.equal("failure");
  });

  it("has a download button and an open button in the Download panel", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const alerts: string[] = [];
    sinon.stub(window, "alert").callsFake(((text: string) => {
      alerts.push(text);
    }) as never);
    sinon.stub(console, "error");
    let downloads = 0;
    const downloadLpc = async () => {
      downloads++;
    };
    const opened: File[] = [];
    const openLpc = async (file: File) => {
      opened.push(file);
      return opened.length === 1
        ? { kind: "success" }
        : { kind: "failure", error: new Error("x") };
    };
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
      downloadLpc,
      openLpc,
    } as unknown as DownloadModel;
    try {
      m.mount(host, { view: () => m(Download, { createModel: () => model }) });
      host.querySelector<HTMLButtonElement>("#download-lpc")!.click();
      expect(downloads).to.equal(1);

      const input = host.querySelector<HTMLInputElement>("#open-lpc")!;
      expect(input.accept).to.equal(".lpc");
      const choose = async (name: string) => {
        const files = new DataTransfer();
        files.items.add(new File(["x"], name));
        input.files = files.files;
        input.dispatchEvent(new Event("change"));
        await new Promise((resolve) => setTimeout(resolve, 0));
      };
      await choose("guard.lpc");
      expect(opened[0].name).to.equal("guard.lpc");
      expect(alerts.at(-1)).to.equal("Character loaded!");
      expect(input.value).to.equal(""); // the same file can be chosen again
      await choose("broken.lpc");
      expect(alerts.at(-1)).to.match(/Failed to open the \.lpc file/);
      // closing the picker without a file does nothing
      input.dispatchEvent(new Event("change"));
      expect(opened).to.have.length(2);
    } finally {
      m.mount(host, null);
      host.remove();
    }
  });
});
