# Army Drafting: Design

Date: 2026-12-04 · Requested by Travis ("pick and dive in") · Status: Claude's calls, for Travis to correct

## 1. Intent

Unit choice should be the player's decision. Today each side gets one fixed three-unit army. With drafting, each player builds an army from the unit cards under a shared point budget, the way the genre's tabletop games work. Point costs also become the balance lever: in AI-vs-AI games the Unfettered win about 82%, and pricing units by their real strength fixes that without rewriting abilities.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every card has a point cost in `data/cards.json`.
- A player's army is any set of distinct cards whose total cost fits the budget and whose figures fit their start zone. Factions may be mixed.
- The human drafts on a draft screen before the match. The two current armies stay as one-click presets.
- The computer drafts its own army without seeing the human's.
- Point costs are calibrated with a repeatable AI-vs-AI balance tool, not by guesswork.

**Non-goals**
- New units or abilities (a later milestone; the draft works with any number of cards).
- Alternating or open drafts (picking from a shared pool in turns), saved armies, and deployment placement (figures still auto-deploy).
- A 3+ player setup screen.

**Anti-goals**
- Drafting logic inside Godot. Validation lives in `Tactics.Rules` and the computer's choice lives in `Tactics.Ai`, so online play can reuse both.
- The computer seeing the human's draft before choosing its own.
- Hard-coded costs or budget in code: costs are data, and the budget is one named constant.

## 3. Constraints

- Same as the prototype: the rules library has no Godot dependency, is deterministic and tested, and supports 2 to `MaxPlayers` players.
- Unit ids are `"{seat}:{cardId}"`, so an army may hold each card at most once.
- Commits carry no Claude attribution.

## 4. Approaches considered

1. **Point-buy from the full card list (chosen).** Each player picks distinct cards up to a budget. It's simple, works for any player count, and the budget makes cost the balance lever.
2. **Alternating draft from a shared pool.** More interaction, but with six cards the pool runs dry immediately, and it needs turn-taking UI and a pool model. Better later, when there are more units.
3. **Fixed armies with stat tuning only.** No new choice for the player and no lever beyond editing stats. It doesn't meet the intent.

## 5. Design

- **Data:** `points` on every card. `UnitCard.Points` is loaded by `CardLoader` and must be at least 1.
- **Rules (`Tactics.Rules/Draft.cs`):** `Draft.Cost(cards, cardIds)` and `Draft.Validate(cards, cardIds, budget, zoneSize) : string?` (null means valid). Errors cover: empty, unknown card, duplicate card, over budget, too many figures. The budget is `Constants.ArmyPointBudget`.
- **Game setup:** a drafted army becomes an `Army("draft-{seat}", ...)` passed to the existing `GameSetup.Create`, so setup itself doesn't change.
- **Computer (`Tactics.Ai/ArmyDrafter.cs`):** chooses a valid army from a seeded RNG, preferring armies that spend most of the budget, so its armies vary from game to game.
- **Balance tool (`tools/Balance`, a small console project):** plays many seeded AI-vs-AI games between drafted armies on Chainridge. It reports each card's win rate when included and the win rate of the two presets against each other. The costs are tuned until every card sits within 45–55% and the presets are within 40–60% against each other at equal budget.
- **Godot draft screen:** replaces the faction buttons. It lists every card (name, faction, cost, stats, ability) with Add and Remove, shows "Points 240 / 300", has the two preset buttons, and enables Start only when the army is valid. When the game starts, the log lists the computer's army.

## 6. Left to the builder

The budget value and the exact costs (both come from calibration), the drafter's preference rule, and the draft screen's layout.
