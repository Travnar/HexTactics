# Card depth: several abilities, special attacks, unique and common units

Date: 2026-12-05 · Requested by Travis ("start implementing the first three") · Builds on `2026-12-03-unit-abilities-design.md`

## Why

Next to the genre's best skirmish games, Shackle's units feel thin. Each card has one passive ability. Nothing is chosen in place of an attack. Every unit can be drafted only once, and cards have no types for other abilities to refer to. These three changes give cards the depth the genre is known for. Everything stays original: our names, numbers and wording.

## What changed since the abilities draft

The sprint of 2026-12-04 built several of that draft's abilities in a simpler form, one ability per card:
- `flying`;
- `gaol_bell` (its "Aura");
- `spite` (its "Strike Back");
- `twin_shot`, `mend`, `undermine` and `emberwalk`.

Those stay, with their rules unchanged. The draft's Carry and its four example units aren't part of this work.

## 1. Several abilities per card

- `UnitCard` replaces `AbilityId`, `AbilityName` and `AbilityText` with `Abilities`, a list of `CardAbility(Id, Name, Text, Settings)`. A card may list none.
- In `cards.json`, each card has `"abilities": [{ "id", "name", "text", "settings" }]`. `settings` is an optional JSON object of numbers and strings.
- **One registry.** `AbilityRegistry` knows every ability id and the settings each accepts. Loading fails, naming the card and the ability, if an id is unknown, a setting isn't one the ability takes, or a required setting is missing.
- Rules ask `card.Has(Abilities.X)` and `card.Get(Abilities.X)`. No code compares a single ability id any more.
- Dice breakdowns name the ability that gave each die, as now.
- *My call:* the abilities stay as functions in `Abilities.cs`, not one class per ability with hooks. With about a dozen abilities, the hook layer would be more structure than help. The registry and the settings are what make an ability reusable across cards.

## 2. Special attacks and the omen die

A **special attack** is an ability a figure uses *instead of* attacking.
- It's a new command, `UseSpecialAttack(Player, FigureId, AbilityId, Target)`, where `Target` is a hex.
- It counts as all of that figure's attacks for the activation. The reverse also holds: a figure that has attacked can't use one.
- `LegalCommands` lists the special attacks with their targets, so the human and the opponent get the same choices.

**Area attack** (`area_attack`). Settings:
- `shape`: `line` or `burst`;
- `dice`;
- `length`, for a line;
- `range` and `radius`, for a burst.

How it works:
- **Line:** the figure picks a direction (the target is the adjacent hex). Up to `length` hexes in a straight line are hit. The line stops before a hex that is off the board, holds a terrain piece, or stands more than 1 level above the attacker.
- **Burst:** the target is a hex within `range` that the attacker can see. That hex, and every hex within `radius` of it, is hit.
- Every figure in a hit hex is a target, friends too, but never the attacker itself.
- The attacker rolls `dice` once, with no bonuses. Each target rolls its own defense with all its normal defense dice, and is wounded separately.
- A new event, `SpecialAttackResolved`, carries the shared attack faces and each target's defense faces and wounds.

**The omen die** is our "power roll": a 20-sided die, rolled on the game's seeded RNG and shown with its own event, `OmenRolled(FigureId, AbilityId, Roll, Needed, Success)`.
- **`omen_strike`**, a special attack. Settings: `range`, `needed` and `wounds`. The target is an enemy figure's hex, within `range` and in sight. Roll the omen die; on `needed` or more, the target takes `wounds` wounds with no defense roll.
- **`omen_ward`**, a reaction. Setting: `needed`. When a normal or special attack would wound this figure, roll the omen die; on `needed` or more, the figure takes no wounds from it.

*My calls:*
- A special attack can't be combined with Twin Quarrels' second shot.
- Spite never answers a special attack.
- Ward rolls happen automatically, as all reactions do.

## 3. Unique and common units, and card types

**Unique and common**
- Cards gain `unique`. It defaults to true for heroes and false for squads.
- A unique card can be in an army once. A common card can be taken again and again, while points and start-zone space allow.
- Units built from repeated cards get distinct unit ids: `0:gaol_sentinels`, then `0:gaol_sentinels#2`, and so on. Each copy is its own unit, with its own order markers.
- The draft screen gives common cards a count with − and + buttons.
- The drafter may pick a common card more than once.

**Card types**
- Cards gain `kin` (what they are, such as Human, Ashborn or Wyrm) and `calling` (what they do, such as Warden, Skirmisher or Mystic). Both are shown on the card.
- Abilities can target by type. An aura's `affects` can be narrowed with `kin` or `calling`, so a card can say "friendly Wardens within 2 hexes…".
- *My call:* two type lines, not three. Faction already does the work a third would.

## Order of work

1. Several abilities (a pure migration: every current test passes unchanged in what it asserts).
2. Special attacks (area line and burst, then the omen die), each with the opponent and the view, plus new cards to use them.
3. Unique and common, then card types and a typed aura.

Each step is committed green. Balance numbers are logged, not chased.
