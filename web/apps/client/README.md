# @shackle/client

The browser table: Vite, Preact and Three.js over `@shackle/rules`, `@shackle/ai` and `@shackle/protocol`. Run it from
`web/` with `npm run dev` and open http://localhost:5173 (see the repo README for the controls).

## Query options

| URL | Shows |
| --- | --- |
| `/` | The game: title, match settings, draft, the match and the result |
| `/?autoplay=1` | An all-computer match, straight onto the table, played through the real playback to the Result screen |
| `/?dev=board` | The table and terrain on its own, with the camera |
| `/?dev=dice` | The dice tray on its own |
| `/?dev=cards` | The card table, order tray, HUD, log and attack preview over a real game |
| `/?dev=playback` | An all-computer match on the playback layer alone (no app screens), with Pause, Skip and Restart |
| `/r/<CODE>` | Online play: joins the room with that code (or asks for a name first). Needs the room server (`npm run dev:online`, or `npm start`) |
| `?token=<32 hex digits>` | Dev builds only: this tab plays as that browser id instead of the stored one, and never stores it, so two tabs can be two players. Production builds ignore it (`npm run build`, then `node scripts/check-no-dev-token.mjs` from `web/` checks) |

`?autoplay=1` options:

- `speed=N`: game speed, any number above 0 (default 1). `speed=8` plays a 12-round match in a minute or two.
- `seed=N`: the room's seed (default random). The same seed plays the same match.
- `map=ridge|emberfrost` (default `ridge`).
- `opponents=1..3`: computer seats besides the first (default 1).

While it runs, `<body>` carries `data-phase` (the phase the table shows: `AssignOrders`, `Turns`, `GameOver`) and, once
the Result screen is up, `data-done="1"`, so a script can wait on it. Autoplay saves nothing to the settings.

`?dev=board` also takes `&map=ridge|emberfrost` and `&figures=1`; `?dev=playback` takes the same `speed`, `seed`, `map`
and `opponents` as autoplay.

## Tests

From `web/`: `npm test` runs every package's vitest suite; the client's tests are in `apps/client/test` (jsdom for the
screens, with Three.js stubbed at the table kit).
