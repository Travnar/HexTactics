# Map Builder and Terrain: Design

Date: 2026-12-05 · Requested by Travis · Status: decisions marked (Travis) are his; the rest are Claude's calls, for Travis to correct

## 1. Intent

Maps are the next most important part of the game (Travis). Players should be able to build their own battlefields inside the game and fight on them. The battlefields should also get more varied: lava, ice, trees and boulders, plus tall mountains. Premade maps stay, Chainridge is kept, and a new, more intricate premade map shows off the new terrain.

## 2. Goals, non-goals, anti-goals

**Goals**
- **A map builder inside the game (Travis).** It's reached from the title screen. You can:
  - paint terrain
  - raise and lower columns
  - add or remove hexes
  - place trees and boulders
  - mark start zones
  - undo
  - see problems as you edit
  - save to your own maps folder
  - load any map, including premade ones, which load as a copy
  - test-play the map straight away
- **A map picker** on the draft screen lists premade and saved maps.
- **New terrain with real rules (Travis):**
  - **Lava:** a figure that ends a move on lava, or is pulled onto it, takes 1 wound.
  - **Ice:** a figure standing on ice rolls 1 fewer defense die.
  - **Trees, boulders and mountain peaks** fill a hex. They can't be entered or passed through, and they block line of sight. Mountain peaks are terrain pieces that take up a hex (Travis, 2026-12-05).
  - **Tall rock columns** also exist. The maximum height goes from 4 to 6, and taller columns already block sight.
- **One new premade map, "Emberfrost Pass".** It is larger and more intricate than Chainridge: a lava channel, an ice shelf, stands of trees, boulder fields and a mountain spine, with 4 start zones of 12 hexes.
- **The computer plays the new terrain properly.** It avoids ending a move on lava, values ice, and respects the new sight and movement blockers. The move preview and attack panel show the terrain effects.

**Non-goals**
- Sharing maps online, map thumbnails, multi-level bridges or overhangs, procedural map generation, and more than 2 players from the draft screen. `--players` stays a dev option.
- Rules for other terrain beyond the five listed.

**Anti-goals**
- Terrain rules inside Godot. All effects live in `Tactics.Rules`, the same way abilities do.
- Copying any existing game's terrain names, rules text or map layouts. Every name and wording is our own.
- A saved map that crashes the game. Every map goes through one validator before it can be played.

## 3. Constraints

All existing constraints still hold:
- Rules are deterministic and free of Godot, with no assumption of two players.
- Every timing lives in `Pacing`.
- Art lives in the catalogs.
- No Claude attribution, and no `(ai)` commit scope.

Map files stay backward compatible: Chainridge loads unchanged.

## 4. Approaches considered

1. **An editor inside the game (chosen by Travis).** It reuses the 3D board, camera and materials. Test-play is one click away, and maps share the same loader and validator.
2. **A separate editor app.** It keeps the game simpler, but it's a second app to maintain and has no test-play.
3. **Hand-edited JSON with a live preview.** It's the cheapest, but it isn't a builder.

For terrain, "Real rules" was chosen by Travis over cosmetic-only and over deciding later.

## 5. Design

### Rules (`Tactics.Rules`)
- **Terrain** becomes `Terrain { Ground, Rock, Water, Lava, Ice }`, with map letters G, R, W, L and I.
- **Features:** `Feature { None, Tree, Boulder, Mountain }`. `Tile` gains a `Feature`, which defaults to None. Maps get an optional `features` row block: `.` for none, `T` for a tree, `B` for a boulder, `M` for a mountain. A mountain is a peak that stands on a hex like a tree does (Travis, 2026-12-05). It is separate from tall rock columns, and both exist.
- `BoardLoader.MaxHeight` goes from 4 to 6.
- **Movement:** a hex with a feature can't be entered or passed through. Water keeps its current rule: entering it ends movement.
- **Line of sight:** a hex with a feature blocks sight, whatever its height.
- **Lava:** after a move ends on lava, the figure takes 1 wound. This happens after any disengage strikes, and only if the figure survives them. A figure pulled onto lava also takes 1 wound. The rules emit a new `TerrainWounded(FigureId, Terrain)` event, then the usual wound and destroyed events. `MovePreview` gains `EndsOnLava`.
- **Ice:** the defender on ice gets `DiceModifier(ModifierKind.Terrain, -1)`. Total defense dice never go below 0.
- **Save and validate:**
  - `BoardWriter.ToJson(Board)` round-trips with `BoardLoader.FromJson`.
  - `MapValidator.Problems(Board) : IReadOnlyList<string>` returns an empty list when the map is playable. It checks:
    - a size of at most 24×24
    - at least 2 start zones
    - every zone has at least 4 hexes
    - zone hexes exist, don't overlap, and have no water, lava or feature
    - every zone can reach every other zone over passable hexes (climb limits are ignored for this check)
- **AI:** move scoring treats ending on lava as losing 1 life and counts ice in its expected-damage math. Blockers come for free through `Movement` and `LineOfSight`.

### Godot
- **Visuals:**
  - Lava: glowing orange, with a slow pulse.
  - Ice: pale and glossy.
  - Trees: trunk plus stacked cones, built from primitives.
  - Boulders: a clustered rock mound.
  - Mountain peaks: a tall jagged rock spire, maybe snow-capped, clearly taller than a tree.
  - The feature models and colors live in the catalogs.
- **Rule feedback:**
  - The move preview warns "Ends on lava: 1 wound".
  - The attack panel lists "On ice −1".
  - The log reads "X is burned by lava".
- **Map catalog:** built-in `data/maps/*.json` plus `user://maps/*.json`. A map file that fails to load or validate is listed as broken, with its reason, and can't be picked.
- **Draft screen:** a map picker. Zone sizes for validation and the computer's draft come from the picked map.
- **Map builder screen** (Title → Map builder):
  - Left: tool palette.
    - Raise or lower: left click raises, right click lowers.
    - Terrain brushes.
    - Tree, Boulder, Mountain, Clear feature.
    - Add or remove hex.
    - Start zone 1–4, and erase zone.
  - Top: New (width × height), Load, Save (name), Test play, Back.
  - Right: a live problem list from `MapValidator`. Test play and Save stay disabled while there are problems.
  - Ctrl+Z undoes, up to 50 steps.
  - Zones show as colored rings.
- **Dev option** `--map=<id>` picks the map for autoplay and screenshots.

## 6. Left to the builder

- Exact colors and models.
- The palette layout.
- The Emberfrost Pass layout, within the goals above.
- AI weights.
