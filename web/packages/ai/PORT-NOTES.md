# @shackle/ai port notes

A line-by-line port of `src/Tactics.Ai` (C#, frozen at `main` `472e0ba`). Each TS file's header names its C# source.

## File map

| C# | TS |
|---|---|
| `src/Tactics.Ai/IAgent.cs` | `src/agent.ts` (`Agent`, plus `InvalidOperationException` for the C# exception) |
| `src/Tactics.Ai/Odds.cs` | `src/odds.ts` (`Odds.Against` is `oddsAgainst`) |
| `src/Tactics.Ai/Evaluation.cs` | `src/evaluation.ts` |
| `src/Tactics.Ai/FacingPlanner.cs` | `src/facingPlanner.ts` (`Best` is `bestFacing`) |
| `src/Tactics.Ai/OrderPlanner.cs` | `src/orderPlanner.ts` (`Plan` is `planOrders`) |
| `src/Tactics.Ai/ActivationPlanner.cs` | `src/activationPlanner.ts` (`Next` is `nextActivationCommand`) |
| `src/Tactics.Ai/GreedyAgent.cs` | `src/greedyAgent.ts` |
| `src/Tactics.Ai/MatchRunner.cs` | `src/matchRunner.ts` (`Run` is `runMatch`) |
| .NET 8 `ArraySortHelper<T>` (what `List<T>.Sort` runs) | `src/sort.ts` (`csharpListSort`) |
| `src/Tactics.Ai/ArmyDrafter.cs` | `src/armyDrafter.ts` (`Choose` is `chooseArmy`) |
| `src/Tactics.Ai/TurnDraftPicker.cs` | `src/turnDraftPicker.ts` (`Choose` is `chooseDraftPick`) |
| `tests/Tactics.Ai.Tests/AgentTests.cs` | `test/agent.test.ts` |
| `tests/Tactics.Ai.Tests/FacingPlannerTests.cs` | `test/facingPlanner.test.ts` |
| `tests/Tactics.Ai.Tests/DrafterTests.cs` | `test/drafter.test.ts` |
| `tests/Tactics.Ai.Tests/TurnDraftPickerTests.cs` | `test/turnDraftPicker.test.ts` |

## Ordering and floating point

- C# `s.Figures.Values` is ascending id: every figure scan goes through `sortedById` (via `enemies`), so float sums such
  as `threatAt` and `specialScore` add their terms in the C# order.
- LINQ `OrderBy`/`ThenBy` is stable; the port uses `Array.prototype.sort` (stable) with the same keys.
  `OrderBy(e => e.Id)` over `enemies(...)` is dropped, since that list is already in id order.
- `Movement.Reachable` is a C# `Dictionary`. `offense` only keeps a maximum, so its order is free; the activation
  planner sorts the options by (q, r) after putting the plain moves before the leap-only ones, as C# does. The
  destination hex comes from the key via `hexFromKey`.
- `OrderPlanner.Plan` sorts with `List<T>.Sort`, an unstable introsort. A stable sort could order equal scores
  differently (its 3-element sorting network can swap two equal elements), so `sort.ts` ports the .NET 8 algorithm
  exactly: the 2- and 3-element networks, insertion sort up to 16, then median-of-three partitions with a heapsort
  fallback. `test/sort.test.ts` pins orders printed by .NET 8 itself.
- Expressions keep the C# operator order, e.g. `off + EXPOSURE_WEIGHT * exposure + JITTER * j / 1000.0` and
  `positionValue`'s single left-to-right chain.

## Test differences

- The four `Smoke_*` tests and `Decision_Under1Second` run 2 seeds by default (to keep `npm test` quick) and the full
  C# count with `SLOW=1`.
- `Drafter_SpendsMostOfBudget`'s brute-force best cost is a pruned depth-first walk over the same subsets instead of all
  2^n masks; the result is identical.
- The C# smoke tests write `balance.txt` and `emberfrost.txt` beside the test binary. The port keeps the tallies but
  writes no files.
- `Decision_Under1Second` times with `performance.now()` (tests only) instead of `Stopwatch`.
- `[web] throws when it has nothing to do` is added (see the plan's review focus).

## C# behaviour noted (ported as is)

- `PowerScore` for Blink calls `WithFigureAt(s, f.Id, target)` with no tail, so a large figure keeps its old tail hex
  while its head is scored at the target. The rules' Blink does the same (`blinkTo` moves only the head), so the score
  matches what the rules would do; it looks like an oversight in both.
- `OrderPlanner.Plan` indexes `scored[0]` without a check: a player with no living units would throw
  `ArgumentOutOfRangeException`. The match runner never asks an eliminated player for orders, so it can't happen in
  play. TS `GreedyAgent.decide` throws the clear "Agent asked to act when it has nothing to do." error instead
  (`[web] throws the clear error when an eliminated player is asked for orders`); replay parity is unaffected.
- `MatchRunner.Run` uses LINQ `First` and a dictionary indexer, which throw `InvalidOperationException` and
  `KeyNotFoundException`. The port throws `InvalidOperationException` for both, with a message.

## Replay parity

`test/aiReplay.test.ts` replays the 54 files in `packages/rules/test/replays` (written by `tools/Replays`, which let the
C# AI play) with the recorder's seeds, and checks that the TS AI makes every recorded choice:

- **Armies:** every `draft-` slot's army is `chooseArmy(cards, armyPoints, zone size, seed * 16 + slot, style)`:
  136 drafted armies across the 48 matches (the preset-army matches have none).
- **Match commands:** one `GreedyAgent(seed * 10 + slot)` per slot, asked for every one of the 12,254 recorded
  commands in the 48 matches (the acting player is the recorder's: in `AssignOrders` the first living player without
  orders, else the active player); each must equal the recorded command, which is then applied.
- **Drafts:** every one of the 51 recorded steps (picks and passes) of the 6 turn drafts is
  `chooseDraftPick(session, seat, seed * 100 + n)`.

Result: all 48 matches and 6 drafts are identical, with no exceptions and no `it.fails`. The test takes about 70 s
(about 1.5 s per match, almost all of it the agent's search), and it is excluded from `scripts/count-ported-tests.mjs`.
The replay header decoding, the canonical comparison and the draft command decoder are shared with the rules replay
test in `packages/rules/test/helpers/replayFormat.ts`.

## Balance script

`web/scripts/balance.ts` ports `tools/Balance/Program.cs` (`npm run balance -- --games N --seed S`, defaults 400 and 1).
It is a sequential loop instead of `Parallel.For` (the C# writes results by index, so the report is the same), and uses
the same seeds. It runs through `tsx` (a root devDependency) because Node's native type stripping can't resolve the
extensionless relative imports inside the workspace sources.

Comparison, `--games 20 --seed 1` (220 games in all; about 108 s in TS, 54 s in C#): the C# tool's report and the TS
report are identical line for line (36 lines, e.g. ironbound 30 wins / 15.8%, unfettered 167 wins / 84.3%, draw rate
1.8%). The only byte difference is the line ending: the C# tool on Windows writes CRLF (`Console.WriteLine`), the script
writes LF; `diff --strip-trailing-cr` is empty. `toFixed(1)` matched .NET's `ToString("0.0")` on every value here.
`--games 0` prints `--games must be at least 1.` to stderr and exits 1, as the C# does.
