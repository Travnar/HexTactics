# Facing

Status: approved by Travis (2026-12-05).

## Why

Play testing showed that where a figure stands is the only positional choice in the game. Travis wants the way it
*faces* to matter too:

- A figure sees a 180° arc in front of it and nothing behind it, unless an ability says otherwise.
- Turning costs something, so choosing where to face when a figure lands is a real tactical decision.
- A large (two-hex) figure points the way you choose when it lands, instead of the way its path happened to leave it.

Success: a player stops a figure, thinks "which way do I leave it facing?", and the answer changes what the enemy can do
to it next.

## Goals

- Every figure has a facing. You choose it, for free, as part of every move.
- A figure can only attack, or aim a special attack or power at, what is in its front arc.
- An attack from behind rolls 1 extra attack die. The defender does **not** turn to face the attacker.
- Only enemies that face a figure can give it a disengage strike.
- A large figure's tail always sits directly behind its head, so choosing its facing also places its tail.
- A figure that doesn't move can turn in place. That uses up its move, but it can still attack afterwards.
- One new ability lets a figure see all round.
- The computer opponent chooses facings sensibly, and uses the same commands as a human.

## Non-goals

- No "flanking" bonus for several attackers, and no side arcs: only front and behind.
- No reaction turns: a figure never turns on the enemy's turn.
- No facing for terrain pieces, shrines or coffers.
- Balance is not tuned in this work (Travis: balance comes at the end).

## Anti-goals

- An extra click on every single move. Picking a facing must be optional: the default is one click away, as now.
- Copying another game's facing rules, arc art or wording. Names and text are our own.
- An opponent that gets slow: each activation stays under about a second.

## Approaches considered

1. **Facing in the move (chosen by Travis).** The move command carries the facing. Clicking a destination shows six
   arrows around it: click one to move there facing that way, or click the destination again to move facing the way
   the figure last stepped. A separate turn command turns a figure in place. The rules never hold a half-finished move,
   and the opponent picks destination and facing together.
2. **A separate facing step after landing.** The figure walks first, then the player picks a facing. Rejected: it needs
   a new "landed, facing not chosen" state that every other command, the opponent and the match scripts must respect.
3. **Always face the last step, turn afterwards.** Rejected: it doesn't give the free choice on landing that Travis
   asked for.

## The rules

### Facing and the front arc

- A figure's facing is one of the six hex directions (an index into `Hex.Directions`).
- A hex is **in front** of a figure when the angle between its facing and the line from it to that hex is 90° or less.
  A hex exactly on the 90° line counts as in front, so there is never any doubt. Of a figure's six neighbors, the one
  it faces and the two either side of it are in front; the other three are behind. *(Builder: compute this in integers,
  for example the sign of a dot product in axial coordinates, so the rules stay deterministic.)*
- A large figure sees from its **head**; its tail is its back. The arc is measured from the head hex.
- A figure **sees** another figure when at least one of the other's hexes is in its front arc.

### Attacking and aiming

- A figure can attack a target only if it sees it, on top of today's range and line-of-sight rules.
- A special attack or power can only be aimed at a hex in the user's front arc. Who an area attack catches does not
  depend on facing.
- **From behind:** when the attacker is not in the defender's front arc (none of the attacker's hexes is), the attacker
  rolls 1 extra attack die. It shows in the odds as its own line ("From behind +1"). The defender keeps its facing.
  This applies to normal attacks only. My call: omen strikes get nothing, because they roll the omen die and no
  attack dice. Area attacks get nothing either, because one roll covers every victim. Disengage strikes get nothing.
- Abilities that measure "beside" or "within N hexes" (Shield Wall, Hold Fast, Mend, the bell, Spite, Drag Down) ignore
  facing.

### Moving

- `MoveFigure` gains a facing. If none is given, the figure faces the direction of its last step.
- Choosing the facing on landing is free.
- **Disengage:** an enemy strikes a figure moving away from it only if the moving figure's starting hex (either hex, for
  a large figure) is in that enemy's front arc.
- **Large figures:** the head walks the path as now. On landing it pivots so that its tail sits directly behind it
  (head minus the facing direction). The tail hex must be on the board, free of other figures and the same height as
  the head (the level-footing rule). The pivot counts as a step for disengage strikes, and whatever is under the final
  tail hex (lava, a coffer, a shrine) takes effect as it does today. A destination is only offered with the facings
  whose tail hex works.
- **A large figure's default facing (my call):** the last step direction, if its tail hex works. Otherwise it takes the
  working facing nearest to that direction, turning clockwise first on a tie. So one click still moves it anywhere
  it can stop.

### Figures moved without a move (my calls)

- **Blink** (always a one-hex figure): the figure keeps its facing.
- **Exchange:** both figures keep their facings.
- **Raise:** the risen figure faces directly away from the caster.
- **Carried figures:** each passenger takes the carrier's landing facing.
- Drag Down: the dragged figure keeps its facing.

### Turning in place

- A new command, `TurnFigure`, turns a figure of the acting unit that hasn't moved, before the unit attacks. Like a
  move, it uses up that figure's move for the activation.
- A large figure turning in place pivots round its head; the new tail hex must be free and level.
- Nobody can turn after their unit has attacked, as nobody can move after it has attacked.
- A unit with no order this round doesn't act, so it can't turn: it stays as it was left.

### Setup

Each figure starts facing the direction that points most nearly toward the board's center. A large figure's start pair
is chosen so that its tail lies behind that facing (and level, as now).

### The new ability: Watchful

- `watchful`: the figure's front arc is the full circle. It can attack and aim in every direction and is never attacked
  from behind.
- Builder's call (mine): it goes on Sibyl Vash, Who Reads the Rust, a seer. Card text names it in our own words, such
  as "Eyes in the Rust".

### Events and the player view

- A `FigureTurned(FigureId, Facing, Tail)` event follows a move whose facing changed, and every `TurnFigure`.
- Facing is public information in the player view.

## The opponent

- When it plans a move, it scores each legal facing at the destination cheaply: favour facings that put the most
  threatening nearby enemies in front, and avoid leaving any enemy that can reach it behind it. No deeper search.
- When it plans attacks, it only considers targets it sees. It uses `TurnFigure` when a figure isn't moving but could
  attack after turning.
- Its threat estimate counts the extra die from behind.

## The view

- Each figure's model turns to its rules facing. Attack animations may still lean toward a target, but they return to
  the facing afterwards.
- A small notch or arrow on each figure's base ring shows which way it faces. When a figure is selected, its front arc
  is shaded on the board.
- Move preview: after the first click on a destination, six arrows appear around it, and the default (last step) is
  highlighted. Hovering an arrow previews the facing, and for a large figure, the tail. Clicking an arrow moves the
  figure. Clicking the destination again moves it with the default facing. For a carrier, the arrows appear once
  passengers are chosen. Arrows a large figure can't use are not shown.
- Turning in place: a selected figure that hasn't moved shows the same arrows around itself. Clicking one turns it.
- The attack odds show the "From behind" die. Card text shows Watchful. How to play gets a "Facing" section.
- Match scripts gain a way to pick a facing on a move and to turn in place, so the feature can be played through
  headlessly.

## Tests

- New rules tests cover:
  - the arc, including the 90° tie and large figures;
  - attacking and aiming only in front;
  - the from-behind die;
  - disengage only from enemies facing the mover;
  - the default and chosen landing facing;
  - the large-figure pivot (free, level, disengage, lava under the new tail);
  - turning in place and its limits;
  - setup facing;
  - Watchful.
- Many existing tests assume figures attack in every direction. Each must keep testing what it was written for. For
  example, a test helper can set facings toward the targets. Don't delete or weaken a test to make it pass.
- Opponent tests: it never attacks what it can't see, and it turns to face a threat when it stands still.

## Building it in slices

Each slice ships on its own, with tests and a played check:

1. Facing state, the landing choice and the large-figure pivot, with view and setup. No combat effect yet.
2. The front arc for attacking and aiming, the from-behind die and disengage, with the opponent respecting them.
3. Turning in place, Watchful, and the opponent's facing choices.

## Decided: what turning in place costs

Travis chose that turning in place only uses up the figure's move; it can still attack afterwards. Facing therefore
bites mostly on the enemy's turn: the from-behind die, disengage strikes, and units left without an order for the
round. On its own turn, a figure's arc only stops it attacking once it has moved (its landing facing is final) or once
its unit has attacked.

## Left to the builder

- Exact names, code layout, the integer arc formula, how arrows and arcs are drawn (in the dark-fantasy UI theme,
  through `VisualCatalog` and `Pacing`), and the opponent's scoring weights.
