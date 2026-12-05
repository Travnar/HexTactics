# Genre backlog

These are the staple mechanics of hex-terrain skirmish games, written as features for *our* game. The kinds of rule are common to the genre. Every name, number and wording you build must be Shackle's own.

The descriptions are starting points, not specs: fit each one to what the code already does. Before building anything, check whether it exists already. Read `Abilities.cs`, `Movement.cs`, `Combat.cs`, `LineOfSight.cs`, `data/` and the sprint logs. Mark it done in your log if it does.

## Already in the game (when this skill was written)

- Stacked hex terrain with heights: the height advantage in combat, line of sight, and climbing costs.
- Hidden order markers each round, with an initiative roll.
- Heroes and multi-figure squads, wounds and destruction.
- Terrain: lava (wounds), ice (footing), water, trees and boulders (block movement and sight), and mountain peaks.
- Six simple abilities: `drag_down`, `hold_fast`, `leap`, `shield_wall`, `slip_away` and `volley`.
- Army drafting with a point budget, the balance simulator, the map catalog and the map builder.

## Foundations (build these first; much depends on them)

1. **Ability system.** A card can have any number of abilities, each an ability class with settings from card data. Move the six existing abilities over with unchanged behavior. See the unit-abilities draft spec.
2. **Engagement.** Figures standing next to an enemy are engaged. Leaving engagement lets each enemy you leave make a free, weaker strike at you, and the mover chooses the path knowing that. Many later abilities ("ignores engagement", "can't be struck when leaving") build on this.
3. **Falling.** Dropping more than some number of levels in one step risks wounds, rolled with our dice. Big drops are worse. Flying and leaping figures ignore it.

## Movement and position

- **Flying:** ignores height and figures while moving, can't end on another figure, and doesn't trigger disengage strikes on the way. Falling doesn't apply.
- **Stealth flight / phasing:** a rarer variant that also passes through terrain pieces.
- **Climbing specialists:** a unit that climbs extra levels for free.
- **Swimming:** water costs no extra movement.
- **Lava walkers:** immune to lava wounds.
- **Carry:** a hero moves a nearby squad figure along with it.
- **Teleport / swap:** two figures trade places.
- **Large figures:** two-hex bases. These touch movement, line of sight and pathing a lot, so check whether the codebase can take them without a structural change; if not, log a proposal.

## Attack and defense

- **Area attack:** one roll hits every figure within a few hexes of a target hex, friend or foe, with its own line-of-sight rule.
- **Line attack:** hits every figure along a straight line.
- **Multi-shot:** a ranged unit attacks two or more different targets.
- **Strike back:** blocking hard (extra defense successes) wounds the attacker.
- **Counter-volley:** squads fire back when shot.
- **Armor-piercing / ignore height bonus**.
- **Poison or burning:** wounds that tick at the end of a round.
- **Critical hits:** a rare die face doubles a hit.

## Support and leadership

- **Aura:** friendly figures within N hexes gain attack or defense.
- **Commander's order:** when this hero activates, a nearby squad also takes a turn.
- **Heal / revive:** remove wounds, or bring back a destroyed squad figure next to the healer.
- **Rally:** an extra order marker, or a re-roll of initiative, while a certain hero lives.
- **Summon:** add a figure to the board, limited per game.

## Board and map features

- **Power-up hexes:** hexes printed with a hidden or open relic. A figure standing on one gives its army a bonus while it stays: extra attack, defense, move or initiative, or a one-time effect when first claimed. Maps get some, the map builder can place them, and the AI learns to value them.
- **Walls and ruins:** half-height cover that blocks line of sight below a height but not over it.
- **Gates and doors:** a wall hex that opens for one army.
- **Bridges and roads:** roads cost less to move on; bridges cross water and lava.
- **Healing springs / shrines:** recover a wound at the end of a round.
- **Hazard spread:** lava that grows or cools over rounds, for a scenario map.

## Ways to win (scenarios)

- **Hold the ground:** score each round for controlling marked hexes, and the most points after N rounds wins.
- **Carry the relic:** pick up an object and bring it to your edge.
- **Assassinate:** the first army to destroy the other's champion wins.
- **Survive:** one side has fewer figures and must last N rounds.
- **Scenario picker:** choose the win condition with the map, in the draft screen.

## Army building and factions

- **Unique vs. common units:** unique heroes can be drafted once, and common squads several times.
- **Faction bonds:** a bonus when an army is all one faction, or when two named units are together. The bonus must be our own design.
- **New original units** to show off each new ability. Two per new ability is plenty. Give each a name, a faction, a sentence of flavor and first-guess points, and log them for balancing.

## Opponent and presentation (when the rules backlog is thin)

- AI awareness of each new mechanic: avoiding disengage strikes, valuing power-up hexes and high ground, focusing fire, protecting its champion.
- A rules reference screen (the "How to play" screen) that explains each new mechanic in the game's own words.
- Distinct effects for new attack kinds, such as an area-attack burst or a fall dust puff, built in `godot/` through `VisualCatalog` and `Pacing`.
