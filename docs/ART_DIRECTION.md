# Art direction

DEADWOOD has no image files. Every sprite is modelled in code with Three.js, lit, and baked in the player's browser into isometric atlases that the Phaser renderer draws. The code is in `apps/client/src/art`; its only entry is `createArtBaker` in `index.ts`, and its contract is the art section of `apps/client/src/contracts.ts`.

## The look

A stylised 3D cartoon of a crooked frontier town, warm and a little absurd. The pictures in `Arte/` are style references only: never copy a character or building from them, and never use them as textures.

- **Shape first.** A thing must be recognisable from its silhouette at zoom 1. Heads, hats, moustaches, boots and signs are oversized. Edges are bevelled; thin details are made thicker than in reality or left out.
- **Nothing is quite straight.** Boards, posts and signs are slightly tilted and uneven, always from a seeded random source so that every player sees the same town.
- **Wear tells the story.** Patched shingles, stained sand, faded lettering and wheel ruts. No clean, uniform surface larger than a few boards.
- **No dark mush.** Occluded corners keep an ambient floor. Shadows are warm brown, never black.
- **No outlines.** Rim light and contrast in value separate characters from the ground.

### Palette

The roadmap colours, in `materials/palette.ts` with their derived tones:

| Sand | Wood | Gold | Sage | Blue | Coal | Leather | Brass | Paper | Wine |
|---|---|---|---|---|---|---|---|---|---|
| `#C58B55` | `#8A583B` | `#D4AD71` | `#71836B` | `#6C7F9B` | `#29231F` | `#563A2C` | `#B88B4A` | `#E8D8B8` | `#8D3832` |

Saturated colour is reserved for what players must find: characters, signs, doors, awnings. Ground and roofs stay earthy.

### Light

The presets are in `engine/light.ts`. The key light always comes from the upper left of the screen.

| Preset | Used for |
|---|---|
| `DAY` | Everything outdoors in the town |
| `INTERIOR` | Rooms: weaker sun, more warm bounce |
| `HERO` | Character sprites: more fill, stronger rim |
| `SUNSET` | The menu street |
| `STUDIO` | Portraits and the close-up stage |

Sprites are baked in neutral-warm daylight. Night is the renderer's job: it tints the scene and adds the pieces marked `glow`. Never bake night into a sprite.

## Projection

Orthographic, 30 degrees of elevation, seen from (+x, +y). World x is three.js X, height is Y and world y is Z.

- A tile is 128 x 64 px at zoom 1. `sx = (x - y) * 64`, `sy = (x + y) * 32 - z * 78.4`.
- One world unit across the view is 90.51 px. A storey is 2.6 units.
- Prop rotation turns clockwise seen from above; at rotation 0 the front faces +y.

`view=proj` on the dev page renders 150 test balls at three scales and compares their centres with `worldToScreen`. Last result: worst error 0.034 px.

## Modules

| Folder | Contents |
|---|---|
| `materials` | Palette, 28 procedural detail textures, the shader, the decal sheet (signs, posters, lit windows) |
| `geometry` | `Builder`: bevelled boxes, lathes, tubes, planks, all with per-vertex material |
| `engine` | WebGL renderer, light and shadow rig, and `Slicer`, which yields to the browser |
| `atlas` | Page packing |
| `rig`, `anims`, `wardrobe` | Skeleton and character baking, the 14 clips, bodies, heads, hats and garments |
| `props` | One model per `PropKind` |
| `buildings` | Plan from the town map, exteriors by `PlaceKind`, interiors |
| `terrain` | Painted ground, scatter, minimap |
| `town` | Turns a `TownMap` into pieces: shells, rooms, furniture, glows |
| `stage` | The live menu street and the close-up turntable |

## Sorting rules

The renderer sorts `object` pieces by `depth`, comparable with an actor's `x + y`.

- **Shells** are cut into vertical strips 32 px wide. Each strip takes the depth of the front-most footprint point in its columns, so an actor passes correctly in front of and behind a building.
- **Porch posts** are separate pieces with their own depth, so an actor can stand between a post and the wall.
- **Whatever hangs on a facade** (doors, lanterns, lit windows) is baked with the shell as a depth mask. If a canopy covers part of it, that part is missing from the sprite.
- **Wide props** are cut into strips too. Indoors, a prop never sorts in front of the low front wall it touches.
- **Doors** have one set of pieces per state, on the shell and in the room. Outer doors facing north or west have no shell leaf, because the camera never sees them.

## Adding things

- **A prop:** add the model in `props/` and register it in `props/index.ts`. Build it at the origin with its front towards +y. Look at all four rotations with `view=props`.
- **A cosmetic:** each `shape` in the game-data catalogue needs a branch in `wardrobe/`. Check it on all five bodies, and in `death` and `sit`, where clipping shows first. Then run `view=edges`, which bakes every wearable and reports frames that are cut off at the border; the result must be 0.
- **An animation:** a clip in `anims/anims.ts` returns a pose for a time. Give it anticipation and overshoot, and let the hat follow late. The last frame of `death` is also the body on the ground.
- **A building style:** `buildings/exterior.ts` chooses by `PlaceKind` and `variant`. Put new lettering in the decal sheet, which has little space left (138 px of height on the fullest seed checked).

Two rules for the engine: never `await` between lighting something and drawing it, because another bake may run in between; and call the slicer between units of work, so the main thread stays free.

## Budgets

Measured on the development machine in headless Edge, with bake scale 1.

| | Budget | Measured |
|---|---|---|
| Character | 400 ms, one 2048-ish atlas | 45-120 ms, but 0.5-1.0 s for the first one, which waits for the shaders; 2048 x ~2400 (~20 MB) |
| Town | 6 s | 2.4-3.3 s |
| Longest block of the main thread | 50 ms | 150-180 ms once at engine start, sometimes another of 65-115 ms |
| Town texture memory | 350 MB | 279-301 MB in 5 pages, without mipmaps |

Mipmaps add a third, which takes the town to about 370-400 MB on the GPU, over the budget. The page canvases also stay in memory while the town art is referenced. On displays with a pixel ratio above 1.2 the bake scale is 1.0625, which adds about 13% more. Lowering the scale in `town/bake.ts` is the first thing to try for weak machines.

## Dev page

From `apps/client`, run `npx vite --port 5181 --strictPort` and open `/src/art/dev.html?view=...`.

| View | Shows | Useful parameters |
|---|---|---|
| `town` | The composed town with actors | `seed`, `z` (zoom), `cx`, `cy`, `open=1`, `glow=1`, `inside=saloon`, `level=1`, `actors`, `at`, `map=1` |
| `bld`, `rooms` | Exteriors, interiors | `seed`, `kinds=bank,church`, `open=1` |
| `props`, `decals` | Every prop, the sign sheet | |
| `chars`, `anims`, `faces`, `portraits`, `atlas` | Characters | `fs` (facing) for `anims` |
| `stage` | The live scenes | `scene=menu` or `closeup`, `anim` |
| `proj` | Projection test | |
| `edges` | Bakes every wearable and counts frames cut off at their border | `n` (extra random characters) |
| `api` | The public entry end to end, with missing frames and door states counted | |

The `glow=1` view adds the night pieces over daylight, so it looks brighter than the game does.
