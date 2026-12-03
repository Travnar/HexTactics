# Player Agency Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the human's side of the prototype into deliberate player actions: placing order markers, previewing and rolling attacks, rolling defense and initiative, previewing moves, and choosing which figure acts. Pace the computer's actions so the player can follow them.

**Architecture:** Two small read-only queries are added to `Tactics.Rules` (dice modifiers per attack, move preview), with tests. Everything else is the Godot layer. `EventPlayer` gains *gates*, steps that wait for a player click before continuing, plus banners. New UI panels submit the same commands as before. No command, event or rules outcome changes; a "Roll" button only decides when an already-determined result is shown.

**Tech Stack:** Godot 4.7 .NET (`Godot.NET.Sdk/4.7.2`), C#, .NET 8, xUnit.

**Spec:** `docs/superpowers/specs/2026-12-03-player-agency-design.md` (decisions), on top of `docs/superpowers/specs/2026-12-03-champions-of-shackle-design.md` (game rules).

## Global Constraints

- `Tactics.Rules` and `Tactics.Ai` must not reference Godot; `dotnet test` must keep passing (105 existing tests plus the new ones).
- No change to rules outcomes: `GameRules.Apply` produces the same state and events for the same seed and commands. The existing test `SameSeedSameCommands_SameEvents` must still pass untouched.
- `Combat.AttackDice` and `Combat.DefenseDice` become the sums of `Combat.AttackModifiers` and `Combat.DefenseModifiers`, so the preview and the roll can't disagree.
- Rules code returns kinds and data, never player-facing text. Display strings live in the Godot layer.
- Never assume two players. Initiative, banners and markers work for any player count.
- `--autoplay` must still run a whole game unattended: every gate passes on its own when no human seat exists.
- All pacing times live in `godot/scripts/Pacing.cs`. Every wait uses a scene-tree timer or tween, never `Task.Delay` or wall-clock time, so `--speed` (which sets `Engine.TimeScale`) speeds everything up.
- Commit messages: conventional style, **with no `Co-Authored-By` trailer and no Claude attribution of any kind** (Travis's standing rule).

## Review Focus

1. **The game ends inside a gate:** your Roll defense reveals that your last figure died, or your Roll kills the computer's last figure. Game over must show only after the dice finish revealing, and no button may stay on screen. (Task 3: playtest line "last-figure game over after dice"; Task 3 Step 3: `Drained` fires only after the gate closes.)
2. **"Play again" or a new game while a gate is waiting** (dice tray or initiative panel open): the old game's pending callbacks must not fire into the new game. (Task 3 Step 3: `EventPlayer.Reset()` with a generation counter, called from `NewGame`.)
3. **Clicking the board while the attack panel or a pinned move is open:** no stray command may be sent. Esc and Cancel return to the plain selection. (Task 5 and Task 6 input rules.)
4. **An order marker sits on a unit that is wiped out before its order is revealed:** the turn is skipped (`TurnSkipped`) and that marker must disappear, not linger. (Task 7: marker cleanup on `TurnSkipped`.)
5. **A hex reachable both with and without Leap, or only with Leap:** the preview must show the path the rules will actually take. (Task 2 tests `Preview_LeapOnly_CostIgnoresOneClimb` and `Preview_MatchesReachablePath`.)

---

## File Structure

```
src/Tactics.Rules/
  Combat.cs            modify: AttackModifiers / DefenseModifiers; dice = their sums
  DiceModifier.cs      create: ModifierKind, DiceModifier
  Movement.cs          modify: Movement.Preview, MovePreview record
tests/Tactics.Rules.Tests/
  PreviewTests.cs      create: tests for both queries
godot/scripts/
  Pacing.cs            create: every timing constant
  EventPlayer.cs       modify: gates, banners, Reset, reveal pacing
  GameController.cs    modify: AI pacing, attack/move/order flows, selection
  FigureView.cs        modify: SetMarkers(string)
  VisualCatalog.cs     modify: PathHighlight, MarkerColor
  OrderDraft.cs        create: plain C# draft of the three order slots
  ui/DiceTray.cs       modify: dice revealed one at a time, Roll defense button
  ui/Hud.cs            modify: banner, new panels wired in, remove OrderDialog
  ui/AttackPanel.cs    create
  ui/MovePanel.cs      create
  ui/InitiativePanel.cs create
  ui/OrderTray.cs      create (replaces ui/OrderDialog.cs, which is deleted)
godot/docs/playtest-checklist.md  modify per task
```

Figure ids in tests (from `AbilityTests`): 1 Halveth, 2 Orra, 3–5 Sentinels, 6 Kesh, 7 Vell, 8–10 Skirmishers. Reuse `TestGames`, `Driver` and the `ActiveTurn` pattern from `AbilityTests` (copy it as a private helper in `PreviewTests`).

---

### Task 1: Combat dice modifiers

**Files:** Create `src/Tactics.Rules/DiceModifier.cs`, `tests/Tactics.Rules.Tests/PreviewTests.cs`. Modify `src/Tactics.Rules/Combat.cs`.

**Interfaces:**
- Produces: `public enum ModifierKind { Base, HigherGround, Ability }`
- Produces: `public sealed record DiceModifier(ModifierKind Kind, int Dice, string? AbilityName = null)`. `AbilityName` is the card's `AbilityName` when `Kind == Ability`, otherwise null.
- Produces: `Combat.AttackModifiers(GameState s, Figure attacker, Figure target) : IReadOnlyList<DiceModifier>` and `Combat.DefenseModifiers(GameState s, Figure attacker, Figure defender) : IReadOnlyList<DiceModifier>`. The order is always Base, then HigherGround (only if it applies), then Ability (only if its bonus is above 0, named after the attacker's card for attack and the defender's card for defense).
- Changes: `Combat.AttackDice` / `DefenseDice` return `Sum(m => m.Dice)` of the lists above.

- [ ] **Step 1: Write the failing tests** in `PreviewTests.cs`:
  - `AttackModifiers_FlatGround_BaseOnly`: Halveth (1) at (4,5), Kesh (6) at (5,5), flat. `AttackModifiers(1→6)` equals `[DiceModifier(Base, 3)]`; `DefenseModifiers(1→6)` equals `[DiceModifier(Base, 2)]`.
  - `AttackModifiers_HigherGround_Listed`: same, height 1 at (4,5). Attack equals `[Base 3, HigherGround 1]`.
  - `DefenseModifiers_HoldFast_NamedAfterCard`: the first setup of `HoldFast_OnlyWhenHigherThanAllAdjacentEnemies`. `DefenseModifiers(6→1)` equals `[Base 4, HigherGround 1, DiceModifier(Ability, 1, "Hold Fast")]`.
  - `AttackModifiers_Volley_AfterSquadmateAttacked`: the setup of `Volley_SecondAttackOnSameTarget_GetsBonus`. After figure 8 attacks figure 1 (return early if figure 1 died), `AttackModifiers(9→1)` ends with `DiceModifier(Ability, 1, "Volley")`.
  - `Dice_AreSumsOfModifiers`: on `TwoPlayer(seed)` for seeds 1..5, for every ordered pair of enemy figures, `AttackDice == AttackModifiers.Sum(Dice)` and `DefenseDice == DefenseModifiers.Sum(Dice)`.
- [ ] **Step 2: Run** `dotnet test --filter "FullyQualifiedName~PreviewTests"`. Expected: a compile failure (`AttackModifiers` is not defined).
- [ ] **Step 3: Implement** `DiceModifier.cs` and the two methods in `Combat.cs`, using `Constants.HeightBonusDice` and `Abilities.AttackBonus/DefenseBonus` exactly as the current dice methods do. Then rewrite `AttackDice`/`DefenseDice` as the sums.
- [ ] **Step 4: Run** `dotnet test --filter "Category!=Slow"`. Expected: all tests pass, including the existing `CombatTests` and `AbilityTests`.
- [ ] **Step 5: Commit** `feat(rules): list attack and defense dice modifiers`.

### Task 2: Move preview

**Files:** Modify `src/Tactics.Rules/Movement.cs`, `tests/Tactics.Rules.Tests/PreviewTests.cs`.

**Interfaces:**
- Consumes: `Movement.Reachable`, `Movement.StepCost`, `Disengage.StrikersForStep`, `Abilities.IgnoresDisengage`.
- Produces: `public sealed record MovePreview(int FigureId, Hex Destination, bool UseLeap, IReadOnlyList<Hex> Path, int Cost, IReadOnlyList<int> Strikers)`.
- Produces: `Movement.Preview(GameState s, int figureId, Hex destination, bool useLeap) : MovePreview?`. It returns null when the destination isn't in `Reachable(s, figureId, useLeap)`.
  - `Path` is exactly `Reachable(...)[destination]`, the same path `GameRules` walks.
  - `Cost` is the sum of `StepCost` over the path steps. When `useLeap`, it's reduced by the largest `(StepCost − 1)` on the path, because exactly one step ignores the climb cost and the forced leap step is always the steepest.
  - `Strikers` lists the striker figure ids in the order the rules roll them: for each step, `StrikersForStep(s, mover, from, to)`, concatenated, so a striker may appear more than once. It's empty when the mover's card ignores disengage.

- [ ] **Step 1: Write the failing tests:**
  - `Preview_Unreachable_IsNull`: Halveth (Move 4) on a flat board, destination 6 hexes away gives null.
  - `Preview_MatchesReachablePath`: for Kesh on the `Leap_ClimbsBeyondLimitOnce` board, for every hex in `Reachable(s, 6, true)`, `Preview(...).Path` equals the `Reachable` path, with both `useLeap` true and false.
  - `Preview_CostCountsClimb`: Halveth at (4,5) at height 0, (5,5) at height 1, (6,5) at height 1. The destination (6,5) costs `2 + 1 = 3`.
  - `Preview_LeapOnly_CostIgnoresOneClimb`: on the `Leap_ClimbsBeyondLimitOnce` setup, `Preview(s, 6, H(6,5), false)` is null and `Preview(s, 6, H(6,5), true)` has `Path == [H(6,5)]` and `Cost == 1`.
  - `Preview_Strikers_InRollOrder`: flat board, `.Only(1, 3, 6)`, with Kesh (6) at (5,5), Halveth (1) at (4,5) and Sentinel (3) at (5,4); both are adjacent to Kesh. `Preview(s, 6, H(8,5), false).Strikers` equals `[1, 3]`.
  - `Preview_SlipAway_NoStrikers`: the same layout with Vell (7) in Kesh's place (`.Only(1, 3, 7)`) gives empty `Strikers` for the destination (8,5).
  - `Preview_StrikerCount_MatchesAppliedMove`: for seeds 1..10, Kesh moves away from Halveth in an `ActiveTurn`. The count of `DisengageStruck` events from `GameRules.Apply` equals `Preview(...).Strikers.Count`. Kesh has 6 life, so he can't die from one strike.
- [ ] **Step 2: Run** `dotnet test --filter "FullyQualifiedName~PreviewTests"`. Expected: a compile failure (`Movement.Preview` is not defined).
- [ ] **Step 3: Implement** `MovePreview` and `Movement.Preview` in `Movement.cs`.
- [ ] **Step 4: Run** `dotnet test --filter "Category!=Slow"`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): move preview with cost and disengage strikers`.

### Task 3: Paced event playback, dice reveal, Roll defense, banners, AI pacing

**Files:** Create `godot/scripts/Pacing.cs`. Modify `godot/scripts/EventPlayer.cs`, `godot/scripts/ui/DiceTray.cs`, `godot/scripts/ui/Hud.cs`, `godot/scripts/GameController.cs`, `godot/docs/playtest-checklist.md`.

**Interfaces:**
- Produces: `public static class Pacing` with `const float DieReveal = 0.25f` (time between dice appearing), `ResultHold = 1.2f` (time the result stays up after the last die), `Banner = 1.2f`, `AiMinThink = 0.6f`, `MoveStep = 0.15f`.
- Produces in `DiceTray`: `void Play(string title, IReadOnlyList<DieFace> attack, IReadOnlyList<DieFace>? defense, int wounds, bool waitForDefenseClick, Action done)`. It reveals attack dice one per `DieReveal`. If `defense` isn't null and `waitForDefenseClick` is set, it shows a **Roll defense** button and waits for the click; then it reveals the defense dice one per `DieReveal`, shows the wound line, holds for `ResultHold`, and calls `done` once. Each die is drawn as a small colored panel with the face word (reuse `DiceTray.Face` colors). `void Abort()` hides the tray and drops the pending `done`.
- Produces in `Hud`: `void ShowBanner(string text)`, `void HideBanner()`. The banner is a large centered label near the top of the screen.
- Produces in `EventPlayer`:
  - `Func<int, bool> IsHumanFigure` (default: always false) and `bool Interactive` (false under `--autoplay`).
  - `void EnqueueBanner(string text)`: queues a banner step in the same queue as events, shown for `Pacing.Banner`.
  - `void Reset()`: clears the queue, calls `Hud.Dice.Abort()` and hides the banner, sets `Busy = false`, and increments a private generation counter. Every timer, tween and `done` callback checks that the generation is unchanged before calling `Next`.
  - Behavior: `AttackResolved` calls `Hud.Dice.Play(..., waitForDefenseClick: Interactive && IsHumanFigure(target), done: Next)`. `DisengageStruck` calls `Play` with `defense: null`. `TurnStarted` shows a banner for that player, order and unit, e.g. "Your turn — Order II: Warden Halveth" or "Player 2 (AI) — Order I: Kesh Brokenchain". The banner text is built by `GameController` through a new `Func<TurnStarted, string> TurnBannerText` property.
- Changes in `GameController`:
  - `RunAi` submits only after both the decision task has finished and a `GetTree().CreateTimer(Pacing.AiMinThink)` has fired. Whichever finishes second triggers the submit, which keeps the existing `_gameId` check.
  - In `Submit`, when an AI seat's `EndActivation` succeeds and the game is interactive, call `_player.EnqueueBanner($"{unit name}'s turn is over")` before enqueuing the result's events. Read the unit name from `State.Current` before applying.
  - `NewGame` calls `_player.Reset()` first, and sets `_player.Interactive = !_autoplay` and `_player.IsHumanFigure = id => owner of id is _human`.

- [ ] **Step 1: Implement** the items above. Delete `DiceTray.ShowAttack`, because `Play` replaces it.
- [ ] **Step 2: Build:** run `dotnet build HexTactics.sln`. Expected: `0 Error(s)`. Then run `dotnet test --filter "Category!=Slow"`; all pass.
- [ ] **Step 3: Check the gate code paths by reading them:** `Drained` is raised only when the queue is empty and no gate is open, and every callback checks the generation. That covers Review Focus 1 and 2.
- [ ] **Step 4: Add these playtest checklist lines** under a new heading "## Pacing and rolls": dice appear one at a time; when the computer attacks you, the play stops at **Roll defense** until you press it; every turn opens with a banner; a computer turn ends with "<unit>'s turn is over"; computer actions are readable (never instant); **last-figure game over after dice** (Victory/Defeat appears only after the dice finish, with no button left over); pressing Play again in the middle of a roll starts a clean game.
- [ ] **Step 5: Manual check (Travis):** play a few turns and tick the new lines. Run with `-- --autoplay --speed=8` and confirm a whole game finishes unattended.
- [ ] **Step 6: Commit** `feat(godot): paced dice reveal, Roll defense, turn banners`.

### Task 4: Initiative panel

**Files:** Create `godot/scripts/ui/InitiativePanel.cs`. Modify `godot/scripts/EventPlayer.cs`, `godot/scripts/ui/Hud.cs`, `godot/docs/playtest-checklist.md`.

**Interfaces:**
- Consumes: the `InitiativeRolled(Rolls, TurnOrder)` event; `EventPlayer.Interactive`; `Pacing`.
- Produces: `InitiativePanel : Control` with `void Open(IReadOnlyList<(string Name, Color Color, int Roll)> rows, IReadOnlyList<string> turnOrder, Action done)` and `void Abort()`.
  - The panel shows one row per player (any count) with a d20 showing "?", and a **Roll for initiative** button.
  - On click, the rolls reveal one per `Pacing.DieReveal`. Then the turn order line ("Turn order: You, Player 2") and a **Begin** button appear; Begin calls `done`.
  - Re-rolled ties show only the first roll; the event carries only first rolls, and the turn order line is authoritative.
- In `EventPlayer`: when `Interactive`, `InitiativeRolled` opens the panel with `done: Next`, and `Reset()` also calls `Abort()`. Otherwise it only logs, as today.

- [ ] **Step 1: Implement.** Row names reuse the HUD's wording ("You", "Player N (AI)") through a `Func<PlayerId, string>` set by `GameController`.
- [ ] **Step 2: Build** with `dotnet build HexTactics.sln`. Expected: `0 Error(s)`.
- [ ] **Step 3: Add the checklist line:** after confirming orders, the initiative panel waits for **Roll for initiative**, shows each player's d20, then the turn order and **Begin**.
- [ ] **Step 4: Manual check (Travis)**, plus an `--autoplay` run to completion.
- [ ] **Step 5: Commit** `feat(godot): roll for initiative`.

### Task 5: Attack panel and choosing your own figure

**Files:** Create `godot/scripts/ui/AttackPanel.cs`. Modify `godot/scripts/GameController.cs`, `godot/scripts/ui/Hud.cs`, `godot/docs/playtest-checklist.md`.

**Interfaces:**
- Consumes: `Combat.AttackModifiers/DefenseModifiers` (Task 1), `Tactics.Ai.Odds.Against(attackDice, defenseDice, remainingLife) : (double Expected, double Kill)`.
- Produces: `AttackPanel : Control` with `void Open(string attacker, string target, IReadOnlyList<DiceModifier> attack, IReadOnlyList<DiceModifier> defense, double expected, double kill)`, `event Action? Rolled`, `event Action? Cancelled`, and `bool IsOpen`.
  - Text for each modifier: Base gives "Attack 3" or "Defense 4"; HigherGround gives "Higher ground +1"; Ability gives "<AbilityName> +1".
  - Shows "Expected wounds 1.2 · 35% to destroy" (one decimal, whole percent).
  - Buttons: **Roll** and **Cancel**.
- `GameController` changes:
  - Clicking a red target no longer submits. It stores `_pendingAttack` and opens the panel. **Roll** submits `_pendingAttack`; **Cancel** or Esc closes the panel and keeps the attacker selected.
  - While `IsOpen`, board clicks are ignored (Review Focus 3).
  - `ShowActiveUnit` no longer calls `_hud.Card.ShowFigure`; it hides the card, outlines the unit's ready figures as now, and sets the message to "Your turn: click a highlighted figure to act with it." The card appears only when you click a figure.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Build** with `dotnet build HexTactics.sln`. Expected: `0 Error(s)`.
- [ ] **Step 3: Checklist lines:** clicking an enemy opens the attack panel and nothing is rolled yet; the dice listed match the dice rolled; higher ground and Hold Fast, Shield Wall or Volley appear by name when they apply; Cancel and Esc back out and the figure can still attack; your turn starts with no card shown until you click a figure. Also update the existing "Combat" lines so they say to read the bonuses in the attack panel instead of counting dice.
- [ ] **Step 4: Manual check (Travis).**
- [ ] **Step 5: Commit** `feat(godot): attack preview with Roll and Cancel`.

### Task 6: Move preview and confirm

**Files:** Create `godot/scripts/ui/MovePanel.cs`. Modify `godot/scripts/GameController.cs`, `godot/scripts/VisualCatalog.cs`, `godot/scripts/ui/Hud.cs`, `godot/docs/playtest-checklist.md`.

**Interfaces:**
- Consumes: `Movement.Preview` (Task 2), `LegalCommands.ForTurn`.
- Produces: `VisualCatalog.PathHighlight` (a brighter blue than `MoveHighlight`).
- Produces: `MovePanel : Control` with `void Show(string text, bool leapChoice, bool leapOn)`, `void Hide()`, `event Action? MovePressed`, `event Action<bool>? LeapToggled`.
- `GameController` changes:
  - On mouse motion with a figure selected and no pinned move, pick the hex under the cursor. If it's a legal destination, redraw the selection highlights, paint `Preview.Path` in `PathHighlight`, and show the preview text in the `MovePanel` without the Move button active.
  - Preview text: "Cost 3 of 4" plus "· disengage strike from Warden Halveth" for each striker (names via the existing `FigureName`), or "· uses Leap".
  - Leap choice: let `plain = Preview(..., false)` and `leap = HasLeap ? Preview(..., true) : null`. If both exist, show the **Use Leap** toggle (off by default). If only `leap` exists, the text says "uses Leap" and there's no toggle.
  - Clicking a blue hex pins it as `_pendingMove`, with the panel's **Move** button active. Clicking the same hex again or pressing **Move** submits that `MoveFigure`, with `UseLeap` from the toggle. Clicking another blue hex re-pins. Esc or clicking the selected figure unpins. While pinned, hovering doesn't change the preview.
  - Remove the old instant move-on-click.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Build** with `dotnet build HexTactics.sln`. Expected: `0 Error(s)`.
- [ ] **Step 3: Checklist lines:** hovering a blue hex shows the path and cost; a move that leaves an adjacent enemy names the striker before you commit; the first click pins and the second click moves; Esc unpins; Kesh's **Use Leap** toggle changes the path when both routes exist; a Leap-only hex says "uses Leap". Replace the old Leap line under "Playing as the Unfettered" with these.
- [ ] **Step 4: Manual check (Travis).**
- [ ] **Step 5: Commit** `feat(godot): move preview with confirm and Leap choice`.

### Task 7: Order tray with markers on figures

**Files:** Create `godot/scripts/OrderDraft.cs`, `godot/scripts/ui/OrderTray.cs`. Delete `godot/scripts/ui/OrderDialog.cs` and its `.uid`. Modify `godot/scripts/FigureView.cs`, `godot/scripts/VisualCatalog.cs`, `godot/scripts/ui/Hud.cs`, `godot/scripts/GameController.cs`, `godot/docs/playtest-checklist.md`.

**Interfaces:**
- Produces: `sealed class OrderDraft` (plain C#, no Godot types):
  - `OrderDraft(int slots)`, sized from `Constants.OrdersPerRound`.
  - `int? Picked`, `void Pick(int slot)` (picking a placed slot un-places it and picks it).
  - `bool PlaceOn(string unitId, int figureId)`: places `Picked`, or the lowest empty slot when nothing is picked, then clears `Picked`. It returns false when every slot is full and nothing is picked.
  - `(string UnitId, int FigureId)? this[int slot]`, `bool Complete`, `IReadOnlyList<string> UnitIds()` (valid only when `Complete`), and `IEnumerable<int> SlotsOnFigure(int figureId)`.
- Produces: `OrderTray : Control` with `void Open(OrderDraft draft)`, `void Refresh()`, `event Action<int>? ChipPressed`, `event Action? Confirmed`.
  - It has chips I, II and III (`Hud.Numeral`). A picked chip is highlighted, and a placed chip shows its unit's short name.
  - **Confirm orders** is disabled until `draft.Complete`.
- Produces: `FigureView.SetMarkers(string text)`, a second `Label3D` above the name in `VisualCatalog.MarkerColor` (gold). Empty text hides it.
- `GameController` changes:
  - It replaces `OrderDialog` with the tray. During AssignOrders, when the tray is open, clicking one of your figures calls `draft.PlaceOn`, then refreshes the tray and the markers. Clicking other figures only shows their card.
  - Markers render as, for example, "I · III" on that figure.
  - After you confirm, the markers stay. On `TurnStarted` or `TurnSkipped` for the human with order index k, slot k's marker is removed (Review Focus 4); on `RoundEnded` all are cleared. Route these through an `EventPlayer` callback `Action<GameEvent>? Observed`, invoked for every event as it plays.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Build** with `dotnet build HexTactics.sln`. Expected: `0 Error(s)`.
- [ ] **Step 3: Checklist:** replace the "## Orders" section with these lines:
  - Nothing is pre-filled.
  - Pick chip II, then click Halveth, and "II" floats over Halveth.
  - Click a figure with no chip picked, and the lowest free order goes on it.
  - Pick up a placed chip and move it.
  - Two or three markers can go on one unit.
  - Confirm stays disabled until all three are placed.
  - Each marker disappears when its order is revealed, and a marker on a unit wiped out before its turn disappears when that turn is skipped.
- [ ] **Step 4: Manual check (Travis)**, plus an `--autoplay` run to completion, because the AI seats must not need the tray.
- [ ] **Step 5: Run everything:** `dotnet test` (the full suite, including the slow tests). Expected: all pass, 105 existing tests plus the new `PreviewTests`.
- [ ] **Step 6: Commit** `feat(godot): place order markers on figures`.
