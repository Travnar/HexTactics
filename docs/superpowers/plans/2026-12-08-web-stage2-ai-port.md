# Web Stage 2: The Computer Opponent Port — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A TypeScript `@shackle/ai` package that plays exactly like `src/Tactics.Ai`. Every C# AI test has a passing Vitest twin. In all 48 recorded matches and 6 recorded drafts, the TS agents choose the same commands, armies and picks as the C# agents did. A Node balance script replaces `tools/Balance`.

**Architecture:** `web/packages/ai` is a pure port of `src/Tactics.Ai` that depends only on `@shackle/rules`. Each C# file becomes one camelCase TS file. The agent sees only `viewFor(s, me)`. Parity is checked by replaying the recorded matches: at every step, the seat's TS agent must produce the recorded command. Two small rules-package changes come first: clearer names for a few generic exports, and memoised figure lookups so the AI is fast enough.

**Tech Stack:** Node 26 (engines `>=22`), TypeScript (strict, ESM, `moduleResolution: Bundler`), Vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-08-web-version-design.md`. This plan covers section 10, stage 2: section 5 (`ai`), section 6 (the balance tool), and the AI and balance parts of section 9.

## Global Constraints

- **The C# reference is frozen.** It is `main` at commit `472e0ba`. Do not change `src/`, `tests/`, `godot/`, `data/` or `tools/`.
- **Port, don't redesign.** Keep each behaviour exactly, bugs included. Record any C# bug you find in `web/packages/ai/PORT-NOTES.md`.
- **Package boundaries.** `@shackle/ai` depends only on `@shackle/rules`. It has no runtime dependencies and uses no Node or browser APIs; tests and scripts may use `fs`. It must run unchanged in a Web Worker (Stage 3) and in Node (Stage 4).
- **Randomness.** The AI never uses `Math.random` or `Date`. Its only randomness is a rules `Rng` seeded by the caller, as in C#.
- **No cheating.** The agent decides from the `GameState` it is handed, which is always `viewFor(s, me)`. It never reads the full state.
- **Iteration order matches C#.** C# `s.Figures.Values` enumerates figure ids in ascending order, so use `sortedById`. C# LINQ `OrderBy`/`ThenBy` is a stable sort, so use the stable `Array.prototype.sort` with the same keys. Floating-point sums must add their terms in the C# order.
- **Nothing assumes two players.**
- **Commits.** Use the conventional style: `feat(web-ai): …`, `test(web-ai): …`, `refactor(rules): …` or `chore(web): …`. Never use an `(ai)` scope. **No Co-Authored-By trailer and no "Generated with Claude Code" line** (project rule).
- **File headers.** Each TS file's header comment names its C# source. The Stage 1 conventions hold: `hexKey`/`hexEq` for hexes, `null` rather than `undefined`, and commands as the discriminated unions in `@shackle/rules` `commands.ts`.

## Review Focus

1. **C# `List.Sort` is unstable, JS sort is stable.** `OrderPlanner.Plan` sorts scored units with `List.Sort`. On equal scores, C# may order them differently from a stable sort. The jitter makes ties rare. Port it as a stable sort and let replay parity (Task 4) decide. If parity fails on an order step, find the tie, reproduce the C# introsort order for that length (insertion sort below 16 elements), and write it in PORT-NOTES.
2. **Floating-point order.** Scores are sums of doubles. Adding the same terms in a different order (enemies in insertion order instead of id order, or `reduce` over a reordered list) changes the last bit, which can flip a `>` comparison and diverge a whole match. Test: the per-step command parity in Task 4.
3. **Map iteration where C# order matters.** `Movement.Reachable` returns a C# `Dictionary`, but every consumer either takes a max (order-free) or sorts by `(Q, R)` first. The TS `reachable` map must be read the same way: the max over all entries, or sort by `q` then `r`. Test: Task 4 parity.
4. **Slow decisions freeze the table.** The C# test caps a decision at 1 s. TS must meet the same cap, or the browser opponent stalls. Test: `Decision_Under1Second` in Task 2, plus the memoisation in Task 1.
5. **An agent asked to act when it has nothing to do** must throw the C# message (`Agent asked to act when it has nothing to do.`), not return `undefined` and later crash inside `apply`. Test: `[web] throws when it has nothing to do` in Task 2.

---

## File structure

```
web/
├─ package.json                       add "scripts.balance", keep test/typecheck
├─ scripts/count-ported-tests.mjs     extended: also tests/Tactics.Ai.Tests ↔ packages/ai/test
├─ scripts/balance.ts                 Node balance script (port of tools/Balance)
└─ packages/
   ├─ rules/src/…                     Task 1: renames + memoised sortedById/figureAt
   └─ ai/
      ├─ package.json                 @shackle/ai, depends on @shackle/rules (workspace)
      ├─ tsconfig.json, tsconfig.src.json, tsconfig.test.json   (same split as rules)
      ├─ PORT-NOTES.md
      ├─ src/index.ts                 barrel
      ├─ src/odds.ts  evaluation.ts  facingPlanner.ts
      ├─ src/orderPlanner.ts  activationPlanner.ts  greedyAgent.ts  matchRunner.ts
      ├─ src/armyDrafter.ts  turnDraftPicker.ts
      └─ test/
         ├─ agent.test.ts             AgentTests.cs
         ├─ facingPlanner.test.ts     FacingPlannerTests.cs
         ├─ drafter.test.ts           DrafterTests.cs
         ├─ turnDraftPicker.test.ts   TurnDraftPickerTests.cs
         └─ aiReplay.test.ts          parity against rules/test/replays
```

Test helpers (`driver.ts`, `testGames.ts`, `testData.ts`) are imported from `../../rules/test/helpers/…`. Don't copy them.

## Shared AI conventions

- `interface Agent { decide(view: GameState, me: PlayerId): Command }`, from `IAgent`.
- Agents that carry an RNG are classes holding a mutable `rng: Rng` field. This mirrors C# `GreedyAgent`, whose `_rng` field changes on each order decision. Everything else is plain exported functions.
- A C# tuple return `(X, Rng)` becomes `readonly [X, Rng]`, as `Rng.nextInt` already does in rules.
- C# `ulong` seeds are `bigint`. `seed * 10 + id` becomes `seed * 10n + BigInt(id)`.

---

### Task 1: Rules-package tidy for the AI

**Files:**
- Modify: `web/packages/rules/src/util.ts`, `gameState.ts`, `unitCard.ts`, `specialAttacks.ts`, `movement.ts`, `board.ts`, `dice.ts`, and every importer of the renamed functions (src and test)
- Test: `web/packages/rules/test/numbers.test.ts` (add the memo cases)

**Interfaces:**
- Produces these renames. Keep the old names nowhere: the barrel `export *` must not expose a one-word generic name.
  - `has` → `cardHas`
  - `get` → `cardAbility`
  - `hexes` (unitCard) → `cardHexes`
  - `ward` → `applyOmenWard`
  - `level` (movement) → `isLevel`
  - `slot` → `playerSlot`
  - `tile` (board) → `makeTile`
  - `roll` (dice) → `rollDice`
- Produces `sortedById<T>(m: ReadonlyMap<number, T>): readonly T[]`, memoised per map object in a `WeakMap`. The result is frozen, so callers that sorted or spliced it must copy first. `figureAt` keeps its signature and uses a memoised per-`figures`-map index from `hexKey` to `Figure` that covers head and tail hexes. Results are unchanged.

- [ ] **Step 1: Write failing tests** in `numbers.test.ts`, under `describe('[web] memoised lookups')`:
  - `it('sortedById returns the same frozen array for the same map')`: `expect(sortedById(m)).toBe(sortedById(m))` and `Object.isFrozen(...)` is true.
  - `it('figureAt finds a large figure by its tail')`: use a large-figure game from `test/helpers/largeFigure.ts` and expect `figureAt(s, f.tail)` to be the figure with that id.
- [ ] **Step 2: Run** `npx vitest run packages/rules/test/numbers.test.ts`. Expected: FAIL (not the same array).
- [ ] **Step 3: Implement the memo and the renames.** Use `git grep -n "\bhas(\|\bget(\|..."` for each old name to find every caller. Type errors will flag any one you miss.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` in `web/`. Expected: every test passes, including all 48 match and 6 draft replays, and the count check still prints `457/457`.
- [ ] **Step 5: Commit** `refactor(rules): clearer names for generic exports, memoise figure lookups`.

### Task 2: The AI package, odds, evaluation, facing, and the greedy agent

**Files:**
- Create: everything under `web/packages/ai/` except `armyDrafter.ts`, `turnDraftPicker.ts`, `drafter.test.ts`, `turnDraftPicker.test.ts` and `aiReplay.test.ts`
- Modify: `web/package.json` (workspaces already `packages/*`), `web/tsconfig.json` or root references if one exists (add `packages/ai`), `web/scripts/count-ported-tests.mjs`

**Interfaces:**
- Consumes: the `@shackle/rules` barrel, with the Task 1 names.
- Produces (`@shackle/ai` barrel):
  - `woundDistribution(attackDice: number, defenseDice: number): readonly number[]`, `expectedWounds(a, d): number`, `moreBlocksThanHits(a, d): number`, `oddsAgainst(a: number, d: number, remainingLife: number): { expected: number; kill: number }`. Cache keyed by `` `${a},${d}` ``.
  - `class GreedyAgent implements Agent { constructor(seed: bigint); decide(view, me): Command }`
  - `planOrders(view: GameState, me: PlayerId, rng: Rng): readonly [AssignOrders, Rng]`, `nextActivationCommand(view: GameState, me: PlayerId): Command`
  - `runMatch(start: GameState, agents: ReadonlyMap<PlayerId, Agent>, maxCommands = 5000): { final: GameState; commands: number }`
  - Internal but exported for tests: `facingFor`, `bestFacing`, `plannedTarget`, `turnFor`, `offense`. The constants keep the C# names in UPPER_SNAKE (`THREAT_WEIGHT = 0.6`, …), with values copied verbatim from `ActivationPlanner.cs`, `OrderPlanner.cs` and `Evaluation.cs`.
- Count script: also compare `tests/Tactics.Ai.Tests` with `packages/ai/test`, using the same rules (exclude `aiReplay.test.ts`). Print each project's totals, and exit 1 if either differs.

- [ ] **Step 1: Scaffold** `packages/ai` (package.json `{"name":"@shackle/ai","dependencies":{"@shackle/rules":"*"}}`, tsconfigs copied from rules), and run `npm install` in `web/` so the workspace link exists.
- [ ] **Step 2: Port the tests first.** Port every `[Fact]` in `AgentTests.cs` to `agent.test.ts` and every `[Fact]` in `FacingPlannerTests.cs` to `facingPlanner.test.ts`. Use the same names inside `describe('AgentTests')` and `describe('FacingPlannerTests')`, the same assertions, and tolerance `toBeCloseTo(x, 6)` where C# uses precision 6. The four `Smoke_*` tests and `Decision_Under1Second` keep their names, but loop over `process.env.SLOW ? <C# count> : <a fifth of it, at least 4>` seeds, so the default `npm test` stays fast. Add `it('[web] throws when it has nothing to do')`: `new GreedyAgent(1n).decide(view, me)` during a turn that isn't `me`'s throws `Agent asked to act when it has nothing to do.`.
- [ ] **Step 3: Run** `npx vitest run packages/ai`. Expected: FAIL (modules missing).
- [ ] **Step 4: Port** `Odds.cs`, `Evaluation.cs`, `FacingPlanner.cs`, `OrderPlanner.cs`, `ActivationPlanner.cs`, `GreedyAgent.cs`, `MatchRunner.cs` and `IAgent.cs`, line by line. `withFigureAt` copies `figures` into a new Map, so the memo in Task 1 keys on the new map.
- [ ] **Step 5: Run** `npx vitest run packages/ai`, then `SLOW=1 npx vitest run packages/ai/test/agent.test.ts -t "Decision_Under1Second"`. Expected: PASS, with the slowest decision under 1000 ms.
- [ ] **Step 6: Run** `npm test` and `npm run typecheck`. Expected: PASS, and the count script prints `Tactics.Ai.Tests: 32/32` (use the actual C# count it finds; the two totals must be equal).
- [ ] **Step 7: Commit** `feat(web-ai): port the greedy computer opponent`.

### Task 3: Drafters

**Files:**
- Create: `web/packages/ai/src/armyDrafter.ts`, `turnDraftPicker.ts`, `test/drafter.test.ts`, `test/turnDraftPicker.test.ts`
- Modify: `web/packages/ai/src/index.ts`

**Interfaces:**
- Produces:
  - `chooseArmy(cards: ReadonlyMap<string, UnitCard>, budget: number, zoneSize: number, seed: bigint, style: DraftStyle = 'Copies'): readonly string[]`, with `SPEND_PERCENT = 85` and `TRIES = 400`.
  - `chooseDraftPick(s: DraftSession, seat: number, seed: bigint): string | null`.
- Ordinal string order (`StringComparer.Ordinal`) is `a < b ? -1 : a > b ? 1 : 0` on UTF-16 code units, never `localeCompare`.

- [ ] **Step 1: Port** every `[Fact]` and `[InlineData]` row of `DrafterTests.cs` and `TurnDraftPickerTests.cs`, same names, under `describe('DrafterTests')` and `describe('TurnDraftPickerTests')`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** both files. The weighted roll in `chooseDraftPick` sums `points * points` as a JS number, which is exact well below 2^53.
- [ ] **Step 4: Run** `npm test`. Expected: PASS, with the counts equal.
- [ ] **Step 5: Commit** `feat(web-ai): port the army drafter and turn-draft picker`.

### Task 4: AI replay parity

**Files:**
- Create: `web/packages/ai/test/aiReplay.test.ts`
- Modify: `web/packages/ai/PORT-NOTES.md` (parity results)

**Interfaces:**
- Consumes the replay JSON format and the decoders that `web/packages/rules/test/replay.test.ts` uses: the command decoder, the canonical comparison, and setup from the replay header. If those live inside the test file, move them to `web/packages/rules/test/helpers/replayFormat.ts` and import them from both tests. Don't duplicate them.

The recorder (`tools/Replays/Program.cs`) produced these. The test must use the same seeds:
- **Match armies:** for each slot whose `armyId` starts with `draft-`, `chooseArmy(cards, rules.armyPoints, board.startZones[slot.startZone].length, seed * 16n + BigInt(slot.id), rules.draftStyle)` must equal `armies[armyId]`.
- **Match commands:** create one `GreedyAgent(seed * 10n + BigInt(slot.id))` per slot. At each step, the acting player is: during `AssignOrders`, the first non-eliminated player in `s.players` order with no orders yet; otherwise `activePlayer`. `agent.decide(viewFor(s, p), p)` must canonically equal the step's recorded command. Then apply the recorded command and continue.
- **Drafts:** at the n-th step (0-based, counting passes), `chooseDraftPick(session, seat, seed * 100n + BigInt(n))` must equal the recorded `cardId` (`null` for a pass).

- [ ] **Step 1: Write** `aiReplay.test.ts` with `describe('[web] AI replay parity')`. Add one `it` per match file (`'<name>: same armies and commands'`) and one per draft file (`'<name>: same picks'`). On the first mismatch, fail with the step index, the recorded command and the TS command, so a divergence is easy to read.
- [ ] **Step 2: Run** `npx vitest run packages/ai/test/aiReplay.test.ts`. Expected: 54 passing. If a step diverges, debug it with superpowers:systematic-debugging (start with Review Focus 1–3). Fix the port, not the replay. If a divergence is truly unfixable (a floating-point difference you can show), record it in PORT-NOTES with the evidence, mark that file `it.fails` with a comment that points to the note, and have Task 5's balance check cover it by win rate. This is the spec's section 9 fallback.
- [ ] **Step 3: Write the results** in PORT-NOTES: matches and steps compared, drafts, and any exceptions.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `test(web-ai): recorded C# AI decisions replay identically in TypeScript`.

### Task 5: Node balance script

**Files:**
- Create: `web/scripts/balance.ts`
- Modify: `web/package.json` (`"balance": "node scripts/balance.ts"`; Node ≥22.18 strips types natively, and imports use workspace package names), `README.md` (one line in "Web version"), `web/packages/ai/PORT-NOTES.md`

**Interfaces:**
- Consumes: `chooseArmy`, `GreedyAgent`, `runMatch`, and from `@shackle/rules`: `createGame`, `loadBoard`, `loadCards`, `loadArmies`.
- CLI: `npm run balance -- --games N --seed S`. Defaults are 400 and 1. It rejects `--games 0` with `--games must be at least 1.` and exits 1. Its output is plain text and deterministic for a seed.

- [ ] **Step 1: Port `tools/Balance/Program.cs`** as a sequential loop (no `Parallel.For`), with the same seeds:
  - Drafted game `i` uses `seed * 1_000_000n + BigInt(i) + 1n`. Its armies use `gameSeed * 2n + BigInt(seat)`, and its zones alternate `(seat + i) % 2`.
  - Preset game `k` uses `seed * 1_000_000n + 500_000n + BigInt(k) + 1n`, with 100 games per side.

  Keep the same report headings and columns, and the same `Pct` formatting (`toFixed(1)` padded to 5, plus `%`).
- [ ] **Step 2: Run** `npm run balance -- --games 20 --seed 1` and `dotnet run --project ../tools/Balance -c Release -- --games 20 --seed 1`, if `dotnet` is available. Expected: identical output, which follows from Task 4's parity. If `dotnet` isn't available, compare with a C# report if one is committed, or record that it wasn't compared. Write the comparison in PORT-NOTES.
- [ ] **Step 3: Run** `npm run balance -- --games 0`. Expected: `--games must be at least 1.` on stderr, exit code 1.
- [ ] **Step 4: Commit** `feat(web-ai): Node balance script`.
