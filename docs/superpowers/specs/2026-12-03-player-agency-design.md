# Player Agency Pass: Design

Date: 2026-12-03 · Requested by Travis · Status: decisions made by Travis 2026-12-03

## 1. Problem

The first playable prototype works, but it feels like watching the computer play instead of playing a game. Specific causes in the Godot layer:

- The order dialog pre-fills Orders I, II and III with your first three units, so you can just press Confirm.
- Clicking a red target attacks at once. Attack and defense dice are rolled in the same instant and flash as text for 1 second. You never see the dice counts or press a roll button.
- Initiative is rolled for you, computer actions follow each other with no pause, a move happens on one click with no path shown, and Leap is chosen silently.
- At the start of your turn the game shows the first figure's card for you.

## 2. Goal

Every decision and every roll on the human's side is a deliberate player action, and the computer's actions are paced so you can follow them. **No rules change:** the dice results are still produced by `GameRules.Apply` from the seeded RNG. The "roll" buttons choose *when* you see a result that is already decided. That keeps the rules deterministic, the computer opponent fair, and online play possible.

## 3. Decisions (Travis, 2026-12-03)

1. **Orders: place markers on figures.** An order tray shows chips I, II and III. You pick a chip, then click one of your figures on the board to put that order on its unit. The marker floats above the figure; only you see your own markers. You can pick a placed chip back up. Confirm is enabled only when all three chips are placed. Nothing is pre-filled. After you confirm, your markers stay over your figures and each one disappears when it's revealed (or skipped).
2. **Attacking: preview, then Roll.** Clicking a red target opens an attack panel. It shows the attack dice and the defense dice with each source listed: base stat, higher ground, and an ability by its card name (Hold Fast, Shield Wall, Volley). It also shows expected wounds and the chance to destroy the target. **Roll** attacks; **Cancel** (or Esc) backs out with nothing spent. The dice then reveal one at a time.
3. **Defending: press Roll defense.** When the computer attacks one of your figures, its attack dice reveal, then play waits until you press **Roll defense**, and your defense dice reveal.
4. **Initiative: press Roll.** After every player has committed orders, an initiative panel shows a d20 per player. You press **Roll for initiative**, the rolls reveal, then the turn order appears and **Begin** starts the round.
5. **Pacing of computer actions.** Each computer action takes at least a short moment. Every turn opens with a banner naming the player, the order and the unit. When a computer turn ends, a banner says "<unit>'s turn is over".
6. **Move preview.** With a figure selected, hovering a blue hex shows the path, its move cost out of the figure's Move, and any disengage strikes it will take, by name. Clicking a blue hex selects it as the destination. Clicking it again (or pressing **Move**) moves. When the hex can be reached with or without Leap, a **Use Leap** toggle chooses; when only Leap reaches it, the preview says so.
7. **Choose your own figure.** Your turn starts with no figure selected and no card shown. Your active unit's figures are outlined, and you click the one you want to act with.

## 4. Constraints

- `Tactics.Rules` and `Tactics.Ai` stay free of Godot. New rules-side code is limited to read-only queries the UI needs, such as which dice modifiers apply and what a move would cost. Those queries are pure, deterministic and tested.
- The combat-dice query must be the single source of truth: `Combat.AttackDice`/`DefenseDice` are the sums of the modifiers the panel shows, so the preview can never disagree with the roll.
- Labels the player reads (such as "Higher ground") are made in the Godot layer. The rules return kinds and data (ability names come from card data), not display text.
- `--autoplay` (computer plays every seat) must still run unattended: every wait-for-the-player step passes on its own in that mode.
- Nothing assumes two players. Initiative and banners list every player.
- All pacing times are named constants in one place, scaled by the existing `--speed` option.
