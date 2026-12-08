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
| `UnitCard.cs` | `src/unitCard.ts` (`ABILITY_IDS` is the C# `Abilities` id constants; `isSpecial`/`isPower` are the two `SpecialAttacks` predicates; `AbilitySettings` is `{ values: ReadonlyMap }` with `settingsHas/Int/Text/Of`; `Army` is here) |
| `AbilityRegistry.cs` | `src/abilityRegistry.ts` (`Check` is `checkAbility`, `Ids` is `knownAbilityIds()`, `SettingsOf` is `settingsFor`) |
| `CardLoader.cs` | `src/cardLoader.ts` (`CardLoader.FromJson` is `loadCards`, `ArmyLoader.FromJson` is `loadArmies`) |
| `CardSearch.cs` | `src/cardSearch.ts` (`Find` is `findCards`, takes a `Partial<CardQuery>`) |
| `MatchRules.cs`, `Draft.cs` (enum) | `src/matchRules.ts` (`Validate` is `validateMatchRules`, `Default` is `DEFAULT_MATCH_RULES`) |
| `Draft.cs` | `src/draft.ts` (`Cost` is `draftCost`, `Figures` is `draftFigures`, `Validate` is `validateDraft`) |
| `DraftSession.cs` | `src/draftSession.ts` (`Start`/`Pick`/`Pass`/`Replay` are `startDraft`/`draftPick`/`draftPass`/`replayDraft`; `draftApply` takes the `DraftPick`/`DraftPass` commands of `Tactics.Net` messages) |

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
- **Not ported here.** `TurnDraftPicker` (AI). `MatchRulesTests` cases `NoRulesGiven_UsesDefault`,
  `RoundLimit_EndsGameAfterSetRounds` and `BadRules_Throw` need `GameSetup` (Task 7).
