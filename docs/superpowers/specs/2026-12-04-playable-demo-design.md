# Playable Demo: Design

Date: 2026-12-04 · Requested by Travis ("run wild with core features, UI and models; make the demo feel like a semi-playable game") · Status: Claude's calls, for Travis to correct

## 1. Intent

The rules work and the player now makes every decision, but the demo still looks and flows like a test harness. You get capsules on flat-colored columns, a draft panel floating over the board, no menu, no way to pause or restart, figures that slide, and silent combat. This milestone makes it feel like a small game. You open it to a title screen, draft, and play a match you can follow at a glance, with figures you can tell apart, moves and blows you can see, and sound. It ends on a result screen and takes you back to the menu.

Gameplay depth comes next. The unit-abilities design (`2026-12-03-unit-abilities-design.md`) is the next milestone, amended for drafting (section 7).

## 2. Goals, non-goals, anti-goals

**Goals**
- **A game flow.**
  - **The flow:** title screen, then draft, then match, then result, then back to the title or a rematch.
  - **Pause menu** (Esc): Resume, Restart match, Main menu, Quit. Sound and game speed settings are reachable from the title screen and the pause menu.
  - **"How to play"**: one screen of rules.
- **Figures you can tell apart.** Every unit gets its own low-poly model, built in code from primitive shapes, so each one reads by silhouette. A colored base shows the owner.
- **A board that looks like terrain.**
  - Each terrain type gets its own top and side materials, and water looks like water.
  - Real lighting with shadows, a sky, and a tabletop under the map.
  - The hex under the cursor is outlined.
- **Visible action.**
  - Figures hop hex to hex along their real path.
  - Melee attackers lunge, and ranged attackers fire a projectile.
  - Wounds pop up as floating numbers.
  - Destroyed figures topple and sink.
  - Selection and active-unit rings.
  - All timing comes from `Pacing` and is scaled by speed.
- **A clearer HUD.**
  - A shared visual theme.
  - A roster panel listing each player's units with life pips and order state.
  - A turn-order strip for the current round.
- **Sound.** Short effects are synthesized in code (no asset files): UI click, step, dice, hit, block and destroy. There is a mute setting.

**Non-goals**
- Rules changes. `Tactics.Rules` and `Tactics.Ai` are untouched in this milestone.
- Imported art or audio files, music, multiple maps, save games, online play, and controller support.

**Anti-goals**
- Anything that looks like an existing game's figures, logos or UI. Every model and screen is our own.
- Animation that decides outcomes. The view only shows events the rules produced.
- Breaking `--autoplay` or headless runs. Animations, sound and menus must all work headless, and autoplay goes straight to a match.

## 3. Constraints

All existing constraints hold:
- The rules have no Godot dependency.
- Nothing assumes two players. The roster, turn strip and colors work for up to `MaxPlayers`.
- Art is swappable through visual ids. All model, material and sound choices live in the view's catalog classes.
- The display name lives in one setting.
- There is no Claude attribution, and commit messages carry no "(ai)" scope.

## 4. Approaches considered

1. **Models built in code from primitives (chosen).** No asset pipeline, fully original, quick to change, and a model can be swapped for a real scene later through `VisualCatalog`. The cost is that it looks low-poly, which suits a placeholder.
2. **Imported free asset packs.** Better looking, but licensing, style mismatch, and repo weight. The figures would also stop being distinctly ours.
3. **2D billboard sprites.** Cheap, but they fight the 3D height that is the genre's core.

For sound, synthesis in code was chosen over asset files for the same reasons.

## 5. Design (my calls)

- **Structure.** `GameController.cs` (714 lines) is split before the new work lands. Move preview, order markers and dev arguments move into their own classes. A small app-flow node owns screen state: Title, Draft, Match, Paused, Result. This is a refactor inside `godot/` with no behavior change, so it doesn't count as a big structural change.
- **Theme.** One `UiTheme` builds a Godot `Theme` in code: dark slate panels, gold accent, rounded corners, button states and font sizes. It is applied at the HUD root, so the panels stop setting their own styles.
- **Models.** `FigureModels` has one builder per visual id and a generic fallback for each unit kind:
  - Halveth: helm and tower shield
  - Orra: robe and hooked chain
  - Sentinels: spear and kite shield
  - Kesh: broken wrist chains and a heavy axe
  - Vell: hood and twin daggers
  - Skirmishers: bow and quiver

  The base disc carries the player color, and the body carries the faction palette. Flashing a figure tints all of its materials.
- **Board.**
  - Top and side materials by terrain: grass over earth, rock, and translucent water set lower than the land.
  - A `WorldEnvironment` with a procedural sky, a sun with shadows, and tonemapping.
  - A table plane under the map.
  - A hover outline drawn as a hex ring mesh.
- **Animation.**
  - `EventPlayer` drives the figure motions: move, pull, attack, wound and destroy. The durations live in `Pacing`, and its gates and generation logic stay as they are.
  - Idle figures bob slightly.
- **HUD.**
  - The roster panel goes on the left, under the status bar. You can click one of your own units to select its first figure on your turn.
  - The turn strip sits at the top center and shows the initiative order with the current turn highlighted.
- **Sound.** `SoundBank` synthesizes `AudioStreamWav` buffers once at startup, and a pool of players plays them. Settings live in `user://settings.cfg`: master volume, mute, and game speed. The `--speed` argument overrides the saved speed.

## 6. Left to the builder

Exact colors, mesh proportions, layout pixel sizes, sound recipes, and animation curves.

## 7. Next milestone (for the record)

Unit abilities, following `2026-12-03-unit-abilities-design.md` with these amendments, because drafting replaced fixed armies:
- The four new units join the draft pool with point costs.
- The presets stay faction armies within the budget.
- Costs are recalibrated with `tools/Balance`.
- `ArmyDrafter` still enumerates subsets of the full card list (10 cards is 1,024 subsets).
