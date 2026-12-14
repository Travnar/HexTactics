# HexTactics (working title: Champions of Shackle)

An original turn-based tactics game on stacked 3D hex terrain, built with Godot 4.7 (.NET) and C#.

- Design: `docs/superpowers/specs/2026-12-03-champions-of-shackle-design.md`
- Build plan: `docs/superpowers/plans/2026-12-03-first-playable-prototype.md`

## Layout

| Folder | What it is |
|---|---|
| `src/Tactics.Rules` | Pure C# game rules (no Godot). Deterministic, seeded. |
| `src/Tactics.Ai` | Computer opponent. Uses only the public rules API. |
| `tests/` | xUnit tests for rules and AI. |
| `data/` | Unit cards, armies and maps as JSON. |
| `godot/` | The Godot project: rendering and input only. |

## Requirements (Windows)

1. [.NET SDK 8](https://dotnet.microsoft.com/download) or newer.
2. Godot 4.7 **.NET** edition from https://godotengine.org/download.

## Run the tests

```
dotnet test
```

## Play

Open `godot/project.godot` in the Godot .NET editor and press Play (F5).

The long AI-vs-AI smoke tests (a few minutes) are tagged `Slow`. For a quick run:

```
dotnet test --filter "Category!=Slow"
```

## Exporting a build

The project has a "Windows Desktop" export preset. Install the export templates for your Godot version first (in the editor: Editor > Manage Export Templates > Download and Install). Then, from the repository root:

```
.\tools\export-windows.ps1 -Godot "C:\path\to\Godot_v4.7.2-stable_mono_win64_console.exe"
```

The build lands in `godot/export/windows/`: `Shackle.exe`, a console version (`Shackle.console.exe`) that shows log output, the .NET files the game needs, and the `data/` folder of cards, armies and maps, which exported builds read from next to the executable. Zip the whole folder to share it. Add `-DebugBuild` for a debug build.

## Balance

Unit point costs (`points` in `data/cards.json`) and the army budget (`Constants.ArmyPointBudget`) are tuned with an AI-vs-AI simulator:

```
dotnet run --project tools/Balance -c Release -- --games 400 --seed 1
```

It plays N seeded 1v1 games on Chainridge between armies picked by the computer drafter (`ArmyDrafter`), then 200 games between the two preset armies (100 in each seat order). It prints each card's win rate when included and when not included, the presets' head-to-head win rates, and the draw rate. A draw counts as half a win. The output is plain text and the same for the same seed and data. 400 games plus the preset games take about 1.5 minutes in Release on a 12-thread machine (games run in parallel).

The targets are every card between 45% and 55% when included and the presets between 40% and 60% against each other. The calibration history is in `docs/balance/2026-12-04-calibration.md`.

## Web version

A TypeScript port of the rules lives in `web/` (work in progress). It needs Node 22 or newer.

```
cd web
npm install
npm test          # vitest, then the ported-test count check
npm run typecheck
npm run count-tests
npm run balance -- --games 20 --seed 1   # AI-vs-AI win rates (slow)
```

### Play on localhost

```
cd web
npm install
npm run dev
```

Then open http://localhost:5173 and choose **Play against the computer**. `npm run dev` first copies the free models, fonts and UI art from `godot/assets` into `web/apps/client/public/assets` (git-ignored). `npm run build` writes a static build to `web/apps/client/dist`. Stop the dev server with Ctrl+C.

Controls:

| Input | Does |
| --- | --- |
| Drag an order coin onto a card | Places that order (I, II, III or the Feint); or click a coin, then a card or one of your figures |
| Left-click a highlighted figure | Chooses it (clicking its card works too) |
| Left-click a blue hex | Previews the move; click it again (or **Move**) to go. Click a facing arrow to land facing that way |
| Left-click a red target | Shows the attack odds; **Roll** attacks |
| **End activation** | Ends your figure's turn |
| Right-drag | Orbits and tilts the camera |
| Middle-drag, arrow keys or WASD | Pans the camera |
| Mouse wheel | Zooms |
| Hold E | Looks from the chosen (or active) figure's eye level |
| Esc | Backs out one step (attack preview, pinned move, open card, selection); then pauses |

Watch the computer play itself: open http://localhost:5173/?autoplay=1&speed=8&seed=7. Every seat is a computer, and the whole match plays through the table, dice and log to the Result screen. The options are `speed` (any number above 0, default 1), `seed` (default random), `map` (`ridge` or `emberfrost`) and `opponents` (1 to 3 computer seats besides the first, default 1). Nothing is saved to your settings. See `web/apps/client/README.md` for the dev pages.

### Game night: play online with friends

Your PC runs the room, and everyone plays in their browser. It uses a free Cloudflare tunnel, so friends can join from anywhere and you don't open any ports.

Once:

1. Install the tunnel program: `winget install --id Cloudflare.cloudflared` (free, no account). Then open a new terminal.
2. `cd web`, then `npm install`.

Before game night:

1. In `web`, run `npm run host`. When it prints "Game night is ready.", your browser opens the game.
2. Choose **Play online**, then **Create room**. In the lobby, set a seat to **Open** for each friend who's coming (a new room has one open seat), then choose **Copy link** and send the link to your friends. Anyone with the link can take an open seat, so send it only to the friends you want.

During game night, keep the window open and the PC awake. Ctrl+C ends it.

**Where the game loads from.** Friends load the game from GitHub Pages, so their browsers remember their names and settings. Only the room runs on your PC. If your PC has a different version of the game than Pages (say, changes you haven't pushed), or Pages can't be read, the command builds the game and serves it from your PC instead. It says why when it starts.

**If the tunnel restarts.** The command prints a new link. When the game loads from Pages, players in a match take their seats back by opening the new room link, but a lobby has to be made again. When the game loads from your PC, a match in progress can't be rejoined: the command says so and prints the new link, and you make a new room. If the internet drops, the command keeps trying for a new tunnel and prints the link when one works.

**Without the tunnel.** On one home network, `npm start` and `http://<this PC's address>:8787` still work as before: `npm start` builds the game and starts the server on port 8787, and anyone on your network opens that address, chooses **Play online**, types a name and chooses **Create room**. The lobby shows the room's invite link with a **Copy link** button. In the lobby you can fill empty seats with computer players, pick teams, the map and the rules, choose armies (or run a draft), mark yourself ready, and start. If someone's connection drops, the computer plays their seat until they open the link again. To try it alone, open the link in a second browser or a private window: each browser counts as a different player.

For working on the game, `npm run dev:online` is unchanged: it runs the Vite dev server and the room server together (Ctrl+C stops both). Open http://localhost:5173. In this dev build, adding `?token=` and 32 hex digits to the address (for example `?token=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`) makes a tab a separate player, so two tabs of one browser can play each other. Production builds ignore it.

### Host on GitHub Pages

The single-player game (against the computer) is a static site, so GitHub Pages can host it. The Pages site plays online through a host's link: Pages can't run the room server, so the room runs on a host's PC (see Game night above). Opened without a host's link, its **Play online** explains how.

1. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. On a free account, Pages needs a public repository.
2. Push to `main`, or run **Deploy web game to GitHub Pages** from the **Actions** tab. The workflow (`.github/workflows/pages.yml`) runs the tests, builds the client with `BASE_PATH=/<repo>/` and publishes it.
3. The game is then at `https://<owner>.github.io/<repo>/`. Autoplay works there too: add `?autoplay=1&speed=8`.

To try a subfolder build locally: `BASE_PATH=/HexTactics/ npm run build`, then `npx vite preview apps/client --base /HexTactics/` and open http://localhost:4173/HexTactics/.
