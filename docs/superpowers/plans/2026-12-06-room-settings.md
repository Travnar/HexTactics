# Match Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let whoever sets up a match choose the round limit, the army points and the draft style (copies allowed, one per army, one per match with a turn draft), offline and online, with today's values as the defaults.

**Architecture:**
- A `MatchRules` record in `Tactics.Rules` is carried by `GameState`, the `Lobby` and `StartInfo`, and every army check and the round limit read it.
- The one-per-match turn draft is a pure, command-driven `DraftSession` in `Tactics.Rules`, with a computer picker in `Tactics.Ai`.
- The offline game and the online host both run that same session. Online, clients rebuild it from its seed and action log.

**Tech Stack:** C# (.NET 8) for rules, AI and networking; Godot 4.7 .NET for the view; xUnit; Godot match scripts.

**Spec:** `docs/superpowers/specs/2026-12-06-room-settings-design.md`

## Global Constraints

- **Settings:**
  - Rounds: 6 to 20, default 12 (`Constants.MaxRounds`).
  - Army points: 150 to 600 in steps of 50, default 300 (`Constants.ArmyPointBudget`).
  - Draft style: `Copies` (default), `OnePerArmy` or `OnePerMatch`.
- **Defaults:** with default settings everything plays exactly as today. Existing tests must pass unchanged, except where a constant becomes a setting.
- **Architecture:**
  - Rules and AI stay pure C# with no Godot.
  - Godot only shows what the rules decide.
  - Everything is deterministic for a given seed.
  - The computer uses the same commands and queries as a human.
  - Nothing assumes two players.
- **Online:**
  - The host's `Lobby` is the authority.
  - Changing the wire format bumps `Protocol.Version` (1 → 2).
  - A human who drops out or leaves during a turn draft cancels it: every army is cleared, the draft is reset, and a notice names who left. There is no Away state during a draft.
- **Commits:**
  - Conventional style (`feat(rules): …`, `feat(net): …`, `feat(opponent): …`, `feat(godot): …`).
  - Never an `(ai)` scope.
  - No `Co-Authored-By` trailer and no "Generated with Claude Code" line.
  - Stage files explicitly, never `git commit -a`.
  - Leave `godot/project.godot`, the untracked unit-abilities spec, `godot/assets/generated/*_0.png(.import)` and texture `.import` churn alone.
- **Godot runs:**
  - `G="C:/Users/Travis Zillmer/Downloads/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64_console.exe"`
  - Always pass `--audio-driver Dummy` before `--path godot`.
  - Windowed and screenshot runs also pass `--position -10000,-10000`.
- **Fast tests:** `dotnet test --filter "Category!=Slow"`. Build: `dotnet build godot`, which must show 0 warnings.

## Review Focus

1. **The host lowers the points, or switches to one per army, after players have drafted.** Their armies stay, Ready is refused with the draft's reason, and Start can't go ahead until each army is fixed. Test: Task 4, `SetRules_LowerBudget_KeepsArmyButRefusesReady`.
2. **A turn draft where one seat's start zone fills, or its points run out, early.** That seat passes automatically and the others keep picking until the draft ends. Test: Task 5, `FullSeat_AutoPasses_OthersContinue`.
3. **A map whose start zones differ in size.** Each seat's options use its own zone. Test: Task 5, `Options_UseEachSeatsOwnZone`.
4. **Restart match offline, and Rematch online.** Both keep the chosen settings. Tests: Task 3 (match script `restart` then `expectstatus`), Task 4 `Rematch_KeepsRules`.
5. **Default settings play exactly as today.** A game set up without rules ends after round 12 and armies are checked at 300 points. Test: Task 1, `Default_MatchesTodaysConstants` and `NoRulesGiven_UsesDefault`.

---

### Task 1: `MatchRules` in the rules

**Files:**
- Create: `src/Tactics.Rules/MatchRules.cs`
- Modify:
  - `src/Tactics.Rules/GameState.cs` (add `Rules`)
  - `src/Tactics.Rules/GameSetup.cs` (`Create` takes rules)
  - `src/Tactics.Rules/GameRules.cs` (round limit)
  - `src/Tactics.Rules/Draft.cs` (style)
  - `src/Tactics.Net/StateHash.cs` (hash `Rules`)
- Test: `tests/Tactics.Rules.Tests/MatchRulesTests.cs`, plus additions to `DraftTests.cs`

**Interfaces:**
- Produces:
  - `public enum DraftStyle { Copies, OnePerArmy, OnePerMatch }`
  - `public sealed record MatchRules(int Rounds, int ArmyPoints, DraftStyle DraftStyle)`, with:
    - `const int MinRounds = 6, MaxRounds = 20, MinPoints = 150, MaxPoints = 600, PointStep = 50`
    - `static MatchRules Default` = `(Constants.MaxRounds, Constants.ArmyPointBudget, DraftStyle.Copies)`
    - `string? Validate()`: null when every value is in range and points are a multiple of 50, otherwise a reason
  - `GameState.Rules` (an `init` property, default `MatchRules.Default`, like `Feints`)
  - `GameSetup.Create(board, cards, armies, players, seed, MatchRules? rules = null)`: throws `ArgumentException` with `Validate()`'s reason for bad rules
  - `Draft.Validate(cards, ids, int budget, int zoneSize, DraftStyle style = DraftStyle.Copies)`

- [ ] **Step 1: Write the failing tests** in `MatchRulesTests.cs`:
  - `Default_MatchesTodaysConstants`: `MatchRules.Default == new MatchRules(12, 300, DraftStyle.Copies)`.
  - `Validate_RefusesOutOfRange`, as a theory over `(5,300)`, `(21,300)`, `(12,100)`, `(12,650)` and `(12,325)`: each gives a non-null reason. `(6,150)` and `(20,600)` give null.
  - `NoRulesGiven_UsesDefault`: a `TestGames` two-player setup without rules has `state.Rules == MatchRules.Default`.
  - `RoundLimit_EndsGameAfterSetRounds`: set up with `new MatchRules(6, 300, Copies)`. Ending every turn through round 6 (use the same helper `RulesFlowTests` uses to play rounds out) gives a `GameEnded` event and `Phase.GameOver` once round 6 is over. Under the default rules, the same play is not over after round 6.
  - `BadRules_Throw`: `GameSetup.Create(..., new MatchRules(3, 300, Copies))` throws `ArgumentException`.
- [ ] **Step 2: Add to `DraftTests.cs`:**
  - `OnePerArmy_RefusesRepeatedSquad`: two copies of a squad id give a reason containing "only once".
  - `OnePerArmy_AllowsDistinctCards`: gives null.
  - `Copies_StillAllowsRepeatedSquad`: gives null.
  - `OnePerMatch_RefusesRepeat`: same as one per army.
- [ ] **Step 3: Run and watch them fail.** Run: `dotnet test tests/Tactics.Rules.Tests --filter "FullyQualifiedName~MatchRules|FullyQualifiedName~DraftTests"`. Expected: build errors (`MatchRules`, `DraftStyle` unknown).
- [ ] **Step 4: Implement.**
  - **`Draft.Validate`:** under `OnePerArmy` and `OnePerMatch`, any repeated id is refused with `$"{name} can be taken only once in this draft."`. Unique cards keep today's message under `Copies`.
  - **`GameRules`:** compare `s.Round > s.Rules.Rounds`, not `Constants.MaxRounds`.
  - **`StateHash`:** include `Rules` (all three fields), so a host and client with different rules disagree visibly.
- [ ] **Step 5: Run the new tests, then the fast suite.** Expected: all pass. The existing 429/53/33 are unchanged.
- [ ] **Step 6: Commit** `feat(rules): match rules for the round limit, army points and draft style`

### Task 2: The computer drafts one per army

**Files:**
- Modify: `src/Tactics.Ai/ArmyDrafter.cs`
- Test: `tests/Tactics.Ai.Tests/DrafterTests.cs`

**Interfaces:**
- Consumes: `DraftStyle`, `Draft.Validate(…, style)` (Task 1).
- Produces: `ArmyDrafter.Choose(cards, budget, zoneSize, seed, DraftStyle style = DraftStyle.Copies)`. `OnePerArmy` and `OnePerMatch` never repeat a card id.

- [ ] **Step 1: Write the failing tests:**
  - `OnePerArmy_NeverRepeats`: over seeds 1 to 50 with the real cards (`data/cards.json`), budget 600, zone 12, the result has no repeated id and passes `Draft.Validate(…, OnePerArmy)`.
  - `Choose_RespectsAnyBudget`: over budgets 150, 300 and 600, the cost is at most the budget and the result is non-empty.
- [ ] **Step 2: Run them and watch them fail.** Run: `dotnet test tests/Tactics.Ai.Tests --filter FullyQualifiedName~DrafterTests`. Expected: compile error on the new parameter.
- [ ] **Step 3: Implement.** The option filter also excludes any card already in `pick` when the style isn't `Copies`.
- [ ] **Step 4: Run them and watch them pass,** then the fast suite.
- [ ] **Step 5: Commit** `feat(opponent): draft an army under one per army`

### Task 3: Match settings against the computer

**Files:**
- Create: `godot/scripts/ui/MatchSettingsPanel.cs`, `tools/match-scripts/settings.txt`
- Modify:
  - `godot/scripts/AppFlow.cs`: new `Screen.MatchSetup`. Title Play goes to it, its Continue goes to Draft, and the Draft's Back goes to it.
  - `godot/scripts/GameController.cs`: a `_rules` field used by every `Draft.Validate`, `ArmyDrafter.Choose` and `GameSetup.Create` call, and by `PreviewArmy`.
  - `godot/scripts/ui/DraftPanel.cs` and `StartPanel.cs`: the budget and style come from `SetRules(MatchRules)`.
  - `godot/scripts/ui/Hud.cs`: "Round N of {State.Rules.Rounds}".
  - `godot/scripts/MatchNaming.cs` and `godot/scripts/GameController.cs:799`: read `State.Rules.Rounds`.
  - `godot/scripts/ui/HowToPlayPanel.cs`: limits worded as defaults, plus a short "Match settings" paragraph naming the three draft styles.
  - `godot/scripts/DevOptions.cs`, `godot/scripts/MatchScript.cs`, `godot/scripts/ui/Hud.cs` (the `--open` list).

**Interfaces:**
- Consumes: `MatchRules`, `DraftStyle` (Task 1); `ArmyDrafter.Choose(…, style)` (Task 2).
- Produces:
  - `MatchSettingsPanel : Control` with:
    - `event Action<MatchRules>? Continued`
    - `event Action? BackPressed`
    - `void Open(MatchRules current)`
    - Rounds and Points steppers (− value +), clamped, with points moving in steps of 50.
    - Three draft-style buttons in a group, each with a one-line description.
  - `DraftPanel.SetRules(MatchRules rules)` and `StartPanel.SetRules(MatchRules rules)`: the totals line reads `"{cost} / {rules.ArmyPoints} points · …"` and validation passes the style.
  - Dev options `--rounds=N`, `--points=N` and `--draft-style=copies|one-per-army|one-per-match`. They set the offline `_rules` (for `--start`, `--autoplay` and `--open=draft`); a bad value prints an error and is ignored. Also `--open=match-setup`.
  - Match-script commands:
    - `expectstatus <text>`: the status panel text contains it.
    - `restart`: Restart match from the pause menu's path.

- [ ] **Step 1: Write `tools/match-scripts/settings.txt`.** Run line: `-- --start=master_grell,ruinmaw --rounds=8 --points=450 --match-script=…`. Content:
  ```
  expectstatus of 8
  restart
  wait 30
  expectstatus of 8
  quit
  ```
- [ ] **Step 2: Run it.** Command: `"$G" --audio-driver Dummy --position -10000,-10000 --path godot -- --start=master_grell,ruinmaw --rounds=8 --points=450 --match-script=../tools/match-scripts/settings.txt`. Expected: FAIL (`expectstatus` unknown; the status still says "of 12").
- [ ] **Step 3: Implement** the panel, the flow and the wiring above.
  - Title Play always opens the panel with `MatchRules.Default`, because settings aren't kept between matches. Restart match keeps `_rules`.
  - Continue stores `_rules` and calls `Hud.Start.SetRules`.
  - The draft intro reads "… up to {points} points."
  - Under `OnePerMatch` the draft screen stays as today in this task. Task 6 adds turn mode.
- [ ] **Step 4: Verify.**
  - The script passes.
  - Screenshots, looked at: `--open=match-setup`, and `--open=draft --points=450 --draft-style=one-per-army`. The totals line shows "/ 450", and adding a second copy of a squad shows the "only once" reason.
  - The headless autoplay `--rounds=6` prints `Game over:` with "after round" at most 6.
  - The fast suite passes and the build has 0 warnings.
- [ ] **Step 5: Commit** `feat(godot): a match settings screen before the draft`

### Task 4: Match settings in the online lobby

**Files:**
- Modify:
  - `src/Tactics.Net/Lobby.cs`
  - `src/Tactics.Net/Messages.cs` (`StartInfo.Rules`)
  - `src/Tactics.Net/Wire.cs` (lobby and start encode rules)
  - `src/Tactics.Net/Protocol.cs` (`Version = 2`)
  - `src/Tactics.Net/HostSession.cs` (`Replay` passes `start.Rules`)
  - `godot/scripts/ui/LobbyPanel.cs` (a settings section)
  - `godot/scripts/GameController.Online.cs` (the lobby draft uses the lobby's rules)
- Test: `tests/Tactics.Net.Tests/LobbyTests.cs`, `WireTests.cs`, `SessionTests.cs`

**Interfaces:**
- Consumes: `MatchRules` (Task 1).
- Produces:
  - **`Lobby.Rules`:** an `init` property, default `MatchRules.Default`.
  - **`Lobby.SetRules(MatchRules rules)`:**
    - A bad value is refused with `Validate()`'s reason.
    - Otherwise it clears every Ready.
    - Switching to `OnePerMatch` from another style clears every army.
  - **`Lobby.SetArmy`:**
    - Validates with `Rules.ArmyPoints` and `Rules.DraftStyle`.
    - Under `OnePerMatch` it is refused with "Under one per match, armies are drafted in turns."
  - **`Lobby.SetReady(seat, true)`:** refuses an army that no longer passes `Draft.Validate` under the current rules (with its reason). To do so, `Lobby` needs the cards: add a `cards` parameter to `SetReady`, as `SetArmy` has.
  - **`Lobby.WhyNotStart`:** also refuses a seat whose army fails the current rules. This one needs no cards; check it in `HostSession.StartMatch` before calling it.
  - **`StartInfo.Rules`:** an `init` property, default `MatchRules.Default`. `HostSession.StartMatch` sets it from `Lobby.Rules`.
  - **`LobbyPanel`:**
    - `event Action<MatchRules>? RulesPicked`.
    - The host sees steppers and style choices; everyone else sees the values as text.
    - The "Armies shown" toggle is disabled under `OnePerMatch`, with the tooltip "Picks are public in a turn draft."

- [ ] **Step 1: Write the failing tests:**
  - **Lobby:**
    - `SetRules_ClearsReady`
    - `SetRules_RefusesBadValues`
    - `SetRules_ToOnePerMatch_ClearsArmies`
    - `SetRules_LowerBudget_KeepsArmyButRefusesReady`: an army of 300 drafted, rules changed to 150. The army is still in the seat, and `SetReady(seat, true, cards)` gives a reason containing "budget".
    - `SetArmy_OnePerArmy_RefusesRepeat`
    - `SetArmy_OnePerMatch_Refused`
  - **Wire:**
    - `Lobby_RoundTripsRules`
    - `MatchStart_RoundTripsRules`
  - **Session:**
    - `ClientGame_EndsOnTheHostsRound`: host rules `(6, 300, Copies)` with computer seats. Play to the end through the in-memory network. Both states show the same final round, and `Rules.Rounds == 6` on the client.
    - `Rematch_KeepsRules`
- [ ] **Step 2: Run them and watch them fail.** Run: `dotnet test tests/Tactics.Net.Tests`. Expected: compile errors.
- [ ] **Step 3: Implement** the interfaces above. Every `SetReady` caller passes the host's cards. The lobby panel raises `RulesPicked`, and `GameController.Online` calls `host.Edit(l => l.SetRules(r))`.
- [ ] **Step 4: Verify.**
  - The net tests and the fast suite pass, and the build has 0 warnings.
  - The online smoke test, by hand: a host and a client on one machine (`--open=online`, then Host in one and Join 127.0.0.1 in the other) with a computer seat and rules `(6, 300, Copies)`. Both reach the result screen after round 6 at most, with no out-of-step notice.
  - A lobby screenshot shows the settings section.
- [ ] **Step 5: Commit** `feat(net): the host sets the match rules in the lobby`

### Task 5: The turn draft in the rules, and the computer's picker

**Files:**
- Create: `src/Tactics.Rules/DraftSession.cs`, `src/Tactics.Ai/TurnDraftPicker.cs`
- Test: `tests/Tactics.Rules.Tests/DraftSessionTests.cs`, `tests/Tactics.Ai.Tests/TurnDraftPickerTests.cs`

**Interfaces:**
- Consumes: `MatchRules`, `Draft` (Task 1), `Rng`.
- Produces:
  - **Supporting records:**
    - `public sealed record DraftSeat(int Seat, int ZoneSize)`
    - `public sealed record DraftAction(int Seat, string? CardId)`: a null `CardId` is a pass, automatic or chosen.
  - **`public sealed record DraftSession`.** It is built only through `Start` or `Replay`, and exposes:
    - `MatchRules Rules`, `ulong Seed`, `ImmutableArray<DraftSeat> Seats`, `ImmutableArray<DraftAction> Log`
    - `ImmutableArray<int> Order`: seat numbers in first-pass order, a seeded shuffle
    - `int? Turn`: the seat whose pick it is, or null when done
    - `bool Done`
    - `ImmutableArray<string> PicksOf(int seat)`
    - `IReadOnlyDictionary<string, int> Taken`: card id to seat
    - `bool HasPassed(int seat)`
    - `int PointsLeft(int seat)`, `int ZoneLeft(int seat)`
    - `IReadOnlyList<string> Options(int seat)`: cards in no army that fit its points and zone, in card-id order
  - **Starting and replaying:**
    - `static string? WhyCannotStart(cards, rules, seats)`: a reason when some seat can afford no card at all, or when there are fewer than two seats.
    - `static DraftSession Start(cards, rules, seats, seed)`: throws `ArgumentException` when `WhyCannotStart` gives a reason.
    - `static DraftSession Replay(cards, rules, seats, seed, IEnumerable<DraftAction> log)`: throws if the log doesn't replay.
  - **Acting:**
    - `(DraftSession, string?) Pick(int seat, string cardId)`
    - `(DraftSession, string?) Pass(int seat)`
    - Refusal reasons:
      - "It isn't your pick."
      - "{name} is already taken."
      - "{name} doesn't fit your points or start zone."
      - "Unknown card."
      - "Pick at least one unit before you pass."
      - "The draft is over."
  - **Turn order** (back and forth): the pick sequence runs `Order`, then `Order` reversed, then `Order` again, and so on, skipping passed seats. After every pick or pass, any seat whose turn it now is with `Options` empty is passed automatically (logged as `DraftAction(seat, null)`) until a seat with options has the turn or everyone has passed.
  - **`TurnDraftPicker.Choose(DraftSession s, int seat, ulong seed) → string?`:** a card id from `s.Options(seat)`, or null only when there are none. Weighted toward costlier cards, so the computer spends its points. Deterministic.

- [ ] **Step 1: Write the failing tests** (`DraftSessionTests`, using a small card dictionary built in the test):
  - `Start_OrderIsSeededShuffle`: the same seed gives the same `Order`, and two seeds among 1 to 20 give different orders.
  - `Turns_GoBackAndForth`: with three seats that never run out, the first six turns are `o0, o1, o2, o2, o1, o0`.
  - `Pick_TakesCardFromEveryone`: after A picks X, `Taken["X"] == A`, B's `Options` lack X, and B picking X is refused with "already taken".
  - `OutOfTurn_Refused`
  - `PickThatDoesNotFit_Refused`
  - `PassWithNothing_Refused`
  - `Pass_EndsThatSeatsTurns`: the seat never gets the turn again.
  - `FullSeat_AutoPasses_OthersContinue`: a seat with zone 1 picks once, then is passed automatically. The others keep picking, and the log holds a null action for it.
  - `Options_UseEachSeatsOwnZone`: zone sizes 2 and 6 give different `Options` once the small seat holds 2 figures.
  - `Done_WhenEveryonePassed`: `Turn` is null and `Pick` gives "The draft is over."
  - `Replay_MatchesLive`: playing a draft and replaying its `Log` give equal `PicksOf` for every seat.
  - `WhyCannotStart_TinyBudget`: rules with 150 points and a pool whose cheapest card costs 200 give a reason.

  And `TurnDraftPickerTests`:
  - `ComputerOnlyDraft_Finishes`: two to four computer seats on the real cards with budgets 150, 300 and 600. Each loops `Choose` and `Pick` (or `Pass` when null) until `Done`. It finishes within 200 actions, every army passes `Draft.Validate(…, OnePerMatch)`, and no card appears in two armies.
  - `Choose_IsDeterministic`
- [ ] **Step 2: Run them and watch them fail.** Run: `dotnet test tests/Tactics.Rules.Tests --filter FullyQualifiedName~DraftSession` and `dotnet test tests/Tactics.Ai.Tests --filter FullyQualifiedName~TurnDraftPicker`. Expected: compile errors.
- [ ] **Step 3: Implement** to the interface above.
- [ ] **Step 4: Run them and watch them pass,** then the fast suite.
- [ ] **Step 5: Commit** `feat(rules): a turn draft where each card goes to one army` and `feat(opponent): pick cards in a turn draft`. Two commits are fine.

### Task 6: The turn draft against the computer

**Files:**
- Create: `godot/scripts/GameController.TurnDraft.cs` (a partial of `GameController`), `tools/match-scripts/turn-draft.txt`
- Modify:
  - `godot/scripts/ui/DraftPanel.cs` (turn mode)
  - `godot/scripts/Pacing.cs` (`DraftPick`)
  - `godot/scripts/DevOptions.cs`
  - `godot/scripts/MatchScript.cs`

**Interfaces:**
- Consumes: `DraftSession`, `DraftSeat`, `TurnDraftPicker` (Task 5); `_rules` and `SetRules` (Task 3).
- Produces:
  - **`DraftPanel` turn mode:**
    - `event Action? BeginDraftPressed`
    - `event Action<string>? TurnPickRequested`
    - `event Action? TurnPassRequested`
    - `void ShowTurnDraft(DraftSession? session, int mySeat, Func<int, string> seatName, Func<int, Color> seatColor)`
  - **How turn mode looks:**
    - A null session shows the map list and a **Begin draft** button, with adding disabled.
    - Taken cards are greyed, with the taker's name in their colour.
    - A strip shows the pick order with the current picker lit, and a line reads "Your pick" or "{name} is picking…".
    - Add works only on your turn, and the army row's remove ✕ is hidden.
    - **Done drafting** passes, after a confirm when `PointsLeft > 0`.
    - The map picker is disabled once a session exists.
  - **`Pacing.DraftPick`** = `Scaled(0.8f)`: the computer's pause before each pick.
  - **Match-script commands** (the script attaches on the draft screen when `--open=draft` and `--match-script` are both given):
    - `begindraft`
    - `draftpick <cardId>`
    - `draftpickany`: your first option
    - `draftpass`
    - `untildraftturn`: wait until it's your pick or the draft is done
    - `expectdraftturn you|computer|done`
    - `expecttaken <cardId> you|computer`
    - `untilmatch`: wait for the match to start, then check that no card is in both armies

- [ ] **Step 1: Write `tools/match-scripts/turn-draft.txt`.** Run line: `-- --open=draft --draft-style=one-per-match --match-script=…`. Content:
  ```
  begindraft
  untildraftturn
  expectdraftturn you
  draftpickany
  expectdraftturn computer
  untildraftturn
  draftpickany
  untildraftturn
  draftpass
  untilmatch
  quit
  ```
- [ ] **Step 2: Run it and watch it fail.** Expected: FAIL (unknown commands; the match script doesn't attach on the draft screen).
- [ ] **Step 3: Implement.**
  - **Begin draft:** builds a `DraftSession` from the human's and the computer's seats, with their zone sizes on the picked map and a random seed from the view layer.
  - **The computer's turns:** a `Pacing.DraftPick` timer calls `TurnDraftPicker.Choose`. Each callback checks the session it was set for is still current, so Back cancels cleanly.
  - **When the draft is done:** the armies are built from `PicksOf` and the game goes through `StartGame`, as Start does today.
  - **Back:** abandons the session and returns to Match settings.
  - **Restart match:** replays the same armies, as today.
- [ ] **Step 4: Verify.**
  - The script passes.
  - Screenshots, looked at: before Begin draft; mid-draft with greyed cards taken by the computer; and the first frame of the match.
  - The fast suite passes and the build has 0 warnings.
- [ ] **Step 5: Commit** `feat(godot): take turns drafting against the computer under one per match`

### Task 7: The turn draft online

**Files:**
- Modify:
  - `src/Tactics.Net/Lobby.cs`
  - `src/Tactics.Net/Messages.cs`
  - `src/Tactics.Net/Wire.cs`
  - `src/Tactics.Net/HostSession.cs`
  - `src/Tactics.Net/ClientSession.cs`
  - `godot/scripts/GameController.Online.cs`
  - `godot/scripts/ui/LobbyPanel.cs`
- Test: `tests/Tactics.Net.Tests/LobbyTests.cs`, `WireTests.cs`, `SessionTests.cs`

**Interfaces:**
- Consumes: `DraftSession`, `TurnDraftPicker` (Task 5); `Lobby.Rules` (Task 4); `DraftPanel` turn mode (Task 6).
- Produces:
  - **`Lobby.TurnDraft`:** a `DraftSession?` init property.
  - **`Lobby.StartTurnDraft(cards, ulong seed)`:**
    - Requires `Rules.DraftStyle == OnePerMatch`, no open seats, and `DraftSession.WhyCannotStart` null.
    - Seats in seat order, zones from `ZoneOf`.
    - Clears every army.
  - **`Lobby.TurnDraftPick(seat, cardId, cards)` and `Lobby.TurnDraftPass(seat, cards)`:** apply to the session. When it becomes `Done`, each seat's `Army` is set from `PicksOf`.
  - **`Lobby.CancelTurnDraft()`:** clears `TurnDraft` and every army.
  - **Cancelling on changes:** `SetRules`, `SetMap`, `SetKind`, `TakeSeat`, `Join` and `Leave` all call it when `TurnDraft` is not null (running or done).
  - **Under `OnePerMatch`:**
    - `WhyNotStart` gives "Draft the armies first." until `TurnDraft is { Done: true }`.
    - `SetReady(true)` is refused the same way.
  - **Messages:** `DraftPick(string CardId)` and `DraftPass` (client → host).
  - **The host:**
    - `HostSession.StartTurnDraft(ulong seed) → string?`.
    - `HostSession.ProposeDraftFor(int seat) → string?`: for computer seats; uses `TurnDraftPicker`.
    - When a human disconnects or sends `Leave` while `TurnDraft` is running, the lobby cancels it, and the host tells everyone `"{name} left, so the draft was cancelled."`.
  - **The client:** `ClientSession.DraftPick(string)` and `ClientSession.DraftPass()`.
  - **Wire:** the lobby encodes `TurnDraft` as `{seed, seats:[{seat, zone}], log:[{seat, card|null}]}` and decodes it with `DraftSession.Replay`, using the lobby's rules.
  - **Godot:**
    - When a lobby update brings a running `TurnDraft`, every player's game opens the draft screen in turn mode. When it is `Done`, they return to the lobby.
    - The host's game drives computer seats on a `Pacing.DraftPick` timer.
    - The lobby panel shows **Start draft** (host only) under `OnePerMatch` while the draft isn't done.

- [ ] **Step 1: Write the failing tests:**
  - **Lobby:**
    - `StartTurnDraft_NeedsOnePerMatchAndSettledSeats`
    - `TurnDraft_Done_SetsArmies`
    - `SetRules_DuringDraft_Cancels`
    - `Leave_DuringDraft_CancelsAndClearsArmies`
    - `WhyNotStart_OnePerMatch_NeedsFinishedDraft`
  - **Wire:**
    - `Lobby_RoundTripsTurnDraft`: a lobby mid-draft encodes and decodes to equal `PicksOf`, `Turn` and `Taken`.
  - **Session**, over the in-memory network:
    - `OnlineTurnDraft_WithComputerSeat_Completes`: host, one client and one computer seat. The client picks on its turns, the host drives the computer, and when it's done all three armies are disjoint and the match can start.
    - `OutOfTurnPick_Refused`: the client is sent `Rejected`, and the lobby is unchanged.
    - `ClientDisconnect_DuringDraft_CancelsWithNotice`: every remaining peer gets a `Notice` containing "draft was cancelled", and `TurnDraft` is null.
- [ ] **Step 2: Run them and watch them fail.** Run: `dotnet test tests/Tactics.Net.Tests`. Expected: compile errors.
- [ ] **Step 3: Implement** to the interfaces above.
- [ ] **Step 4: Verify.**
  - The net tests and the fast suite pass, and the build has 0 warnings.
  - The online smoke test (as in Task 4) under one per match, run by hand with a host and a client on one machine: the draft completes and the match starts with the same hash on both.
  - Screenshots, looked at: the lobby with Start draft, and the client's draft screen mid-draft.
- [ ] **Step 5: Commit** `feat(net): take turns drafting online under one per match`

### Task 8: Final checks

- [ ] **Step 1: Run** the fast suite, `dotnet build godot` (0 warnings), headless autoplay on emberfrost and chainridge (`Game over:`), and every match script in `tools/match-scripts/` using each file's own `# Run:` line. Expected: all pass.
- [ ] **Step 2: Default check.** A `--start` match with no settings options shows "of 12", and the draft totals read "/ 300".
- [ ] **Step 3:** No commit unless a fix was needed (`fix(godot): …` or as fits).
