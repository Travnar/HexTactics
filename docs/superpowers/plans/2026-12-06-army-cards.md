# Army Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every unit becomes a tall card. You draft by browsing a row of cards with search and filters. In a match, each player's cards lie along the screen edges with order markers and wound counters, and the order markers are dropped onto them. Clicking a unit opens its full card.

**Architecture:**
- **One card control.** A single Godot control, `CardView`, comes in three sizes (Full, Compact, Small) and draws the card and its tokens.
- **Filtering logic outside Godot.** The draft's search, filter and sort logic is a plain C# class (`CardSearch`) in `Tactics.Rules`, so it can be tested.
- **Same public surfaces.** `RosterPanel` (the roster) is replaced by `CardTable`, and `UnitCardPanel` (the unit card) is rebuilt around a Full `CardView`. Both keep the public methods `GameController`, `HumanTurnController`, `OrderMarkers` and `MatchScript` already call, so the match flow is untouched.

**Tech Stack:** Godot 4.7 .NET, C# (net8.0), xUnit.

**Spec:** `docs/superpowers/specs/2026-12-06-army-cards-design.md`. Mockups: `.superpowers/brainstorm/cards/1-card.png`, `2-draft.png`, `3-match.png` (local only).

## Global Constraints

- The art box stays empty. `VisualCatalog.CardArt(string cardId)` returns `Texture2D?` and is always null for now.
- The card edge color is `VisualCatalog.CardEdgeColor(faction) = FactionColor(faction).Darkened(0.35f)`. `FactionColor` itself must not change.
- The point budget is `Constants.ArmyPointBudget` (300). Never hard-code 300 or 400.
- The army order is card-list order: `DraftPanel`'s pick list is as it is today, and it is also the deploy order.
- No rules behavior changes. `Tactics.Ai` is untouched.
- It must work for 2 to `Constants.MaxPlayers` (8) players and with teams. Allies' orders face up and enemies' face down, as `PlayerView.For` and the roster's current logic decide.
- It must work in online lobby mode (`DraftPanel.SetLobbyMode(true)`: no map row, the button reads "Done").
- The big card closes only with ✕, Esc, or by opening another unit. Board clicks never close it.
- Commits use conventional style (`feat(godot):`, `feat(rules):`, `test:`, `docs:`), with no Co-Authored-By trailer and no "Generated with" line.
- Godot runs: pass `--audio-driver Dummy` before `--path`, and add `--position -10000,-10000` for windowed or screenshot runs.
  - `G` = `C:/Users/Travis Zillmer/Downloads/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64_console.exe`.
  - Use `--resolution 1280x720` for the small-screen checks.

## Review Focus

1. Long names at the Small and Compact sizes ("Sibyl Vash, Who Reads the Rust", "Wrenna of the Twin Quarrels") wrap to two lines or end in "…", never overflow the card. Checked in Task 2's gallery.
2. Eight players: the left column of other players' rows must not overlap your row or the dice tray. Cards shrink to 80 px, then the column scrolls. Checked in Task 5 with `--players=8`.
3. A common card taken three times: the tag reads "In army ×3", ✕ in the band removes one copy, and the table shows "II"/"III" names. Checked in Task 3 with the match script and the draft screenshot.
4. A marker dropped where it can't go (an enemy card, a fallen unit's card, or outside order placement) is refused with no highlight. A marker dragged off a card and dropped on nothing goes back to the holder. Checked in Task 6 with match-script `expectdrop` lines.
5. Search with stray spaces or capitals, or filters that exclude everything: results trim and ignore case, and an empty result shows "No cards match." with Clear filters. Covered by Task 1 tests and Task 3's screenshot.

---

### Task 1: `CardSearch` (search, filters, sort)

**Files:**
- Create: `src/Tactics.Rules/CardSearch.cs`
- Test: `tests/Tactics.Rules.Tests/CardSearchTests.cs`

**Interfaces:**
- Produces:
  ```csharp
  public enum CardSort { Cost, Name, Faction, Life }
  public sealed record CardQuery
  {
      public string Text { get; init; } = "";
      public IReadOnlySet<string> Factions { get; init; } = new HashSet<string>();   // empty = any
      public IReadOnlySet<UnitKind> Kinds { get; init; } = new HashSet<UnitKind>();  // empty = any
      public bool Ranged { get; init; }    // Range > 1
      public bool Special { get; init; }   // SpecialAttacks.Of(card).Any()
      public bool Flying { get; init; }    // card.Has(Abilities.Flying)
      public int? MaxCost { get; init; }   // Points <= MaxCost
      public CardSort Sort { get; init; } = CardSort.Cost;
  }
  public static class CardSearch
  {
      public static IReadOnlyList<UnitCard> Find(IReadOnlyDictionary<string, UnitCard> cards, CardQuery q);
      public static bool Matches(UnitCard card, string text);
  }
  ```
- Text matching: the trimmed text, case ignored, as a substring of any of:
  - the name, faction, kin or calling;
  - any ability's name or text.
- Empty text matches every card. The three flag filters (Ranged, Special, Flying) must all hold when set.
- Sort keys:
  - Cost: Points ascending.
  - Name: ordinal, case ignored.
  - Faction: faction, then Points.
  - Life: `Life * FigureCount` descending.
- Ties always break by Name, then Id. Unit ids in a match look like `0:master_grell` (seat, then card id; copies add `#2`).

- [ ] **Step 1: Write the failing tests** in `CardSearchTests.cs`, using `TestGames.Cards` (the real `data/cards.json`):
  - `EmptyQuery_ReturnsEveryCard_ByCost`: the count equals `Cards.Count`; points never go down; the first card is the cheapest.
  - `Text_MatchesNameIgnoringCaseAndSpaces`: `"  KESH "` gives exactly `kesh_brokenchain`.
  - `Text_MatchesAbilityText`: `"disengage"` includes `vell_thornwise` (Slip Away's text).
  - `Text_MatchesKinAndCalling`: `"ashborn"` gives only Ashborn cards and includes `kesh_brokenchain`; `"mystic"` includes `chainspeaker_orra`.
  - `Factions_AreAlternatives`: `{Ironbound, Unfettered}` returns every card; `{Ironbound}` returns no Unfettered card.
  - `Groups_AllMustHold`: `Factions={Unfettered}, Kinds={Squad}` gives only Unfettered squads, and includes `ashmark_skirmishers`.
  - `Ranged_IsRangeAboveOne`: every result has `Range > 1`, and `chainspeaker_orra` is in it.
  - `Special_HasSpecialAttack`: includes `ruinmaw` and `master_grell`, and excludes `warden_halveth`.
  - `Flying_IncludesWingsAndFlying`: includes `ruinmaw` (ability id `flying`, named "Wings") and `gallows_kite`.
  - `MaxCost_IsInclusive`: with `MaxCost = 70`, `chainspeaker_orra` (70) is in and `warden_halveth` (85) is out.
  - `NothingMatches_ReturnsEmpty`: `"zzzz"` gives an empty list.
  - `Sorts_BreakTiesByName`:
    - Name sort is alphabetical.
    - With Cost sort, the 70-point cards appear in name order.
    - Life sort puts `ruinmaw` (7) before a 4-life hero.

- [ ] **Step 2: Run** `dotnet test tests/Tactics.Rules.Tests --filter CardSearchTests`. Expected: the build fails because `CardSearch` is not defined.
- [ ] **Step 3: Implement** `CardSearch.cs` as specified in the Interfaces block.
- [ ] **Step 4: Run** the same command. Expected: 12 passed. Then run `dotnet test --filter "Category!=Slow"`; expected: all green.
- [ ] **Step 5: Commit** with `feat(rules): card search, filters and sorting for the draft`.

### Task 2: `CardView`, the card control

**Files:**
- Create: `godot/scripts/ui/CardView.cs`
- Modify:
  - `godot/scripts/VisualCatalog.cs`: add `CardEdgeColor` and `CardArt`.
  - `godot/scripts/DevOptions.cs` and `godot/scripts/GameController.cs`: add `--open=cards`.

**Interfaces:**
- Produces:
  ```csharp
  public enum CardSize { Full, Compact, Small }
  public enum MarkerState { Pending, Playing, Played, FaceDown }
  public readonly record struct MarkerToken(string Face, MarkerState State, int Slot = -1); // Face: "I".."III", "F", "?"; Slot >= 0 only for your own draggable markers
  public partial class CardView : PanelContainer
  {
      public CardView(UnitCard card, CardSize size, float width = 0);  // width 0 = size default: Full 280, Compact 150, Small 100
      public UnitCard Card { get; }
      public CardSize Size { get; }
      public string? UnitId { get; set; }         // set on table cards
      public void SetTitle(string name);          // default card.Name; the table passes Hud.UnitCardName (copy numerals)
      public void SetLife(int left, int total);   // Life box shows "left/total" (hero) or living/figures (squad)
      public void SetFigures(int living, int total); // squad dots (light = living, dark = destroyed), in the art box's top right
      public void SetWounds(int wounds);          // hero wound counter, hidden at 0
      public void SetMarkers(IReadOnlyList<MarkerToken> markers);
      public void SetPicked(int count);           // 0 none, 1 "In army", n "In army ×n"; gold outline when > 0
      public void SetDimmed(string? reason);      // non-null: darkened, TooltipText = reason
      public void SetActive(bool on);             // lifted 16 px, orange glow
      public void SetFallen(bool on);             // dark overlay "FALLEN"
      public bool HoverPreview { get; set; }      // Compact/Small: show a Full card beside it after 0.3 s hover
      public bool AcceptsOrders { get; set; }     // a drop target for order markers (Task 6)
      public HBoxContainer Specials { get; }      // Full only: an empty row under the abilities, for special-attack buttons
      public event Action? Clicked;               // left click on the card (not on a marker)
      public event Action<int>? MarkerClicked;    // left click on your own marker: its slot
      public event Action<int>? OrderDropped;     // Task 6
  }
  ```
- Layout follows mockup 1 and spec section 5:
  - **Title bar:** Cinzel name, plus a gold coin with the points.
  - **Art box:** a `Panel` with a vertical gradient from `CardEdgeColor(faction)` at 35% blended into `#120f0c`, holding `CardArt(card.Id)` when it isn't null.
  - **Type line:** reuses `UnitCardPanel.TypeLine`'s wording, plus ` · Hero` or ` · Squad of N`.
  - **Five stat boxes:** Life, Move, Range, Atk, Def.
  - **Parchment ability panel:** `Ui.Rich` with dark text, `[b]Name.[/b] text` per ability, or *No abilities*.
  - **Footer:** the faction and `Climb N`.
- What each size shows:
  - Compact hides the type line, the abilities, the footer and the stat labels.
  - Small also hides the coin.
  - Names wrap to at most 2 lines with an "…" overrun.
- Fonts come from `UiTheme`, and all sizes scale from `width`.
- Markers are drawn as gold coins down the card's left edge, the way they appear in mockup 3. Their looks:
  - FaceDown: grey, with "?" on it.
  - Played: 35% alpha.
  - Playing: an orange glow.

- [ ] **Step 1: Add the `--open=cards` gallery.** In `GameController`'s `_dev.Open` handling, a full-screen dark panel shows the following:
  - **Row 1:** Full cards for `warden_halveth`, `gaol_sentinels`, `ruinmaw` and `sibyl_vash`.
  - **Row 2:** Compact cards for the same four, plus `wrenna_twin_quarrels`, in these states:
    - picked 1, picked 3 and dimmed ("Over budget");
    - active with markers `II`, Playing;
    - Halveth with 2 wounds and an `I`, Played marker;
    - Sentinels with figures 2/3;
    - a fallen card.
  - **Row 3:** Small cards for all 5, with `?` FaceDown markers.
- [ ] **Step 2: Run** `"$G" --audio-driver Dummy --position -10000,-10000 --path godot -- --open=cards --screenshot=<scratchpad>/cards.png --frames=20` before the class exists. Expected: the build fails (`CardView` not found). That is this task's RED.
- [ ] **Step 3: Implement** `CardView`, `VisualCatalog.CardEdgeColor` and `VisualCatalog.CardArt`.
- [ ] **Step 4: Run** `dotnet build godot` (expected: no new warnings), then the screenshot command, and look at the image. Expected:
  - every part of the card matches mockup 1, with an empty art box;
  - long names wrap or end in "…" inside the card at all sizes (Review Focus 1);
  - tokens and states are visible as listed.

  Repeat with `--resolution 1280x720`.
- [ ] **Step 5: Commit** with `feat(godot): the army card control, in full, compact and small sizes`.

### Task 3: The draft as a card browser

**Files:**
- Modify:
  - `godot/scripts/ui/DraftPanel.cs`: rewrite the list part; the map row is unchanged.
  - `godot/scripts/ui/StartPanel.cs`: full-screen layout.
  - `godot/scripts/ui/UnitCardPanel.cs`: `DraftPanel` no longer calls its helpers.

**Interfaces:**
- Consumes: `CardSearch.Find` and `CardQuery` (Task 1); `CardView`, `SetPicked` and `SetDimmed` (Task 2).
- Keeps `DraftPanel`'s public surface unchanged: `Setup`, `SetMaps`, `ShowMapError`, `PickMap`, `SetLobbyMode`, `MapPicker`, `StartRequested`, `MapPicked`.
- Adds `public void SetQuery(CardQuery q)`, which updates the chips and search box and refreshes; it is for screenshots.

- [ ] **Step 1: Add dev option** `--draft-query=<text>|<chips>`, which calls `SetQuery` after the draft opens. `<chips>` is a comma list of `ironbound`, `unfettered`, `hero`, `squad`, `ranged`, `special`, `flying` and `max=N`.
- [ ] **Step 2: Run the RED check:** `--open=draft --draft-query=zzzz --screenshot=... --frames=30`. Expected: today's list panel, with no search box. That is the RED.
- [ ] **Step 3: Implement**, following mockup 2 and spec section 6:
  - **Top bar:**
    - a `LineEdit` that refreshes on `TextChanged`;
    - chip toggle buttons: All, one per faction found in `cards`, Heroes, Squads, Ranged, Special attack and Flying;
    - an "Up to N pts" button that cycles through All, 60, 80, 100 and 150;
    - a Sort `OptionButton` (Cost, Name, Faction, Life);
    - a count label: `· 23 cards` or `· 7 of 23 cards`.
  - **The map row** sits under the bar.
  - **The card row:** a `ScrollContainer` (horizontal only) holding Full `CardView`s from `CardSearch.Find`.
    - The wheel scrolls sideways.
    - ‹ › buttons step by one card width plus the gap.
    - With no results, it shows "No cards match." and a Clear filters button.
  - **Clicking a card:**
    - an unpicked unique card is added;
    - a picked unique card is removed;
    - a common card adds a copy.
  - **Dimming:** a card is dimmed when `Draft.Cost` of the army plus that card exceeds `Constants.ArmyPointBudget`, or `Draft.Figures` exceeds the zone size. The tooltip is `Draft.Validate`'s message for that hypothetical army. A dimmed card ignores clicks, except to remove a picked unique.
  - **The army band** at the bottom:
    - the heading `Your army · {cost} / {Constants.ArmyPointBudget} points · {figures} of {zoneSize} figures`;
    - the reason line;
    - Compact cards in `Picked()` order, each with a ✕ that removes one copy;
    - preset buttons, Clear, and Start (or Done in lobby mode).
  - **`StartPanel`:** fills the screen with 24 px margins instead of the 760 px centered box. The heading, intro and Back stay.
- [ ] **Step 4: Verify** with screenshots at 1600×900 and 1280×720, and look at each:
  - `--open=draft`: matches mockup 2, and the budget reads `/ 300`.
  - `--open=draft --draft-query=zzzz`: shows "No cards match." with Clear filters (Review Focus 5).
  - `--open=draft --draft-query=|unfettered,squad`: shows only Unfettered squads.
  - `--open=draft --start=gaol_sentinels,gaol_sentinels,gaol_sentinels,warden_halveth` (`--start` takes a comma list of card ids, and the draft opens with it picked): the tag reads "In army ×3", and the band shows three Sentinels (Review Focus 3). If `--start` with `--open=draft` doesn't preload the draft, make it do so.
  - `--open=lobby-draft`: no map row, and the button reads "Done".
  - The headless autoplay still prints `Game over:`, since it drafts through `DraftPanel`'s ids.
- [ ] **Step 5: Commit** with `feat(godot): draft by browsing army cards, with search and filters`.

### Task 4: The large card

**Files:**
- Modify:
  - `godot/scripts/ui/UnitCardPanel.cs`: host a Full `CardView` with a ✕.
  - `godot/scripts/ui/Hud.cs`: dock it at the right, under the log (top-right offset `(-310, 250)`).
  - `godot/scripts/GameController.cs`: Esc via `_flow.MatchEscape`.
  - `godot/scripts/MatchScript.cs`: add `expectcard`.

**Interfaces:**
- `UnitCardPanel` keeps `ShowFigure(GameState s, Figure f)`, `SetSpecials(IEnumerable<(string Id, string Name)>)`, `SpecialPressed` and `Visible`.
- It adds:
  - `public string? UnitId { get; }`
  - `public void Refresh(GameState s)`: re-reads life, wounds and figures for the shown unit; GameController calls it wherever it refreshes the table.
  - `public bool CloseIfOpen()`
- The special-attack buttons go into `CardView.Specials`.
- `TypeLine` and `AbilityLines` move to `CardView` as `public static` methods (used by Task 2).
- `MatchEscape` becomes `() => _hud.Card.CloseIfOpen() || _turn.BackOut()`. Esc closes the card before backing out of aiming. *Ruling for the implementer: if `BackOut` should win while aiming, swap the order and note it in the commit.*

- [ ] **Step 1: Write the match script** `tools/match-scripts/large-card.txt` (next to the existing scripts):
  ```
  select <an enemy unit id from --start's opponent>
  expectcard <that id>
  esc
  expectcard none
  select 0:ruinmaw
  expectcard 0:ruinmaw
  quit
  ```
  `expectcard <id|none>` passes when the large card shows that unit, or nothing.
- [ ] **Step 2: Run** with `--start=<army with ruinmaw> --match-script=... --screenshot=...`. Expected: FAIL (`expectcard` is unknown, or the card is not a `CardView`).
- [ ] **Step 3: Implement** as described in the Interfaces block.
- [ ] **Step 4: Run** again. Expected: every check passes. Look at the screenshot: the card is docked right under the log, as in mockup 3, and the special-attack button sits under Ruinmaw's abilities when it is your turn. Also run `tools/match-scripts/special-aim.txt` and `special-omen.txt` with the `--start` each one names in its header. Expected: they still pass, since the special-attack buttons moved.
- [ ] **Step 5: Commit** with `feat(godot): click a unit to open its full card`.

### Task 5: Cards on the table

**Files:**
- Create: `godot/scripts/ui/CardTable.cs`, replacing `RosterPanel.cs`. Delete `RosterPanel.cs`; it is this feature's own replacement, but tell Travis in the final report.
- Modify:
  - `godot/scripts/ui/Hud.cs`: `Roster` becomes `CardTable Table`. Keep the status panel at the top left. Other players' rows go under it, and your row goes along the bottom-left edge.
  - `godot/scripts/GameController.cs`, `HumanTurnController.cs` and `MatchScript.cs`: rename `Roster` to `Table` at each call.

**Interfaces:**
- `CardTable` keeps the `RosterPanel` API:
  - `Refresh(GameState, PlayerId viewer, Func<PlayerId,string> playerName, IReadOnlyList<string?>? draft)`
  - `ShowInitiative(IReadOnlyList<PlayerId>, GameState)`
  - `ShowTurn(PlayerId, int orderIndex, string unitId, bool playing)`
  - `Clear()`
  - `event Action<string> UnitClicked`
- It adds:
  - `public CardView? CardFor(string unitId)`, used by the match script and Task 6.
  - `public Control YourRow { get; }`, so Task 6 can put the marker holder beside it.
- Keep the roster's order-state logic exactly: `_orders`, `_hidden`, `KeepHidden`, `IndexOf`, and the playing/played arithmetic. Its result now becomes `MarkerToken`s per unit instead of BBCode:
  - your own and allies' orders: `Pending`, `Playing` or `Played` with their numerals;
  - the Feint: `"F"`, Pending;
  - enemy markers still down: `"?"`, FaceDown.
- **Your row:**
  - Compact cards, unit order `OrderBy(u => u.FigureIds.Min())` as today, with the label `■ Your army · {RemainingLife} life` in your player color.
  - Your own markers get `Slot` set, so Task 6 can drag them.
- **Other players:** one group each, headed `■ {name}{(ally)} · {life} life` in the player's color, holding Small cards.
  - A group wraps at 4 cards a line.
  - When the column is taller than the room above your row, cards shrink to 80 px, and past that the column scrolls.
- **Each card:**
  - `SetTitle(Hud.UnitCardName(s, unit))`;
  - hero: `SetLife(Life - wounds, Life)` and `SetWounds`; squad: `SetFigures(living, FigureCount)` and `SetLife(living, FigureCount)`;
  - `SetFallen` when no figure is living;
  - `SetActive` for the unit that is playing (from `ShowTurn` with `playing: true`, cleared on the next turn or refresh);
  - `HoverPreview = true`.
- **Clicking a card** raises `UnitClicked(unitId)`. The existing `OnRosterUnitClicked` already opens the large card for units that aren't acting.
- **Room for your row:** the dice tray, move panel and message line move up so they clear it at 1280×720; adjust their offsets in `Hud.BuildMatchHud`. Delete `RosterPanel.BottomReserve` and `ContentWidth`; the status panel width becomes 300.

- [ ] **Step 1: Write the match script** `tools/match-scripts/table.txt`:
  - `expecttable <unitId> <faces>`, where `<faces>` is a comma list of marker faces on that card in slot order, or `-` for none. Use it for one of your units after orders are confirmed and for an enemy unit (`?`).
  - `select <enemy unit id>` then `expectcard <id>`.
- [ ] **Step 2: Run** with `--start=<army>`. Expected: FAIL (`expecttable` is unknown).
- [ ] **Step 3: Implement** as described in the Interfaces block.
- [ ] **Step 4: Verify:**
  - The script passes.
  - Screenshots, looked at:
    - order placement (`--start`, about 60 frames);
    - turns (autoplay, about 700 frames), matching mockup 3 with an active card lifted and wounds visible;
    - `--players=4` and `--players=8` autoplay at 1280×720: the left column doesn't overlap your row or the dice tray (Review Focus 2);
    - a match whose army has two common copies: titles show "II".
  - The headless autoplay prints `Game over:`.
- [ ] **Step 5: Commit** with `feat(godot): each player's army cards on the table, with markers and wounds`.

### Task 6: Placing orders by dropping markers on cards

**Files:**
- Modify:
  - `godot/scripts/ui/OrderTray.cs`: slim marker holder, draggable chips.
  - `godot/scripts/ui/CardView.cs`: drop target and draggable own markers.
  - `godot/scripts/ui/CardTable.cs`: wire drops and marker clicks.
  - `godot/scripts/OrderMarkers.cs`: add `PlaceOnUnit`.
  - `godot/scripts/HumanTurnController.cs`: hook up the table.
  - `godot/scripts/ui/HowToPlayPanel.cs`: update the orders paragraph.
  - `godot/scripts/MatchScript.cs`: add the script commands below.

**Interfaces:**
- **Drag data:** a Godot `Dictionary` `{ "order_slot": int }`.
  - `OrderTray` chips return it from `_GetDragData`, with a coin as the drag preview.
  - Your markers on a `CardView` do too.
- **`CardView` drop:**
  - `_CanDropData` is true only when `AcceptsOrders` is true and the data has `order_slot`. It shows a gold outline while hovering.
  - `_DropData` raises `OrderDropped(slot)`.
- **`CardTable`:**
  - sets `AcceptsOrders` on your living units' cards only while `Phase.AssignOrders` and the tray is open (`public bool OrdersOpen { get; set; }`);
  - raises `public event Action<int, string>? OrderDropped` (slot, unitId);
  - raises `public event Action<int>? MarkerPicked` (slot) when one of your markers is clicked.
- **`OrderMarkers`:**
  - `public void PlaceOnUnit(int slot, string unitId)`: `Draft.Pick(slot)`, then the existing placement on the unit's first living figure (the same path as `ClickWhileAssigning`). Then refresh the tray, markers and table.
  - `public void DragEndedUnplaced(int slot)`: takes the marker off.
- **Drags that miss:** when a marker drag from a card ends unsuccessfully (`NotificationDragEnd` with `!GetViewport().GuiIsDragSuccessful()`), `CardView` calls back through `CardTable` to `OrderMarkers.DragEndedUnplaced(slot)`.
- **Click flows stay:** chip then figure, chip then card (via `UnitClicked`), and clicking a placed marker picks it up (`MarkerPicked`, then `OnChipPressed(slot)`).
- **`OrderTray` layout:**
  - It sits to the right of `CardTable.YourRow`: the title "Round N · place orders", four 56 px coin chips (I, II, III, F) that dim when placed, and Confirm orders.
  - Its hint: `Drag I, II, III and the Feint onto your cards, or pick one and click a card or figure. The Feint is never revealed.`
- **Match script commands:**
  - `drop <slot> <unitId>`: calls the card's drop path with the drag data. It must go through `_CanDropData`, so refusals are real.
  - `expectdrop <slot> <unitId> yes|no`: passes when `_CanDropData` answers that.
  - `pickup <slot>`
  - `confirm`

- [ ] **Step 1: Write** `tools/match-scripts/orders-drop.txt`:
  ```
  expectdrop 0 <enemy unit> no
  drop 0 <your unit A>
  expecttable <your unit A> I
  drop 1 <your unit A>
  expecttable <your unit A> I,II
  pickup 1
  expecttable <your unit A> I
  drop 1 <your unit B>
  drop 2 <your unit B>
  drop 3 <your unit C>
  confirm
  expectdrop 0 <your unit A> no
  quit
  ```
  The last line checks that nothing can be dropped once the orders are confirmed. A fallen unit's card is covered in Step 4's second run.
- [ ] **Step 2: Run** with `--start=<army>`. Expected: FAIL (`drop` is unknown).
- [ ] **Step 3: Implement** as described in the Interfaces block. Floating markers over figures must agree with the cards, since both read the one `OrderDraft`.
- [ ] **Step 4: Verify:**
  - The script passes.
  - A second run plays a round (the `approach` command or `end` turns) until one of your units falls, then `expectdrop 0 <fallen unit> no` in the next order phase (Review Focus 4).
  - Screenshot mid-placement: coins sit on cards, the holder is beside your row, and floating markers show over figures.
  - Existing match scripts that `select` units still pass.
- [ ] **Step 5: Commit** with `feat(godot): place orders by dropping markers on your cards`.

### Task 7: Whole-feature check

- [ ] Run `dotnet test --filter "Category!=Slow"`. Expected: all green, with 12 more rules tests than the baseline.
- [ ] Run `dotnet build godot`. Expected: no new warnings.
- [ ] Run a headless autoplay on Emberfrost and on Chainridge. Expected: `Game over:` both times.
- [ ] Run the online smoke: a `--host` autoplay and a `--join` autoplay on one computer. Expected: both print the same final hash. Also take a screenshot of `--open=lobby-draft`.
- [ ] Run every script in `tools/match-scripts/`, each with the `--start` it names. Expected: all PASS.
- [ ] Commit any fixes, then update the README if it describes drafting or the roster. Its "Play" section doesn't today; leave it if nothing applies.
