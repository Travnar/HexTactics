# Room settings: rounds, army points and draft style

Date: 2026-12-06 · Requested by Travis · Approach A chosen.

## 1. Intent

Before a match, whoever sets it up can change its rules: how many rounds it lasts, how many points each army gets, and how the draft works. Each setting starts at today's value, so going straight on without changing anything plays exactly as the game does now. The point is variety: short skirmishes, big-army games, and a draft where players compete for the same cards.

## 2. Goals, non-goals, anti-goals

**Goals**
- A **Match settings** step before the draft screen when playing against the computer.
- The same settings in the **online lobby**, set by the host and shown to everyone.
- Three settings:
  - **Rounds:** 6 to 20, default 12.
  - **Army points:** 150 to 600 in steps of 50, default 300.
  - **Draft style:**
    - **Copies allowed** (default): today's rules. A hero is unique, once per army; a squad may be taken as many times as points and the start zone allow.
    - **One per army:** nothing repeats within an army, squads included. Players still draft on their own, at the same time.
    - **One per match:** each card can be in only one army in the whole match. Players **take turns** picking one card at a time (Travis chose taking turns over first come, first served).
- The turn draft works against the computer (it picks on its turns) and online (everyone watches the picks happen).
- The rules, the computer and online play all honour the settings the same way. Online matches stay in step, as they do today.

**Non-goals**
- Other settings for now, such as the number of computer opponents offline, teams offline, a pick timer, or banned cards. The settings bundle should make adding one later easy, but none is built now.
- Saving settings between sessions. Each new match starts at the defaults (online, the lobby keeps the host's last choice until they leave).
- Balance work for the new point values. The computer still drafts sensibly at any budget.

**Anti-goals**
- Defaults that play differently from today. Ignoring the settings must give exactly today's game.
- Online players seeing a different round limit or budget from the host. The settings travel with the match.
- A turn draft that can stall forever: if a player has nothing they can still take, they pass automatically.

## 3. Constraints

- The project architecture holds:
  - The rules live in `src/Tactics.Rules` and the opponent in `src/Tactics.Ai`, both pure C# with no Godot.
  - Godot only shows what the rules decide.
  - Everything is deterministic for a given seed.
  - The computer uses the same commands and queries as a human.
  - Nothing assumes two players.
- **Where the fixed values live now:**
  - `Constants.MaxRounds` (12): used by `GameRules`' end-of-game check, the HUD's "Round N of 12", `MatchNaming`'s end detail and How to Play.
  - `Constants.ArmyPointBudget` (300): used by `Draft.Validate` callers in `GameController`, `GameController.Online`, `Lobby.SetArmy`, `DraftPanel` and `StartPanel`.
  - Both stay as the defaults. The live values come from the settings.
- **Online:**
  - The host's `Lobby` record is the authority.
  - `StartInfo` already carries what clients need to build the same `GameState`. The settings join it.
  - Changing the wire format means bumping `Protocol` (its version is checked in `Hello`).
- The draft screen (`DraftPanel`, the card browser from the army cards work) is reused for every style.

## 4. Approaches

- **A. One shared rules engine (chosen).**
  - The settings are one record in `Tactics.Rules`, carried by the `GameState` and the `Lobby`.
  - The turn draft is a separate, pure piece of the rules: a draft session with whose pick it is, what's taken and who has passed.
  - The offline game and the online host both run that same session, and the computer picks through it.
  - It is built and tested once, and stays in step online the same way matches do.
- **B. Build the turn draft twice**, once in the offline game and once in the online lobby. It's quicker to start, but the two copies would drift apart. Rejected.

**Order of work.** Each step is playable on its own:
1. The settings and the screens for them. The round limit, the point budget, and "one per army".
2. The turn draft for "one per match", against the computer.
3. The turn draft online.

## 5. The settings

- `MatchRules` is a record in `Tactics.Rules` with:
  - `Rounds` (int)
  - `ArmyPoints` (int)
  - `DraftStyle` (enum: `Copies`, `OnePerArmy`, `OnePerMatch`)
- `MatchRules.Default` is `(12, 300, Copies)`, built from `Constants.MaxRounds` and `Constants.ArmyPointBudget`.
- Ranges are checked in one place (`MatchRules.Validate` or similar), so the screens, the lobby and network input all refuse a bad value the same way.
- **The game state carries it.** `GameSetup.Create` takes a `MatchRules` (defaulting to `Default`, so existing callers and tests keep working).
  - `GameRules` ends the game after `rules.Rounds` instead of `Constants.MaxRounds`.
  - The HUD, `MatchNaming` and anything else that shows the round limit read it from the state.
- **Army checks.** `Draft.Validate` learns the draft style:
  - Copies: today's check.
  - One per army: any repeat is refused, with a reason in the same style as today's ("Rampart Hammers can be taken only once in this match's draft" or similar).
  - One per match: each army is also one-per-army. The turn draft (section 7) enforces that no card is in two armies.
  - Every caller passes the match's points and style instead of the constant.
- **The computer's army.** `ArmyDrafter.Choose` takes the style as well. Under one per army it never repeats a card. Under one per match it is not used; the turn draft has its own picker (section 7).
- **How to Play** words the round limit and the budget as defaults ("12 rounds unless the match settings say otherwise", or similar), and describes the three draft styles in a short paragraph.

## 6. Where you set them

**Against the computer**
- **Flow:** Play → a new Match settings screen → the draft screen.
- **The screen:**
  - Rounds and Army points as steppers (− value +), clamped to their ranges.
  - Draft style as three choices, each with one line saying what it means.
  - **Continue** goes on to the draft; **Back** returns to the title.
  - It opens on the defaults each time.
- The draft screen's intro and totals line show the chosen budget ("… up to 450 points").
- The map is still picked on the draft screen, as today.
- **Under one per match** the draft screen opens with the map list and a **Begin draft** button; the browser shows cards but you can't add any yet. *(My call.)*
  - Begin draft locks the map and creates the turn draft with each seat's start-zone size; the computer may then pick first.
  - **Back** during the draft abandons it and returns to the Match settings screen.

**Online**
- The lobby panel gains a Match settings section, next to the map choice and the "armies shown" toggle.
- Only the host can change it; everyone sees the current values.
- **When the host changes a setting:**
  - Every Ready clears, as a map change does today.
  - An army already drafted that no longer fits (over the new budget, or a repeat under one per army) stays in the seat but can't be readied until it's fixed. `SetReady` refuses it with `Draft.Validate`'s reason.
- **Under one per match:**
  - Armies aren't drafted in the lobby one at a time. Instead, once the seats are settled (no open seats), the host presses **Start draft**, and the turn draft runs for everyone (section 8).
  - When it ends, every seat has its army and Ready works as today.
  - The lobby tracks the turn draft's state: not started, running, or done. *(My call.)*
  - Switching the style **to** one per match clears every army drafted so far.
  - Under one per match, Ready and Start need the draft to be done, so armies that weren't turn-drafted can never start a one-per-match game.
  - Changing a setting, the map or the seats once the draft has started (running **or** done) cancels it, clears every army and sets it back to not started. A new budget or map changes what every pick could have been, so the whole draft is redone.
- **"Armies shown"** has no effect under one per match, because picks are public. The toggle is greyed out with a tooltip saying so.

## 7. The turn draft (rules)

A pure `DraftSession` record in `Tactics.Rules` holds:
- the card pool,
- the `MatchRules`,
- the seats in pick order, each with its start-zone size,
- each seat's picks so far,
- which seats have passed,
- whose turn it is.

**Order: back and forth.**
- A random seat order is drawn from the session's seed and shown to players.
- Picks then go 1, 2 … N, N … 2, 1, 1, 2 …, skipping seats that have passed.

**Each turn the player either:**
- **Picks** one card that is still free (in no army yet, theirs included) and still fits their remaining points and start zone. The card is now theirs and gone for everyone else.
- **Passes.** They are done; their army is final.

**Passing and the end**
- A seat with nothing it can still take passes automatically, with no input.
- The draft ends when every seat has passed.
- A seat that ends with an empty army is a problem the builder must handle. The proposal: a player can't pass with nothing, and if they can't afford any card at all the draft can't start, with a clear reason. This can only happen with a tiny budget against a large card pool, which the 150-point minimum should prevent in practice.

**It is driven by commands, like the match.**
- `DraftPick(seat, cardId)` and `DraftPass(seat)` each return the new session or the reason they're refused (not your turn, card taken, doesn't fit, unknown card).
- The same seed and the same commands always give the same draft.

**The computer's picker**
- A function in `Tactics.Ai` that, given the session and a seat, returns that seat's next command.
- It sees only what any player sees: the free cards, its own picks, its remaining points and zone.
- It is deterministic from a seed and quick, well under a second.
- How it values cards is left to the builder. It should spend most of its points and not pass while a sensible pick remains, as `ArmyDrafter` does today.

## 8. The turn draft (screens)

**The draft screen in turn mode**
- It is the same card browser, with search, filters and sorting.
- **Taken cards** stay in the browser, greyed, with the taker's name in their colour. They can't be added. Your own picks go to your army row as today.
- **A turn strip** shows the pick order, with the current picker lit. A line reads "Your pick" or "{name} is picking…".
- **Adding a card** works only on your turn, and adds one card. That pick is final: picks can't be taken back, so the army row's remove ✕ is hidden in this mode.
- **Done drafting** passes. It asks for confirmation if you still have points to spend.
- **The computer** picks after a short pause, so you can see what it took. The pause uses `Pacing`, so the game speed setting applies.
- When the draft ends:
  - **Against the computer:** the match starts as it does today when you press Start.
  - **Online:** everyone returns to the lobby with their armies set, ready to ready up.

**Online specifics**
- The host runs the `DraftSession`.
- Clients send pick and pass requests as new messages. The host checks them and sends the updated session to everyone, as it does with `LobbyChanged`.
- **A human player who drops out or leaves during the draft cancels it** (Travis's choice). Their seat opens as it does today through `Lobby.Leave`, every army is cleared, the draft goes back to not started, and everyone gets a notice naming who left. The host starts it again once the seats are settled. There is no Away state and no rejoin during a draft.

## 9. What's left to the builder

- The exact names of new types and messages, and whether `MatchRules` sits on `GameState` itself or on an info record the state already carries.
- How the settings screen and the lobby section look, using `UiTheme` and `Ui` as every other panel does.
- The computer's pick heuristic for the turn draft.
- The wording of refusal reasons and the How to Play paragraph, in the game's voice.
- Dev options and match-script commands for testing (for example `--rounds=`, `--points=`, `--draft-style=`), following the existing ones.

## 10. Testing

- **Rules tests:**
  - the round limit ends the game at the set round;
  - `Draft.Validate` under each style;
  - `DraftSession` order, picks, refusals, auto-pass, the end, and determinism;
  - `GameSetup` with non-default rules.
- **AI tests:**
  - `ArmyDrafter` under one per army never repeats;
  - the turn-draft picker always makes a legal pick and finishes a draft.
- **Net tests:**
  - settings reach every client in `StartInfo`, and a client's game ends on the same round as the host's;
  - an online turn draft with a computer seat completes, and refuses an out-of-turn pick.
- **Match scripts and screenshots** cover:
  - the settings screen;
  - a non-default round count shown on the HUD;
  - an offline turn draft against the computer through to the match.
