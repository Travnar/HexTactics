# Port notes

Map from the C# rules (`src/Tactics.Rules`) to this package. Every C# file in `src/Tactics.Rules` is listed.

| C# file | TypeScript file |
| --- | --- |
| `GameInfo.cs` | `src/gameInfo.ts` |
| `Constants.cs` | `src/constants.ts` (the constants become `UPPER_SNAKE_CASE`, e.g. `MAX_ROUNDS`) |
| `Rng.cs` | `src/rng.ts` (SplitMix64 on `BigInt` with a 64-bit mask; `Rng` is `{ state: bigint }`; `NextInt` is `nextInt`, the private `NextULong` is `nextU64`) |
| `Dice.cs` | `src/dice.ts` (`Roll` is `rollDice`, `RollD20` is `rollD20`; both return `[result, nextRng]`) |
| `DiceModifier.cs` | `src/diceModifier.ts` (`DiceModifier` record and its constructor function `diceModifier`) |
| `Hex.cs` | `src/hex.ts` (`hex`, `hexKey`, `hexEq`, `hexAdd`, `hexSub`, `distance`, `neighbors`, `lineTo`, `DIRECTIONS`, offset conversions) |
| `Board.cs` | `src/board.ts` (`PlayerId` and `TeamId` are `number` aliases; `Shrine` is declared in `diceModifier.ts` and re-exported) |
| `BoardLoader.cs` | `src/boardLoader.ts` (`MaxHeight` is `MAX_HEIGHT`), `src/errors.ts` (`FormatException`) |
| `BoardWriter.cs` | `src/boardWriter.ts` (`ToJson` is `boardToJson`) |
| `MapValidator.cs` | `src/mapValidator.ts` (`Problems` is `mapProblems`) |
| `MapNames.cs` | `src/mapNames.ts` (`Slug` is `slug`; the barrel exports it as the `mapNames` namespace) |
| `EditableMap.cs` | `src/editableMap.ts` (`New` is `EditableMap.create`) |
| `UnitCard.cs` | `src/unitCard.ts` (`ABILITY_IDS` is the C# `Abilities` id constants; `isSpecial`/`isPower` are the two `SpecialAttacks` predicates; `AbilitySettings` is `{ values: ReadonlyMap }` with `settingsHas/Int/Text/Of`; `Army` is here) |
| `AbilityRegistry.cs` | `src/abilityRegistry.ts` (`Check` is `checkAbility`, `Ids` is `knownAbilityIds()`, `SettingsOf` is `settingsFor`) |
| `CardLoader.cs` | `src/cardLoader.ts` (`CardLoader.FromJson` is `loadCards`, `ArmyLoader.FromJson` is `loadArmies`) |
| `CardSearch.cs` | `src/cardSearch.ts` (`Find` is `findCards`, takes a `Partial<CardQuery>`) |
| `MatchRules.cs`, `Draft.cs` (enum) | `src/matchRules.ts` (`Validate` is `validateMatchRules`, `Default` is `DEFAULT_MATCH_RULES`) |
| `Draft.cs` | `src/draft.ts` (`Cost` is `draftCost`, `Figures` is `draftFigures`, `Validate` is `validateDraft`) |
| `DraftSession.cs` | `src/draftSession.ts` (`Start`/`Pick`/`Pass`/`Replay` are `startDraft`/`draftPick`/`draftPass`/`replayDraft`; `draftApply` takes the `DraftPick`/`DraftPass` commands of `Tactics.Net` messages) |
| `GameState.cs` | `src/gameState.ts` (members become free functions taking the state first: `activePlayer(s)`, `figureAt(s, h)`, `cardOf(s, f)`, ...; `Figure.DistanceTo(Hex)`/`DistanceTo(Figure)` are `figureDistanceToHex`/`figureDistance`; `LivingFigures(Unit)` is `livingFiguresOfUnit`; `RemainingLife(TeamId)` is `remainingLifeOfTeam`; `Slot(p)` is `playerSlot(s, p)`) |
| `Commands.cs` | `src/commands.ts` (plus constructor functions `assignOrders`, `moveFigure`, ... that supply the C# default arguments) |
| `Events.cs` | `src/events.ts` (`ApplyResult` is here; `SpecialHit` is a plain record, not an event) |
| `GameSetup.cs` | `src/gameSetup.ts` (`Create` is `createGame`, `UnitId` is `unitId`, `CopyOf` is `copyOf`, `BoardCenter` is `boardCenter`) |
| `PlayerView.cs` | `src/playerView.ts` (`For` is `viewFor`, `FaceDown` is `faceDown`, `Hidden` is `HIDDEN`) |
| `Facings.cs` | `src/facings.ts` (`SeesHex`/`Sees`/`IsBehind` are `seesHex`/`sees`/`isBehind`) |
| `Coffers.cs` | `src/coffers.ts` (`Deal` is `dealCoffers`, `ShrineOf` is `shrineOf`, `OpenIfOnCoffer` is `openIfOnCoffer`; the private `OpenAt` is `openAt`) |
| `GameRules.cs` | `src/gameRules.ts` (`Apply` is `apply`; orders, Feint, initiative, turn flow, `DoMove`, `DoTurn`, `DoAttack`, `StrikeMover`, `EndActivation`, round end, victory; `ApplyWounds`, `CheckActive`, `CheckOwnFigure` and `BurnIfOnLava` are `applyWounds`, `checkActive`, `checkOwnFigure` and `burnIfOnLava`. `UseSpecialAttack` goes to `doSpecialAttack` in `specialAttacks.ts`) |
| `LegalCommands.cs` | `src/legalCommands.ts` (`ForTurn` is `legalCommandsForTurn`) |
| `Movement.cs` | `src/movement.ts` (`Movement` and `MovePreview`: `movePoints`, `stepCost`, `fallDice`, `isLava`, `burns`, `canStep`, `reachable`, `tailFor`, `landingFacings`, `defaultFacing`, `tailAfter`, `landedTail`, `walkedTail`, `isLevel`, `preview`) and `src/disengage.ts` (the `Disengage` class: `Strikers` is `disengageStrikers`, plus `strikersForStep`, `takeOffStrikers`; `Movement.Footprint` is `footprintAt`). `reachable` returns a `Map` keyed by `hexKey` |
| `LineOfSight.cs` | `src/lineOfSight.ts` (`Has(s, from, to)` is `hasLineOfSight`, `Between` is `sightBetween`) |
| `Combat.cs` | `src/combat.ts` (all of it) |
| `Abilities.cs` | `src/abilities.ts` (all of it; the id constants are `ABILITY_IDS` in `unitCard.ts`. The C# `(string Name, int Dice)` tuple is `AbilityDice = { name, dice }`; `Mends` returns `{ healer, patient }` pairs; `DragDownDestination` is `dragDownDestination`, `AfterWoundingAttack` is `afterWoundingAttack`) |
| `Shrines.cs` | `src/shrines.ts` (`Holder` is `shrineHolder`, `Held` is `shrinesHeld`, `Bonus` is `shrineBonus`, `ClaimIfOnShrine` is `claimIfOnShrine`) |
| `Carrying.cs` | `src/carrying.ts` (all of it: `Cards` is `carryCards`, `MaxFigures` is `carryMaxFigures`, `Eligible` is `carryEligible`, `SetDownHexes` is `setDownHexes` (`lifted` is a `ReadonlySet<number>`), `Problem` is `carryProblem`, `SetDown` is `setDown`) |
| `SpecialAttacks.cs` | `src/specialAttacks.ts` (all of it except `IsSpecial`/`IsPower`, which are `isSpecial`/`isPower` in `unitCard.ts`: `Of` is `specialAttacksOf`, `MayUse` is `mayUseSpecial`, `Targets` is `specialTargets`, `Area` is `specialArea`, `RaiseFrom` is `raiseFrom`, `Victims` is `specialVictims`, `Do` is `doSpecialAttack`, `Ward` is `applyOmenWard`, `OmenChance` is `omenChance`) |

TS-only modules (no C# counterpart):

- `src/util.ts`: `roundHalfEven` (C# `Math.Round`), `truncDiv` (C# integer division) and `sortedById` (figures in ascending id).
- `src/replayJson.ts`: `toReplayJson`, which turns state and events into the JSON shape the replay recorder writes
  (Maps to objects, BigInt to decimal strings, Sets to sorted arrays), used by `test/replay.test.ts`.

## Iteration order of state dictionaries

- **Figures: ascending id.** C# `ImmutableDictionary<int, Figure>` enumerates int keys in ascending order, and `FigureAt`
  (`FirstOrDefault`) and `LivingFigures` depend on it. A JS `Map` enumerates in insertion order, so **every iteration over
  `GameState.figures` goes through `sortedById` (`util.ts`)**, which sorts by numeric id. `figureAt` therefore returns the
  lowest-id figure standing on a hex, and `livingFigures` lists ids ascending, whatever order the map was built in
  (`[web] figure order` in `setup.test.ts`). New code must never use `s.figures.values()` or `for...of s.figures` where
  order can change a result or an event.
- **String-keyed dictionaries** (`Units`, `Cards`, `Orders`/`RevealedCount`/`Feints`, keyed by player, and `Coffers`, keyed
  by hex). `ImmutableDictionary` with string (or struct) keys enumerates in hash order, which for strings is randomized per
  process in .NET Core, yet the recorded replays are byte-identical across runs; so wherever C# enumerates one of these and
  the order matters it must sort (or else C# itself would be non-deterministic). In the first tasks nothing depended on the
  order: `viewFor` rebuilds `orders`, `feints` and `coffers` entry by entry (so only the keys matter), `createGame` fills
  `units` in army order, and `dealCoffers` sorts hexes by (r, q) as C# does. TS keeps insertion order for these maps.
  Task 7 then checked each `foreach` over `Units`, `Orders`, `Feints`, `RevealedCount` and `Coffers` it ported; the
  results are in the next section.

### Task 7 decisions on dictionary and group order

Every `foreach`/LINQ over `Orders`, `Feints`, `RevealedCount`, `Units` and `Coffers` in the ported turn flow was checked:

- `DoAssignOrders`: `living.All(s.Orders.ContainsKey)` is order-free; `living` comes from `Players` (seat order), not from a dictionary.
- `RollInitiative`: rolls are drawn in `living` (seat) order; `rolls`, the event's `Rolls` and `RevealedCount` are built from
  `living`/`Players`, so no dictionary enumeration order is involved. **Tie re-rolls are not in seat order:** C# lists the tied
  players with `GroupBy(...).Where(Count > 1).SelectMany(g => g)`, i.e. group by group, groups in order of first appearance, and the
  re-rolls are drawn from the Rng in that order. `rollInitiative` reproduces this with an insertion-ordered `Map`. The sort is
  `OrderByDescending(RollComparer)`, which is stable; `Array.prototype.sort` is stable too, and after the tie loop no two
  sequences are equal anyway.
- `StartNextTurn`, `EndRound`, `EndGame`: lookups by key only. The round-limit winner uses `OrderByDescending(Life)` over
  `TeamsStanding` (player order, via `Players`); stable, so equal teams keep that order and only the first two are compared.
- `ApplyWounds`: `TeamsStanding` is derived from `Players`, not from a dictionary.
- Nothing in Task 7 enumerates `Units` or `Coffers`. (`Coffers.OpenAt`, ported in Task 9, only looks up and removes by key.)
- `legalCommandsForTurn`: figures sorted by id; destinations sorted by (q, r) as C# does.

## Movement search order (Task 8)

`Movement.Reachable` and `ReachableLarge` do **not** use a priority queue or a `SortedSet`. They keep one plain
`List<Node>` per move-point cost (`byCost[c]`) and process cost layers in ascending order; within a layer they walk
`byCost[c].OrderBy(Q).ThenBy(R).ThenBy(LeapUsed)` (large: head Q, head R, tail Q, tail R), a stable sort over a key
that is unique per label, and expand each label's neighbours in `Hex.Directions` order. `Relax` keeps the first
predecessor found unless a later one has strictly fewer strikes (`old <= total` keeps the old). The TS port mirrors
this exactly: a `Node[]` per cost, `Array.prototype.sort` (stable) on the same keys (`false` before `true`), the same
direction loop, and the same `<=` test. Labels are value-equal C# record structs; TS keys them by a string
(`"q,r,leap,cost"`, large `"hq,hr,tq,tr,cost"`).

The C# `strikes` and `best` maps are `Dictionary<,>` (not immutable) with no removals, so they enumerate in insertion
order; the TS `Map`s do too. Picking the best label per hex uses a strict `Better` test (and for a large figure a strict
tuple compare), so the first-inserted label wins only on exact ties, as in C#. The returned dictionary is in the order
`best` was first filled; the TS map keeps that order, so code that takes "the first key" (as
`RulesFlowTests.UnitWithTwoMarkers_ActivatesTwice_StateResets` does) picks the same hex.

`Disengage.Strikers` enumerates `s.Figures.Values` (int keys, ascending) and orders by id; the TS uses `sortedById`.
Nothing in Movement, LineOfSight, Combat or the move/turn/attack handlers enumerates a dictionary keyed by `PlayerId` or
`Hex`; the board's tiles are only looked up.

**C# bug kept:** a `MoveFigure` for a large figure with an out-of-range `Facing` (say 6) throws in C#
(`Hex.Directions[6]` in `ReachableLarge`, before the facing is validated) instead of being refused. The TS port throws
too (a `TypeError`), rather than returning an error. A one-hex figure's bad facing is refused normally in both.

## Abilities, shrines and coffers (Task 9)

Every enumeration in `Abilities.cs`, `Shrines.cs` and `Coffers.cs` was checked for order:

- **Figures only, never a hash-ordered dictionary.** `DefenseBonuses` (Shield Wall: `Any`), `HoldsFast` (`All`), `Held`
  (`Sum`) and `Holder` (`FigureAt`) don't depend on order. `Mends`, `BellFor` and `DragDownDestination` sort on a total key
  (healer id; wounds descending then id; distance then id; distance then q then r), so input order can't change the
  result. The TS still reads figures through `sortedById`, as everywhere else.
- **Footprint order.** `ClaimIfOnShrine` and `OpenIfOnCoffer` walk the figure's footprint, head then tail, so a large
  figure's `ShrineClaimed` / `CofferOpened` events come head first. `footprint` keeps that order.
- **`Coffers` and shrine holdings are never enumerated.** `OpenAt` looks up and removes one hex by key; which team holds a
  shrine is worked out from the figures, not from a dictionary. So no `Hex`- or `PlayerId`-keyed hash order reaches a result
  or an event, and nothing needed reproducing.
- **Module cycle.** As in C#, `abilities.ts` and `coffers.ts` call back into `gameRules.ts` (`burnIfOnLava`,
  `applyWounds`), which imports them. Only functions cross the cycle, and only at call time, so ES module order is safe.
- `Facings.SeesHex` now calls `seesAllRound` (Watchful), as C# calls `Abilities.SeesAllRound`.

## Flying, carrying, special attacks and powers (Task 10)

- **Order.** No `Hex`- or `PlayerId`-keyed dictionary order reaches a result or an event here, so nothing needed
  reproducing:
  - `Targets` reads `Board.Tiles` (hash-ordered by `Hex`) for bursts and Blink, but every list is then sorted by (q, r),
    a total key, and the tiles are distinct hexes. `Area` sorts a burst the same way; a line is built step by step.
  - `Targets` for omen strikes and Exchange, `Eligible` and `Victims` read figures by ascending id (`sortedById`).
  - `RaiseFrom` reads `Units` (hash-ordered by string id) but sorts by (fallen descending, id ordinal), a total key. The
    TS compares the ids with `<`, which is UTF-16 code-unit order, as `StringComparer.Ordinal` is.
  - `SetDownHexes` walks the destination's neighbors in `Hex.Directions` order and then sorts by (q, r).
- **Event order** follows C# exactly: an area attack rolls the attack dice, then each victim's defense in id order, emits
  `SpecialAttackResolved`, then wards and wounds each hit in turn, stopping once the game is over. Carried figures are all
  set down (each `FigureCarried`) before any of them opens a coffer or claims a shrine.
- **Module cycle.** `specialAttacks.ts` imports `checkOwnFigure`, `applyWounds` and `burnIfOnLava` from `gameRules.ts`,
  which imports it back (as C#). Only functions cross the cycle, at call time.
- **C# behaviour kept (latent, no real card hits it):** Blink and Exchange move only a figure's head, so a large figure
  with either power would leave its tail behind (Exchange never picks a large *partner*, but nothing stops a large
  *user*). Both TS and C# do this. No card in `cards.json` is large and has Blink or Exchange (the large cards are
  `ruinmaw` and `old_tether`).
- **Replay records.** The replay writer (`tools/Replays/ReplayJson.cs`) tags every nested record with its C# type name, so
  each `SpecialAttackResolved.hits` entry carries `"type": "SpecialHit"`. The TS `SpecialHit` is a plain record without
  a `type` (see `events.ts`); the replay comparison must drop that tag (Task 11).
- **Tests.**
  - `CarryTests.Ready` and `PowerTests.Ready`/`Power`/`Exchange`/`Blink`/`Raise` are `carryReady`, `powerReady`, `power`,
    `exchangePower`, `blinkPower` and `raisePower` in `test/helpers/specials.ts`, shared with the facing tests.
    `FacingCombatTests.OrraWith` is `orraWith` in `facingCombat.test.ts`.
  - `[web] no command is unported` (in `specialAttack.test.ts`) sends one illegal command of every type and checks that
    none answers `'not ported yet'`.
  - `web/scripts/count-ported-tests.mjs` compares the C# cases (each `[Fact]` and `[InlineData]` row, by class) with the
    vitest cases (each `it` and each `it.each` row, by top-level `describe`), leaving out `[web] ` tests and the files
    `numbers.test.ts` and `replay.test.ts`. It fails if the totals or any class's counts differ.
    `HexTests.GameInfo_HasWorkingTitle` had only been ported as the Task 1 smoke test `gameInfo.test.ts`, under another
    name; it is now in `hex.test.ts` under its C# name, and `gameInfo.test.ts` is deleted. The totals are 457 and 457.

### Parity fixes

None were needed. With Task 10 in place, the throwaway replay check, which Task 11 then committed as `replay.test.ts`,
matched all 48 match files end to end: every command accepted, every step's events equal (12254 steps), and the final
state (round, phase, winner, draw, RNG state and every figure) equal in all 48.

## Replay parity (Task 11)

`test/replay.test.ts` replays every file in `test/replays` through the TS rules and compares the result with what the C#
recorder wrote: 48 match files and 6 draft files, 54 in all.

- **Result: all 54 match.** 48 of 48 match files replay end to end, with every command accepted and the events of every
  one of their 12254 steps equal. The final state (`round`, `phase`, `winningTeam`, `isDraw`, the RNG state as a decimal
  string, and the figures sorted by id) is equal in all 48. 6 of 6 drafts replay: the seeded seat order, every
  `DraftPick` accepted, the final pick list of every seat and the full log (which includes the automatic passes) are
  equal.
- **How.** Matches go through `createGame` (armies as `{ id, name, cardIds }`, `BigInt(seed)`) and `apply`; drafts go
  through `startDraft` and `draftApply`. `toReplayJson` (`src/replayJson.ts`) turns Maps into plain objects, BigInt into
  decimal strings and Sets into sorted arrays, and is otherwise a pure shape converter. The comparison ignores object key
  order (the recorder writes `tail` before `wounds` in a figure, the TS state the other way round).
- **`SpecialHit` tag.** The recorder tags each `SpecialAttackResolved.hits` entry with `"type": "SpecialHit"`. The test
  drops that tag from the recorded side, only inside `SpecialAttackResolved.hits`; the TS type and `toReplayJson` stay as
  they are.
- **Mismatch messages** name the file, the step index, the command type, and the first differing event (index, expected
  and actual as JSON).
- **Time.** The whole replay file runs in about 8 seconds.
- **Coverage gaps** are the ones in "Replays" above (no `FigureCarried` event is recorded).

## Setup and state notes

- `createGame` takes `seed: bigint`; `rules` defaults to `DEFAULT_MATCH_RULES`. `PlayerId` is a plain number, so
  `players[p]` is the C# `Players[p.Index]`.
- `GameState.coffers` is keyed by `hexKey` (C#: `ImmutableDictionary<Hex, CofferFace>`).
- `boardCenter` uses `roundHalfEven` (C# `Math.Round`) on the mean of the tiles' q and r.
- Test helper `Driver.Json` is not ported (nothing uses it yet).
- The test helpers `face` and `withTail` use `tailFor` from `movement.ts`. `LargeFigureTests.Game`/`Ready` are `largeGame`/`largeReady` in `test/helpers/largeFigure.ts`, shared with the facing-move and turn tests.
- `FacingTests` was ported in full to `test/facings.test.ts` (Tasks 3 and 6); there is no separate `facing.test.ts`.

## Replays

`tools/Replays` (`dotnet run --project tools/Replays -c Release -- --out web/packages/rules/test/replays`) records 54
files in `test/replays`: 48 `GreedyAgent` matches (ridge and emberfrost, 2 to 4 players, Copies and OnePerArmy, four
seeds each; seeds are `1000000 + n` so reruns are byte-identical) and 6 `OnePerMatch` turn drafts. Both maps have four
start zones, so every player count was recorded on its own map (no fallback to emberfrost was needed). Matches are
free-for-all except one 2v2 four-player game per map. One 3-player Copies game per map is cut to 6 rounds. Every 4th
2-player match per map uses the two armies from `armies.json`. Two runs gave identical files (sha256 compared); no
replay had to be left out for hash-order nondeterminism (dictionaries are written key-sorted). Files are pretty-printed,
6.3 MB in all.

### Coverage

Every `GameEvent` type in `Events.cs` appears in at least one replay except these, which only unit tests cover:

- `FigureCarried` (and so `MoveFigure.carried` is always `null` in the replays, with no carried figures ever set down)

Every command type (`AssignOrders`, `MoveFigure`, `AttackFigure`, `UseSpecialAttack`, `TurnFigure`, `EndActivation`) appears. All 21
ability ids in `cards.json` are on a card in at least one recorded army, but a card being in an army does not mean the
ability fired; only the events above prove that.

## Map loading differences

- **JSON error text.** C# wraps System.Text.Json failures as `Map is not valid JSON: {System.Text.Json message}`. The TS
  loader keeps the `Map is not valid JSON: ` prefix, but the rest is the JS `JSON.parse` message (or a short description
  for a wrong-shaped value, such as `heights` not being a list). Every message the C# code builds itself is verbatim.
- **Null first row.** C# throws a `NullReferenceException` for `"heights": [null, ...]`. TS throws
  `FormatException("Row 0 is missing.")` instead.
- **`FormatException`.** A small `Error` subclass in `errors.ts` stands in for `System.FormatException`.
- **`boardToJson` name.** The map name is escaped like System.Text.Json's default encoder (ASCII only; `<>&'+` and the
  backtick as `\uXXXX`). The escaping of those few characters was written from memory of the .NET encoder and not checked
  against it; any reader accepts either form.
- **`ArgumentOutOfRangeException`** (`EditableMap.create`, `setZone`) is a `RangeError` without the C# `(Parameter 'x')`
  suffix.

## Card, army and draft differences

- **Card and army JSON errors.** C# lets System.Text.Json throw a raw `JsonException` (not a `FormatException`) for
  malformed JSON or a wrong-typed property. The TS loaders throw `FormatException` with `Cards are not valid JSON: ...`
  (or `Armies ...`) and a JS-worded detail. Messages the C# code builds itself (invalid stats, unknown ability, unknown or
  missing setting, ...) are verbatim. C# `ArgumentException` cases (a duplicate card or army id, a missing id) throw the
  new `ArgumentException` class with the .NET message text.
- **Missing values.** As in System.Text.Json, a missing number is 0 and `kind` defaults to Hero. A missing `name`,
  `faction`, army `name` or `cardIds` is `''` / `[]` where C# would hold `null`.
- **Setting values.** C# keeps a JSON number's raw text (`2.0` stays `2.0`, which then fails the integer check); JS
  `JSON.parse` has lost it, so `2.0` becomes `2`. No card does this.
- **Settings order.** C# keeps settings in an `ImmutableDictionary` (hash order), so with two unknown settings on one
  ability the C# message could name either. TS uses the JSON order, so it names the first.
- **Card order and `CardSearch`.** `loadCards` returns a `Map` in file order, as the C# `Dictionary` enumerates
  (no removals). `findCards` filters in that order and sorts with a comparator that ends in `name` (OrdinalIgnoreCase)
  then `id` (ordinal). Since ids are unique the sort key is total, so input order cannot change the result (a
  `[web]` test reverses the input to check it). The upper-casing for OrdinalIgnoreCase is `toUpperCase()`, which differs
  from .NET's per-char invariant upper-casing only for characters like `ß`.
- **`DraftSession`.** The seat shuffle uses the ported `Rng` exactly as C# (`seed` is a `bigint`). `Options` is sorted by
  card id, ordinal. State is a plain object; refused commands return the same session object.
- **Not ported.** `TurnDraftPicker` (AI). The `MatchRulesTests` cases `NoRulesGiven_UsesDefault`,
  `RoundLimit_EndsGameAfterSetRounds` and `BadRules_Throw` needed `GameSetup`, so they were added once it was ported
  (Task 7); they are in `test/matchRules.test.ts`.
