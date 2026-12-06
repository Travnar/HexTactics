using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Previews the selected figure's moves: hovering a blue hex paints its path and describes it in the move panel, a
/// first click pins it and a second click (or the panel's Move button) moves there. Owns the Use Leap toggle, which
/// applies to the previewed hex only. A carrier's pinned move can take figures along: click one beside the carrier, then
/// a lit hex beside the destination to set it down on (click a loaded figure again to leave it behind).
/// </summary>
public sealed class MovePreviewController
{
    private readonly BoardView _board;
    private readonly Hud _hud;
    private readonly Func<PlayerId> _seat;
    private PlayerId _human => _seat();
    private readonly Func<GameState> _state;
    private readonly Func<int?> _selected;
    private readonly Func<bool> _canAct;
    private readonly Func<IReadOnlyList<Command>> _legal;
    private readonly Action<int> _showSelection;
    private readonly Action<Command> _submit;
    private readonly Func<int, string> _figureName;
    private readonly Func<Vector2, Node?> _pick;

    private MoveFigure? _pendingMove; // a destination chosen with one click, moved to with a second
    private Hex? _previewHex;         // the hex the move panel describes, pinned or hovered
    private bool _useLeap;            // the Use Leap toggle, for the previewed hex only
    private readonly List<CarriedFigure> _load = new(); // figures a carrier takes along on the pinned move
    private int? _loading;            // a figure picked up, waiting for a hex to be set down on
    private int? _facing;             // the facing under the cursor while a destination is pinned (null: the default)

    /// <param name="selected">The selected figure, if any.</param>
    /// <param name="canAct">Whether the human may act now.</param>
    /// <param name="legal">The human's legal commands (empty when they can't act).</param>
    /// <param name="showSelection">Highlights the selected figure, its moves and its targets.</param>
    /// <param name="pick">The node under a screen position.</param>
    public MovePreviewController(BoardView board, Hud hud, Func<PlayerId> human, Func<GameState> state, Func<int?> selected,
        Func<bool> canAct, Func<IReadOnlyList<Command>> legal, Action<int> showSelection, Action<Command> submit,
        Func<int, string> figureName, Func<Vector2, Node?> pick)
    {
        _board = board;
        _hud = hud;
        _seat = human;
        _state = state;
        _selected = selected;
        _canAct = canAct;
        _legal = legal;
        _showSelection = showSelection;
        _submit = submit;
        _figureName = figureName;
        _pick = pick;
    }

    private GameState State => _state();

    /// <summary>Whether a destination is pinned, waiting for a second click or Move.</summary>
    public bool IsPinned => _pendingMove is not null;

    /// <summary>Forgets any pinned or hovered destination and hides the move panel (highlights are left alone).</summary>
    public void ClearMovePreview()
    {
        _pendingMove = null;
        _previewHex = null;
        _useLeap = false;
        _load.Clear();
        _loading = null;
        _facing = null;
        _board.HideFacingArrows();
        _hud.Move.Hide();
    }

    /// <summary>Unpins the destination and goes back to showing just the selection.</summary>
    public void UnpinMove()
    {
        ClearMovePreview();
        if (_selected() is int sel && _canAct()) _showSelection(sel);
    }

    /// <summary>
    /// The routes to <paramref name="hex"/> if it's a legal (blue) destination for the figure: the plain route, and the
    /// Leap route for figures that have Leap when it differs from the plain one. Null if the hex isn't a legal destination.
    /// </summary>
    private (MovePreview? Plain, MovePreview? Leap)? MoveRoutes(int figureId, Hex hex, int? facing = null)
    {
        if (!_legal().Any(c => c is MoveFigure m && m.FigureId == figureId && m.Destination == hex)) return null;
        var plain = Movement.Preview(State, figureId, hex, useLeap: false, facing);
        var leap = Abilities.HasLeap(State.CardOf(State.Figures[figureId])) ? Movement.Preview(State, figureId, hex, useLeap: true, facing) : null;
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
        if (MoveRoutes(figureId, hex, pinned ? _facing : null) is not { } routes)
        {
            if (newHex) _useLeap = false;
            _hud.Move.Hide();
            _showSelection(figureId);
            return null;
        }
        var (plain, leap) = routes;
        bool choice = plain is not null && leap is not null;
        // For each new hex the toggle starts on only if Leap avoids some disengage strikes.
        if (newHex) _useLeap = choice && leap!.Strikers.Count < plain!.Strikers.Count;
        var shown = plain is null || (choice && _useLeap) ? leap! : plain;
        _showSelection(figureId);
        _board.Highlight(shown.Path, VisualCatalog.PathHighlight);
        var text = MoveText(figureId, shown, leapOnly: plain is null);
        if (pinned)
        {
            text += ShowLoad(figureId, hex);
            // While a passenger waits to be set down, the hexes beside the destination are for it, not for facing.
            if (_loading is null)
            {
                var fig = State.Figures[figureId];
                int facing = _facing ?? Movement.DefaultFacing(State, fig, shown.Path);
                _board.ShowFacingArrows(hex, Movement.LandingFacings(State, fig, hex), facing);
                text += _facing is null ? " · Click an arrow to land facing that way, or the hex again to face the way it steps." : " · Click to land facing this way.";
            }
            else _board.HideFacingArrows();
        }
        _hud.Move.Show(text, choice, _useLeap, pinned, LavaWarning(shown));
        return shown;
    }

    /// <summary>The move panel's warning when the move ends on lava, as the rules report it, or null.</summary>
    public static string? LavaWarning(MovePreview p) =>
        p.EndsOnLava ? $"Ends on lava: {Constants.LavaWounds} wound{(Constants.LavaWounds == 1 ? "" : "s")}" : null;

    private string MoveText(int figureId, MovePreview p, bool leapOnly)
    {
        var text = $"Cost {p.Cost} of {Movement.MovePoints(State, State.Figures[figureId])}";
        foreach (var striker in p.Strikers) text += $" · disengage strike from {_figureName(striker)}";
        if (p.FallDice > 0) text += $" · hard landing: {p.FallDice} fall {(p.FallDice == 1 ? "die" : "dice")}";
        if (leapOnly) text += " · uses Leap";
        if (Abilities.Flies(State.CardOf(State.Figures[figureId]))) text += " · flying";
        return text;
    }

    /// <summary>
    /// For a carrier's pinned move: lights the figures it could take along and, for the one being placed, where it could
    /// be set down; returns the move panel's line about it ("" for a figure that can't carry).
    /// </summary>
    private string ShowLoad(int carrierId, Hex destination)
    {
        var carrier = State.Figures[carrierId];
        if (State.CardOf(carrier).Get(Abilities.Carry) is not { } carry) return "";
        var eligible = Carrying.Eligible(State, carrier);
        if (eligible.Count == 0) return "";
        var loaded = _load.Select(c => c.FigureId).ToHashSet();
        _board.Highlight(eligible.Where(f => !loaded.Contains(f.Id) && f.Id != _loading).Select(f => f.Hex), VisualCatalog.CarryHighlight);
        _board.Highlight(_load.Select(c => c.SetDown), VisualCatalog.CarriedHighlight);
        if (_loading is int id)
        {
            _board.Highlight(new[] { State.Figures[id].Hex }, VisualCatalog.CarriedHighlight);
            _board.Highlight(SetDownHexes(carrier, destination, id), VisualCatalog.CarryHighlight);
            return $" · {carry.Name}: click a lit hex beside the destination to set {_figureName(id)} down.";
        }
        int max = Carrying.MaxFigures(carry);
        string taking = _load.Count == 0 ? "" : $" Taking {string.Join(", ", _load.Select(c => _figureName(c.FigureId)))}.";
        return _load.Count >= max
            ? $" · {carry.Name}: {_load.Count} of {max}.{taking}"
            : $" · {carry.Name}: {_load.Count} of {max}. Click a lit figure beside {_figureName(carrierId)} to take it along.{taking}";
    }

    private IReadOnlyList<Hex> SetDownHexes(Figure carrier, Hex destination, int figureId) =>
        Carrying.SetDownHexes(State, carrier, destination, State.Figures[figureId],
            _load.Select(c => c.FigureId).Append(figureId).ToHashSet(), _load.Select(c => c.SetDown).ToHashSet());

    /// <summary>
    /// A click while a carrier's move is pinned: places the figure being loaded on a lit hex, or picks up (or puts back) a
    /// figure beside the carrier. False if the click wasn't about the load, so the board handles it as usual.
    /// </summary>
    public bool ClickLoad(Hex hex)
    {
        if (_pendingMove is not { } pending || !_canAct()) return false;
        var carrier = State.Figures[pending.FigureId];
        if (State.CardOf(carrier).Get(Abilities.Carry) is not { } carry) return false;
        if (_loading is int id && SetDownHexes(carrier, pending.Destination, id).Contains(hex))
        {
            _load.Add(new CarriedFigure(id, hex));
            _loading = null;
        }
        else if (Carrying.Eligible(State, carrier).FirstOrDefault(f => f.Hex == hex) is { } figure)
        {
            if (_load.RemoveAll(c => c.FigureId == figure.Id) > 0 || _loading == figure.Id) _loading = null;
            else if (_load.Count < Carrying.MaxFigures(carry)) _loading = figure.Id;
            else return true;
        }
        else return false;
        ShowMovePreview(pending.FigureId, pending.Destination, pinned: true);
        return true;
    }

    /// <summary>The pinned move as it will be sent: with its load, if any.</summary>
    private MoveFigure WithLoad(MoveFigure move) => _load.Count == 0 ? move : move with { Carried = _load.ToList() };

    /// <summary>
    /// The facing that a click on <paramref name="hex"/> chooses for the pinned move: toward it, if it's beside the
    /// destination and the figure can land facing it. None while a passenger waits to be set down.
    /// </summary>
    private int? FacingAt(Hex? hex) =>
        _pendingMove is { } pending && _loading is null && hex is Hex h && Facings.DirectionOf(pending.Destination, h) is int f
        && Movement.LandingFacings(State, State.Figures[pending.FigureId], pending.Destination).Contains(f) ? f : null;

    /// <summary>A click while a destination is pinned on a hex beside it (under one of its arrows): moves there facing it. False otherwise.</summary>
    public bool ClickFacing(Hex hex)
    {
        if (_pendingMove is not { } pending || !_canAct() || FacingAt(hex) is not int f) return false;
        _submit(WithLoad(pending) with { Facing = f });
        return true;
    }

    /// <summary>For dev scripts: moves to the pinned destination facing <paramref name="facing"/>, if it can land that way.</summary>
    public bool ChooseFacing(int facing) =>
        _pendingMove is { } pending && facing is >= 0 and < 6 && ClickFacing(pending.Destination + Hex.Directions[facing]);

    /// <summary>Hovering previews a destination, unless one is pinned; then hovering one of its arrows previews that facing.</summary>
    public void OnHover(Vector2 screen)
    {
        if (_selected() is not int sel || !_canAct()) return;
        var hit = _pick(screen);
        Hex? hex = hit is null ? null : FigureView.FigureOf(hit) is int fid && State.Figures.TryGetValue(fid, out var fig) ? fig.Hex : BoardView.HexOf(hit);
        if (_pendingMove is { } pinnedMove)
        {
            var facing = hit is not null && BoardView.FacingOf(hit) is int arrow && FacingAt(pinnedMove.Destination + Hex.Directions[arrow]) is int ok
                ? ok : FacingAt(hex);
            if (facing == _facing) return;
            _facing = facing;
            ShowMovePreview(sel, pinnedMove.Destination, pinned: true);
            return;
        }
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
            _showSelection(sel);
        }
    }

    /// <summary>The first click on a blue hex pins it; a second click on the same hex moves there.</summary>
    public void ClickDestination(int figureId, Hex hex)
    {
        if (_pendingMove is { } pending && pending.Destination == hex)
        {
            _submit(WithLoad(pending));
            return;
        }
        if (MoveRoutes(figureId, hex) is null) return; // not a blue hex
        _pendingMove = null;
        _load.Clear();
        _loading = null;
        _facing = null;
        if (ShowMovePreview(figureId, hex, pinned: true) is { } shown)
            _pendingMove = new MoveFigure(_human, figureId, hex, shown.UseLeap);
    }

    public void OnMovePressed()
    {
        if (_pendingMove is { } move && _canAct()) _submit(WithLoad(move));
    }

    public void OnLeapToggled(bool on)
    {
        _useLeap = on;
        if (_selected() is not int sel || _previewHex is not Hex hex || !_canAct()) return;
        bool pinned = _pendingMove is not null;
        var shown = ShowMovePreview(sel, hex, pinned);
        if (pinned) _pendingMove = shown is null ? null : new MoveFigure(_human, sel, hex, shown.UseLeap);
    }
}
