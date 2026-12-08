# Web Stage 3: The Table in the Browser — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser game at `http://localhost:5173` where Travis plays a full single-player match against the computer: match settings, draft, orders, initiative, turns, a 3D table, dice, cards, sounds and How to Play, from the title screen to Game over.

**Architecture:** `web/apps/client` is a Vite app. Preact draws the screens and overlays, and Three.js draws the table directly. The match screen talks only to a `RoomConnection` interface, defined in a small new `web/packages/protocol`. Offline, a `LocalRoom` implements it in the browser. It holds the real state, applies commands with `@shackle/rules`, runs computer seats through `@shackle/ai` in a Web Worker, and sends the human only `viewFor` plus the events. Stage 4's server will implement the same interface. Everything that decides something (selection, legal moves, playback timelines, dice orientation, layout) is pure TypeScript with Vitest tests. Three.js and Preact code only draws what those decide.

**Tech Stack:** Vite, Preact (`preact`, `@preact/preset-vite`), Three.js (`three`, `@types/three`), Vitest (jsdom only where a test needs a DOM). No physics engine: dice throws are scripted tweens that land on the face the rules chose.

**Spec:** `docs/superpowers/specs/2026-12-08-web-version-design.md`, section 10 stage 3, with sections 2 (the single-player goals), 5 (client, protocol), 7 (the tabletop feel) and 9 (the client verification).

## Global Constraints

- **Original content only.** Never use Heroscape's names, units, card text, stats, maps, art, logos or trade dress, even renamed or as placeholders. All names and text come from `data/*.json` and the project's own Godot UI text.
- **Rules logic stays out of the client.** It lives only in `@shackle/rules`. The client calls rules queries (`legalCommandsForTurn`, `reachable`, `preview`, `landingFacings`, `canAttack`, `attackModifiers`, `specialTargets`, …) and never re-implements them. Dice counts come only from the combat-dice query.
- **No hidden information.** The match screen sees only what `RoomConnection` gives it: `viewFor(state, me)` and the events. It never imports `LocalRoom`'s state. The AI decides only from `viewFor(state, seat)`.
- **No Hunyuan models.** Don't use `godot/assets/generated/*` in the web build. Linkward Guard uses the KayKit Knight with the round shield. Ruinmaw is a placeholder built in code from primitives: a large hunched beast on a two-hex base.
- **Assets.** Use only the CC0 and OFL files under `godot/assets/free`, `godot/assets/fonts` and `godot/assets/ui`. A script copies them into the client at dev and build time. Credits go in `web/apps/client/public/CREDITS.md`, copied from the root `CREDITS.md` without the Hunyuan entries.
- **One visual catalog, one pacing table.** All colors, model choices and materials live in `src/table/visualCatalog.ts`. Every playback duration lives in `src/playback/pacing.ts`, scaled by the game-speed setting. The values are copied from `godot/scripts/VisualCatalog.cs` and `Pacing.cs`.
- **Nothing assumes two players.** Offline, the Match settings screen offers 1 to 3 computer opponents, free-for-all, each in its own start zone. The default is 1.
- **Desktop browsers.** Current Chrome, Edge, Firefox and Safari, mouse and keyboard, with layouts checked at 1600×900 and 1280×720.
- **Packages.** `@shackle/rules` and `@shackle/ai` stay pure. Don't add browser code to them.
- **The C# reference is frozen.** Don't change `src/`, `tests/`, `tools/`, `data/` or anything under `godot/`. Godot files are only read and copied.
- **Commits.** Use the conventional style, for example `feat(web-client): …`, `feat(protocol): …`, `test(web-client): …` or `chore(web): …`. Never use an `(ai)` scope. **No Co-Authored-By trailer and no "Generated with Claude Code" line** (project rule).

## Review Focus

1. **Acting before playback catches up.** A human click while events are still animating would send a command against a board the player hasn't seen. Input is enabled only when the playback queue is empty and it is the human's activation or order phase, as in Godot `HumanTurnController.CanAct`. Test: `ignores input while playback is running` in Task 2.
2. **A refused command.** If the rules refuse a human command (for example a stale view), the player sees the rules' reason in the HUD. The selection resets, and nothing on the table changes. Test: `shows the refusal and keeps the board` in Task 2.
3. **Restart or leave while the computer is thinking.** A worker answer for an old game must be ignored. Each game has an id, and worker replies carry it, as Godot's game id does. Test: `drops a stale AI answer after restart` in Task 1.
4. **Window resize and small screens.** At 1280×720 the card rows, dice tray, HUD buttons and log must not overlap, and the canvas must resize with the window. This is checked in the Task 9 screenshots. The pure layout function in Task 6 has a test at both sizes.
5. **A game with no human figures left, or a human who is eliminated in a three- or four-player game.** Play goes on to Game over without asking the human for anything, and the Result screen shows the winner. Test: `keeps playing after the human is eliminated` in Task 1.

---

## File structure

```
web/
├─ package.json                  workspaces: packages/*, apps/*; scripts dev, build (client)
├─ packages/protocol/
│  ├─ package.json  tsconfig*.json
│  └─ src/index.ts               RoomConnection, ServerMessage, ClientMessage, PROTOCOL_VERSION
└─ apps/client/
   ├─ package.json  tsconfig*.json  vite.config.ts  index.html
   ├─ scripts/copy-assets.mjs    godot/assets/{free,fonts,ui} → public/assets (git-ignored), no generated/
   ├─ public/CREDITS.md
   └─ src/
      ├─ main.tsx  app.tsx       screens state machine (Title, MatchSetup, Draft, Match, Result) + overlays
      ├─ data.ts                 cards, armies, maps from ../../../data via ?raw imports
      ├─ settings.ts             volume, game speed; persisted in localStorage
      ├─ room/localRoom.ts       LocalRoom implements RoomConnection
      ├─ room/aiWorker.ts        Web Worker: { gameId, view, seat } → command; draft picks; army drafting
      ├─ room/aiRunner.ts        AiRunner interface + WorkerAiRunner + InlineAiRunner (tests, autoplay)
      ├─ match/matchModel.ts     the client's match store: view, queue, selection, input gating
      ├─ match/turnIntent.ts     selection → highlights + the command a click would send
      ├─ match/orders.ts         the human's order draft (I, II, III, Feint) → AssignOrders
      ├─ playback/pacing.ts      every duration (from Pacing.cs)
      ├─ playback/timeline.ts    events → timeline steps (pure)
      ├─ playback/player.ts      runs a timeline against the table and HUD
      ├─ audio/soundBank.ts      sound ids → files, random variant, volume
      ├─ table/visualCatalog.ts  colors, materials, model table (from VisualCatalog.cs, SceneModels.cs)
      ├─ table/hexMath.ts        hex ↔ world, column heights, picking ray → hex (pure)
      ├─ table/scene.ts          renderer, lights, wooden table, resize
      ├─ table/terrain.ts        stacked tile columns, tops, lava glow, features, shrines, coffers, zones
      ├─ table/camera.ts         orbit, pan, zoom, start behind own zone, eye-level key
      ├─ table/figures.ts        KayKit and primitive figures on colored bases with facing notch, animations
      ├─ table/highlights.ts     reachable hexes, path, landing facings, LOS line, active rings
      ├─ dice/dieMath.ts         face → orientation, throw paths (pure)
      ├─ dice/diceTray.ts        3D dice tray: attack/defense, omen, initiative d20s
      └─ ui/                     Preact: Title, MatchSettings, Draft, CardTable, CardView, OrderTray,
                                 Hud, Log, AttackPreview, InitiativePanel, Result, Pause, Settings, HowToPlay
```

## Interfaces shared by every task

```ts
// packages/protocol/src/index.ts
export const PROTOCOL_VERSION = 1;
export type ServerMessage =
  | { kind: 'match'; gameId: number; seat: PlayerId; view: GameState; events: readonly GameEvent[] }   // after every applied command, and once at start with events []
  | { kind: 'refused'; gameId: number; error: string }
  | { kind: 'draft'; gameId: number; seat: number; session: DraftSession | null }                     // turn draft state
  | { kind: 'thinking'; gameId: number; seat: PlayerId | null };                                    // a computer seat is deciding
export type ClientMessage =
  | { kind: 'command'; gameId: number; command: Command }
  | { kind: 'draftPick'; gameId: number; cardId: string | null }
  | { kind: 'playbackDone'; gameId: number };
export interface RoomConnection {
  send(m: ClientMessage): void;
  onMessage(handler: (m: ServerMessage) => void): () => void;   // returns unsubscribe
  close(): void;
}
```

- `LocalRoom`: `new LocalRoom(setup: LocalMatchSetup, ai: AiRunner)`, where `LocalMatchSetup = { board: Board; cards; humanArmy: readonly string[] | null; opponents: number; rules: MatchRules; seed: bigint; mapId: string }`. A `null` human army means autoplay: every seat is a computer. A computer seat acts only after the client has sent `playbackDone` for the latest message, and at least `AI_MIN_THINK` after it, as in the Godot pacing.
- `AiRunner`: `decide(gameId: number, view: GameState, seat: PlayerId): Promise<Command>`, `draftPick(gameId, session: DraftSession, seat: number, seed: bigint): Promise<string | null>`, `chooseArmy(cards, budget, zoneSize, seed, style): Promise<readonly string[]>`, `dispose()`. `WorkerAiRunner` keeps one `GreedyAgent` per (gameId, seat) inside the worker, seeded `seed * 10n + BigInt(seat)` as the recorder does.
- Structured clone carries `Map`, `Set` and `BigInt`, so `postMessage` needs no codec offline. Stage 4 adds the wire codec.

---

### Task 1: Workspace, protocol, LocalRoom and the AI worker

**Files:**
- Create: `web/packages/protocol/**`, `web/apps/client/{package.json,tsconfig*.json,vite.config.ts,index.html}`, `src/main.tsx` (a placeholder "Shackle" page), `src/data.ts`, `src/room/*`, `scripts/copy-assets.mjs`, `public/CREDITS.md`, `test/localRoom.test.ts`
- Modify: `web/package.json` (add `apps/*` workspaces; scripts `"dev": "npm run dev -w @shackle/client"` and `"build": "npm run build -w @shackle/client"`), `web/vitest.config.ts` (projects `packages/*`, `apps/*`), `web/.gitignore` (`apps/client/public/assets/`), `README.md` ("Play on localhost": `cd web`, `npm install`, `npm run dev`, then open http://localhost:5173)

**Interfaces:** produces everything in "Interfaces shared by every task".

- [ ] **Step 1: Write the failing tests** in `test/localRoom.test.ts`, using `InlineAiRunner`:
  - `it('plays an all-computer match to Game over')`: autoplay setup, seed `1n`, ridge, 1 opponent. Auto-ack each message with `playbackDone`. Expect the last `match` message's `view.phase` to be `'GameOver'`.
  - `it('sends the human only their own view')`: for every `match` message, `view` deep-equals `viewFor(<room's internal state>, humanSeat)`. Expose a test-only accessor `room.debugState()`.
  - `it('refuses an illegal command with the rules reason')`: send an `AttackFigure` out of turn. Expect a `refused` message with the error that `apply` returns, and no `match` message.
  - `it('drops a stale AI answer after restart')`: give the room a runner whose promise resolves after `room.restart(newSeed)`. The old answer must not be applied, so the state after restart is unchanged.
  - `it('keeps playing after the human is eliminated')`: three seats, with a human army the test destroys by applying the computer's moves. Simplest is a scripted runner, or a state the test builds with the rules test helpers. Expect the game to reach `GameOver` with no message asking the human to act.
- [ ] **Step 2: Run** `npx vitest run apps/client`. Expected: FAIL.
- [ ] **Step 3: Implement** the protocol package, `LocalRoom`, the `InlineAiRunner` (calls `@shackle/ai` directly) and `WorkerAiRunner` + `aiWorker.ts` (`new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' })`). Also the Vite config (`server.fs.allow: ['..', '../../..']` for `data/`; `@preact/preset-vite`), `copy-assets.mjs` (run by `predev` and `prebuild`; it copies `godot/assets/free`, `fonts` and `ui`, skips `*.import`, and never copies `generated/`), and `data.ts`, which loads `cards.json`, `armies.json` and both maps through `loadCards`, `loadArmies` and `loadBoard`. Seeds come from `crypto.getRandomValues` (two `Uint32`s into a `bigint`); the rules stay deterministic.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, and `npm run build`. Expected: tests PASS, and the build emits `apps/client/dist` with a separate worker chunk.
- [ ] **Step 5: Commit** `feat(web-client): local room, AI worker and the client workspace`.

### Task 2: The client match model and turn intent

**Files:**
- Create: `src/match/matchModel.ts`, `turnIntent.ts`, `orders.ts`, `test/matchModel.test.ts`, `test/turnIntent.test.ts`, `test/orders.test.ts`

**Interfaces:**
- `class MatchModel { constructor(room: RoomConnection); view; seat; queue: readonly Batch[]; canAct(): boolean; select(figureId); hover(hex); click(hex | figureId); assignOrders(draft); endActivation(); playbackFinished(); subscribe(fn) }`, where `Batch = { events, viewAfter }`. The table shows the view *before* the head batch until that batch's playback finishes.
- `turnIntent(view: GameState, me: PlayerId, selection: Selection, hovered: Hex | null): Intent`. `Intent` holds `{ highlights: { reachable: Hex[]; path: Hex[]; facings: number[]; targets: number[]; los: [Hex, Hex] | null }, click: Command | null, odds: AttackPreview | null }`. It covers moving (with a landing-facing choice when `landingFacings` gives more than one), leap, turning in place, attacking, special attacks and powers (target hexes from `specialTargets`), carrying (eligible riders and set-down hexes), and ending the activation. Every candidate command must be in `legalCommandsForTurn(view)`, or validated by `apply(view, c).ok`.
- `AttackPreview = { attackDice, defenseDice, expectedWounds, killChance, modifiers: readonly { name: string; dice: number }[] }`. Odds come from `@shackle/ai`'s `oddsAgainst`, and dice counts from the rules combat-dice query.
- `OrderDraft`: place I, II, III and the Feint on your own living units, as in Godot `OrderDraft.cs`. A unit may take more than one marker. `toCommand(): AssignOrders | null` returns null until all four are placed.

- [ ] **Step 1: Write failing tests.** Port the behaviours from `godot/scripts/HumanTurnController.cs`, `MovePreviewController.cs`, `AttackPreviewController.cs` and `OrderDraft.cs`. At least these:
  - `ignores input while playback is running`
  - `shows the refusal and keeps the board`
  - `highlights only reachable hexes for the selected figure`
  - `offers a facing choice when the landing allows several`
  - `targets only figures the rules let it attack`
  - `odds match the combat-dice query`
  - `end activation is always available on your activation`
  - `order draft needs I, II, III and a Feint before it sends`
  - `a click on an enemy during orders does nothing`

  Build states with the rules test helpers (`../../../packages/rules/test/helpers/*`).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-client): match model, turn intent and order draft`.

### Task 3: The table and terrain

**Files:**
- Create: `src/table/{visualCatalog,hexMath,scene,terrain,camera}.ts`, `test/hexMath.test.ts`, `test/camera.test.ts`, and a dev page `src/dev/boardPreview.tsx`, routed at `/?dev=board&map=ridge`

**Interfaces:**
- `hexToWorld(h: Hex): { x: number; z: number }` (pointy- or flat-top as Godot `BoardView.cs` lays it out), `LEVEL_HEIGHT`, `columnLayers(height: number): number[]` (the y of each layer seam), `worldToHex(x, z): Hex`, `pickHex(board, ray): Hex | null` (the highest column the ray hits first).
- `buildTerrain(board: Board, catalog): THREE.Group`
- `class CameraRig { startBehindZone(board, zoneIndex); orbit(dx); tilt(dy); pan(dx, dy); zoom(d); eyeLevel(figureWorld, facing, on: boolean) }`, with limits copied from `CameraRig.cs`. Holding **E** drops the camera to the selected figure's eye level, looking along its facing. Releasing E restores the previous pose.

**Look** (spec section 7): a wooden table under warm light. Each hex column shows one visible layer per height level, with a slight bevel and a darker seam, so you can count height by eye. Tops use the Poly Haven textures, as Godot does, and lava pulses (`LAVA_PULSE_PERIOD`, glow between `LAVA_GLOW_MIN` and `LAVA_GLOW_MAX`). Trees, boulders and peaks are the Kenney models, recolored by material name as in `SceneModels.BuildFeature`, picked and turned by a hex hash. Shrine runes glow in `ShrineColor`. Coffers are small chests. Start zones are tinted in the seat color during setup.

- [ ] **Step 1: Write failing tests:**
  - `hexToWorld/worldToHex round-trip every hex of ridge and emberfrost`
  - `columnLayers(3) has three seams`
  - `pickHex returns the taller column when two are in line`
  - `the camera starts behind the given zone, looking at the board centre`
  - `zoom and tilt stay within the CameraRig limits`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them, and draw both maps on the dev page.
- [ ] **Step 4: Run** `npm test`. Then run `npm run dev` and look at `/?dev=board&map=ridge` and `&map=emberfrost` in a browser. Expected: tests PASS. The board shows stacked layers, textures, features and lava glow. Save screenshots to the report.
- [ ] **Step 5: Commit** `feat(web-client): 3D table, stacked terrain and camera`.

### Task 4: Figures

**Files:**
- Create: `src/table/figures.ts`, `src/table/highlights.ts`, `test/figures.test.ts`
- Modify: `src/table/visualCatalog.ts` (the model table), `src/dev/boardPreview.tsx` (`&figures=1` stands every card's figures on the board)

**Interfaces:**
- `modelFor(cardId: string, kind: UnitKind): ModelSpec`, a pure function. It covers the six KayKit mappings from `SceneModels.cs`, plus `linkward_guard` → `Knight.glb`, `sword_1handed`, `shield_round`, plus `ruinmaw` → `{ primitive: 'ruinmaw' }`. Every other card gets the generic primitive hero or squad figure, as in `FigureModels.cs`.
- `class FigureView { constructor(figure, card, ownerColor); setPose(hex, tail, facing, heightY); play(anim: 'idle' | 'walk' | 'hit' | 'death'); flash(color); setActive(on); dispose() }`. Its base is a round disc in the owner's color, with a darker rim and a facing notch toward the front. A large figure gets a two-hex oval base. Squads show several figures of one kind.
- `class Highlights { show(intent.highlights); clear() }`: reachable hex tops, the path, landing-facing arrows, a line-of-sight line (green when clear, red when blocked), and a pulsing ring under the active unit (`ACTIVE_RING_PULSE`).

- [ ] **Step 1: Write failing tests:**
  - `every card in cards.json has a model and none is a generated file`
  - `linkward_guard uses the Knight with a round shield`
  - `ruinmaw is the primitive placeholder`
  - `the facing notch points along the figure's facing for all six facings`: test the pure notch-angle function.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. Load GLTF with `GLTFLoader`, sharing one cache. KayKit animation clips come from the two rig files, as in Godot (`Idle_A`, `Walking_A`, `Hit_A`, `Death_A`). Apply the weathered-paint material tweak.
- [ ] **Step 4: Run** `npm test`, then look at `/?dev=board&map=ridge&figures=1`. Expected: PASS. Figures stand on colored bases with visible notches. Save screenshots to the report.
- [ ] **Step 5: Commit** `feat(web-client): figures on colored bases`.

### Task 5: Dice

**Files:**
- Create: `src/dice/dieMath.ts`, `src/dice/diceTray.ts`, `test/dieMath.test.ts`, and a dev page `/?dev=dice`

**Interfaces:**
- `faceUpRotation(kind: 'combat' | 'd20', face: DieFace | number): THREE.Quaternion`-compatible `{x,y,z,w}`. The combat die's faces follow the rules `DieFace` sides, and the d20 shows 1 to 20.
- `throwPath(from, restAt, seedIndex): Keyframe[]`: a scripted throw (arc, two bounces, settle) ending at `faceUpRotation`. It is deterministic per index, so screenshots repeat.
- `class DiceTray { rollCombat(attack: DieFace[], defense: DieFace[], counts: (f) => boolean, waitForDefenseClick: boolean): Promise<void>; rollOmen(value: number, needed: number): Promise<void>; rollInitiative(rolls: { player; value; color }[]): Promise<void>; abort() }`. It ports `DiceTray.cs`, `DiceStage.cs`, `Die3D.cs` and `InitiativePanel.cs`. Attack dice are thrown from the left into the back row, and defense dice from the right into the front row. When a human defends, the dice shake until a click or **Roll defense**. Dice that don't count grey out. Initiative is one d20 per player in their color, thrown on **Roll for initiative**, then the turn order and **Begin**. Sounds use `die-throw-*`.

- [ ] **Step 1: Write failing tests:**
  - `faceUpRotation puts each combat face on top`: rotate the die's face normals and check that the chosen face's normal is +Y within 1e-6.
  - `faceUpRotation puts each d20 number on top`
  - `throwPath ends exactly at the face-up rotation`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. Faces are drawn with canvas textures. The combat die's symbols are this project's own, from Godot `Die3D.cs`.
- [ ] **Step 4: Run** `npm test`, then look at `/?dev=dice`. Expected: PASS. The dice land on the chosen faces. Save a screenshot to the report.
- [ ] **Step 5: Commit** `feat(web-client): 3D dice tray and initiative dice`.

### Task 6: Cards, orders and the HUD

**Files:**
- Create: `src/ui/{CardView,CardTable,OrderTray,Hud,Log,AttackPreview,InitiativePanel}.tsx`, `src/ui/layout.ts`, `src/ui/theme.css` (fonts Cinzel and EB Garamond, panel art from `assets/ui`), `test/layout.test.ts`, `test/cardView.test.tsx` (jsdom)

**Interfaces:**
- `tableLayout(width: number, height: number, seats: number): Layout` is a pure function. It returns the rectangles for your card row (bottom), the other players' card columns (smaller, down the right side), the dice tray, the HUD bar, the log, and the large-card spot.
- `CardView` props: `{ card: UnitCard; size: 'small' | 'large'; life; wounds; figures: [living, total]; markers: MarkerToken[]; active; fallen; dimmed?: string; onDropOrder?(slot) }`. It shows the card's name, type line, stats, abilities and points, from `CardView.cs`. Hovering a small card for `CARD_PREVIEW_DELAY` shows the large card, and clicking pins it.
- `OrderTray`: the I, II, III and Feint (×) coins, which you drag onto your cards, as Godot `OrderTray.cs` does. It feeds `OrderDraft`. **Confirm orders** sends it. Markers stay face down on cards until the rules reveal them. Allies' markers show with the ally's name.
- `Hud`: the round and phase line, the turn banner (`BANNER`), whose turn it is with the player color, the buttons (**End activation**, **Undo selection**/Esc), the refusal message, and the "Computer is thinking…" line from the `thinking` message.

- [ ] **Step 1: Write failing tests:**
  - `layout at 1600×900 and 1280×720 has no overlapping rectangles` (2, 3 and 4 seats)
  - `CardView shows name, stats and abilities from the card data`
  - `a dropped coin reaches the order draft`
  - `hidden markers show their back, not their number`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-client): card table, order markers and HUD`.

### Task 7: Event playback and sound

**Files:**
- Create: `src/playback/{pacing,timeline,player}.ts`, `src/audio/soundBank.ts`, `test/timeline.test.ts`, `test/soundBank.test.ts`

**Interfaces:**
- `PACING` values are copied verbatim from `Pacing.cs`. Each scaled value is a function of `settings.gameSpeed`, with a floor of `MIN_SECONDS = 0.01`.
- `timeline(events: readonly GameEvent[], before: GameState, me: PlayerId): Step[]` is pure. Each `Step` is `{ kind, figureId?, path?, durationSec, sound?, log?: string, dice?: … }`, one or more per event, following the `switch` in `EventPlayer.cs`:
  - a hop per hex (`HOP_PER_HEX`, arcing higher by the height difference), and gliding for flyers at `FLIGHT_CLEARANCE`;
  - a turn;
  - a lunge, or a projectile for ranged attacks;
  - dice steps for `AttackResolved`, `SpecialAttackResolved`, `OmenRolled` and `InitiativeRolled`;
  - a floating `-N` or `Blocked`;
  - a wound flash, a burn flash, a fall, a pull, a topple and sink;
  - swap, blink, carry, raise, heal, mend, shrine and coffer steps;
  - banners for `TurnStarted`, `TurnSkipped`, `RoundEnded`, `PlayerEliminated` and `GameEnded`.

  Log text follows the Godot log lines.
- `class Player { run(steps, table, hud, dice): Promise<void>; skip() }`. When it finishes, `MatchModel.playbackFinished()` is called, which sends `playbackDone`.
- `soundBank.play(id: 'place' | 'dice' | 'knock' | 'click' | 'hit' | 'wood', volume?)`. It picks a random variant of the files `SoundBank.cs` uses (Kenney OGG files) and respects the volume setting. Audio unlocks on the first user gesture.

- [ ] **Step 1: Write failing tests:**
  - `a move of three hexes makes three hops`
  - `an attack makes lunge, dice, result and wound steps in order`
  - `a destroyed figure topples after its wound`
  - `every event type in events.ts produces at least one step`: a table over every `type`.
  - `durations halve at game speed 2`
  - `every sound id maps to files that exist in godot/assets/free/kenney/audio`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-client): event playback and table sounds`.

### Task 8: Screens and the match screen

**Files:**
- Create: `src/app.tsx`, `src/ui/{Title,MatchSettings,Draft,MatchScreen,Result,PauseMenu,SettingsPanel,HowToPlay}.tsx`, `src/settings.ts`, `test/app.test.tsx` (jsdom, with Three.js stubbed at the `MatchScreen` boundary)
- Modify: `src/main.tsx`

**Behaviour** (from `AppFlow.cs`, `MatchSettingsPanel.cs`, `DraftPanel.cs`, `HowToPlayPanel.cs` and `SettingsPanel.cs`):
- **Title:** Play against the computer, How to play, Settings. Online and Map builder appear greyed with "coming soon". The board slowly orbits behind the title (`TITLE_ORBIT_DEGREES_PER_SECOND`).
- **Match settings:** rounds and army points as steppers clamped to the `MatchRules` ranges, the three draft styles each with its one-line meaning, and 1 to 3 computer opponents. Continue and Back.
- **Draft:**
  - **Copies and One per army:** a search and filter bar using `cardSearch`, one scrolling row of cards, and your army along the bottom with a ✕ on each card. It shows the totals, the reason the army isn't legal yet from the rules `draft` checks, the presets, Clear, and Start, which is enabled only for a legal army. A map dropdown offers Chainridge and Emberfrost. Computer seats draft with `chooseArmy` and never see your draft.
  - **One per match:** the turn draft against the computer, with Begin draft, whose pick it is, cards taken by others greyed with their name, Done drafting (confirmed if points are left), and the computer picking after `DRAFT_PICK` seconds.
- **Match:** the canvas, table, figures, card table, HUD, dice and log, wired to `MatchModel`, with input as in `HumanTurnController.cs`:
  - left-click selects or acts, and right-drag orbits;
  - the middle button or the arrow keys pan, and the wheel zooms;
  - Esc backs out one step (preview, then pin, then the pause menu);
  - E gives the eye-level view.

  Hovering a target shows the line of sight and the attack preview.
- **Result:** the winner or a draw, then Rematch (same armies, new seed) and Main menu.
- **Pause:** Resume, Restart match (confirm), Settings, How to play, Main menu (confirm). Pausing stops playback and computer moves.
- **Settings:** master volume and game speed (0.5×, 1×, 2×, 4×), saved in `localStorage`.
- **How to play:** the text from `HowToPlayPanel.cs`, kept verbatim except where it names Godot controls. Those change to the web controls.

- [ ] **Step 1: Write failing tests:**
  - `title → match settings → draft → match with a preset army`
  - `Start is disabled until the army is legal, and shows the reason`
  - `Esc on the draft screen goes back to match settings`
  - `pause stops the room from running computer moves`: with an `InlineAiRunner` and a spy.
  - `rematch starts a new game id with the same armies`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `npm test`, then play a few turns in the browser with `npm run dev`. Expected: tests PASS. A human can assign orders, roll initiative, move, attack and end activations. Save screenshots to the report.
- [ ] **Step 5: Commit** `feat(web-client): screens, draft and the playable match`.

### Task 9: Autoplay and the full-match check

**Files:**
- Create: `src/dev/autoplay.ts` (`/?autoplay=1&speed=8&seed=N&map=ridge&opponents=1`), `test/autoplay.test.ts`
- Modify: `README.md` (controls, `?autoplay`), `web/apps/client/README.md` (dev pages and query options)

**Behaviour:** `?autoplay=1` starts a match with every seat a computer (`humanArmy: null`), at the given speed. It plays every event through the real playback, table and dice, and shows the Result screen at Game over. It sets `document.body.dataset.phase` to the current phase and `data-done="1"` at Game over, so a browser check can wait on it.

- [ ] **Step 1: Write the failing test** `autoplay.test.ts` (jsdom, table stubbed): `it('autoplay reaches Game over and shows the Result screen')`, seed `7n`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Browser check.** Run `npm run dev`. Open `/?autoplay=1&speed=8&seed=7` at 1600×900, wait for `data-done="1"`, and take screenshots at the start, mid-match (dice up) and the Result. Repeat at 1280×720. Then play one human match from the title screen to at least round 2. Attach the screenshots to the report and describe anything that looks wrong.
- [ ] **Step 5: Run** `npm test`, `npm run typecheck` and `npm run build`. Expected: all PASS.
- [ ] **Step 6: Commit** `feat(web-client): autoplay and full-match check`.
