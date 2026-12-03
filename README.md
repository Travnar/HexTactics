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

Exported builds read the JSON data from a `data` folder next to the executable. After exporting from Godot, copy the repository's `data/` folder next to the `.exe`. (An export preset that does this automatically is still to do.)
