# Web Stage 1: Tooling and the Rules Port — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A TypeScript `@shackle/rules` package that behaves exactly like `src/Tactics.Rules`: every C# rules test has a passing Vitest twin, and recorded C# matches replay with identical events and final state.

**Architecture:** An npm workspace in a new top-level `web/` folder. `web/packages/rules` is a pure, dependency-free, line-for-line port of `src/Tactics.Rules`, with immutable state and commands in, events out. A new C# console tool `tools/Replays` records seeded AI-vs-AI matches and turn drafts to JSON. A Vitest suite replays them through the TS rules and compares every event and the final state.

**Tech Stack:** Node 22 LTS, TypeScript 5 (strict, ESM), Vitest. .NET 8 for the replay recorder only.

**Spec:** `docs/superpowers/specs/2026-12-08-web-version-design.md`. This plan covers its section 10, stage 1 (with section 6 and the replay part of section 9). Stages 2–6 get their own plans.

## Global Constraints

- The C# reference is `main` at commit `472e0ba`. Do not change `src/`, `tests/`, `godot/` or `data/`. The only C# addition is `tools/Replays` and its line in `HexTactics.sln`.
- `data/cards.json`, `data/armies.json` and `data/maps/*.json` load unchanged.
- **Port, don't redesign.** Keep each behaviour exactly, bugs included. If a C# bug is found, write it in `web/packages/rules/PORT-NOTES.md`; don't fix it in only one engine.
- `@shackle/rules` has no runtime dependencies, and no Node or browser APIs (no `fs`, no `window`). Loaders take JSON strings, as in C#. Tests may use `fs`.
- Rules are deterministic for a seed. Never use `Math.random`, `Date` or iteration order that differs from C# (see Review Focus).
- Nothing assumes two players.
- Commits are conventional (`feat(rules): …`, `test: …`, `chore(web): …`, `feat(tools): …`). Never use an `(ai)` scope. **No Co-Authored-By trailer and no "Generated with Claude Code" line** (project rule).
- Each C# rules file maps to a TS file named in camelCase (`GameRules.cs` → `gameRules.ts`). A C# file may be split into several TS files, but every TS file's header comment names its C# source.

## Review Focus

1. **Dictionary iteration order.** C# `ImmutableDictionary<int, …>` enumerates int keys in ascending order, and code such as `FigureAt` and `LivingFigures` depends on it. TS must use the same order wherever order can change a result (which figure, which roll goes first). Test: `figure order` in Task 6.
2. **C# rounding and integer division.** `Math.Round` rounds halves to even (`GameSetup.BoardCenter`, `Hex.CubeRound`), but JS `Math.round` rounds halves up. C# `/` on ints truncates toward zero, including negatives (`EditableMap` uses `minRow / 2`). Port these as `roundHalfEven` and `Math.trunc`. Tests in Task 3.
3. **64-bit RNG arithmetic.** SplitMix64 needs `BigInt` with a 64-bit mask after every add and multiply, and `NextInt`'s rejection limit computed in 64 bits. Test vectors in Task 3.
4. **Value equality.** C# records and structs compare by value, so `Hex == Hex`, `Contains(hex)` and dictionary lookups by `Hex` just work. TS objects compare by reference. Every hex comparison and lookup goes through `hexEq` / `hexKey`. A rejected command must return the *same* state object (`toBe`), as `Driver.Reject` asserts. Tests in Tasks 3 and 6.
5. **Bad data.** A malformed card, army or map JSON must fail with the same error text as C#, not a JS `TypeError`. Tests in Tasks 4 and 5.

---

## File structure

```
web/
├─ package.json                 workspace root: scripts test, typecheck
├─ tsconfig.base.json           strict, ES2022, module NodeNext
├─ vitest.workspace.ts
└─ packages/rules/
   ├─ package.json              name @shackle/rules, type module, no dependencies
   ├─ tsconfig.json
   ├─ PORT-NOTES.md             C#→TS file map, known C# bugs, deliberate idioms
   ├─ src/
   │  ├─ index.ts               barrel export
   │  ├─ util.ts                roundHalfEven, sortedById, immutable helpers
   │  ├─ rng.ts  dice.ts  diceModifier.ts  constants.ts  gameInfo.ts
   │  ├─ hex.ts  facings.ts  board.ts  boardLoader.ts  boardWriter.ts
   │  ├─ mapValidator.ts  mapNames.ts  editableMap.ts
   │  ├─ unitCard.ts  abilityRegistry.ts  cardLoader.ts  cardSearch.ts
   │  ├─ matchRules.ts  draft.ts  draftSession.ts
   │  ├─ gameState.ts  commands.ts  events.ts  gameSetup.ts  playerView.ts
   │  ├─ gameRules.ts  (may split into rules/*.ts; header names GameRules.cs)
   │  ├─ movement.ts  lineOfSight.ts  combat.ts  legalCommands.ts
   │  └─ abilities.ts  shrines.ts  coffers.ts  carrying.ts  specialAttacks.ts
   └─ test/
      ├─ helpers/testData.ts    reads ../../../../data/** with fs
      ├─ helpers/driver.ts      port of Driver.cs
      ├─ helpers/testGames.ts   port of TestGames.cs
      ├─ <name>.test.ts         one per C# test file
      ├─ replays/*.json         recorded by tools/Replays (committed)
      └─ replay.test.ts
tools/Replays/                  C# console: Replays.csproj, Program.cs, ReplayJson.cs
```

## Shared TS conventions (every task uses these)

- `type PlayerId = number`, `type TeamId = number` (the C# `Index`).
- `type Hex = { readonly q: number; readonly r: number }`. Build hexes only with `hex(q, r)`. Use `hexKey(h): string` (`"q,r"`) for Map keys and `hexEq(a, b)` for comparison.
- C# `ImmutableDictionary<K,V>` → `ReadonlyMap<K,V>`, keyed by `hexKey` for `Hex` keys. `ImmutableArray`/`IReadOnlyList` → `readonly T[]`. `ImmutableHashSet<int>` → `ReadonlySet<number>`. Updates copy (`new Map(m).set(...)`) and never mutate.
- C# enums → string literal unions with the same member names (`'Blade' | 'Shield' | 'Crest' | 'Blank'`).
- Commands and events are discriminated unions on `type`, which equals the C# record name. Fields are the C# property names in camelCase. Example: `{ type: 'AttackResolved', attackerId, targetId, attackFaces, defenseFaces, wounds }`.
- `apply(s: GameState, c: Command): ApplyResult`, where `ApplyResult = { state, events, ok, error: string | null }`.
- C# `null` → `null` (not `undefined`) in state, commands and events, so the replay comparison is exact.

---

### Task 1: Tooling and the workspace

**Files:**
- Create: `web/package.json`, `web/tsconfig.base.json`, `web/vitest.workspace.ts`, `web/.gitignore` (`node_modules/`, `dist/`), `web/packages/rules/package.json`, `web/packages/rules/tsconfig.json`, `web/packages/rules/src/index.ts`, `web/packages/rules/src/gameInfo.ts`, `web/packages/rules/test/gameInfo.test.ts`, `web/packages/rules/PORT-NOTES.md`
- Modify: `README.md` (a short "Web version" section: `cd web`, `npm install`, `npm test`)

**Interfaces:**
- Produces: `npm test` (Vitest, all packages) and `npm run typecheck` (`tsc -b`) from `web/`. `GAME_TITLE` in `gameInfo.ts`, equal to C# `GameInfo.Title`.

- [ ] **Step 1: Ask Travis before installing Node.** Propose `winget install OpenJS.NodeJS.LTS` (Node 22). Proceed only on his yes. Then check `node -v` prints `v22.` and `npm -v` works in a new shell.
- [ ] **Step 2: Write the failing test** `gameInfo.test.ts`: `it('has the game title')`, expecting `GAME_TITLE` to equal the string in `src/Tactics.Rules/GameInfo.cs`.
- [ ] **Step 3: Run `npm install && npm test` in `web/`.** Expected: FAIL (module not found).
- [ ] **Step 4: Create the workspace files and `gameInfo.ts`.** Use strict TS with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` off. Start `PORT-NOTES.md` with the C#→TS file map table (filled in as tasks land).
- [ ] **Step 5: Run `npm test` and `npm run typecheck`.** Expected: 1 passed, no type errors.
- [ ] **Step 6: Commit** `chore(web): npm workspace and the rules package`.

### Task 2: The replay recorder (C#)

**Files:**
- Create: `tools/Replays/Replays.csproj` (references `src/Tactics.Rules` and `src/Tactics.Ai`, like `tools/Balance`), `tools/Replays/Program.cs`, `tools/Replays/ReplayJson.cs`
- Modify: `HexTactics.sln` (add the project)
- Create (output, committed): `web/packages/rules/test/replays/*.json`

**Interfaces:**
- Produces the replay file format, which Task 11 reads:

```jsonc
{
  "format": 1,
  "kind": "match",                // or "draft"
  "name": "emberfrost-3p-copies-007",
  "seed": "1000007",              // decimal string (ulong)
  "map": "emberfrost",            // file stem under data/maps
  "rules": { "rounds": 12, "armyPoints": 300, "draftStyle": "Copies" },
  "slots": [{ "id": 0, "team": 0, "armyId": "draft-0", "startZone": 1 }],
  "armies": { "draft-0": ["card_id", "card_id"] },
  "steps": [{ "command": { "type": "AssignOrders", ... }, "events": [{ "type": "OrdersCommitted", "player": 0 }] }],
  "final": { "round": 7, "phase": "GameOver", "winningTeam": 1, "isDraw": false, "rng": "1234567890123",
             "figures": [{ "id": 3, "unitId": "0:x", "hex": {"q":1,"r":2}, "tail": null, "wounds": 1, "facing": 4 }] }
}
```
  A `"draft"` file has `pool`, `seats` (each with its zone size), `rules` and `seed`, with steps of `DraftPick` / `DraftPass` commands, and `final` = each seat's picks. JSON rules (in `ReplayJson.cs`):
  - camelCase property names
  - `"type"` = the record name
  - enums as strings
  - `PlayerId` / `TeamId` as plain numbers
  - `Hex` as `{"q","r"}`
  - dictionaries keyed by `PlayerId` as objects with string keys `"0"`, `"1"`
  - `ulong` as decimal strings
  - `figures` sorted by id

- [ ] **Step 1: Write `Program.cs`.** Usage: `dotnet run --project tools/Replays -c Release -- --out web/packages/rules/test/replays`. It records:
  - **48 match replays:** maps `ridge` and `emberfrost` × 2, 3 and 4 players × draft styles `Copies` and `OnePerArmy` × 4 seeds each.
    - Armies come from `ArmyDrafter.Choose` (as `tools/Balance` does), and seats rotate zones.
    - Rounds are 12, except one seed per map at 6 so the round limit ends a game.
    - Every 4th 2-player match uses the two presets from `armies.json` instead.
    - Agents are `GreedyAgent`, driven as in `MatchRunner`, with each command and its events recorded.
  - **6 draft replays:** `OnePerMatch` turn drafts at 2, 3 and 4 seats, two seeds each, driven by `TurnDraftPicker`.

  File names are `<map>-<n>p-<style>-<seed>.json` and `draft-<n>p-<seed>.json`.
- [ ] **Step 2: Run it twice.** Expected: 54 files, and the second run's files are byte-identical to the first's (`git diff --stat` empty after the second run). If not, a C# string-keyed dictionary iteration is randomized. Record which in `PORT-NOTES.md`, and leave that replay out.
- [ ] **Step 3: Check coverage.** Grep the replays for each event `type` in `Events.cs` and each ability id in `cards.json`. List in `PORT-NOTES.md` any that never appear, so Task 11's reviewer knows what only unit tests cover.
- [ ] **Step 4: Commit** `feat(tools): record seeded matches and drafts for the web port`.

### Task 3: Numbers, RNG, dice and hexes

**Files:**
- Create: `src/util.ts`, `src/rng.ts`, `src/dice.ts`, `src/diceModifier.ts`, `src/constants.ts`, `src/hex.ts`, `src/facings.ts`
- Test: `test/dice.test.ts` (from `DiceTests.cs`), `test/hex.test.ts` (from `HexTests.cs`), `test/numbers.test.ts` (new)

**Interfaces:**
- Produces:
  - `type Rng = { readonly state: bigint }`, `rng(seed: bigint): Rng`, `nextInt(r: Rng, maxExclusive: number): [number, Rng]`
  - `type DieFace`, `DIE_FACES`, `roll(r, count): [DieFace[], Rng]`, `rollD20(r): [number, Rng]`, `blades(faces)`, `shields(faces)`
  - `type DiceModifier`, with `ModifierKind` as a union
  - every `Constants` value as a `const` with the same name in SCREAMING_SNAKE_CASE
  - `hex`, `hexKey`, `hexEq`, `hexAdd`, `hexSub`, `hexS`, `DIRECTIONS`, `neighbors`, `distance`, `lineTo` (the C# line function), `fromOffsetOddR`, `toOffsetOddR`
  - everything public in `Facings.cs`
  - `roundHalfEven(x: number): number`, `truncDiv(a: number, b: number): number`

- [ ] **Step 1: Port `DiceTests.cs` and `HexTests.cs`.** One `it` per `[Fact]`, and one per `[InlineData]` row of a `[Theory]`, with the same names and assertions. Write `numbers.test.ts`:
  - `rng seed 0 first value`: the raw SplitMix64 output for state 0 is `0xE220A8397B1DCDAFn`. Expose a test-only `nextU64`.
  - `nextInt matches C#`: the first 10 values of `nextInt(rng(42n), 6)` equal the C# values. Get them by running a 3-line C# snippet in `tools/Replays` (`--print-rng`), and paste them in as literals.
  - `roundHalfEven`: 0.5→0, 1.5→2, 2.5→2, −0.5→−0, −1.5→−2.
  - `truncDiv`: (−3, 2) → −1, and (3, 2) → 1.
  - `hexEq by value`: `hexEq(hex(1,2), hex(1,2))` is true, and `new Map([[hexKey(hex(1,2)), 'x']]).get(hexKey(hex(1,2)))` is `'x'`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL (missing modules).
- [ ] **Step 3: Implement** with BigInt SplitMix64, masking with `& 0xFFFFFFFFFFFFFFFFn` after each add and multiply. `cubeRound` uses `roundHalfEven`, and the line function keeps the C# epsilons (`1e-6`, `2e-6`, `-3e-6`).
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): dice, the seeded RNG and hex math in TypeScript`.

### Task 4: Boards and maps

**Files:**
- Create: `src/board.ts`, `src/boardLoader.ts`, `src/boardWriter.ts`, `src/mapValidator.ts`, `src/mapNames.ts`, `src/editableMap.ts`, `test/helpers/testData.ts`
- Test: `test/board.test.ts`, `test/mapData.test.ts`, `test/mapNames.test.ts`, `test/editableMap.test.ts` (from the matching C# files)

**Interfaces:**
- Consumes: Task 3's hex functions.
- Produces:
  - `Board` (`tiles: ReadonlyMap<string, Tile>`, `startZones: readonly (readonly Hex[])[]`, and the other C# members), `Tile`, `Terrain`, `Feature`, `tileAt(b, h): Tile | undefined`
  - `loadBoard(json: string): Board`, `MAX_HEIGHT`, `boardToJson(b: Board): string`
  - `mapProblems(b: Board): string[]`, and the `MapNames` and `EditableMap` APIs under the same names in camelCase
  - `readData(...parts: string[]): string` (test helper)

- [ ] **Step 1: Port the four C# test files.** Also add to `mapData.test.ts`:
  - `bad map json`: `loadBoard('{')` and `loadBoard('{"rows":[]}')` throw with the C# message. Get the C# text from `BoardLoader.cs`.
  - `boardToJson round-trips both maps`: write each map and read it back, and the result equals the original.
  - In `editableMap.test.ts`, `negative rows shift`: the `EditableMap` case where `minRow` is negative and odd. The expected value comes from the C# formula with truncation.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Port the error strings verbatim.
- [ ] **Step 4: Run.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): map loading, saving and validation in TypeScript`.

### Task 5: Cards, armies, search and drafts

**Files:**
- Create: `src/unitCard.ts`, `src/abilityRegistry.ts`, `src/cardLoader.ts`, `src/cardSearch.ts`, `src/matchRules.ts`, `src/draft.ts`, `src/draftSession.ts`
- Test: `test/cardLoader.test.ts`, `test/cardSearch.test.ts`, `test/matchRules.test.ts`, `test/draft.test.ts`, `test/draftSession.test.ts`

**Interfaces:**
- Consumes: `Rng` (Task 3).
- Produces:
  - `UnitCard`, `CardAbility`, `has(card, abilityId)`, `get(card, abilityId)`, `ABILITY_IDS`
  - `loadCards(json): ReadonlyMap<string, UnitCard>`, `Army`, `loadArmies(json): ReadonlyMap<string, Army>`
  - `findCards(cards, q: CardQuery): UnitCard[]`
  - `MatchRules`, `DEFAULT_MATCH_RULES`, `validateMatchRules`
  - `draftCost`, `validateDraft(cards, ids, budget, zoneSize, style): string | null`
  - `DraftSession`, `startDraft(...)`, `draftApply(session, cmd: DraftPick | DraftPass): { session, error: string | null }` (the C# names in camelCase)

- [ ] **Step 1: Port the five C# test files.** Add to `cardLoader.test.ts`: `unknown ability`, `unknown setting` and `missing setting` each throw with the C# message naming the card and the ability.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Pick order and seed order in `DraftSession` use the ported `Rng`, exactly as in C#.
- [ ] **Step 4: Run.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): cards, search, match rules and drafts in TypeScript`.

### Task 6: Game state, setup and the player view

**Files:**
- Create: `src/gameState.ts`, `src/commands.ts`, `src/events.ts`, `src/gameSetup.ts`, `src/playerView.ts`, `test/helpers/driver.ts`, `test/helpers/testGames.ts`
- Test: `test/setup.test.ts`, `test/view.test.ts`, `test/uniqueAndTypes.test.ts`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces:
  - `Figure`, `Unit`, `PlayerSlot`, `Phase`, `Activation`, `GameState` (including `rules`, `feints`, `coffers`)
  - the state helpers as free functions taking the state first: `activePlayer(s)`, `figureAt(s, h)`, `cardOf(s, f)`, `ownerOf(s, f)`, `livingFigures(s, p)`, `heightAt`, `heightOf`, `remainingLife`, `teamsStanding`, `areEnemies`, `isEliminated`, `footprint(f)`, `standsOn(f, h)`, `figureDistance`
  - `Command` and `GameEvent` unions with every C# record, `ApplyResult`
  - `createGame(board, cards, armies, slots, seed: bigint, rules?): GameState`, `unitId`, `copyOf`, `boardCenter`
  - `viewFor(s, viewer): GameState`, `faceDown(s, owner)`
  - test helpers `doCmd(s, c): [GameState, GameEvent[]]`, `reject(s, c)` (asserts `result.state` `toBe` `s`, plus `ok` false, a non-null `error` and no events), `allOrders`, `three`, `endUntilActive`, `U(seat, card)`

- [ ] **Step 1: Port the three C# test files and the helpers.** Add to `setup.test.ts`:
  - `figure order`: take a 3-player game from `createGame`, then rebuild its `figures` Map with the entries inserted in descending id order. `livingFigures` for each player still lists ids in ascending order, and `figureAt` on an empty hex returns `null`.
  - `board center rounds half to even`: a board whose mean q is exactly x.5 gives the even neighbour.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `livingFigures` and every other iteration over figures go through `sortedById` (ascending numeric id), matching C#'s `ImmutableDictionary<int,…>` order. Write that rule into `PORT-NOTES.md`.
- [ ] **Step 4: Run.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): game state, setup and player views in TypeScript`.

### Task 7: The turn flow

**Files:**
- Create: `src/gameRules.ts` (the command dispatch, orders, Feint, initiative, activations, turn skipping, end activation, round end, elimination, victory, round limit), `src/legalCommands.ts`
- Test: `test/rulesFlow.test.ts`, `test/turn.test.ts`, `test/feint.test.ts`

**Interfaces:**
- Consumes: Task 6.
- Produces: `apply(s, c): ApplyResult`, with every command type routed. Commands Tasks 8–10 haven't built yet return `{ ok: false, error: 'not ported yet' }` until then. Also `legalCommandsForTurn(s): Command[]`.

- [ ] **Step 1: Port the three C# test files.**
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Initiative ties re-roll exactly as `GameRules.cs` does, including its `RollComparer` ordering.
- [ ] **Step 4: Run.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): orders, initiative and the turn flow in TypeScript`.

### Task 8: Movement, sight, facing, terrain and combat

**Files:**
- Create: `src/movement.ts` (including `Disengage`), `src/lineOfSight.ts`, `src/combat.ts`
- Modify: `src/gameRules.ts` (route `MoveFigure`, `TurnFigure` and `AttackFigure`)
- Test: `test/movement.test.ts`, `test/preview.test.ts`, `test/facing.test.ts`, `test/facingMove.test.ts`, `test/facingCombat.test.ts`, `test/combat.test.ts`, `test/terrain.test.ts`, `test/largeFigure.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 6 and 7.
- Produces:
  - `movePoints`, `stepCost`, `fallDice`, `canStep`, `reachable(s, figureId, useLeap, facing?): ReadonlyMap<string, readonly Hex[]>` (keyed by `hexKey`), `tailFor`, `landingFacings`, `defaultFacing`, `preview(...): MovePreview | null`
  - `disengageStrikers(...)`
  - `hasLineOfSight(s, from, to)`, `sightBetween(s, a, b)`
  - `canAttack`, `attackModifiers`, `defenseModifiers`, `attackDice`, `defenseDice`, `wounds`
  - These are the queries the client and AI will call. Keep them exported.

- [ ] **Step 1: Port the eight C# test files.**
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `reachable`'s search visits neighbours in `DIRECTIONS` order and breaks ties exactly as the C# loop does, because paths feed `defaultFacing` and the replay events.
- [ ] **Step 4: Run.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): movement, line of sight, facing and combat in TypeScript`.

### Task 9: Abilities, shrines and coffers

**Files:**
- Create: `src/abilities.ts`, `src/shrines.ts`, `src/coffers.ts`
- Modify: `src/gameRules.ts`, `src/combat.ts`, `src/movement.ts` (their ability hooks)
- Test: `test/ability.test.ts`, `test/aura.test.ts`, `test/spite.test.ts`, `test/mend.test.ts`, `test/twinShot.test.ts`, `test/undermine.test.ts`, `test/emberwalk.test.ts`, `test/shrine.test.ts`, `test/coffer.test.ts`

**Interfaces:**
- Consumes: Tasks 5–8.
- Produces: the public functions of `Abilities.cs`, `Shrines.cs` and `Coffers.cs` under the same names in camelCase (for example `walksOnEmbers`, `shrineBonus`).

- [ ] **Step 1: Port the nine C# test files.**
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(rules): abilities, shrines and coffers in TypeScript`.

### Task 10: Flying, carrying, special attacks and powers

**Files:**
- Create: `src/carrying.ts`, `src/specialAttacks.ts`
- Modify: `src/gameRules.ts` (route `UseSpecialAttack` and the carry fields of `MoveFigure`; remove the last `'not ported yet'`), `src/legalCommands.ts`
- Test: `test/flying.test.ts`, `test/largeFlying.test.ts`, `test/carry.test.ts`, `test/specialAttack.test.ts`, `test/power.test.ts`

**Interfaces:**
- Consumes: Tasks 5–9.
- Produces: the public functions of `Carrying.cs` and `SpecialAttacks.cs` in camelCase, including `omenChance(needed): number`.

- [ ] **Step 1: Port the five C# test files.** Add `no command is unported`: every `Command['type']` returns something other than `'not ported yet'` for a well-formed but illegal command.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the whole suite and count it.** `npm test` passes. A check script (`web/scripts/count-ported-tests.mjs`) prints that the `it(` count in `test/*.test.ts` (excluding `numbers.test.ts`, `replay.test.ts` and the extra tests this plan adds) equals the number of xUnit cases under `tests/Tactics.Rules.Tests`, which the same script counts as each `[Fact]` plus each `[InlineData]` row. Fix any gap before going on.
- [ ] **Step 5: Commit** `feat(rules): flying, carrying, special attacks and powers in TypeScript`.

### Task 11: Replay parity

**Files:**
- Create: `test/replay.test.ts`, `src/replayJson.ts` (`toReplayJson(value: unknown): unknown`, which turns Maps into plain objects with string keys, BigInt into decimal strings and Sets into sorted arrays, so TS output has the recorder's exact shape)
- Modify: `PORT-NOTES.md` (results)

**Interfaces:**
- Consumes: everything above, plus the Task 2 replay format.

- [ ] **Step 1: Write `replay.test.ts`.** For each `test/replays/*.json`, one `it(name)`:
  - **Match files:** build the game with `createGame` from the file's map, armies, slots, `BigInt(seed)` and rules. Apply each step's command, and expect `ok` to be true and `toReplayJson(events)` to `toEqual` the step's `events`. At the end, compare `round`, `phase`, `winningTeam`, `isDraw`, the RNG state and the figures (sorted by id) with `final`.
  - **Draft files:** do the same through `draftApply`.

  On a mismatch, the message names the step index and the first differing event.
- [ ] **Step 2: Run.** Expected: some may fail. Fix the TS port (never the replay files) until all 54 pass. Each root cause goes in `PORT-NOTES.md` under "Parity fixes", and also gets a unit test in the matching task's test file, so the bug can't come back unnoticed.
- [ ] **Step 3: Run `npm test` and `npm run typecheck`.** Expected: everything passes with no type errors.
- [ ] **Step 4: Commit** `test(rules): recorded C# matches replay identically in TypeScript`.

---

## Done when

- `cd web && npm test` passes: all ported tests, the added tests, and the 54 replays.
- `npm run typecheck` is clean.
- `PORT-NOTES.md` has the full C#→TS file map, the coverage gaps from Task 2, and any parity fixes.
- Nothing under `src/`, `tests/`, `godot/` or `data/` changed.
