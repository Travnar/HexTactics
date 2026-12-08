# Shackle on the web: design

Date: 2026-12-08 · Requested by Travis · Status: draft for Travis's approval

Travis's decisions are marked **(Travis)**. Everything else is Claude's call, made under the standing instruction below. Travis can overrule any of it.

## 1. Intent

Shackle moves from a downloadable Godot game to a game that runs in the web browser. **The reason (Travis):** friends should be able to click a link and play together. Nobody installs anything, forwards ports or types in an IP address.

**Standing instruction (Travis):** Claude may make implementation calls without asking, guided by one principle: *make the game feel as close as possible to playing Heroscape digitally.*

What that principle covers, and what it doesn't:
- **Covered:** the experience of a tabletop skirmish game played with friends. A table you look down on, a battlefield of stacked hex terrain, figures standing on it, army cards laid in front of each player with order markers and wound counters on them, rolling physical dice, a d20 initiative roll each round, height and line of sight that you judge by looking, and the back-and-forth of friends taking turns. Genre mechanics are fair game, as the project has always allowed.
- **Not covered:** Heroscape's own names, units, card text, stats, maps, scenarios, art, logos or trade dress, even renamed or used as placeholders. This is the project's long-standing anti-goal ("original, not a copy"). It is also a hard limit on what Claude will build.

So the test for each decision is: *would this feel right to someone who has played the tabletop genre around a real table?* It is never: *does this match a specific product?*

**Success:** Travis sends a friend a link. They each open it, sit at the same table, draft armies and play a full match, and it feels like playing a hex-terrain miniatures game together. Playing against the computer works from the same page.

## 2. Goals, non-goals, anti-goals

**Goals**
- **A web version with feature parity.** Everything the Godot game does today works in the browser:
  - the rules: orders and the Feint, d20 initiative, movement with height and climb, facing, disengage strikes, combat dice, all 21 abilities, special attacks and the omen die, terrain (lava, ice, water, trees, boulders, mountains), shrines, coffers, large figures, carrying, flying;
  - the 23 cards, the presets, and both maps;
  - match settings (rounds, army points, draft style) and all three draft styles, including the turn draft;
  - the computer opponent;
  - online play for 2 to 8 seats, with teams, computer seats, dropping out and rejoining, the host's kick, and rematch;
  - the card table, drafting browser, large card, 3D dice, sounds and How to Play;
  - the map builder.
- **Play by link.** The host creates a room and gets a link such as `https://<site>/r/K7QF`. Anyone who opens it joins that room's lobby after typing a name. There are no accounts.
- **Play against the computer** from the same site. It runs entirely in the browser, with no server involved once the page has loaded.
- **The tabletop feel** described in section 7.
- **Secrets stay secret.** On the web anyone can open the browser's developer tools, so the server keeps the real match and sends each player only what that player may see. Hidden orders, the Feint, coffer contents and upcoming dice rolls never reach a browser that shouldn't know them.
- **Desktop browsers first.** It works in current Chrome, Edge, Firefox and Safari on a laptop or desktop with a mouse.

**Non-goals (for this design)**
- Accounts, friend lists, matchmaking, public room lists, chat, spectators, saved or resumed matches, replays, turn timers.
- Phones. Tablets are welcome if they happen to work, but they aren't tested or designed for.
- New rules, units or maps. This is a port. Balance stays as it is.
- Sharing custom maps between players beyond what the match itself needs. A room already sends its map to everyone (as the online design does today).
- Keeping the Godot version working or in step once the web version reaches parity.

**Anti-goals (failures even if it "works")**
- Copying Heroscape's names, units, card text, maps or look (section 1).
- Rules that behave differently from the C# rules during the port. Same seed, same commands, same events: a match must play out exactly as it would in the C# engine (section 9).
- Rules logic in the display code. The rules stay a pure library that the browser, the server and the computer opponent all share, as in the Godot design.
- A browser that is told hidden information it then merely declines to show.
- A computer opponent that cheats, by reading hidden orders or taking a different code path from a human.

## 3. Constraints

- **Architecture, carried over from every earlier design:** the rules are pure and deterministic for a given seed. Every player decision is a command and every outcome is an event. The computer uses the same commands and queries as a human. Nothing assumes two players. The combat-dice query is the single source of truth for dice counts. Art goes through one visual catalog, and timings live in one pacing table.
- **The data stays.** `data/cards.json`, `data/armies.json` and `data/maps/*.json` are loaded unchanged.
- **The C# engine is the reference, frozen.** About 5,500 lines of C# rules and AI, and 40-odd test files, describe the rules exactly. They stay in the repository while the port is under way. *Claude's call:* the reference is `main` at commit `472e0ba` (2026-12-07). No new rules, cards or AI work goes into C# or Godot from here on, and new features land in the web version only. Parity is judged against that commit and its recorded replays. The uncommitted Godot asset changes and the untracked abilities spec in the working tree aren't part of the reference. If Travis does change the C# engine during the port, the change is ported and the replays are recorded again.
- **Asset licenses.**
  - The KayKit figures, Kenney nature models, Poly Haven textures and the OFL fonts are CC0 or OFL, and fine on a public website.
  - The two Hunyuan-generated models (Linkward Guard, Ruinmaw) fall under Tencent's Hunyuan 3D 2.0 Community License, which does not cover use in the EU, the UK or South Korea. A public website can be opened from those places.
- **Tooling.** Node.js is not installed on Travis's machine today. Installing Node 22 LTS is the first step of the plan, and it asks Travis first.
- **Hosting costs money or has limits.** One small always-on process is enough (section 8).
- Commits follow the project's rules: conventional style, no `(ai)` scope, and no Claude attribution.

## 4. Approaches considered

**Language and engine (Travis chose A).**
- **A. Rewrite in TypeScript (chosen).** Rules, AI, server and client all in TypeScript, with Three.js for the 3D table. One language in the browser and on the server, so the same rules code runs in both. The page loads quickly. The cost is porting about 5,500 lines, made safer by the existing tests and by replay checks against the C# engine (section 9).
- **B. Keep the C# rules and compile them to WebAssembly.** No rewrite of the rules. But every player downloads a .NET runtime of several megabytes, every call between the rules and the 3D view crosses a JavaScript–C# boundary, and the server would need .NET too.
- **C. C# rules on a server, with a thin browser display.** No way to play the computer without a connection, and every highlighted hex is a round trip to the server.

**How online matches stay in step (Claude's call: the server is the authority).**
- **Server holds the match (chosen).** The server runs the rules, rolls the dice, runs the computer seats and sends each player their own view plus the events they may see. The old "every computer runs the whole match" lockstep can't keep secrets in a browser, and Travis's earlier acceptance of cheating was made for a downloaded game among friends. A link can travel further than friends, and the server-held design is not much more code in TypeScript, since the server runs the same rules package.
- **Lockstep, as in the Godot version.** Less server work, but every browser would hold every secret.

**How the 3D table is drawn (Claude's call: Three.js).**
- **Three.js (chosen).** Mature, small, loads the existing glTF models directly, with a large body of examples.
- **Babylon.js.** Equally capable, with more built in (physics, a GUI), but heavier, and the extra parts aren't needed.
- **A 2D board.** Simpler, but it loses the stacked-terrain, look-down-at-the-table feel that is the point.

## 5. Architecture

One repository, an npm workspace, everything TypeScript:

```
web/
├─ packages/rules/     pure TS: state, commands, events, rules, dice, data loading, views, drafts, map validation
├─ packages/ai/        pure TS: the computer opponent and drafters; depends on rules only
├─ packages/protocol/  message types shared by server and client; versioned
├─ apps/server/        Node: serves the site, runs rooms over WebSockets
└─ apps/client/        browser: Vite, Three.js, the screens and the 3D table
```

- **`rules`** is a line-by-line port of `src/Tactics.Rules`, kept recognisable so that each C# file has an obvious TS counterpart. It has no browser or Node dependencies. State is immutable. Applying a command returns the new state and its events. RNG is the same SplitMix64 generator, ported with `BigInt` or a pair of 32-bit halves, so the same seed gives the same rolls as C#.
- **`ai`** is a port of `src/Tactics.Ai`. It sees only a player view. It runs in the server for online computer seats, and in a Web Worker in the browser for offline play, so thinking never freezes the table.
- **`protocol`** defines every message between browser and server, with a protocol version checked on connect. The old `Tactics.Net` design (lobby, seats, sessions, hashes) is the model. Lockstep parts such as command numbering and state hashes are replaced by the server-held design.
- **`server`** is one Node process. It serves the built client as static files and accepts WebSocket connections. It holds rooms in memory (section 8). It uses no database: a restart ends running rooms, which is acceptable for casual play.
- **`client`** draws the table and the screens. It only shows what it is told. Offline, it runs a local "room" in the browser that implements the same interface as the server connection, so the match screen doesn't know or care whether it is online.

**Test runner:** Vitest for every package. **Builds:** Vite for the client, plain `tsc` or esbuild for the server. **UI framework for screens and overlays:** Preact with plain CSS, light enough for menus, the draft browser and the card rows. The 3D table is Three.js directly.

**Where it lives:** a new top-level `web/` folder in this repository. `src/`, `tests/`, `tools/` and `godot/` stay as they are until parity. Removing the Godot and C# code is a separate decision for Travis once the web version replaces it.

## 6. The rules port

- **Port, don't redesign.** Each rules and AI behaviour comes across as it is, bugs included. Any bug found is fixed in both engines or recorded, never silently changed in one.
- **Tests come across first.** Each C# test file becomes a Vitest file asserting the same things. A rules file is ported when its tests pass.
- **Replay parity (section 9)** is the final check that the two engines agree.
- **Data loading** keeps the same validation and error messages: the ability registry, map validator and card loader.
- **Player views:** `PlayerView.For` is ported exactly. Online, it is the only state a browser receives. Events are filtered per viewer in the same spirit: an event revealing a hidden order is sent only when the rules reveal it (section 8).
- **The balance tool** comes across as a Node script, so balance can be checked without .NET once the C# code is gone.

## 7. The tabletop feel

These are Claude's calls under the standing instruction. Each comes from asking what makes a hex-terrain miniatures game feel like itself around a real table.

- **A table, not a screen.** The battlefield sits on a wooden table under warm light, seen from a player's seat. The camera orbits, pans and zooms as in Godot, and starts behind your own start zone, as if you sat down on your side.
- **Terrain that looks built from pieces.** Each hex column shows layered sides, one visible layer per height level, with a slight bevel and seam between levels. It should look like stacked physical tiles, so height is counted by eye. Terrain pieces (trees, boulders, peaks) stand on top as models.
- **Figures on bases.** Each figure stands on a round base in its player's color with a facing notch. Squads read as several figures of one kind.
- **Your cards in front of you.** The army-card table from the Godot version is kept: your cards along the bottom edge, others' cards smaller down the side, order markers dropped onto cards, wound counters on them, and a large card on click.
- **Real dice.** Attack, defense, the omen die and initiative d20s are 3D dice thrown into a dice tray at the side of the table with simple physics. The result is decided by the rules before the throw, and the die is made to land on that face. This is how the Godot version did it, and it is the only honest way when the server rolls.
- **Sound.** The recorded table sounds (pieces set down, dice thrown, knocks) come across.
- **Seeing what a figure sees.** Hovering a target shows a line-of-sight line and the attack odds, as the Godot attack preview does. Holding a key drops the camera to the figure's eye level, the digital version of crouching down to look along the board. *(New, small, and in the spirit of the table.)*
- **Friends at the table.** Every player sees every move and every roll as it happens, each at their own pace. Names and colors label everything.

**The two Hunyuan models.** A public site can be opened from regions their license doesn't cover. *Claude's call:* the web version leaves them out. The Linkward Guard uses a KayKit figure, and Ruinmaw uses a placeholder built in code, until Travis provides or approves replacements. The models stay in `godot/` untouched.

## 8. Online play

**Rooms and links**
- Creating a room gives a short code from an unambiguous alphabet (no 0/O, 1/I) and a link `/r/<code>`. The host copies it with one click.
- Opening the link asks for a name, which the browser remembers, and joins the lobby. A room is closed to new joiners while a match is running, apart from players taking back their own seat.
- The link replaces the old address, port and room password. *Claude's call:* the password goes, since a link that only invited friends have is the shared secret. The code is 6 characters from a 31-character alphabet (about 900 million codes), and the server limits how quickly one connection can try codes, so links can't be guessed in practice.
- **Kick and a new link (Claude's call).** Kick removes the player and blocks that browser's token from the room. Because a kicked player could come back in a private window, or pass the link on, the host also has **New link**: it gives the room a fresh code, and the old link stops admitting anyone new. Players already in the room aren't affected. Kicking and then making a new link is the full lock-out.
- A room is deleted when its last human leaves, or after 30 minutes with nobody connected.

**The lobby** works as the online design describes today: seats (human, computer, closed), teams, the map, match settings, the turn draft under one per match, drafting your army, Ready, and Start. The host's lobby record lives on the server.

**During a match**
- A player sends a command. The server checks it with the rules, applies it, and sends each player their new view plus the events that player may see. A refused command goes back with the rules' reason, only to the player who sent it.
- **Pace: everyone watches together (Claude's call).** Each browser tells the server when its playback has caught up with the events it was sent. Before a computer seat acts, the server waits until every connected human has caught up, for at most 15 seconds, so nobody piles up a backlog of computer turns. Like friends at a table, the next move waits until everyone has seen the last roll. Human players act whenever they like, but their browser only lets them act once their own playback has caught up, as today. A player who has dropped out isn't waited for, and because no single client's pace counts, the host leaving changes nothing here.
- **Dropping out and getting back in (Claude's call).** If a player's connection drops, the computer takes over their seat, as now. The browser keeps a seat token, so reopening the link in the same browser puts them straight back. A player who lost their token (another device, a private window, cleared storage) joins the room as a newcomer and asks for their seat back. The host sees "Ana asks to take Seat 2" and approves or declines it. There is no name matching, so nobody can take over a seat just by typing its name.
- **The host leaving** no longer ends the match, because the server holds it. The next human in seat order becomes host. *(Claude's call: a server-held match makes this free.)*
- **Rematch** and **back to the lobby** work as they do today.

**Hosting.** The server is one Node process with no database. It needs an always-on host that supports WebSockets. *Claude's call:* the plan deploys it as a small container to a service such as Fly.io or Render, for about $0–5 a month. Travis creates the account (Claude doesn't create accounts). Until then, the plan's earlier stages run locally, and a free tunnel (for example `cloudflared`) can let a friend in for testing.

## 9. Verification

- **Ported tests:** every C# rules, AI and net test that still applies has a Vitest twin that passes.
- **Replay parity:** a small addition to the C# balance tool (or a new tool beside it) writes seeded AI-vs-AI matches to JSON, as setup, commands and events. The TS rules replay each match's commands from the same setup and must produce identical events and final state. Dozens of matches across both maps, 2 to 4 players, every draft style and a spread of armies must all match before the rules port counts as done. The TS AI should also choose the same commands as the C# AI given the same view and seed. Where it can't, because of floating-point or ordering differences, that is written down and checked by win rates instead.
- **The client:** the browser preview and automated browser checks drive a full match against the computer from the title screen to "Game over". Screenshots at 1600×900 and 1280×720 are looked at.
- **Online:** an automated test starts the server and connects several headless clients. They play a full match with a computer seat, a drop and rejoin, and a turn draft. A check confirms that no message to a player ever contains another player's hidden orders or Feint.
- **Balance:** the Node balance script gives win rates in line with the C# tool's last calibration.

## 10. Order of work

Each stage ends in something that runs.

1. **Tooling and the rules port.** Install Node (asking first), set up the workspace, port the rules with their tests, and pass replay parity.
2. **The computer opponent port**, with its tests and parity (or win-rate) checks, plus the Node balance script.
3. **The table in the browser.** Single player against the computer: match settings, draft, orders, turns, 3D board, figures, dice, cards, sounds, How to Play. This is the first build Travis plays.
4. **Online rooms.** The server, links, lobby, server-held matches, dropping out and rejoining, rematch, the turn draft online.
5. **Going live.** Deploy to a host Travis sets up, and play by link.
6. **The map builder** in the browser.

## 11. Left to the builder

- Exact package names, file layout inside each package, and the message format, within section 5.
- The 3D look within section 7: materials, lighting, the dice physics approach, and the tile-layer bevel.
- How offline AI thinking is spread over a Web Worker.
- The room-code length and the idle timeout's exact value.
- The hosting service, within section 8.
- Which Godot-only dev options (match scripts, autoplay, speed) have web equivalents. Some form of headless autoplay is needed for the checks in section 9.
