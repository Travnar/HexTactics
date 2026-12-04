# Prototype playtest checklist (Windows)

Setup: install the .NET 8 SDK and Godot 4.7 **.NET** edition. Open `godot/project.godot` and press Play (F5).

Tick each item as you play. Note anything that feels wrong, not only bugs.

## Start
- [ ] The title screen shows "Champions of Shackle" over the slowly circling board; **Play** opens the draft screen, which lists all six cards with their costs.
- [ ] Adding and removing units updates "Points X / 300 · N figures".
- [ ] Going over the budget shows the reason and disables **Start**.
- [ ] Both presets, **The Ironbound** and **The Unfettered**, load their armies.
- [ ] Load **The Ironbound** and press **Start**: the game begins with exactly your drafted units.
- [ ] The log names the computer's army ("Computer's army: ...").
- [ ] **Main menu**, then **Play**, returns to the draft screen with your last army still selected.
- [ ] **Esc** on the draft screen returns to the title screen.
- [ ] The draft screen's **Map** list shows Chainridge, Emberfrost Pass and your saved maps; broken maps are greyed out with the reason as a tooltip and can't be picked. Picking a map rebuilds the board behind the draft screen, rechecks your army against that map's start zone, and the match (and **Restart match**, **Rematch**, **Main menu** then **Play**) is played on the picked map.
- [ ] While drafting, no computer figures or life total are shown; after **Start** they appear.
- [ ] The Chainridge map shows stacked hex columns (a central ridge, two tall outcrops, a small pond), with your blue figures on the left and red on the right.
- [ ] Terrain types are distinct (grass over earth, grey rock, translucent water sitting lower than the land), the hex under the cursor gets a thin gold outline, and sun shadows make each height level easy to read.
- [ ] The camera works: right-drag orbits, middle-drag or WASD pans, and the wheel zooms. On the title and draft screens it ignores all of these.
- [ ] After panning away, **Restart match**, **Rematch** or a new match recenters the camera on the board.
- [ ] Each unit is recognizable by its shape alone (Halveth's tall shield, Orra's robe and ringed staff, the Sentinels' spears and kite shields, Kesh's bulk and great axe, Vell's hood and two daggers, the Skirmishers' bows and quivers), and each figure's base is in its owner's color.
- [ ] Figures bob gently while idle, and stop bobbing while the game is paused.

## Orders
- [ ] Nothing is pre-filled.
- [ ] Pick chip II, then click Halveth, and "II" floats over Halveth.
- [ ] Click a figure with no chip picked, and the lowest free order goes on it.
- [ ] Pick up a placed chip and move it.
- [ ] Two or three markers can go on one unit.
- [ ] Clicking one of your units' rows in the roster while placing orders places the order on it, as clicking its figure does.
- [ ] Confirm stays disabled until all three are placed.
- [ ] Each marker disappears when its order is revealed, and a marker on a unit wiped out before its turn disappears when that turn is skipped.

## Initiative and turns
- [ ] After confirming orders, the initiative panel waits for **Roll for initiative**, shows each player's d20, then the turn order and **Begin**.
- [ ] The roster on the left lists every unit with its life as pips per figure (hollow for wounds, a dim ✕ once the figure is destroyed) and shows your orders as soon as you place them.
- [ ] The computer's orders stay hidden in the roster until each is revealed; then the numeral appears on its unit.
- [ ] The turn strip under the round shows this round's turns in initiative order ("You · I", "P2 · I", ...), outlines the turn being played and fades finished ones. It is hidden while orders are being assigned.
- [ ] On your turn, clicking one of your units in the roster selects its first figure that can act; clicking any other unit shows its card.
- [ ] When both sides field the same card, the log, banners and dice tray say whose it is ("your Kesh Brokenchain", "P2 Kesh Brokenchain").
- [ ] The log shows the initiative rolls, and turns alternate: everyone's Order I, then Order II, then Order III.
- [ ] A unit holding two markers activates twice, and it can move again on its second activation.

## Moving
- [ ] Your turn starts with no unit card shown. The active unit's figures have a pulsing ring in your color, the ones that can act stand on yellow hexes, and the card appears only when you click one.
- [ ] The computer's active unit also has a pulsing ring (in its color), and a clicked figure gets a gold ring at its base.
- [ ] Clicking an outlined figure shows blue hexes (moves) and red hexes (attack targets).
- [ ] Walking uphill costs more: a hex 1 level up costs 2, and a climb larger than the figure's Climb is never offered.
- [ ] Squads (Sentinels or Skirmishers) can move each figure once, then attack with each figure once. No moves are allowed after any attack.
- [ ] Moving a figure away from an adjacent enemy triggers a **disengage strike** (1 die, no defense roll), shown in the dice tray.
- [ ] With a figure selected, hovering a blue hex shows the path in brighter blue and the cost (for example "Cost 3 of 4") in the move panel.
- [ ] A move that leaves an adjacent enemy names the striker ("disengage strike from …") before you commit.
- [ ] The first click on a blue hex pins it (the panel's **Move** button turns on) and the second click, or **Move**, moves there.
- [ ] **Esc** (or clicking the selected figure) unpins the hex and nothing moves.

## Combat
- [ ] Clicking a red enemy opens the attack panel and nothing is rolled yet. It lists the attack and defense dice by source, expected wounds and the chance to destroy.
- [ ] The dice listed in the attack panel match the dice rolled in the tray after **Roll**.
- [ ] Attacking from higher ground shows "Higher ground +1" under attack, and a defender on higher ground shows it under defense (read the bonuses in the attack panel).
- [ ] **Cancel** and **Esc** close the attack panel with nothing spent; the figure stays selected and can still attack.
- [ ] While the attack panel is open, clicking the board does nothing.
- [ ] Pressing End activation while the attack panel is open closes it without attacking.
- [ ] A ranged attack (Orra or Skirmishers) through or behind the ridge isn't offered when line of sight is blocked.
- [ ] Orra's **Drag Down**: after she wounds a target that survives, it's pulled 1 hex toward her.
- [ ] Halveth's **Hold Fast** and the Sentinels' **Shield Wall** appear by name under defense in the attack panel when they apply.

## Playing as the Unfettered (play again, choose the other faction)
- [ ] Kesh's **Use Leap** toggle appears only when Leap offers a different route to the hex (on flat ground there's no toggle), and turning it on changes the path or cost shown.
- [ ] A hex Kesh can reach only by Leap (a cliff taller than his Climb) says "uses Leap" and has no toggle.
- [ ] Vell's **Slip Away**: moving away from enemies causes no disengage strike.
- [ ] Skirmishers' **Volley**: the second Skirmisher attacking the same target shows **Volley +1** under attack in the attack panel and rolls one more die.

## Computer opponent and the end
- [ ] The computer never stalls for more than about 1 second per action.
- [ ] Destroyed figures topple over, sink below their hex and disappear, and can't be clicked or hovered afterwards. The game ends with Victory, Defeat or Draw (after round 12, the side with more life left wins).
- [ ] The result screen says the round the game ended in and lists each player's remaining life.
- [ ] The result screen's **Rematch** starts a new game with the same armies, and **Main menu** returns to the title screen.

## Pacing and rolls
- [ ] Moves hop along the shown path, one hop per hex (higher hops up and down a level), with the figure facing the way it moves.
- [ ] Orra's **Drag Down** slides the target without a hop.
- [ ] Melee attackers (and disengage strikes) turn to face the target and lunge at it and back before the dice roll.
- [ ] Ranged shots fly: a small glowing shot arcs from the attacker to the target before the dice roll.
- [ ] Wounds float up: after the dice, the hit figure flashes red and "-N" rises from it in red, or "Blocked" rises in blue. It appears once per attack.
- [ ] Dice appear one at a time in the dice tray.
- [ ] When the computer attacks you, play stops at **Roll defense** until you press it, then your defense dice appear.
- [ ] Every turn opens with a banner naming the player, the order and the unit (for example "Your turn — Order II: Warden Halveth").
- [ ] A computer turn ends with a "<unit>'s turn is over" banner.
- [ ] Computer actions are readable: none happens instantly.
- [ ] **Last-figure game over after dice:** Victory or Defeat appears only after the dice finish, with no **Roll defense** button left over.
- [ ] After Rematch or Restart match, no dice, banner, markers or buttons remain from the old game.

## Menus
- [ ] Title buttons work: **Play**, **How to play**, **Settings** and **Quit**.
- [ ] **Esc** closes How to play.
- [ ] **Esc** pauses and resumes a match (it first cancels an open attack panel or unpins a move, and closes Settings before the pause menu).
- [ ] **Restart match** mid-attack (while dice are revealing or the computer is mid-turn) starts a clean game with the same armies.
- [ ] **Main menu** returns to the title screen.
- [ ] Settings persist across launches.
- [ ] Game speed changes pacing (dice, moves and banners play faster or slower).

## Sound
- [ ] Buttons click, in menus too (title, draft, pause menu, settings, result screen), including while paused.
- [ ] Dice rattle: one rattle per die as the dice tray (and the initiative roll) reveals them.
- [ ] Each hop of a move makes a soft step; hits thump with the red "-N", "Blocked" makes a light tink, and a destroyed figure's topple rumbles. Steps, hits and topples are still audible on laptop speakers.
- [ ] Turning **Use Leap** on or off clicks.
- [ ] Each turn's banner opens with a soft two-note chime; the result screen plays a rising phrase for Victory (or a win in a computer-only game), a falling one for Defeat, and nothing for a Draw.
- [ ] Nothing but button clicks plays while the game is paused.
- [ ] The volume slider works: moving it changes the volume at once (a click plays when you let go), and the level is kept after a relaunch.
- [ ] Mute silences everything, at once, and stays muted after a relaunch.

## Terrain
Play on Emberfrost Pass: pick it on the draft screen, or start the game with `-- --map=emberfrost`.
- [ ] Lava burns at the end of a move: the move panel warns "Ends on lava: 1 wound" before you move there; ending there logs "... is burned by lava", flashes the figure orange and takes 1 wound. Passing over lava without stopping does nothing.
- [ ] The ice die shows in the attack panel: attacking a figure on ice lists "On ice -1" under its defense dice. A Skirmisher (1 defense) on ice rolls no defense: the dice tray shows "No defense roll".
- [ ] Trees, boulders and mountain peaks can't be entered and block sight: no move or attack highlight crosses them, and hovering or clicking one picks its hex.
- [ ] Tall rock columns block sight: a column taller than both figures hides one from the other.
- [ ] The lava glows and pulses slowly, and its pulse stops while the game is paused.

## Map builder
Open it from the title screen (**Map builder**), or start the game with `-- --open=builder` (add `--builder-map=emberfrost` to start from a copy of Emberfrost Pass).
- [ ] Every tool edits the map: raise and lower (left and right click), the five terrains, Tree, Boulder, Mountain and Clear feature, Add hex (on the faint hexes around the edge) and Remove hex, Zone 1–4 and Erase zone. Clicking a tree, boulder or mountain picks its hex, so it can be cleared.
- [ ] Undo works: Ctrl+Z steps back one click or one whole drag at a time.
- [ ] Problems update live and block saving: the list on the right changes as you edit, and Save and Test play stay disabled until it says "None".
- [ ] Saving appears in the draft picker: a saved map is listed on the draft screen (tagged "· saved") and can be played.
- [ ] Test play starts the draft on that map, even unsaved (listed as "<name> (unsaved)").
- [ ] Built-in maps are never overwritten: loading Chainridge or Emberfrost Pass makes "<name> copy", and saving under a built-in name saves as a new file ("ridge-1"), never over `data/maps`.
- [ ] Saving over another saved map asks first; Back with unsaved changes asks first; Esc closes an open prompt.

## Feel (write a sentence each)
- Does height matter enough?
- Are the Ironbound and the Unfettered close to even? (Computer-vs-computer testing favored the Unfettered heavily.)
- Is the hidden-orders guessing fun?
