# Online multiplayer: design

Status: draft for Travis's approval, 2026-12-05. Updated with his answers on team orders and army visibility.

## Intent

Shackle is played among friends. Today a match is always one human against the computer. This adds **online play**:
each friend on their own computer, in the same match, over the internet or a home network. It is casual: friends
trust each other, so the design does not try to stop cheating.

Hotseat play (several people taking turns at one screen) is a different feature and is not part of this.

## Goals

- **Host and join.** One player hosts a game from the title screen; friends join it by typing the host's address. No
  server of ours is needed.
- **A lobby before the match.** The host picks the map and sets up the seats. Each friend takes a seat, drafts their own
  army on the usual draft screen and says they're ready. The host starts the match once everyone is ready.
- **2 to 8 seats, with teams.** Each seat is a human who joined, the computer, or closed. The host assigns teams. The
  number of seats is limited by the map's start zones, as it is now.
- **The same match on every screen.** Every player sees every move, attack and roll play out on their own screen, at
  their own pace, from their own seat's point of view.
- **Rematch** with the same seats and armies, or back to the lobby to change them.
- **Dropping out doesn't end the match.** If a friend's connection drops, the computer takes over their seat and play
  goes on. They can rejoin the running match and take their seat back.
- **Room to grow.** How the computers reach each other is one replaceable part, so a join-code relay server or Steam can
  replace the direct connection later without changing the lobby or the match.

## Non-goals (for now)

- Hotseat play.
- Stopping cheating. Every computer holds the whole game, so a player who digs into memory could see hidden orders, the
  Feint, coffer contents, or predict dice. Travis accepts this for a game among friends.
- A server of our own, join codes, matchmaking, friend lists or accounts. These are what "room to grow" is for.
- Getting past routers automatically. The host forwards a port, or the players use a virtual network such as
  Tailscale; How to play says how. (Trying UPnP to open the port automatically is allowed; see "Left to the builder".)
- Moving the host to someone else if the host leaves. The host leaving ends the match for everyone.
- Saving and resuming a match later, replays, chat, turn timers and spectators.

## Anti-goals

- Online play must not change the rules. A match played online plays out exactly as it would offline.
- Single-player must keep working as it does now, without a network.
- No Godot code in `Tactics.Rules` or `Tactics.Ai`, and nothing that makes the rules less deterministic.

## Constraints

- Godot 4.7 .NET, C#, Windows first. Godot's built-in ENet networking (`ENetMultiplayerPeer`) carries the messages.
- The rules engine already suits this: it is pure C#, deterministic for a given seed, every player decision is a
  `Command` and every outcome a `GameEvent`. `GameSetup.Create(board, cards, armies, slots, seed)` builds a match from
  plain data, and `PlayerView.For` gives one seat's view.
- The app today hard-codes the human as seat 0 (`GameController._human`) and makes every other seat a computer.

## Approaches considered

1. **One player hosts; friends join by address (chosen).** Godot's built-in ENet, nothing to run or pay for, and
   testable on one machine with two copies of the game. The cost is that the host's router must let friends in: a
   forwarded port, or a virtual network such as Tailscale.
2. **A small relay server with join codes.** No router setup for anyone, but we run and pay for a server and keep it up.
3. **Steam.** Invites through the Steam friends list and Steam's relays, but a $100 listing fee, distribution only
   through Steam, and a Steam library in the game.

Travis chose 1, built so that 2 or 3 can be added later as another way of connecting.

How the match stays in step was also a choice. Since cheating doesn't matter, every computer runs the whole match and
only the commands travel ("lockstep"). The other way, where the host alone runs the match and sends each player only
their view, would keep secrets safe but needs a new way to show events from a partial view, and a lot more code.

## The design

### Parts

- **`src/Tactics.Net`**, a new pure C# project (no Godot, like `Tactics.Rules`), with its tests in
  `tests/Tactics.Net.Tests`:
  - **The messages** the computers send each other, and turning them into bytes and back. Commands need a stable,
    versioned format, since they cross the wire.
  - **The lobby**: seats, who sits where, teams, the map, armies, who is ready.
  - **The match session**: puts commands in one agreed order, keeps the match's command log, and checks that everyone's
    games still agree.
  - **`ITransport`**: the one replaceable part, "send these bytes to that peer" and "these bytes arrived from that
    peer", plus connect and disconnect notices. An in-memory version lets tests run a whole online match with several
    peers in one process.
- **In Godot:** an ENet `ITransport`, the Host, Join and lobby screens, and `GameController` changes so that "the
  human" becomes "this computer's seat" and commands go through the session in an online match.

### The host keeps order

Every command, from any seat, goes through the host:

1. A player acts. Their computer sends the command to the host. It doesn't apply it yet.
2. The host checks it with `GameRules.Apply` against its own copy of the match. If the rules refuse it, the host tells
   only that player why (the same message they'd see offline). If not, the host gives it the next number in the log and
   sends it to every player, itself included.
3. Every computer applies the numbered commands in order and plays their events, as `GameController.Submit` does now.

Only the host runs the computer seats, and their commands take the same path. Orders placed in the same round by
several players simply come in the order the host received them. Since the rules are deterministic and the start is the
same everywhere, every computer ends up with the same match.

### Starting a match

When the host starts, it sends everyone one start message: the seed (chosen by the host), the map itself (the board as
JSON, so a map that only the host has saved works too), the seats with their players, teams and start zones, and every
army. Each computer then calls `GameSetup.Create` with exactly that.

### Staying in step

- **Joining checks the game is the same.** A player can only join if their game version and their cards and armies data
  (a hash of `cards.json` and `armies.json`) match the host's. Otherwise the join screen says so plainly ("The host has
  a different version of the game").
- **A check after each command.** The host sends, with each numbered command, a short hash of the match after it. A
  computer whose own hash differs shows "Out of step with the host" and asks the host for the match again (see
  rejoining). That should never happen; if it does, it points to a rules bug.

### Seats, names and views

- Each player enters a name the first time they host or join; it is saved in settings. Rosters, the turn strip and the
  log use names in place of "You" and "Player 2 (AI)". Computer seats are named as now.
- Each computer shows the match from its own seat: its own figures highlighted, and the hidden orders and Feint of its
  own seat **and its teammates' seats** (Travis's call: allies plan their turns together). The screen shows only what
  `PlayerView` allows, even though the full match is on the computer.
- **Allies see each other's orders.** `PlayerView.For` changes, in `Tactics.Rules`, so a viewer sees the unrevealed
  orders and Feint of every player on its own team, not only its own. Opponents still see only where face-down markers
  sit. This changes offline team games too, where it is equally right. The order markers, roster and turn strip show
  an ally's orders the way they show the player's own, marked as the ally's. The computer opponent may use what its
  view now shows; teaching it to plan around an ally's orders is not required.
- A player can act only on their own seat's turn, and when their own playback has caught up, as now.

### Playback at each player's own pace

Each computer plays events back at its own speed. Commands that arrive while playback is still running are applied at
once and their events queued, as `Submit` already does. The buttons that playback waits on today (rolling for
initiative, a defender's roll) are pressed only by the player they belong to; for anyone else's they play on by
themselves. Only the host's playback decides when the computer seats act, as now.

### Pausing and leaving

- The pause menu in an online match does not freeze the match: others keep playing. It offers Resume, Settings, How to
  play and Leave match. There is no Restart.
- **Leave match** (with a confirmation) returns a player to the title. Their seat goes to the computer. If the host
  leaves, the match ends for everyone with "The host left the match".
- On the result screen, only the host can choose Rematch (same seats and armies, new seed) or Back to lobby. Everyone
  else sees "Waiting for the host" and can leave.

### Dropping out and rejoining

- If a player's connection drops, everyone's log says so, and from then on the host's computer plays their seat.
- Leaving on purpose (Leave match) works the same as dropping out: the computer plays the seat, and the player may come
  back later and take it again. (My call: one kind of empty seat is simpler, and friends who leave by mistake can come
  back.) A returning player gets their seat back at the start of the next turn, so the computer never stops halfway
  through a turn.
- A player who joins a running match with the name of a seat that dropped out takes that seat back. The host sends them
  the start message and the command log so far, which their computer replays without animation to reach the present.
  The same is how a computer that fell out of step catches up.

### The screens

The title screen gains **Play online**, which opens a small screen with Host and Join:

```
 Play online
 Your name   [ Travis           ]
 [ Host a game ]   port [24680]
 Join a game:  address [            ] port [24680]  [ Join ]
```

The lobby, which the host and everyone who joined see:

```
 Lobby: Chainridge  (host: Travis)            [Map: Chainridge v]   (host only)
 Seat 1  Travis     Team 1   Ready
 Seat 2  Mara       Team 2   Drafting...
 Seat 3  Computer   Team 2   Ready         [Human | Computer | Closed]   (host only)
 Seat 4  Open
 [ Draft my army ]   [ Ready ]               [ Start match ]  (host only, when all ready)
 Host address to share: 203.0.113.7:24680, or ask your friends to use Tailscale (How to play)
```

"Draft my army" opens the existing draft screen for the chosen map. Done returns to the lobby with the army; the
lobby checks it the same way the draft screen does now.

**Armies in the lobby: hidden by default, or shown.** The host has a lobby setting, *Armies while drafting*: **Hidden**
(the default) or **Shown** (Travis's call).
- **Hidden:** no one sees anyone else's army until the match starts, as offline. The lobby shows only each seat's
  status ("Drafting...", "Ready"). Computer seats draft their armies in secret when the match starts, as now.
- **Shown:** every seat's army is listed in the lobby for everyone, kept up to date as players change their picks.
  Computer seats draft as soon as the host makes them a computer, so their armies show too, and the host can have one
  draft again. (My call: shown to everyone, not only to teammates, which keeps the setting a simple on/off; and the
  computer drafts early so its army can be seen like the rest.)

Changing the map or this setting clears everyone's Ready, since an army may no longer fit the map's start zone.

### How to play

A new "Playing online" section: hosting, joining, sharing the address, forwarding a port or using Tailscale, and what
happens when someone drops out.

## Left to the builder

- The message format (JSON or binary), the hash used for the data check and the per-command check, and how big each
  check is.
- The default port (24680 is a placeholder) and whether to try UPnP on the host to open it automatically, falling back
  to the How to play advice.
- How `GameController` is split so the offline and online paths share one way of applying commands.
- Dev options for testing, such as `--host` and `--join=127.0.0.1` with `--autoplay`, so two copies of the game can play
  a whole online match on one computer, headless.
- The order to build in. A sensible one: the `Tactics.Net` messages, lobby and session with an in-memory transport
  (tests play whole matches between several peers and check every log and hash agree); then ENet and two headless
  copies playing each other; then the Host, Join and lobby screens; then dropping out, rejoining and the pause and
  result changes.
