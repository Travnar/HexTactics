---
name: feature-sprint
description: Unattended feature sprint for HexTactics (Shackle). On a fresh branch off main, keeps picking the next staple feature of the hex-terrain skirmish genre (flying, area attacks, disengage strikes, falling, power-up hexes, objectives, walls and so on), building each as an original design with tests, AI support and UI, and committing after each one, until the session runs out. Only run it when Travis calls /feature-sprint, typically to use up tokens before a usage reset.
disable-model-invocation: true
---

# Feature sprint

Travis calls this when his Claude usage is about to reset and he'd rather spend what's left building the game than leave it unused. He won't be watching. Work alone for as long as the session lasts. Each feature is a small, complete, tested slice with its own commit. Then **stopping at any moment leaves a green branch** that he can review, merge or throw away.

There is no one to ask during the run. Make the design calls yourself, write each one down (see "The sprint log"), and move on. Travis reviews afterwards.

## Ground rules

These come from Travis and from the project's design docs. Breaking one costs him more than any feature is worth.

- **Original, not a copy.** The project's anti-goal is "anything that copies an existing game's names, units, card text, maps or look."
  - Genre mechanics are fair game: flying, height bonuses, glyph-like power-up hexes, disengage strikes, falling damage.
  - Every name, number, rules wording, unit and map is ours. Never reproduce a specific game's cards, characters, stats, scenario text or art, even as a placeholder.
  - When a feature is inspired by the genre, ask what *our* version is: fit it to Shackle's own units and factions, and to its dark-fantasy, chain-and-iron tone.
- **Branch only.**
  - Work on a new `sprint/<yyyy-mm-dd>` branch, adding `-2`, `-3` if the name is taken.
  - Never push, merge into `main`, rebase or rewrite published history, or delete files Travis made.
  - You may delete files the sprint itself created.
- **No big structural changes.** Travis asks to be consulted before those. Don't rename projects, move folders, replace the rules engine's architecture or change the save format. If a feature truly needs one, write it up as a proposal in the sprint log and pick another feature.
- **Commits:**
  - Conventional style (`feat(rules): …`, `feat(godot): …`, `fix: …`, `test: …`, `docs: …`).
  - No `Co-Authored-By` trailer and no "Generated with Claude Code" line.
  - Never use an `(ai)` scope; use `opponent` for computer-opponent work.
- **Architecture** (from the design docs):
  - Rules live in `src/Tactics.Rules` and the opponent in `src/Tactics.Ai`, both pure C# with no Godot.
  - Godot only shows what the rules decide.
  - The rules are deterministic for a given seed.
  - Every player decision is a command and every outcome is an event.
  - The combat-dice query is the single source of truth for dice counts.
  - The AI uses the same commands as a human.
  - Nothing assumes two players: everything works with 2 to `MaxPlayers` and with teams.
  - Art goes through `VisualCatalog`, and pacing times live in `Pacing`.
- **Godot runs** stay muted and off screen:
  - Pass `--audio-driver Dummy` before `--path`.
  - Add `--position -10000,-10000` for any windowed or screenshot run.
  - The executable is `C:/Users/Travis Zillmer/Downloads/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64_console.exe`.

## Start

1. **Check the working tree.**
   - `git status --short`. Untracked files and Godot `.import` churn are normal; leave them alone.
   - If tracked source files have uncommitted edits, that is Travis's unfinished work. Don't stash, commit or discard it. Write a one-line sprint log explaining why you stopped, and stop.
2. **Branch.** `git checkout main`, then `git checkout -b sprint/<date>`. If `main` can't be checked out cleanly, stop the same way.
3. **Learn where the game stands** before choosing anything.
   - Read `README.md` and skim the specs and plans in `docs/superpowers/` (designs, then plans).
   - Read the last ~30 commits (`git log --oneline`).
   - Read any earlier `docs/sprints/*.md` logs, so you don't repeat or contradict a past sprint.
   - Look at `data/cards.json`, `src/Tactics.Rules/Abilities.cs` and the map data to see which mechanics already exist.
4. **Get a baseline.**
   - Run `dotnet test --filter "Category!=Slow"`.
   - Run a headless game: `"$G" --headless --audio-driver Dummy --path godot -- --autoplay --speed=10 --map=emberfrost`, which must print `Game over:`.
   - If the baseline is already red, note it in the log. Your first job is then to fix it, or to stop if the fix would be structural.
5. **Start the sprint log** (below) and commit it.

## Choosing the next feature

Read `references/backlog.md` for the genre's staple features and which ones need others first.

Pick the highest-value feature that:
- isn't built yet,
- has its prerequisites in place, and
- fits in one slice you can finish and test in this session.

Prefer features that change how a match *plays* over cosmetic ones. Travis cares most about the game feeling like a deep tabletop skirmish.

The unit-abilities spec (`docs/superpowers/specs/2026-12-03-unit-abilities-design.md`) may still be a draft. If its ability system isn't built, it is the natural first feature, because many others hang off it. Follow its design where it is settled. Where it is open, make the call and log it.

If a feature turns out bigger than expected, cut it to a smaller slice that still stands on its own. If it still doesn't fit:
- revert your uncommitted changes for it (`git checkout -- <files>` on files you touched, delete new files you made),
- note what you learned in the log,
- pick something else.

## Building one feature

Work in this order. It keeps every commit playable.

1. **Design note.** Add a short entry to the sprint log:
   - what the feature does in our game, and its original name and wording,
   - the rules it touches,
   - the calls you made, and why.
2. **Rules, test first.**
   - Write xUnit tests in `tests/Tactics.Rules.Tests` that pin the behavior, including the edge cases a player would hit: height, multiple players, teams, a figure destroyed mid-effect, and interactions with existing terrain and abilities.
   - Then implement in `src/Tactics.Rules`. Card and map data go in `data/`.
   - New card data loads through the existing loaders, with clear errors for bad settings.
3. **Opponent.** Teach `src/Tactics.Ai` to use or respect the feature, through the public rules API only. Add a test in `tests/Tactics.Ai.Tests` if its choice is checkable. Keep each activation under about a second.
4. **View.** Show the feature in Godot: highlights, labels, log lines, card text, and simple effects, all in the established dark-fantasy UI theme (`UiTheme`, `Ui`). Keep logic out of the view.
5. **Verify.**
   - Fast tests pass.
   - `dotnet build godot` has no new warnings.
   - The headless game prints `Game over:`.
   - For visible changes, take a screenshot run with `--screenshot=<scratchpad>/…png` and `--frames=…`, and look at the screenshot. Useful options include `--camera-focus=col,row` and `--camera-distance=5`.
   - If the feature touches balance (new units or costs) and time allows, run `dotnet run --project tools/Balance -c Release -- --games 200 --seed 1` and log the numbers. Don't spend the session chasing balance.
6. **Commit** the feature as one or a few commits, then update and commit the sprint log.

Then go back to "Choosing the next feature". Keep going. Don't stop to summarize after each feature, and don't ask whether to continue: the point is to use the whole session.

## The sprint log

Keep a log at `docs/sprints/<yyyy-mm-dd>-sprint.md`, updated after every feature. Travis reads it first, so it must be accurate even if the session dies mid-feature:

```markdown
# Sprint <date> (branch sprint/<date>)

## Done
- **<Feature name>** (<commit hash>): what it does in one or two sentences. Calls I made: … Tests: …

## Proposals (need Travis)
- <structural change or open design question>, why, and what it would unlock.

## Tried and dropped
- <feature>: why it didn't fit.

## State at last update
Tests: <counts> passing. Headless game: <result>. Known rough edges: …
```

## When the session is ending

If you can tell you're near the end, for example from a context or usage warning:
- finish or revert the feature in progress, so the branch is green,
- update the log's "State at last update",
- commit.

Leave the branch unmerged and unpushed. Travis merges it himself after review.
