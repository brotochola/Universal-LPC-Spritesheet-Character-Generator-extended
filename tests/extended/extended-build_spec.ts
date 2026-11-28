import { expect } from "chai";
import { describe, it, beforeEach, afterEach } from "mocha-globals";
import {
  buildExtendedRegion,
  createGroupSheets,
  groupBandY,
  supportsExtended,
  actionDurations,
} from "../../sources/extended/build.ts";
import { drawExtendedFrame } from "../../sources/extended/draw.ts";
import { buildExtendedDocument } from "../../sources/extended/document.ts";
import {
  extendedCredits,
  getExtendedRender,
  isExtendedActionsEnabled,
  setExtendedActionsEnabled,
  setExtendedRender,
} from "../../sources/extended/state.ts";
import { loadImage } from "../../sources/canvas/load-image.ts";
import { ANIMATION_OFFSETS } from "../../sources/state/constants.ts";
import { buildAtlas, standardFrames } from "../../sources/extended/atlas.ts";
import {
  fillGaps,
  makeRgba,
  type Rgba,
} from "../../sources/extended/pixels.ts";
import { layerMap, seamPatch } from "../../sources/extended/seams.ts";
import type { PieceSource } from "../../sources/extended/draw.ts";

/**
 * Draw the real base body/head sheets like the renderer does: into the group
 * bands, and composited (body, then head) into a standard sheet.
 */
async function drawBase(
  sheets: ReturnType<typeof createGroupSheets>,
): Promise<HTMLCanvasElement> {
  const standard = document.createElement("canvas");
  standard.width = 832;
  standard.height = 54 * 64;
  const ctx = standard.getContext("2d")!;
  for (const anim of sheets.animations) {
    const y = groupBandY(sheets, anim)!;
    const body = await loadImage(`spritesheets/body/bodies/male/${anim}.png`);
    const head = await loadImage(
      `spritesheets/head/heads/human/male/${anim}.png`,
    );
    sheets.canvases.body.getContext("2d")!.drawImage(body, 0, y);
    sheets.canvases.head.getContext("2d")!.drawImage(head, 0, y);
    const offset = ANIMATION_OFFSETS[anim as keyof typeof ANIMATION_OFFSETS];
    ctx.drawImage(body, 0, offset);
    ctx.drawImage(head, 0, offset);
  }
  return standard;
}

describe("extended actions", function () {
  // every definition is cut and composed, twice in some tests: slow when instrumented
  this.timeout(10_000);
  beforeEach(() => setExtendedActionsEnabled(true));
  afterEach(() => setExtendedActionsEnabled(false));

  it("is enabled only through the bootstrap switch and for male/female", () => {
    expect(isExtendedActionsEnabled()).to.equal(true);
    expect(supportsExtended("male")).to.equal(true);
    expect(supportsExtended("female")).to.equal(true);
    expect(supportsExtended("child")).to.equal(false);
    setExtendedActionsEnabled(false);
    expect(isExtendedActionsEnabled()).to.equal(false);
  });

  it("keeps one band per standard animation", () => {
    const sheets = createGroupSheets("male", 832);
    expect(sheets.animations).to.deep.equal(Object.keys(ANIMATION_OFFSETS));
    expect(sheets.canvases.body.height).to.equal(
      sheets.animations.length * 256,
    );
    // the head group split again into hair and face, band for band
    expect(sheets.parts.hair.height).to.equal(sheets.canvases.head.height);
    expect(sheets.parts.face.width).to.equal(832);
    expect(groupBandY(sheets, "walk")).to.be.a("number");
    expect(groupBandY(sheets, "watering")).to.equal(null);
    expect(createGroupSheets("child", 832).animations).to.deep.equal([]);
  });

  it("returns null for a body type without extended actions", async () => {
    const sheets = createGroupSheets("child", 832);
    expect(await buildExtendedRegion("child", sheets, 832)).to.equal(null);
  });

  it("bakes every action row and packs the pieces below them", async () => {
    const sheets = createGroupSheets("male", 832);
    await drawBase(sheets);
    const region = await buildExtendedRegion("male", sheets, 832);
    expect(region).to.not.equal(null);
    const r = region!;
    expect(r.order).to.deep.equal([
      "shotgun_walk",
      "shotgun_run",
      "shotgun_shoot",
      "shotgun_aim",
      "shotgun_aim_walk",
      "shotgun_aim_back",
      "shotgun_butt",
      "m16_walk",
      "m16_run",
      "m16_shoot",
      "m16_aim",
      "m16_aim_walk",
      "m16_aim_back",
      "m16_butt",
      "ak47_walk",
      "ak47_run",
      "ak47_shoot",
      "ak47_aim",
      "ak47_aim_walk",
      "ak47_aim_back",
      "ak47_butt",
      "pistol_walk",
      "pistol_run",
      "pistol_shoot",
      "pistol_aim",
      "pistol_aim_walk",
      "pistol_aim_back",
      "pistol_whip",
      "revolver_walk",
      "revolver_run",
      "revolver_shoot",
      "revolver_aim",
      "revolver_aim_walk",
      "revolver_aim_back",
      "revolver_whip",
      "fall_forward",
      "fall_backward",
      "die_blown",
      "die_shot_gut",
      "die_shot_knockback",
      "die_shot_spin",
      "walk_look_up",
      "walk_look_left",
      "walk_look_down",
      "walk_look_right",
      "run_look_up",
      "run_look_left",
      "run_look_down",
      "run_look_right",
      "idle_look_up",
      "idle_look_left",
      "idle_look_down",
      "idle_look_right",
      "phone_look_idle",
      "phone_idle",
      "phone_look_walk",
      "phone_walk",
      "hands_up",
      "kneel_hands_up",
      "radio",
      "point",
      "hit_front",
      "hit_back",
      "thumbs_up",
      "flip_off",
      "talk",
      "guard",
      "jab",
      "cross",
      "kick",
      "shove",
      "baton_strike",
      "bag_walk",
      "bag_idle",
      "panic_run",
      "cower",
      "hurt_walk",
      "blast_launch",
      "blast_fly",
      "blast_land",
    ]);
    // the falls are compositions of frames already in the sheet: no baked rows, no copies
    expect(r.baked.fall_forward).to.equal(undefined);
    expect(r.baked.fall_backward).to.equal(undefined);
    // aiming and the melee strikes have no baked rows either (not even the shotgun's)
    for (const id of [
      "shotgun_aim",
      "shotgun_butt",
      "m16_aim_walk",
      "pistol_whip",
    ]) {
      expect(r.baked[id]).to.equal(undefined);
    }
    // the aimed upper body is cut at the waist, so it rides the walk legs
    expect(r.pieces["shoot_right_10.aim-arms"]).to.not.equal(undefined);
    expect(r.pieces["shoot_right_4.aim-torso"]).to.not.equal(undefined);
    expect(r.sheetPieces["1h_slash_right_2"].rect).to.deep.equal([
      128, 3136, 64, 64,
    ]);
    expect(r.sheetPieces.hurt_5.rect).to.deep.equal([320, 1280, 64, 64]);
    expect(r.sheetPieces.idle_right_0.rect).to.deep.equal([0, 1600, 64, 64]);
    expect(r.pieces["jump_down_4.body"]).to.not.equal(undefined);
    expect(r.pieces["hurt_2.head"]).to.not.equal(undefined);
    expect(r.pieces.hurt_5).to.equal(undefined);
    expect(r.baked.shotgun_walk.up.y).to.equal(0);
    expect(r.baked.shotgun_shoot.right.y).to.equal(11 * 64);
    expect(r.bakedHeight).to.equal(12 * 64);
    expect(r.canvas.height).to.be.greaterThan(12 * 64);
    expect(r.pieces.shotgun.rect[1]).to.be.at.least(12 * 64);
    expect(r.pieces["walk_down_1.lower"]).to.not.equal(undefined);
    expect(r.credits.length).to.be.greaterThan(0);
    expect(r.atlas).to.equal(null); // no standard sheet given
    // something opaque was baked in the first walk frame
    const px = r.canvas.getContext("2d")!.getImageData(0, 0, 64, 64).data;
    let opaque = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 0) opaque++;
    expect(opaque).to.be.greaterThan(100);
    expect(actionDurations(r.actions.shotgun_shoot).length).to.equal(
      r.actions.shotgun_shoot.directions.right.length,
    );
  });

  it("exports every drawing once and rebuilds every standard frame exactly", async () => {
    const sheets = createGroupSheets("male", 832);
    const standard = await drawBase(sheets);
    const r = (await buildExtendedRegion("male", sheets, 832, standard))!;
    const atlas = r.atlas!;
    expect(atlas.order.slice(0, r.order.length)).to.deep.equal(r.order);
    for (const id of ["walk", "run", "hurt", "idle", "sit", "1h_backslash"]) {
      expect(atlas.order.includes(id)).to.equal(true);
    }
    expect(atlas.stats.whole).to.equal(0);
    expect(atlas.stats.frames).to.equal(standardFrames().length);
    // far smaller than the standard sheet it replaces
    expect(
      atlas.canvas.width * atlas.canvas.height < (832 * 54 * 64) / 2,
    ).to.equal(true);

    // a head that only bobs is stored once per direction
    const walkHeads = new Set(
      Object.entries(atlas.pieces)
        .filter(([name]) => /^walk_\w+_\d\.head$/.test(name))
        .map(([, p]) => p.rect.join(",")),
    );
    expect(walkHeads.size <= 8).to.equal(true);
    // run uses the legs the shotgun run is built from
    expect(
      atlas.actions.run.directions.down[0].layers.map((l) => l.p),
    ).to.include("run_down_0.lower");
    expect(
      atlas.actions.shotgun_run.directions.down
        .flatMap((f) => f.layers.map((l) => l.p))
        .some((p) => p.endsWith(".lower")),
    ).to.equal(true);
    // a rotated whole frame became its parts, each with the same rotation
    const tipped = atlas.actions.fall_forward.directions.right[4].layers;
    expect(tipped.length).to.be.greaterThan(1);
    expect(tipped.every((l) => l.r === 90)).to.equal(true);
    // the mirrored side: same drawings, sx -1 and turned the other way
    const mirroredSide = atlas.actions.fall_forward.directions.left[5].layers;
    expect(mirroredSide.every((l) => l.sx === -1 && l.r === -90)).to.equal(
      true,
    );

    // every standard frame, drawn from the atlas, equals the standard sheet
    const sources: Record<string, PieceSource> = {};
    for (const [name, p] of Object.entries(atlas.pieces)) {
      sources[name] = { image: atlas.canvas, ...p };
    }
    const cell = document.createElement("canvas");
    cell.width = cell.height = 64;
    const ctx = cell.getContext("2d", { willReadFrequently: true })!;
    const sheet = standard
      .getContext("2d")!
      .getImageData(0, 0, standard.width, standard.height);
    let checked = 0;
    for (const frame of standardFrames()) {
      const layers = (atlas.frames[frame.name] ?? []).map((p) => ({ p }));
      ctx.clearRect(0, 0, 64, 64);
      drawExtendedFrame(ctx, { t: 1, layers }, sources, 0, 0);
      const got = ctx.getImageData(0, 0, 64, 64).data;
      let diff = 0;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const g = (y * 64 + x) * 4;
          const s = ((frame.y + y) * sheet.width + frame.x + x) * 4;
          for (let c = 0; c < 4; c++)
            if (got[g + c] !== sheet.data[s + c]) diff++;
        }
      }
      expect(`${frame.name}: ${diff}`).to.equal(`${frame.name}: 0`);
      checked++;
    }
    expect(checked).to.equal(standardFrames().length);
    // the standing frame no action plays is still there
    expect(atlas.frames.walk_down_0.length).to.be.greaterThan(0);

    setExtendedRender({
      region: r,
      offsetY: 3456,
      sheetWidth: 832,
      sheetHeight: 3456 + r.bakedHeight,
    });
    expect(getExtendedRender()?.region).to.equal(r);
    expect(extendedCredits("male")[0].fileName).to.match(/\.png$/);
    expect(extendedCredits("female")).to.deep.equal([]);
    const doc = buildExtendedDocument(getExtendedRender()!, "x.png")!;
    expect(doc.format).to.equal("lpc-extended");
    expect(doc.version).to.equal(2);
    expect(doc.meta.image).to.equal("x.png");
    expect(doc.meta.size).to.deep.equal({
      w: atlas.canvas.width,
      h: atlas.canvas.height,
    });
    expect(Object.keys(doc.actions)).to.deep.equal(atlas.order);
    expect(doc.actions.shotgun_walk.source).to.equal("extended");
    expect(doc.actions.pistol_whip.source).to.equal("extended");
    expect(doc.actions.m16_butt.directions.right[3].events).to.deep.equal([
      "hit",
    ]);
    expect(doc.actions.walk.source).to.equal("lpc");
    expect(doc.pieces).to.equal(atlas.pieces);
    expect(doc.frames.walk_down_0).to.deep.equal(
      atlas.frames.walk_down_0.map((p) => ({ p })),
    );
    setExtendedRender({
      ...getExtendedRender()!,
      region: { ...r, atlas: null },
    });
    expect(buildExtendedDocument(getExtendedRender()!, "x.png")).to.equal(null);
  });

  it("bakes turned layers into pre-turned pieces unless the method is nearest", async () => {
    const sheets = createGroupSheets("male", 832);
    const standard = await drawBase(sheets);
    const turnedLayers = (r: Awaited<ReturnType<typeof buildExtendedRegion>>) =>
      r!
        .atlas!.order.slice(0, r!.order.length)
        .flatMap((id) =>
          Object.values(r!.atlas!.actions[id].directions).flatMap((frames) =>
            frames.flatMap((f) => f.layers),
          ),
        )
        .filter((l) => l.r && l.r % 90 !== 0);
    const nearest = await buildExtendedRegion(
      "male",
      sheets,
      832,
      standard,
      "nearest",
    );
    expect(nearest!.rotation).to.equal("nearest");
    expect(turnedLayers(nearest).length).to.be.greaterThan(0);
    const fall = nearest!.atlas!.actions.fall_forward.directions.right[2];
    expect(fall.layers.every((l) => l.r === 55)).to.equal(true);

    const baked = await buildExtendedRegion(
      "male",
      sheets,
      832,
      standard,
      "rotsprite",
    );
    expect(baked!.rotation).to.equal("rotsprite");
    // no layer is turned by other than a quarter turn any more
    expect(turnedLayers(baked)).to.deep.equal([]);
    const tipped = baked!.atlas!.actions.fall_forward.directions.right[2];
    expect(tipped.layers.length).to.equal(fall.layers.length);
    expect(tipped.layers.every((l) => l.p.endsWith("@rotsprite55"))).to.equal(
      true,
    );
    // quarter turns are left to the reader, exact as they are
    const lying = baked!.atlas!.actions.fall_forward.directions.right[4];
    expect(lying.layers.every((l) => l.r === 90)).to.equal(true);
    // the turned guns of the baked rows are pre-turned too
    expect(
      Object.keys(baked!.atlas!.pieces).some((n) =>
        /^shotgun.*@rotsprite/.test(n),
      ),
    ).to.equal(true);
  });

  it("splits frames outside the groups into a rest layer or keeps them whole", () => {
    const bands = Object.keys(ANIMATION_OFFSETS);
    const empty = () => makeRgba(9 * 64, bands.length * 256);
    const groups = {
      head: empty(),
      headBack: empty(),
      body: empty(),
      gear: empty(),
      gearBack: empty(),
    };
    const standard = makeRgba(9 * 64, 54 * 64);
    const put = (img: Rgba, x: number, y: number, px: number[]) =>
      img.data.set(px, (y * img.width + x) * 4);
    const walkDown = ANIMATION_OFFSETS.walk + 2 * 64;
    const band = bands.indexOf("walk") * 256 + 2 * 64;
    for (const f of [1, 2]) {
      for (let y = 30; y < 60; y++)
        for (let x = 24; x < 40; x++) {
          put(groups.body, f * 64 + x, band + y, [30, 30, 200, 255]);
          put(standard, f * 64 + x, walkDown + y, [30, 30, 200, 255]);
        }
    }
    put(standard, 64 + 10, walkDown + 10, [1, 2, 3, 255]); // a weapon pixel
    put(standard, 128 + 30, walkDown + 40, [9, 9, 9, 100]); // translucent over the body
    const atlas = buildAtlas({
      standard,
      groups,
      bandY: (a) => (bands.includes(a) ? bands.indexOf(a) * 256 : null),
      regionImage: null,
      regionPieces: {},
      framePieces: {},
      extendedActions: [],
    });
    expect(atlas.frames.walk_down_1).to.deep.equal([
      "walk_down_1.body",
      "walk_down_1.rest",
    ]);
    expect(atlas.frames.walk_down_2).to.deep.equal(["walk_down_2"]);
    expect(atlas.stats).to.deep.equal({ frames: 2, whole: 1, images: 3 });
    expect(atlas.pieces["walk_down_1.rest"].at).to.deep.equal([10, 10]);
  });

  it("closes gaps inside cut pieces and seams between pieces", () => {
    // a 9x3 strip with a 2-px gap: closed with the nearest colour
    const strip = makeRgba(9, 3);
    for (const x of [0, 1, 2, 5, 6, 7, 8]) {
      strip.data.set([200, 10, 10, 255], (1 * 9 + x) * 4);
    }
    strip.data.set([10, 200, 10, 255], (1 * 9 + 5) * 4);
    const filled = fillGaps(strip, 2);
    expect([
      ...filled.data.subarray((1 * 9 + 3) * 4, (1 * 9 + 3) * 4 + 4),
    ]).to.deep.equal([200, 10, 10, 255]);
    expect([
      ...filled.data.subarray((1 * 9 + 4) * 4, (1 * 9 + 4) * 4 + 4),
    ]).to.deep.equal([10, 200, 10, 255]);
    expect(filled.data[(0 * 9 + 3) * 4 + 3]).to.equal(0); // the outline is not grown
    expect(fillGaps(strip, 1).data[(1 * 9 + 3) * 4 + 3]).to.equal(0);

    // two body pieces with a 1-px seam between them, and a gun that is not body
    const block = (w: number, h: number) => {
      const img = makeRgba(w, h);
      for (let i = 0; i < w * h; i++) img.data.set([90, 60, 40, 255], i * 4);
      return img;
    };
    const pieces = {
      "a.head": {
        image: block(4, 4),
        at: [10, 10] as [number, number],
        pivot: [2, 2] as [number, number],
      },
      "b.body": {
        image: block(4, 4),
        at: [15, 10] as [number, number],
        pivot: [2, 2] as [number, number],
      },
      "c.turned": {
        image: block(2, 2),
        at: [30, 30] as [number, number],
        pivot: [1, 1] as [number, number],
      },
    };
    const layers = [
      { p: "a.head" },
      { p: "b.body" },
      { p: "c.turned", r: 180, sx: -1 },
      { p: "gun" },
      { p: "x", r: 45 },
    ];
    const map = layerMap(layers, pieces);
    expect(map[11 * 64 + 12]).to.equal(0);
    expect(map[11 * 64 + 16]).to.equal(1);
    expect(map[30 * 64 + 30]).to.equal(2);
    // a turned piece maps through its rotation (a 2x1 bar turned 90 degrees
    // around its left pixel stands upright)
    const bar = layerMap([{ p: "bar", r: 90 }], {
      bar: { image: block(2, 1), at: [40, 40], pivot: [0.5, 0.5] },
    });
    expect(bar[40 * 64 + 40]).to.equal(0);
    expect(bar[41 * 64 + 40]).to.equal(0);
    expect(bar[40 * 64 + 41]).to.equal(-1);
    expect(
      layerMap([{ p: "a.head", sx: 0 }], pieces).every((v) => v === -1),
    ).to.equal(true);
    // pieces cut from one frame and drawn the same way keep its gaps; moved,
    // one of them is a different piece
    const sameFrame = {
      "f.torso": {
        image: block(4, 4),
        at: [10, 40] as [number, number],
        pivot: [22, -8] as [number, number],
        source: "walk_down_1",
      },
      "f.arm": {
        image: block(4, 4),
        at: [15, 40] as [number, number],
        pivot: [17, -8] as [number, number],
        source: "walk_down_1",
      },
    };
    const kept = layerMap([{ p: "f.torso" }, { p: "f.arm" }], sameFrame);
    expect(kept[41 * 64 + 16]).to.equal(0);
    const moved = layerMap([{ p: "f.torso" }, { p: "f.arm", y: 1 }], sameFrame);
    expect(moved[42 * 64 + 16]).to.equal(1);
    const composite = makeRgba(64, 64);
    for (let i = 0; i < 64 * 64; i++) {
      if (map[i] >= 0) composite.data.set([90, 60, 40, 255], i * 4);
    }
    composite.data.set([1, 1, 1, 255], (20 * 64 + 20) * 4); // a gun pixel, no layer
    const patch = seamPatch(composite, map)!;
    expect(patch.data[(11 * 64 + 14) * 4 + 3]).to.equal(255); // the seam
    expect(patch.data[(11 * 64 + 9) * 4 + 3]).to.equal(0); // outside
    expect(seamPatch(makeRgba(64, 64), map)).to.equal(null);
  });

  it("draws layers with position, rotation, scale and alpha", () => {
    const src = document.createElement("canvas");
    src.width = src.height = 4;
    const sctx = src.getContext("2d")!;
    sctx.fillStyle = "#ff0000";
    sctx.fillRect(0, 0, 4, 4);
    const dest = document.createElement("canvas");
    dest.width = dest.height = 64;
    const ctx = dest.getContext("2d")!;
    drawExtendedFrame(
      ctx,
      {
        t: 100,
        layers: [
          { p: "sq", x: 10, y: 20 },
          { p: "sq", x: 30, y: 30, r: 90, sx: -1, sy: 2, a: 0.5 },
          { p: "missing" },
        ],
      },
      { sq: { image: src, rect: [0, 0, 4, 4], at: [0, 0], pivot: [2, 2] } },
      0,
      0,
    );
    const at = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data;
    expect(at(11, 21)[0]).to.equal(255);
    expect(at(5, 5)[3]).to.equal(0);
    const a = at(32, 32)[3]; // half alpha
    expect(a > 120 && a < 135).to.equal(true);
  });
});
