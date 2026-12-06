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
    private readonly Func<PlayerId> _seat;
    private PlayerId _human => _seat();
    private readonly Func<GameState> _state;
    private readonly Func<bool> _mayAct;
    private readonly Func<bool> _preview;
    private readonly Func<bool> _hoverAllowed;
    private readonly Func<Viewport> _viewport;

    private readonly Action<Command> _submit;
    private int? _selected;
    // Aiming a special attack: the figure and ability, and the target pinned by a first click (a second click uses it).
    private (int FigureId, string AbilityId)? _aiming;
    private Hex? _aimPinned;
    // The message line before aiming, put back when the aim is cancelled.
    private string _messageBeforeAim = "";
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
        AttackPreviewController attack, IReadOnlyDictionary<int, FigureView> figures, Func<PlayerId> human, Func<GameState> state,
        Func<bool> mayAct, Func<bool> preview, Func<bool> hoverAllowed, Func<Viewport> viewport, Action<Command> submit)
    {
        _board = board;
        _hud = hud;
        _camera = camera;
        _markers = markers;
        _move = move;
        _attack = attack;
        _figures = figures;
        _seat = human;
        _state = state;
        _mayAct = mayAct;
        _preview = preview;
        _hoverAllowed = hoverAllowed;
        _viewport = viewport;
        _submit = submit;
        hud.Card.SpecialPressed += StartAiming;

        hud.Orders.ChipPressed += markers.OnChipPressed;
        hud.Orders.Confirmed += markers.OnOrdersConfirmed;
        hud.Table.UnitClicked += OnTableUnitClicked;
        hud.Table.OrderDropped += markers.PlaceOnUnit;
        hud.Table.MarkerPicked += markers.OnChipPressed;
        hud.Table.MarkerDragMissed += markers.DragEndedUnplaced;
        hud.EndActivationPressed += () => { if (CanAct()) submit(new EndActivation(human())); };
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
        _hud.Card.SetSpecials(Array.Empty<(string, string)>()); // the card stays open; only ✕, Esc or another unit closes it
        if (State.Current is null) return;
        _hud.Dice.Dismiss();
        var unit = State.Units[State.Current.UnitId];
        var figs = State.LivingFigures(unit).ToList();
        var legal = Legal();
        var ready = figs.Where(f => legal.Any(c => ActsWith(c, f.Id))).ToList();
        // OnRejected sets a rejection reason after this runs, so it isn't replaced.
        _hud.SetMessage(ready.Count > 0
            ? "Your turn: click a highlighted figure to act with it."
            : "Nothing left to do: press End activation.");
        _board.Highlight(ready.SelectMany(f => f.Footprint), VisualCatalog.SelectHighlight);
    }

    /// <summary>The selected figure, if any.</summary>
    public int? Selected => _selected;

    /// <summary>
    /// A click on a table card. Placing orders: your unit takes the picked order, as if its figure were clicked. Your
    /// turn: your unit's first figure that can act is selected, through the same check as a click on the board.
    /// Otherwise its card is shown.
    /// </summary>
    public void OnTableUnitClicked(string unitId)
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

    /// <summary>Whether a legal command moves, attacks or uses a special attack with this figure.</summary>
    private static bool ActsWith(Command c, int figureId) =>
        c is MoveFigure m && m.FigureId == figureId || c is AttackFigure a && a.AttackerId == figureId
        || c is UseSpecialAttack sp && sp.FigureId == figureId;

    private void ShowSelectedRing()
    {
        foreach (var (id, view) in _figures) view.SetSelected(id == _selected);
    }

    public void ClearSelection()
    {
        _selected = null;
        _aiming = null;
        _aimPinned = null;
        ShowSelectedRing();
        _move.ClearMovePreview();
        _board.ClearHighlights();
    }

    public void Select(int figureId)
    {
        _selected = figureId;
        _aiming = null;
        _aimPinned = null;
        ShowSelectedRing();
        _move.ClearMovePreview();
        _hud.Card.ShowFigure(State, State.Figures[figureId]);
        var card = State.CardOf(State.Figures[figureId]);
        var usable = Legal().OfType<UseSpecialAttack>().Where(c => c.FigureId == figureId).Select(c => c.AbilityId).ToHashSet();
        _hud.Card.SetSpecials(SpecialAttacks.Of(card).Where(a => usable.Contains(a.Id)).Select(a => (a.Id, a.Name)));
        ShowSelection(figureId);
    }

    // ---------- aiming a special attack ----------

    private IReadOnlyList<Hex> AimTargets() =>
        _aiming is { } aim
            ? Legal().OfType<UseSpecialAttack>().Where(c => c.FigureId == aim.FigureId && c.AbilityId == aim.AbilityId).Select(c => c.Target).ToList()
            : Array.Empty<Hex>();

    /// <summary>A special attack button: aim it. Its targets light up; hover one to see what it would hit.</summary>
    private void StartAiming(string abilityId)
    {
        if (_selected is not int sel || !CanAct()) return;
        _move.UnpinMove();
        _move.ClearMovePreview();
        if (_aiming is null) _messageBeforeAim = _hud.MessageText;
        _aiming = (sel, abilityId);
        _aimPinned = null;
        ShowAim(null);
    }

    private void CancelAim()
    {
        _aiming = null;
        _aimPinned = null;
        _hud.SetMessage(_messageBeforeAim);
        if (_selected is int sel && CanAct()) Select(sel);
    }

    /// <summary>
    /// Lights the special attack's targets, and for <paramref name="focus"/> (a target) the hexes it would hit, then says
    /// who would be caught. Friendly figures are named as yours.
    /// </summary>
    private void ShowAim(Hex? focus)
    {
        if (_aiming is not { } aim || !State.Figures.TryGetValue(aim.FigureId, out var f)) return;
        var ability = State.CardOf(f).Get(aim.AbilityId)!;
        var targets = AimTargets();
        _board.ClearHighlights();
        _board.Highlight(f.Footprint, VisualCatalog.SelectHighlight);
        _board.Highlight(targets, VisualCatalog.SpecialHighlight);
        if (focus is not Hex at || !targets.Contains(at))
        {
            _hud.SetMessage($"{ability.Name}: click a lit hex to aim. Esc cancels.");
            return;
        }
        _board.Highlight(SpecialAttacks.Area(State, f, ability, at), VisualCatalog.AttackHighlight);
        if (SpecialAttacks.IsPower(ability))
        {
            string what = PowerText(f, ability, at);
            _hud.SetMessage(_aimPinned == at ? $"{what} Click again to use it, Esc to cancel." : $"{what} Click to aim here.");
            return;
        }
        var caught = SpecialAttacks.Victims(State, f, ability, at)
            .Select(v => State.CardOf(v).Name + (State.AreEnemies(State.OwnerOf(v), _human) ? "" : " (yours)")).ToList();
        string who = caught.Count == 0 ? "nobody" : string.Join(", ", caught);
        _hud.SetMessage(_aimPinned == at
            ? $"{ability.Name} would catch {who}. Click again to use it, Esc to cancel."
            : $"{ability.Name} would catch {who}. Click to aim here.");
    }

    /// <summary>What a board-changing power aimed at <paramref name="at"/> would do, for the message line.</summary>
    private string PowerText(Figure f, CardAbility ability, Hex at) => ability.Id switch
    {
        Abilities.Exchange when State.FigureAt(at) is { } other => $"{ability.Name}: trade places with {State.CardOf(other).Name}.",
        Abilities.Blink => $"{ability.Name}: stand here." + (Movement.Burns(State, f, at) ? " The lava will burn." : ""),
        Abilities.Raise when SpecialAttacks.RaiseFrom(State, f) is { } unitId =>
            $"{ability.Name}: raise a fallen {State.Cards[State.Units[unitId].CardId].Name} figure here.",
        _ => $"{ability.Name}.",
    };

    /// <summary>Board input while aiming: hover shows the area, a first click pins a target, a second click on it fires.</summary>
    private void OnAimInput(InputEvent e)
    {
        if (_aiming is not { } aim) return;
        if (e is InputEventMouseMotion motion)
        {
            if (_aimPinned is null) ShowAim(HexAt(motion.Position));
            return;
        }
        if (e is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left } click) return;
        if (HexAt(click.Position) is not Hex at || !AimTargets().Contains(at)) { CancelAim(); return; }
        if (_aimPinned == at)
        {
            _aiming = null;
            _aimPinned = null;
            _hud.Card.SetSpecials(Array.Empty<(string, string)>()); // used: its button goes while the attack plays
            _submit(new UseSpecialAttack(_human, aim.FigureId, aim.AbilityId, at));
            return;
        }
        _aimPinned = at;
        ShowAim(at);
    }

    /// <summary>Selects one of your figures if it can move or attack now (it's your turn and nothing is playing).</summary>
    private bool SelectIfCanAct(int figureId)
    {
        var legal = Legal();
        if (!legal.Any(c => ActsWith(c, figureId))) return false;
        Select(figureId);
        return true;
    }

    /// <summary>Highlights the selected figure, where it can move (blue) and whom it can attack (red).</summary>
    public void ShowSelection(int figureId)
    {
        _board.ClearHighlights();
        var legal = Legal();
        var f = State.Figures[figureId];
        _board.Highlight(f.Footprint, VisualCatalog.SelectHighlight);
        _board.Highlight(legal.OfType<MoveFigure>().Where(m => m.FigureId == figureId).Select(m => m.Destination), VisualCatalog.MoveHighlight);
        _board.Highlight(legal.OfType<AttackFigure>().Where(a => a.AttackerId == figureId).SelectMany(a => State.Figures[a.TargetId].Footprint), VisualCatalog.AttackHighlight);
        // A figure that may still turn in place shows an arrow for each way it could face, its own facing brightest.
        var turns = legal.OfType<TurnFigure>().Where(t => t.FigureId == figureId).Select(t => t.Facing).ToList();
        if (turns.Count > 0) _board.ShowFacingArrows(f.Hex, turns.Append(f.Facing), f.Facing);
    }

    /// <summary>
    /// A click on one of the selected figure's turning arrows (see <see cref="ShowSelection"/>): turns it that way. The
    /// arrow it already faces does nothing. False if no move is pinned and the figure can't turn.
    /// </summary>
    private bool ClickTurnArrow(int facing)
    {
        if (_move.IsPinned || _selected is not int sel || !State.Figures.TryGetValue(sel, out var f)) return false;
        var turns = Legal().OfType<TurnFigure>().Where(t => t.FigureId == sel).ToList();
        if (turns.Count == 0) return false;
        if (turns.FirstOrDefault(t => t.Facing == facing) is { } turn) _submit(turn);
        return true;
    }

    /// <summary>Esc during a match, before it pauses: cancels an attack preview, else unpins a move. False if neither was up.</summary>
    public bool BackOut()
    {
        if (_aiming is not null) { CancelAim(); return true; }
        if (_hud.Attack.IsOpen) { _hud.Attack.Cancel(); return true; }
        if (_move.IsPinned) { _move.UnpinMove(); return true; }
        return false;
    }

    /// <summary>Board input that no control handled (GameController._UnhandledInput).</summary>
    public void OnUnhandledInput(InputEvent e)
    {
        // The attack panel is modal: board clicks do nothing while it's up (Esc is handled by AppFlow, through BackOut).
        if (_hud.Attack.IsOpen) return;
        if (_aiming is not null) { OnAimInput(e); return; }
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
        if (BoardView.FacingOf(hit) is int arrow && _move.ChooseFacing(arrow)) return; // a pinned move's facing arrow
        if (BoardView.FacingOf(hit) is int turnArrow && ClickTurnArrow(turnArrow)) return; // a turning arrow round the selection

        Hex? hex = BoardView.HexOf(hit);
        // A click on the hex under a large figure's tail counts as a click on the figure.
        int? figureId = FigureView.FigureOf(hit) ?? (hex is Hex under && State.FigureAt(under) is { IsLarge: true } big ? big.Id : null);
        // A carrier's pinned move: clicks on the figures beside it, and on where to set them down, build its load.
        Hex? clicked = figureId is int cid && State.Figures.TryGetValue(cid, out var clickedFig) ? clickedFig.Hex : hex;
        if (clicked is Hex loadHex && _move.ClickLoad(loadHex)) return;
        // A pinned move: a click on a hex beside the destination (under its arrow) lands facing that way.
        if (clicked is Hex faceHex && _move.ClickFacing(faceHex)) return;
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

    /// <summary>The hex under a screen position (a figure counts as its own hex), or null.</summary>
    private Hex? HexAt(Vector2 screen)
    {
        var hit = Pick(screen);
        return hit is null ? null
            : FigureView.FigureOf(hit) is int id && State.Figures.TryGetValue(id, out var fig) ? fig.Hex : BoardView.HexOf(hit);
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
