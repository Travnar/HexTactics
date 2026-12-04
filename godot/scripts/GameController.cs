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
    private readonly Dictionary<int, FigureView> _figures = new();
    private readonly Dictionary<PlayerId, IAgent> _aiSeats = new();

    private readonly PlayerId _human = new(0);
    private int? _selected;
    private bool _aiThinking;
    private bool _preview; // the game behind the draft screen: the computer's army stays hidden until Start
    private int _gameId;

    private DevOptions _dev = new();

    public GameState State { get; private set; } = null!;

    public override void _Ready()
    {
        GetWindow().Title = GameInfo.Title;
        _dev = DevOptions.Parse(OS.GetCmdlineUserArgs());
        if (_dev.Speed is double speed) Engine.TimeScale = speed;
        BuildWorld();
        if (_dev.ScreenshotPath is { } shot) AddChild(new ScreenshotCapture { Name = "ScreenshotCapture", Path = shot, Frames = _dev.ScreenshotFrames });
        _markers = new OrderMarkers(_figures, _hud, _human, () => State, Submit);
        _move = new MovePreviewController(_board, _hud, _human, () => State, () => _selected, CanHumanAct, HumanLegal,
            ShowSelection, Submit, FigureName, Pick);
        _attack = new AttackPreviewController(_hud, () => State, () => _selected, CanHumanAct, Select, Submit, FigureName);
        _hud.Start.StartRequested += ids => NewGame(ids);
        _hud.GameOver.PlayAgain += () => _hud.Start.Visible = true;
        _hud.Orders.ChipPressed += _markers.OnChipPressed;
        _hud.Orders.Confirmed += _markers.OnOrdersConfirmed;
        _hud.Orders.UnitName = id => Hud.ShortName(State, id);
        _hud.EndActivationPressed += () => { if (CanHumanAct()) Submit(new EndActivation(_human)); };
        _hud.Attack.Rolled += _attack.OnAttackRolled;
        _hud.Attack.Cancelled += _attack.OnAttackCancelled;
        _hud.Move.MovePressed += _move.OnMovePressed;
        _hud.Move.LeapToggled += _move.OnLeapToggled;
        _player.Drained += AfterEvents;

        // Show the board behind the draft screen, with the first preset army picked to start from.
        var armies = ArmyLoader.FromJson(DataPaths.Read("armies.json"));
        if (_dev.StartArmy is { } start && armies.TryGetValue(start, out var preset))
        {
            NewGame(preset.CardIds);
            return;
        }
        if (_dev.StartArmy is not null)
            GD.PrintErr($"Unknown --start army '{_dev.StartArmy}'. Choose one of: {string.Join(", ", armies.Keys)}.");
        NewGame(armies.Values.First().CardIds, showStart: !_dev.Autoplay);
    }

    private void BuildWorld()
    {
        var env = new Godot.Environment
        {
            BackgroundMode = Godot.Environment.BGMode.Color,
            BackgroundColor = new Color(0.12f, 0.13f, 0.16f),
            AmbientLightSource = Godot.Environment.AmbientSource.Color,
            AmbientLightColor = new Color(0.6f, 0.6f, 0.65f),
            AmbientLightEnergy = 0.6f,
        };
        AddChild(new WorldEnvironment { Environment = env });
        AddChild(new DirectionalLight3D { RotationDegrees = new Vector3(-55, -30, 0), ShadowEnabled = true });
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
            FigureName = FigureName,
            TurnBannerText = TurnBannerText,
            PlayerName = PlayerName,
            Observed = e => _markers.OnEventPlayed(e),
        };
        AddChild(_player);
    }

    /// <summary>
    /// Starts a game with the human playing <paramref name="humanCards"/> (ignored with --autoplay) and every computer
    /// seat drafting its own army, without seeing anyone else's. With <paramref name="showStart"/> the draft screen
    /// opens over the new board.
    /// </summary>
    public void NewGame(IReadOnlyList<string> humanCards, bool showStart = false)
    {
        var board = BoardLoader.FromJson(DataPaths.Read("maps", "ridge.json"));
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        var presets = ArmyLoader.FromJson(DataPaths.Read("armies.json"));
        var slots = new List<PlayerSlot>
        {
            new(new PlayerId(0), new TeamId(0), "draft-0", 0),
            new(new PlayerId(1), new TeamId(1), "draft-1", 1),
        };
        // The view layer is the only place allowed to pick a random seed.
        ulong seed = (ulong)Random.Shared.NextInt64();
        var armies = new Dictionary<string, Army>();
        foreach (var slot in slots)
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

        _player.Reset();
        _player.Interactive = !_dev.Autoplay;
        _player.IsHumanFigure = id => State.Units.Values.Any(u => u.Owner == _human && u.FigureIds.Contains(id));
        _gameId++;
        State = GameSetup.Create(board, cards, armies, slots, seed);

        _aiSeats.Clear();
        foreach (var slot in slots)
            if (slot.Id != _human || _dev.Autoplay)
                _aiSeats[slot.Id] = new GreedyAgent(seed + (ulong)slot.Id.Index + 1);

        _selected = null;
        _attack.Close();
        _markers.Draft = null;
        _hud.Orders.Close();
        _move.ClearMovePreview();
        _aiThinking = false;
        _board.Build(board);
        _camera.Position = _board.BoardCenter;
        _preview = showStart;
        SpawnFigures();
        _hud.ClearLog();
        _hud.Card.Visible = false;
        _hud.GameOver.Visible = false;
        // Keeps the human's last picks, so Play again reopens the draft screen with them.
        _hud.Start.Draft.Setup(cards, presets, board.StartZones[slots.First(s => s.Id == _human).StartZone].Count, humanCards);
        _hud.Start.Visible = showStart;
        if (showStart)
        {
            _hud.UpdateStatus(State, _human, _preview);
            return;
        }
        _hud.Log($"New game on {board.Name}.");
        foreach (var slot in slots)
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
            _figuresRoot.AddChild(view);
            _figures[f.Id] = view;
        }
    }

    private string FigureName(int id)
    {
        foreach (var u in State.Units.Values)
            if (u.FigureIds.Contains(id))
            {
                var name = State.Cards[u.CardId].Name;
                return u.Owner == _human && !_dev.Autoplay ? $"your {name}" : name;
            }
        return $"#{id}";
    }

    private string PlayerName(PlayerId p) => p == _human && !_dev.Autoplay ? "You" : $"Player {p.Index + 1} (AI)";

    private string TurnBannerText(TurnStarted t)
    {
        string who = t.Player == _human && !_dev.Autoplay ? "Your turn" : $"Player {t.Player.Index + 1} (AI)";
        return $"{who} — Order {Hud.Numeral(t.OrderIndex)}: {State.Cards[State.Units[t.UnitId].CardId].Name}";
    }

    // ---------- the one way state changes ----------

    public void Submit(Command command)
    {
        // Read before applying: once the activation ends, State.Current is the next unit.
        string? endingUnit = command is EndActivation && _aiSeats.ContainsKey(command.Player) && State.Current is not null
            ? State.Cards[State.Units[State.Current.UnitId].CardId].Name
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
        _hud.UpdateStatus(State, _human, _preview);
        _hud.EndButton.Disabled = !CanHumanAct();
        if (_hud.Start.Visible) return;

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
            _aiThinking = false;
            Submit(decision);
        }
        GetTree().CreateTimer(Pacing.AiMinThink).Timeout += () => { minTimeDone = true; SubmitWhenReady(); };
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
        string title;
        if (State.IsDraw) title = "Draw";
        else if (_dev.Autoplay) title = $"Team {State.WinningTeam!.Value.Index + 1} wins";
        else title = State.WinningTeam == State.TeamOf(_human) ? "Victory" : "Defeat";
        _hud.SetMessage("");
        _hud.GameOver.Open(title);
        GD.Print($"Game over: {title} after round {Math.Min(State.Round, Constants.MaxRounds)}");
        if (_dev.Autoplay && _dev.ScreenshotPath is null) GetTree().Quit();
    }

    // ---------- human input ----------

    private bool CanHumanAct() =>
        !_dev.Autoplay && State is not null && State.Phase == Phase.Turns && State.Current is not null && State.ActivePlayer == _human
        && !_player.Busy && !_aiThinking && !_hud.Start.Visible;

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

    private void ClearSelection()
    {
        _selected = null;
        _move.ClearMovePreview();
        _board.ClearHighlights();
    }

    private void Select(int figureId)
    {
        _selected = figureId;
        _move.ClearMovePreview();
        _hud.Card.ShowFigure(State, State.Figures[figureId]);
        ShowSelection(figureId);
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

    public override void _UnhandledInput(InputEvent e)
    {
        if (_hud.Attack.IsOpen)
        {
            // The panel is modal: Esc backs out, and board clicks do nothing. It takes Esc before a pinned move does.
            if (e is InputEventKey { Pressed: true, Keycode: Key.Escape }) _hud.Attack.Cancel();
            return;
        }
        if (_markers.OrderTrayOpen)
        {
            // Placing orders: a click on a figure places the order; nothing else on the board responds.
            if (e is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left } placeClick) return;
            if (Pick(placeClick.Position) is { } placeHit && FigureView.FigureOf(placeHit) is int placeId && State.Figures.ContainsKey(placeId))
                _markers.ClickWhileAssigning(placeId);
            return;
        }
        if (e is InputEventKey { Pressed: true, Keycode: Key.Escape } && _move.IsPinned)
        {
            _move.UnpinMove();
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
            if (legal.Any(c => c is MoveFigure m && m.FigureId == fid || c is AttackFigure a && a.AttackerId == fid))
            {
                Select(fid);
                return;
            }
            _hud.Card.ShowFigure(State, fig); // inspect any figure
            return;
        }

        if (hex is Hex target && _selected is int selected && CanHumanAct()) _move.ClickDestination(selected, target);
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
