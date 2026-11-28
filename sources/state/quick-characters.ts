// Quick characters: ready-made outfits (the Buenos Aires City Police) and a
// random everyday man or woman. Both produce a URL hash and load it the same
// way a shared link is loaded, so they stay within what the hash can express.

import type { CatalogReader, ItemLite, SlimByTypeNameRow } from "./catalog.ts";
import { isUrbanPath } from "./urban.ts";

export type Sex = "male" | "female";

export type CharacterPreset = { id: string; label: string; hash: string };

const POLICE_2026 =
  "clothes=Shortsleeve_Polo_black&legs=Pants_black&shoes=Basic_Boots_black&belt=Leather_Belt_charcoal&hat=Police_Cap_black";
const POLICE_CLASSIC =
  "clothes=Sleeveless_2_all.lpcr.cyan&sleeves=Longsleeves_2_Overlay_maroon&legs=Pants_black&shoes=Basic_Boots_black&belt=Leather_Belt_charcoal&hat=Police_Cap_maroon";
const MAN =
  "sex=male&body=Body_Color_light&head=Human_Male_light&expression=Neutral_light&hair=Buzzcut_black";
const WOMAN =
  "sex=female&body=Body_Color_light&head=Human_Female_light&expression=Neutral_light&hair=Ponytail_black";

/**
 * Policía de la Ciudad de Buenos Aires (see README): the all-black uniform
 * presented in January 2026, and the classic bordó and celeste one (2017-2025).
 * Existing items, plus the fork's police cap in black or maroon.
 */
export const CHARACTER_PRESETS: readonly CharacterPreset[] = [
  {
    id: "police-man",
    label: "Police officer (man)",
    hash: `${MAN}&${POLICE_2026}`,
  },
  {
    id: "police-woman",
    label: "Police officer (woman)",
    hash: `${WOMAN}&${POLICE_2026}`,
  },
  {
    id: "police-classic-man",
    label: "Police, classic uniform (man)",
    hash: `${MAN}&${POLICE_CLASSIC}`,
  },
  {
    id: "police-classic-woman",
    label: "Police, classic uniform (woman)",
    hash: `${WOMAN}&${POLICE_CLASSIC}`,
  },
];

/** Human skin tones of the body palette (the rest are fantasy colours). */
export const SKIN_TONES = [
  "light",
  "amber",
  "olive",
  "taupe",
  "bronze",
  "brown",
  "black",
] as const;

/** Natural hair colours of the hair palette. */
export const HAIR_COLORS = [
  "ash",
  "platinum",
  "white",
  "gray",
  "blonde",
  "sandy",
  "strawberry",
  "gold",
  "ginger",
  "carrot",
  "redhead",
  "light_brown",
  "chestnut",
  "dark_brown",
  "dark_gray",
  "black",
  "raven",
] as const;

/** Everyday clothing colours, preferred when an item has them. */
export const CLOTH_COLORS = [
  "black",
  "white",
  "gray",
  "charcoal",
  "slate",
  "navy",
  "blue",
  "sky",
  "bluegray",
  "teal",
  "forest",
  "green",
  "brown",
  "leather",
  "walnut",
  "tan",
  "maroon",
  "red",
] as const;

/** Sober colours for trousers, skirts and shoes. */
export const SOBER_COLORS = [
  "black",
  "charcoal",
  "gray",
  "slate",
  "navy",
  "blue",
  "brown",
  "leather",
  "walnut",
  "tan",
  "white",
] as const;

/**
 * Animations an item must have to be picked: the ones the editor previews and
 * the extended actions cut from, so the character never loses a garment.
 */
export const CORE_ANIMATIONS = [
  "walk",
  "run",
  "idle",
  "slash",
  "thrust",
  "shoot",
  "spellcast",
  "hurt",
] as const;

/**
 * Garments: always one of each, or now and then (`chance`); `colors` are
 * preferred when the item has them, `only` limits the items (everyday hats and
 * backpacks: the "urban only" filter still lets some costume pieces through),
 * `except` leaves some out (LPC's cardigans are open over the bare chest),
 * `sexes` who can get it (LPC beards also exist for the female body).
 */
const SLOTS: readonly {
  typeName: string;
  chance: number;
  colors?: readonly string[];
  only?: readonly string[];
  except?: readonly string[];
  sexes?: readonly Sex[];
}[] = [
  { typeName: "hair", chance: 1, colors: HAIR_COLORS },
  {
    typeName: "clothes",
    chance: 1,
    colors: CLOTH_COLORS,
    except: [
      "torso_clothes_longsleeve2_cardigan",
      "torso_clothes_shortsleeve_cardigan",
      "torso_clothes_sleeveless2_cardigan",
    ],
  },
  { typeName: "legs", chance: 1, colors: SOBER_COLORS },
  { typeName: "shoes", chance: 1, colors: SOBER_COLORS },
  { typeName: "beard", chance: 0.25, colors: HAIR_COLORS, sexes: ["male"] },
  {
    typeName: "hat",
    chance: 0.15,
    colors: CLOTH_COLORS,
    only: [
      "hat_cap_bonnie",
      "hat_cap_bonnie_tilt",
      "hat_cap_leather",
      "hat_formal_bowler",
    ],
  },
  {
    typeName: "hat",
    chance: 0.05,
    only: ["hat_hood_hijab"],
    sexes: ["female"],
  },
  {
    typeName: "backpack",
    chance: 0.1,
    colors: SOBER_COLORS,
    only: ["backpack", "backpack_squarepack"],
  },
];

/** What the random picker needs from the catalog. */
export type ItemSource = {
  rows(typeName: string): readonly SlimByTypeNameRow[];
  lite(itemId: string): ItemLite | null;
};

function pick<T>(list: readonly T[], random: () => number): T | undefined {
  return list.length
    ? list[Math.floor(random() * list.length) % list.length]
    : undefined;
}

function variantsOf(row: SlimByTypeNameRow): string[] {
  return row.variants.length ? row.variants : (row.recolors[0]?.variants ?? []);
}

/** Items of a type an everyday man or woman can wear in every core animation. */
export function urbanItems(
  source: ItemSource,
  typeName: string,
  sex: Sex,
): SlimByTypeNameRow[] {
  return source.rows(typeName).filter((row) => {
    const lite = source.lite(row.itemId);
    if (!lite || !lite.required.includes(sex) || !isUrbanPath(lite.path))
      return false;
    if (!CORE_ANIMATIONS.every((a) => lite.animations.includes(a)))
      return false;
    return variantsOf(row).length > 0;
  });
}

/** `Name_variant` as the hash writes it. */
function hashValue(row: SlimByTypeNameRow, variant: string): string {
  return `${row.name.replaceAll(" ", "_")}_${variant}`;
}

/**
 * The hash of a random everyday character of that sex: a human skin tone (head
 * and expression to match), natural hair, clothes, trousers or a skirt, shoes,
 * and now and then a beard, a hat or a backpack. Only items the "urban only"
 * filter shows.
 */
export function randomCharacterHash(
  source: ItemSource,
  sex: Sex,
  random: () => number = Math.random,
): string {
  const skin = pick(SKIN_TONES, random) ?? "light";
  const head = sex === "male" ? "Human_Male" : "Human_Female";
  const params = [
    `sex=${sex}`,
    `body=Body_Color_${skin}`,
    `head=${head}_${skin}`,
    `expression=Neutral_${skin}`,
  ];
  const taken = new Set<string>();
  for (const slot of SLOTS) {
    if (slot.sexes && !slot.sexes.includes(sex)) continue;
    if (taken.has(slot.typeName) || random() >= slot.chance) continue;
    const items = urbanItems(source, slot.typeName, sex).filter(
      (row) =>
        (!slot.only || slot.only.includes(row.itemId)) &&
        !slot.except?.includes(row.itemId),
    );
    const row = pick(items, random);
    if (!row) continue;
    const variants = variantsOf(row);
    const preferred = slot.colors
      ? variants.filter((v) => slot.colors!.includes(v))
      : variants;
    const variant = pick(preferred.length ? preferred : variants, random)!;
    params.push(`${slot.typeName}=${hashValue(row, variant)}`);
    taken.add(slot.typeName);
  }
  return params.join("&");
}

/** The item source of a catalog (empty until its index and lite chunks load). */
export function catalogItemSource(catalog: CatalogReader): ItemSource {
  const byTypeName = catalog
    .getMetadataIndexes()
    .map((m) => m.byTypeName)
    .unwrapOr({} as Record<string, SlimByTypeNameRow[]>);
  return {
    rows: (typeName) => byTypeName[typeName] ?? [],
    lite: (itemId) => catalog.getItemLite(itemId).unwrapOr(null),
  };
}
