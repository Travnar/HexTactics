# Port notes

Map from the C# rules (`src/Tactics.Rules`) to this package. Rows are filled in as tasks land.

| C# file | TypeScript file |
| --- | --- |
| `GameInfo.cs` | `src/gameInfo.ts` |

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
