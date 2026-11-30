LPC Spritesheet Character Generator
=============================================

#### Translations

[![en](https://img.shields.io/badge/lang-en-red.svg)](https://github.com/liberatedpixelcup/Universal-LPC-Spritesheet-Character-Generator/blob/master/README.md) [![zh](https://img.shields.io/badge/lang-zh-green.svg)](https://github.com/liberatedpixelcup/Universal-LPC-Spritesheet-Character-Generator/blob/master/lang/zh/README_ZH.md)

#### Badges

[![codecov](https://codecov.io/gh/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator/graph/badge.svg?branch=master)](https://codecov.io/gh/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator)

This generator attempts to include all [LPC](https://lpc.opengameart.org) created character art up to now.

Try it [here](https://liberatedpixelcup.github.io/Universal-LPC-Spritesheet-Character-Generator/).

The Liberated Pixel Effort is a collaborative effort from a number of different great artists who helped produce sprites for the project.
**If you wish to use LPC sprites in your project, you will need to credit everyone who helped contribute to the LPC sprites you are using.** See [below](#licensing-and-attribution-credits) for how to do this.

Although this particular repository focuses on character sprites, LPC includes many tilesets and some other artwork as well. Tileset collections can be found on [OpenGameArt.org](https://opengameart.org)

### History

The concept of the Liberated Pixel Cup was introduced by Bart Kelsey and Chris Webber. It was originally a competition on [OpenGameArt.org](https://opengameart.org) sponsored by Creative Commons, Mozilla, and the Free Software Foundation. (Note: These organizations do not sponsor and are not involved with this generator.) The idea was to create a body of artwork with a common [style](https://lpc.opengameart.org/static/LPC-Style-Guide/build/index.html).

This was originally based on https://github.com/makrohn/Universal-LPC-spritesheet, which contained an xcf file combining all the assets from pngs. That repository was originally included in this repository as a submodule, and probably represented the first (albeit offline) LPC Spritesheet Generator. Thanks to [@makrohn](https://github.com/makrohn) for creating it.

[@Gaurav0](https://github.com/Gaurav0) was the original author of this repository. However, life came in the way and he did not keep up with maintaining it. Thanks to [@sanderfrenken](https://github.com/sanderfrenken) for maintaining the primary fork of the repository for many years.

[@jrconway3](https://github.com/jrconway3) and [@bluecarrot16](https://github.com/bluecarrot16) have been the key art focused maintainers of the repository.

[@ElizaWy](https://github.com/ElizaWy) has revised and expanded the LPC paradigm. See https://github.com/ElizaWy/LPC

### This fork: extended actions and urban characters

This fork ([Universal-LPC-Spritesheet-Character-Generator-extended](https://github.com/brotochola/Universal-LPC-Spritesheet-Character-Generator-extended))
keeps every item and animation of the generator and adds:

- **Extended actions** (male and female): *walk*, *run* and *shoot* with a
  shotgun, an M16 and an AK47, built by cutting the character into pieces (legs, upper body,
  arms, head...) and laying them out frame by frame with position, rotation and
  scale; the same with two one-handed handguns, a pistol and a revolver (LPC's
  own walk and run with the gun in the swinging right hand, a one-handed shot
  with the arm out towards the target); with every gun, *aim* standing (breathing)
  and *aim walk* forwards or backwards (the aimed upper body, gun in hand, one rigid
  block over LPC's walk legs, so the head does not bob), and a melee strike: a
  rifle-butt jab with the long guns, a pistol-whip with the handguns; plus *fall forward* and *fall backward* in the 4 directions, made only
  of frames already in the sheet, rotated, mirrored and composed (no new pixels),
  and the character cut into a dozen pieces (`parts.blown` in the export) for a
  game to blow apart with its own particle system; and three gunshot deaths:
  *shot in the gut* (clutches the wound and goes down), *shot, thrown back* and
  *shot, spins and drops*; *walk*, *run* and *idle* while looking to one
  side (the head of another direction glued at the neck, frame by frame; behind
  the character it looks back over the shoulder); a phone held in both hands,
  standing or walking, looking at it or looking ahead, the two drawn alike but
  for the head so a game can switch between them on any frame; and gestures for
  an urban or police game: *hands up*, *kneeling, hands up*, *radio*, *point /
  stop* and a short *hit from the front* / *from behind*, also built only from
  LPC's own drawings; and *talking* with small hand gestures; and hand-to-hand
  combat for brawls and arrests: a *guard*
  (fists up, bouncing), *jab*, *cross*, *kick*, *shove* and a police *baton
  strike* (a black nightstick, the only new drawing), each firing a `hit` event
  where the blow lands, the punches and the kick ending on the
  guard so they chain; *carrying a bag* and *standing with a bag* (a paper
  shopping bag with a leek and a baguette, hanging from the right hand), and
  the panic actions *running in panic* (arms flailing over LPC's run legs),
  *cowering* (on the knees, hands over the head, trembling) and a limping
  *wounded walk* (bent forward, a hand on the belly); and an explosion
  knock-back in three actions a game chains: *thrown up* by the blast, *flying*
  (looping, the arms and legs flailing) and *landing* face down in *fall
  forward*'s last pose, the game moving the character across the map while every
  frame gives the point on the ground where its feet stood and where its shadow goes. The shotgun's walk, run
  and shoot are also baked as extra rows below the standard sheet.
  **Download → Extended JSON** / **ZIP: PNG +
  extended JSON** export a separate PNG where every drawing appears once and a
  JSON that rebuilds every animation (LPC's own too) from it; **View in Pixi**
  opens them in a Pixi v8 `ParticleContainer` reader
  ([tools/extended-viewer/index.html](tools/extended-viewer/index.html)), and
  **Benchmark** times crowds of that character (1 to 2000, baked rows vs
  layered pieces) in your browser, on your GPU, stage by stage. **ZIP: Spritesheet + JSON + maps** is the
  baked family: every action (all of LPC's plus every extended one by default, or LPC
  only) drawn frame by frame into `spritesheet.png`, with `spritesheet.json` (frames +
  animations) and the same normal and relief maps as the `.lpc` (`_n`, `_h`); the
  layered family (Extended JSON, the PNG + JSON ZIP, `.lpc`) keeps every drawing once.
  **Normal + height maps** uses that same generator on the spritesheet. **Luz 2.5D**
  lights the character in 2.5D with its normal and relief maps (the ZIP and the
  `.lpc` carry them too): a WebGL2 page with a flashlight that follows the mouse.
  **Character file (.lpc)** puts that PNG, that JSON, the lighting maps and the
  character's own configuration in one file, a plain ZIP renamed: the reader plays it
  (`ExtendedCharacter.fromLpc`), and **Open .lpc** brings the character back
  into the editor. **Rotation** picks how body parts turned by an angle (the
  falls, some gun views) are drawn: RotSprite (default, crisp pixel art),
  cleanEdge (crisp, solid outlines), bilinear (smooth) or nearest (turned while
  drawing). See
  [tools/extended/README.md](tools/extended/README.md) for the formats.
- **Urban characters only**: a checkbox above the item tree (on by default) hides
  fantasy and monster items (non-human heads, wings, tails, armour, medieval
  weapons...). Nothing is deleted; turn it off to see everything.
- **Quick characters**: above the item tree, **Random man** and **Random woman**
  make an everyday character (human skin tone, natural hair colour, urban
  clothes in everyday colours, now and then a beard, cap or backpack; only items
  drawn in every core animation), and **Buenos Aires police…** loads one of the
  [police presets](#preset-policía-de-la-ciudad-de-buenos-aires).
- **Normal and height maps**: **Download → Normal + height maps** saves the
  spritesheet's normal map (`character-spritesheet_n.png`) and height map
  (`character-spritesheet_h.png`) for 2D lighting, frame for frame over the
  spritesheet. The relief comes from the colours (emboss) and the silhouette
  (bevel), with the default settings of
  [brotochola's normal map generator](https://github.com/brotochola/normal_map_generator),
  ported in [`sources/canvas/normal-map.ts`](sources/canvas/normal-map.ts) (its
  algorithms are based on [Laigter](https://github.com/azagaya/laigter) by Pablo
  Ivan Fonovich; GPL-3.0, like this project). The height map is the relief the
  normals are the slope of, stretched to 0-255; both keep the sprite's alpha.

#### Preset: Policía de la Ciudad de Buenos Aires

To dress a character as an officer of the Buenos Aires City Police, paste one of
these fragments after the generator's address (for example
`http://localhost:5173/` + fragment). The extended shotgun, M16, AK47, pistol and
revolver actions are added to any male or female character, so these officers get
them too.

| Uniform | Body | Fragment |
| --- | --- | --- |
| Current, black (since January 2026) | male | `#sex=male&body=Body_Color_light&head=Human_Male_light&expression=Neutral_light&hair=Buzzcut_black&clothes=Shortsleeve_Polo_black&legs=Pants_black&shoes=Basic_Boots_black&belt=Leather_Belt_charcoal&hat=Police_Cap_black` |
| Current, black (since January 2026) | female | `#sex=female&body=Body_Color_light&head=Human_Female_light&expression=Neutral_light&hair=Ponytail_black&clothes=Shortsleeve_Polo_black&legs=Pants_black&shoes=Basic_Boots_black&belt=Leather_Belt_charcoal&hat=Police_Cap_black` |
| Classic, bordó + celeste vest (2017–2025) | male | `#sex=male&body=Body_Color_light&head=Human_Male_light&expression=Neutral_light&hair=Buzzcut_black&clothes=Sleeveless_2_all.lpcr.cyan&sleeves=Longsleeves_2_Overlay_maroon&legs=Pants_black&shoes=Basic_Boots_black&belt=Leather_Belt_charcoal&hat=Police_Cap_black` |
| Classic, bordó + celeste vest (2017–2025) | female | `#sex=female&body=Body_Color_light&head=Human_Female_light&expression=Neutral_light&hair=Ponytail_black&clothes=Sleeveless_2_all.lpcr.cyan&sleeves=Longsleeves_2_Overlay_maroon&legs=Pants_black&shoes=Basic_Boots_black&belt=Leather_Belt_charcoal&hat=Police_Cap_black` |

The presets use existing items and palette colors, plus one item drawn for this
fork: the *Police Cap* (Headwear > Hats > Caps).

- **Current uniform**: an all-black uniform was presented on 29 January 2026. It
  has a black polo shirt, black trousers, a black duty belt and black boots. The
  preset uses *Shortsleeve Polo* in black, *Pants* in black, *Basic Boots* in black
  and *Leather Belt* in charcoal, because the belts have no black. For winter, use
  *Longsleeve Polo* in black.
- **Classic uniform**: the earlier uniform had a bordó shirt and jacket, a bright
  celeste vest and black trousers. The preset puts a *Sleeveless 2* top in
  `all.lpcr.cyan` over *Longsleeves 2 Overlay* in `maroon`. The top stands in for
  the vest and the overlay gives the bordó sleeves.
- **Cap**: the force's black cap (visor at the front, "POLICÍA DE LA CIUDAD"
  across the front panel, a light-blue line of lettering at this size), worn with
  both uniforms; from behind it is a closed crown. The item also comes in
  `maroon`, which no preset uses. LPC has no police cap, so the art was generated with PixelLab for this project and
  placed on every frame of every animation by
  [`tools/extended/build_police_cap.py`](tools/extended/build_police_cap.py),
  which follows the head, as LPC's own hats do.
- **What is missing**: there is no holster, sleeve patch or chest lettering
  ("POLICÍA DE LA CIUDAD"), and at this size the lettering would only be a couple
  of white pixels. The generator's belts have frames only for walk, thrust,
  slash, shoot, spellcast and hurt. As a result, the duty belt disappears in idle,
  run, jump, sit, emote and combat, including the extended *run* actions. To keep
  the waist the same in every animation, remove the belt.

Sources: [buenosaires.gob.ar, 29/01/2026](https://buenosaires.gob.ar/gcaba_historico/noticias/la-policia-de-la-ciudad-renueva-su-uniforme-y-presencia-territorial),
[Sección Ciudad, 31/01/2026 (photos)](https://seccionciudad.com.ar/2026/01/31/la-policia-de-la-ciudad-renueva-su-uniforme-para-generar-mas-seriedad-y-autoridad/),
[El Marplatense, 22/03/2023 (classic uniform)](https://www.elmarplatense.com/diferencias-entre-policia-federal-y-policia-de-la-ciudad),
[Canal26, 15/12/2024](https://www.canal26.com/general/la-policia-de-la-ciudad-podria-cambiar-su-uniforme-y-escudo-para-2025-como-serian-los-nuevos-disenos--403929).

### Licensing and Attribution (Credits)

Each piece of artwork distributed from this project (all images in the `spritesheets` subdirectory) is licensed under one or more of the following supported open license(s):

- [CC0](https://creativecommons.org/public-domain/cc0/)
  - Allowed to be used under any circumstances, attribution not required
- [CC-BY-SA](https://creativecommons.org/licenses/by-sa/4.0/deed.en)[^2]
  - Must credit the authors, may not encrypt or protect[^1] AND
  - Must distribute any derivative artwork or modifications under CC-BY-SA 4.0 or later
- [CC-BY](https://creativecommons.org/licenses/by/4.0/)
  - Must credit the authors, may not encrypt or protect[^1]
- [OGA-BY](https://static.opengameart.org/OGA-BY-3.0.txt)
  - Must credit the authors, may encrypt in DRM protected games
- [GPL](https://www.gnu.org/licenses/gpl-3.0.en.html#license-text)
  - Must distribute any derivative artwork or modifications under GPL 3.0 or later

[^1]: It is unclear whether this means you cannot release your game on platforms like Steam and the App Store on iOS which use encryption to DRM protect your game. It could be enough to make the assets easily available separately for download, but the DRM clause does not clearly state this. It could be enough to make a DRM free version available to those who purchase the game on these platforms, but again, the DRM clause does not clearly state this. To be safe from any potential legal issues, I would recommend you use CC0 and/or OGA-BY assets only if you intend to publish on such platforms. The OGA-BY license removes the DRM clause for precisely this reason.

[^2]: This is the most restrictive license for any art supplied by this generator. You may use all the art in this repository if you follow all the terms of this license. Yes, this license allows you to use the art in this generator in commercial games.

**If you generate a sprite using this tool, or use individual images taken directly from the `spritesheets` subdirectory from this repo, you must at least credit all the authors (except for CC0 licensed artwork).**

When using the generator, you can find download a text as csv or plain text file that contains all the license information of the selected assets in your spritesheet:

![license-sheet](/readme-images/credits-sheet.png)

Alternatively, you can also use the file [CREDITS.csv](/CREDITS.csv).

This file lists the authors, license(s), and links to the original URL(s), for every image inside `spritesheets`.

Concluding, to conform to the **attribution** requirement of the used artwork, you can either:

- Distribute the entire [CREDITS.csv](/CREDITS.csv) file along with your project.
- Distribute a composed list containing the credits for the assets you use in your project.

Make sure this credits file is accessible from within your game or app and can be reasonably discovered by users (for instance, show the information on the "Credits" screen directly, or provide a visible link).

**Importantly, the individual licenses may impose additional restrictions. It's your responsibility to conform to the licenses imposed by the artwork in use.**

If you don't want to _show_ the entire credits file directly, should include a statement like this on your credits screen:

> - Sprites by: Johannes Sjölund (wulax), Michael Whitlock (bigbeargames), Matthew Krohn (makrohn), Nila122, David Conway Jr. (JaidynReiman), Carlo Enrico Victoria (Nemisys), Thane Brimhall (pennomi), laetissima, bluecarrot16, Luke Mehl, Benjamin K. Smith (BenCreating), MuffinElZangano, Durrani, kheftel, Stephen Challener (Redshrike), William.Thompsonj, Marcel van de Steeg (MadMarcel), TheraHedwig, Evert, Pierre Vigier (pvigier), Eliza Wyatt (ElizaWy), Johannes Sjölund (wulax), Sander Frenken (castelonia), dalonedrau, Lanea Zimmerman (Sharm), Manuel Riecke (MrBeast), Barbara Riviera, Joe White, Mandi Paugh, Shaun Williams, Daniel Eddeland (daneeklu), Emilio J. Sanchez-Sierra, drjamgo, gr3yh47, tskaufma, Fabzy, Yamilian, Skorpio, kheftel, Tuomo Untinen (reemax), Tracy, thecilekli, LordNeo, Stafford McIntyre, PlatForge project, DCSS authors, DarkwallLKE, Charles Sanchez (CharlesGabriel), Radomir Dopieralski, macmanmatty, Cobra Hubbard (BlueVortexGames), Inboxninja, kcilds/Rocetti/Eredah, Napsio (Vitruvian Studio), The Foreman, AntumDeluge
> - Sprites contributed as part of the Liberated Pixel Cup project from OpenGameArt.org: http://opengameart.org/content/lpc-collection
> - License: Creative Commons Attribution-ShareAlike 3.0 (CC-BY-SA 3.0) <http://creativecommons.org/licenses/by-sa/3.0/>
> - Detailed credits: [LINK TO CREDITS.CSV FILE]

**For additional information on the licensing and attribution requirement, please refer here on [OpenGameArt.org](https://opengameart.org/content/faq#q-proprietary).**

### [Contributing](CONTRIBUTING.md) ⤴

### Test coverage

Unit-test line coverage is reported on [Codecov](https://codecov.io/gh/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator) (free for this public repo). The [badge](https://codecov.io/gh/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator) above tracks the default branch.

Coverage comes from Node (`node:test`) and Testem/Mocha in Chrome and Firefox only. Playwright visual tests are **not** included; they stay on Argos.

Pull requests fail if **new or edited production lines** are not executed by a unit test, or if **existing production lines lose coverage** (deleted or weakened unit tests). They do **not** fail because the overall coverage percentage moved. See [CONTRIBUTING.md](CONTRIBUTING.md#unit-test-coverage) for how to run reports locally and what the checks mean.

### Animation Frame Guide

You can look at [the Animation Guide in Eliza's repository](https://github.com/ElizaWy/LPC/blob/f07f7f5892e67c932c68f70bb04472f2c64e46bc/Characters/_%20Guides%20%26%20Palettes/Animation%20Guides) for a detailed suggested guide to how she recommends you display your animations.

Also, each animation has a frame cycle documented which you can see next to the animation preview.

### Run This Project Locally for Development

The UI is built with [Vite](https://vitejs.dev/). Use a dev server rather than opening `index.html` as a `file://` URL, since ES modules and asset paths expect HTTP and modern browsers restrict file URLs.

**Recommended workflow**

1. Run **`npm ci`** once. After a lockfile merge or rebase, use **`npm run lockfile:fix`**, not **`npm install`**.
2. Start the app with **`npm run dev`** (default **http://localhost:5173**) or **`npm run serve:open`** to open it in your default browser.

For a **production-like** build locally, run **`npm run build`** then **`npm run preview`** (Vite’s default preview port is **4173**; the dev server uses **5173** by default). To use another port, pass Vite’s **`--port`** flag (for example `npm run dev -- --port 3000`).

Other local servers (Python `http.server`, `npx serve`, nginx, and so on) can serve the built tree for experimentation, but **`npm run dev`** is what this repository is set up for day to day.

### Plugins and Development Tools for Use in Game Engines

#### Godot

There is a [plugin available for Godot 3.5](https://godotengine.org/asset-library/asset/1673)

There is another [plugin available for Godot 4.2](https://godotengine.org/asset-library/asset/2212)

#### RPG Maker MZ

There is a project under development for a [set of plugins and demo game](https://github.com/LiberatedPixelCup/RPG_Maker_MZ_LPC_Starter_Kit) under this organization.

#### Other Game Engines

We would really like to see similar tools developed for other popular game engines. If you know of any that have been developed, please open a pull request to this repository and add it to this README.

If an engine is not listed above, try Google. However, it is very likely that you will have to do some coding.

### FAQ

<dl>
  <dt>May I use this art in my commercial game?</dt>
  <dd>Yes, however you must follow all the terms of the license(s) for the art you are using. See <a href="#licensing-and-attribution-credits">Licensing and Attribution (Credits)</a></dd>
  <dt>How do I use the output of this generator in &lt;insert game engine&gt;?</dt>
  <dd>There may be resources available to do this already. We have added a <a href="#other-game-engines">list</a> for a few common game engines. If your favorite engine is not listed there, try Google. In most cases, however, you will still have to write some code.</dd>
  <dt>I downloaded the image, but I forgot to get the &lt;url, credits, etc.&gt; How do I get back to where I was?</dt>
  <dd>It is recommended that you "export to JSON" to avoid this problem in the future and save the json file with the png image file. See <a href="https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator/issues/143">Issue #143</a></dd>
</dl>

### Terms

<dl>
  <dt>Liberated Pixel Cup (LPC)</dt>
  <dd>Originally a competition designed to create a large body of compatible art assets. Now also refers to that body of work and the style art marked as LPC attempts to follow.</dd>
  <dt>Universal LPC (ULPC)</dt>
  <dd>LPC originally expanded to add some new animation sizes and bases. This generator helped ensure that many assets covered all those bases and animations. LPC originally included only spellcast, slash, thrust, walk, shoot, and hurt animations for male and female adult bases. It also stuck to a standard 64x64 format. The most notable change in ULPC was to add weapons with oversize animation frames.</dd>
  <dt>LPC Revised (LPCR)</dt>
  <dd>LPC changes proposed by <a href="https://github.com/ElizaWy">@ElizaWy</a> that in some cases changed the number and order of animation frames, a new color palette, and the smaller heads.</dd>
  <dt>LPC Expanded (LPCE)</dt>
  <dd>Additional expansion of animations and bases proposed by <a href="https://github.com/ElizaWy">@ElizaWy</a> and others. New animations included bow, climb, run, and jump. New bases included child and elderly. Many of the assets in this repository are not yet drawn for these new animations and bases. Help wanted.</dd>
</dl>

#### Oversize animation frame sizes

ULPC's default frame size is 64x64, but some weapon and tool animations
use larger frames. These are defined in `sources/custom-animations.ts`:

| Animation | Frame size |
|---|---|
| `backslash_128` | 128px |
| `halfslash_128` | 128px |
| `slash_128` | 128px |
| `thrust_128` | 128px |
| `tool_axe` | 128px |
| `tool_hammer` | 128px |
| `tool_rod` | 128px |
| `walk_128` | 128px |
| `slash_oversize` | 192px |
| `slash_reverse_oversize` | 192px |
| `thrust_oversize` | 192px |
| `tool_whip` | 192px |
| `whip_oversize` | 192px |

### Alternative LPC Character generators

- https://pflat.itch.io/lpc-character-generator
- https://vitruvianstudio.github.io/

### Tools

- [lpctools](https://github.com/bluecarrot16/lpctools)
- [how to install lpctools](tools/LPCTOOLS.md)
- [recompile full sheets using lpctools](tools/REBUILD.md)
- [convert assets to vitruvian studios](tools/VITRUVIAN.md)
- [Calculate minimal bounding box offsets for oversize animations](https://github.com/matheoheo/LPCFramesAnalyzer)

### Development

#### Tooling

Requires **Node.js 22.19+** (`package.json` `engines`; CI uses Node 24) so `node` can run first-party `.ts` files. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, [Commands](CONTRIBUTING.md#commands) for every npm script, and [ARCHITECTURE.md](ARCHITECTURE.md) for how the app is wired at runtime.

- **Lint:** `npm run lint`
- **Type-check:** `npm run type-check`
- **Format:** `npm run format:check` (verify) or `npm run format` (apply)
- **Tests:** `npm test` (Node checks plus browser tests). Visual regression: `npm run test:visual`. Details are in [CONTRIBUTING.md](CONTRIBUTING.md).

**Generated files:** [CREDITS.csv](CREDITS.csv) and the z-position CSV under **`scripts/zPositioning/`** are updated by **`npm run validate-site-sources`**. **Vite** runs the metadata plugin; when inputs or **`dist/`** output warrant it, it can refresh those CSVs and always writes the **five** modules under **`dist/`** (`index-`, `palette-`, `item-`, `credits-`, `layers-metadata.js`). The app registers them in **[`sources/install-item-metadata.ts`](sources/install-item-metadata.ts)** into a **`CatalogReader`**. The **`dist/`** tree is gitignored—do not edit generated files by hand. **`npm run dev`** pretty-prints embedded JSON; **`npm run build`** writes compact (see [PR #432](https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator/pull/432)). See [CONTRIBUTING.md](CONTRIBUTING.md#catalog-and-state) for the catalog API and staged loading, and [File Generation](CONTRIBUTING.md#file-generation) for the full workflow.

#### Performance Profiling

The generator includes built-in performance profiling tools to help identify rendering bottlenecks and optimize performance. See [PERFORMANCE_PROFILING.md](PERFORMANCE_PROFILING.md) for detailed documentation.

**Quick Start:**

- Profiler is automatically enabled when running on `localhost`
- Override with `?debug=true` or `?debug=false` in the URL
- View metrics in Chrome DevTools → Performance tab
- Run `profiler.report()` in the console for a summary
- Catalog load (production preview): `npm run profile:load`
- Lab CLS (Lighthouse, production preview): `npm run profile:cls` — see [CLS.md](CLS.md)
- Metadata bytes (CI budget): `npm run metadata:size` / `npm run metadata:size:check`

**What it tracks:**

- Canvas rendering time (drawing, compositing)
- Image loading performance
- UI update operations
- Frame rate (FPS)
- Memory usage

#### Palette Recoloring System

The generator uses GPU-accelerated WebGL shaders for real-time palette-based recoloring of body colors. This provides significant performance improvements over traditional CPU-based pixel manipulation.

**For Contributors:** See [PALETTE_RECOLOR_GUIDE.md](PALETTE_RECOLOR_GUIDE.md) for a complete guide on integrating items with the palette system.

**Console Commands:**

Check current rendering mode:

```javascript
getPaletteRecolorConfig();
// Returns: { forceCPU: false, useWebGL: true, activeMode: "webgl" }
```

View recolor statistics:

```javascript
getPaletteRecolorStats();
// Shows breakdown of WebGL vs CPU operations
```

Force CPU mode (useful for testing/debugging):

```javascript
setPaletteRecolorMode("cpu");
```

Switch back to WebGL mode:

```javascript
setPaletteRecolorMode("webgl");
```

**Technical Details:**

- **WebGL Mode** (default): GPU-accelerated palette swapping using fragment shaders
  - Single shared WebGL context to avoid browser context limits
  - Palette encoded as texture for fast GPU lookups
  - Significantly faster than CPU mode for multiple color variants (90ms-120ms vs 190ms-230ms per preview spreadsheet)
- **CPU Mode** (fallback): Traditional per-pixel color replacement
  - Automatically used if WebGL is unavailable
  - Can be manually forced for compatibility testing
- **Palette Flexibility**: Palettes support 1-32 colors per variant (not limited to 8)

The system automatically detects WebGL availability and falls back to CPU mode if needed.

### Examples

![example](/readme-images/example.png)

### Sponsors

[![Deploys by Netlify](sources/netlify-badge-dark.svg)](https://www.netlify.com)

[![Covered by Argos](sources/badge-large.svg)](https://argos-ci.com?utm_source=LiberatedPixelCup&utm_campaign=oss)
