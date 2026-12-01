import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toFileDocument } from "../../../sources/extended/document.ts";
import {
  EXTENDED_FORMAT_VERSION,
  resolveExtendedDocument,
  type ExtendedDocument,
} from "../../../sources/extended/format.ts";

const none = { up: [], left: [], down: [], right: [] };
const doc = {
  format: "lpc-extended",
  version: 2,
  meta: {
    image: "a.png",
    size: { w: 1, h: 1 },
    cell: 64,
    bodyType: "male",
    generator: "t",
  },
  pieces: {},
  frames: {
    walk_down_0: [{ p: "walk_down_0.body" }],
    walk_down_1: [{ p: "walk_down_1.body" }, { p: "walk_down_1.head" }],
  },
  actions: {
    shoot: {
      label: "Shoot",
      loop: false,
      source: "extended",
      directions: {
        ...none,
        down: [
          // the same drawing as LPC's walk_down_1: shares its frame
          {
            t: 60,
            layers: [{ p: "walk_down_1.body" }, { p: "walk_down_1.head" }],
          },
          {
            t: 80,
            layers: [{ y: 1, p: "gun", x: 2 }],
            points: { muzzle: [50, 30] },
            events: ["fire"],
          },
          // same layers and points as the previous step (keys in another order)
          {
            t: 90,
            layers: [{ p: "gun", x: 2, y: 1 }],
            points: { muzzle: [50, 30] },
          },
        ],
      },
    },
    walk: {
      label: "Walk",
      loop: true,
      source: "lpc",
      directions: {
        ...none,
        down: [
          {
            t: 125,
            layers: [{ p: "walk_down_1.body" }, { p: "walk_down_1.head" }],
          },
        ],
      },
    },
  },
  credits: [],
} as unknown as ExtendedDocument;

test("version 3: frames once, LPC names first, actions as steps", () => {
  const file = toFileDocument(doc);
  assert.equal(file.version, EXTENDED_FORMAT_VERSION);
  assert.equal(EXTENDED_FORMAT_VERSION, 3);
  assert.deepEqual(Object.keys(file.frames), [
    "walk_down_0",
    "walk_down_1",
    "shoot_down_1",
  ]);
  assert.deepEqual(file.frames.shoot_down_1, {
    layers: [{ p: "gun", x: 2, y: 1 }],
    points: { muzzle: [50, 30] },
  });
  assert.deepEqual(file.actions.shoot.directions.down, [
    { f: "walk_down_1", t: 60 },
    { f: "shoot_down_1", t: 80, events: ["fire"] },
    { f: "shoot_down_1", t: 90 },
  ]);
  assert.deepEqual(file.actions.walk.directions.down, [
    { f: "walk_down_1", t: 125 },
  ]);
});

test("readers resolve version 3 and still read version 2", () => {
  const resolved = resolveExtendedDocument(
    JSON.parse(JSON.stringify(toFileDocument(doc))),
  );
  const steps = resolved.actions.shoot.directions.down;
  assert.deepEqual(steps[1], {
    t: 80,
    layers: [{ p: "gun", x: 2, y: 1 }],
    points: { muzzle: [50, 30] },
    events: ["fire"],
  });
  assert.deepEqual(resolved.frames.walk_down_0, [{ p: "walk_down_0.body" }]);
  // a v2 file (frames inline) passes as it is
  const v2 = resolveExtendedDocument(JSON.parse(JSON.stringify(doc)));
  assert.deepEqual(v2.actions, JSON.parse(JSON.stringify(doc.actions)));
  assert.throws(
    () =>
      resolveExtendedDocument({
        ...doc,
        frames: {},
        actions: { a: { directions: { down: [{ f: "nope", t: 1 }] } } },
      }),
    /unknown frame nope/,
  );
});

test("the Pixi reader resolves version 3 the same way", () => {
  const html = readFileSync(
    new URL("../../../tools/extended-viewer/index.html", import.meta.url),
    "utf8",
  );
  const start = html.indexOf("function resolveDocument(file)");
  const end = html.indexOf("/** The files of a ZIP", start);
  const resolveDocument = new Function(
    `${html.slice(start, end)}; return resolveDocument;`,
  )() as (file: unknown) => unknown;
  const file = JSON.parse(JSON.stringify(toFileDocument(doc)));
  assert.deepEqual(
    JSON.parse(JSON.stringify(resolveDocument(file))),
    JSON.parse(JSON.stringify(resolveExtendedDocument(file))),
  );
});
