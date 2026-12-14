# Slice 1: Game Night Hosting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Online rooms land on `main`, and one command (`npm run host`) runs game night from Travis's PC through a Cloudflare quick tunnel, with friends loading the game from the permanent GitHub Pages address.

**Architecture:**
- **The room server** gets what a public address needs: `nosniff`, a WebSocket Origin check, a listen address, and per-address limits keyed on `CF-Connecting-IP` when it sits behind the tunnel.
- **The client** connects to a host named in its link (`?host=<tunnel name>`), so the Pages build can play online.
- **A host command** in `web/apps/server/src/host/`:
  - starts the server on 127.0.0.1 and a quick tunnel;
  - compares the deployed Pages build's `version.json` with this checkout;
  - opens the Pages link when the versions match, and otherwise falls back to serving the game through the tunnel itself.

**Tech Stack:** TypeScript, Node 22 or later (26 on this PC, 24 in CI), `ws`, Preact, Vite, Vitest, tsx, cloudflared quick tunnels.

**Spec:** `docs/superpowers/specs/2026-12-14-game-night-ready-design.md`: slice 1 in §7, constraints in §5.

## Global Constraints

- **Commits** are conventional, with scopes `web-server`, `web-client`, `web` and `docs(web)`.
  - Never an `(ai)` scope; use `opponent`.
  - No Co-Authored-By trailer and no "Generated with Claude Code" line.
  - Stage files by explicit path, never with `git commit -a`.
- **Leave alone:** the `godot/project.godot` edits, the untracked `docs/superpowers/specs/2026-12-03-unit-abilities-design.md`, `godot/assets/generated/*_0.png(.import)`, and `.import`/`.uid` churn.
- **Frozen:** `src/`, `tests/`, `tools/Balance`, `godot/`, `data/cards.json`, `data/armies.json` and `data/maps/*.json`. The ported-test counter stays OK (457/457, 47/47, 31/31).
- **Ask Travis first** before:
  - every merge;
  - every push (a push to `main` redeploys the public Pages site);
  - installing cloudflared (name the file, its source and its size).
- **Privacy:** the server holds every match and sends each player only what that player may see. A browser's token is never logged or shown.
- **Copy** is plain and in the game's voice, with no names from other games.
- **Every task ends green:** `cd web && npm test` (every test, plus "ported tests: OK") and `npm run typecheck`.

## Review Focus

The five conditions most likely to bite on game night that the spec implies but doesn't spell out. Each has its test in the task named.

1. **A link opened before the tunnel answers.** cloudflared prints the address seconds before Cloudflare routes it. The host command waits for the address to answer before opening the browser. If it never answers within 60 s, the command prints the link anyway and says it may take a minute. Test: `waitUntilReachable` (Task 7).
2. **Chat apps change the link.** They add tracking parameters (`?fbclid=…&host=…`), change the case, or leave a trailing space. The host is still read, and the invite link carries only `host`. Test: `hostLink` cases (Task 5).
3. **cloudflared stops in the middle of game night.** A new tunnel starts, the new link is printed, and the server and its rooms carry on. Test: `keepTunnel` restarts (Task 7).
4. **Pages isn't deployed yet, runs another version, or answers with HTML.** The host command falls back to serving the game itself and says why, instead of failing. Test: `fetchDeployedStamp` and `chooseMode` (Task 6).
5. **Friends on one network.** At an in-person game night everyone shares Travis's public address. Five players' sockets from one address all get in, and one player's mistyped codes don't stop another from joining. Test: the per-address tests (Task 3).

## Not in this plan

- **A grace period for the lobby on a connection blip** (Stage 4 review item M5). A tunnel blip while everyone is in the lobby still loses the room; matches are kept. The README says so.
- **A message rate limit per socket**, the 1009 close with no goodbye, and the tiny bias in room codes (Stage 4 Task 3 minors #1 and #5). None of these is needed for a friends' game night.

## Branches and checkpoints

- **Task 1** runs in the main checkout (`C:\Code\HexTactics`) on `web/stage4-online`, where the fix wave is.
- **Checkpoint A** comes after Task 1.
  - Ask Travis whether to merge Stage 4 into `main`. The merge is a fast-forward: `git fetch . web/stage4-online:main` works because `main` isn't checked out anywhere.
  - Don't wait for his answer.
- **Tasks 2–10** run in a worktree (superpowers:using-git-worktrees) on a new branch, `web/game-night-host`, cut from `web/stage4-online` after Task 1.
  - In the worktree, run `cd web && npm ci --offline`. That installs from npm's cache with no download. If it needs the network, stop and ask Travis.
  - Then run `npm test` as the baseline.
- **Checkpoint B** comes after Task 8: ask Travis to install cloudflared, giving the package, its source and its size.
- **Checkpoint C** comes after Task 10.
  - A whole-branch review.
  - Then ask Travis to merge `web/game-night-host` into `main` and push `main`. The push deploys Pages with online play through host links.

---

### Task 1: Land the Stage 4 fix wave

**Files:** the uncommitted work under `web/`, which is 15 modified files plus the untracked `web/apps/server/test/finalFixes.test.ts`. Nothing under `godot/`.

The wave answers the Stage 4 final review. The ledger is `.superpowers/sdd/2026-12-09-web-stage4-online/progress.md`, and the reviewed diff is `review-f60b104..9dc46fa.diff` in the same folder.
- **I1:** a member without a seat can take an open seat in the lobby (`lobby.seatNewcomer`, `Room.sitDown`).
- **M1:** while paused, or in a hidden tab, online playback finishes at once and acks (`session.live`, `PAUSED_ONLINE`).
- **M2:** match and turn-draft timers run inside try/catch.
- **M3:** a socket with more than `MAX_BUFFERED_BYTES` (4 MB) waiting to go out is cut off.
- **M7:** the dead `detach` path is gone.
- **M8:** names with control or bidi characters are refused (`validName`, `nameOk`).

- [ ] **Step 1: Baseline.** Run `cd web && npm test`. Expected: 83 files and 1,033 tests pass, and the counter prints "ported tests: OK".
- [ ] **Step 2: Review.** A fresh reviewer (superpowers:requesting-code-review) reads `git diff -- web` and `finalFixes.test.ts` against the six items. For each fix, the reviewer checks three things: it is correct, a test fails without it, and it breaks nothing nearby. Log the findings in the ledger as `Final fix wave: review — …`.
- [ ] **Step 3: Fix the findings.**
  - Every Critical or Important finding gets a failing test first, then the fix, then a passing run.
  - A Minor finding gets fixed only if it's cheap; otherwise note it in the ledger.
- [ ] **Step 4: Check.** Run `npm run typecheck`, `npm test` and `npm run build`. All pass.
- [ ] **Step 5: Commit** from `C:\Code\HexTactics`, adding any file Step 3 touched:

```bash
git add -- web/packages/lobby/src/lobby.ts web/packages/lobby/test/lobby.test.ts \
  web/apps/server/src/connection.ts web/apps/server/src/matchHost.ts web/apps/server/src/room.ts \
  web/apps/server/src/turnDraft.ts web/apps/server/test/rejoin.test.ts web/apps/server/test/server.test.ts \
  web/apps/server/test/finalFixes.test.ts web/apps/client/src/match/session.ts web/apps/client/src/online/identity.ts \
  web/apps/client/src/ui/MatchScreen.tsx web/apps/client/src/ui/OnlinePanel.tsx web/apps/client/src/ui/PauseMenu.tsx \
  web/apps/client/test/online.test.tsx web/apps/client/test/onlineClient.test.ts
git commit -m "fix(web): final review fixes for online rooms" -m "A member without a seat can take an open seat in the lobby. Paused or hidden online play finishes playback at once and acks. Match and turn-draft timers can't take the server down. A socket that stops reading is cut off at 4 MB waiting. The dead detach path is gone. Names with control or bidi characters are refused."
```

- [ ] **Step 6: Close the ledger.** Add the line `Final fix wave: complete (<sha>)`. Then go to Checkpoint A.

---

### Task 2: The server on a public address: nosniff, an Origin check, a listen address

**Files:**
- Create: `web/apps/server/src/limits.ts` (this task adds `originAllowed`)
- Modify: `web/apps/server/src/server.ts`, `web/apps/server/src/main.ts`, `web/apps/server/test/helpers.ts`
- Test: `web/apps/server/test/hardening.test.ts`

**Interfaces:**
- Produces:
  - `originAllowed(origin: string | undefined, host: string | undefined, allowed: readonly string[]): boolean` in `limits.ts`.
  - `ServerOptions.host?: string`: the address to listen on. Every interface by default.
  - `ServerOptions.allowedOrigins?: readonly string[]`: web pages other than the server's own whose sockets are taken.
  - `RunningServer.address: string`: the bound address.
  - The `startTestServer` options gain `host` and `allowedOrigins`.
  - `TestServer.open(headers?: Record<string, string>)` and `TestServer.connect(name, token?, headers?)`. The headers go to `new WebSocket(url, { headers })`.
  - In the test file: `tryOpen(url: string, headers: Record<string, string>): Promise<'open' | number>`. It resolves `'open'`, or the HTTP status of a refused upgrade (from `ws`'s `unexpected-response`).

- [ ] **Step 1: Write the failing tests**

```ts
it('every answer says nosniff', async () => {
  // staticDir holding index.html; '/', '/missing.js' and a POST to '/' each carry x-content-type-options: nosniff
});
it("refuses another site's socket; its own pages, allowed pages and non-browsers get in", async () => {
  const s = await start({ allowedOrigins: ['https://travnar.github.io'] });
  expect(await tryOpen(s.url, { Origin: 'https://evil.example' })).toBe(403);
  expect(await tryOpen(s.url, { Origin: 'null' })).toBe(403);
  expect(await tryOpen(s.url, { Origin: `http://127.0.0.1:${s.port}` })).toBe('open'); // the request's own host
  expect(await tryOpen(s.url, { Origin: 'https://travnar.github.io' })).toBe('open');
  expect(await tryOpen(s.url, {})).toBe('open'); // no Origin: not a browser
});
it('originAllowed compares whole origins', () => {
  expect(originAllowed('https://travnar.github.io', 'x', ['https://travnar.github.io/HexTactics/'])).toBe(true);
  expect(originAllowed('https://travnar.github.io.evil.example', 'x', ['https://travnar.github.io'])).toBe(false);
  expect(originAllowed('http://travnar.github.io', 'x', ['https://travnar.github.io'])).toBe(false);
  expect(originAllowed('https://calm-river-1234.trycloudflare.com', 'calm-river-1234.trycloudflare.com', [])).toBe(true);
  expect(originAllowed('https://a.trycloudflare.com', 'b.trycloudflare.com', [])).toBe(false);
});
it('listens only on the address it is given', async () => {
  const r = await createServer({ port: 0, staticDir: null, host: '127.0.0.1', sweepIntervalMs: 0, heartbeatMs: 0 });
  expect(r.address).toBe('127.0.0.1');
  await r.close();
});
```

- [ ] **Step 2: Run them.** `cd web && npx vitest run apps/server/test/hardening.test.ts`. Expected: FAIL (`originAllowed` isn't exported, there's no nosniff header, and every Origin gets in).
- [ ] **Step 3: Implement.**
  - **`originAllowed`:**
    - no Origin → true;
    - an unparsable one (including `null`) → false;
    - `new URL(origin).host` equal to the lower-cased `host` → true;
    - otherwise true only if an allowed entry's `new URL(a).origin` equals the Origin's.
  - **`server.ts`:**
    - set `X-Content-Type-Options: nosniff` first in the request handler;
    - in `upgrade`, after the `/ws` check, answer a refused Origin with `socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')`;
    - `listen(port, host)` when a host is given;
    - `address` comes from `http.address()`.
  - **`main.ts`:** read `ALLOWED_ORIGINS` (comma-separated) into `allowedOrigins`.
- [ ] **Step 4: Run them again.** `npx vitest run apps/server/test/hardening.test.ts` → PASS. Then `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add -- web/apps/server/src/limits.ts web/apps/server/src/server.ts web/apps/server/src/main.ts web/apps/server/test/helpers.ts web/apps/server/test/hardening.test.ts
git commit -m "feat(web-server): nosniff, an Origin check and a listen address for public hosting"
```

---

### Task 3: Per-address limits behind the tunnel, and room caps

**Files:**
- Modify: `web/apps/server/src/limits.ts`, `server.ts`, `connection.ts`, `rooms.ts`, `test/helpers.ts`
- Test: `web/apps/server/test/hardening.test.ts`

**Interfaces:**
- Consumes: Task 2's options and helpers.
- Produces:
  - **The limits:** `type ServerLimits = { readonly socketsPerAddress: number; readonly roomsPerAddress: number; readonly rooms: number; readonly wrongCodesPerAddress: number }`, with `DEFAULT_LIMITS = { socketsPerAddress: 16, roomsPerAddress: 4, rooms: 30, wrongCodesPerAddress: 5 }`.
  - **`clientAddress(req: Pick<IncomingMessage, 'headers' | 'socket'>, behindTunnel: boolean): string`.** Behind the tunnel, it takes a single-address `cf-connecting-ip` (`/^[0-9a-f:.]{2,45}$/i`). Otherwise, or for any other value, it takes `req.socket.remoteAddress ?? 'unknown'`.
  - **`class Tally`:** `constructor(limit: number)`, `add(key: string): boolean` (false at the limit), `remove(key: string): void`, `count(key: string): number`.
  - **`class WrongCodes`:** `constructor(limit: number, windowMs: number)`. `hit(address: string, now: number): boolean` is true when this wrong code is over the limit for its window.
  - **Server options:** `ServerOptions.behindTunnel?: boolean` and `ServerOptions.limits?: Partial<ServerLimits>`. The `startTestServer` options pass both through.
  - **The connection:**
    - `ConnectionContext.limits?: ServerLimits` and `ConnectionContext.wrongCodes?: WrongCodes`. Both are optional: a Connection built without them, as `finalFixes.test.ts` builds one, uses `DEFAULT_LIMITS` and its own `WrongCodes`.
    - The constructor becomes `new Connection(ws, ctx, address = 'local')`.
  - **The registry:** `RoomRegistry.create(host, mapId, owner = '')` and `RoomRegistry.ownedBy(owner: string): number`, which counts live rooms only.
  - **Messages,** exported from `connection.ts`:
    - `TOO_MANY_CONNECTIONS = 'Too many connections from your network.'`
    - `TOO_MANY_ROOMS = 'Your network has too many rooms open: leave one first.'`
    - `SERVER_FULL = 'The server is full: try again later.'`

- [ ] **Step 1: Write the failing tests**

```ts
const cf = (ip: string) => ({ 'CF-Connecting-IP': ip });
it('five friends on one network all get in (the default limits)', async () => {
  // behindTunnel; a host on 203.0.113.5 creates a room; four more sockets from 203.0.113.5 join it: all get 'room'
});
it('behind the tunnel, sockets are counted per CF-Connecting-IP', async () => {
  const s = await start({ behindTunnel: true, limits: { socketsPerAddress: 2 } });
  await s.connect('Ana', undefined, cf('203.0.113.5'));
  await s.connect('Ben', undefined, cf('203.0.113.5'));
  expect(await (await s.open(cf('203.0.113.5'))).next('goodbye')).toEqual({ kind: 'goodbye', reason: TOO_MANY_CONNECTIONS });
  await s.connect('Cal', undefined, cf('198.51.100.7')); // another address gets in
});
it('a closed socket gives its place back', async () => {
  // socketsPerAddress 1: connect, then close. The server lets go when it sees the close, which may come after the
  // client's, so wrap a fresh connect in vi.waitFor until it gets welcome.
});
it('CF-Connecting-IP counts for nothing unless behind the tunnel, and only as one address', async () => {
  const s = await start({ limits: { socketsPerAddress: 1 } });
  await s.connect('Ana', undefined, cf('203.0.113.5'));
  expect((await (await s.open(cf('198.51.100.7'))).next('goodbye')).reason).toBe(TOO_MANY_CONNECTIONS);
  const req = (h: string) => ({ headers: { 'cf-connecting-ip': h }, socket: { remoteAddress: '127.0.0.1' } }) as never;
  expect(clientAddress(req('2001:db8::1'), true)).toBe('2001:db8::1');
  expect(clientAddress(req('1.2.3.4, 5.6.7.8'), true)).toBe('127.0.0.1');
  expect(clientAddress(req('2001:db8::1'), false)).toBe('127.0.0.1');
});
it('wrong room codes count per address, across sockets, and never block a right one', async () => {
  // behindTunnel. Ana (203.0.113.5) hosts.
  // Ben (198.51.100.7) sends 5 wrong codes → 5 × NO_ROOM, then closes.
  // A new Ben socket from the same address sends one wrong code → goodbye 'Too many wrong room codes.'
  // Cal (192.0.2.9) sends a wrong code → NO_ROOM. Dee (198.51.100.7) sends the right code → 'room'.
});
it('caps the rooms one address has open, and the rooms in all', async () => {
  // behindTunnel, limits { roomsPerAddress: 1, rooms: 2 }.
  // Ana (203.0.113.5) creates → room. Ben (203.0.113.5) creates → lobbyRefused TOO_MANY_ROOMS.
  // Ana leaves (room deleted). Ben creates → room. Cal (198.51.100.7) creates → room.
  // Dee (192.0.2.9) creates → lobbyRefused SERVER_FULL.
});
```

- [ ] **Step 2: Run them.** `npx vitest run apps/server/test/hardening.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`server.ts`:**
    - one `Tally(limits.socketsPerAddress)` for the server;
    - each connection's address comes from `clientAddress(req, opts.behindTunnel === true)`;
    - a socket over the limit is sent `{ kind: 'goodbye', reason: TOO_MANY_CONNECTIONS }`, closed with `ws.close(1000)`, and gets no Connection;
    - `ws.once('close')` removes its address from the tally;
    - the shared context gains `limits` and `wrongCodes: new WrongCodes(limits.wrongCodesPerAddress, CODE_WINDOW_MS)`.
  - **`Connection`:**
    - wrong codes go through the shared `WrongCodes`, keyed on its address;
    - `onCreateRoom` checks `registry.size >= limits.rooms` (`SERVER_FULL`) first, then `registry.ownedBy(address) >= limits.roomsPerAddress` (`TOO_MANY_ROOMS`);
    - it then calls `registry.create(member, mapId, address)`.
  - **`rooms.ts`:**
    - a `Map<Room, string>` of owners;
    - `delete` and `closeAll` forget them;
    - `renew` keeps them.
- [ ] **Step 4: Run them again.** The hardening tests → PASS. Then `npm test` → PASS, including `server.test.ts`'s existing wrong-code test, whose semantics haven't changed for a single address.
- [ ] **Step 5: Commit**

```bash
git add -- web/apps/server/src/limits.ts web/apps/server/src/server.ts web/apps/server/src/connection.ts web/apps/server/src/rooms.ts web/apps/server/test/helpers.ts web/apps/server/test/hardening.test.ts
git commit -m "feat(web-server): per-address limits behind the tunnel, and room caps"
```

---

### Task 4: version.json in every build

**Files:**
- Create: `web/apps/server/src/host/stamp.ts` and `web/apps/server/src/host/writeStamp.ts`
- Modify: `web/package.json` (the `build` script)
- Test: `web/apps/server/test/stamp.test.ts`

**Interfaces:**
- Produces:
  - `type BuildStamp = { readonly protocol: number; readonly content: string }`.
  - `STAMP_FILE = 'version.json'`.
  - `STAMP_SOURCES: readonly string[] = ['web/packages/rules/src', 'web/packages/protocol/src', 'web/packages/lobby/src', 'data']`. These are what a host's server and a page loaded from elsewhere must agree on. A later slice that adds web-only game data adds its folder here.
  - `REPO_ROOT: string`, which is five levels up from `stamp.ts`.
  - `buildStamp(repoRoot: string, sources: readonly string[] = STAMP_SOURCES): BuildStamp`.
  - `sameStamp(local: BuildStamp, other: unknown): boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
it('hashes the sources whatever their line endings', () => {
  // Two temp roots with the same files under one source folder: one written with \n, one with \r\n.
  // The two stamps are equal; protocol === PROTOCOL_VERSION; content matches /^[0-9a-f]{16}$/.
});
it('a changed, added or renamed file changes the hash', () => { /* three variants of the temp root, three new hashes */ });
it('sameStamp wants the same protocol and content, and nothing else counts', () => {
  const s = { protocol: 2, content: 'abcdef0123456789' };
  expect(sameStamp(s, { protocol: 2, content: 'abcdef0123456789' })).toBe(true);
  for (const o of [null, 'x', {}, { protocol: '2', content: s.content }, { protocol: 3, content: s.content }, { protocol: 2, content: '0000000000000000' }])
    expect(sameStamp(s, o)).toBe(false);
});
it("this repository's stamp", () => {
  const s = buildStamp(REPO_ROOT);
  expect(s.protocol).toBe(PROTOCOL_VERSION);
  expect(s.content).toMatch(/^[0-9a-f]{16}$/);
});
```

- [ ] **Step 2: Run them.** `npx vitest run apps/server/test/stamp.test.ts`. Expected: FAIL (the module doesn't exist).
- [ ] **Step 3: Implement.**
  - **`buildStamp`:**
    - take every file under the sources, sorted by its path from `repoRoot`, written with `/`;
    - hash `path + '\0' + text + '\0'` for each file with SHA-256, after replacing every `\r\n` in the text with `\n`;
    - `content` is the first 16 hex digits.
  - **`writeStamp.ts`:**
    - writes `JSON.stringify(buildStamp(REPO_ROOT))` to `web/apps/client/dist/version.json`;
    - exits 1 with `No built client in apps/client/dist: run npm run build first.` when `dist/index.html` is missing.
  - **The `build` script:** `npm run build -w @shackle/client && node scripts/check-no-dev-token.mjs && tsx apps/server/src/host/writeStamp.ts`.
- [ ] **Step 4: Run them again.** The stamp tests → PASS. Then `npm run build` and read `apps/client/dist/version.json`, expecting `{"protocol":2,"content":"<16 hex>"}`. Then `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add -- web/apps/server/src/host/stamp.ts web/apps/server/src/host/writeStamp.ts web/apps/server/test/stamp.test.ts web/package.json
git commit -m "feat(web): version.json in every build, for the host command's version check"
```

---

### Task 5: Online play through a host named in the link

**Files:**
- Modify: `web/apps/client/src/online/route.ts`, `web/apps/client/src/app.tsx`, `web/apps/client/src/ui/OnlineFlow.tsx`, `web/apps/client/src/ui/HowToPlay.tsx`
- Test: `web/apps/client/test/online.test.tsx` (a new `describe('host links')`)

**Interfaces:**
- Consumes: `defaultServerUrl(loc)` from `online/onlineClient.ts`.
- Produces (`route.ts`):
  - **The build's mode:** `type OnlineMode = 'off' | 'same' | 'hostOnly'`. `onlineMode(flag = import.meta.env.VITE_ONLINE): OnlineMode` reads `'0'` as off, `'host'` as hostOnly, and anything else as same. `onlineEnabled` doesn't change (true unless `'0'`).
  - **The link's host:** `type HostLink = { kind: 'none' } | { kind: 'host'; name: string; url: string } | { kind: 'bad' }`, read by `hostLink(search: string, pageHostname: string): HostLink`:
    - no `host` parameter → none;
    - otherwise the value is trimmed and lower-cased;
    - a quick-tunnel name (`/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/`) → `wss://<name>.trycloudflare.com/ws`;
    - `localhost:<port>` or `127.0.0.1:<port>` (port 1–65535) → `ws://<value>/ws`, but only when `pageHostname` is `localhost` or `127.0.0.1`;
    - anything else, the empty value included → bad.
  - **Where to connect:** `type OnlineServer = { kind: 'off' } | { kind: 'needHost' } | { kind: 'badHost' } | { kind: 'server'; url: string; host: string | null }`, chosen by `onlineServer(mode: OnlineMode, link: HostLink, loc: { protocol: string; host: string }): OnlineServer`, in this order:
    1. off → off;
    2. a bad link → badHost;
    3. a host link → server with `link.url` and `link.name`;
    4. none in hostOnly → needHost;
    5. none in same → server with `defaultServerUrl(loc)` and host null.
  - **The invite link:** `inviteLink(code, origin = location.origin, base?, host: string | null = null)` adds `?host=<host>` when there is one.
  - **App options:** `AppOptions.onlineMode?: OnlineMode`, which wins over `online?: boolean`, and `AppOptions.makeOnlineClient?: (url: string) => OnlineClient`.
  - **OnlineFlow:**
    - the prop `OnlineFlowProps.server: OnlineServer` replaces `enabled: boolean`;
    - it exports `HOST_NEEDED = "Online games run on the host's computer. Ask whoever is hosting for the game link, and open that."`;
    - it exports `BAD_HOST = "That link's host doesn't look right: ask your host to send the link again."`

- [ ] **Step 1: Write the failing tests**

```ts
describe('host links', () => {
  it('reads ?host= as a quick tunnel, whatever else the link carries', () => {
    expect(hostLink('', 'travnar.github.io')).toEqual({ kind: 'none' });
    expect(hostLink('?host=calm-river-1234', 'travnar.github.io'))
      .toEqual({ kind: 'host', name: 'calm-river-1234', url: 'wss://calm-river-1234.trycloudflare.com/ws' });
    expect(hostLink('?fbclid=IwAR0x&host=Calm-River-1234%20', 'travnar.github.io')).toMatchObject({ kind: 'host', name: 'calm-river-1234' });
    for (const bad of ['?host=', '?host=calm_river', '?host=a.b', '?host=-calm', '?host=evil.example%2Fx', '?host=localhost:8787'])
      expect(hostLink(bad, 'travnar.github.io'), bad).toEqual({ kind: 'bad' });
  });
  it('takes localhost:<port> only on a page from this computer', () => {
    expect(hostLink('?host=localhost:8787', 'localhost')).toEqual({ kind: 'host', name: 'localhost:8787', url: 'ws://localhost:8787/ws' });
    expect(hostLink('?host=127.0.0.1:8787', '127.0.0.1')).toMatchObject({ url: 'ws://127.0.0.1:8787/ws' });
    expect(hostLink('?host=localhost:0', 'localhost')).toEqual({ kind: 'bad' });
    expect(hostLink('?host=localhost:65536', 'localhost')).toEqual({ kind: 'bad' });
  });
  it('picks the server: none offline, the host from the link, or the page\'s own', () => {
    const loc = { protocol: 'https:', host: 'travnar.github.io' };
    const tunnel = hostLink('?host=calm-river-1234', 'travnar.github.io');
    expect(onlineServer('off', tunnel, loc)).toEqual({ kind: 'off' });
    expect(onlineServer('hostOnly', { kind: 'bad' }, loc)).toEqual({ kind: 'badHost' });
    expect(onlineServer('hostOnly', tunnel, loc)).toEqual({ kind: 'server', url: 'wss://calm-river-1234.trycloudflare.com/ws', host: 'calm-river-1234' });
    expect(onlineServer('hostOnly', { kind: 'none' }, loc)).toEqual({ kind: 'needHost' });
    expect(onlineServer('same', { kind: 'none' }, loc)).toEqual({ kind: 'server', url: 'wss://travnar.github.io/ws', host: null });
  });
  it('the invite link carries the host and nothing else from the address', () => {
    expect(inviteLink(CODE, 'https://travnar.github.io', '/HexTactics/', 'calm-river-1234'))
      .toBe(`https://travnar.github.io/HexTactics/r/${CODE}?host=calm-river-1234`);
  });
  it('the Pages build without a host: Play online says to ask the host for the link', () => {
    startApp({ onlineMode: 'hostOnly' });
    click('Play online');
    expect(screen.getByText(HOST_NEEDED)).toBeTruthy();
    expect(ScriptedSocket.made).toHaveLength(0);
    click('Back to title');
  });
  it('a room link with a host connects there, joins, and invites with the host', async () => {
    history.replaceState(null, '', `/r/${CODE}?fbclid=x&host=calm-river-1234`);
    answer = (m, s) => { if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(twoSeats(), 1) }); };
    startApp({ onlineMode: 'hostOnly',
      makeOnlineClient: (url) => new OnlineClient(url, { WebSocketImpl: ScriptedSocket as unknown as SocketCtor, storage: memory() }) },
      memory({ [NAME_KEY]: 'Ben' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    expect(ScriptedSocket.last().url).toBe('wss://calm-river-1234.trycloudflare.com/ws');
    expect((screen.getByLabelText('Room link') as HTMLInputElement).value).toBe(`${location.origin}/r/${CODE}?host=calm-river-1234`);
  });
  it("a link whose host can't be right says so and connects nowhere", () => {
    // /r/<CODE>?host=evil.example → BAD_HOST shown, no socket made, Back to title
  });
  it('leaving the room keeps the host in the address, so Play online uses it again', async () => {
    // As above. Then Leave room: location.search still has host=calm-river-1234.
    // Create room again: the new socket's url is the tunnel's.
  });
});
```

- [ ] **Step 2: Run them.** `npx vitest run apps/client/test/online.test.tsx -t "host links"`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`app.tsx`:**
    - `mode = o.onlineMode ?? (o.online === undefined ? onlineMode() : o.online ? 'same' : 'off')`;
    - `server` comes from `useState(() => onlineServer(mode, auto === null ? hostLink(location.search, location.hostname) : { kind: 'none' }, location))`;
    - `Title` gets `onPlayOnline` unless `server.kind === 'off'`;
    - OnlineFlow gets `server={server}` and a `makeClient` that calls `(o.makeOnlineClient ?? ((url) => new OnlineClient(url)))(server.kind === 'server' ? server.url : defaultServerUrl())`.
  - **`OnlineFlow.tsx`:**
    - every `props.enabled` becomes `server.kind === 'server'`;
    - the end-of-visit message is `UNAVAILABLE` for off, `HOST_NEEDED` for needHost (titled "Play online") and `BAD_HOST` for badHost (titled "Room link");
    - the lobby's link is `inviteLink(room.code, location.origin, undefined, server.kind === 'server' ? server.host : null)`.
  - **`HowToPlay.tsx`:** `ONLINE_TEXT` starts with "One player hosts game night from their own computer and sends everyone the link. ", and the rest stays as it is.
- [ ] **Step 4: Run them again.** The host-link tests → PASS. Then `npm test` → PASS: the existing online tests still pass with `online: true`.
- [ ] **Step 5: Commit**

```bash
git add -- web/apps/client/src/online/route.ts web/apps/client/src/app.tsx web/apps/client/src/ui/OnlineFlow.tsx web/apps/client/src/ui/HowToPlay.tsx web/apps/client/test/online.test.tsx
git commit -m "feat(web-client): online play through a host named in the link"
```

---

### Task 6: Pages or this computer: the version check

**Files:**
- Create: `web/apps/server/src/host/pages.ts`
- Test: `web/apps/server/test/hostPages.test.ts`

**Interfaces:**
- Consumes: `BuildStamp`, `sameStamp` and `STAMP_FILE` (Task 4).
- Produces:
  - **`pagesUrlFromRemote(remote: string): string | null`.** It handles a github.com remote in https, ssh or scp form, with a trailing newline trimmed. A repository named `<owner>.github.io` is served at the root.
  - **`pagesLink(pagesUrl: string, tunnelName: string): string`** gives `<pagesUrl>?host=<tunnelName>`.
  - **`fetchDeployedStamp(pagesUrl: string, fetchImpl: typeof fetch = fetch, timeoutMs = 10_000): Promise<unknown>`:**
    - it GETs `<pagesUrl>version.json?t=<Date.now()>`, with the timestamp to get past any cache;
    - it returns the parsed JSON;
    - it returns null for a non-OK answer, a body that isn't JSON, an error, or a timeout.
  - **`type HostMode = { kind: 'pages'; pagesUrl: string } | { kind: 'local'; why: string }`**, chosen by `chooseMode(pagesUrl: string | null, local: BuildStamp, deployed: unknown): HostMode`.
  - **The reasons:**
    - `NO_PAGES = 'This checkout has no GitHub Pages address, so friends load the game from this computer.'`
    - `PAGES_UNREADABLE = "Couldn't read the game's version from GitHub Pages (is it deployed?), so friends load the game from this computer."`
    - `PAGES_DIFFERENT = 'GitHub Pages has a different version of the game than this computer (push to main to update it), so friends load the game from this computer tonight.'`

- [ ] **Step 1: Write the failing tests**

```ts
it('finds the Pages address of a github.com remote', () => {
  for (const r of ['https://github.com/Travnar/HexTactics.git', 'https://github.com/Travnar/HexTactics',
    'git@github.com:Travnar/HexTactics.git', 'ssh://git@github.com/Travnar/HexTactics.git\n'])
    expect(pagesUrlFromRemote(r), r).toBe('https://travnar.github.io/HexTactics/');
  expect(pagesUrlFromRemote('https://github.com/Travnar/travnar.github.io.git')).toBe('https://travnar.github.io/');
  expect(pagesUrlFromRemote('https://gitlab.com/x/y.git')).toBeNull();
  expect(pagesUrlFromRemote('')).toBeNull();
});
it('the link is the Pages address with the tunnel as ?host=', () => {
  expect(pagesLink('https://travnar.github.io/HexTactics/', 'calm-river-1234')).toBe('https://travnar.github.io/HexTactics/?host=calm-river-1234');
});
it('reads the deployed version.json past any cache, and anything else is null', async () => {
  // fake fetch: the url matches /^https:\/\/travnar\.github\.io\/HexTactics\/version\.json\?t=\d+$/; a JSON answer → parsed
  // a 404 → null; an HTML body → null; a throw → null; never answering → null (timeoutMs 20)
});
it("plays from Pages only when its version is this computer's", () => {
  const url = 'https://travnar.github.io/HexTactics/';
  const local = { protocol: 2, content: 'abcdef0123456789' };
  expect(chooseMode(url, local, { ...local })).toEqual({ kind: 'pages', pagesUrl: url });
  expect(chooseMode(null, local, local)).toEqual({ kind: 'local', why: NO_PAGES });
  expect(chooseMode(url, local, null)).toEqual({ kind: 'local', why: PAGES_UNREADABLE });
  expect(chooseMode(url, local, { protocol: 2, content: '0000000000000000' })).toEqual({ kind: 'local', why: PAGES_DIFFERENT });
  expect(chooseMode(url, local, { hello: 1 })).toEqual({ kind: 'local', why: PAGES_DIFFERENT });
});
```

- [ ] **Step 2: Run them.** `npx vitest run apps/server/test/hostPages.test.ts` → FAIL.
- [ ] **Step 3: Implement** `pages.ts`. The timeout uses `AbortSignal.timeout(timeoutMs)`.
- [ ] **Step 4: Run them again.** The tests → PASS. Then `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add -- web/apps/server/src/host/pages.ts web/apps/server/test/hostPages.test.ts
git commit -m "feat(web-server): the host command's Pages version check"
```

---

### Task 7: Quick tunnels that restart

**Files:**
- Create: `web/apps/server/src/host/tunnel.ts`
- Test: `web/apps/server/test/hostTunnel.test.ts`

**Interfaces:**
- Produces:
  - **Reading the address:**
    - `tunnelUrlFrom(line: string): string | null` finds `https://<name>.trycloudflare.com` in a line of cloudflared's output. It never returns `api.trycloudflare.com`, the address cloudflared requests a tunnel from.
    - `tunnelName(url: string): string` takes the name out of that address.
  - **The tunnel process:** `type TunnelChild = { onLine(cb: (line: string) => void): void; onExit(cb: () => void): void; kill(): void }`.
  - **`keepTunnel(opts): { stop(): void }`**, where opts is `{ start: () => TunnelChild; onUrl: (url: string, restarts: number) => void; onGiveUp: (why: string) => void; urlTimeoutMs?: number; maxFailures?: number; restartDelayMs?: number; after?: (ms: number, fn: () => void) => () => void }`. The defaults are 60_000, 3, 2_000 and `setTimeout`.
    - It starts a tunnel and tells `onUrl` its address. `restarts` counts the tunnels that gave an address before this one.
    - A tunnel that ends is started again after `restartDelayMs`.
    - A tunnel that gives no address within `urlTimeoutMs` is killed, and its end counts as a failure.
    - After `maxFailures` failures in a row it calls `onGiveUp(GIVE_UP)`, where `GIVE_UP = 'cloudflared stopped 3 times in a row without starting a tunnel.'`.
    - `stop` cancels the timers, kills the tunnel, and starts nothing more.
  - **`waitUntilReachable(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 60_000, intervalMs = 2_000): Promise<boolean>`** is true at the first answer under 500. A Cloudflare error (5xx) or a throw means "not yet". It is false at the timeout. Each try is cut off at the time left (`AbortSignal.timeout`), so a request that never answers can't hold it past `timeoutMs`.
  - **`findCloudflared(env = process.env, runs = (cmd: string) => spawnSync(cmd, ['--version'], { stdio: 'ignore', windowsHide: true }).status === 0, platform = process.platform): string | null`** returns the first candidate that runs. The candidates are:
    1. `env.CLOUDFLARED`, if set;
    2. `cloudflared`;
    3. on win32 only, `C:\Program Files (x86)\cloudflared\cloudflared.exe`, then `C:\Program Files\cloudflared\cloudflared.exe`.
  - **`spawnTunnel(bin: string, port: number): TunnelChild`:**
    - it runs `cloudflared tunnel --no-autoupdate --url http://127.0.0.1:<port>` with `windowsHide: true`;
    - stdout and stderr are read as lines;
    - `kill` ends the process tree, which on Windows is `taskkill /pid <pid> /T /F`.
  - **`INSTALL_HELP`**, the text for a missing cloudflared:

```
cloudflared isn't installed. It makes game night's public link (free, no account).
Install it once:  winget install --id Cloudflare.cloudflared
then open a new terminal and run npm run host again.
Other systems: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
```

- [ ] **Step 1: Write the failing tests**

```ts
const BANNER = [
  '2026-12-14T19:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...',
  '2026-12-14T19:00:01Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |',
  '2026-12-14T19:00:01Z INF |  https://calm-river-1234.trycloudflare.com                                                 |',
];
it("finds the address in cloudflared's banner, never the api it asks", () => {
  expect(BANNER.map(tunnelUrlFrom)).toEqual([null, null, 'https://calm-river-1234.trycloudflare.com']);
  expect(tunnelUrlFrom('ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp')).toBeNull();
  expect(tunnelName('https://calm-river-1234.trycloudflare.com')).toBe('calm-river-1234');
});
// Fake children (a line emitter with exit and kill) and manual timers for `after`:
it('tells each address: the first, then a new one when the tunnel ends', () => {
  // child 1 prints address A → onUrl(A, 0); child 1 exits; the delay runs; child 2 prints B → onUrl(B, 1)
});
it('gives up when three tunnels in a row end without an address', () => { /* onGiveUp(GIVE_UP) once; no 4th start */ });
it('stops a tunnel that gives no address in time, and counts it as a failure', () => { /* urlTimeoutMs elapses → kill called */ });
it('stop ends the tunnel and starts no other', () => { /* stop() → kill; a later exit and the delay start nothing */ });
it('waits for the address to answer: a Cloudflare error or no answer is not yet', async () => {
  // fetch throws, then 530, then 404 → true (intervalMs 1)
  // always 530 → false (timeoutMs 30, intervalMs 5)
  // a fetch that never answers (it rejects only when its signal aborts) → false at timeoutMs 30
});
it('finds cloudflared where it is', () => {
  expect(findCloudflared({ CLOUDFLARED: 'D:/tools/cf.exe' }, (c) => c === 'D:/tools/cf.exe', 'linux')).toBe('D:/tools/cf.exe');
  expect(findCloudflared({}, (c) => c === 'cloudflared', 'linux')).toBe('cloudflared');
  const win = 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';
  expect(findCloudflared({}, (c) => c === win, 'win32')).toBe(win);
  expect(findCloudflared({}, (c) => c === win, 'linux')).toBeNull();
  expect(findCloudflared({}, () => false, 'win32')).toBeNull();
});
```

- [ ] **Step 2: Run them.** `npx vitest run apps/server/test/hostTunnel.test.ts` → FAIL.
- [ ] **Step 3: Implement** `tunnel.ts`. `spawnTunnel` is the only part without a unit test; Task 10 checks it against the real cloudflared.
- [ ] **Step 4: Run them again.** The tests → PASS. Then `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add -- web/apps/server/src/host/tunnel.ts web/apps/server/test/hostTunnel.test.ts
git commit -m "feat(web-server): quick tunnels that restart, for the host command"
```

---

### Task 8: `npm run host`

**Files:**
- Create: `web/apps/server/src/host/main.ts`
- Modify: `web/package.json`, adding `"host": "tsx apps/server/src/host/main.ts"`

**Interfaces:**
- Consumes:
  - `createServer` with `{ port, host: '127.0.0.1', staticDir, allowedOrigins, behindTunnel: true }` (Tasks 2–3);
  - `buildStamp` and `REPO_ROOT` (Task 4);
  - `pagesUrlFromRemote`, `fetchDeployedStamp`, `chooseMode` and `pagesLink` (Task 6);
  - `findCloudflared`, `spawnTunnel`, `keepTunnel`, `tunnelName`, `waitUntilReachable` and `INSTALL_HELP` (Task 7).

**Behavior, in order** (it is only glue: every decision is in a tested module):
1. **cloudflared:** `findCloudflared()`. If there's none, print `INSTALL_HELP` and exit 1.
2. **The Pages address:** `PAGES_URL` if set (ending in `/`). Otherwise `pagesUrlFromRemote(git remote get-url origin)`.
3. **The mode:** `chooseMode(pagesUrl, buildStamp(REPO_ROOT), pagesUrl === null ? null : await fetchDeployedStamp(pagesUrl))`. In local mode, print the reason, then run `npm run build` in `web/` with its output shown, and exit 1 if the build fails.
4. **The server:** `createServer` with:
   - `port: Number(PORT ?? 8787)` and `host: '127.0.0.1'`;
   - `staticDir`: the client's `dist` in local mode, and null in pages mode;
   - `allowedOrigins`: the Pages origin in pages mode, plus `ALLOWED_ORIGINS` (comma-separated);
   - `behindTunnel: true`.

   A port in use prints `Port 8787 is in use: is game night already running? Or set PORT to another port.` and exits 1.
5. **The tunnel:** `keepTunnel({ start: () => spawnTunnel(bin, port), onUrl, onGiveUp })`. In `onUrl`:
   - the link is `pagesLink(pagesUrl, tunnelName(url))` in pages mode, and `${url}/` in local mode;
   - `await waitUntilReachable(url)`;
   - print the banner below, with "It may take a minute to start working." when the address didn't answer in time;
   - the first time, unless `--no-open` was given, open the link in the default browser: on win32 `rundll32 url.dll,FileProtocolHandler <link>`, on darwin `open`, elsewhere `xdg-open`;
   - after a restart, print instead: `The tunnel restarted, so the link changed. Send your friends the new room link: players in a match take their seats back when they open it. A lobby has to be made again.`
6. **Stopping:** Ctrl+C (SIGINT), SIGTERM, SIGHUP or `onGiveUp` stop the tunnel and close the server, then exit with 0, or 1 after giving up with its reason.

The banner:

```
Game night is ready.
  <link>
Your browser opens it now. Choose Play online, create a room, and send your friends the room link from the lobby.
Keep this window open and this computer awake while you play. Ctrl+C ends game night.
```

In local mode a line goes under the link: `Friends load the game from this computer: <why>`.

- [ ] **Step 1: Write `main.ts`** and the `host` script.
- [ ] **Step 2: Check without cloudflared.** cloudflared isn't installed on this PC yet. `cd web && npm run host` prints `INSTALL_HELP` and exits 1.
- [ ] **Step 3: Check types and tests.** `npm run typecheck` and `npm test` → PASS.
- [ ] **Step 4: Commit**

```bash
git add -- web/apps/server/src/host/main.ts web/package.json
git commit -m "feat(web): npm run host starts game night from this computer"
```

- [ ] **Step 5: Checkpoint B.** Ask Travis to install cloudflared with `winget install --id Cloudflare.cloudflared`. Name the package, its source (Cloudflare's GitHub releases) and its size (look it up first from `winget show Cloudflare.cloudflared` and the installer's Content-Length). Carry on with Task 9 while waiting.

---

### Task 9: Pages plays online through host links; the README's "Game night"

**Files:**
- Modify: `.github/workflows/pages.yml`, `README.md`

- [ ] **Step 1: The workflow.**
  - Set `VITE_ONLINE: host`, with the comment `# GitHub Pages has no game server: online play goes to the host named in the link (?host=<tunnel name>).`
  - Change the top comment to: builds the browser game (single player, and online play through a host's link).
  - `npm run build` already writes `version.json` (Task 4).
- [ ] **Step 2: Check the Pages-style build here.** Run `BASE_PATH=/HexTactics/ VITE_ONLINE=host npm run build`. It passes, and `apps/client/dist/version.json` exists. Task 10 checks this build in the browser.
- [ ] **Step 3: The README.** Replace "Play online with friends" with **"Game night: play online with friends"**:
  1. **Once:** `winget install --id Cloudflare.cloudflared` (free, no account), then `cd web` and `npm install`.
  2. **Before game night:** `npm run host`. Your browser opens the game. Then Play online → Create room → Copy link → send it to your friends.
  3. **During:** keep the window open and the PC awake. Ctrl+C ends it.

  Then three short paragraphs:
  - **Where the game loads from.** Friends load the game from GitHub Pages, so their browsers remember names and settings. Only the room runs on your PC. If your PC has a different version of the game than Pages (unpushed changes), the command serves the game itself and says why.
  - **If the tunnel restarts.** The command prints a new link. Players in a match take their seats back by opening the new room link, but a lobby has to be made again.
  - **Without the tunnel.** On one home network, `npm start` and `http://<this PC's address>:8787` still work as before. `npm run dev:online` is unchanged.

  Also update "Host on GitHub Pages": the Pages site plays online through a host's link, and on its own its Play online explains how.
- [ ] **Step 4: Commit**

```bash
git add -- .github/workflows/pages.yml
git commit -m "build(web-client): the Pages build plays online through a host's link"
git add -- README.md
git commit -m "docs(web): game night in the README"
```

---

### Task 10: Check it end to end, and report

No new files. In the worktree, create `.claude/launch.json` (untracked, never committed) with three configs:
- `pages-preview`: `npx vite preview apps/client --base /HexTactics/ --port 4173`, from `web/`;
- `room-server`: `npm run start -w @shackle/server` with `ALLOWED_ORIGINS=http://localhost:4173,http://127.0.0.1:4173`, port 8787;
- `host`: `npm run host -- --no-open`, port 8787.

- [ ] **Step 1: All the checks.** `npm run typecheck`, `npm test` and `npm run build`.
- [ ] **Step 2: The Pages-style build against the room server, with no tunnel.**
  - Build with `BASE_PATH=/HexTactics/ VITE_ONLINE=host npm run build`, then start `pages-preview` and `room-server`.
  - Bare `http://localhost:4173/HexTactics/`: Play online shows `HOST_NEEDED`.
  - Player 1: `http://localhost:4173/HexTactics/?host=localhost:8787` → Play online → Create room. The Room link carries `?host=localhost:8787`.
  - Player 2: `http://127.0.0.1:4173/HexTactics/r/<CODE>?host=127.0.0.1:8787`. It's another origin, so another browser identity.
  - Add a computer seat, ready up and start. Play the first round.
  - Player 2 reloads in the middle of the match and takes the seat back.
  - Screenshots at 1280×720: the HOST_NEEDED panel, the lobby with the host link, and the match.
- [ ] **Step 3: Through the tunnel, once Travis has OK'd and installed cloudflared** (Checkpoint B). If he hasn't yet, note the steps as not done and carry on to Step 4.
  - **Pages mode against the local preview:** `PAGES_URL=http://localhost:4173/HexTactics/ ALLOWED_ORIGINS=http://127.0.0.1:4173 npm run host -- --no-open`.
    - The banner shows `http://localhost:4173/HexTactics/?host=<name>`.
    - Player 1 opens it. Player 2 opens `http://127.0.0.1:4173/HexTactics/r/<CODE>?host=<name>`.
    - Play the first round as in Step 2.
  - **A tunnel restart:** end cloudflared by its pid in the middle of the match.
    - The command prints the restart line and a new address.
    - Player 2 opens the room link with the new `host=` and takes the seat back.
  - **The fallback:** `PAGES_URL=http://127.0.0.1:9/ npm run host -- --no-open`.
    - It prints `PAGES_UNREADABLE`, builds, and shows `https://<name>.trycloudflare.com/`.
    - Player 1 plays there and player 2 at `http://localhost:8787/r/<CODE>`. Play the first round.
  - **Stopping:** stop the command, then check that `tasklist /FI "IMAGENAME eq cloudflared.exe"` lists nothing and port 8787 is free.
- [ ] **Step 4: The report to Travis.**
  - Send the screenshots with SendUserFile.
  - Say what was checked: the steps above, and the game-over path, which the automated online full-match test covers.
  - Ask him to have a friend on another network open a test link. This isn't blocking.
  - Then Checkpoint C.
