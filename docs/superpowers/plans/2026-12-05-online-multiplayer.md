# Online Multiplayer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Friends on separate computers play one Shackle match together: one hosts, the others join by address.

**Architecture:** A new pure C# project, `src/Tactics.Net`, holds the messages, the lobby, and the host and client
sessions behind a replaceable `ITransport`. Every command goes to the host, which checks it with `GameRules.Apply`,
numbers it and sends it to everyone; every computer applies the numbered commands in order (lockstep). Godot supplies
an ENet transport, the Play online and lobby screens, and a `GameController` whose "human" becomes "this computer's
seat".

**Tech Stack:** C# / .NET 8, Godot 4.7 .NET (`ENetMultiplayerPeer`), xUnit, System.Text.Json.

**Spec:** `docs/superpowers/specs/2026-12-05-online-multiplayer-design.md`

## Global Constraints

- Work on branch `feature/online-multiplayer`, made from `main`. Never push or merge; Travis does.
- Commits: conventional style; scopes `net`, `rules`, `godot`, `opponent`, `docs`. No `Co-Authored-By` trailer, no
  "Generated with Claude Code" line, never an `(ai)` scope.
- No Godot code in `Tactics.Rules`, `Tactics.Ai` or `Tactics.Net`. `Tactics.Net` references `Tactics.Rules` only.
- Online play must not change the rules: an online match plays out exactly as offline. Single-player must work as now.
- 2 to 8 seats (`Constants.MinPlayers`..`Constants.MaxPlayers`), no more seats than the map's start zones.
- Default port 24680. Godot's host peer id is 1; `Tactics.Net` uses the same convention (`Protocol.HostPeer = 1`).
- Godot runs: `--audio-driver Dummy` before `--path`; windowed or screenshot runs add `--position -10000,-10000`.
  Executable: `C:/Users/Travis Zillmer/Downloads/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64_console.exe`.
- Leave alone: the texture `.import` churn, `godot/project.godot` edits, and untracked files Travis made.
- Fast tests: `dotnet test --filter "Category!=Slow"`. `dotnet build godot` must add no warnings.
- Player-facing text (exact): "The host has a different version of the game", "Out of step with the host",
  "The host left the match", "Waiting for the host", "Leave match", "Play online", "Armies while drafting",
  "Hidden", "Shown".

## Review Focus

1. The host quits mid-match: every client shows "The host left the match" and returns to the title; nothing hangs.
   (Task 4 test `HostClosing_TellsEveryClient`.)
2. A client proposes a command for a seat that isn't theirs, or before the match starts: refused, never applied.
   (Task 4 tests `ProposalForAnotherSeat_IsRefused`, `ProposalBeforeStart_IsRefused`.)
3. Two players' orders arrive in the same poll: both applied, in the host's order, and every state agrees.
   (Task 4 test `SimultaneousOrders_AllAgree`.)
4. A player rejoins while the computer is partway through their seat's activation: the seat returns only after that
   activation ends. (Task 4 test `Rejoin_DuringOwnActivation_WaitsForItsEnd`.)
5. The host plays a map only the host has saved: clients build the board from the start message, never their disk.
   (Task 4 test `MatchStart_UsesTheHostsBoard`.)

---

### Task 1: Allies see each other's orders and Feint

**Files:**
- Modify: `src/Tactics.Rules/PlayerView.cs`
- Test: `tests/Tactics.Rules.Tests/PlayerViewTests.cs` (create if absent; else add to the existing view tests)

**Interfaces:**
- Produces: `PlayerView.For(GameState s, PlayerId viewer)` now keeps the unrevealed orders and the Feint of every
  player with `s.TeamOf(p) == s.TeamOf(viewer)`. Everything else it hides is unchanged.

- [ ] **Step 1: Write the failing tests.** Use a 3-seat game where seats 0 and 1 share team 0 and seat 2 is team 1
  (build with `GameSetup.Create` on `TestGames.Flat(..., zones: 3)`), with every seat's orders and a Feint assigned:
  - `Ally_SeesTeammatesOrdersAndFeint`: in `PlayerView.For(s, P(0))`, `Orders[P(1)]` equals the real orders and
    `Feints[P(1)]` is present.
  - `Enemy_StillSeesHiddenOrders`: in `PlayerView.For(s, P(0))`, every unrevealed entry of `Orders[P(2)]` is
    `PlayerView.Hidden` and `Feints` has no `P(2)` key.
  - `TwoPlayerView_Unchanged`: on `TestGames.TwoPlayer()`, the opponent's orders stay hidden as before.
- [ ] **Step 2: Run** `dotnet test tests/Tactics.Rules.Tests --filter "FullyQualifiedName~PlayerView"`. Expected: the
  ally test fails (orders hidden), the other two pass.
- [ ] **Step 3: Implement.** In `For`, treat "same team as viewer" where it now tests `== viewer`, for both orders and
  feints. Update the summary to say teammates see each other's.
- [ ] **Step 4: Run the fast suite.** Expected: all pass. A failing opponent test that relied on an ally's hidden
  orders is a finding: fix the test's assumption only if the new view is what the spec says; log it in the commit body.
- [ ] **Step 5: Commit** `feat(rules): allies see each other's hidden orders and Feint`.

### Task 2: `Tactics.Net`: the wire format and the hashes

**Files:**
- Create: `src/Tactics.Net/Tactics.Net.csproj` (net8.0, Nullable, ImplicitUsings, references `Tactics.Rules`)
- Create: `src/Tactics.Net/Protocol.cs`, `src/Tactics.Net/Messages.cs`, `src/Tactics.Net/Wire.cs`,
  `src/Tactics.Net/CommandCodec.cs`, `src/Tactics.Net/StateHash.cs`, `src/Tactics.Net/DataHash.cs`
- Create: `tests/Tactics.Net.Tests/Tactics.Net.Tests.csproj` (copy `Tactics.Rules.Tests.csproj`'s packages and data
  link; reference `Tactics.Net`, `Tactics.Rules`, `Tactics.Ai`), `tests/Tactics.Net.Tests/WireTests.cs`,
  `tests/Tactics.Net.Tests/HashTests.cs`, and a `TestData` helper like the rules tests'
- Modify: `HexTactics.sln` (`dotnet sln add` both projects), `godot/HexTactics.csproj` (reference `Tactics.Net`)

**Interfaces:**
- Produces:
  - `static class Protocol { const int Version = 1; const int HostPeer = 1; const int DefaultPort = 24680; }`
  - `abstract record Message;` and these sealed records (all in `Messages.cs`):
    - `Hello(int ProtocolVersion, string GameVersion, string DataHash, string Name)`
    - `Refused(string Reason)`
    - `LobbyChanged(LobbyView Lobby, int YourSeat)` (`LobbyView` is Task 3's)
    - `TakeSeat(int Seat)`, `SetArmy(IReadOnlyList<string> CardIds)`, `SetReady(bool Ready)`
    - Host-only edits are not messages: the host changes its own `HostSession` directly.
    - `MatchStart(StartInfo Start, int YourSeat)` and `record StartInfo(ulong Seed, string BoardJson,
      IReadOnlyList<SeatInfo> Seats, IReadOnlyDictionary<string, Army> Armies)`;
      `record SeatInfo(int Seat, int Team, int StartZone, string Name, bool Computer)`
    - `Propose(Command Command)`, `Applied(int Seq, Command Command, ulong Hash)`, `Rejected(string Reason)`
    - `CatchUp(StartInfo Start, IReadOnlyList<Command> Log, int YourSeat)`, `ResyncRequest()`
    - `Notice(string Text)`, `BackToLobby()`, `Leave()`
  - `static class Wire { byte[] Encode(Message m); Message Decode(byte[] bytes); }`: UTF-8 JSON with a `"type"`
    field naming the record; `Decode` throws `FormatException` on anything unknown or malformed.
  - `static class CommandCodec { JsonNode Write(Command c); Command Read(JsonNode n); bool Supports(Type t); }` with a
    hand-written case per command: `AssignOrders`, `MoveFigure` (with `Carried` and `Facing`), `AttackFigure`,
    `UseSpecialAttack`, `TurnFigure`, `EndActivation`. A `Hex` is written `[q, r]`; a `PlayerId` as its index.
  - `static class StateHash { ulong Of(GameState s); }`: FNV-1a 64 over, in this order: `Round`, `Phase`,
    `TurnIndex`, `TurnOrder`, `Rng.State`, every figure sorted by id (id, hex, tail, facing, wounds), `Orders` and
    `RevealedCount` and `Feints` sorted by player, `Coffers` sorted by hex, `Current` (unit id and each set sorted),
    `WinningTeam`, `IsDraw`.
  - `static class DataHash { string Of(string cardsJson, string armiesJson); }`: SHA-256 hex of both, with `\r\n`
    turned into `\n` first.

- [ ] **Step 1: Write the failing tests.**
  - `EveryCommandType_HasACodec`: every non-abstract subclass of `Command` in the `Tactics.Rules` assembly satisfies
    `CommandCodec.Supports(t)` (so a new command can't be forgotten).
  - `Commands_RoundTrip`: one sample of each command type, including a `MoveFigure` with two `CarriedFigure`s and a
    `Facing`, and an `AssignOrders` with a Feint, equals itself after `Wire.Decode(Wire.Encode(new Propose(c)))`
    (compare lists element-wise; records with lists aren't equal by reference).
  - `Messages_RoundTrip`: a `MatchStart` with two seats and two armies, a `CatchUp` with a three-command log, and a
    `Hello`, survive a round trip field for field.
  - `Decode_RejectsGarbage`: `Wire.Decode` of `"{}"` bytes and of `{"type":"Nope"}` throws `FormatException`.
  - `StateHash_SameGame_SameHash` and `StateHash_ChangesWithAWound` (`TestGames.TwoPlayer(1)` twice; then one figure
    with `Wounds + 1`) and `StateHash_ChangesWithTheDice` (only `Rng` differs).
  - `DataHash_IgnoresLineEndings` (same text with `\n` and `\r\n` gives the same hash) and `DataHash_SeesAChange`.
- [ ] **Step 2: Run** `dotnet test tests/Tactics.Net.Tests`. Expected: build errors for the missing types.
- [ ] **Step 3: Implement** the files above to those signatures.
- [ ] **Step 4: Run** `dotnet test tests/Tactics.Net.Tests` and `dotnet build godot`. Expected: all pass, no warnings.
- [ ] **Step 5: Commit** `feat(net): a wire format for commands and messages, and match and data hashes`.

### Task 3: The lobby

**Files:**
- Create: `src/Tactics.Net/Lobby.cs`
- Test: `tests/Tactics.Net.Tests/LobbyTests.cs`

**Interfaces:**
- Consumes: `Draft.Validate(cards, ids, Constants.ArmyPointBudget, zoneSize)` and `BoardLoader.FromJson`.
- Produces:
  - `enum SeatKind { Open, Human, Computer, Closed }`
  - `record Seat(int Index, SeatKind Kind, string? Name, int? Peer, int Team, ImmutableArray<string> Army, bool Ready,
    bool Away)` (`Away`: a human whose connection dropped or who left during a match; the computer plays it)
  - `record Lobby(string MapId, string MapName, string BoardJson, int StartZones, bool ArmiesShown,
    ImmutableArray<Seat> Seats)` with pure methods, each returning `(Lobby Lobby, string? Error)`:
    - `static Lobby Create(string hostName, string mapId, string mapName, string boardJson)`: seat 0 the host
      (Human, peer 1, team 0); seat 1 Open, team 1; seats 2..7 Closed; `ArmiesShown = false`.
    - `Join(string name, int peer)`: the first Open seat. Errors: `"The lobby is full."`,
      `$"Someone in the lobby is already called {name}."`, `"Enter a name first."` for blank.
    - `Leave(int peer)`: the seat becomes Open (before a match).
    - `SetMap(string mapId, string mapName, string boardJson)` and `SetArmiesShown(bool shown)`: clear every Ready.
    - `SetKind(int seat, SeatKind kind)` (host's own seat can't change; a seat with a player can't be made Open or
      Closed while they sit in it), `SetTeam(int seat, int team)` (team in 0..7).
    - `SetArmy(int seat, IReadOnlyList<string> ids, IReadOnlyDictionary<string, UnitCard> cards)`: validated with
      `Draft.Validate` against the zone size of the seat's start zone; clears that seat's Ready.
    - `SetReady(int seat, bool ready)`: error `"Draft an army first."` without a valid army.
    - `string? WhyNotStart()`: null when it can start; else one of `"Fill or close the open seats."`,
      `"At least two teams are needed."`, `$"{name} isn't ready."`, `$"{mapName} has only {n} start zones."`.
    - `LobbyView ViewFor(int seat)`: the lobby with other seats' armies emptied unless `ArmiesShown`.
  - Start zones: seat order, the i-th non-closed seat takes start zone i.
  - `record LobbyView(Lobby Lobby)` (a separate name so a view is never mistaken for the host's lobby).

- [ ] **Step 1: Write the failing tests**, one per behavior above, with the exact error strings: join fills the first
  open seat; a full lobby, a taken name and a blank name are refused; map change and the Armies setting clear Ready;
  an army over budget is refused with `Draft.Validate`'s reason; Ready without an army is refused;
  `WhyNotStart` gives each reason in turn and null once fixed; `WhyNotStart` with 3 occupied seats on a 2-zone map
  gives the start-zone reason; `ViewFor` hides other armies when hidden and shows them when shown, and always shows
  the viewer's own.
- [ ] **Step 2: Run** `dotnet test tests/Tactics.Net.Tests --filter "FullyQualifiedName~Lobby"`. Expected: build errors.
- [ ] **Step 3: Implement** `Lobby.cs`.
- [ ] **Step 4: Run** the Net tests. Expected: all pass.
- [ ] **Step 5: Commit** `feat(net): the lobby: seats, teams, map, armies and ready`.

### Task 4: Host and client sessions over a replaceable transport

**Files:**
- Create: `src/Tactics.Net/ITransport.cs`, `src/Tactics.Net/InMemoryNetwork.cs`, `src/Tactics.Net/HostSession.cs`,
  `src/Tactics.Net/ClientSession.cs`, `src/Tactics.Net/IMatchLink.cs`
- Test: `tests/Tactics.Net.Tests/SessionTests.cs`

**Interfaces:**
- Consumes: Task 2's messages, `Wire`, `StateHash`; Task 3's `Lobby`; `GameSetup.Create`, `GameRules.Apply`.
- Produces:
  - `interface ITransport { int LocalPeer { get; } event Action<int> PeerConnected; event Action<int> PeerDisconnected;
    event Action<int, byte[]> Received; event Action Closed; void Send(int peer, byte[] data); void Poll(); void Close(); }`
  - `sealed class InMemoryNetwork { ITransport Host(); ITransport Join(); }`: messages are delivered only on `Poll()`,
    in send order; `Close()` on the host disconnects everyone and raises `Closed` on each client.
  - `interface IMatchLink` (what `GameController` talks to, Task 6):
    `PlayerId LocalSeat { get; }`, `GameState State { get; }`, `void Propose(Command c)`,
    `event Action<Command, ApplyResult> Applied`, `event Action<string> Rejected`,
    `event Action<GameState> Resynced`, `event Action<string> Notice`, `event Action<string> Ended`
    (with the reason, such as "The host left the match").
  - `sealed class HostSession : IMatchLink` — `new HostSession(ITransport t, string gameVersion, string dataHash,
    IReadOnlyDictionary<string, UnitCard> cards, Lobby lobby)`; `Lobby Lobby`; `event Action LobbyUpdated`;
    host edits `Edit(Func<Lobby, (Lobby, string?)>)` returning the error; `string? StartMatch(ulong seed)` (uses
    `WhyNotStart`; builds `StartInfo` from the lobby: armies `Army($"seat-{i}", name, ids)`, computer seats' armies
    chosen by the caller beforehand with `SetArmy`); `IReadOnlyList<int> ComputerSeats` (Computer seats plus Away
    ones); `void ProposeFor(PlayerId seat, Command c)` for computer seats; `void BackToLobby()`; `void Rematch(ulong seed)`.
    Host rules:
    - `Hello` with another `ProtocolVersion` or `GameVersion`, or another `DataHash`: `Refused("The host has a
      different version of the game")`, then disconnect.
    - During a match a `Hello` whose name matches an Away seat: send `CatchUp`; control returns to that peer as soon
      as the seat is not the active player in an activation (else after that seat's next `EndActivation` is
      applied). Any other `Hello` during a match: `Refused("The match has already started.")`.
    - `Propose` from a peer whose seat is not `Command.Player`, or before a match: `Rejected("That isn't your seat.")`
      / `Rejected("The match hasn't started.")` to that peer only.
    - A legal proposal: append to the log, send `Applied(seq, c, StateHash.Of(after))` to everyone, raise `Applied`
      locally. An illegal one: `Rejected(error)` to the proposer only.
    - A peer disconnecting: before a match its seat becomes Open; during one its seat becomes `Away`, and everyone
      gets `Notice($"{name} dropped out. The computer plays their seat.")`. Rejoining sends
      `Notice($"{name} is back.")`.
  - `sealed class ClientSession : IMatchLink` — `new ClientSession(ITransport t, string name, string gameVersion,
    string dataHash)`; `LobbyView? Lobby`; `int Seat`; `event Action LobbyUpdated`; `event Action<StartInfo> Started`;
    `TakeSeat`, `SetArmy`, `SetReady`, `Leave()`. On `Applied` it applies the command itself; if its
    `StateHash.Of` differs from the message's, it raises `Notice("Out of step with the host")` and sends
    `ResyncRequest`; the host answers with `CatchUp`, which rebuilds the match by replaying the log and raises
    `Resynced`. `Closed` from the transport raises `Ended("The host left the match")`.
  - `static GameState Replay(StartInfo start, IEnumerable<Command> log, IReadOnlyDictionary<string, UnitCard> cards)`
    in `HostSession` (shared by catch-up and tests): `GameSetup.Create` from the start info, then `Apply` each.

- [ ] **Step 1: Write the failing tests** with `InMemoryNetwork`, one host and two clients unless stated, and a helper
  `PumpUntil(Func<bool> done, int maxPolls = 100000)` that polls every transport in turn:
  - `VersionMismatch_IsRefused` and `DataMismatch_IsRefused`: the client sees `Refused` with the exact reason.
  - `FullMatch_EveryComputerAgrees`: a lobby of host + 2 clients + 1 Computer seat on Chainridge-sized 4-zone
    `TestGames.Flat`, each human seat driven by a `GreedyAgent` deciding from `PlayerView.For(link.State, seat)` when
    it's that seat's turn or its orders are due, the computer seat by the host; play to `Phase.GameOver`. Assert every
    link's `StateHash.Of(State)` is equal and no `Notice("Out of step...")` was raised. Mark `[Trait("Category","Slow")]`
    if it takes over 5 s, and add a 2-round version without the trait.
  - `MatchStart_UsesTheHostsBoard`: a board built in the test (not on disk) reaches every client's `State.Board`.
  - `ProposalForAnotherSeat_IsRefused` and `ProposalBeforeStart_IsRefused`: `Rejected` with the exact reasons; the
    log doesn't grow.
  - `IllegalMove_RejectedOnlyToProposer`: the other client sees nothing.
  - `SimultaneousOrders_AllAgree`: both clients propose `AssignOrders` before the host polls; both are applied and all
    hashes agree.
  - `OutOfStep_Resyncs`: corrupt one client's state through an `internal` test hook (`InternalsVisibleTo` the tests);
    the next `Applied` raises the notice, and after catch-up its hash equals the host's.
  - `Disconnect_ComputerTakesTheSeat`: a client closes mid-match; the host's `ComputerSeats` gains that seat and every
    link gets the dropped-out notice.
  - `Rejoin_TakesTheSeatBack` and `Rejoin_DuringOwnActivation_WaitsForItsEnd`.
  - `NewNameMidMatch_IsRefused`: "The match has already started."
  - `HostClosing_TellsEveryClient`: each client raises `Ended("The host left the match")`.
- [ ] **Step 2: Run** `dotnet test tests/Tactics.Net.Tests --filter "FullyQualifiedName~Session"`. Expected: build errors.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** the whole fast suite. Expected: all pass.
- [ ] **Step 5: Commit** `feat(net): host and client sessions keep every computer's match in step`.

### Task 5: ENet transport, and two copies of the game playing each other headless

**Files:**
- Create: `godot/scripts/net/EnetTransport.cs` (an `ITransport` over `ENetMultiplayerPeer`, sending on one reliable,
  ordered channel), `godot/scripts/net/NetDriver.cs` (a `Node` that calls `Poll()` every frame, with
  `ProcessMode = Always` so a paused screen never stalls the network)
- Modify: `godot/scripts/DevOptions.cs`, `godot/scripts/GameController.cs`

**Interfaces:**
- Consumes: Task 4's `ITransport`, `HostSession`, `ClientSession`, `IMatchLink`.
- Produces:
  - `EnetTransport.Host(int port, int maxClients = 7)` and `EnetTransport.Join(string address, int port)`, each
    returning `(EnetTransport? transport, string? error)` with a readable error ("Couldn't host on port 24680: it may
    be in use.").
  - In `GameController`: `_localSeat` replaces `_human`; `Propose(Command c)` is what the human UI and the computer
    seats call (offline it applies at once, as `Submit` does now; online it calls `_link.Propose`); the apply half of
    today's `Submit` becomes `OnApplied(Command c, ApplyResult r)`, used by both paths, so they can't drift.
    Online, `RunAi` runs only on the host, for `HostSession.ComputerSeats`.
  - Dev options: `--host[=port]`, `--join=address[:port]`, `--net-name=<name>`, `--net-seats=<n>` (host: total
    seats; the rest Computer), and with `--autoplay` every human seat is driven by a local `GreedyAgent` and readies
    with a drafted army; the host starts once all are ready. At game over both print
    `Online game over: <result>, hash <x>`.
  - Game version string: `ProjectSettings` `application/config/version`, or `"dev"` when unset.

- [ ] **Step 1: Run offline checks first** after the `GameController` split, before any network code: fast suite,
  `dotnet build godot`, a headless `--autoplay --map=ridge` game prints `Game over:`, and
  `tools/match-scripts/facing-turn.txt` still reports `4 passed, 0 failed`. Commit
  `refactor(godot): one path applies commands, offline or online`.
- [ ] **Step 2: Implement** the transport, driver and dev options.
- [ ] **Step 3: Verify online.** Start the host in the background:
  `"$G" --headless --audio-driver Dummy --path godot -- --autoplay --host --net-name=Host --net-seats=3 --map=ridge`
  then a client: `"$G" --headless --audio-driver Dummy --path godot -- --autoplay --join=127.0.0.1 --net-name=Guest`.
  Expected: both print the same `Online game over: ... hash <x>` line, and neither prints "Out of step".
  (Chainridge has two start zones; if `--net-seats=3` is refused there, use `--net-seats=2`, which is the expected
  refusal, then a 3-zone map if one exists or a test map in `user://maps`.)
- [ ] **Step 4: Verify the host leaving:** kill the host mid-match; the client prints `The host left the match` and
  returns to the title (log line), without hanging.
- [ ] **Step 5: Commit** `feat(godot): an ENet transport, and online matches from dev options`.

### Task 6: Play online, the lobby and the draft in the lobby

**Files:**
- Create: `godot/scripts/ui/OnlinePanel.cs` (name, Host with port, Join with address and port, an error line),
  `godot/scripts/ui/LobbyPanel.cs` (as sketched in the spec)
- Modify: `godot/scripts/ui/TitleScreen.cs` ("Play online" under "Play"), `godot/scripts/AppFlow.cs` (screens
  `Online` and `Lobby`), `godot/scripts/ui/DraftPanel.cs` (a lobby mode whose button reads "Done" and has no map
  picker), `godot/scripts/Settings.cs` (`PlayerName`, saved), `godot/scripts/GameController.cs`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: `Screen.Online`, `Screen.Lobby`; `Settings.PlayerName`; `DraftPanel.SetLobbyMode(bool lobby)`;
  `LobbyPanel` events `DraftPressed`, `ReadyToggled(bool)`, `StartPressed`, `LeavePressed`, and host-only
  `MapPicked(string)`, `SeatKindPicked(int, SeatKind)`, `TeamPicked(int, int)`, `ArmiesShownToggled(bool)`.
  The lobby lists each seat's army when the view shows it; a Computer seat drafts with `ArmyDrafter.Choose` as soon
  as it's made a computer when Shown, or at Start when Hidden, and the host may "Draft again" for it when Shown.
  "Start match" is enabled only when `WhyNotStart()` is null, which it shows otherwise. The host's address line shows
  the local addresses (`IP.GetLocalAddresses()`, IPv4, not loopback) and the port, and "Ask your friends to use
  Tailscale (How to play)".

- [ ] **Step 1: Implement** the screens and their wiring; Esc backs out one step (Lobby → Leave with no confirm
  before a match; Online → Title).
- [ ] **Step 2: Verify with screenshots:** host windowed with `--host --open=lobby` (add `--open=lobby` and
  `--open=online` to `DevOptions.Open`), a headless client joining with `--autoplay`, and a screenshot of the lobby
  with both seats, both with Armies Hidden and Shown. Look at each screenshot.
- [ ] **Step 3: Verify a refusal:** a client with `--net-game-version=other` (a dev option) sees "The host has a
  different version of the game" on the Play online screen.
- [ ] **Step 4: Run** fast tests, `dotnet build godot`, offline headless game. Expected: green.
- [ ] **Step 5: Commit** `feat(godot): play online: host, join and the lobby`.

### Task 7: The online match on screen: names, allies, pause, results, dropping out

**Files:**
- Modify: `godot/scripts/MatchNaming.cs` (names from `StartInfo` seats; "You" for the local seat; computer seats
  "<name> (computer)", and an Away seat "<name> (computer playing)"), `godot/scripts/OrderMarkers.cs`,
  `godot/scripts/ui/RosterPanel.cs`, `godot/scripts/ui/PauseMenu.cs`, `godot/scripts/ui/GameOverPanel.cs`,
  `godot/scripts/AppFlow.cs`, `godot/scripts/EventPlayer.cs`, `godot/scripts/GameController.cs`,
  `godot/scripts/ui/HowToPlayPanel.cs`

**Interfaces:**
- Consumes: Task 1's ally view, Task 4's `Notice`, `Ended`, `Resynced`, `HostSession.Rematch`/`BackToLobby`.

- [ ] **Step 1: Ally orders.** The roster and order markers show an ally's orders and Feint like the player's own,
  tagged with the ally's name. Offline team games (`--players` with teams) get this too.
- [ ] **Step 2: Playback waits.** Online, the defense-roll wait applies only to the local seat's figures (as now via
  `IsHumanFigure`, now meaning the local seat); the initiative panel opens on every screen.
- [ ] **Step 3: Pause and leaving.** Online, the pause menu doesn't set `SceneTree.Paused`; it shows Resume,
  Settings, How to play and "Leave match" (confirm "Leave the match? The computer will play your seat."), no
  Restart. Leaving: a client sends `Leave` and goes to the title; the host closing goes to the title for everyone.
- [ ] **Step 4: Results.** The host sees Rematch and "Back to lobby"; clients see "Waiting for the host" and "Leave
  match". Rematch: same seats and armies, new seed.
- [ ] **Step 5: Notices.** `Notice` and `Ended` texts go to the log; `Ended` also shows a message on the title screen.
  `Resynced` rebuilds the figures with `SpawnFigures` and refreshes the panels.
- [ ] **Step 6: How to play** gains "Playing online": hosting and sharing the address and port 24680, forwarding the
  port on the router or using Tailscale, that friends need the same version of the game, dropping out and rejoining
  under the same name, and that allies see each other's orders.
- [ ] **Step 7: Verify** with the two-copy run of Task 5 plus screenshots of a client's match (names on the roster,
  an ally's orders in a 2v1 with `--net-seats=3` on a 3-zone map), the pause menu online, and both result screens.
  A client killed mid-match: the host's log shows the dropped-out line and the computer plays on to `Game over`;
  restarting that client with the same `--net-name` shows "is back" and the match finishes in step.
- [ ] **Step 8: Run** fast tests, Godot build, offline headless game, `facing-turn.txt`. Expected: green.
- [ ] **Step 9: Commit** `feat(godot): online matches show names, allies' orders, and handle leaving and rematches`.
