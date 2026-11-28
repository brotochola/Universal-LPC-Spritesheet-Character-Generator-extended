import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHARACTER_PRESETS,
  HAIR_COLORS,
  SKIN_TONES,
  randomCharacterHash,
  urbanItems,
  type ItemSource,
} from "../../../sources/state/quick-characters.ts";
import type {
  ItemLite,
  SlimByTypeNameRow,
} from "../../../sources/state/catalog.ts";

const CORE = [
  "walk",
  "run",
  "idle",
  "slash",
  "thrust",
  "shoot",
  "spellcast",
  "hurt",
];

type Fixture = {
  id: string;
  name: string;
  type: string;
  path?: string[];
  sexes?: string[];
  animations?: string[];
  variants?: string[];
};

/** A tiny catalog: rows by type name and their lite records. */
function source(items: Fixture[]): ItemSource {
  const rows: Record<string, SlimByTypeNameRow[]> = {};
  const lites: Record<string, ItemLite> = {};
  for (const it of items) {
    (rows[it.type] ??= []).push({
      itemId: it.id,
      name: it.name,
      type_name: it.type,
      variants: it.variants ?? ["black"],
      recolors: [],
    });
    lites[it.id] = {
      name: it.name,
      type_name: it.type,
      required: it.sexes ?? ["male", "female"],
      animations: it.animations ?? CORE,
      recolors: [],
      matchBodyColor: false,
      variants: it.variants ?? ["black"],
      path: it.path ?? ["torso", it.id],
    };
  }
  return { rows: (t) => rows[t] ?? [], lite: (id) => lites[id] ?? null };
}

/** Deterministic random numbers. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
}

const params = (hash: string) =>
  Object.fromEntries(hash.split("&").map((kv) => kv.split("=")));

const CATALOG = source([
  {
    id: "hair_buzz",
    name: "Buzzcut",
    type: "hair",
    variants: ["black", "pink", "chestnut"],
  },
  {
    id: "shirt",
    name: "Shortsleeve Polo",
    type: "clothes",
    variants: ["black", "white"],
  },
  {
    id: "torso_clothes_sleeveless2_cardigan",
    name: "Cardigan",
    type: "clothes",
  },
  { id: "pants", name: "Pants", type: "legs", variants: ["black", "rose"] },
  { id: "skirt", name: "Skirt", type: "legs", sexes: ["female"] },
  { id: "boots", name: "Basic Boots", type: "shoes" },
  { id: "beards_beard", name: "Basic Beard", type: "beard" },
  {
    id: "wings",
    name: "Wings",
    type: "clothes",
    path: ["body", "wings", "bat"],
  },
  { id: "short_anims", name: "Tunic", type: "clothes", animations: ["walk"] },
  { id: "hat_cap_leather", name: "Leather Cap", type: "hat" },
  { id: "hat_christmas", name: "Christmas Hat", type: "hat" },
]);

test("presets: the police uniforms for a man and a woman", () => {
  assert.equal(CHARACTER_PRESETS.length, 4);
  for (const preset of CHARACTER_PRESETS) {
    const p = params(preset.hash);
    assert.ok(["male", "female"].includes(p.sex), preset.id);
    assert.equal(p.legs, "Pants_black");
    assert.equal(p.shoes, "Basic_Boots_black");
    assert.ok(
      p.head.startsWith(p.sex === "male" ? "Human_Male" : "Human_Female"),
    );
  }
  assert.equal(
    params(CHARACTER_PRESETS[0].hash).clothes,
    "Shortsleeve_Polo_black",
  );
  // the police cap: black with the 2026 uniform, bordó with the classic one
  assert.deepEqual(
    CHARACTER_PRESETS.map((preset) => params(preset.hash).hat),
    [
      "Police_Cap_black",
      "Police_Cap_black",
      "Police_Cap_maroon",
      "Police_Cap_maroon",
    ],
  );
});

test("urbanItems: urban, for that sex, drawn in every core animation", () => {
  const ids = (sex: "male" | "female", type: string) =>
    urbanItems(CATALOG, type, sex).map((r) => r.itemId);
  assert.deepEqual(ids("male", "clothes"), [
    "shirt",
    "torso_clothes_sleeveless2_cardigan",
  ]); // no wings, no short animations
  assert.deepEqual(ids("male", "legs"), ["pants"]);
  assert.deepEqual(ids("female", "legs"), ["pants", "skirt"]);
  assert.deepEqual(ids("male", "nothing"), []);
});

test("randomCharacterHash: a human of that sex, everyday garments only", () => {
  for (let seed = 1; seed < 60; seed++) {
    for (const sex of ["male", "female"] as const) {
      const p = params(randomCharacterHash(CATALOG, sex, seeded(seed)));
      assert.equal(p.sex, sex);
      const skin = p.body.replace("Body_Color_", "");
      assert.ok((SKIN_TONES as readonly string[]).includes(skin));
      assert.equal(
        p.head,
        `${sex === "male" ? "Human_Male" : "Human_Female"}_${skin}`,
      );
      assert.equal(p.expression, `Neutral_${skin}`);
      // natural hair colours are preferred over the fantasy ones
      assert.ok(
        (HAIR_COLORS as readonly string[]).includes(
          p.hair.replace("Buzzcut_", ""),
        ),
      );
      assert.ok(
        p.clothes.startsWith("Shortsleeve_Polo_"),
        "no cardigan, wings or tunic",
      );
      assert.ok(
        p.legs === "Pants_black" || p.legs.startsWith("Skirt_"),
        "sober colours",
      );
      assert.equal(p.shoes, "Basic_Boots_black");
      if (sex === "female")
        assert.equal(p.beard, undefined, "no beard for women");
      if (p.hat) assert.equal(p.hat, "Leather_Cap_black", "everyday hats only");
    }
  }
});

test("randomCharacterHash: missing garments are skipped, Math.random by default", () => {
  const empty = source([]);
  const p = params(randomCharacterHash(empty, "female"));
  assert.deepEqual(Object.keys(p), ["sex", "body", "head", "expression"]);
  // an item with only other colours still gets one of them
  const odd = source([
    { id: "hair_x", name: "Mop", type: "hair", variants: ["pink"] },
  ]);
  assert.equal(
    params(randomCharacterHash(odd, "male", seeded(3))).hair,
    "Mop_pink",
  );
});
