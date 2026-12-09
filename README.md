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

### Host on GitHub Pages

The single-player game (against the computer) is a static site, so GitHub Pages can host it. Playing online with friends needs the room server, which Pages can't run.

1. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. On a free account, Pages needs a public repository.
2. Push to `main`, or run **Deploy web game to GitHub Pages** from the **Actions** tab. The workflow (`.github/workflows/pages.yml`) runs the tests, builds the client with `BASE_PATH=/<repo>/` and publishes it.
3. The game is then at `https://<owner>.github.io/<repo>/`. Autoplay works there too: add `?autoplay=1&speed=8`.

To try a subfolder build locally: `BASE_PATH=/HexTactics/ npm run build`, then `npx vite preview apps/client --base /HexTactics/` and open http://localhost:4173/HexTactics/.
