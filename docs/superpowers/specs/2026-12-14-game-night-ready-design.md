# Shackle, game-night ready: design

Date: 2026-12-14 · Requested by Travis · Status: approved by Travis, 2026-12-14

Travis's decisions are marked **(Travis)**. Everything else is Claude's call, made under the standing instruction in section 1. Travis can overrule any of it.

## 1. Intent

Travis asked to turn his spare Claude usage into real progress: *"make this project a complete product as a 'Heroscape-like' web game with built in logic"*, naming better models, better UI/UX and more cards as examples.

**What "complete" means (Travis): game-night ready.** He chose it over a "big content library". It is the evening the game is for:

> Travis opens the site from his own PC, clicks **Play online** and pastes the link into the group chat. Three or four friends open it on their laptops, type their names and land in his lobby. It's Sam's first game, so the site offers a short guided match first, or tips during the real one. They each draft an army from four factions, pick one of six maps, and play for 30 to 60 minutes. Every unit looks like its own miniature. The board looks like real tabletop terrain. It's always clear whose turn it is and what you can do. Then: **Rematch**.

**Why:** friends click a link and play together, with nothing to install (the web version's founding reason, 2026-12-08). The game already enforces every rule, so "built-in logic" is done. What's missing is the experience around the rules: how it looks, how a newcomer learns it, enough content to stay fresh, and a link that works from anywhere.

**Standing instruction (Travis, 2026-12-08):** Claude makes implementation calls, guided by *"make it feel as close as possible to playing Heroscape digitally"*. That covers the tabletop feel and the genre's mechanics. It never covers Heroscape's (or any game's) names, units, card text, stats, maps, art or trade dress, even renamed or as placeholders.

## 2. Where it stands (checked 2026-12-14)

- **Built, on `main`:** stages 1–3 of `docs/superpowers/specs/2026-12-08-web-version-design.md`. These are the TypeScript rules (all 21 abilities), the computer opponent, and the 3D table for single player. Single player is live at https://travnar.github.io/HexTactics/.
- **Built, not merged:** Stage 4, online rooms, on branch `web/stage4-online` (16 commits ahead of `main`).
  - Its last "final fix wave" is still uncommitted in the working tree: 16 web files plus `web/apps/server/test/finalFixes.test.ts`, written 2026-12-09.
  - The ledger is `.superpowers/sdd/2026-12-09-web-stage4-online/progress.md`. Its last line, "Final fix wave: dispatched", shows the wave was never reviewed.
  - With those changes, `cd web && npm test` passes: 83 files, 1,033 tests, and the ported-test counter is OK.
- **Not done:** Stage 5 (hosting) and Stage 6 (the map builder in the browser).
- **Gaps against the evening above:**
  - **Figures.** 22 of the 23 cards share 6 KayKit "Adventurers" bodies (chunky, toy-like), told apart by tint and hand items. Ruinmaw is a primitive built in code. The two custom Hunyuan figures from the Godot version are left out of the web version because of their license.
  - **Board.** The stacked, bevelled tile columns and photo textures work, but the board reads flat and plain. The figures are hard to tell apart, and the default camera leaves much of the screen as empty table.
  - **Interface.** It works in a consistent dark-fantasy theme, but:
    - whose turn it is, and what to do next, are small text in the top bar;
    - there is no initiative order on screen;
    - card names are cut off ("Master Grell, the…");
    - the log is small;
    - the dice tray's panel holds space when idle.
  - **Learning.** How to Play exists. There is no guided match and there are no in-game tips.
  - **Content.** 23 cards in 2 factions (Ironbound, Unfettered), 2 maps (Chainridge, Emberfrost Pass, both with 4 start zones), and one way to win.
  - **Page weight.** The built site is 25 MB. The logo PNG alone is 3 MB.

## 3. Decisions

1. **Finish line: game-night ready (Travis)**, over a big content library. Content grows to about 4 factions, about 40 cards and 6 maps. Polish and learning come before volume.
2. **Figures: real miniatures (Travis)**, over better cartoon figures.
   - Every unit gets its own detailed figure, like a pre-painted plastic miniature, on a base in its player's color.
   - The figures don't walk. They slide or hop from hex to hex as if moved by hand, and tip over when destroyed.
   - They are made on Travis's PC: an image generator draws each figure, an image-to-3D tool turns the drawing into a model, and Blender cleans it up.
   - Every tool's license must allow a public website. The Hunyuan tool behind the Godot figures does not.
   - The work starts with a three-unit pilot that Travis judges.
3. **Interface: dark fantasy, finished (Travis)**, over reviving the shelved 90s restyle (`.superpowers/brainstorm/visual-style.html`). It keeps today's iron-and-parchment theme and finishes it, so the miniatures are the star.
4. **Hosting: Travis's own PC (Travis)**, over Render's free tier or Fly.io.
   - Before game night he runs one command. A free tunnel gives a public link that lasts until he stops it.
   - There's no account and no cost. The link changes each time, and the PC stays on during play.
   - Claude's call within this: friends load the game itself from the permanent Pages address, and only the room connects to Travis's PC, so browsers remember players between nights (slice 1).
5. **Build order: foundation, then look, then learning, then content.** Claude's pick, which Travis accepted. Section 6 gives the alternatives.
6. **Game night is 4 to 5 players (Travis).**
   - Today's two maps seat at most 4, with one start zone per player, while rooms allow 8 seats.
   - So the new maps seat up to 6, the screen fits 4 opponents' cards, and performance is judged with 5 armies on the table.
   - Travis didn't say whether they play in teams. Claude's call: free-for-all comes first, and maps also place start zones so teammates can sit side by side for 2 vs 2 or 3 vs 2.

## 4. Goals, non-goals, anti-goals

**Goals**
- The evening in section 1 works end to end on Travis's PC, through the tunnel, with friends on other networks.
- **Every unit has its own miniature.** That is all current units and every new one. Card art comes from the same figures.
- **The board looks like built tabletop terrain** and uses the screen. The figures read at a glance.
- **The interface is finished and clear.** At every moment the screen says whose turn it is and what that player can do.
- **A newcomer learns the game in about ten minutes**, from a guided match that runs the real rules.
- **Content:** two new factions (about 20 cards, about 40 in all) and four new maps (six in all), each playable by the computer opponent.
- **Five players work everywhere:** maps, lobby, the card rows on screen, pacing and performance.
- Every slice ends green and playable, and Travis sees screenshots of it.

**Non-goals**
- Accounts, matchmaking, public room lists, chat (friends are on voice), spectator features beyond today's, saved or resumed matches, replays, turn timers, phones.
- An always-on public server. Travis chose his own PC; Render or Fly.io stay possible later.
- Balance tuning beyond a sanity run. Travis: don't chase it.
- Any change to the C# engine, the Godot project, or the reference data the C# engine reads (section 5).

**Anti-goals (failures even if it "works")**
- Copying any existing game's names, units, card text, maps, art or trade dress. This includes image-generation prompts that name existing games, products, artists or franchises.
- Shipping an asset whose license doesn't allow a public website. The repository is public, and GitHub Pages serves the game publicly.
- Rules logic in display code. The guided match and tips drive the real rules and never fake them.
- A heavier or slower game than friends' laptops can run.
- Breaking what works today: offline play, online rooms, the Pages site, the test suite and the ported-test counter.

## 5. Constraints

- **Architecture (from every earlier design):**
  - The rules are pure and deterministic for a seed.
  - Every decision is a command, and every outcome is an event.
  - The computer uses the same commands and queries as a human.
  - Nothing assumes two players.
  - The server holds online matches, and each player is sent only what that player may see.
  - Art goes through the visual catalog (`web/apps/client/src/table/visualCatalog.ts`), and timings through the pacing table.
- **The C# reference stays frozen**, and so do its data and replays.
  - `src/`, `tests/`, `tools/Balance`, `godot/` and the files the C# engine reads (`data/cards.json`, `data/armies.json`, `data/maps/*.json`) are not changed.
  - The ported-test counter and the replay-parity tests keep passing unchanged. The C# AI drafter's recorded picks depend on the exact card pool, so adding cards to the reference file would break them.
  - New cards, armies and maps therefore live in **web-only data that extends the reference data**. The game loads both. The parity tests load the reference pool only.
  - New rules and abilities are TypeScript only, with `[web]` tests.
- **The machine:** Windows 10, an RTX 2080 Ti with 11 GB, Blender 5.3 (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`), the CUDA 12.4 toolkit at `C:\Tools\cuda124`, and about 160 GB free. Every tool must fit in 11 GB of video memory. `C:\Tools` already holds Hunyuan3D-2 and TripoSR.
- **Asking first:**
  - Ask Travis before each download or install: name the file, its source and its size.
  - Ask before each merge and each push. A push to `main` redeploys the public Pages site.
  - Ask before deleting files Claude didn't make.
- **Commits:**
  - Conventional style: `feat(web-client): …`, `feat(rules): …`, `feat(figures): …`, `docs: …`.
  - Never an `(ai)` scope; use `opponent`.
  - No Co-Authored-By trailer and no "Generated with Claude Code" line.
  - Files are staged by explicit path, never with `git commit -a`.
- **Leave alone:** the `godot/project.godot` edits, the untracked `docs/superpowers/specs/2026-12-03-unit-abilities-design.md`, `godot/assets/generated/*_0.png(.import)`, and `.import`/`.uid` churn.
- **Godot runs** (if any are needed) pass `--audio-driver Dummy`; windowed runs add `--position -10000,-10000`.
- **Asset licenses** are recorded in `CREDITS.md`, with each figure's tool versions.
- **Tool licenses, read strictly (Claude's call).** Travis's rule is that a tool's license must allow a public website. It applies to every component a tool runs, not just the tool's headline license.
  - Every component must be licensed for making this game's assets.
  - A component licensed for "research or evaluation only", or for non-commercial use only, is out. Such licenses don't cover making a game, free or not.
  - The builder checks each component's license before running it, and records it in the figure manifests.

## 6. Approaches

**Build order (Claude's pick, option 1).**
1. **Foundation, then look, then learning, then content (chosen).** Each slice makes game night better on its own. The look and the learning are what a new friend notices first. New units then come out of a figure workshop that already works, so no figure or card art is made twice.
2. **Content first, with the stock figures, and the look later.** Dropped. Every new unit would need its figure and card art made twice, and the look is Travis's main complaint.
3. **One faction at a time**: each slice a whole faction with figures, cards, abilities, AI and a map. It feels good per slice, but the board, interface and onboarding wait until the end, and a friend who joins midway meets the old look.

**Figures (Travis chose real miniatures).**
- **Real miniatures from a local workshop (chosen).** Each unit is unique and closest to a real tabletop. It costs installs, graphics-card time, and quality that varies (hence the pilot and its gate).
- **Better cartoon figures** from more free model packs (KayKit, Quaternius): reliable and animated, but still toy-like, and some units would still share a body. This is the fallback at the pilot gate.

**Tools for the workshop (Claude's call; the builder confirms on this PC).**
- **Image to 3D:**
  - **TRELLIS** (Microsoft, MIT license) is the first choice for the **shape**. Community Windows builds report running in half precision on 8–12 GB.
    - Its own textured export runs two research-only components: **nvdiffrast** (NVIDIA's license: research or evaluation only) and **diff-gaussian-rasterization** (Inria's license: the same). Under section 5's strict reading those are out.
    - So the workshop paints each figure's texture itself, in Blender. Blender is GPL, and what it renders and bakes is ours.
    - The texture comes from projecting the concept image onto the model and filling the hidden sides, or from baking TRELLIS's own mesh colors if they can be had without those two components. The builder verifies which works.
    - This makes the pilot gate a real test, not a formality.
  - **TripoSR** (MIT, already installed) is the fallback. It is weaker.
  - **Hunyuan3D-2** is already installed and gave the best results so far, but its license excludes the EU, the UK and South Korea. It is used only if Travis decides so at the pilot gate.
  - **Pixal3D** (MIT) needs far more memory than 11 GB.
- **Image generator:** a local model whose license allows using its output in a public game. **SDXL** (CreativeML Open RAIL++-M) runs comfortably on 11 GB. **FLUX.1 [schnell]** (Apache 2.0) follows prompts better but is heavy for this card. FLUX.1 [dev] is non-commercial, so it is out. Builder's call within the license rule.

**Hosting (Travis chose his own PC).**
- **Own PC with a Cloudflare quick tunnel (chosen):** free with no account, but the link changes each session. The game itself loads from Pages (slice 1).
- **Render's free tier:** a permanent link, but it sleeps when idle and its processor is weak for computer seats.
- **Fly.io at about $2 a month:** always on, but needs a card.

**Interface (Travis chose dark fantasy, finished).** The alternative was the 90s hybrid (Win98-style windows in stone and parchment): more playful, but louder over realistic miniatures, and a rebuild of every screen.

## 7. The slices

Each slice gets its own plan (superpowers:writing-plans) and is built and reviewed on a branch. It ends with the checks in section 9 and a report to Travis with screenshots. It merges into `main` only with Travis's OK. Slices 6 and 7 may swap if the figure workshop is slow.

### Slice 1: online play, landed and hostable from Travis's PC

1. **Finish Stage 4.**
   - Review the uncommitted fix wave against its ledger (items I1, M1, M2, M3, M7 and M8), fix what the review finds, and commit it on `web/stage4-online`.
   - Then merge `web/stage4-online` into `main`, asking first.
2. **One command for game night** (its name is the builder's call, for example `npm run host`), Windows first. It:
   - builds the client for online play (no Pages base path) if the build is missing or stale;
   - starts the room server on `127.0.0.1` only;
   - starts a Cloudflare quick tunnel to it (`cloudflared tunnel --url http://127.0.0.1:8787`) and reads the `https://….trycloudflare.com` address from its output;
   - opens the game in Travis's browser in a way that makes the invite links he copies carry the tunnel's address (item 5). Today they use `location.origin`, which would be `localhost`;
   - stops everything on Ctrl+C.

   `cloudflared` is installed once, with Travis's OK (for example `winget install Cloudflare.cloudflared`). If it's missing, the command says how to install it.
3. **Hardening for a public address.** These items were deferred from the Stage 4 review to "public hosting":
   - `X-Content-Type-Options: nosniff` on every response;
   - a WebSocket Origin check;
   - per-address limits keyed on the tunnel's `CF-Connecting-IP` header, trusted only in tunnel mode;
   - caps on rooms per address, sockets per address and rooms in total.
4. **"Game night"** gets a short section in `README.md`: install once, run the command, send the link, keep the PC awake.
5. **Friends load the game from the permanent Pages address, and only the room runs on Travis's PC (Claude's call).**

   **Why.** A quick tunnel's address changes every session, and a browser keeps its storage per address. A game served from the tunnel would forget, every game night:
   - names and settings;
   - which tips were seen and whether the guided match was done;
   - seat tokens, so after a tunnel restart nobody gets their seat back without asking the host.

   It would also download 25 MB or more through Travis's home connection, for every player, every time. Pages has a fixed address and a fast CDN.

   **How:**
   - **The invite link** is the Pages address with the room code and the tunnel's address in it, for example `https://travnar.github.io/HexTactics/r/K7QF?host=calm-river-1234`. The format is the builder's call.
   - **The Pages build** turns online play on. When a link names a host it connects to `wss://<host>.trycloudflare.com/ws`. It accepts only tunnel hosts, plus `localhost` in development. Opened without a host, **Play online** explains that online games run from a host's PC and asks for the host's link.
   - **The server** accepts WebSocket connections from the Pages origin and from its own.
   - **The host command** opens the Pages address with its tunnel in it, so Travis's own browser keeps its storage too.
   - **Version check.** The host command checks that the deployed Pages build speaks the server's protocol version, for example from a small version file in each build. If it doesn't (for example before Travis has pushed the work), the command falls back to links served from the tunnel itself, and says why.
   - **A tunnel restart mid-match** keeps the room, which lives in the server process. Travis shares the new link, and each browser takes its seat back with its stored token.

**Done when:**
- the online full-match test and every other test pass;
- a match plays through the tunnel in two separate browser profiles, both from the Pages-style link and from the fallback;
- Travis is asked to have a friend on another network open a test link. This isn't blocking.

### Slice 2: the figure workshop and a three-unit pilot

**The workshop** lives in `tools/figures/`: Python, run headless, with each step re-runnable and cached.
1. **Concept images.**
   - One style guide for every unit: *a pre-painted plastic tabletop miniature, full body, standing, three-quarter view, plain light background, even studio light*. Each unit adds its own description in Shackle's chains-and-iron tone. Units of one faction share a palette and motifs.
   - Prompts never name existing games, products, artists or franchises.
   - Several candidates are made per unit, and Claude picks the clearest silhouette and readable pose.
2. **Image to 3D** with the tool from section 6, for the shape.
3. **Blender clean-up and paint** (headless `bpy`):
   - remove floaters and any generated ground or base;
   - stand the figure upright, facing forward;
   - scale it to its size class (hero, squad member, large);
   - reduce it to a triangle budget;
   - unwrap it and paint its texture as section 6 describes, then downsize and compress the texture;
   - export a compressed `.glb` into the client's public assets.
4. **Card art.** Blender renders each figure's card portrait offline, a better and lighter image than today's runtime portraits. The draft screen then loads small images, not every model. The runtime portrait renderer stays as a fallback.
5. **Review sheets.** Each figure gets a turntable contact sheet: Claude checks it, and Travis sees it at the pilot.
6. **A manifest per figure:** prompt, seed, tools and versions, licenses. `CREDITS.md` is generated from the manifests.

**Budgets (a starting point; the builder tunes them):**
- about 8–12k triangles for a single-hex figure, and up to 25k for a large one;
- a 512–1024 px texture;
- about 0.5 MB per unit, loaded only for the units in the match.

**The game side:**
- **Static miniatures:** no skeleton.
  - A move slides along the path with a small hop per hex, turning to face.
  - An attack is a short lunge toward the target.
  - A hit is a shake and a red flash.
  - A death tips the figure over and fades it.
- The models go through the visual catalog. Units without a new figure keep their KayKit model, so the game works at every step.

**The pilot:**
- Warden Halveth (a hero), Gaol Sentinels (a squad, with 1–2 sculpt variants), and Ruinmaw (a large figure, rebuilt with licensed tools).
- Travis gets screenshots of them on the table and on their cards, and their contact sheets.

**The gate (Travis):**
- carry on to every unit;
- adjust the style and rerun the pilot;
- or fall back to better cartoon figures.

If no licensed tool gives good figures on this PC, Claude stops and brings Travis the choice: Hunyuan3D-2 with its license limits, or the fallback.

### Slice 3: every unit's figure, and a richer board

- **Figures** for the 20 remaining current units, plus updated card art for all 23.
- **Scale and camera.**
  - Size figures against hexes the way tabletop miniatures stand on them.
  - The default camera frames the board to fill the open table, and starts behind your own start zone as today.
- **The board as built terrain.**
  - Each terrain type gets a richer top surface with per-tile variation.
  - Tile edges get a molded look.
  - Water and lava get better surfaces.
  - Terrain pieces (trees, boulders, peaks) are remade in the same painted-miniature style through the workshop, or chosen to match it.
  - Warm light with soft shadows.
  - A battle-mat edge on the wooden table.
  - Rule-free decoration only goes off the board, so nothing on a hex looks like it blocks movement or sight when it doesn't.
- **Performance (Claude's call: friends' machines are unknown).**
  - **The baseline** is a laptop with integrated graphics (a recent Intel Iris Xe or Apple M-series class) in current Chrome, Edge, Firefox or Safari. At 1080p it holds 60 frames a second on **Graphics: Low**, with five armies on the table (about 40 figures). Figures get a simpler version for when they're small on screen if that's needed.
  - **Graphics** picks Low or High from a short frame-time check on first start, and the player can change it.
  - **Budgets** (triangles, textures, shadows, effects) are set for the baseline, with High adding on top.
  - **Checking.** This PC (a desktop RTX 2080 Ti, Windows) can't measure a laptop or run Safari. The builder checks Low here with a reduced render scale. Travis is asked to have a friend open a test link at the end of slices 1 and 3; this isn't blocking.
- **The logo** becomes a compressed image; today it's a 3 MB PNG.

### Slice 4: the interface, finished

Dark fantasy, finished. These goals come from today's screens:
- **Whose turn and what to do next:** large, in the acting player's color and name, with one plain instruction (for example, "Move Warden Halveth, or attack"). It updates on every step.
- **The round's order:** a strip showing the initiative roll and the order markers as they're revealed.
- **The board uses the screen.** Less dead table. The dice tray takes space only while dice are rolling.
- **Readable cards:**
  - full names and larger stats;
  - hover to enlarge;
  - the other players' cards legible, for up to 4 opponents at 1280×720 (and 7 still usable);
  - wounds and order markers clear at a glance.
- **Combat results said plainly**, for example "3 skulls against 1 shield: 2 wounds". The log is larger and grouped by activation.
- **One frame and type system** across every screen: title, match settings, draft, lobby, match, result, pause, settings, How to Play. There is also gentle motion for state changes: banners, card lifts, markers flipping.
- **Responsive** from 1280×720 to 2560×1440. There's a text-size option, and the player colors work for color-blind players.
- **The logo.** The subtitle on Travis's logo reads "The Realm of Battle". That is also the name of a Games Workshop gameboard line, so under the originality rule it should change. It's Travis's art, so his call (section 10).

**Done when** there are before-and-after screenshots of every screen at 1280×720 and 1600×900.

### Slice 5: learning the game

- **A guided first match**, about ten minutes against the computer, on a small board with two small fixed armies.
  - It teaches, in order:
    1. placing orders and the Feint;
    2. the initiative roll;
    3. moving and climbing;
    4. height in combat;
    5. attacking and defending;
    6. one special ability;
    7. winning.
  - It runs the real rules on a fixed seed, so the dice teach the intended lesson.
  - Each step shows a prompt and highlights the relevant hexes, cards or buttons. Only the step's intended commands are allowed until the step is done, and then play opens up.
  - Offered on the title screen, and in the lobby to anyone who hasn't finished it.
- **Tips in your first real matches.** The first time something happens, such as a height bonus, a disengage strike, a shrine or a Feint, a short tip explains it. Tips can be dismissed and turned off, and they are stored in the browser.
- **How to Play** is rewritten shorter, with pictures rendered from the game.

### Slice 6: four new maps

- Six maps in all.
  - **Each new map seats up to 6**, with 6 start zones, so all four suit a 4- or 5-player night.
  - The start zones are placed so that teammates can sit side by side.
  - The two current maps seat 4. They get web-only 6-seat versions where their layout allows; the reference files stay as they are.
  - The sizes vary: one tighter map for 2 to 3 players and one large one for 5 to 6.
  - Each has its own character: height, chokepoints, water and lava, shrines and coffers.
- **Match length.** A 5-player match should still fit an evening. Match settings suggest an army size by player count, so a 5-player match lands near an hour. The exact values are the builder's call, from autoplay timings.
- They use existing terrain and features only. A new terrain rule would be a slice of its own.
- Names and layouts are original. A map gets a preview picture in match settings and the lobby.
- The computer plays a full match on every map in the checks.

### Slice 7: two new factions

- About 20 new cards (about 40 in all), in two factions of about 10.
  - Each faction has its own identity in Shackle's world.
  - Each brings 3–5 new abilities drawn from the genre's staples in `.claude/skills/feature-sprint/references/backlog.md`: auras, a commander's order, burning, strike back, multi-shot, healing, summoning, swimming, and others.
- **Starting concepts** (working names; the builder checks that no name collides with an existing game's faction or unit before using it):
  - **The Drowned:** the gaol's flooded lower cells. The chained dead and what drowned with them. Slow and hard to kill. They move through water, drag enemies, and unnerve the living.
  - **The Forgebound:** the smiths and chain-forged constructs who make the Shackle's iron. Heavy armor, slow, mending, and molten-iron area attacks.
- **Every new ability** gets:
  - rules tests first;
  - the computer opponent using it;
  - card text in the game's voice;
  - an entry in How to Play.
- **Every new unit** gets a figure from the workshop.
- **Balance:** after each faction, run the Node balance script once and log the win rates. Don't tune past obvious outliers (Travis: don't chase it).

### Slice 8: if tokens remain, in this order

1. **The map builder** in the browser (Stage 6 of the web design).
2. **Music and ambience:** original, or under a license that allows a public website, with a volume setting.
3. **More ways to win**, as an optional scenario per map, for example holding marked hexes.

## 8. Left to the builder

- **Workshop:** exact tools and versions within the license and memory rules; prompt wording and unit descriptions; triangle and texture budgets within the page-weight goal; squad sculpt variants.
- **Game side:** the static-figure motion details and timings (in the pacing table).
- **Hosting:** the host command's name and how it finds `cloudflared`; the limits' values.
- **Data:** the layout of the web-only data files, within section 5's rule.
- **Content:** map layouts and names; card stats, points and ability details within the faction concepts; the guided match's script and wording.
- **Interface:** the exact layout and visual design of each screen, within slice 4's goals and the dark-fantasy theme.

## 9. Verification (every slice)

- `cd web && npm test` (every test, plus the ported-test counter), `npm run typecheck` and `npm run build`.
- A full match against the computer in the browser, from the title screen to "Game over", and the autoplay check on every map.
- The online full-match test. From Slice 1 on, a match through the tunnel.
- Screenshots at 1280×720 and 1600×900 of what changed, looked at, and sent to Travis.
- New rules are written test-first. The computer must use each new ability in at least one test.
- Workshop output: every figure's contact sheet is reviewed before its model is committed.

## 10. Open items for Travis (none block slice 1)

- **The logo's subtitle** (slice 4). Keep it, or replace it with a line of our own, for example the working title "Champions of Shackle"?
- **Merges, pushes and downloads**, asked at each point.
- **The pilot gate** at the end of slice 2.

## 11. Risks

- **Figure quality varies.** The pilot and its gate cover this. Claude rejects weak results from the contact sheets and makes more candidates.
- **TRELLIS may not install or fit on Windows with 11 GB.** Time-box the setup, then try the fallbacks in section 6, then go to Travis.
- **The tunnel** has no uptime promise and a new address each session. Document this; a permanent host stays possible later.
- **Version skew.** Pages deploys from `main` on push, while Travis's server runs his local checkout. A protocol mismatch is caught by the host command's version check and by the existing "This page is out of date" refusal. The fallback link (served from the tunnel) always matches.
- **License surprises inside tools.** A tool's components may carry stricter licenses than the tool itself (TRELLIS's texture step is the known case). The builder checks every component before running it, per section 5.
- **Page weight grows** with figures. Budgets, compressed formats, offline card art and per-match loading keep it down.
- **Two data sources** (the reference and web-only data) could drift. The game loads both through one loader, with a test that every card, map and army id is unique across them.
