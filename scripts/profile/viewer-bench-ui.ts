/**
 * The page around the benchmark engine (`viewer-bench-page.ts`): loads the characters the
 * URL names (Download → Benchmark passes blob: URLs) or the files picked, runs the
 * scenarios chosen with Start, fills the results table and copies them as JSON or Markdown.
 * `window.viewerBench` is the engine plus `ready` (the URL's characters loaded) and `run()`,
 * for the headless runner (`viewer-bench.ts`).
 *
 * @see tools/extended/README.md#benchmark
 */

import {
  viewerBench as engine,
  type CharacterInput,
} from "./viewer-bench-page.ts";
import {
  BENCH_MODES,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_ACTIONS,
  DEFAULT_COUNTS,
  DEFAULT_MODES,
  EXTRA_COUNTS,
  FILTERS,
  GPU_LABELS,
  GPU_METHODS,
  MODE_LABELS,
  MOVEMENTS,
  RUN_LENGTHS,
  charactersFromQuery,
  gpuStaticNotes,
  isBaked,
  list,
  markdownTables,
  movesOf,
  ms,
  rendererName,
  resultCells,
  resultHeadings,
  resultUnits,
  sortedScenarios,
  trimNote,
  type BenchMode,
  type BenchResults,
  type Filter,
  type GpuMethod,
  type LoadResult,
  type Movement,
  type RunLength,
  type ScenarioResult,
} from "./viewer-bench-shared.ts";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

const query = new URLSearchParams(location.search);
const readerUrl = query.get("reader") ?? "extended-viewer.html";
let results: BenchResults | null = null;
let running = false;

function setStatus(text: string, error = false): void {
  const status = $("status");
  status.textContent = text;
  status.classList.toggle("error", error);
}

function fail(error: unknown): void {
  console.error(error);
  setStatus(error instanceof Error ? error.message : String(error), true);
}

function checkbox(
  parent: HTMLElement,
  name: string,
  value: string,
  label: string,
  checked: boolean,
): void {
  const input = Object.assign(document.createElement("input"), {
    type: "checkbox",
    name,
    value,
    checked,
  });
  const wrap = document.createElement("label");
  wrap.append(input, label);
  parent.appendChild(wrap);
}

function checked(name: string): string[] {
  return [
    ...document.querySelectorAll<HTMLInputElement>(
      `input[name="${name}"]:checked`,
    ),
  ].map((i) => i.value);
}

// ---- options ---------------------------------------------------------------------

function fillCounts(): void {
  const wanted = query.has("counts")
    ? list(query.get("counts") ?? "").map(Number)
    : [...DEFAULT_COUNTS];
  const offered = [...new Set([...DEFAULT_COUNTS, ...EXTRA_COUNTS, ...wanted])]
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b);
  for (const n of offered)
    checkbox($("counts"), "count", String(n), String(n), wanted.includes(n));
}

function fillModes(): void {
  const wanted = query.has("modes")
    ? list(query.get("modes") ?? "")
    : [...DEFAULT_MODES];
  for (const mode of BENCH_MODES)
    checkbox(
      $("modes"),
      "mode",
      mode,
      MODE_LABELS[mode],
      wanted.includes(mode),
    );
}

/** The actions every loaded character has, the default ones checked. */
function fillActions(load: LoadResult | null): void {
  const box = $("actions");
  box.querySelectorAll("label, span").forEach((el) => el.remove());
  const [first, ...rest] = load?.characters ?? [];
  if (!first) {
    box.appendChild(
      Object.assign(document.createElement("span"), {
        className: "muted",
        textContent: "(load a character)",
      }),
    );
    return;
  }
  const shared = first.actions.filter((id) =>
    rest.every((c) => c.actions.includes(id)),
  );
  const wanted = query.has("actions")
    ? list(query.get("actions") ?? "")
    : [...DEFAULT_ACTIONS];
  const defaults = shared.filter((id) => wanted.includes(id));
  const on = defaults.length ? defaults : shared.slice(0, 1);
  for (const id of shared) checkbox(box, "action", id, id, on.includes(id));
}

function fillSelects(): void {
  const length = query.get("length");
  if (length && length in RUN_LENGTHS)
    $<HTMLSelectElement>("length").value = length;
  const filter = query.get("filter");
  if (filter && (FILTERS as readonly string[]).includes(filter))
    $<HTMLSelectElement>("filter").value = filter;
  const gpu = query.get("gpu");
  if (gpu && (GPU_METHODS as readonly string[]).includes(gpu))
    $<HTMLSelectElement>("gpu").value = gpu;
  const move = query.get("move");
  if (move && (MOVEMENTS as readonly string[]).includes(move))
    $<HTMLSelectElement>("movement").value = move;
  const seed = Number.parseInt(query.get("seed") ?? "", 10);
  if (seed > 0) $<HTMLInputElement>("seed").value = String(seed);
}

export type RunOptions = {
  counts: number[];
  modes: BenchMode[];
  actions: string[];
  length: RunLength;
  filter: Filter;
  gpu: GpuMethod;
  seed: number;
  /** Still, walking, or each scenario both ways (default still). */
  movement?: Movement;
};

function options(): RunOptions {
  return {
    counts: checked("count").map(Number),
    modes: checked("mode") as BenchMode[],
    actions: checked("action"),
    length: $<HTMLSelectElement>("length").value as RunLength,
    filter: $<HTMLSelectElement>("filter").value as Filter,
    gpu: $<HTMLSelectElement>("gpu").value as GpuMethod,
    movement: $<HTMLSelectElement>("movement").value as Movement,
    seed: Math.max(
      1,
      Number.parseInt($<HTMLInputElement>("seed").value, 10) || 1,
    ),
  };
}

function updateEstimate(): void {
  const o = options();
  const { warmup, frames } = RUN_LENGTHS[o.length];
  const scenarios =
    o.counts.length * o.modes.length * movesOf(o.movement ?? "still").length;
  const seconds = (scenarios * (warmup + frames)) / 60;
  $("estimate").textContent = scenarios
    ? `${scenarios} scenarios × ${warmup + frames} frames: about ${Math.ceil(seconds)} s at 60 Hz, longer when a frame takes more than 16 ms.`
    : "Pick at least one character count and one mode.";
  updateStart();
}

function updateStart(): void {
  const o = options();
  const ready = Boolean(safeInfo()?.characters.length);
  $<HTMLButtonElement>("start").disabled =
    running ||
    !ready ||
    !o.counts.length ||
    !o.modes.length ||
    !o.actions.length;
  $<HTMLButtonElement>("stop").disabled = !running;
  for (const id of [
    "add",
    "clear",
    "pick-lpc",
    "pick-png",
    "pick-json",
    "pick-sheet",
  ])
    $<HTMLButtonElement | HTMLInputElement>(id).disabled = running;
}

function safeInfo(): LoadResult | null {
  try {
    return engine.info();
  } catch {
    return null;
  }
}

// ---- characters ------------------------------------------------------------------

function showCharacters(load: LoadResult): void {
  const ul = $("characters");
  ul.innerHTML = "";
  if (load.characters.length === 0) {
    ul.innerHTML = '<li class="muted">None yet.</li>';
  }
  for (const c of load.characters) {
    const li = document.createElement("li");
    const sheet = c.sheet
      ? `spritesheet ${c.sheet.join("x")}, baked rows: ${c.baked.length ? c.baked.join(", ") : "none"}`
      : "no spritesheet: baked modes unavailable";
    li.textContent = `${c.name}: atlas ${c.atlas.join("x")}, ${c.pieces} pieces, ${c.actions.length} actions, up to ${c.maxLayers} layers; ${sheet}`;
    if (!c.sheet) li.classList.add("warn");
    ul.appendChild(li);
  }
  fillActions(load);
  updateEstimate();
}

async function addCharacter(input: CharacterInput): Promise<void> {
  setStatus(`Loading ${input.name}…`);
  const info = await engine.addCharacter(input);
  showCharacters(engine.info());
  setStatus(`${info.name} loaded.`);
}

async function addPicked(): Promise<void> {
  const file = (id: string): File | undefined =>
    $<HTMLInputElement>(id).files?.[0];
  const lpc = file("pick-lpc");
  const png = file("pick-png");
  const json = file("pick-json");
  const sheet = file("pick-sheet") ?? null;
  if (!lpc && !(png && json)) {
    setStatus("Pick a .lpc file, or a PNG and its JSON.", true);
    return;
  }
  await addCharacter(
    lpc
      ? { name: lpc.name, lpc, sheet }
      : { name: json!.name.replace(/\.json$/, ""), png, json, sheet },
  );
  for (const id of ["pick-lpc", "pick-png", "pick-json", "pick-sheet"])
    $<HTMLInputElement>(id).value = "";
}

// ---- results ---------------------------------------------------------------------

function showEnvironment(load: LoadResult): void {
  const r = load.renderer;
  const gpu = GPU_LABELS[r.timerQuery ? "timer" : "readpixels"];
  const software = /swiftshader|llvmpipe|software|basic render/i.test(
    rendererName(r),
  );
  const parts = [
    `Renderer: ${rendererName(r)}${software ? " (software: the GPU is emulated on the CPU)" : ""}`,
    `${r.webglVersion ?? "WebGL ?"}`,
    `GPU timing (auto): ${gpu}`,
    `timer ${load.crossOriginIsolated ? "fine (cross-origin isolated)" : "coarse (~0.1 ms in Chrome)"}`,
    {
      precise: "heap: performance.memory",
      cached:
        "heap: n/a (this browser caches performance.memory; Chrome with --enable-precise-memory-info reports it)",
      none: "heap: n/a (no performance.memory outside Chromium)",
    }[load.heap],
    `canvas ${CANVAS_WIDTH}x${CANVAS_HEIGHT} at resolution 1 (devicePixelRatio ${window.devicePixelRatio})`,
  ];
  $("env").textContent = parts.join(" · ");
}

function showResults(): void {
  const table = $<HTMLTableElement>("results");
  const head = table.tHead!;
  const body = table.tBodies[0];
  const scenarios = sortedScenarios(results?.scenarios ?? []);
  head.innerHTML = "";
  body.innerHTML = "";
  if (scenarios.length) {
    const tr = head.insertRow();
    for (const h of resultHeadings(scenarios)) {
      const th = document.createElement("th");
      th.textContent = h;
      tr.appendChild(th);
    }
    const sub = head.insertRow();
    for (const h of resultUnits()) {
      const th = document.createElement("th");
      th.textContent = h;
      sub.appendChild(th);
    }
  }
  for (const s of scenarios) {
    const tr = body.insertRow();
    for (const cell of resultCells(s)) tr.insertCell().textContent = cell;
    if (s.timed.aborted) tr.classList.add("warn");
  }
  const costs = $("setup-costs");
  costs.innerHTML = "";
  for (const c of results?.load.characters ?? []) {
    const t = c.timings;
    const li = document.createElement("li");
    li.textContent =
      `Setup, ${c.name}: read ${ms(t.readMs)} ms · parse ${ms(t.parseMs)} ms · ` +
      `decode atlas ${ms(t.decodeAtlasMs)} ms · decode spritesheet ${ms(t.decodeSheetMs)} ms · ` +
      `textures (new ExtendedSheet) ${ms(t.sheetMs)} ms · GPU upload ${ms(t.uploadMs)} ms · pre-resolve every action ` +
      `${t.prepareAllMs === null ? "n/a" : `${ms(t.prepareAllMs)} ms`}`;
    costs.appendChild(li);
  }
  const trim = trimNote(scenarios);
  if (trim) {
    const li = document.createElement("li");
    li.textContent = trim;
    costs.appendChild(li);
  }
  for (const note of gpuStaticNotes(scenarios)) {
    const li = document.createElement("li");
    li.textContent = note;
    costs.appendChild(li);
  }
  const substitutes = Object.entries(
    Object.assign({}, ...scenarios.map((s) => s.setup.bakedSubstitutes)),
  );
  if (substitutes.length) {
    const li = document.createElement("li");
    li.className = "warn";
    li.textContent = `Baked with a stand-in (no baked rows in the spritesheet): ${substitutes.map(([a, b]) => `${a} → ${b}`).join(", ")}`;
    costs.appendChild(li);
  }
  $<HTMLButtonElement>("copy-json").disabled = !scenarios.length;
  $<HTMLButtonElement>("copy-md").disabled = !scenarios.length;
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    $("copied").textContent = "Copied.";
  } catch {
    // no clipboard (permissions, insecure origin): leave the text to copy by hand
    const area = Object.assign(document.createElement("textarea"), {
      value: text,
      rows: 8,
      style: "width: 100%",
    });
    $("copied").replaceChildren(area);
    area.select();
  }
}

// ---- running ---------------------------------------------------------------------

/** Every scenario of `o`, by count then mode; results fill in as they come. */
async function run(o: RunOptions = options()): Promise<BenchResults> {
  const load = engine.info();
  const { warmup, frames } = RUN_LENGTHS[o.length];
  // baked crowds need every character's spritesheet
  const modes = o.modes.filter(
    (m) => !isBaked(m) || load.characters.every((c) => c.sheet),
  );
  results = {
    generatedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    devicePixelRatio: window.devicePixelRatio,
    canvas: [CANVAS_WIDTH, CANVAS_HEIGHT],
    options: {
      counts: o.counts,
      modes,
      actions: o.actions,
      warmup,
      frames,
      seed: o.seed,
      filter: o.filter,
      gpu: o.gpu,
      movement: o.movement ?? "still",
    },
    load,
    scenarios: [],
  };
  showResults();
  running = true;
  engine.resume();
  updateStart();
  const moves = movesOf(o.movement ?? "still");
  const total = o.counts.length * moves.length * modes.length;
  const skipped =
    modes.length < o.modes.length ? " (baked skipped: no spritesheet)" : "";
  try {
    for (const count of o.counts) {
      for (const move of moves)
        for (const mode of modes) {
          if (engine.stopped()) break;
          setStatus(
            `${mode}${move ? " moving" : ""} × ${count} (${results.scenarios.length + 1}/${total})…${document.hidden ? " The tab is hidden: it waits until it is visible." : ""}`,
          );
          const result: ScenarioResult = await engine.runScenario({
            mode,
            count,
            actions: o.actions,
            seed: o.seed,
            filter: o.filter,
            gpu: o.gpu,
            warmup,
            frames,
            move,
          });
          results.scenarios.push(result);
          showResults();
        }
    }
    setStatus(
      engine.stopped()
        ? `Stopped after ${results.scenarios.length} of ${total} scenarios.`
        : `Done: ${results.scenarios.length} scenarios${skipped}.`,
    );
  } finally {
    running = false;
    engine.teardown();
    updateStart();
  }
  return results;
}

// ---- boot ------------------------------------------------------------------------

async function boot(): Promise<LoadResult> {
  fillCounts();
  fillModes();
  fillSelects();
  fillActions(null);
  for (const id of ["counts", "modes", "actions"])
    $(id).addEventListener("change", updateEstimate);
  $("length").addEventListener("change", updateEstimate);
  $("movement").addEventListener("change", updateEstimate);
  $("start").addEventListener("click", () => {
    run().catch(fail);
  });
  $("stop").addEventListener("click", () => {
    engine.stop();
    setStatus("Stopping…");
  });
  $("add").addEventListener("click", () => {
    addPicked().catch(fail);
  });
  $("clear").addEventListener("click", () => {
    engine.clearCharacters();
    showCharacters(engine.info());
  });
  $("copy-json").addEventListener("click", () => {
    if (results) void copy(JSON.stringify(results, null, 2));
  });
  $("copy-md").addEventListener("click", () => {
    if (results) void copy(markdownTables(results));
  });
  document.addEventListener("visibilitychange", () => {
    if (running && document.hidden)
      setStatus("The tab is hidden: the benchmark waits until it is visible.");
  });

  const load = await engine.start(readerUrl, $("stage"));
  showEnvironment(load);
  const { characters, baked, bakedY } = charactersFromQuery(query);
  for (const c of characters) {
    try {
      await addCharacter({ ...c, baked, bakedY });
    } catch (error) {
      // blob: URLs live as long as the generator tab that made them
      const fromApp = [c.png, c.json, c.lpc, c.sheet].some((u) =>
        u?.startsWith("blob:"),
      );
      throw new Error(
        `${c.name} could not be loaded${fromApp ? ": its files live in the generator tab that opened this page. Press Benchmark there again, or pick the files below" : ""} (${error instanceof Error ? error.message : String(error)})`,
        { cause: error },
      );
    }
  }
  const loaded = engine.info();
  showCharacters(loaded);
  setStatus(
    loaded.characters.length
      ? "Ready: press Start."
      : "Pick a character's files below, or open this page from the generator (Download → Benchmark).",
  );
  updateEstimate();
  return loaded;
}

const ready = boot();
ready.catch(fail);

const api = { ...engine, ready, run, options };
export type ViewerBenchApi = typeof api;

declare global {
  interface Window {
    viewerBench?: ViewerBenchApi;
  }
}

window.viewerBench = api;
