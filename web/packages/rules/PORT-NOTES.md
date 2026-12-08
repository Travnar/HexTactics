# Port notes

Map from the C# rules (`src/Tactics.Rules`) to this package. Rows are filled in as tasks land.

| C# file | TypeScript file |
| --- | --- |
| `GameInfo.cs` | `src/gameInfo.ts` |
| `Board.cs` | `src/board.ts` (`PlayerId` and `TeamId` are `number` aliases; `Shrine` is declared in `diceModifier.ts` and re-exported) |
| `BoardLoader.cs` | `src/boardLoader.ts` (`MaxHeight` is `MAX_HEIGHT`), `src/errors.ts` (`FormatException`) |
| `BoardWriter.cs` | `src/boardWriter.ts` (`ToJson` is `boardToJson`) |
| `MapValidator.cs` | `src/mapValidator.ts` (`Problems` is `mapProblems`) |
| `MapNames.cs` | `src/mapNames.ts` (`Slug` is `slug`; the barrel exports it as the `mapNames` namespace) |
| `EditableMap.cs` | `src/editableMap.ts` (`New` is `EditableMap.create`) |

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
