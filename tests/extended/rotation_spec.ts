import m from "mithril";
import { expect } from "chai";
import { afterEach, describe, it } from "mocha-globals";
import sinon from "sinon";
import { Download } from "../../sources/components/download/Download.ts";
import {
  downloadModelFactory,
  type DownloadModel,
} from "../../sources/models/download.ts";
import { createCatalog } from "../../sources/state/catalog.ts";
import { createState } from "../../sources/state/state.ts";
import {
  exportStateAsJSON,
  importStateFromJSON,
} from "../../sources/state/json.ts";
import { seedCatalog } from "../browser-catalog-fixture.js";

describe("rotation method", () => {
  afterEach(() => sinon.restore());

  it("is RotSprite for a new character, and the model changes it", () => {
    const { reader: catalog, writer } = createCatalog();
    seedCatalog(writer, {});
    const state = createState();
    expect(state.extendedRotation).to.equal("rotsprite");
    const model = downloadModelFactory.create(catalog, state);
    expect(model.rotation).to.equal("rotsprite");
    const values = model.rotationOptions.map((o) => o.value);
    for (const v of ["nearest", "bilinear", "rotsprite"]) {
      expect(values).to.include(v);
    }
    model.setRotation("bilinear");
    expect(state.extendedRotation).to.equal("bilinear");
    model.setRotation("not-a-method");
    expect(state.extendedRotation).to.equal("rotsprite");
  });

  it("travels with the character JSON (and so in .lpc files)", () => {
    const { reader: catalog, writer } = createCatalog();
    seedCatalog(writer, {});
    const state = createState();
    state.extendedRotation = "nearest";
    const json = exportStateAsJSON(catalog, state, []);
    expect(JSON.parse(json).extendedRotation).to.equal("nearest");
    const other = createState();
    expect(
      importStateFromJSON(catalog, other, json)?.extendedRotation,
    ).to.equal("nearest");
    // an old file without it keeps the current choice; an unknown one falls back
    const old = JSON.stringify({
      version: 2,
      bodyType: "male",
      selections: {},
    });
    expect(importStateFromJSON(catalog, other, old)?.extendedRotation).to.equal(
      "rotsprite",
    );
    const odd = JSON.stringify({
      version: 2,
      bodyType: "male",
      selections: {},
      extendedRotation: "photoshop",
    });
    expect(importStateFromJSON(catalog, other, odd)?.extendedRotation).to.equal(
      "rotsprite",
    );
  });

  it("is a select in the Download panel when the extended actions are drawn", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const picked: string[] = [];
    const model = {
      zipDisabled: false,
      extendedAvailable: true,
      rotation: "rotsprite",
      rotationOptions: [
        { value: "nearest", label: "Nearest" },
        { value: "rotsprite", label: "RotSprite" },
      ],
      setRotation: (v: string) => picked.push(v),
      saveSpritesheet() {},
      downloadCreditsTxt() {},
      downloadCreditsCsv() {},
      exportJsonToClipboard: async () => ({ kind: "unavailable" }),
      importJsonFromClipboard: async () => ({ kind: "unavailable" }),
    } as unknown as DownloadModel;
    try {
      m.mount(host, { view: () => m(Download, { createModel: () => model }) });
      const select =
        host.querySelector<HTMLSelectElement>("#extended-rotation")!;
      expect([...select.options].map((o) => o.text)).to.deep.equal([
        "Rotation: Nearest",
        "Rotation: RotSprite",
      ]);
      expect(select.value).to.equal("rotsprite");
      select.value = "nearest";
      select.dispatchEvent(new Event("change"));
      expect(picked).to.deep.equal(["nearest"]);
    } finally {
      m.mount(host, null);
      host.remove();
    }
  });
});

describe("rotation methods in the browser", () => {
  it("every baker turns a piece and keeps its pivot on the grid", async () => {
    const { ROTATORS } = await import("../../sources/extended/rotators.ts");
    const { makeRgba } = await import("../../sources/extended/pixels.ts");
    const img = makeRgba(6, 10);
    for (let i = 0; i < img.data.length; i += 4)
      img.data.set([200, 40, 40, 255], i);
    for (const rotate of Object.values(ROTATORS)) {
      const turned = rotate!(img, 30, [3, 10]);
      expect(turned.image.width).to.be.greaterThan(6);
      expect(turned.pivot[0] % 1).to.equal(0);
      let opaque = 0;
      for (let i = 3; i < turned.image.data.length; i += 4)
        if (turned.image.data[i] > 0) opaque++;
      expect(opaque).to.be.greaterThan(40);
    }
  });
});
