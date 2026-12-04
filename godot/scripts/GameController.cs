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
/// Dev options (after "--" on the command line): --autoplay (AI drafts and plays every seat), --start=ironbound|unfettered
/// (skip the draft screen with that preset army; the computer still drafts), --speed=N,
/// --screenshot=path.png --frames=N (save a screenshot after N frames and quit; with --frames=0, F12 saves one).
/// </summary>
public partial class GameController : Node
{
    private BoardView _board = null!;
    private CameraRig _camera = null!;
    private Node3D _figuresRoot = null!;
    private Hud _hud = null!;
    private EventPlayer _player = null!;
    private readonly Dictionary<int, FigureView> _figures = new();
    private readonly Dictionary<PlayerId, IAgent> _aiSeats = new();

    private readonly PlayerId _human = new(0);
    private int? _selected;
    private AttackFigure? _pendingAttack;
    private MoveFigure? _pendingMove; // a destination chosen with one click, moved to with a second
    private Hex? _previewHex;         // the hex the move panel describes, pinned or hovered
    private bool _useLeap;            // the Use Leap toggle, for the previewed hex only
    private OrderDraft? _draft;       // the human's orders this round: placed in the tray, then kept as markers until revealed
    private bool _aiThinking;
    private bool _preview; // the game behind the draft screen: the computer's army stays hidden until Start
    private int _gameId;

    private bool _autoplay;
    private string? _startArmy;
    private string? _screenshot;
    private int _screenshotFrames = 120;
    private int _frame;

    public GameState State { get; private set; } = null!;

    public override void _Ready()
    {
        GetWindow().Title = GameInfo.Title;
        ParseArgs();
        BuildWorld();
        _hud.Start.StartRequested += ids => NewGame(ids);
        _hud.GameOver.PlayAgain += () => _hud.Start.Visible = true;
        _hud.Orders.ChipPressed += OnChipPressed;
        _hud.Orders.Confirmed += OnOrdersConfirmed;
        _hud.Orders.UnitName = id => Hud.ShortName(State, id);
        _hud.EndActivationPressed += () => { if (CanHumanAct()) Submit(new EndActivation(_human)); };
        _hud.Attack.Rolled += OnAttackRolled;
        _hud.Attack.Cancelled += OnAttackCancelled;
        _hud.Move.MovePressed += OnMovePressed;
        _hud.Move.LeapToggled += OnLeapToggled;
        _player.Drained += AfterEvents;

        // Show the board behind the draft screen, with the first preset army picked to start from.
        var armies = ArmyLoader.FromJson(DataPaths.Read("armies.json"));
        if (_startArmy is not null && armies.TryGetValue(_startArmy, out var preset))
        {
            NewGame(preset.CardIds);
            return;
        }
        if (_startArmy is not null)
            GD.PrintErr($"Unknown --start army '{_startArmy}'. Choose one of: {string.Join(", ", armies.Keys)}.");
        NewGame(armies.Values.First().CardIds, showStart: !_autoplay);
    }

    private void ParseArgs()
    {
        foreach (var arg in OS.GetCmdlineUserArgs())
        {
            if (arg == "--autoplay") _autoplay = true;
            else if (arg.StartsWith("--start=")) _startArmy = arg["--start=".Length..];
            else if (arg.StartsWith("--screenshot=")) _screenshot = arg["--screenshot=".Length..];
            else if (arg.StartsWith("--frames=")) _screenshotFrames = int.Parse(arg["--frames=".Length..]);
            else if (arg.StartsWith("--speed=")) Engine.TimeScale = double.Parse(arg["--speed=".Length..], System.Globalization.CultureInfo.InvariantCulture);
        }
    }

    public override void _Process(double delta)
    {
        if (_screenshot is null || _screenshotFrames <= 0) return;
        if (++_frame < _screenshotFrames) return;
        var image = GetViewport().GetTexture().GetImage();
        image.SavePng(_screenshot);
        GD.Print($"Saved screenshot to {_screenshot}");
        GetTree().Quit();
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
            Observed = OnEventPlayed,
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
            bool drafted = slot.Id != _human || _autoplay;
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
        _player.Interactive = !_autoplay;
        _player.IsHumanFigure = id => State.Units.Values.Any(u => u.Owner == _human && u.FigureIds.Contains(id));
        _gameId++;
        State = GameSetup.Create(board, cards, armies, slots, seed);

        _aiSeats.Clear();
        foreach (var slot in slots)
            if (slot.Id != _human || _autoplay)
                _aiSeats[slot.Id] = new GreedyAgent(seed + (ulong)slot.Id.Index + 1);

        _selected = null;
        _pendingAttack = null;
        _draft = null;
        _hud.Orders.Close();
        _hud.Attack.Close();
        ClearMovePreview();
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
            if (slot.Id == _human && !_autoplay) continue;
            string who = _autoplay ? $"{PlayerName(slot.Id)}'s army" : "Computer's army";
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
                return u.Owner == _human && !_autoplay ? $"your {name}" : name;
            }
        return $"#{id}";
    }

    private string PlayerName(PlayerId p) => p == _human && !_autoplay ? "You" : $"Player {p.Index + 1} (AI)";

    private string TurnBannerText(TurnStarted t)
    {
        string who = t.Player == _human && !_autoplay ? "Your turn" : $"Player {t.Player.Index + 1} (AI)";
        return $"{who} — Order {Hud.Numeral(t.OrderIndex)}: {State.Cards[State.Units[t.UnitId].CardId].Name}";
    }

    // ---------- the one way state changes ----------

    public void Submit(Command command)
    {
        // Read before applying: once the activation ends, State.Current is the next unit.
        string? endingUnit = command is EndActivation && _aiSeats.ContainsKey(command.Player) && State.Current is not null
            ? State.Cards[State.Units[State.Current.UnitId].CardId].Name
            : null;
        _pendingAttack = null;
        _hud.Attack.Close();
        ClearMovePreview();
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
                if (waiting.Contains(_human) && !_hud.Orders.Visible) OpenOrderTray();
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
        else if (_autoplay) title = $"Team {State.WinningTeam!.Value.Index + 1} wins";
        else title = State.WinningTeam == State.TeamOf(_human) ? "Victory" : "Defeat";
        _hud.SetMessage("");
        _hud.GameOver.Open(title);
        GD.Print($"Game over: {title} after round {Math.Min(State.Round, Constants.MaxRounds)}");
        if (_autoplay && _screenshot is null) GetTree().Quit();
    }

    // ---------- human input ----------

    private bool CanHumanAct() =>
        !_autoplay && State is not null && State.Phase == Phase.Turns && State.Current is not null && State.ActivePlayer == _human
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
        ClearMovePreview();
        _board.ClearHighlights();
    }

    private void Select(int figureId)
    {
        _selected = figureId;
        ClearMovePreview();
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

    // ---------- orders ----------

    /// <summary>Opens the tray with nothing placed (or with this round's draft, if a submit was rejected).</summary>
    private void OpenOrderTray()
    {
        _draft ??= new OrderDraft(Constants.OrdersPerRound);
        _hud.Dice.Dismiss();
        _hud.Orders.Open(_draft);
        _hud.SetMessage("Pick an order, then click one of your figures to give it that order.");
        RefreshMarkers();
    }

    private bool OrderTrayOpen => _draft is not null && _hud.Orders.Visible && State.Phase == Phase.AssignOrders;

    private void OnChipPressed(int slot)
    {
        if (!OrderTrayOpen) return;
        _draft!.Pick(slot);
        _hud.Orders.Refresh();
        RefreshMarkers();
    }

    private void OnOrdersConfirmed()
    {
        // The tray hides itself before raising Confirmed.
        if (_draft is not { Complete: true } || State.Phase != Phase.AssignOrders || State.Orders.ContainsKey(_human)) return;
        Submit(new AssignOrders(_human, _draft.UnitIds()));
    }

    /// <summary>A click on the board while the tray is open: your figure takes an order, any other just shows its card.</summary>
    private void ClickWhileAssigning(int figureId)
    {
        var fig = State.Figures[figureId];
        if (State.Units[fig.UnitId].Owner != _human)
        {
            _hud.Card.ShowFigure(State, fig);
            return;
        }
        if (!_draft!.PlaceOn(fig.UnitId, figureId))
        {
            _hud.SetMessage("Every order is placed. Pick one up to move it, or confirm.");
            return;
        }
        _hud.SetMessage(_draft.Complete ? "All orders placed. Confirm, or pick one up to move it." : "Pick an order, then click one of your figures to give it that order.");
        _hud.Orders.Refresh();
        RefreshMarkers();
    }

    /// <summary>Shows the human's order markers ("I · III") over the figures they sit on.</summary>
    private void RefreshMarkers()
    {
        foreach (var (id, view) in _figures)
            view.SetMarkers(_draft is null ? "" : string.Join(" · ", _draft.SlotsOnFigure(id).Select(Hud.Numeral)));
    }

    /// <summary>Takes markers off as their orders play out, in step with the banners.</summary>
    private void OnEventPlayed(GameEvent e)
    {
        if (_draft is null) return;
        switch (e)
        {
            case TurnStarted t when t.Player == _human:
                _draft.Remove(t.OrderIndex);
                break;
            case TurnSkipped t when t.Player == _human:
                _draft.Remove(t.OrderIndex);
                break;
            case RoundEnded:
                _draft = null;
                break;
            case FigureDestroyed d:
                MoveMarkersOff(d.FigureId);
                break;
            default:
                return;
        }
        RefreshMarkers();
    }

    /// <summary>A squad figure holding markers is destroyed: its unit keeps the orders, so they move to a figure still standing.</summary>
    private void MoveMarkersOff(int deadFigureId)
    {
        var slots = _draft!.SlotsOnFigure(deadFigureId).ToList();
        if (slots.Count == 0) return;
        var unitId = _draft[slots[0]]!.Value.UnitId;
        // The state is already final for the whole batch; a figure still shown on the board is alive at this point of playback.
        int? heir = State.Units.TryGetValue(unitId, out var unit)
            ? unit.FigureIds.Where(id => id != deadFigureId && _figures.TryGetValue(id, out var v) && v.Visible).Cast<int?>().FirstOrDefault()
            : null;
        if (heir is not int to) return; // the unit is wiped out: the markers go when its turns are skipped
        foreach (var slot in slots)
        {
            _draft.Pick(slot);
            _draft.PlaceOn(unitId, to);
        }
    }

    // ---------- move preview ----------

    /// <summary>Forgets any pinned or hovered destination and hides the move panel (highlights are left alone).</summary>
    private void ClearMovePreview()
    {
        _pendingMove = null;
        _previewHex = null;
        _useLeap = false;
        _hud.Move.Hide();
    }

    /// <summary>Unpins the destination and goes back to showing just the selection.</summary>
    private void UnpinMove()
    {
        ClearMovePreview();
        if (_selected is int sel && CanHumanAct()) ShowSelection(sel);
    }

    /// <summary>
    /// The routes to <paramref name="hex"/> if it's a legal (blue) destination for the figure: the plain route, and the
    /// Leap route for figures that have Leap when it differs from the plain one. Null if the hex isn't a legal destination.
    /// </summary>
    private (MovePreview? Plain, MovePreview? Leap)? MoveRoutes(int figureId, Hex hex)
    {
        if (!HumanLegal().Any(c => c is MoveFigure m && m.FigureId == figureId && m.Destination == hex)) return null;
        var plain = Movement.Preview(State, figureId, hex, useLeap: false);
        var leap = Abilities.HasLeap(State.CardOf(State.Figures[figureId])) ? Movement.Preview(State, figureId, hex, useLeap: true) : null;
        // Leap routes include every plain route; only offer Leap as a choice when it changes the move.
        if (plain is not null && leap is not null && SameRoute(plain, leap)) leap = null;
        return plain is null && leap is null ? null : (plain, leap);
    }

    private static bool SameRoute(MovePreview a, MovePreview b) =>
        a.Cost == b.Cost && a.Path.SequenceEqual(b.Path) && a.Strikers.SequenceEqual(b.Strikers);

    /// <summary>
    /// Paints the path to <paramref name="hex"/> and describes it in the move panel; pinned, the panel's Move button is
    /// active. Returns the route shown, or null (showing just the selection) if the hex isn't a legal destination.
    /// </summary>
    private MovePreview? ShowMovePreview(int figureId, Hex hex, bool pinned)
    {
        bool newHex = _previewHex != hex;
        _previewHex = hex;
        if (MoveRoutes(figureId, hex) is not { } routes)
        {
            if (newHex) _useLeap = false;
            _hud.Move.Hide();
            ShowSelection(figureId);
            return null;
        }
        var (plain, leap) = routes;
        bool choice = plain is not null && leap is not null;
        // For each new hex the toggle starts on only if Leap avoids some disengage strikes.
        if (newHex) _useLeap = choice && leap!.Strikers.Count < plain!.Strikers.Count;
        var shown = plain is null || (choice && _useLeap) ? leap! : plain;
        ShowSelection(figureId);
        _board.Highlight(shown.Path, VisualCatalog.PathHighlight);
        _hud.Move.Show(MoveText(figureId, shown, leapOnly: plain is null), choice, _useLeap, pinned);
        return shown;
    }

    private string MoveText(int figureId, MovePreview p, bool leapOnly)
    {
        var text = $"Cost {p.Cost} of {State.CardOf(State.Figures[figureId]).Move}";
        foreach (var striker in p.Strikers) text += $" · disengage strike from {FigureName(striker)}";
        if (leapOnly) text += " · uses Leap";
        return text;
    }

    /// <summary>Hovering previews a destination, unless one is pinned.</summary>
    private void OnHover(Vector2 screen)
    {
        if (_selected is not int sel || _pendingMove is not null || !CanHumanAct()) return;
        var hit = Pick(screen);
        Hex? hex = hit is null ? null : FigureView.FigureOf(hit) is int fid && State.Figures.TryGetValue(fid, out var fig) ? fig.Hex : BoardView.HexOf(hit);
        if (hex == _previewHex) return;
        if (hex is Hex h && MoveRoutes(sel, h) is not null)
        {
            ShowMovePreview(sel, h, pinned: false);
            return;
        }
        _previewHex = hex;
        _useLeap = false;
        if (_hud.Move.Visible) // leaving a blue hex: drop its path
        {
            _hud.Move.Hide();
            ShowSelection(sel);
        }
    }

    /// <summary>The first click on a blue hex pins it; a second click on the same hex moves there.</summary>
    private void ClickDestination(int figureId, Hex hex)
    {
        if (_pendingMove is { } pending && pending.Destination == hex)
        {
            Submit(pending);
            return;
        }
        if (MoveRoutes(figureId, hex) is null) return; // not a blue hex
        _pendingMove = null;
        if (ShowMovePreview(figureId, hex, pinned: true) is { } shown)
            _pendingMove = new MoveFigure(_human, figureId, hex, shown.UseLeap);
    }

    private void OnMovePressed()
    {
        if (_pendingMove is { } move && CanHumanAct()) Submit(move);
    }

    private void OnLeapToggled(bool on)
    {
        _useLeap = on;
        if (_selected is not int sel || _previewHex is not Hex hex || !CanHumanAct()) return;
        bool pinned = _pendingMove is not null;
        var shown = ShowMovePreview(sel, hex, pinned);
        if (pinned) _pendingMove = shown is null ? null : new MoveFigure(_human, sel, hex, shown.UseLeap);
    }

    /// <summary>Opens the attack panel for <paramref name="attack"/>; nothing is submitted until Roll.</summary>
    private void PreviewAttack(AttackFigure attack)
    {
        var attacker = State.Figures[attack.AttackerId];
        var target = State.Figures[attack.TargetId];
        var atk = Combat.AttackModifiers(State, attacker, target);
        var def = Combat.DefenseModifiers(State, attacker, target);
        var (expected, kill) = Odds.Against(atk.Sum(m => m.Dice), def.Sum(m => m.Dice), State.CardOf(target).Life - target.Wounds);
        _pendingAttack = attack;
        _hud.Attack.Open(FigureName(attack.AttackerId), FigureName(attack.TargetId), atk, def, expected, kill);
    }

    private void OnAttackRolled()
    {
        var attack = _pendingAttack;
        _pendingAttack = null;
        if (attack is not null && CanHumanAct()) Submit(attack);
    }

    private void OnAttackCancelled()
    {
        _pendingAttack = null;
        if (_selected is int sel && CanHumanAct()) Select(sel); // keep the attacker selected
    }

    public override void _UnhandledInput(InputEvent e)
    {
        if (e is InputEventKey { Pressed: true, Keycode: Key.F12 } && _screenshot is not null)
        {
            var path = _screenshot.Replace(".png", $"-{++_frame}.png");
            GetViewport().GetTexture().GetImage().SavePng(path);
            GD.Print($"Saved screenshot to {path}");
            return;
        }
        if (_hud.Attack.IsOpen)
        {
            // The panel is modal: Esc backs out, and board clicks do nothing. It takes Esc before a pinned move does.
            if (e is InputEventKey { Pressed: true, Keycode: Key.Escape }) _hud.Attack.Cancel();
            return;
        }
        if (OrderTrayOpen)
        {
            // Placing orders: a click on a figure places the order; nothing else on the board responds.
            if (e is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left } placeClick) return;
            if (Pick(placeClick.Position) is { } placeHit && FigureView.FigureOf(placeHit) is int placeId && State.Figures.ContainsKey(placeId))
                ClickWhileAssigning(placeId);
            return;
        }
        if (e is InputEventKey { Pressed: true, Keycode: Key.Escape } && _pendingMove is not null)
        {
            UnpinMove();
            return;
        }
        if (e is InputEventMouseMotion motion)
        {
            OnHover(motion.Position);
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
                UnpinMove();
                PreviewAttack(attack);
                return;
            }
            if (fid == _selected && _pendingMove is not null)
            {
                UnpinMove();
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

        if (hex is Hex target && _selected is int selected && CanHumanAct()) ClickDestination(selected, target);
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
