# Champions of Shackle: First Playable Prototype Design

Date: 2026-12-03 · Requested by Travis · Status: approved by Travis 2026-12-03

## 1. Intent

Champions of Shackle is an original turn-based tactics game built in Godot with C#. It sits in the same genre as tabletop skirmish games played on 3D hex terrain: armies of unique heroes and squads, each with its own card, fight across stacked hex terrain where height matters, with hidden turn orders and custom dice.

Everything is original: the setting, factions, units, names, card text, maps, art and exact rules. We take inspiration from the genre, but we don't reuse any existing game's names, characters, card text, maps or look.

**Why this milestone:** Travis wants to start with the core of the genre, which is holding high ground with terrain and dice. Army drafting comes later, because it only matters once units feel distinct in combat. The long-term goal is online play against other people. The first opponent is a computer AI.

**Player count:** version 1.0 supports games with more than 2 players (Travis, 2026-12-03). The rules core supports any number of players from 2 up to a configurable limit (`MaxPlayers`, 8 for now; Travis may want 5–8 later), each on a team (free-for-all by default, with teams possible). The prototype ships and is tuned only as 1 human vs. 1 computer, but nothing in the rules or AI may assume exactly two sides.

**Success for the prototype:** Travis can launch the game, fight a full match against the computer on one map, and feel that terrain height and unit choice change the outcome. The rules are tunable without touching rendering code.

## 2. Goals, non-goals, anti-goals

**Goals**
- One playable match: human vs. computer, on one hand-built map with stacked hex terrain (several height levels).
- Two fixed armies of about 3 to 4 units each: single-figure heroes plus at least one multi-figure squad.
- Unit cards with stats and one special ability each.
- Height-based combat with custom dice.
- Hidden turn-order markers each round.
- A computer opponent that plays by exactly the same rules API as the human.
- A rules core that is deterministic and fully unit-tested.
- The rules and AI handle 2 to `MaxPlayers` players, proven by automated 3-, 4- and 8-player computer-only matches. Nothing is sized for a fixed count (no 4-entry arrays, color lists or seat lists). The playable Godot match stays 1 vs. 1.

**Non-goals (for this milestone)**
- Army drafting or point-buy.
- A UI for setting up 3+ player games (it comes with 1.0, not the prototype).
- Online multiplayer (the architecture must allow it later, but no networking now).
- Menus beyond "start match" and "play again", campaigns, saves, multiple maps, sound and music.
- Final art. Placeholder shapes and flat colors only.

**Anti-goals (failure even if it "works")**
- Rules logic living inside Godot nodes or scenes. That blocks the AI and online play.
- Anything that copies an existing game's names, units, card text, maps or look.
- An AI that cheats, either by seeing the human's hidden order markers or by using a different code path.
- Art decisions baked into the rules, which would make changing the art style expensive.

## 3. Constraints

- Engine: Godot 4.x, .NET edition, using the latest stable release at build time. Language: C#.
- The rules library must not reference Godot. It must build and test with plain `dotnet test`.
- Rules must be deterministic given a seed, so that replays, AI simulation and later online lockstep or server play are possible.
- Art style is undecided. The visuals have to be swappable: units and tiles reference a visual id, and only the Godot layer maps that id to a model.

## 4. Approaches considered

1. **Separate C# rules library with Godot as a thin view (chosen).** The game state and rules live in a plain C# project with tests. Godot renders state and sends player commands. The AI clones the state to try out moves. A future server can host the same library. It costs a little more setup on day one.
2. **Everything in Godot scenes.** Fastest to show something on screen, but it tangles rules with visuals, makes AI simulation awkward, and would need a rewrite for online play.
3. **Networked client/server from day one.** The most future-proof, but it roughly doubles the early work before the game is fun.

Travis picked approach 1.

## 5. Architecture

```
HexTactics.sln
├─ src/Tactics.Rules/       # pure C#: state, commands, rules, dice, data loading
├─ src/Tactics.Ai/           # pure C#: computer opponent, depends on Rules only
├─ tests/Tactics.Rules.Tests # xUnit
├─ tests/Tactics.Ai.Tests    # xUnit
├─ data/                     # unit cards + map as JSON (shared by all layers)
└─ godot/                    # Godot project; references Rules + Ai
```

- **State:** a single `GameState` holding the map, units (position, wounds, owner), round, phase, order-marker assignments and RNG state. It must be cheaply cloneable.
- **Commands in, events out:** every player decision is a command (`AssignOrders`, `Move`, `Attack`, `UseAbility`, `EndActivation`, ...). `Rules.Apply(state, command)` validates it and returns the new state plus a list of events (`UnitMoved`, `DiceRolled`, `UnitWounded`, `UnitDestroyed`, ...). Godot animates from events. Online play later means sending commands over the wire.
- **Legal-move queries:** `Rules.GetLegalCommands(state, player)` and helpers like reachable hexes and attackable targets. Both the UI highlighting and the AI use these.
- **Hidden information:** a `PlayerView` (or redacted state) gives each player only what they're allowed to see. The AI receives only its own view.
- **RNG:** a seeded, serializable RNG lives inside `GameState`. Nothing uses `System.Random` globally.

## 6. Game rules (prototype, all numbers tunable in data)

### 6.1 Board
- A hex grid in axial coordinates. Each hex has a height (an integer stack of 0 to 4 levels) and a terrain type: `Ground` or `Rock`, with `Water` optional.
- Water hexes (if used) end movement on entry.
- `Rock` follows the same rules as `Ground` and only looks different. *(My call: we keep the terrain rules minimal until playtesting shows we need more.)*
- One hand-built map of about 16 × 12 hexes, with a central ridge, a couple of high outcrops, and lower flanks. The map defines 4 start zones: one on each short edge for 2-player games, plus one on each long edge for 3 and 4 players.

### 6.2 Unit cards
Each card defines: name, faction, type (`Hero` = 1 figure, `Squad` = N figures), figure count, Life (per figure; squad figures have Life 1), Move, Range (1 = melee), Attack (dice), Defense (dice), Climb (the maximum height you can step up in a single move step), and one ability.

### 6.3 Round structure
1. **Assign orders (secret):** each player places Order markers I, II and III on their units. A unit may hold more than one marker. All players commit at the same time.
2. **Initiative:** each player rolls a d20, and turn order is highest roll first. Only tied players re-roll, to settle their places.
3. **Turns:** in initiative order, each player takes their Order I turn, then everyone takes their Order II turn, then everyone their Order III turn. On a turn, the player reveals that marker and activates the unit holding it. If that unit is destroyed, the turn is lost.
4. Once each player has had 3 turns, the round ends. Markers are cleared.

### 6.4 Activation
A unit may move, then attack, in that order. Both are optional. For a squad, each figure moves, and then each figure may attack.

*My calls:* `GameState` tracks individual figures, and a unit is a card that owns 1 or more figures. Every attack targets one figure, which the attacker picks. Wounds beyond a figure's remaining Life are lost, so a squad figure dies to any net Blade, and extra Blades don't carry over. Squad figures have no cohesion rule and may spread out freely. The AI moves squad figures one at a time with a greedy search, to stay under the time budget. When several enemies are adjacent, each one gets a disengage strike. Ability bonuses stack with the height bonus.

**Movement**
- Each step into an adjacent hex costs 1. Stepping up costs 1 plus the height gained. Stepping down is free of extra cost.
- A unit can't step up more than its Climb in one step.
- A unit can't move through hexes with enemy figures. It can pass through friendly figures, but can't end on them.
- **Disengage strike:** leaving a hex adjacent to an enemy lets that enemy roll 1 attack die against the mover, with no defense roll. Any Blade face deals 1 wound.

**Attack**
- Range is counted in hexes. Melee means adjacent, with a height difference of at most 1 + the attacker's Climb.
- Ranged attacks need line of sight: a straight line between hex centers, blocked by terrain columns taller than both units' heights and by figures in between. The builder decides the exact algorithm, but it has to be deterministic and tested.
- **Height bonus:** if the attacker stands higher than the defender, the attacker gets +1 attack die. If the defender stands higher, the defender gets +1 defense die.
- The attacker rolls Attack dice and counts Blades. The defender rolls Defense dice and counts Shields. Each Blade beyond the Shields deals 1 wound. A figure at 0 Life is destroyed.

### 6.5 The Shackle die (custom d6, used for both attack and defense)
| Face | Counts as |
|---|---|
| Blade ×2 | Blade (attack only) |
| Shield ×2 | Shield (defense only) |
| Crest ×1 | Blade *and* Shield |
| Blank ×1 | nothing |

So an attack die hits on 3 of 6 faces, and a defense die blocks on 3 of 6.

### 6.6 Victory
A player with no figures left is eliminated, and their remaining turns are skipped. The last team with figures standing wins. Every player is their own team unless teams are configured; teammates aren't enemies (no attacks, no disengage strikes, and they can pass through each other). There's a fallback limit of 12 rounds; if it's reached, the team with the most total remaining Life wins. A tie for most Life is a draw *(my call)*.

## 7. Setting and prototype armies (original)

**Shackle** is a land bound by enormous ancient chains running between its peaks. Some say the chains hold the land together; others say they hold something down. Two forces fight over the chain-anchors.

**The Ironbound** keep the chains. They are disciplined and defensive.
| Unit | Type | Life | Move | Rng | Atk | Def | Climb | Ability |
|---|---|---|---|---|---|---|---|---|
| Warden Halveth | Hero | 5 | 4 | 1 | 3 | 4 | 1 | **Hold Fast:** +1 Defense die while on a hex higher than any adjacent enemy. |
| Chainspeaker Orra | Hero | 4 | 4 | 5 | 2 | 2 | 1 | **Drag Down:** after a ranged attack deals a wound, pull the target 1 hex toward Orra if the hex is open. |
| Gaol Sentinels | Squad ×3 | 1 | 4 | 1 | 2 | 3 | 1 | **Shield Wall:** +1 Defense die when adjacent to another Sentinel. |

**The Unfettered** are escaped thralls and chain-breakers. They are fast and aggressive.
| Unit | Type | Life | Move | Rng | Atk | Def | Climb | Ability |
|---|---|---|---|---|---|---|---|---|
| Kesh Brokenchain | Hero | 6 | 5 | 1 | 4 | 2 | 2 | **Leap:** may ignore climb costs and Climb limits for one move step. |
| Vell Thornwise | Hero | 4 | 6 | 1 | 2 | 3 | 2 | **Slip Away:** takes no disengage strikes. |
| Ashmark Skirmishers | Squad ×3 | 1 | 5 | 4 | 2 | 1 | 1 | **Volley:** +1 Attack die if another Skirmisher attacked the same target this activation. |

The human plays the Ironbound by default, with a toggle to play the Unfettered. Stats are first guesses to be tuned by playtesting.

## 8. Computer opponent

- It lives in `Tactics.Ai` and uses only the public rules API and its own `PlayerView`.
- **Order assignment:** score each unit by how much good it could do this round, such as threats it can reach and danger it's in. Put markers on the top scorers, with some randomness so the AI isn't predictable.
- **Activation:** enumerate legal move-then-attack options for the activated unit and score each one. The score weighs expected damage dealt, expected damage taken next turn, and height advantage gained. Pick the best, with tie-breaking by seed.
- It must finish a decision quickly enough that the game doesn't feel stalled (a target of under 1 second per activation on a typical laptop).
- Stronger search (such as Monte Carlo) is a later upgrade. The cloneable state makes it possible.

## 9. Godot layer

- It builds the 3D board from map data, with each hex column stacked by height and placeholder materials per terrain.
- Figures are placeholder capsules or cylinders, colored per faction and labeled.
- **Camera:** orbit, pan and zoom around the board.
- **UI:** a click-to-select unit card panel, highlighted reachable hexes, highlighted attackable targets, a dice roll display, an order-marker assignment screen at the start of each round, a turn indicator, and a win/lose screen.
- **Event-driven:** the UI plays back rules events as simple animations. It never changes the game state directly.
- **Visual mapping:** a `visualId` on each unit and terrain type maps to a scene or model via one lookup table, so changing the art style only touches that table and the assets.

## 10. Testing

- The rules have test-first unit tests for hex math, movement costs and climb limits, disengage strikes, line of sight, height bonuses, dice resolution (with a fixed seed), order and turn flow, abilities and victory.
- The AI has tests that it only issues legal commands, never reads hidden enemy orders, and completes full AI-vs-AI matches without errors. Run many seeded matches as a smoke test.
- Godot gets a manual playtest checklist for the prototype; no automated UI tests.

## 11. Left to the builder

- Hex orientation (pointy-top or flat-top) and the exact line-of-sight algorithm, as long as they're deterministic and tested.
- The serialization format details for JSON data.
- Placeholder visuals, camera feel and UI layout.
- The exact AI scoring weights.

## 12. Working title

"Champions of Shackle" is a working title. Code, namespaces, the solution, the repository and folders use the neutral code name **HexTactics** (namespaces `Tactics.*`). The display title lives in one place: Godot's `application/config/name` project setting plus a single `GameInfo.Title` constant. Setting and lore names (Shackle, factions, units) live only in data files and display text, so renaming the game or the setting doesn't touch code.

## 13. Platform and project home (decided by Travis)

- **Target platform:** desktop downloads (for example Steam or itch.io). Browser play is not a goal, so C#'s limited web export doesn't matter.
- **Development machine:** Windows. The setup must work with the Godot .NET editor and the .NET SDK on Windows. Visual Studio, VS Code and Rider are all fine.
- **Code home:** a new private GitHub repository, cloned to a folder on Travis's computer. This design doc moves into the repository at `docs/superpowers/specs/`.
- **Art style:** deferred. The design keeps it swappable.
