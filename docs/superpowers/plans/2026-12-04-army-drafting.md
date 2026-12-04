# Army Drafting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Players draft their own armies from all unit cards under a point budget. The computer drafts its own army, and the point costs are calibrated by AI-vs-AI simulation.

**Architecture:** Costs live in card data. Draft validation is a pure query in `Tactics.Rules`, and the computer's draft lives in `Tactics.Ai`. A drafted army becomes an ordinary `Army` record handed to the unchanged `GameSetup.Create`. A small console tool runs the balance simulations. Godot gets a draft screen in place of the faction buttons.

**Tech Stack:** C# / .NET 8, xUnit, Godot 4.7 .NET.

**Spec:** `docs/superpowers/specs/2026-12-04-army-drafting-design.md` (plus `2026-12-03-champions-of-shackle-design.md` for the rules).

## Global Constraints

- `Tactics.Rules` and `Tactics.Ai` have no Godot reference. `GameRules.Apply` outcomes don't change, and every existing test keeps passing.
- Never assume two players or a fixed army size. The budget is `Constants.ArmyPointBudget`; costs come only from `data/cards.json`.
- An army holds each card at most once (unit ids are `"{seat}:{cardId}"`).
- The computer drafts without seeing any other player's draft.
- Tests must not hard-code calibrated cost values, because Task 3 changes them. Assert relationships, or use inline test card data.
- Commit messages: conventional style, **with no `Co-Authored-By` trailer and no Claude attribution of any kind**.

## Review Focus

1. **An army whose figures overflow the start zone** (for example several squads): `Validate` must reject it before `GameSetup` throws. (Task 1 test `Validate_TooManyFigures_Rejected`.)
2. **Budget edge:** an army costing exactly the budget is valid, and one point over is not. (Task 1 test `Validate_ExactBudget_OkOnePointOver_Rejected`.)
3. **The drafter on a budget too small for any card** returns an empty list rather than looping or throwing, and callers handle that. (Task 2 test `Drafter_BudgetTooSmall_ReturnsEmpty`.)
4. **Determinism:** the same seed gives the same computer draft. (Task 2 test `Drafter_SameSeed_SameArmy`.)
5. **The draft screen with an invalid army:** Start stays disabled and the reason is shown. (Task 4 checklist line.)

---

### Task 1: Card costs and draft validation

**Files:** Modify `data/cards.json`, `src/Tactics.Rules/UnitCard.cs`, `src/Tactics.Rules/CardLoader.cs`, `src/Tactics.Rules/Constants.cs`. Create `src/Tactics.Rules/Draft.cs`, `tests/Tactics.Rules.Tests/DraftTests.cs`.

**Interfaces:**
- `UnitCard` gains `int Points`, added as the last positional parameter, after `VisualId`. Update every construction site, including test helpers. `CardLoader` reads `points` and rejects values below 1 with a `FormatException`.
- `Constants.ArmyPointBudget = 300`, a starting value that Task 3 may change.
- Initial costs, to be replaced in Task 3: halveth 90, orra 80, sentinels 70, kesh 110, vell 80, skirmishers 100.
- `public static class Draft`:
  - `int Cost(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyList<string> cardIds)`
  - `int Figures(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyList<string> cardIds)`
  - `string? Validate(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyList<string> cardIds, int budget, int zoneSize)`. It returns null when the army is valid. Otherwise it returns one reason, checked in this order: empty ("Pick at least one unit."), unknown card, duplicate card, over budget ("Army costs X, budget is Y."), too many figures ("Army has N figures; the start zone holds M.").

- [ ] **Step 1: Write the failing tests** in `DraftTests.cs`, using inline card JSON with known costs (`CardLoader.FromJson`):
  - `Cost_SumsPoints`
  - `Validate_Empty_Rejected`
  - `Validate_UnknownCard_Rejected`
  - `Validate_Duplicate_Rejected`
  - `Validate_ExactBudget_OkOnePointOver_Rejected`
  - `Validate_TooManyFigures_Rejected`: zone size 4 with a 3-figure squad and a 3-figure squad is rejected; with a hero and a squad it's ok.
  - `Loader_RejectsZeroPoints`
  - `RealCards_PresetsAreValid`: the real `ironbound` and `unfettered` armies from `data/armies.json` validate against the real budget and a zone size of 12.
- [ ] **Step 2: Run** `dotnet test --filter "FullyQualifiedName~DraftTests"`. Expected: a compile failure.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `dotnet test --filter "Category!=Slow"`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): card point costs and army draft validation`.

### Task 2: Computer army drafter

**Files:** Create `src/Tactics.Ai/ArmyDrafter.cs`, `tests/Tactics.Ai.Tests/DrafterTests.cs`. Modify `tests/Tactics.Ai.Tests/AgentTests.cs` (one new slow smoke test).

**Interfaces:**
- Consumes: `Draft.Validate`, `Draft.Cost`, `Rng`.
- Produces `public static class ArmyDrafter`, method `IReadOnlyList<string> Choose(IReadOnlyDictionary<string, UnitCard> cards, int budget, int zoneSize, ulong seed)`.
  - It lists every valid army: every non-empty subset of the cards, ordered by card id. With up to roughly 16 cards that's 2^16, which is fine. Above 16 cards it throws `NotSupportedException` with a clear message, a deliberate limit for now.
  - It keeps the armies whose cost is at least 85% of the best achievable cost, then picks one uniformly with `Rng(seed)`.
  - It returns card ids in card-id order, or an empty list when no card fits.

- [ ] **Step 1: Write the failing tests:**
  - `Drafter_ResultIsValid` (seeds 1..50, against the real cards).
  - `Drafter_SameSeed_SameArmy`.
  - `Drafter_Varies_AcrossSeeds`: at least 2 distinct armies over seeds 1..50.
  - `Drafter_BudgetTooSmall_ReturnsEmpty`.
  - `Drafter_SpendsMostOfBudget`: the cost is at least 85% of the best valid cost.
- [ ] **Step 2: Add a slow smoke test** `Smoke_DraftedArmies_AllTerminate` (`[Trait("Category","Slow")]`). For seeds 1..60, both seats draft with `ArmyDrafter` (seed and seed+1000), the game runs on Chainridge via `MatchRunner`, and every game reaches GameOver.
- [ ] **Step 3: Run** the new fast tests. Expected: compile failure, then implement, then PASS. Then run `dotnet test`, including the slow tests, once.
- [ ] **Step 4: Commit** `feat(ai): computer army drafter`.

### Task 3: Balance tool and cost calibration

**Files:** Create `tools/Balance/Balance.csproj` (a net8.0 console app referencing Rules and Ai, added to `HexTactics.sln`) and `tools/Balance/Program.cs`. Modify `data/cards.json` (costs), `src/Tactics.Rules/Constants.cs` (budget, if changed), and `README.md` (one "Balance" section). Create `docs/balance/2026-12-04-calibration.md`.

**Interfaces:**
- Command: `dotnet run --project tools/Balance -c Release -- --games N --seed S`.
- It plays N seeded 1v1 Chainridge games. Each seat drafts with `ArmyDrafter` at a different seed, and seats alternate zones 0 and 1.
- It prints:
  - (a) for each card: games included, win rate when included, and win rate when not included
  - (b) the presets' head-to-head: 100 games with ironbound in seat 0 and 100 swapped, giving each preset's win rate
  - (c) the draw rate
- Its output is plain text, deterministic for a given seed.

- [ ] **Step 1: Implement the tool.** Run it with `--games 400 --seed 1` on the Task 1 costs and save the output.
- [ ] **Step 2: Calibrate.** Adjust the costs in `data/cards.json`, and `Constants.ArmyPointBudget` if needed, in rounds of `--games 400`. The targets: every card's win rate when included between 45% and 55%; the presets' head-to-head between 40% and 60%; both presets still valid under the budget. The costs may also change the preset armies' validity, and `RealCards_PresetsAreValid` must keep passing. Stop after 8 rounds even if the targets aren't met, and report the closest result.
- [ ] **Step 3: Write** `docs/balance/2026-12-04-calibration.md` with the starting output, each round's changes, the final output, and whether the targets were met. Add the README section explaining how to run the tool.
- [ ] **Step 4: Run** `dotnet test`, the full suite. Expected: all pass.
- [ ] **Step 5: Commit** `feat(tools): balance simulator and calibrated unit costs`.

### Task 4: Godot draft screen

**Files:** Create `godot/scripts/ui/DraftPanel.cs`. Modify `godot/scripts/ui/StartPanel.cs` (it becomes the draft screen host, or is replaced by `DraftPanel` with `Hud.Start` pointing at it; implementer's choice, keeping one start screen), `godot/scripts/ui/Hud.cs`, `godot/scripts/GameController.cs` and `godot/docs/playtest-checklist.md`.

**Interfaces:**
- Consumes: `Draft.Validate`, `Draft.Cost`, `Draft.Figures`, `Constants.ArmyPointBudget`, `ArmyDrafter.Choose`, and the start zone size `board.StartZones[zone].Count`.
- The start event becomes `event Action<IReadOnlyList<string>>? StartRequested`, carrying the human's card ids.
- Behavior of the draft screen:
  - one row per card: name in faction color, faction, cost, "Life L · Move M · Range R · Attack A · Defense D", ability name and text, and an Add/Remove toggle button
  - a footer showing "Points X / BUDGET · N figures"
  - the reason from `Draft.Validate` when the army is invalid
  - preset buttons "The Ironbound" and "The Unfettered" that load `data/armies.json` armies
  - **Start** enabled only when the army is valid
- `GameController.NewGame` takes the human's card ids. It builds `Army("draft-0", "Your army", ids)` and the computer's `Army("draft-1", "Computer's army", ArmyDrafter.Choose(cards, budget, zone1Size, seed))`, then calls `GameSetup.Create` with those. It logs "Computer's army: Kesh Brokenchain, Vell Thornwise, …".
- The `--start=ironbound|unfettered` dev option keeps working: it maps to the preset's card ids, and the computer still drafts. `--autoplay` drafts both seats with `ArmyDrafter`.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Build** with `dotnet build HexTactics.sln`. Expected: 0 errors. Run `dotnet test --filter "Category!=Slow"`; all pass. Run the headless smoke `Godot_v4.7.2-stable_mono_win64_console.exe --path godot -- --autoplay --speed=10`; it prints `Game over:`. Take a screenshot of the draft screen (`--screenshot=<path> --frames=60`) outside the repo.
- [ ] **Step 3: Checklist:** replace the "## Start" faction line with these lines:
  - the draft screen lists all six cards with costs
  - adding units updates the points and figure count
  - going over budget shows the reason and disables Start
  - both presets load
  - Start begins a game with exactly your drafted units
  - the log names the computer's army
  - Play again returns to the draft screen with your last army still selected
- [ ] **Step 4: Commit** `feat(godot): draft your army before the match`.
