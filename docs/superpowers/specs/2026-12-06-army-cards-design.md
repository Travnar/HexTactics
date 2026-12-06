# Army cards: drafting and the table

Date: 2026-12-06 · Requested by Travis · Mockups approved: `.superpowers/brainstorm/cards/1-card.png`, `2-draft.png`, `3-match.png`. These are local and not committed; this document describes everything they show.

## 1. Intent

Units should feel like cards on a tabletop. Each unit is a tall card. You draft by browsing cards left to right. In a match each player's cards lie in front of them, carrying their order markers and wound counters. Today a unit is a line of text in a list (the draft), a row of pips (the roster) and a small text box (the unit card). Travis wants the card to be the thing you look at, pick and play with, as in tabletop skirmish and card games.

**Prior art Travis named:** Magic: The Gathering (a vertical card with name and cost on top, art, then text) and Heroscape (army cards laid out on the table, with order markers and wound markers on them). **Anti-goal:** copying either game's trade dress, frame, icons or wording. The general layout of a card is fine to use. The frame, colors and words are Shackle's own: dark iron edged in the faction's color, parchment rules text, and the Cinzel and EB Garamond fonts the UI already uses.

## 2. Goals, non-goals

**Goals**
- One card look, used everywhere a unit is shown: the draft, the table row, the large card that opens when you click a unit, and the lobby's army view.
- Drafting is browsing: a horizontal row of full cards, with search, filters and sorting, and your army as small cards along the bottom.
- In a match, each player's cards lie on the table (the screen edge) with order markers, wound counters and figure counts on them. Clicking a figure or a card opens that unit's full card.
- You place orders by dropping order markers onto your own cards (Travis: "yes").

**Non-goals**
- **Card art.** The art box stays empty for now (Travis: "we'll return to it later"). It's a framed, faction-tinted space with nothing in it, and `VisualCatalog.CardArt(cardId)` returns null until art exists.
- Cards as 3D objects on the tabletop (option A, declined). The cards are 2D UI along the screen edges (option B).
- Rules changes. `Tactics.Rules` and `Tactics.Ai` behave the same. The one possible exception is the search helper in section 7.
- Animations beyond a short lift or slide, art generation, and card back designs.

## 3. Constraints

- Godot only shows what the rules decide (project architecture). Legality of an army is still `Draft`'s call, and visibility of orders is still `PlayerView.For`'s.
- Nothing assumes two players. The table must work for 2 to `MaxPlayers` (8), with teams, where allies see each other's orders.
- It must work online (the lobby's "Draft my army" uses the same draft screen in lobby mode) and offline.
- The game runs at 1600×900 in screenshots; the layout must also hold at 1280×720 and scale up.
- Godot runs stay muted and off screen (`--audio-driver Dummy`, `--position -10000,-10000`).

## 4. Approaches

- **A. Cards as 3D objects on the tabletop**, beside the board. This is the most tabletop-like, but cards become unreadable as the camera moves, and the layout breaks down with many players. Travis declined it.
- **B. A card row along the screen edges (chosen).** Your cards run along the bottom, and other players' cards are smaller in the top-left column. They are always readable and shrink as players are added. Travis picked B.

Within B there was one sensible way to build it: a single reusable `CardView` control drawn with `UiTheme`. Each card drawn as a texture in a SubViewport would cost more and look blurry when scaled, for no gain.

## 5. The card (`CardView`)

A new Godot `Control` in `godot/scripts/ui/CardView.cs`, with a 5:7 portrait aspect ratio. Everything inside it scales with its width.

From top to bottom (mockup 1):
1. **Title bar:** the name in Cinzel, with a copy numeral when a player has more than one ("Gaol Sentinels II", from `Hud.UnitCardName`). On the right, a gold coin shows the point cost.
2. **Art box:** empty for now (see Non-goals). It takes the remaining height.
3. **Type line**, in italics: `Unique Human Warden · Hero`, or `Common Human Warden · Squad of 3`. This reuses `UnitCardPanel.TypeLine`'s wording.
4. **Stat row:** five boxes, Life, Move, Range, Atk and Def, each with the number large and the label small. In a match, Life reads as life left over total (`4/5`) for a hero. For a squad it reads as living figures over figure count (`2/3`), with the figure dots described in section 8 as well.
5. **Abilities** on a parchment panel, one paragraph each: **Name.** text. A card with no abilities says *No abilities*.
6. **Footer:** the faction on the left and `Climb N` on the right.

The frame is dark iron. Its inner edge is a darkened version of the faction's existing `VisualCatalog.FactionColor` (the light blue and orange that tint the figures), so a deeper steel blue for Ironbound and a rust for Unfettered. *My call:* the edge color is worked out from `FactionColor` in one helper (`VisualCatalog.CardEdgeColor`), not set separately, so a future faction still gets its color in one place, and the figures on the board keep their current colors.

It has three sizes, set by one `CardSize` value:
- **Full** (about 280 px wide): everything shown. Used in the draft row, for the large card, and on hover.
- **Compact** (about 150 px): title bar, art box and stat row (numbers only). The type line, abilities and footer are hidden. Used for your table row and your army in the draft.
- **Small** (about 100 px; shrinks to 80 when there are many players, see section 8): title bar and stat numbers only. Used for other players' rows.

Hovering over a Compact or Small card for about 0.3 s shows its Full card beside it. Moving away hides it.

It has overlays for tokens (section 8) and states: **picked** (gold outline and an "In army" tag), **active** (lifted and glowing orange), **dimmed** (cannot be added), and **fallen** (dark overlay with "FALLEN").

`UnitCardPanel` is replaced by a Full `CardView` in a dismissable holder (section 9). Its static helpers `TypeLine` and `AbilityLines` move into `CardView` or stay where other code uses them.

## 6. Drafting (mockup 2)

This replaces the list in `DraftPanel`. Its public surface stays the same (`Setup`, `SetMaps`, `SetLobbyMode`, `StartRequested`, `MapPicked`, `Picked()`), so `StartPanel`, `GameController` and the lobby keep working. `StartPanel` grows to fill most of the screen instead of a 760 px box.

**The top bar:**
- **Search** box. Typing filters live. It matches, ignoring case, the card name, ability names and text, kin, calling and faction.
- **Filter chips:**
  - Faction: All, Ironbound, Unfettered, built from the factions in the data.
  - Kind: Heroes, Squads.
  - Ranged (Range > 1).
  - Special attack (has an ability in `SpecialAttacks`).
  - Flying (has `flying` or `wings`; the builder checks the ability ids).
  - Cost: a "Up to N pts" chip that cycles through All, 60, 80, 100 and 150.

  How the chips combine:
  - Within a group, chips are alternatives: picking Ironbound and Unfettered shows both.
  - Across groups, all must hold.
  - "All" clears the faction group.
- **Sort:** Cost (the default, low to high), Name, Faction, then Life. A label gives the shown count: `· 23 cards` or `· 7 of 23 cards`.
- **The map row stays** under the bar (dropdown, hint, broken-map list and error), unchanged in behavior. It is hidden in lobby mode, as now.

**The card row:**
- Shows Full cards in one horizontal row that scrolls. The mouse wheel scrolls it sideways, there are ‹ › buttons at the ends, and there is a horizontal scroll bar.
- **Clicking a card adds it.** Clicking a unique card already in the army removes it. A common card adds another copy each click; its tag reads "In army ×2", and it's removed from the army row. A card that can't be added right now (over budget, or the start zone is full) is **dimmed**, and its tooltip gives `Draft`'s reason.
- With no matches, the row says *No cards match.* and offers a **Clear filters** button.

**Your army** sits in a band along the bottom:
- A heading line: `Your army · 255 / 300 points · 5 of 8 figures` (the budget is `Constants.ArmyPointBudget`, 300; the mockup's 400 was a placeholder) and the reason the army isn't legal yet, in the problem color, as now.
- Compact cards in card-list order, which is the order figures deploy in, exactly as `Picked()` returns today. *My call:* pick order isn't kept, so the draft band and the table row show the army in the same order, and deployment doesn't change. Each has a ✕ that removes it (for a common card, one copy).
- On the right: the preset buttons (one per preset army in `armies.json`), **Clear**, and **Start**, which reads **Done** in lobby mode. Start is enabled only for a legal army, as now.

## 7. Search and filter logic

The matching, filtering and sorting live in a plain C# class with no Godot types, so they can be unit tested.

*My call:* `CardSearch` goes in `src/Tactics.Rules`, next to `Draft`, with tests in `tests/Tactics.Rules.Tests`. Reasons:
- There is no test project for code in `godot/`.
- Adding one is a structural change Travis wants to be asked about.
- This logic is about card data, like `Draft`.

The cost of this: a little non-rules code in the rules project. If Travis would rather have a `Tactics.Game.Tests` project, it can move.

Signature:

```
CardSearch.Find(IReadOnlyDictionary<string, UnitCard> cards, CardQuery q) -> IReadOnlyList<UnitCard>
```

`CardQuery` holds Text, Factions, Kinds, Ranged, Special, Flying, MaxCost and Sort.

## 8. The table (mockup 3)

`RosterPanel` is replaced by card rows. It already gathers every player's visible orders, Feints and turn state; that logic is kept and moved, and only its drawing changes. Today the round's status and turn strip sit in a panel above the roster; that panel stays at the top left.

**Your row:**
- Your units as Compact cards, along the bottom-left edge of the screen, in deploy order, with a label above: `■ Your army · 16 life`, in your player color.
- The **marker holder** (the slimmed-down `OrderTray`) sits to the right of the row: the chips I, II, III and Feint, and **Confirm orders**.
- The message line, the End activation button and the dice tray keep their places. The dice tray and move panel move up if they would cover the row; the builder checks this at 1280×720.

**Other players' rows:**
- One group per other player, stacked down the left column under the status panel.
- Each group is headed `■ Player 2 · 17 life` in that player's color, with "(ally)" after allies. It holds that player's units as Small cards, wrapping to a second line if needed.
- When the groups would be taller than the room above your row, the cards shrink from 100 to 80 px, and then the column scrolls.

**Tokens on cards:**
- **Order markers** are round gold coins with I, II, III or F.
  - Your own and your allies' markers show their faces. Enemy markers show face down ("?") wherever they lie once turns begin, just as the roster does now.
  - The marker being played glows. Played markers fade, and revealed enemy markers turn face up.
  - Visibility comes only from `PlayerView.For` and the rules' revealed counts, as the roster does it today.
- **Wound counters:** for a hero, a red counter showing how many wounds it has taken (hidden at 0). For a squad, one dot per figure, light for living and dark for destroyed, in the top-right of the art box. Squad figures have 1 life, so they need no wound counter.
- **Fallen:** a unit with no living figures gets the dark "FALLEN" overlay, and its card stays in place.
- **Active:** the unit whose turn it is lifts its card by about 16 px and glows. This follows the playback events (`ShowTurn`), as the roster does now.

**Placing orders:**
- You **drag** a chip from the holder and drop it on one of your cards. Godot's built-in drag and drop (`_GetDragData` / `_CanDropData` / `_DropData`) does the work.
- **The click flow still works.** Click a chip, then click a card or a figure on the board. So does picking a placed marker up again: drag it off the card, or click it.
- A marker dropped on a card goes on that unit. `OrderDraft` keeps a figure id per slot, used for the floating marker over the board; when placed from a card, the figure is the unit's first living figure.
- A drop onto a card that isn't yours is refused, and the card shows no drop highlight.
- Markers on your cards and the floating markers over your figures always agree, because both are drawn from the one `OrderDraft`.

## 9. The large card

- **Clicking a figure** on the board, or **a card** in any row, opens that unit's Full card, docked at the right edge under the log (mockup 3). It has a ✕, and Esc closes it before the pause menu opens. Clicking another figure or card replaces it. *My call:* clicks on the board never close it otherwise, because clicking an empty hex is how you move, and the special-attack buttons live on this card. While it's open, its tokens update live.
- **Clicking a card in a row** does what clicking a roster unit does today (`UnitClicked`: GameController and `HumanTurnController` decide, such as selecting your active unit or framing the camera on it), and also opens the large card.
- **Special-attack buttons** (now in `UnitCardPanel.SetSpecials`) sit under the large card's ability text when it shows your active unit and a special attack can be used. Their behavior is unchanged.
- The figure under the cursor on the board gets the hover preview's Full card only if that proves cheap; otherwise the large card on click is enough. *(Left to the builder.)*

## 10. Online and lobby

- The lobby's draft uses the new draft screen in lobby mode, with no map row and "Done".
- The lobby's per-seat line `Army: …` stays text. *(My call: fitting cards there is a lobby redesign, not this work.)*
- In online matches the table shows other seats by name (`MatchNaming`). Allies' orders face up and enemies' face down follow the same rules as offline.

## 11. Verification

- Rules tests for `CardSearch`:
  - text matching name, ability text, kin and calling;
  - each filter, and how filters combine within and across groups;
  - each sort, with ties broken by name;
  - an empty query returns every card.
- Screenshot runs at 1600×900 and 1280×720, looked at:
  - `--open=draft`, showing the row, filters and army band;
  - a match during order placement and during turns;
  - a 4-player match (`--players=4`) to check the left column;
  - the large card with a special-attack button (Ruinmaw or Master Grell).
- The headless autoplay still prints `Game over:`. The online host-and-join smoke run still reaches the same hash on both sides.
- `dotnet build godot` has no new warnings, and the fast tests stay green.

## 12. Left to the builder

- Exact pixel sizes, fonts and spacing within the mockups' look.
- How the ‹ › buttons step: by one card or by a page.
- Whether the draft row snaps to cards.
- Where exactly the dice tray and move panel go if they clash with your row.
- Whether the board hover preview from section 9 is worth it.
- New dev options for screenshots, such as `--open=card:<unitId>`, if useful.
