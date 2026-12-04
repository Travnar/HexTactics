# Map Builder and Terrain Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add lava, ice, trees, boulders, mountain peaks and taller rock columns with real rules, a new premade map "Emberfrost Pass", a map picker, and an in-game map builder that saves maps you can play.

**Architecture:** Terrain and feature data, saving and validation, and all rule effects live in `Tactics.Rules`. The AI picks the effects up through the same queries. Godot adds terrain visuals, rule feedback, a `MapCatalog`, a draft-screen picker and a `MapBuilder` screen. All of them load and validate maps through Rules.

**Tech Stack:** C# / .NET 8, xUnit, Godot 4.7.2 .NET.

**Spec:** `docs/superpowers/specs/2026-12-05-map-builder-design.md`

## Global Constraints

- `Tactics.Rules` and `Tactics.Ai` have no Godot reference.
- Rules stay deterministic.
- Every existing test keeps passing.
- Chainridge (`data/maps/ridge.json`) loads unchanged.
- Never assume two players in Rules, Ai or map validation.
- Terrain rules live only in Rules. Godot shows what the rules report.
- Names and rules wording are our own and copy no existing game.
- Timings live in `Pacing`. Art, colors and sounds live in the catalog classes.
- Commits use the conventional style, with **no `Co-Authored-By`, no Claude or AI attribution, and no `(ai)` scope**.
- Godot tasks verify:
  - the build has 0 warnings
  - fast tests pass
  - the headless smoke prints `Game over:`
  - screenshots are taken and looked at

  The Godot path is in the implementer common file.

## Review Focus

1. **Lava destroys a player's last figure mid-move.** The player is eliminated and the game ends correctly, with no further events for the dead figure. Covered by Task 2 test `Lava_KillsLastFigure_EndsGame`.
2. **Drag Down pulls a target onto lava.** It takes exactly 1 lava wound. A 1-life target is destroyed once, and the events come in order. Covered by Task 2 test `Pull_OntoLava_WoundsOnce`.
3. **A defender on ice whose card has 1 defense** rolls 0 defense dice without errors. The UI shows "No defense roll". Covered by Task 2 test `Ice_DefenseNeverBelowZero` and a Task 3 screenshot check.
4. **A broken or invalid map file in the user maps folder** is listed as broken with its reason and can't crash the game. Covered by Task 1 validator tests and the Task 4 step.
5. **Editing a premade map and saving** writes a copy under `user://maps`. It never overwrites `data/maps`. Covered by a Task 5 step.

---

### Task 1: Terrain and feature data, saving and validation

**Files:**
- Modify `src/Tactics.Rules/Board.cs` and `src/Tactics.Rules/BoardLoader.cs`.
- Create `src/Tactics.Rules/BoardWriter.cs`, `src/Tactics.Rules/MapValidator.cs` and `tests/Tactics.Rules.Tests/MapDataTests.cs`.

**Interfaces:**
- **Terrain and features:**
  - `enum Terrain { Ground, Rock, Water, Lava, Ice }`. The map letters are G, R, W, L and I.
  - `enum Feature { None, Tree, Boulder, Mountain }`. A mountain is a peak piece that stands on a hex and fills it, like a tree (Travis).
  - `Tile` becomes `Tile(Hex Hex, int Height, Terrain Terrain, Feature Feature = Feature.None)`.
- **Map JSON:** an optional `features` block of rows, the same shape as `terrain`, using `.`, `T`, `B` and `M`. If it's missing, every hex has no feature.
- `BoardLoader.MaxHeight = 6`.
- **`BoardWriter.ToJson(Board board) : string`**
  - Writes the smallest offset rectangle that covers every tile, using `.` for holes.
  - Writes `features` only if some tile has a feature.
  - Writes zones as `[col,row]`.
  - Writes pretty JSON with one row per line, keeping each zone's pairs compact.
- **`MapValidator.Problems(Board board) : IReadOnlyList<string>`** returns an empty list when the map is valid. It lists every problem, in this order:
  - `"Map is larger than 24×24."`
  - `"Map needs at least 2 start zones."`
  - `"Start zone N has only K hexes; it needs at least 4."`
  - `"Start zone N includes a hex that isn't on the map."`
  - `"Start zones N and M overlap."`
  - `"Start zone N includes water, lava or a tree, boulder or mountain peak."`
  - `"Start zones N and M aren't connected."`

  N and M are numbered from 1. The connection check is a flood fill over tiles without features, ignoring height and terrain.

- [ ] **Step 1: Write the failing tests:**
  - `Loader_ReadsLavaIceAndFeatures`
  - `Loader_MissingFeatures_AllNone`
  - `Loader_RejectsBadFeatureLetter`
  - `Loader_AllowsHeight6_RejectsHeight7`
  - `Writer_RoundTrips_Chainridge` (load, write, load again, then compare tiles and zones)
  - `Writer_RoundTrips_WithHolesAndFeatures`
  - `Validator_Chainridge_NoProblems`
  - `Validator_OneZone_Problem`
  - `Validator_SmallZone_Problem`
  - `Validator_ZoneOnLava_Problem`
  - `Validator_ZoneOnFeature_Problem`
  - `Validator_Overlap_Problem`
  - `Validator_Disconnected_Problem` (a wall of boulders splits the map)
  - `Validator_TooLarge_Problem`
- [ ] **Step 2: Run** `dotnet test --filter "FullyQualifiedName~MapDataTests"`. Expected: compile failure.
- [ ] **Step 3: Implement.** Then update every `new Tile(...)` call site that needs to compile.
- [ ] **Step 4: Run** `dotnet test --filter "Category!=Slow"`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): lava, ice, trees and boulders in map data, map writer and validator`.

### Task 2: Terrain effects in the rules and the AI

**Files:**
- Modify `src/Tactics.Rules/Movement.cs`, `LineOfSight.cs`, `Combat.cs`, `DiceModifier.cs`, `GameRules.cs`, `Events.cs` and `src/Tactics.Ai/` (move scoring).
- Create `tests/Tactics.Rules.Tests/TerrainTests.cs`.
- Add one AI test to `tests/Tactics.Ai.Tests/AgentTests.cs`.

**Interfaces:**
- **Movement:** `Movement.CanStep` refuses any step into a hex with a feature. A path never passes through one.
- **Line of sight:** `LineOfSight.Has` returns false when an intermediate hex has a feature.
- **Ice:**
  - Add `Terrain` to `ModifierKind`.
  - `Combat.DefenseModifiers` adds `new(ModifierKind.Terrain, -1)` when the defender stands on ice.
  - `Combat.DefenseDice` returns `max(0, sum)`. Attack dice are unchanged.
- **Lava:**
  - New event `TerrainWounded(int FigureId, Terrain Terrain) : GameEvent`.
  - After `MoveFigure` resolves, including its disengage strikes: if the mover is still alive and its final hex is lava, emit `TerrainWounded` and then `ApplyWounds(..., 1, ...)`.
  - After a pull (`FigurePulled`): if the pulled figure's new hex is lava, do the same.
  - `Constants.LavaWounds = 1`.
- **Move preview:** `MovePreview` gains `bool EndsOnLava` as its last positional parameter. Update every construction site.
- **AI:** where `GreedyAgent` scores a destination, ending on lava costs the expected value of 1 wound. A destroyed figure is valued by the existing figure-loss weighting. Its damage math uses `Combat.DefenseDice`, so ice is counted automatically. Confirm this.

- [ ] **Step 1: Write the failing tests:**
  - `Feature_BlocksMovementThrough` (each of Tree, Boulder and Mountain)
  - `Feature_HexNotReachable`
  - `Feature_BlocksLineOfSight`
  - `Height6Column_BlocksLineOfSight`
  - `Ice_DefenderLosesOneDie` (the modifier is listed, and the sum matches `DefenseDice`)
  - `Ice_DefenseNeverBelowZero`
  - `Ice_AttackerOnIce_NoEffect`
  - `Lava_EndMoveOnLava_OneWound` (the event order is `FigureMoved`, then `TerrainWounded`, then `FigureWounded`)
  - `Lava_PassThrough_NoWound`
  - `Lava_KillsLastFigure_EndsGame`
  - `Lava_MoverKilledByStrike_NoLavaEvent`
  - `Pull_OntoLava_WoundsOnce`
  - `Preview_EndsOnLava_Flag`
  - AI: `Agent_AvoidsEndingOnLava_WhenEqualAlternative`

  Build the boards inline with `BoardLoader.FromJson`.
- [ ] **Step 2: Run them.** Expected: compile failure.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `dotnet test --filter "Category!=Slow"`. Expected: all pass. Then run the full `dotnet test` once.
- [ ] **Step 5: Commit** `feat(rules): lava wounds, ice footing, and trees and boulders block movement and sight`.

### Task 3: Emberfrost Pass, terrain visuals and rule feedback

**Files:**
- Create `data/maps/emberfrost.json`.
- Modify `godot/scripts/VisualCatalog.cs`, `BoardView.cs`, `FigureModels.cs` (or a new `FeatureModels.cs`), `EventPlayer.cs`, `godot/scripts/ui/AttackPanel.cs`, `godot/scripts/ui/MovePanel.cs`, `DevOptions.cs`, `GameController.cs`, `Pacing.cs` and `godot/docs/playtest-checklist.md`.
- Add a slow AI smoke test and a Rules test.

**Interfaces:**
- **`emberfrost.json`** ("Emberfrost Pass"), between 18×14 and 22×16, with:
  - a lava channel crossing the middle, with at least two crossings
  - an ice shelf
  - 3 or more tree stands
  - boulder fields
  - a mountain spine reaching heights 5 to 6, topped or flanked by several mountain peaks
  - some water
  - 4 start zones of 12 hexes, one near each corner

  `MapValidator.Problems` is empty. Rules test `Emberfrost_IsValid_FourZonesOfTwelve`.
- **Visuals:**
  - Lava: an emissive orange top that pulses slowly (period in `Pacing`) and a darker crust side.
  - Ice: a pale blue-white glossy top.
  - Trees: a trunk with 2 or 3 stacked cones, scale varied per hex but stable.
  - Boulders: 2 or 3 squashed rocks.
  - Mountain peaks: a tall jagged spire (about 2.5–3 tall), optionally snow-capped.
  - Features stand on the hex top and cast shadows. Hovering a feature hex outlines it.
- **Feedback:**
  - The move panel shows "Ends on lava: 1 wound" when `EndsOnLava` is set.
  - The attack panel labels `ModifierKind.Terrain` as "On ice".
  - `TerrainWounded` logs "X is burned by lava" and flashes the figure.
  - A defense total of 0 shows the dice tray's existing "No defense roll".
- **`--map=<id>`** (the file name without `.json`) picks the map for autoplay, `--start` and screenshots. The default is `ridge`.
- **Slow test** `Smoke_Emberfrost_DraftedArmies_AllTerminate`: seeds 1 to 30, 2 seats, using zones 0 and 1.

- [ ] **Step 1:** Implement the map and the Rules test, then run fast tests.
- [ ] **Step 2:** Implement the visuals and feedback.
- [ ] **Step 3:** Verify: global verification, plus a headless smoke with `--map=emberfrost`. Take screenshots of a match overview and a close-up of lava, ice, trees and boulders on Emberfrost, look at them, and fix anything unreadable. Run the full `dotnet test` once.
- [ ] **Step 4:** Add a checklist section "## Terrain" with these lines:
  - lava burns at the end of a move
  - the ice die shows in the attack panel
  - trees, boulders and mountain peaks can't be entered and block sight
  - tall rock columns block sight
- [ ] **Step 5: Commit** `feat(godot): Emberfrost Pass with lava, ice, trees and boulders`.

### Task 4: Map catalog and draft-screen map picker

**Files:**
- Create `godot/scripts/MapCatalog.cs`.
- Modify `godot/scripts/ui/DraftPanel.cs`, `StartPanel.cs`, `GameController.cs`, `DataPaths.cs` (if needed) and `godot/docs/playtest-checklist.md`.

**Interfaces:**
- **`MapCatalog.List() : IReadOnlyList<MapEntry>`** returns `MapEntry(string Id, string Name, bool BuiltIn, string Path, Board? Board, string? Problem)`.
  - Built-in maps come first, from `data/maps/*.json` through `DataPaths`, then user maps from `user://maps/*.json`, each sorted by name.
  - A file that throws on load, or has validator problems, gets `Board = null` and `Problem` set to the first reason.
- **`MapCatalog.Save(Board board, string name) : MapEntry`** writes `user://maps/<slug>.json`.
  - The slug is lowercase, a–z, 0–9 and `-`.
  - It creates the folder if needed.
  - It refuses to write outside `user://maps`.
- **The draft screen picker** shows a dropdown of maps. Broken maps are shown disabled, with the reason as a tooltip. The default is Chainridge. Changing the map:
  - re-validates the human's army against that map's zone-0 size
  - rebuilds the preview board behind the draft screen
- **Matches:** Start, Rematch and Restart use the picked map. The computer drafts against its own zone size on that map.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Verify with the global verification. Put a deliberately broken file and an invalid map into the user maps folder (`OS.GetUserDataDir()`), and take a draft-screen screenshot showing them disabled. Then remove the files. Pick Emberfrost on the draft screen through a dev option or by default, take a screenshot, and look at both screenshots.
- [ ] **Step 3:** Add a checklist line: the draft screen lists Chainridge, Emberfrost Pass and saved maps, broken maps are greyed out with a reason, and the picked map is played.
- [ ] **Step 4: Commit** `feat(godot): map catalog and map picker on the draft screen`.

### Task 5: Map builder screen

**Files:**
- Create `godot/scripts/MapBuilder.cs`, `godot/scripts/ui/MapBuilderPanel.cs` and `godot/scripts/EditableMap.cs`.
- Modify `AppFlow.cs` (add `Screen.MapBuilder`), `TitleScreen.cs` (add a **Map builder** button), `BoardView.cs` (rebuild after edits, zone rings), `GameController.cs`, `DevOptions.cs` and `godot/docs/playtest-checklist.md`.

**Interfaces:**
- **`EditableMap`** is a mutable working copy:
  - It holds a dictionary of `Tile` and a list of zone hex sets, plus `Name`.
  - `ToBoard() : Board` and `FromBoard(Board)`.
  - Edits:
    - `Raise(hex)` and `Lower(hex)`, clamped from 0 to `BoardLoader.MaxHeight`
    - `SetTerrain(hex, Terrain)`
    - `SetFeature(hex, Feature)`
    - `AddHex(hex)` and `RemoveHex(hex)`
    - `SetZone(hex, int? zone)`
  - `Snapshot()` and `Undo()` keep up to 50 states.
  - New maps are created with `New(width, height)`: all Ground at height 0, no zones.
- **Builder screen:**
  - **Left palette:**
    - Height: left click raises, right click lowers.
    - Terrain brushes: Grass, Rock, Water, Lava, Ice.
    - Tree, Boulder, Mountain, Clear feature.
    - Add hex and Remove hex. Add hex shows ghost hexes around the map's edge so new hexes can be clicked.
    - Zone 1, 2, 3, 4 and Erase zone.
  - **Top bar:**
    - New, which asks for width and height from 6 to 24.
    - Load, a list from `MapCatalog`. Loading a built-in map loads a copy named "<Name> copy".
    - Save, with a name field. It saves through `MapCatalog.Save`, and a confirm prompt appears before overwriting an existing user map.
    - Test play, which goes to the draft screen with this map picked.
    - Back, which returns to the title. It asks first if there are unsaved changes.
  - **Right panel:** `MapValidator.Problems`, live. Save and Test play are disabled while there are problems.
  - Ctrl+Z undoes. Dragging with a brush paints one undo step per drag.
  - Zones show as rings in player colors.
  - The camera works as it does in a match.
  - Esc backs out of open prompts first.
- **`--open=builder`** dev option, used for screenshots.

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Verify.**
  - Run the global verification.
  - Take screenshots of the builder on a new map, the builder with Emberfrost loaded, and the problem list with a broken zone setup. Look at each one.
  - Add a dev option `--builder-script=<file>` that replays a few edits and a save, or test `EditableMap` with a short C# test in a test project if it can be made Godot-free. Prefer moving `EditableMap` into `Tactics.Rules` with xUnit tests: `Edit_RaiseLowerClamp`, `Edit_UndoRestores`, `Edit_LoadBuiltInThenSave_DoesNotTouchBuiltIn` (Review Focus 5, at the catalog path level, in Godot verification).
  - Prove saving: save a map, then pick it on the draft screen and run `--map=<saved id> --autoplay --headless`. It prints `Game over:`.
- [ ] **Step 3:** Add a checklist section "## Map builder" with these lines:
  - every tool edits the map
  - undo works
  - problems update live and block saving
  - saving appears in the draft picker
  - test play starts the draft on that map
  - built-in maps are never overwritten
- [ ] **Step 4: Commit** `feat(godot): in-game map builder`.
