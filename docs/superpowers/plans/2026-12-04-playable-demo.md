# Playable Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Godot demo feel like a small game. It gets a title and pause menu, distinct unit models, terrain that looks like terrain, animated moves and attacks, a clearer HUD and synthesized sound, with no rules changes.

**Architecture:** View-only work in `godot/`. First `GameController` is split into focused classes. Then each feature lands in its own class:
- `AppFlow`: screens
- `UiTheme`: theme
- `FigureModels`: models
- `BoardView` and `WorldDressing`: board and environment
- `EventPlayer` and `FigureView`: animation
- `RosterPanel` and `TurnStrip`: HUD
- `SoundBank` and `Settings`: sound and settings

`Tactics.Rules` and `Tactics.Ai` are untouched.

**Tech Stack:** Godot 4.7.2 .NET, C# net8.0.

**Spec:** `docs/superpowers/specs/2026-12-04-playable-demo-design.md`

## Global Constraints

- Don't change `src/` or `tests/` (Rules and Ai are untouched), except where a task explicitly names a test.
- Nothing assumes two players: the roster, turn strip and colors work for 2 to `Constants.MaxPlayers` seats.
- All art, color and sound choices live in catalog classes (`VisualCatalog`, `FigureModels`, `SoundBank`), keyed by visual id or event kind.
- All timings live in `Pacing` and are scaled by the speed setting. No new magic-number durations anywhere else.
- `--autoplay` goes straight to a match, runs unattended and quits on game over. Headless runs (`--headless`) must not crash on audio, shadows or tweens.
- The view shows only events the rules produced. Animation never decides an outcome.
- Every model and screen is original. Nothing imitates an existing game's figures, logos or UI.
- Commits are conventional, with **no `Co-Authored-By` trailer, no Claude or AI attribution, and no `(ai)` scope**.
- Every task's verification:
  - `dotnet build HexTactics.sln` gives 0 errors and 0 warnings.
  - `dotnet test --filter "Category!=Slow"` passes.
  - The headless smoke prints `Game over:`. The command is `"$GODOT" --headless --path godot -- --autoplay --speed=10`, with `GODOT="C:/Users/Travis Zillmer/Downloads/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64_console.exe"`.
  - Screenshots via `--screenshot=<path> --frames=N`, written outside the repo, are looked at, and any visible defects are fixed.
- Commit any new `.cs.uid` files Godot generates for new scripts.
- Don't touch the untracked files you didn't create.

## Review Focus

1. **Leaving a match mid-playback.** Pausing, then choosing Restart or Main menu while dice are revealing or the computer is mid-turn, must abort cleanly. No stale timer or tween may act on the new game (`EventPlayer.Reset`, `DiceTray.Abort`, generation counters). Covered in the Task 2 smoke steps.
2. **Headless and autoplay.** With no audio device and no window, sound, shadows and tweens must not crash or hang, and autoplay skips the title screen. Covered by every task's headless smoke.
3. **A figure destroyed or pulled during an animation.** Tweens are killed or finished on reset. A destroyed figure can't be picked: its collision is disabled. No figure is left mid-air. Covered in the Task 5 steps.
4. **More than two players.** With 3 to 8 seats, the roster and turn strip fit or scroll, and colors stay distinct. Covered in the Task 6 step using `--players=4` (a dev option added there).
5. **Speed extremes.** At `--speed=10` and with the slowest setting, animations scale and no duration is zero or negative. Covered in Task 5 (`Pacing` clamp).

---

### Task 1: Split GameController (no behavior change)

**Files:**
- Create `godot/scripts/DevOptions.cs`, `godot/scripts/MovePreviewController.cs` and `godot/scripts/OrderMarkers.cs`.
- Modify `godot/scripts/GameController.cs`.

**Interfaces:**
- Produces:
  - `DevOptions.Parse(IEnumerable<string> args) : DevOptions`, a record holding `Autoplay`, `StartArmy`, `Speed`, `ScreenshotPath` and `ScreenshotFrames`. Keep every option it parses today.
  - `MovePreviewController`, which owns the hover, pinned destination, Use Leap state and the move path highlights now in `GameController`, including `ClearMovePreview`, `UnpinMove`, `OnHover`, `ClickDestination`, `OnMovePressed` and `OnLeapToggled`.
  - `OrderMarkers`, which owns the human's floating order markers, including `RefreshMarkers` and `MoveMarkersOff`.
- `GameController` keeps game setup, command submission, AI turns and selection. Target: under 450 lines.

- [ ] **Step 1:** Move the code into the three classes, wired by constructor or delegates, and change no behavior.
- [ ] **Step 2:** Run the global verification, take a screenshot of the draft screen, and run `--start=ironbound --screenshot=... --frames=200` to show a match in progress. The behavior and visuals match before and after.
- [ ] **Step 3:** Commit `refactor(godot): split move preview, order markers and dev options out of GameController`.

### Task 2: App flow, theme, title, pause, how to play and settings

**Files:**
- Create:
  - `godot/scripts/AppFlow.cs`
  - `godot/scripts/Settings.cs`
  - `godot/scripts/ui/UiTheme.cs`
  - `godot/scripts/ui/TitleScreen.cs`
  - `godot/scripts/ui/PauseMenu.cs`
  - `godot/scripts/ui/HowToPlayPanel.cs`
  - `godot/scripts/ui/SettingsPanel.cs`
- Modify:
  - `GameController.cs`
  - `Hud.cs`
  - `GameOverPanel.cs`
  - `StartPanel.cs`
  - `Pacing.cs`
  - every `ui/*.cs` panel that sets its own panel or button styles (drop those styles in favor of the theme)
  - `godot/docs/playtest-checklist.md`

**Interfaces:**
- **`enum Screen { Title, Draft, Match, Paused, Result }`**. `AppFlow.Show(Screen)` and the `AppFlow.Current` property. `AppFlow` is the only code that toggles the top-level panels' visibility.
- **`Settings`** (static), with these values:

  | Property | Range | Default |
  |---|---|---|
  | `MasterVolume` | 0..1 | 0.8 |
  | `Muted` | bool | false |
  | `GameSpeed` | 0.5..3 | 1 |

  - `Load()` and `Save()` use `user://settings.cfg` (ConfigFile).
  - `--speed` overrides `GameSpeed` for the run and isn't saved.
  - `Pacing` reads its scale from `Settings.GameSpeed`.
- **`UiTheme.Build() : Theme`**, applied to the HUD root:
  - dark slate panels
  - gold accent `VisualCatalog.MarkerColor`
  - 6 px corner radius
  - normal, hover, pressed and disabled button styles
  - default font size 16
- **Title screen:**
  - the game title from `ProjectSettings` `application/config/name`
  - a subtitle "A hex tactics skirmish"
  - buttons: **Play** (opens the Draft screen), **How to play**, **Settings**, **Quit**
  - the board shows behind it with the camera slowly orbiting
- **Pause menu** opens with Esc during a match. Pausing stops `GetTree().Paused`; the menus use `ProcessMode = Always`. Its buttons:
  - **Resume**
  - **Restart match**: same armies, new seed
  - **Settings**
  - **Main menu**
  - **Quit**

  Esc closes any open sub-panel first: Attack panel (cancel), then Settings, then the pause menu.
- **How to play:** one scrollable panel with original rules text covering orders (3 markers, hidden), initiative, activation (move then attack), height (climb, higher-ground +1 die), dice faces (Blade hits, Shield blocks, Crest counts for both), disengage strikes, and winning (last team standing, or most life after round 12).
- **Result screen** replaces `GameOverPanel`'s look and has **Rematch** (same armies) and **Main menu**.
- `--autoplay` and `--start` skip the title screen.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the global verification. Take screenshots of the title, how to play, settings, the pause menu over a match (add a dev option `--pause-at-frame=N`, or open it through `--screenshot`-time code), and the result screen. Look at each one.
- [ ] **Step 3: Review Focus 1.** Add a dev option `--restart-at-frame=N`, which triggers Restart match at frame N during autoplay. Run `--autoplay --speed=3 --restart-at-frame=400 --headless`. It must still print exactly one `Game over:` and no errors.
- [ ] **Step 4:** Checklist: add a "## Menus" section with these lines:
  - title buttons work
  - Esc pauses and resumes
  - Restart mid-attack starts a clean game
  - Main menu returns to the title
  - settings persist across launches
  - speed changes pacing
  - mute silences sound
- [ ] **Step 5:** Commit `feat(godot): title screen, pause menu, settings and UI theme`.

### Task 3: Unit models

**Files:**
- Create `godot/scripts/FigureModels.cs`.
- Modify `VisualCatalog.cs`, `FigureView.cs` and `godot/docs/playtest-checklist.md`.

**Interfaces:**
- **`FigureModels.Build(string visualId, UnitKind kind, Color owner, Color faction) : FigureModel`**, where `FigureModel` is a record of:
  - `Node3D Root`
  - `float Height` (the top of the model, for the label and markers)
  - `float Radius` (for picking and the rings)
  - `IReadOnlyList<StandardMaterial3D> Materials`
- An unknown visual id gets the generic builder for its kind. `VisualCatalog.FigureScene` stays: a non-null scene still wins.
- **Builders by current `visualId`** (read the ids from `data/cards.json`):

  | Unit | Look |
  |---|---|
  | Halveth | broad, helmed, with a tall rectangular shield |
  | Orra | robed cone body, with a chain ring and hook on a staff |
  | Sentinels | slim, with a spear and a kite shield |
  | Kesh | bulky, with a two-handed axe and broken chain links at the wrists |
  | Vell | hooded, slim, with two daggers |
  | Skirmishers | light, with a bow and quiver |

  - Every model stands on a base disc in the owner color with a darker rim.
  - The body is in the faction palette, taken from `VisualCatalog.FactionColor`.
  - Heroes are about 1.2 tall and squad figures about 0.85. Primitive meshes only.
- **`FigureView`:**
  - `Flash(Color)` tints every material and fades back.
  - `SetSelected(bool)` shows a gold ring at the base.
  - `SetActive(bool)` shows a pulsing ring in the owner color for the active unit's figures, replacing the current outline method if one exists.
  - Figures bob idly: about 0.03 units over about 2 s, with a random phase.
  - Picking uses the model's `Radius` and `Height`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the global verification. Take a close-up screenshot of both armies (add a dev option `--camera-focus=<figureId>` if needed). Every unit must be identifiable by silhouette alone, so look at it and say how in the report.
- [ ] **Step 3:** Checklist line: each unit is recognizable by shape, and the owner color is on its base.
- [ ] **Step 4:** Commit `feat(godot): distinct low-poly unit models`.

### Task 4: Board and environment

**Files:**
- Create `godot/scripts/WorldDressing.cs`.
- Modify `BoardView.cs`, `VisualCatalog.cs`, `GameController.cs` (to call `WorldDressing`) and `godot/docs/playtest-checklist.md`.

**Interfaces:**
- **`VisualCatalog`:**
  - `TerrainTop(Terrain) : Color` and `TerrainSide(Terrain) : Color`:
    - Grass: green top, earth sides.
    - Rock: grey top, darker sides.
    - Water: translucent blue top (alpha about 0.75) with slight roughness, sitting about 0.15 lower than a land column of the same height.
  - The current `TerrainColor` is removed or kept as the top color.
- **Columns:** a top cap and sides with separate materials, plus a subtle per-hex tint jitter, stable by hex coordinates.
- **`WorldDressing.Build(Node3D parent, Vector3 boardCenter, float boardRadius)`:**
  - a `WorldEnvironment` with a procedural sky, filmic or ACES tonemapping and mild ambient light
  - a `DirectionalLight3D` sun with shadows
  - a large dark wood-colored table plane under the board
- **`BoardView.SetHover(Hex?)`** draws a thin gold hex outline ring on top of the hovered hex.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the global verification and take a screenshot of a match. Height levels must be readable, water must look like water, and shadows must fall. Check that headless doesn't crash on shadows.
- [ ] **Step 3:** Checklist line: terrain types are distinct, the hovered hex is outlined, and shadows show height.
- [ ] **Step 4:** Commit `feat(godot): terrain materials, lighting and hover outline`.

### Task 5: Animated events

**Files:**
- Modify `EventPlayer.cs`, `FigureView.cs`, `Pacing.cs` and `godot/docs/playtest-checklist.md`.
- Create `godot/scripts/FloatingText.cs`.

**Interfaces:**
- **New `Pacing` constants:** `HopPerHex`, `HopHeight`, `Lunge`, `Projectile`, `Topple` and `FloatText`. A `Pacing.Scaled(float seconds)` helper returns `max(seconds / speed, 0.01)`, and every pacing use goes through it (Review Focus 5).
- **Animations:**
  - `FigureMoved`: hop along `Path`, one hop per hex with an arc of `HopHeight` plus the height difference, facing the direction of travel.
  - `FigurePulled`: slide without a hop.
  - `AttackResolved` and `DisengageStruck`:
    - The attacker turns to face the target.
    - Melee (distance 1): a lunge toward the target and back.
    - Ranged: a small glowing projectile arcs from attacker to target.
    - Then the existing dice tray plays.
    - Then, if wounds > 0, the target flashes red and `FloatingText` shows "-N" in red. With 0 wounds it shows "Blocked" in blue.
  - `FigureDestroyed`: topple about 80° and sink below the hex top, then hide. Its pick collision is disabled at the start (Review Focus 3).
- `EventPlayer.Reset` kills running tweens and snaps figures to their logical hexes. `GameController` provides a `Func<int, Vector3?>` for each figure's current hex top.
- **`FloatingText.Spawn(Node3D parent, Vector3 at, string text, Color color)`** rises and fades over `Pacing.FloatText`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the global verification at `--speed=10`, and once at `--speed=1` with a screenshot mid-move and mid-attack (pick frames by trial).
- [ ] **Step 3:** Run the Review Focus 1 and 3 check: `--autoplay --restart-at-frame=N` for 3 values of N, headless. Each run gives one `Game over:` and no errors.
- [ ] **Step 4:** Checklist lines: moves hop along the shown path, melee lunges, ranged shots fly, wounds float up, and destroyed figures topple.
- [ ] **Step 5:** Commit `feat(godot): animated moves, attacks and destruction`.

### Task 6: Roster panel and turn strip

**Files:**
- Create `godot/scripts/ui/RosterPanel.cs` and `godot/scripts/ui/TurnStrip.cs`.
- Modify `Hud.cs`, `GameController.cs`, `DevOptions.cs` and `godot/docs/playtest-checklist.md`.

**Interfaces:**
- **`RosterPanel.Refresh(GameState state, PlayerId viewer, Func<PlayerId,string> playerName)`:** one section per player, in seat order, headed by the name in the player color. One row per unit:
  - the short name
  - life pips per figure: filled for remaining life, hollow for lost, struck through when destroyed
  - order state:
    - your own units show the markers you placed
    - other players' units show only revealed or used orders, read from `PlayerView.For(state, viewer)`, so no hidden information leaks
  - It scrolls when taller than the space available.
  - Clicking one of your own units during your turn selects its first living figure, if that figure can act.
- **`TurnStrip.Refresh(GameState state, Func<PlayerId,string> playerName)`:** shows this round's turn order as chips, "P1 · I", in player colors. The current turn is highlighted, and finished turns are dimmed. It is hidden before initiative.
- **`DevOptions --players=N`** (2..`MaxPlayers`, autoplay only) sets up an N-seat free-for-all on the existing map:
  - Use the board's start zones.
  - If there are fewer zones than N, print an error and fall back to 2.
  - Each seat drafts with `ArmyDrafter`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the global verification. Take screenshots of a 2-player match mid-round, and of `--players=4 --autoplay` if Chainridge has 4 zones, for Review Focus 4.
- [ ] **Step 3:** Checklist lines: the roster shows every unit's life and your orders, the enemy's orders stay hidden until revealed, and the turn strip follows initiative.
- [ ] **Step 4:** Commit `feat(godot): roster panel and turn order strip`.

### Task 7: Sound

**Files:**
- Create `godot/scripts/SoundBank.cs`.
- Modify `EventPlayer.cs`, `ui/Ui.cs` (the button click), `DiceTray.cs`, `Settings.cs`, `SettingsPanel.cs` and `godot/docs/playtest-checklist.md`.

**Interfaces:**
- `enum Sfx { Click, Step, Dice, Hit, Block, Destroy, TurnStart, Victory }`
- `SoundBank.Init(Node parent)` synthesizes each sound once into an `AudioStreamWav` (16-bit mono, 22050 Hz). The recipes are the builder's choice, for example:
  - Click: a short sine blip.
  - Dice: noise bursts.
  - Hit: a low thump with noise.
  - Victory: a 3-note rising arpeggio.
- `SoundBank.Play(Sfx)` uses a pool of 8 `AudioStreamPlayer`s, sets the volume from `Settings.MasterVolume` and `Muted`, and never throws when there is no audio device (headless).
- **Hooks:**
  - Every `Ui.Button` press plays Click.
  - Each hop plays Step.
  - Each die reveal plays Dice.
  - A wound plays Hit, and a 0-wound defense plays Block.
  - `FigureDestroyed` plays Destroy.
  - `TurnStarted` plays TurnStart.
  - Game over plays Victory.
- The settings panel's volume slider and mute toggle act live and persist.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the global verification. The headless smoke must still pass.
- [ ] **Step 3:** Checklist lines: buttons click, dice rattle, hits thump, the volume slider works, and mute silences everything.
- [ ] **Step 4:** Commit `feat(godot): synthesized sound effects`.
