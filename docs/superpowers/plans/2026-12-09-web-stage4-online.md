# Web Stage 4: Online Rooms — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Friends play together by link. The host creates a room and copies `https://<site>/r/<code>`. Others open it, type a name and sit down in the lobby. Everyone sets up the match and plays it on a server that holds the real game. Seats can be computers, and players can drop out and rejoin. Rematch and back to the lobby work, and so does the turn draft.

**Architecture:**
- **`@shackle/lobby`** is a new pure package. It is a line-by-line port of `src/Tactics.Net/Lobby.cs` with its tests.
- **`@shackle/protocol`** grows a wire codec (JSON that carries `Map`, `Set` and `bigint`) and the online messages.
- **`apps/server`** is one Node process. It serves the built client and the `/r/<code>` links, and talks to browsers over WebSockets at `/ws`. It holds rooms in memory: each room has one `Lobby`, and during a match one server-held `GameState`. It runs computer seats with `@shackle/ai` and sends each seat only `viewFor(state, seat)` plus the events.
- **The client** adds a `RemoteRoom` that implements the existing `RoomConnection`, so `MatchModel` and the match screen are unchanged. It also gets an `OnlineClient` for the room and lobby, and Lobby and Join screens.

**Tech Stack:** Node ≥22, `ws` (WebSockets), Node's `http` (no web framework), and `tsx` to run the server in dev. Existing: Vite, Preact, Three.js, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-web-version-design.md`. This plan covers section 10 stage 4. It also draws on:
- §2: play by link, secrets stay secret, online play for 2 to 8 seats;
- §5: the server and protocol;
- §6: player views;
- §8: online play, all of it except Hosting;
- §9: the Online check.

Deploying is Stage 5.

## Global Constraints

- **Secrets stay secret.** A browser receives only these:
  - `viewFor(state, itsSeat)`;
  - the rules' events, which are public by construction: they only reveal what the rules reveal;
  - `Lobby` views from `lobby.viewFor(seat)`;
  - `DraftSession`s with `seed` replaced by `0n`.

  No message carries the RNG, another team's orders or Feint, an unopened coffer's face, a seed, another browser's seat token, or the host's pending-request tokens. "A browser that is told hidden information it then merely declines to show" is an anti-goal.
- **The server is the authority.** Every command and lobby change is checked on the server with `@shackle/rules` or `@shackle/lobby`. A refusal goes only to the sender, with the rules' or lobby's reason.
- **Rules logic stays in the packages.** The server and client call `@shackle/rules`, `@shackle/lobby` and `@shackle/ai`, and never re-implement them. `@shackle/lobby` and `@shackle/protocol` stay pure: no Node or browser APIs.
- **Room codes:** 6 characters from the 31-character alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O, 1/I/L). Links are `/r/<CODE>`. Codes are matched case-insensitively.
- **Code guessing:** each connection gets at most 5 failed `joinRoom` lookups per 60 seconds. The next one closes the connection with "Too many wrong room codes."
- **Rooms end:** a room is deleted when its last human leaves, or after 30 minutes with nobody connected (`ROOM_IDLE_MS = 30 * 60_000`).
- **Pace:** before a computer seat acts, the server waits until every connected human has sent `playbackDone` for every `match` message it was sent. It waits at most `CATCH_UP_MAX_MS = 15_000`, and at least `AI_MIN_THINK_MS` after the last message, the value `LocalRoom` uses. Seats that are away aren't waited for.
- **Limits:**
  - Messages over 256 KiB are refused and close the connection.
  - Names are 1–20 characters after trimming.
  - At most 8 seats (`MAX_PLAYERS`).
- **Protocol version:** `PROTOCOL_VERSION = 2`. A `hello` with another version is refused with "This page is out of date: reload it."
- **Same seeds as offline:**
  - Agents are seeded `seed * 10n + BigInt(seat)`.
  - Turn-draft pick n uses `seed * 100n + BigInt(n)`.
  - The match seed and the draft seed are separate 64-bit randoms from `crypto.getRandomValues`.
- **Original content only.** Never use Heroscape's names, units, text, maps or look.
- **The C# reference is frozen.** Don't change `src/`, `tests/`, `tools/`, `data/` or `godot/`.
- **Commits** use conventional style: `feat(web-server): …`, `feat(lobby): …`, `feat(protocol): …`, `feat(web-client): …`, `test(…)`, `chore(web): …`. Never use an `(ai)` scope. **No Co-Authored-By trailer and no "Generated with Claude Code" line.**

## Review Focus

1. **Secrets leaking in some message.** The risk is a field added later, a `DraftSession` seed, or a teammate check that's wrong. Test: Task 10, `no message to a player ever carries another team's hidden orders, Feint, coffer faces, a seed or the RNG`. It scans every message each headless client received.
2. **A connection that drops mid-match and comes back.**
   - The computer plays the seat meanwhile.
   - On rejoin the browser gets a fresh snapshot, not a replay, and plays on.
   - A rejoin during the computer's activation of that seat waits for the activation to end.

   Test: Task 7, `rejoin with the seat token takes the seat back after the current activation`.
3. **Two humans act at once.**
   - Simultaneous `AssignOrders`.
   - A command that arrives after the game moved on (a stale view): it is refused to that sender only, and nothing else changes.

   Test: Task 5, `simultaneous orders from two seats are both applied` and `a stale command is refused only to its sender`.
4. **Messages from an old game.** After a rematch or back to the lobby, a command, pick or `playbackDone` carrying the old `gameId` is ignored, and an old computer decision is dropped. Test: Task 5, `messages for an old game id are ignored after a rematch`.
5. **Hostile or broken input.** The server must not crash or change state on:
   - invalid JSON, an unknown `kind`, or a missing field;
   - a command for another seat;
   - a lobby action from a non-host;
   - an oversized message;
   - code guessing.

   Test: Task 3, `malformed messages are refused without closing the room`, and Task 3, `the sixth wrong code in a minute closes the connection`.

---

## File structure

```
web/
├─ packages/lobby/                       @shackle/lobby (pure; depends on @shackle/rules)
│  ├─ src/lobby.ts  src/index.ts         port of Lobby.cs: Seat, SeatKind, Lobby, LobbyView
│  └─ test/lobby.test.ts                 port of LobbyTests.cs (31 cases)
├─ packages/protocol/src/
│  ├─ index.ts                           + re-exports; PROTOCOL_VERSION = 2
│  ├─ wire.ts                            encode/decode: JSON with Map, Set, bigint
│  ├─ online.ts                          online message types, LobbyAction
│  └─ roomCode.ts                        ROOM_CODE_ALPHABET, isRoomCode, normalizeRoomCode
├─ apps/server/                          @shackle/server
│  ├─ src/main.ts                        reads PORT, STATIC_DIR; starts createServer
│  ├─ src/server.ts                      http (static + /r/* fallback) + ws upgrade at /ws
│  ├─ src/connection.ts                  one browser: hello, limits, rate limit, dispatch
│  ├─ src/rooms.ts                       RoomRegistry: codes, create, find, idle sweep
│  ├─ src/room.ts                        Room: members, host, lobby actions, kicks, links, requests
│  ├─ src/matchHost.ts                   the server-held match: commands, views, computer seats, pacing
│  ├─ src/turnDraft.ts                   the lobby's turn draft with computer picks
│  ├─ src/serverAi.ts                    AiRunner-like: GreedyAgent per (gameId, seat), drafters
│  ├─ src/data.ts                        cards, armies, maps read from ../../data with the rules' loaders
│  └─ test/*.test.ts                     real http + ws on port 0, `ws` clients
├─ apps/client/src/
│  ├─ online/onlineClient.ts             one WebSocket: hello, room/lobby state, reconnect, token storage
│  ├─ online/remoteRoom.ts               RemoteRoom implements RoomConnection over OnlineClient
│  ├─ ui/OnlinePanel.tsx                 name, Create room / Join by code
│  ├─ ui/Lobby.tsx                       seats, teams, map, rules, armies, ready, start, link, kick, requests
│  └─ app.tsx                            + online flow; /r/<code> route
└─ scripts/count-ported-tests.mjs        + Tactics.Net.Tests (LobbyTests only)
```

## Interfaces shared by every task

```ts
// packages/protocol/src/wire.ts
export function encode(value: unknown): string;   // JSON; Map → {"$map":[[k,v],…]}, Set → {"$set":[…]}, bigint → {"$big":"123"}
export function decode<T = unknown>(text: string): T;  // inverse; throws WireError on malformed input

// packages/protocol/src/roomCode.ts
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export function isRoomCode(s: string): boolean;          // after normalizeRoomCode
export function normalizeRoomCode(s: string): string;    // trim, upper-case

// packages/protocol/src/online.ts
export type SeatRequest = { readonly id: number; readonly name: string; readonly seat: number };
export type RoomInfo = {
  readonly code: string;
  readonly hostSeat: number;
  readonly yourSeat: number | null;                       // null: joined but not seated (asking for a seat back)
  readonly lobby: LobbyView;                              // lobby.viewFor(yourSeat ?? -1)
  readonly inMatch: boolean;
  readonly gameId: number | null;
  readonly away: readonly number[];                       // match seats the computer is playing for a dropped player
  readonly requests: readonly SeatRequest[];              // only filled for the host
};
export type LobbyAction =
  | { kind: 'takeSeat'; seat: number } | { kind: 'setKind'; seat: number; seatKind: 'Open' | 'Computer' | 'Closed' }
  | { kind: 'setTeam'; seat: number; team: number } | { kind: 'setMap'; mapId: string }
  | { kind: 'setRules'; rules: MatchRules } | { kind: 'setArmiesShown'; shown: boolean }
  | { kind: 'setArmy'; cardIds: readonly string[] } | { kind: 'setReady'; ready: boolean }
  | { kind: 'startTurnDraft' } | { kind: 'kick'; seat: number } | { kind: 'newLink' }
  | { kind: 'answerRequest'; requestId: number; approve: boolean } | { kind: 'startMatch' };
export type OnlineClientMessage =
  | { kind: 'hello'; protocol: number; name: string; token: string }   // token: the browser's own random id (see Task 3)
  | { kind: 'createRoom'; mapId: string } | { kind: 'joinRoom'; code: string } | { kind: 'leaveRoom' }
  | { kind: 'lobby'; action: LobbyAction } | { kind: 'requestSeat'; seat: number }
  | { kind: 'rematch' } | { kind: 'backToLobby' }
  | ClientMessage;                                                     // command, draftPick, playbackDone (unchanged)
export type OnlineServerMessage =
  | { kind: 'welcome' } | { kind: 'goodbye'; reason: string }          // goodbye: the server closes after it
  | { kind: 'room'; room: RoomInfo } | { kind: 'lobbyRefused'; reason: string }
  | { kind: 'notice'; text: string }
  | { kind: 'matchStart'; gameId: number; mapId: string; seats: readonly MatchSeat[]; yourSeat: number | null }
  | ServerMessage;                                                     // match, refused, error, draft, thinking (unchanged)
export type MatchSeat = { readonly seat: number; readonly name: string; readonly team: number; readonly computer: boolean };
```

- **Seat numbers.** Lobby seat indexes are 0–7. Match seats (`PlayerId`) are start zones, in lobby seat order with closed seats skipped, as in `Lobby.zoneOf`. `MatchSeat.seat` is the match seat.
- **Tokens.** The browser keeps a random 128-bit hex `token` in `localStorage` (`shackle.token`) and its name in `shackle.name`. The server identifies a returning player by `(room, token)`. A token is never sent to any other browser.
- **Host.** The host is the lowest-indexed lobby seat held by a connected human. When the host leaves or drops out, the host becomes the next such seat. The host's seat isn't fixed to 0 online, and `Lobby.setKind` refusing seat 0 becomes refusing the host's seat (Task 4).

---

### Task 1: The lobby package

**Files:**
- Create: `web/packages/lobby/` with the same package and tsconfig files as `packages/ai`, plus `src/lobby.ts`, `src/index.ts` and `test/lobby.test.ts`
- Modify: `web/tsconfig.json` (references), `web/vitest.config.ts` if projects are listed by name, `web/scripts/count-ported-tests.mjs`

**Interfaces:**
- **Consumes:** `@shackle/rules`: `MatchRules`, `DraftSession`, `startDraft`, `draftPick`/`draftPass` (as named in `draftSession.ts`), `whyCannotStartDraft`, `validateDraft`, `loadBoard`, `UnitCard`, `MAX_PLAYERS`.
- **Produces:**
  - `type SeatKind = 'Open' | 'Human' | 'Computer' | 'Closed'`
  - `type Seat = { index; kind; name: string | null; peer: number | null; team; army: readonly string[]; ready; away }`
  - `type Lobby = { mapId; mapName; boardJson; zoneSizes: readonly number[]; armiesShown; seats: readonly Seat[]; rules: MatchRules; turnDraft: DraftSession | null }`. It is plain readonly data, so it survives the wire codec unchanged.
  - Each Lobby.cs method becomes a function with the same camelCase name that takes the lobby first. Changes return `[Lobby, string | null]`. The functions are `create(hostName, mapId, mapName, boardJson)`, `seatOf(l, peer)`, `zoneOf(l, seat)`, `join`, `leave`, `takeSeat`, `setMap`, `setArmiesShown`, `setKind`, `setTeam`, `setRules`, `startTurnDraft(l, cards, seed)`, `turnDraftPick`, `turnDraftPass`, `cancelTurnDraft`, `setArmy`, `setReady`, `whyNotStart(l, cards?)`, `viewFor(l, seat)` and `replace(l, seat)`.
  - Callers import the package as a namespace: `import * as lobby from '@shackle/lobby'`, then call `lobby.join(l, name, peer)`.
  - `type LobbyView = { readonly lobby: Lobby }`

- [ ] **Step 1:** Port `tests/Tactics.Net.Tests/LobbyTests.cs` to `test/lobby.test.ts`. Keep one `it` per `[Fact]` and one row per `[InlineData]`, with names kept recognisable and the same assertions and messages. `LobbyMessages_RoundTrip`, `Lobby_RoundTripsRules` and `Lobby_RoundTripsTurnDraft` round-trip through `encode`/`decode` from `@shackle/protocol`. If Task 2 isn't done yet, keep them `it.todo` and finish them in Task 2.
- [ ] **Step 2:** Run `npx vitest run packages/lobby`. Expected: FAIL (module missing).
- [ ] **Step 3:** Port `src/Tactics.Net/Lobby.cs` to `src/lobby.ts`. Keep every message text verbatim. Card-list order for drafted armies is `cards` key order.
- [ ] **Step 4:** In `count-ported-tests.mjs`, add a `Tactics.Net.Tests` project mapped to `packages/lobby/test`. Mark `HashTests`, `WireTests` and `SessionTests` as not applicable: add a `notApplicable` map, printed as "not ported: <reason>" and left out of both totals. The reasons are:
  - `HashTests` and `WireTests`: "lockstep wire replaced by the server-held design (spec §5)".
  - `SessionTests`: "the host/client lockstep session is replaced by apps/server; the cases that still apply are ported as named server tests in Tasks 3–7".
- [ ] **Step 5:** Run `npm test`. Expected: all pass, and the counter prints `Tactics.Net.Tests: 31/31` (or the true C# count of LobbyTests).
- [ ] **Step 6:** Commit `feat(lobby): port the online lobby with its tests`.

### Task 2: Wire codec, room codes and the online messages

**Files:**
- Create: `packages/protocol/src/{wire.ts,roomCode.ts,online.ts}`, `packages/protocol/test/{wire.test.ts,roomCode.test.ts}`
- Modify: `packages/protocol/src/index.ts` (re-export; `PROTOCOL_VERSION = 2`), `packages/protocol/package.json` (dependency `@shackle/lobby`)

**Interfaces:** Produces `wire.ts`, `roomCode.ts` and `online.ts` exactly as in "Interfaces shared by every task". Consumes `LobbyView` from Task 1.

- [ ] **Step 1: Write the failing tests.**
  - `encode/decode round-trips a full GameState`. Use a real game from `createGame` after a few `apply`s on `ridge`, and assert `decode(encode(s))` deep-equals `s`. This covers Map keys that are numbers and strings, Sets, bigint `rng` and nested readonly arrays.
  - `round-trips every event of a recorded match`. Use the events from one `runMatch` in `@shackle/ai`.
  - `round-trips a DraftSession and a Lobby`.
  - `decode rejects malformed input with WireError`. Cases: `'{'`, `'{"$big":"x"}'`, and `'{"$map":5}'`.
  - `room codes use the 31-letter alphabet and normalise case`. `ROOM_CODE_ALPHABET.length === 31`; there's no `0`, `O`, `1`, `I` or `L`; `normalizeRoomCode(' k7qf2z ') === 'K7QF2Z'`; and `isRoomCode` is false for `'K7QF2'`, `'K7QF2O'` and `''`.
- [ ] **Step 2:** Run `npx vitest run packages/protocol`. Expected: FAIL.
- [ ] **Step 3:** Implement them. In `encode`, a plain object key starting with `$` must still round-trip: escape it as `$$`.
- [ ] **Step 4:** Run `npx vitest run packages/protocol packages/lobby`. Expected: PASS, including the lobby round-trip cases left as todo in Task 1.
- [ ] **Step 5:** Commit `feat(protocol): wire codec, room codes and online messages`.

### Task 3: The server: http, WebSockets, hello, rooms and codes

**Files:**
- Create:
  - `apps/server/{package.json,tsconfig.json}`. The package is `@shackle/server`, with `"type": "module"`, dependency `ws` and devDependency `@types/ws`.
  - Scripts: `"dev": "tsx watch src/main.ts"` and `"start": "tsx src/main.ts"`.
  - `src/{main.ts,server.ts,connection.ts,rooms.ts,room.ts,data.ts}`, `test/server.test.ts`, `test/helpers.ts` (`startTestServer()`, `connect(name, token?)` returning a client with `send`, `next(kind)` and `all()`).
- Modify: `web/package.json` (workspace scripts `"server": "npm run dev -w @shackle/server"`), `web/tsconfig.json`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `createServer(opts: { port: number; staticDir: string | null; now?: () => number; random?: () => number }): Promise<{ port: number; close(): Promise<void>; registry: RoomRegistry }>`.
  - `RoomRegistry.create(host: Member, mapId): Room`, `find(code): Room | undefined`, `sweep()`.
  - `Member = { id: number; name: string; token: string; send(m: OnlineServerMessage): void }`.
  - `Room` has `code`, `lobby`, `members` and `join(m)`.

Behaviour:
- **Static files.** GET serves files from `staticDir`, which is the built client. `/r/<anything>` and any unknown path without an extension serve `index.html`.
- **`/ws` upgrade.**
  - The first message must be `hello`. Anything else gets `goodbye "Say hello first."` and the socket closes.
  - The wrong `protocol` gets `goodbye "This page is out of date: reload it."`
  - A bad name gets `goodbye "Enter a name of 1 to 20 characters."`
  - The reply is `welcome`.
- **`createRoom`.** It makes a fresh unused code. The creator is the lobby's seat-0 host, via `Lobby.create(name, mapId, board name, board JSON)`. The reply is `room`.
- **`joinRoom`.**
  - A known code that is not in a match calls `lobby.join`. Its errors come back as `lobbyRefused`, and success broadcasts `room` to every member.
  - An unknown code gets `lobbyRefused "No room has that code."` and counts as a failed lookup.
  - The sixth failed lookup within 60 s gets `goodbye "Too many wrong room codes."`
  - A room in a match gets `lobbyRefused "That room is playing a match."` unless the token holds a seat there (Task 7).
- **`leaveRoom` and socket close in the lobby** call `lobby.leave`, and the room is deleted when no human member remains.
- **`registry.sweep()`** runs every minute. It deletes rooms with no connected member for `ROOM_IDLE_MS`.
- **Every incoming frame:**
  - over 256 KiB, it is refused with `goodbye "Message too large."`;
  - if it can't be decoded, or its kind is unknown or invalid for the connection's state, the reply is `lobbyRefused "That message wasn't understood."` and nothing changes.

- [ ] **Step 1: Write the failing tests** (real server on port 0, `ws` clients):
  - `serves index.html for /r/<code> and the built files`. Use a temp static dir with `index.html` and `assets/a.js`.
  - `refuses a different protocol version`
  - `create gives a 6-letter code and seats the host`
  - `a second browser joins by code, in either case, and both see two seats`
  - `an unknown code is refused`
  - `the sixth wrong code in a minute closes the connection`. Use an injectable `now`.
  - `malformed messages are refused without closing the room`. Cases: invalid JSON, `{kind:'nope'}`, and `{kind:'joinRoom'}` with no code. In each case the room is unchanged and the other member is still connected.
  - `an oversized message closes only that connection`
  - `the room is deleted when its last human leaves, and after 30 idle minutes`
  - SessionTests twins: `VersionMismatch_IsRefused` (covered by the above), `Lobby_ReachesClients_WithTheirOwnView`
- [ ] **Step 2:** Run `npx vitest run apps/server`. Expected: FAIL.
- [ ] **Step 3:** Implement it. `data.ts` reads `../../../data/{cards,armies}.json` and `maps/{ridge,emberfrost}.json` with `fs` and the rules' loaders, using the same map ids as the client (`MAP_IDS`).
- [ ] **Step 4:** Run `npx vitest run apps/server`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web-server): rooms by code over WebSockets`.

### Task 4: Lobby actions, the host, kick and new link

**Files:** Modify `apps/server/src/room.ts` and `connection.ts`. Create `apps/server/test/lobby.test.ts`.

**Interfaces:**
- **Consumes:** `Lobby` methods.
- **Produces:**
  - `Room.act(member, action: LobbyAction): string | null`, which returns `null` or the refusal reason. It broadcasts `room` to every member on success.
  - `Room.hostSeat: number`.

Who may do what:
- **Only the host:** `setKind`, `setTeam` (any seat), `setMap`, `setRules`, `setArmiesShown`, `startTurnDraft`, `kick`, `newLink` and `startMatch`. A non-host gets "Only the host can do that."
- **Any seated player:** `takeSeat`, plus `setArmy` and `setReady` for their own seat.

What each host action does:
- **`setKind`.** It refuses the host's own seat with "That's the host's seat."
- **`kick`.**
  - The kicked player gets `goodbye "The host removed you from the lobby."`.
  - Their seat opens, and their token is blocked from this room. A blocked token's `joinRoom` gets `lobbyRefused "You can't join this room."`.
  - It refuses during a match with "Not during a match." and refuses the host's own seat.
  - A kick during a turn draft cancels the draft.
- **`newLink`.** It gives the room a fresh code. The old code is removed from the registry, and every member gets the new `room.code`.
- **Host leaving.** When the host leaves, the host becomes the lowest seat held by a connected human.

Each member gets `lobby.viewFor(theirSeat)`.

- [ ] **Step 1: Write the failing tests.**
  - `only the host can change seats, map and rules`
  - `players set their own army and ready, and the view hides other armies unless shown`
  - `kick opens the seat, says why and blocks that browser`. This test is also the twin of `Kick_OpensTheSeatAndEndsTheirConnection`.
  - `kick: only another player's seat, not during a match, cancels a turn draft`. These are the twins of `Kick_OnlyAnotherPlayersSeat`, `Kick_DuringMatch_IsRefused` and `Kick_DuringTurnDraft_CancelsIt`.
  - `new link: the old code stops admitting, members keep playing`
  - `when the host leaves the next seated human becomes host`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement them.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web-server): lobby actions, host, kick and new link`.

### Task 5: The server-held match

**Files:**
- Create:
  - `apps/server/src/matchHost.ts`
  - `apps/server/src/serverAi.ts`
  - `apps/server/test/match.test.ts`
  - `test/helpers.ts` gets `playToEnd(clients)`: a headless player that answers its own seat with `GreedyAgent` from its `view`, and always sends `playbackDone`.
- Modify: `room.ts`, `connection.ts`.

**Interfaces:**
- **Consumes:**
  - `@shackle/rules`: `createGame`, `apply`, `viewFor`, `seatToAct` (protocol), `isEliminated`.
  - `@shackle/ai`: `GreedyAgent`.
  - `roomPacing` values: copy `AI_MIN_THINK_MS` from `apps/client/src/playback/pacing.ts` (`roomPacing(1).minThinkMs`) into `matchHost.ts` as a constant with a comment naming the source. The server doesn't import client code.
- **Produces:**
  - `MatchHost`, constructed as `new MatchHost(opts: { gameId; seed; board; cards; slots: PlayerSlot[]; armies: Map<string, Army>; rules; computerSeats(): ReadonlySet<PlayerId>; viewers(): Iterable<{ seat: PlayerId | null; send; acked(): boolean }>; now?; schedule? })`, with:
    - `command(seat, cmd): void`
    - `playbackDone(member)`
    - `close()`
    - `state` (server-only)
  - `Room.startMatch()`, `Room.rematch()`, `Room.backToLobby()`.

Behaviour:
- **`startMatch`** runs only if `lobby.whyNotStart(cards)` is null.
  - Its slots come from the occupied seats in seat order, with `{ id: zoneOf(seat), team, armyId: 'seat-<n>', startZone: zoneOf(seat) }`.
  - Armies are the seats' card ids.
  - It uses a fresh 64-bit seed and a new `gameId`, one counter for each server process.
  - Everyone gets `matchStart`, and then each member gets their own `match` message with `events: []`.
- **`command`.** The `command.gameId` must equal the current one; otherwise the command is ignored. Then:
  - The seat must be the sender's match seat. Otherwise the server sends `refused "That isn't your seat."`.
  - `apply` is called. If the rules refuse, the sender alone gets `refused <rules error>`.
  - If it applies, every connected member gets `match` with `viewFor(state, theirSeat)` and the same events.
  - A member with no match seat gets seat 0's view, but with every order and Feint hidden. Use `viewFor(state, -1)` if the rules' `teamOf` tolerates it. Otherwise add an `observerView(state)` helper to `@shackle/rules`, ported in the spirit of `viewFor` with no team, along with a test.
- **Computer seats** are computer lobby seats plus away seats (Task 7). When `seatToAct` is a computer seat, the server waits for the pace (Global Constraints) and sends `thinking`.
  - The seat's command is decided with `GreedyAgent(seed*10n+seat)` from `viewFor(state, seat)`, then applied.
  - Under AssignOrders, every computer seat without orders is answered in seat order.
  - If the AI throws, or its command is refused, everyone gets `{kind:'error'}` and the match stops.
- **Game over.** The room stays in the match until `rematch` or `backToLobby`.
  - **`rematch`** (host only) starts the same slots and armies with a new seed and gameId.
  - **`backToLobby`** (host only) sends everyone `room` with `inMatch: false`. Every Ready is cleared, and seats of players who dropped out open again.

- [ ] **Step 1: Write the failing tests.**
  - `a two-human match plays to Game over with every member seeing only its own view`
  - `a computer seat plays and waits for every connected human's playbackDone`: with fake timers, the computer doesn't act until both humans ack, or until 15 s pass.
  - `simultaneous orders from two seats are both applied`. This is the twin of `SimultaneousOrders_AllAgree`.
  - `a stale command is refused only to its sender`. This is the twin of `IllegalCommand_RejectedOnlyToProposer`.
  - `a command for another seat is refused`. This is the twin of `ProposalForAnotherSeat_IsRefused`.
  - `a command before the match starts is refused`. This is the twin of `ProposalBeforeStart_IsRefused`.
  - `match seats are numbered without closed gaps`. This is the twin of `Seats_AreNumberedWithoutClosedGaps`.
  - `messages for an old game id are ignored after a rematch`
  - `rematch keeps seats and rules; back to lobby returns everyone`. These are the twins of `Rematch_StartsAgainWithTheSameSeats`, `Rematch_KeepsRules` and `BackToLobby_ClientsReturnToTheLobby`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement the match host.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web-server): the server-held match with computer seats`.

### Task 6: The turn draft online

**Files:** Create `apps/server/src/turnDraft.ts` and `apps/server/test/turnDraft.test.ts`. Modify `room.ts`.

**Interfaces:**
- Consumes: `Lobby.startTurnDraft`, `turnDraftPick`, `turnDraftPass` and `cancelTurnDraft`; `chooseDraftPick(session, seat, seed)` from `@shackle/ai`.
- Produces: the room's handling of `startTurnDraft` (host) and of `draftPick` messages. It sends a `{ kind: 'draft', gameId: 0, seat, session }` message to each member whenever the draft changes. `gameId` 0 means "the lobby's draft"; it is a lobby-level message.

Behaviour:
- **Starting.** The draft starts with its own fresh seed. Every outgoing `session` has `seed: 0n`.
- **Computer picks.** A computer seat's turn is picked after `DRAFT_PICK_MS`, the client's `roomPacing(1).draftPickMs` copied as a constant. The pick comes from `chooseDraftPick(session, seat, draftSeed * 100n + BigInt(n))`, where n counts every pick so far.
- **Human picks.** A human's `draftPick` for another seat, or out of turn, gets `lobbyRefused` with the lobby's or session's reason.
- **Leaving.** A human leaving or dropping during the draft cancels it, and everyone gets `notice "<name> left, so the draft was cancelled."`.
- **Finishing.** When the draft is done, armies are set (by `Lobby`) and the lobby goes on to Ready and Start.

- [ ] **Step 1: Write the failing tests.**
  - `online turn draft with a computer seat completes and sets every army`. This is the twin of `OnlineTurnDraft_WithComputerSeat_Completes`.
  - `an out-of-turn pick is refused`. This is the twin of `OutOfTurnPick_Refused`.
  - `a player dropping during the draft cancels it with a notice`. This is the twin of `ClientDisconnect_DuringDraft_CancelsWithNotice`.
  - `no draft message carries the seed`
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement the turn draft.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web-server): the turn draft online`.

### Task 7: Dropping out, rejoining and seat requests

**Files:** Modify `room.ts`, `matchHost.ts` and `connection.ts`. Create `apps/server/test/rejoin.test.ts`.

**Interfaces:** Produces `Room.requestSeat(member, seat)` and `Room.answerRequest(host, id, approve)`, plus `RoomInfo.away` and `RoomInfo.requests`.

Behaviour (spec §8, "Dropping out and getting back in"):
- **Dropping out mid-match.** When a connection closes mid-match, or the player sends `leaveRoom`, their seat goes to `away`. The computer plays it from the next decision onward, and everyone gets `notice "<name> dropped out; the computer plays their seat."` plus a `room` message. Leaving on purpose works the same way as dropping out.
- **Rejoining with a token.** A `joinRoom` whose `(code, token)` holds an away seat takes that seat back.
  - If the computer is mid-activation for that seat, it is handed back when the activation ends.
  - The returning browser gets `room`, `matchStart` and a fresh `match` snapshot with `events: []`.
  - Everyone gets `notice "<name> is back."`.
- **Joining without a seat.** A `joinRoom` without a matching token while a match runs joins as an unseated member (`yourSeat: null`), but only if the room isn't full of humans. Otherwise it is refused with "That room is playing a match." The member may send `requestSeat(seat)` for an away seat. The host sees it in `requests` and answers with `answerRequest`:
  - Approving gives the member that seat, as a rejoin does. The old token's claim moves to the new token.
  - Declining sends the member `notice "The host declined."`.
- **No name matching.** Nothing is matched by name.
- **Host leaving.** If the host leaves mid-match, the next connected human becomes host. The match goes on.

- [ ] **Step 1: Write the failing tests.**
  - `a dropped player's seat is played by the computer and shown away`. Twin of `Disconnect_ComputerTakesTheSeat`, `Disconnect_ClientsSeeTheSeatAway` and `SeatsChanged_OnDropOutAndOnHandingBack`.
  - `rejoin with the seat token takes the seat back after the current activation`. Twin of `Rejoin_TakesTheSeatBack` and `Rejoin_DuringOwnActivation_WaitsForItsEnd`.
  - `leaving mid-match is like dropping out`. Twin of `Leave_IsLikeDroppingOut`.
  - `a newcomer asks for a seat; the host approves or declines`
  - `a new name mid-match without a request is not seated`. Twin of `NewNameMidMatch_IsRefused`.
  - `the host leaving mid-match hands the host to the next human and the match goes on`
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement the behaviour above.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web-server): drop out, rejoin and seat requests`.

### Task 8: The client's online connection and RemoteRoom

**Files:**
- Create: `apps/client/src/online/{onlineClient.ts,remoteRoom.ts,identity.ts}`, `apps/client/test/onlineClient.test.ts`
- Modify: `apps/client/vite.config.ts` (dev proxy `/ws` → `ws://localhost:8787`, `ws: true`), `apps/client/package.json` (none expected)

**Interfaces:**
- **Consumes:** the protocol types and codec, and `RoomConnection`.
- **Produces:**
  - `identity.ts`: `getToken(): string` and `getName(): string | null` / `setName(n)`. Both use localStorage and tolerate its absence.
  - `OnlineClient`: `new OnlineClient(url: string, deps?: { WebSocketImpl?; storage? })`. Its API:
    - `connect(name): Promise<void>`. It resolves on `welcome` and rejects with the `goodbye` reason.
    - `createRoom(mapId)`, `joinRoom(code)`, `leaveRoom()`, `act(action)`, `requestSeat(seat)`, `rematch()` and `backToLobby()`.
    - `room: RoomInfo | null`, `lastRefusal: string | null`, `notices: string[]` and `matchStart: … | null`.
    - `subscribe(fn): () => void`, `close()`.
  - `RemoteRoom implements RoomConnection`. Its `send` forwards to the client. Its `onMessage` delivers only `ServerMessage` kinds for the current `gameId`. `close()` leaves the room.
- **The default URL** is `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`.
- **Reconnecting.** When the socket drops unexpectedly, the client reconnects with backoff (1 s, 2 s, 4 s, then 8 s and stays at 8 s). It sends `hello` and then `joinRoom(code)` with the same token, so a drop mid-match rejoins its seat. While it does this, `status` is `'reconnecting'`.

- [ ] **Step 1: Write the failing tests.** Use a real server from `apps/server` started in-test, which is allowed as a test dependency, or a fake `WebSocket`. Pick one and say which.
  - `connects, creates a room and receives its code`
  - `RemoteRoom feeds a MatchModel the same way LocalRoom does`: start a 1-human-plus-computer room, then drive `MatchModel` to the first `AssignOrders` view.
  - `a dropped socket reconnects and rejoins its seat with the same token`
  - `messages for another gameId never reach the match model`
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement the online client and `RemoteRoom`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web-client): online connection and RemoteRoom`.

### Task 9: Online screens

**Files:**
- Create: `apps/client/src/ui/{OnlinePanel.tsx,Lobby.tsx}`, `apps/client/test/online.test.tsx` (jsdom, with `OnlineClient` faked)
- Modify:
  - `apps/client/src/app.tsx`: add the online flow and the `/r/<code>` route.
  - `ui/Title.tsx`: **Play online** is enabled when `import.meta.env.VITE_ONLINE !== '0'`.
  - `ui/HowToPlay.tsx`: the "Playing online" section.
  - `match/session.ts`: add `openOnlineSession`.
  - `.github/workflows/pages.yml`: set `VITE_ONLINE: '0'` on the build step, because GitHub Pages has no server.

**Reference:** Godot `godot/scripts/ui/OnlinePanel.cs`, `LobbyPanel.cs` and `GameController.Online.cs`. Use their layout and wording, but replace the address, port and password with the link.

**Behaviour:**
- **Play online** opens `OnlinePanel`:
  - a name field, prefilled from `getName()`;
  - **Create room**, with a map choice;
  - **Join** with a code field.
- **Opening `/r/<code>`:**
  - It goes straight to `OnlinePanel` with the code filled in, and joins once a name is given.
  - With a stored name, it joins at once.
  - The URL becomes `/r/<code>` while in a room, and changes with **New link**.
- **`Lobby` screen:**
  - **Room link.** It shows the link (`${location.origin}/r/${code}`) and a **Copy link** button.
  - **Seats.** There are eight rows, each with name, kind, team and army status (points, legal, Ready).
    - Host-only controls: seat kind (Open, Computer, Closed), team, Kick on other humans' rows, map, match settings (reuse the controls of the existing `MatchSettings` component), and armies shown.
    - Everyone can **Take seat** on open rows.
  - **Your army.** It opens the existing `Draft` screen in "online" mode: Start becomes **Use this army**, which sends `setArmy`.
  - **Under one per match,** the host has **Start draft**, and the turn-draft screen is reused. It is fed by the lobby's `draft` messages (gameId 0), which `OnlineClient` keeps as `draft: DraftSession | null`. `RemoteRoom` never sees them.
  - **Ready and starting.** There is a **Ready** toggle. Then **Start** (host only), enabled when the lobby's `whyNotStart` is null. When it isn't, the reason is shown.
  - **Refusals and notices.** The last `lobbyRefused` shows under the controls. Notices go to a short list.
  - **Host extras.** The host sees **New link** and the seat requests, each with **Approve** and **Decline**.
- **Match screen:** it uses `RemoteRoom` through `MatchModel`, unchanged.
  - Your seat is `matchStart.yourSeat`. Names come from `matchStart.seats` in the HUD, log and card table, replacing "Player N" where the client already labels seats.
  - Away seats show "(computer)" after the name.
  - **Result screen:** for the host, **Rematch** and **Back to lobby**. Others see "Waiting for the host…".
  - **Pause menu:** **Leave room** replaces **Restart match**.
- **Connection.** While reconnecting, a banner says "Connection lost — reconnecting…".

**Steps:**
- [ ] **Step 1: Write the failing tests.**
  - `/r/<code> with a stored name joins at once`
  - `the host's lobby controls send the right actions; a guest sees them disabled`
  - `Start shows the lobby's reason until it can start`
  - `a guest's army comes from the Draft screen as setArmy`
  - `the match screen uses the seat from matchStart and shows player names`
  - `Play online is hidden as coming soon when VITE_ONLINE is 0`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the screens.
- [ ] **Step 4:** Run `npx vitest run apps/client`, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web-client): online lobby and play by link`.

### Task 10: Running it locally, the headless full match and the secrets check

**Files:**
- Create:
  - `apps/server/test/fullMatch.test.ts`
  - `web/scripts/dev-online.mjs`: runs the server (`tsx watch`) and Vite together, and stops both on Ctrl+C.
- Modify:
  - `web/package.json`: `"dev:online": "node scripts/dev-online.mjs"`, and `"start": "npm run build && npm run start -w @shackle/server"`, where the server serves `apps/client/dist`.
  - `apps/server/src/main.ts`: `PORT` defaults to 8787, and `STATIC_DIR` defaults to `../client/dist` when it exists.
  - `README.md`: a new "Play online on your own computer" section. It covers `npm run dev:online`, opening http://localhost:5173 in two browsers or one normal window plus one private window, and letting a friend in with a free tunnel: `cloudflared tunnel --url http://localhost:8787` after `npm start`.
  - `web/apps/client/README.md`

**Steps:**
- [ ] **Step 1: Write the failing test** `fullMatch.test.ts`. It uses a real server and three headless clients, A, B and C, each driven by `playToEnd`.
  - **Lobby setup.**
    - A creates the room, and B and C join.
    - A sets seat 3 to Computer and sets every seat to a different team.
    - A sets the rules to one per match.
    - Everyone plays the **turn draft**. The computer seat picks too.
    - Everyone readies and A starts.
  - **Drop and rejoin.** Mid-match, B's socket is closed. B reconnects with the same token two turns later and plays on.
  - **The end.** The match reaches Game over. A sends rematch, and the second match starts with the same seats.
  - **The secrets scan.** Every message each client received is decoded and scanned. Test: `no message to a player ever carries another team's hidden orders, Feint, coffer faces, a seed or the RNG`. Concretely, for every `match` message to seat s:
    - every other team's not-yet-revealed order entry is `HIDDEN`;
    - no other team's `feints` entry exists;
    - every unopened coffer is `'Unknown'`;
    - `view.rng` equals `rng(0n)`;
    - no `draft` session has a non-zero `seed`;
    - no message contains another client's token string anywhere in its encoded text.
- [ ] **Step 2:** Run it. Expected: it fails only if Tasks 3–7 have a gap. Fix any gaps in their owning files, each with its own regression test.
- [ ] **Step 3: Browser check.**
  - Run `npm run dev:online`. In the browser pane, open http://localhost:5173 in two tabs. If the pane shares storage between tabs, give the second tab its own token by setting `?token=test2`. That query parameter is honoured only in dev builds (`import.meta.env.DEV`) by `identity.ts`.
  - Create a room in one tab and join by its link in the other.
  - Set one computer seat, draft, ready, start, and play two rounds.
  - Close one tab mid-match and reopen its link.
  - Save screenshots as `screens/task10-*.jpg` (lobby host, lobby guest, match from each side, rejoin), and describe anything that looks wrong.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck` and `npm run build`. Expected: all PASS.
- [ ] **Step 5:** Commit `test(web-server): full online match, rejoin and the secrets check`, and `chore(web): run the online game locally`.
