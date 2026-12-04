using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Godot;
using Tactics.Ai;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Owns the game state. Every change goes through <see cref="Submit"/>, which calls the rules and hands
/// the resulting events to the <see cref="EventPlayer"/>. AI seats decide on a background thread.
/// Each seat drafts its own army before the match: the human on the draft screen, the computer with <see cref="ArmyDrafter"/>.
/// <see cref="AppFlow"/> decides which screen is up; this class starts, restarts and leaves matches.
/// Command-line dev options are described in <see cref="DevOptions"/>.
/// </summary>
public partial class GameController : Node
{
    private BoardView _board = null!;
    private CameraRig _camera = null!;
    private Node3D _figuresRoot = null!;
    private Hud _hud = null!;
    private EventPlayer _player = null!;
    private MovePreviewController _move = null!;
    private AttackPreviewController _attack = null!;
    private OrderMarkers _markers = null!;
    private AppFlow _flow = null!;
    private readonly Dictionary<int, FigureView> _figures = new();
    private readonly Dictionary<PlayerId, IAgent> _aiSeats = new();

    private readonly PlayerId _human = new(0);
    private int? _selected;
    private bool _aiThinking;
    private bool _preview; // the game behind the title and draft screens: the computer's army stays hidden until Start
    private int _gameId;
    private bool _dressed; // the sky, sun and table exist
    private bool _mouseInWindow = true;
    // The last hover pick and what it was computed from (see HoveredHex).
    private Vector2 _hoverMouse;
    private Transform3D _hoverView;
    private GameState? _hoverState;
    private Hex? _hoverHex;
    // The last match's armies (for Restart and Rematch) and the human's last draft (for Main menu).
    private Dictionary<string, Army>? _armies;
    private IReadOnlyList<string> _humanCards = Array.Empty<string>();

    private DevOptions _dev = new();

    public GameState State { get; private set; } = null!;

    public override void _Process(double delta)
    {
        _board.SetHover(HoveredHex());
        // --start-at-frame: press Play and Start with the drafted army, once, after N frames on the title screen.
        if (_dev.StartAtFrame > 0 && _flow.Current == Screen.Title && (int)Engine.GetProcessFrames() >= _dev.StartAtFrame)
        {
            GD.Print($"Starting the match from the title screen at frame {Engine.GetProcessFrames()} (--start-at-frame)");
            _dev = _dev with { StartAtFrame = 0 };
            NewGame(_humanCards, Screen.Match);
        }
    }

    public override void _Ready()
    {
        GetWindow().Title = GameInfo.Title;
        GetWindow().MouseEntered += () => _mouseInWindow = true;
        GetWindow().MouseExited += () => _mouseInWindow = false;
        _dev = DevOptions.Parse(OS.GetCmdlineUserArgs());
        Settings.Load();
        SoundBank.Init(this);
        if (_dev.DumpSfx is { } dumpDir)
        {
            SoundBank.Dump(dumpDir);
            SetProcess(false);
            SetProcessUnhandledInput(false);
            GetTree().Quit();
            return;
        }
        if (_dev.Speed is double speed) Settings.OverrideSpeed((float)speed);
        if (_dev.Players is not null && !_dev.Autoplay)
        {
            GD.PrintErr("--players needs --autoplay; playing with 2.");
            _dev = _dev with { Players = null };
        }
        BuildWorld();
        _flow = new AppFlow { Name = "AppFlow", Hud = _hud, PauseAtFrame = _dev.PauseAtFrame, RestartAtFrame = _dev.RestartAtFrame };
        AddChild(_flow);
        _flow.Changed += screen =>
        {
            _camera.TitleView = screen == Screen.Title;
            if (screen != Screen.Match) _board.SetHover(null); // _Process stops while paused, so clear it here
            _figuresRoot.Visible = screen != Screen.Title; // an empty board behind the title menu
        };
        _flow.RestartRequested += RestartMatch;
        _flow.MainMenuRequested += () => NewGame(_humanCards, Screen.Title);
        _flow.MatchEscape = BackOut;
        if (_dev.ScreenshotPath is { } shot)
        {
            var capture = new ScreenshotCapture
            {
                Name = "ScreenshotCapture", Path = shot, Frames = _dev.ScreenshotFrames, WaitFor = _dev.ScreenshotScreen, Flow = _flow,
                WaitForEvent = _dev.ScreenshotEvent,
            };
            AddChild(capture);
            var observed = _player.Observed;
            _player.Observed = e => { observed?.Invoke(e); capture.OnEventPlayed(e); };
        }
        _markers = new OrderMarkers(_figures, _hud, _human, () => State, Submit);
        _move = new MovePreviewController(_board, _hud, _human, () => State, () => _selected, CanHumanAct, HumanLegal,
            ShowSelection, Submit, FigureName, Pick);
        _attack = new AttackPreviewController(_hud, () => State, () => _selected, CanHumanAct, Select, Submit, FigureName);
        _hud.Start.StartRequested += ids => NewGame(ids, Screen.Match);
        _hud.Orders.ChipPressed += _markers.OnChipPressed;
        _markers.DraftChanged = RefreshRoster;
        _hud.Roster.UnitClicked += OnRosterUnitClicked;
        _hud.Orders.Confirmed += _markers.OnOrdersConfirmed;
        _hud.Orders.UnitName = id => Hud.ShortName(State, id);
        _hud.EndActivationPressed += () => { if (CanHumanAct()) Submit(new EndActivation(_human)); };
        _hud.Attack.Rolled += _attack.OnAttackRolled;
        _hud.Attack.Cancelled += _attack.OnAttackCancelled;
        _hud.Move.MovePressed += _move.OnMovePressed;
        _hud.Move.LeapToggled += _move.OnLeapToggled;
        _player.Drained += AfterEvents;

        // Show the board behind the title screen, with the first preset army picked to start the draft from.
        // --autoplay and --start skip the title screen.
        var armies = ArmyLoader.FromJson(DataPaths.Read("armies.json"));
        if (_dev.StartArmy is { } start && armies.TryGetValue(start, out var preset))
        {
            NewGame(preset.CardIds, Screen.Match);
            return;
        }
        if (_dev.StartArmy is not null)
            GD.PrintErr($"Unknown --start army '{_dev.StartArmy}'. Choose one of: {string.Join(", ", armies.Keys)}.");
        NewGame(armies.Values.First().CardIds, _dev.Autoplay ? Screen.Match : Screen.Title);
        if (_flow.Current == Screen.Title && _dev.Open is { } open)
        {
            if (open == "settings") _flow.OpenOverlay(_hud.SettingsPanel);
            else if (open == "howto") _flow.OpenOverlay(_hud.HowToPlay);
            else if (open == "draft") _flow.Show(Screen.Draft);
        }
    }

    private void BuildWorld()
    {
        _board = new BoardView { Name = "Board" };
        AddChild(_board);
        _figuresRoot = new Node3D { Name = "Figures" };
        AddChild(_figuresRoot);
        _camera = new CameraRig { Name = "CameraRig" };
        AddChild(_camera);
        _hud = new Hud { Name = "Hud" };
        AddChild(_hud);
        _player = new EventPlayer
        {
            Name = "EventPlayer",
            Board = _board,
            Hud = _hud,
            FigureLookup = id => _figures.TryGetValue(id, out var f) ? f : null,
            AllFigures = () => _figures.Values,
            FigureTop = id => State is not null && State.Figures.TryGetValue(id, out var f) ? _board.TopCenter(f.Hex) : null,
            Effects = _figuresRoot,
            FigureName = FigureName,
            TurnBannerText = TurnBannerText,
            PlayerName = PlayerName,
            Observed = e =>
            {
                _markers.OnEventPlayed(e);
                ShowTurnInPlayback(e);
            },
        };
        AddChild(_player);
    }

    /// <summary>The seats: two (you and the computer), or --players=N with --autoplay. Each is its own team, in its own start zone.</summary>
    private IReadOnlyList<PlayerSlot> _slots = SeatSlots(2);

    private static IReadOnlyList<PlayerSlot> SeatSlots(int seats) =>
        Enumerable.Range(0, seats).Select(i => new PlayerSlot(new PlayerId(i), new TeamId(i), $"draft-{i}", i)).ToList();

    /// <summary>
    /// Starts a game with the human playing <paramref name="humanCards"/> (ignored with --autoplay) and every computer
    /// seat drafting its own army, without seeing anyone else's, then shows <paramref name="screen"/>. On the title and
    /// draft screens the game is only a preview behind the menus: the computer's army stays hidden and nobody acts.
    /// </summary>
    public void NewGame(IReadOnlyList<string> humanCards, Screen screen)
    {
        var board = BoardLoader.FromJson(DataPaths.Read("maps", "ridge.json"));
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        int seats = _dev.Players ?? 2;
        if (seats > board.StartZones.Count)
        {
            GD.PrintErr($"--players={seats}: {board.Name} has only {board.StartZones.Count} start zones. Playing with 2.");
            seats = 2;
        }
        _slots = SeatSlots(seats);
        var armies = new Dictionary<string, Army>();
        foreach (var slot in _slots)
        {
            int zoneSize = board.StartZones[slot.StartZone].Count;
            bool drafted = slot.Id != _human || _dev.Autoplay;
            var ids = drafted
                ? ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, zoneSize, (ulong)Random.Shared.NextInt64())
                : humanCards;
            if (Draft.Validate(cards, ids, Constants.ArmyPointBudget, zoneSize) is { } reason)
            {
                GD.PrintErr(drafted ? $"The computer could not draft an army for seat {slot.Id.Index}: {reason}" : $"Your army is not valid: {reason}");
                return;
            }
            string name = slot.Id == _human ? "Your army" : "Computer's army";
            armies[slot.ArmyId] = new Army(slot.ArmyId, name, ids);
        }
        _humanCards = humanCards;
        StartGame(armies, screen);
    }

    /// <summary>Restart match and Rematch: the same armies with a new seed.</summary>
    private void RestartMatch()
    {
        if (_armies is null) return;
        GD.Print($"Restart match: round {State.Round}, playback {(_player.Busy ? "running" : "idle")}, computer {(_aiThinking ? "thinking" : "idle")}");
        StartGame(_armies, Screen.Match);
    }

    /// <summary>
    /// Leaves whatever was playing and starts a game with <paramref name="armies"/> and a new seed. Playback is dropped
    /// through <see cref="EventPlayer.Reset"/> (which aborts the dice tray and initiative panel), and the new game id
    /// makes any pending computer decision or timer from the old game do nothing.
    /// </summary>
    private void StartGame(Dictionary<string, Army> armies, Screen screen)
    {
        var board = BoardLoader.FromJson(DataPaths.Read("maps", "ridge.json"));
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        var presets = ArmyLoader.FromJson(DataPaths.Read("armies.json"));
        // The view layer is the only place allowed to pick a random seed.
        ulong seed = (ulong)Random.Shared.NextInt64();
        _armies = armies;

        _player.Reset();
        _player.Interactive = !_dev.Autoplay;
        _player.IsHumanFigure = id => State.Units.Values.Any(u => u.Owner == _human && u.FigureIds.Contains(id));
        _gameId++;
        State = GameSetup.Create(board, cards, armies, _slots, seed);

        _aiSeats.Clear();
        foreach (var slot in _slots)
            if (slot.Id != _human || _dev.Autoplay)
                _aiSeats[slot.Id] = new GreedyAgent(seed + (ulong)slot.Id.Index + 1);

        _selected = null;
        _attack.Close();
        _markers.Draft = null;
        _hud.Orders.Close();
        _move.ClearMovePreview();
        _aiThinking = false;
        _board.Build(board);
        if (!_dressed)
        {
            // The sky, sun and table are built once, around the first board.
            var world = new Node3D { Name = "World" };
            AddChild(world);
            WorldDressing.Build(world, _board.BoardCenter, _board.BoardRadius);
            _dressed = true;
        }
        _camera.Position = _board.BoardCenter;
        if (screen == Screen.Match) _camera.ResetView(); // a new match (Start, Restart, Rematch) starts from the default view
        _preview = screen is Screen.Title or Screen.Draft;
        SpawnFigures();
        if (screen == Screen.Match && _dev.CameraFocus is int focus && _figures.TryGetValue(focus, out var focused))
            _camera.Focus(focused.Position, _dev.CameraFocusDistance);
        _hud.ClearLog();
        _hud.SetMessage("");
        _hud.Card.Visible = false;
        // Keeps the human's last picks, so the draft screen reopens with them.
        _hud.Start.Draft.Setup(cards, presets, board.StartZones[_slots.First(s => s.Id == _human).StartZone].Count, _humanCards);
        _flow.Show(screen);
        if (_preview)
        {
            RefreshPanels();
            return;
        }
        _hud.Log($"New game on {board.Name}.");
        foreach (var slot in _slots)
        {
            if (slot.Id == _human && !_dev.Autoplay) continue;
            string who = _dev.Autoplay ? $"{PlayerName(slot.Id)}'s army" : "Computer's army";
            string line = $"{who}: {string.Join(", ", armies[slot.ArmyId].CardIds.Select(id => cards[id].Name))}";
            _hud.Log(line);
            GD.Print(line);
        }
        AfterEvents();
    }

    private void SpawnFigures()
    {
        foreach (var child in _figuresRoot.GetChildren()) child.QueueFree();
        _figures.Clear();
        foreach (var f in State.Figures.Values.OrderBy(f => f.Id))
        {
            // While drafting, the human must not see (and counter) the computer's army.
            if (_preview && State.OwnerOf(f) != _human) continue;
            var view = FigureView.Create(f, State.CardOf(f), State.OwnerOf(f).Index);
            view.Position = _board.TopCenter(f.Hex);
            view.FaceToward(_board.BoardCenter);
            _figuresRoot.AddChild(view);
            _figures[f.Id] = view;
        }
    }

    private bool IsYou(PlayerId p) => p == _human && !_dev.Autoplay;

    /// <summary>A figure's name in the log and on panels: its unit's name, with "your" on yours.</summary>
    private string FigureName(int id)
    {
        foreach (var u in State.Units.Values)
            if (u.FigureIds.Contains(id))
                return IsYou(u.Owner) ? $"your {State.Cards[u.CardId].Name}" : UnitName(u.Id);
        return $"#{id}";
    }

    /// <summary>
    /// A unit's card name, with its owner in front ("Your Kesh Brokenchain", "P2 Kesh Brokenchain") when more than one
    /// player fields that card, so "Kesh strikes Kesh" can't happen. Plain otherwise.
    /// </summary>
    private string UnitName(string unitId)
    {
        if (!State.Units.TryGetValue(unitId, out var unit)) return unitId;
        string name = State.Cards[unit.CardId].Name;
        if (State.Units.Values.Count(u => u.CardId == unit.CardId) < 2) return name;
        return IsYou(unit.Owner) ? $"Your {name}" : $"{PlayerTag(unit.Owner)} {name}";
    }

    private string PlayerName(PlayerId p) => IsYou(p) ? "You" : $"Player {p.Index + 1} (AI)";

    /// <summary>The short player name on the turn strip and in front of shared unit names: "You" or "P2".</summary>
    private string PlayerTag(PlayerId p) => IsYou(p) ? "You" : $"P{p.Index + 1}";

    private string WhoseTurn(PlayerId p) => IsYou(p) ? "Your turn" : $"{PlayerName(p)}'s turn";

    private string TurnBannerText(TurnStarted t)
    {
        string who = IsYou(t.Player) ? "Your turn" : PlayerName(t.Player);
        return $"{who} — Order {Hud.Numeral(t.OrderIndex)}: {UnitName(t.UnitId)}";
    }

    /// <summary>The ring, turn strip and status line move with the turn banners, ahead of the settled state.</summary>
    private void ShowTurnInPlayback(GameEvent e)
    {
        switch (e)
        {
            case InitiativeRolled i:
                _hud.Turns.Build(i.TurnOrder, PlayerTag);
                _hud.Roster.ShowInitiative(i.TurnOrder);
                break;
            case TurnStarted t:
                ShowActiveRings(t.UnitId);
                _hud.Turns.ShowTurn(t.Player, t.OrderIndex);
                _hud.Roster.ShowTurn(t.Player, t.OrderIndex, t.UnitId, playing: true);
                _hud.ShowTurnStatus(State.Round, $"{WhoseTurn(t.Player)}: Order {Hud.Numeral(t.OrderIndex)}, {UnitName(t.UnitId)}");
                break;
            case TurnSkipped t:
                _hud.Turns.ShowTurn(t.Player, t.OrderIndex);
                _hud.Roster.ShowTurn(t.Player, t.OrderIndex, t.UnitId, playing: false);
                break;
        }
    }

    /// <summary>
    /// The status line, turn strip and roster, from the settled state (never mid-playback, so life drops only once the
    /// dice have shown it). Behind the title and draft screens the roster stays empty: the computer's army is a secret.
    /// </summary>
    private void RefreshPanels()
    {
        _hud.UpdateStatus(State, WhoseTurn, UnitName);
        _hud.Turns.Refresh(State, PlayerTag);
        if (_preview) _hud.Roster.Clear();
        else RefreshRoster();
    }

    private void RefreshRoster()
    {
        var draft = _markers.Draft is { } d && State.Phase == Phase.AssignOrders
            ? Enumerable.Range(0, d.Slots).Select(k => d[k]?.UnitId).ToList()
            : null;
        _hud.Roster.Refresh(State, _human, PlayerName, draft);
    }

    /// <summary>
    /// A click on a roster row. Placing orders: your unit takes the picked order, as if its figure were clicked. Your
    /// turn: your unit's first figure that can act is selected, through the same check as a click on the board.
    /// Otherwise its card is shown.
    /// </summary>
    private void OnRosterUnitClicked(string unitId)
    {
        if (_preview || _hud.Attack.IsOpen || !State.Units.TryGetValue(unitId, out var unit)) return;
        var figures = State.LivingFigures(unit).ToList();
        if (figures.Count == 0) return;
        if (unit.Owner == _human && _markers.OrderTrayOpen)
        {
            _markers.ClickWhileAssigning(figures[0].Id);
            return;
        }
        if (unit.Owner == _human && figures.Any(f => SelectIfCanAct(f.Id))) return;
        _hud.Card.ShowFigure(State, figures[0]);
    }

    // ---------- the one way state changes ----------

    public void Submit(Command command)
    {
        // Read before applying: once the activation ends, State.Current is the next unit.
        string? endingUnit = command is EndActivation && _aiSeats.ContainsKey(command.Player) && State.Current is not null
            ? UnitName(State.Current.UnitId)
            : null;
        _attack.Close();
        _move.ClearMovePreview();
        var result = GameRules.Apply(State, command);
        if (!result.Ok)
        {
            GD.PrintErr($"Rejected {command}: {result.Error}");
            ClearSelection();
            AfterEvents();
            // After AfterEvents, so the turn prompt doesn't replace the reason.
            _hud.SetMessage(result.Error ?? "Not allowed.");
            return;
        }
        _hud.SetMessage("");
        State = result.State;
        ClearSelection();
        if (endingUnit is not null && _player.Interactive) _player.EnqueueBanner($"{endingUnit}'s turn is over");
        _player.Enqueue(result.Events);
    }

    /// <summary>Called when all events have played: decide who acts next.</summary>
    private void AfterEvents()
    {
        RefreshPanels();
        _hud.EndButton.Disabled = !CanHumanAct();
        ShowActiveRings(!_preview && State.Phase == Phase.Turns ? State.Current?.UnitId : null);
        if (_preview) return;

        switch (State.Phase)
        {
            case Phase.GameOver:
                ShowGameOver();
                return;
            case Phase.AssignOrders:
            {
                var waiting = State.Players.Select(p => p.Id).Where(p => !State.IsEliminated(p) && !State.Orders.ContainsKey(p)).ToList();
                var ai = waiting.FirstOrDefault(p => _aiSeats.ContainsKey(p), new PlayerId(-1));
                if (ai.Index >= 0) { RunAi(ai); return; }
                if (waiting.Contains(_human) && !_hud.Orders.Visible) _markers.OpenOrderTray();
                return;
            }
            case Phase.Turns when _aiSeats.ContainsKey(State.ActivePlayer):
                RunAi(State.ActivePlayer);
                return;
            case Phase.Turns:
                ShowActiveUnit();
                return;
        }
    }

    private void RunAi(PlayerId seat)
    {
        if (_aiThinking) return;
        _aiThinking = true;
        var view = PlayerView.For(State, seat);
        var agent = _aiSeats[seat];
        int game = _gameId;
        // Submit once both the decision and the minimum think time are done, whichever finishes second.
        Command? decision = null;
        bool minTimeDone = false;
        void SubmitWhenReady()
        {
            if (game != _gameId) return; // a new game started meanwhile
            if (decision is null || !minTimeDone) return;
            // A decision can arrive while the game is paused: hold it until play resumes.
            if (GetTree().Paused) { GetTree().CreateTimer(0, processAlways: false).Timeout += SubmitWhenReady; return; }
            _aiThinking = false;
            Submit(decision);
        }
        GetTree().CreateTimer(Pacing.AiMinThink, processAlways: false).Timeout += () => { minTimeDone = true; SubmitWhenReady(); };
        Task.Run(() => agent.Decide(view, seat)).ContinueWith(t =>
        {
            Callable.From(() =>
            {
                if (game != _gameId) return;
                if (t.IsFaulted) { _aiThinking = false; GD.PrintErr(t.Exception); return; }
                decision = t.Result;
                SubmitWhenReady();
            }).CallDeferred();
        });
    }

    private void ShowGameOver()
    {
        if (_flow.Current == Screen.Result) return;
        string title;
        if (State.IsDraw) title = "Draw";
        else if (_dev.Autoplay) title = $"Team {State.WinningTeam!.Value.Index + 1} wins";
        else title = State.WinningTeam == State.TeamOf(_human) ? "Victory" : "Defeat";
        SoundBank.Play(title == "Defeat" ? Sfx.Defeat : Sfx.Victory);
        int round = Math.Min(State.Round, Constants.MaxRounds);
        _hud.SetMessage("");
        var detail = new System.Text.StringBuilder($"Ended in round {round} of {Constants.MaxRounds}.\n");
        foreach (var slot in State.Players)
            detail.Append($"[color=#{Ui.Hex(VisualCatalog.PlayerColor(slot.Id.Index))}]■[/color] {PlayerName(slot.Id)}: life {State.RemainingLife(slot.Id)}\n");
        _hud.GameOver.SetResult(title, detail.ToString().TrimEnd());
        _flow.Show(Screen.Result);
        GD.Print($"Game over: {title} after round {round}");
        if (_dev.Autoplay && _dev.ScreenshotPath is null) GetTree().Quit();
    }

    // ---------- human input ----------

    private bool CanHumanAct() =>
        !_dev.Autoplay && State is not null && State.Phase == Phase.Turns && State.Current is not null && State.ActivePlayer == _human
        && !_player.Busy && !_aiThinking && _flow.Current == Screen.Match;

    private IReadOnlyList<Command> HumanLegal() => CanHumanAct() ? LegalCommands.ForTurn(State) : Array.Empty<Command>();

    /// <summary>Your turn starts with no figure chosen: outline the ones that can act and wait for a click.</summary>
    private void ShowActiveUnit()
    {
        _board.ClearHighlights();
        _hud.Card.Visible = false;
        if (State.Current is null) return;
        _hud.Dice.Dismiss();
        var unit = State.Units[State.Current.UnitId];
        var figs = State.LivingFigures(unit).ToList();
        var legal = HumanLegal();
        var ready = figs.Where(f => legal.Any(c => c is MoveFigure m && m.FigureId == f.Id || c is AttackFigure a && a.AttackerId == f.Id)).ToList();
        // Submit sets a rejection reason after this runs, so it isn't replaced.
        _hud.SetMessage(ready.Count > 0
            ? "Your turn: click a highlighted figure to act with it."
            : "Nothing left to do: press End activation.");
        _board.Highlight(ready.Select(f => f.Hex), VisualCatalog.SelectHighlight);
    }

    /// <summary>Rings the figures of the unit taking its turn (any player's), or none.</summary>
    private void ShowActiveRings(string? unitId)
    {
        var ids = unitId is not null && State.Units.TryGetValue(unitId, out var unit) ? unit.FigureIds : System.Collections.Immutable.ImmutableArray<int>.Empty;
        foreach (var (id, view) in _figures) view.SetActive(ids.Contains(id));
    }

    private void ShowSelectedRing()
    {
        foreach (var (id, view) in _figures) view.SetSelected(id == _selected);
    }

    private void ClearSelection()
    {
        _selected = null;
        ShowSelectedRing();
        _move.ClearMovePreview();
        _board.ClearHighlights();
    }

    private void Select(int figureId)
    {
        _selected = figureId;
        ShowSelectedRing();
        _move.ClearMovePreview();
        _hud.Card.ShowFigure(State, State.Figures[figureId]);
        ShowSelection(figureId);
    }

    /// <summary>Selects one of your figures if it can move or attack now (it's your turn and nothing is playing).</summary>
    private bool SelectIfCanAct(int figureId)
    {
        var legal = HumanLegal();
        if (!legal.Any(c => c is MoveFigure m && m.FigureId == figureId || c is AttackFigure a && a.AttackerId == figureId)) return false;
        Select(figureId);
        return true;
    }

    /// <summary>Highlights the selected figure, where it can move (blue) and whom it can attack (red).</summary>
    private void ShowSelection(int figureId)
    {
        _board.ClearHighlights();
        var legal = HumanLegal();
        var f = State.Figures[figureId];
        _board.Highlight(new[] { f.Hex }, VisualCatalog.SelectHighlight);
        _board.Highlight(legal.OfType<MoveFigure>().Where(m => m.FigureId == figureId).Select(m => m.Destination), VisualCatalog.MoveHighlight);
        _board.Highlight(legal.OfType<AttackFigure>().Where(a => a.AttackerId == figureId).Select(a => State.Figures[a.TargetId].Hex), VisualCatalog.AttackHighlight);
    }

    /// <summary>Esc during a match, before it pauses: cancels an attack preview, else unpins a move. False if neither was up.</summary>
    private bool BackOut()
    {
        if (_hud.Attack.IsOpen) { _hud.Attack.Cancel(); return true; }
        if (_move.IsPinned) { _move.UnpinMove(); return true; }
        return false;
    }

    public override void _UnhandledInput(InputEvent e)
    {
        // The attack panel is modal: board clicks do nothing while it's up (Esc is handled by AppFlow, through BackOut).
        if (_hud.Attack.IsOpen) return;
        if (_markers.OrderTrayOpen)
        {
            // Placing orders: a click on a figure places the order; nothing else on the board responds.
            if (e is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left } placeClick) return;
            if (Pick(placeClick.Position) is { } placeHit && FigureView.FigureOf(placeHit) is int placeId && State.Figures.ContainsKey(placeId))
                _markers.ClickWhileAssigning(placeId);
            return;
        }
        if (e is InputEventMouseMotion motion)
        {
            _move.OnHover(motion.Position);
            return;
        }
        if (e is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left } click) return;
        var hit = Pick(click.Position);
        if (hit is null) return;

        int? figureId = FigureView.FigureOf(hit);
        Hex? hex = BoardView.HexOf(hit);
        if (figureId is int fid && State.Figures.TryGetValue(fid, out var fig))
        {
            hex = fig.Hex;
            var legal = HumanLegal();
            if (_selected is int sel && legal.OfType<AttackFigure>().FirstOrDefault(a => a.AttackerId == sel && a.TargetId == fid) is { } attack)
            {
                _move.UnpinMove();
                _attack.PreviewAttack(attack);
                return;
            }
            if (fid == _selected && _move.IsPinned)
            {
                _move.UnpinMove();
                return;
            }
            if (SelectIfCanAct(fid)) return;
            _hud.Card.ShowFigure(State, fig); // inspect any figure
            return;
        }

        if (hex is Hex target && _selected is int selected && CanHumanAct()) _move.ClickDestination(selected, target);
    }

    /// <summary>
    /// The hex under the cursor (a figure counts as its hex), or null when no match is being played, the attack panel is
    /// up, the cursor is over the HUD or outside the window, or it isn't over the board.
    /// </summary>
    private Hex? HoveredHex()
    {
        if (_dev.Autoplay || !_mouseInWindow || State is null || _flow.Current != Screen.Match || _hud.Attack.IsOpen) return null;
        var viewport = GetViewport();
        if (viewport.GuiGetHoveredControl() is not null) return null;
        var mouse = viewport.GetMousePosition();
        if (!viewport.GetVisibleRect().HasPoint(mouse)) return null;
        // The ray pick only reruns when the cursor, the camera or the game state has changed.
        var view = _camera.Camera.GlobalTransform;
        if (mouse != _hoverMouse || view != _hoverView || !ReferenceEquals(State, _hoverState))
        {
            (_hoverMouse, _hoverView, _hoverState) = (mouse, view, State);
            var hit = Pick(mouse);
            _hoverHex = hit is null ? null
                : FigureView.FigureOf(hit) is int id && State.Figures.TryGetValue(id, out var f) ? f.Hex : BoardView.HexOf(hit);
        }
        return _hoverHex;
    }

    private Node? Pick(Vector2 screen)
    {
        var cam = _camera.Camera;
        var from = cam.ProjectRayOrigin(screen);
        var to = from + cam.ProjectRayNormal(screen) * 500f;
        var query = PhysicsRayQueryParameters3D.Create(from, to);
        var hit = cam.GetWorld3D().DirectSpaceState.IntersectRay(query);
        if (hit.Count == 0) return null;
        return hit["collider"].AsGodotObject() as Node;
    }
}
