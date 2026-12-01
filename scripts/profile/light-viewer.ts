/**
 * The "Luz 2.5D" page: a few copies of one character, each in its own action and
 * direction, standing on a floor in the world projection and lit by a flashlight that
 * follows the mouse (wheel or Q / E turn its cone). Reads `?png=&json=&normal=&height=`
 * (Download → Luz 2.5D) or files: a `.lpc`, or the ZIP's PNG + JSON + the two maps.
 *
 * @see tools/extended/README.md#lit-viewer-luz-25d
 */

import {
  type ExtendedDirection,
  type ExtendedDocument,
  resolveExtendedDocument,
} from "../../sources/extended/format.ts";
import { decodeLpc } from "../../sources/extended/lpc-file.ts";
import { PROJECTION_A, PROJECTION_B } from "../../sources/extended/relief.ts";
import { DIRECTIONS } from "./gpu-crowd-pack.ts";
import { GPU_VARIANTS, GpuCrowd, GpuStage } from "./gpu-crowd.ts";
import {
  DEFAULT_LIGHT,
  LitCharacter,
  LitRenderer,
  type LightParams,
} from "./gpu-light.ts";

const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");
const overlay = $<HTMLCanvasElement>("overlay");
const status = $<HTMLDivElement>("status");
const query = new URLSearchParams(location.search);
/** Screen pixels per world pixel. */
const ZOOM = Number(query.get("zoom") ?? 3);
const SPACING = 72;

type Slot = { action: string; dir: ExtendedDirection };
const DEFAULT_SLOTS: Slot[] = [
  { action: "idle", dir: "down" },
  { action: "walk", dir: "right" },
  { action: "fall_forward", dir: "right" },
  { action: "fall_forward", dir: "down" },
  { action: "blast_fly", dir: "right" },
];

const light: LightParams = {
  ...DEFAULT_LIGHT,
  color: [...DEFAULT_LIGHT.color],
  ambient: [...DEFAULT_LIGHT.ambient],
};
let loaded: {
  character: LitCharacter;
  crowd: GpuCrowd;
  doc: ExtendedDocument;
} | null = null;
let slots: Slot[] = [];
const stage = new GpuStage(canvas);
const renderer = new LitRenderer(stage);
const clock0 = performance.now();
const now = (): number => performance.now() - clock0;

function resize(): void {
  canvas.width = overlay.width = Math.max(1, Math.floor(innerWidth / ZOOM));
  canvas.height = overlay.height = Math.max(1, Math.floor(innerHeight / ZOOM));
  renderer.setView(0, 0, canvas.width, canvas.height);
  if (loaded) place();
}

/** Puts the copies in a row in the middle of the view, playing their slots from now. */
function place(): void {
  if (!loaded) return;
  const { character, crowd } = loaded;
  crowd.count = 0;
  const n = slots.length;
  const x0 = Math.round(canvas.width / 2 - ((n - 1) * SPACING) / 2 - 32);
  const y = Math.round(canvas.height * 0.55 - 62);
  const t = now();
  slots.forEach((s, i) => {
    const dir = character.base.packed.clipIndex.has(`${s.action}/${s.dir}`)
      ? s.dir
      : "down";
    crowd.add(x0 + i * SPACING, y, s.action, dir, t);
  });
  crowd.flush();
}

function slotUi(doc: ExtendedDocument): void {
  const box = $("slots");
  box.textContent = "";
  const actions = Object.keys(doc.actions);
  slots.forEach((s, i) => {
    const row = document.createElement("div");
    row.className = "slot";
    const a = document.createElement("select");
    for (const id of actions) a.add(new Option(doc.actions[id].label, id));
    a.value = s.action;
    const d = document.createElement("select");
    for (const dir of DIRECTIONS) d.add(new Option(dir, dir));
    d.value = s.dir;
    const change = (): void => {
      slots[i] = { action: a.value, dir: d.value as ExtendedDirection };
      place();
    };
    a.onchange = change;
    d.onchange = change;
    row.append(a, d);
    box.append(row);
  });
}

function slider(
  label: string,
  min: number,
  max: number,
  step: number,
  get: () => number,
  set: (v: number) => void,
): void {
  const row = document.createElement("label");
  const input = document.createElement("input");
  const out = document.createElement("output");
  Object.assign(input, { type: "range", min, max, step, value: get() });
  out.value = String(get());
  input.oninput = () => {
    set(Number(input.value));
    out.value = input.value;
  };
  row.append(label, input, out);
  $("controls").append(row);
}

const hex = (c: readonly number[]): string =>
  "#" +
  c
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

/** A colour picker that writes into `target` (0..1 RGB). */
function colour(label: string, target: [number, number, number]): void {
  const row = document.createElement("label");
  const input = document.createElement("input");
  input.type = "color";
  input.value = hex(target);
  input.oninput = () => {
    for (let k = 0; k < 3; k++)
      target[k] = parseInt(input.value.slice(1 + 2 * k, 3 + 2 * k), 16) / 255;
  };
  row.append(label, input);
  $("controls").append(row);
}

function toggle(
  label: string,
  get: () => boolean,
  set: (v: boolean) => void,
): void {
  const row = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = get();
  input.onchange = () => set(input.checked);
  row.append(label, input);
  $("controls").append(row);
}

function controls(): void {
  slider(
    "Height",
    5,
    300,
    1,
    () => light.z,
    (v) => (light.z = v),
  );
  slider(
    "Range",
    100,
    1500,
    10,
    () => light.range,
    (v) => (light.range = v),
  );
  slider(
    "Intensity",
    0,
    6,
    0.1,
    () => light.intensity,
    (v) => (light.intensity = v),
  );
  slider(
    "Ambient",
    0,
    4,
    0.05,
    () => light.ambientLevel,
    (v) => (light.ambientLevel = v),
  );
  slider(
    "Aperture",
    5,
    90,
    1,
    () => Math.round((light.half * 180) / Math.PI),
    (v) => (light.half = (v * Math.PI) / 180),
  );
  slider(
    "Edge",
    0,
    1,
    0.05,
    () => light.coneSoft,
    (v) => (light.coneSoft = v),
  );
  slider(
    "Specular",
    0,
    2,
    0.05,
    () => light.spec,
    (v) => (light.spec = v),
  );
  slider(
    "Shininess",
    1,
    200,
    1,
    () => light.shininess,
    (v) => (light.shininess = v),
  );
  slider(
    "Soft shadow",
    0,
    4,
    0.25,
    () => light.soft,
    (v) => (light.soft = v),
  );
  colour("Colour", light.color);
  colour("Ambient col.", light.ambient);
  toggle(
    "Floor shadows",
    () => light.floorShadows,
    (v) => (light.floorShadows = v),
  );
  toggle(
    "Body shadows",
    () => light.spriteShadows,
    (v) => (light.spriteShadows = v),
  );
  const row = document.createElement("label");
  const view = document.createElement("select");
  ["lit", "normals", "height", "light only"].forEach((t, i) =>
    view.add(new Option(t, String(i))),
  );
  view.value = query.get("view") ?? "0";
  light.view = Number(view.value);
  view.onchange = () => (light.view = Number(view.value));
  row.append("View", view);
  $("controls").append(row);
}

async function bitmap(src: Blob | string, raw = false): Promise<ImageBitmap> {
  const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
  return createImageBitmap(
    blob,
    raw ? { premultiplyAlpha: "none", colorSpaceConversion: "none" } : {},
  );
}

async function load(
  file: unknown,
  png: Blob | string,
  normal: Blob | string,
  height: Blob | string,
): Promise<void> {
  const doc = resolveExtendedDocument(file); // version 2 or 3
  const [image, n, h] = await Promise.all([
    bitmap(png),
    bitmap(normal, true),
    bitmap(height, true),
  ]);
  const character = new LitCharacter(stage, doc, image, {
    normal: n,
    height: h,
  });
  const crowd = new GpuCrowd(character.base, 32, GPU_VARIANTS["gpu-tex"]);
  loaded = { character, crowd, doc };
  slots = DEFAULT_SLOTS.filter((s) => doc.actions[s.action]);
  if (!slots.length)
    slots = [{ action: Object.keys(doc.actions)[0], dir: "down" }];
  slotUi(doc);
  place();
  status.textContent = "";
}

async function fromFiles(files: File[]): Promise<void> {
  const lpc = files.find((f) => f.name.endsWith(".lpc"));
  if (lpc) {
    const { doc, png, maps } = await decodeLpc(await lpc.arrayBuffer());
    if (!maps)
      throw new Error("This .lpc has no lighting maps: export it again");
    const blob = (b: Uint8Array): Blob =>
      new Blob([b as BlobPart], { type: "image/png" });
    await load(
      doc as unknown as ExtendedDocument,
      blob(png),
      blob(maps.normal),
      blob(maps.height),
    );
    return;
  }
  const json = files.find((f) => f.name.endsWith(".json"));
  if (!json)
    throw new Error("Pick a .lpc, or the PNG, JSON and maps of the ZIP");
  const doc = JSON.parse(await json.text()) as ExtendedDocument;
  const maps = doc.meta.maps;
  const byName = (name: string | undefined): File => {
    const f = files.find((x) => x.name === name);
    if (!f) throw new Error(`Missing ${name ?? "a map"} (meta.maps)`);
    return f;
  };
  await load(
    doc,
    byName(doc.meta.image),
    byName(maps?.normal),
    byName(maps?.height),
  );
}

$<HTMLInputElement>("files").onchange = (e) => {
  const files = [...((e.target as HTMLInputElement).files ?? [])];
  fromFiles(files).catch((err: Error) => (status.textContent = err.message));
};

// the light: its floor point under the mouse; wheel or Q / E turn the cone
canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect();
  const wx =
    ((e.clientX - r.left) / r.width) * renderer.view.w + renderer.view.x;
  const wy =
    ((e.clientY - r.top) / r.height) * renderer.view.h + renderer.view.y;
  light.x = wx;
  light.y = wy / PROJECTION_A;
});
canvas.addEventListener(
  "wheel",
  (e) => {
    light.dir += Math.sign(e.deltaY) * 0.12;
    e.preventDefault();
  },
  { passive: false },
);
addEventListener("keydown", (e) => {
  if (e.key === "q" || e.key === "Q") light.dir -= 0.12;
  if (e.key === "e" || e.key === "E") light.dir += 0.12;
});

function drawLight(): void {
  const ctx = overlay.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const bx = light.x - renderer.view.x;
  const by = light.y * PROJECTION_A - renderer.view.y;
  const bh = by - PROJECTION_B * light.z;
  ctx.strokeStyle = "rgba(255,243,196,0.5)";
  ctx.beginPath();
  ctx.moveTo(bx + 0.5, by);
  ctx.lineTo(bx + 0.5, bh);
  ctx.stroke();
  ctx.fillStyle = "#fff3c4";
  ctx.fillRect(bx - 1, bh - 1, 3, 3);
}

function frame(): void {
  if (loaded) {
    loaded.crowd.flush();
    renderer.render(now(), loaded.character, loaded.crowd, light);
  }
  drawLight();
  requestAnimationFrame(frame);
}

addEventListener("resize", resize);
resize();
light.x = canvas.width / 2 - 60;
light.y = (canvas.height * 0.62) / PROJECTION_A;
light.dir = -Math.PI / 2;
light.half = (80 * Math.PI) / 180;
controls();
requestAnimationFrame(frame);

const files = ["png", "json", "normal", "height"].map((k) => query.get(k));
if (files.every(Boolean)) {
  const [png, json, normal, height] = files as string[];
  status.textContent = "Loading…";
  fetch(json)
    .then((r) => r.json() as Promise<ExtendedDocument>)
    .then((doc) => load(doc, png, normal, height))
    .catch((err: Error) => (status.textContent = err.message));
} else status.textContent = "Open a .lpc, or the ZIP's PNG + JSON + maps";
