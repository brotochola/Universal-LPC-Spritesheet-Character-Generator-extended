import m from "mithril";
import { expect } from "chai";
import { afterEach, beforeEach, describe, it } from "mocha-globals";
import { CategoryTree } from "../../../sources/components/tree/CategoryTree.ts";
import { categoryTreeModelFactory } from "../../../sources/models/category-tree.ts";
import { createCatalog } from "../../../sources/state/catalog.ts";
import {
  configureStateCatalog,
  createState,
  type State,
} from "../../../sources/state/state.ts";
import { SKIN_TONES } from "../../../sources/state/quick-characters.ts";
import { seedCatalog } from "../../browser-catalog-fixture.js";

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

/** Just enough items for the presets and a random character. */
function item(name: string, type: string, variants: string[], path: string[]) {
  return {
    name,
    type_name: type,
    required: ["male", "female"],
    animations: CORE,
    variants,
    path,
    credits: [],
    layers: {},
  };
}

const ITEMS = {
  "body-body": item("Body Color", "body", [...SKIN_TONES], ["body", "body"]),
  heads_human_male: item(
    "Human Male",
    "head",
    [...SKIN_TONES],
    ["head", "heads"],
  ),
  heads_human_female: item(
    "Human Female",
    "head",
    [...SKIN_TONES],
    ["head", "heads"],
  ),
  face_neutral: item(
    "Neutral",
    "expression",
    [...SKIN_TONES],
    ["head", "faces"],
  ),
  hair_buzzcut: item("Buzzcut", "hair", ["black"], ["hair", "short"]),
  hair_ponytail: item("Ponytail", "hair", ["black"], ["hair", "long"]),
  polo: item("Shortsleeve Polo", "clothes", ["black"], ["torso", "shirts"]),
  pants: item("Pants", "legs", ["black"], ["legs", "pants"]),
  boots: item("Basic Boots", "shoes", ["black"], ["feet", "boots"]),
  belt: item("Leather Belt", "belt", ["charcoal"], ["torso", "waist"]),
  hat_cap_police: item(
    "Police Cap",
    "hat",
    ["black", "maroon"],
    ["headwear", "hats", "caps"],
  ),
};

describe("Quick characters (random man / woman, police presets)", () => {
  let host: HTMLElement;
  let state: State;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    state = createState();
    state.expandedNodes = {};
  });

  afterEach(() => {
    m.render(host, null);
    host.remove();
  });

  const render = (catalog: ReturnType<typeof createCatalog>["reader"]) =>
    m.render(
      host,
      m(CategoryTree, {
        createModel: () => categoryTreeModelFactory.create(catalog, state),
      }),
    );

  it("waits for the item list before it can make a character", () => {
    const { reader, writer } = createCatalog();
    configureStateCatalog(reader);
    writer.registerIndexMetadata({
      aliasMetadata: {},
      categoryTree: { items: [], children: {} },
      metadataIndexes: { byTypeName: {}, hashMatch: { itemsByTypeName: {} } },
    });
    writer.registerPaletteMetadata({ versions: {}, materials: {} });
    render(reader);
    expect(
      host.querySelector<HTMLButtonElement>("#random-man")!.disabled,
    ).to.equal(true);
    expect(
      host.querySelector<HTMLSelectElement>("#character-preset")!.disabled,
    ).to.equal(true);
    // and the model does nothing meanwhile
    const model = categoryTreeModelFactory.create(reader, state);
    if (model.isLoading) throw new Error("tree should be ready");
    model.randomCharacter("female");
    model.loadPreset("police-man");
    expect(state.selections).to.deep.equal({});
  });

  it("makes a random woman and loads the police presets", () => {
    const { reader, writer } = createCatalog();
    configureStateCatalog(reader);
    seedCatalog(writer, ITEMS);
    render(reader);
    const random = host.querySelector<HTMLButtonElement>("#random-woman")!;
    expect(random.disabled).to.equal(false);
    random.click();
    expect(state.bodyType).to.equal("female");
    const picked = Object.values(state.selections).map((s) => s.itemId);
    for (const id of [
      "body-body",
      "heads_human_female",
      "face_neutral",
      "polo",
      "pants",
      "boots",
    ]) {
      expect(picked).to.include(id);
    }
    host.querySelector<HTMLButtonElement>("#random-man")!.click();
    expect(state.bodyType).to.equal("male");

    const select = host.querySelector<HTMLSelectElement>("#character-preset")!;
    const options = [...select.options].map((o) => o.value);
    expect(options).to.deep.equal([
      "",
      "police-man",
      "police-woman",
      "police-classic-man",
      "police-classic-woman",
    ]);
    select.value = "police-woman";
    select.dispatchEvent(new Event("change"));
    expect(state.bodyType).to.equal("female");
    for (const id of ["hair_ponytail", "polo", "belt", "hat_cap_police"]) {
      expect(Object.values(state.selections).map((s) => s.itemId)).to.include(
        id,
      );
    }
    const hat = Object.values(state.selections).find(
      (s) => s.itemId === "hat_cap_police",
    );
    expect(hat?.variant).to.equal("black");
    select.value = "police-classic-man";
    select.dispatchEvent(new Event("change"));
    expect(
      Object.values(state.selections).find((s) => s.itemId === "hat_cap_police")
        ?.variant,
    ).to.equal("maroon");
    // the select goes back to its prompt
    expect(select.value).to.equal("");
  });
});
