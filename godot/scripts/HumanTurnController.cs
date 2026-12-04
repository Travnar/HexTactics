using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The human's turn input: clicks that place orders, select a figure, pin or take a move and open an attack preview;
/// roster row clicks; the HUD's order tray, End activation, attack and move buttons; Esc backing out of an attack
/// preview or a pinned move; and the hovered hex. Owns which figure is selected.
/// </summary>
public sealed class HumanTurnController
{
    /// <summary>
    /// The physics layers a match's ray pick tests: the default layer, where the hex columns and the figures are. A piece's
    /// pick body (<see cref="BoardView.FeaturePickLayer"/>) is left out, so a mountain peak never takes the click from a
    /// figure beside or above it; its hex still picks through its column.
    /// </summary>
    public const uint PickMask = 1u;

    private readonly BoardView _board;
    private readonly Hud _hud;
    private readonly CameraRig _camera;
    private readonly OrderMarkers _markers;
    private readonly MovePreviewController _move;
    private readonly AttackPreviewController _attack;
    private readonly IReadOnlyDictionary<int, FigureView> _figures;
    private readonly PlayerId _human;
    private readonly Func<GameState> _state;
    private readonly Func<bool> _mayAct;
    private readonly Func<bool> _preview;
    private readonly Func<bool> _hoverAllowed;
    private readonly Func<Viewport> _viewport;

    private int? _selected;
    // The last hover pick and what it was computed from (see HoveredHex).
    private Vector2 _hoverMouse;
    private Transform3D _hoverView;
    private GameState? _hoverState;
    private Hex? _hoverHex;

    /// <param name="mayAct">Whether the human could act if it were their turn: autoplay is off, nothing is playing, the computer
    /// isn't thinking and the match screen is up.</param>
    /// <param name="preview">Whether the game is only a preview behind the title and draft screens.</param>
    /// <param name="hoverAllowed">Whether a match is being played by the human with the cursor in the window.</param>
    public HumanTurnController(BoardView board, Hud hud, CameraRig camera, OrderMarkers markers, MovePreviewController move,
        AttackPreviewController attack, IReadOnlyDictionary<int, FigureView> figures, PlayerId human, Func<GameState> state,
        Func<bool> mayAct, Func<bool> preview, Func<bool> hoverAllowed, Func<Viewport> viewport, Action<Command> submit)
    {
        _board = board;
        _hud = hud;
        _camera = camera;
        _markers = markers;
        _move = move;
        _attack = attack;
        _figures = figures;
        _human = human;
        _state = state;
        _mayAct = mayAct;
        _preview = preview;
        _hoverAllowed = hoverAllowed;
        _viewport = viewport;

        hud.Orders.ChipPressed += markers.OnChipPressed;
        hud.Orders.Confirmed += markers.OnOrdersConfirmed;
        hud.Roster.UnitClicked += OnRosterUnitClicked;
        hud.EndActivationPressed += () => { if (CanAct()) submit(new EndActivation(human)); };
        hud.Attack.Rolled += attack.OnAttackRolled;
        hud.Attack.Cancelled += attack.OnAttackCancelled;
        hud.Move.MovePressed += move.OnMovePressed;
        hud.Move.LeapToggled += move.OnLeapToggled;
    }

    private GameState State => _state();

    /// <summary>Whether the human may act now: it's their unit's turn and nothing else is going on.</summary>
    public bool CanAct() =>
        State is not null && State.Phase == Phase.Turns && State.Current is not null && State.ActivePlayer == _human && _mayAct();

    /// <summary>The human's legal commands, or none when they can't act.</summary>
    public IReadOnlyList<Command> Legal() => CanAct() ? LegalCommands.ForTurn(State) : Array.Empty<Command>();

    /// <summary>Your turn starts with no figure chosen: outline the ones that can act and wait for a click.</summary>
    public void ShowActiveUnit()
    {
        _board.ClearHighlights();
        _hud.Card.Visible = false;
        if (State.Current is null) return;
        _hud.Dice.Dismiss();
        var unit = State.Units[State.Current.UnitId];
        var figs = State.LivingFigures(unit).ToList();
        var legal = Legal();
        var ready = figs.Where(f => legal.Any(c => c is MoveFigure m && m.FigureId == f.Id || c is AttackFigure a && a.AttackerId == f.Id)).ToList();
        // Submit sets a rejection reason after this runs, so it isn't replaced.
        _hud.SetMessage(ready.Count > 0
            ? "Your turn: click a highlighted figure to act with it."
            : "Nothing left to do: press End activation.");
        _board.Highlight(ready.Select(f => f.Hex), VisualCatalog.SelectHighlight);
    }

    /// <summary>The selected figure, if any.</summary>
    public int? Selected => _selected;

    /// <summary>
    /// A click on a roster row. Placing orders: your unit takes the picked order, as if its figure were clicked. Your
    /// turn: your unit's first figure that can act is selected, through the same check as a click on the board.
    /// Otherwise its card is shown.
    /// </summary>
    public void OnRosterUnitClicked(string unitId)
    {
        if (_preview() || _hud.Attack.IsOpen || !State.Units.TryGetValue(unitId, out var unit)) return;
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

    private void ShowSelectedRing()
    {
        foreach (var (id, view) in _figures) view.SetSelected(id == _selected);
    }

    public void ClearSelection()
    {
        _selected = null;
        ShowSelectedRing();
        _move.ClearMovePreview();
        _board.ClearHighlights();
    }

    public void Select(int figureId)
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
        var legal = Legal();
        if (!legal.Any(c => c is MoveFigure m && m.FigureId == figureId || c is AttackFigure a && a.AttackerId == figureId)) return false;
        Select(figureId);
        return true;
    }

    /// <summary>Highlights the selected figure, where it can move (blue) and whom it can attack (red).</summary>
    public void ShowSelection(int figureId)
    {
        _board.ClearHighlights();
        var legal = Legal();
        var f = State.Figures[figureId];
        _board.Highlight(new[] { f.Hex }, VisualCatalog.SelectHighlight);
        _board.Highlight(legal.OfType<MoveFigure>().Where(m => m.FigureId == figureId).Select(m => m.Destination), VisualCatalog.MoveHighlight);
        _board.Highlight(legal.OfType<AttackFigure>().Where(a => a.AttackerId == figureId).Select(a => State.Figures[a.TargetId].Hex), VisualCatalog.AttackHighlight);
    }

    /// <summary>Esc during a match, before it pauses: cancels an attack preview, else unpins a move. False if neither was up.</summary>
    public bool BackOut()
    {
        if (_hud.Attack.IsOpen) { _hud.Attack.Cancel(); return true; }
        if (_move.IsPinned) { _move.UnpinMove(); return true; }
        return false;
    }

    /// <summary>Board input that no control handled (GameController._UnhandledInput).</summary>
    public void OnUnhandledInput(InputEvent e)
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
            var legal = Legal();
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

        if (hex is Hex target && _selected is int selected && CanAct()) _move.ClickDestination(selected, target);
    }

    /// <summary>
    /// The hex under the cursor (a figure counts as the hex it stands over, even mid-hop), or null when no match is being played, the attack panel is
    /// up, the cursor is over the HUD or outside the window, or it isn't over the board.
    /// </summary>
    public Hex? HoveredHex()
    {
        if (!_hoverAllowed() || _hud.Attack.IsOpen) return null;
        var viewport = _viewport();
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
                : FigureView.FigureOf(hit) is int id && State.Figures.ContainsKey(id) && _figures.TryGetValue(id, out var figure)
                    ? BoardView.HexAt(figure.Position)
                    : BoardView.HexOf(hit);
        }
        return _hoverHex;
    }

    /// <summary>The node under a screen position, or null.</summary>
    public Node? Pick(Vector2 screen)
    {
        var cam = _camera.Camera;
        var from = cam.ProjectRayOrigin(screen);
        var to = from + cam.ProjectRayNormal(screen) * 500f;
        var query = PhysicsRayQueryParameters3D.Create(from, to);
        query.CollisionMask = PickMask; // columns and figures, never a piece's pick body
        var hit = cam.GetWorld3D().DirectSpaceState.IntersectRay(query);
        if (hit.Count == 0) return null;
        return hit["collider"].AsGodotObject() as Node;
    }
}
