using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Godot;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The --match-script dev option (with --start): plays the human's side of a match from a file of commands, one per line,
/// so input can be checked in a real window. Clicks, hovers and Esc go through the viewport as input events, and buttons
/// are pressed through their signals, so they take the same paths a player's do. Before each command the script waits
/// for playback and the computer to finish, pressing the initiative and
/// defense-roll buttons that playback waits on. Blank lines and lines starting with '#' are skipped. Commands:
/// <list type="bullet">
/// <item>approach &lt;unit id&gt; &lt;special name&gt;: plays whole rounds (every order on that unit; each turn it moves
/// toward the nearest enemy and ends) until that unit is acting and its special could catch an enemy and no friend.</item>
/// <item>select &lt;unit id&gt; (a click on its table card; a unit id may be seat:* for that seat's first unit) · chip N (press
/// the order tray's chip N, 3 the Feint) · confirm (Confirm orders) · expecttable &lt;unit id&gt; &lt;faces&gt; (the markers on its
/// table card in slot order, comma-separated, or - for none) · expectfacedown &lt;seat&gt; (that seat's cards show a ? and
/// no F) · drop &lt;slot&gt; &lt;unit id&gt; (drop that marker on the unit's card, through the same check the mouse's drop
/// gets) · expectdrop &lt;slot&gt; &lt;unit id&gt; yes|no (whether the card takes it) · pickup &lt;slot&gt; (click your marker on a
/// card) · untilfallen (play rounds, marching your first living unit at the enemy, until one of your units falls and the
/// next order phase opens; then seat:fallen names it) · special &lt;name&gt; (its button under the card) · end (End activation)</item>
/// <item>hover H · click H · esc. A hex H is "col,row", or best (the lit special target catching the most enemies and no
/// friend), or off (a hex on the board that isn't lit). The camera centers on H first.</item>
/// <item>expect &lt;text&gt; (the message line contains it) · expectaiming yes|no · expectlit &lt;n&gt; (that many hexes
/// lit as special targets) · expectcard &lt;unit id&gt;|none (the large card is out for that unit, or put away) · expectcardclear (it sits below the log, on screen) · expectcolumnclear (the left card column ends before the
/// centred dice tray, move, attack and initiative panels begin) · expectdice d6|d20 (at least one die of that kind was
/// thrown this run, and every one came to rest showing the face the rules rolled) · expectused (the figure selected at the last click has used a special this activation)</item>
/// <item>face N (with a destination pinned by the last click: click its arrow for facing N, 0 east then
/// counter-clockwise) · turn N (click the selected figure's arrow to turn it in place to N) · expectfacing &lt;unit id&gt; N
/// (some figure of the unit faces N) · expectmoved (the figure selected at the last click or turn has moved or turned this
/// activation) · expectarrows N (that many facing arrows are showing)</item>
/// <item>expectstatus &lt;text&gt; (the status panel contains it) · restart (Restart match, as the pause menu does)</item>
/// <item>On the draft screen (--open=draft), the turn draft of one per match: begindraft · draftpick &lt;card id&gt; ·
/// draftpickany (your first option) · draftpass (Done drafting, confirmed) · untildraftturn (wait for your pick or the end) ·
/// expectdraftturn you|computer|done · expecttaken &lt;card id&gt; you|computer · expectpicks you|computer N (at least N
/// picks) · draftsearch &lt;text&gt;|@computer (search the cards; @computer finds one the computer took) · expecttakenany you|computer (some card that side took; the computer's shows "Taken by" on its card) · untilmatch (wait for the match, then
/// check no card is in two armies)</item>
/// <item>print · wait N (frames) · screenshot &lt;path&gt; · quit</item>
/// </list>
/// Every command and its result is printed; checks print PASS or FAIL, and quit prints the tally.
/// </summary>
public partial class MatchScript : Node
{
    private const int FramesBetween = 3;
    private const int ApproachFrameLimit = 60 * 300;

    private string[] _lines = Array.Empty<string>();
    private int _next, _wait = FramesBetween;
    private Func<bool>? _until;
    private int _untilFrames;
    private int _passed, _failed;
    private string? _aimName;
    private Hex? _lastClickHex; // the hex the last click aimed at: a pinned destination, for face
    private int? _clicked;

    private HumanTurnController _turn = null!;
    private Hud _hud = null!;
    private BoardView _board = null!;
    private CameraRig _camera = null!;
    private Func<GameState> _state = null!;
    private Action<Command> _submit = null!;
    private Func<bool> _settled = null!;
    private OrderMarkers _markers = null!;
    private Func<PlayerId> _seat = null!;
    private PlayerId _human => _seat();

    public static void Attach(Node parent, string path, HumanTurnController turn, Hud hud, BoardView board, CameraRig camera,
        OrderMarkers markers, Func<PlayerId> human, Func<GameState> state, Action<Command> submit, Func<bool> settled)
    {
        string[] lines;
        try { lines = File.ReadAllLines(path); }
        catch (Exception e)
        {
            GD.PrintErr($"--match-script={path}: can't read it: {e.Message}");
            return;
        }
        parent.AddChild(new MatchScript
        {
            Name = "MatchScript", _lines = lines, _turn = turn, _hud = hud, _board = board, _camera = camera, _markers = markers,
            _seat = human, _state = state, _submit = submit, _settled = settled,
        });
    }

    private GameState State => _state();
    private GameController Game => (GameController)GetParent();
    private DraftPanel Draft => _hud.Start.Draft;

    public override void _Process(double delta)
    {
        if (Engine.GetProcessFrames() % 10 == 0) PressPlaybackButtons();
        if (_until is not null)
        {
            if (--_untilFrames <= 0)
            {
                Check(false, "timed out waiting");
                _until = null;
            }
            else
            {
                bool done;
                try { done = _until(); }
                catch (Exception e)
                {
                    Check(false, $"stopped waiting: {e}");
                    done = true;
                }
                if (!done) return;
                _until = null;
            }
        }
        if (--_wait > 0) return;
        if (!_settled()) return;
        _wait = FramesBetween;
        while (_next < _lines.Length)
        {
            string line = _lines[_next++].Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            GD.Print($"match> {line}");
            try { Run(line); }
            catch (Exception e) { Check(false, $"'{line}' failed: {e.Message}"); }
            return;
        }
        SetProcess(false);
        GD.Print($"match> script done: {_passed} passed, {_failed} failed");
    }

    private void Run(string line)
    {
        var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        string rest = line.Length > parts[0].Length ? line[parts[0].Length..].Trim() : "";
        switch (parts[0])
        {
            case "approach":
                _aimName = string.Join(' ', parts.Skip(2));
                string unit = parts[1];
                _untilFrames = ApproachFrameLimit;
                _until = () => ApproachStep(unit);
                return;
            case "untilfallen":
                _untilFrames = ApproachFrameLimit * 3;
                _until = UntilFallenStep;
                return;
            case "select": _turn.OnTableUnitClicked(UnitArg(rest)); break;
            case "special":
                _aimName = rest;
                var button = Buttons(_hud.Card).FirstOrDefault(b => b.Text == rest && b.IsVisibleInTree())
                             ?? throw new ArgumentException($"no '{rest}' button under the card");
                button.EmitSignal(BaseButton.SignalName.Pressed);
                break;
            case "chip": _markers.OnChipPressed(int.Parse(rest)); break;
            case "drop":
            {
                var (slot, card) = DropArgs(rest);
                if (!card.DropOrder(OrderDrag.Data(slot))) throw new InvalidOperationException($"{card.UnitId}'s card refused marker {slot}");
                break;
            }
            case "expectdrop":
            {
                var (slot, card) = DropArgs(rest[..rest.LastIndexOf(' ')]);
                bool want = rest.EndsWith(" yes");
                Check(card.CanDropOrder(OrderDrag.Data(slot)) == want, $"{card.UnitId}'s card {(want ? "takes" : "refuses")} marker {slot}");
                break;
            }
            case "pickup":
            {
                int slot = int.Parse(rest);
                var card = _hud.Table.YourCards().FirstOrDefault(c => c.MarkerSlots.Contains(slot))
                    ?? throw new InvalidOperationException($"marker {slot} isn't on any of your cards");
                card.ClickMarker(slot);
                break;
            }
            case "confirm":
            {
                var confirm = Buttons(_hud.Orders).FirstOrDefault(b => b.Text == "Confirm orders" && b.IsVisibleInTree() && !b.Disabled)
                    ?? throw new InvalidOperationException("no Confirm orders button to press");
                confirm.EmitSignal(BaseButton.SignalName.Pressed);
                break;
            }
            case "expecttable":
            {
                var args = rest.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
                string id = UnitArg(args[0]);
                string want = args.Length > 1 ? args[1] : "-";
                var card = _hud.Table.CardFor(id);
                string got = card is null ? "no card" : card.MarkerFaces.Count == 0 ? "-" : string.Join(",", card.MarkerFaces);
                Check(got == want, $"table card {id} has markers {want} (it has {got})");
                break;
            }
            case "expectfacedown":
            {
                int seat = int.Parse(rest);
                var faces = State.Units.Values.Where(u => u.Owner.Index == seat)
                    .SelectMany(u => _hud.Table.CardFor(u.Id)?.MarkerFaces ?? Array.Empty<string>()).ToList();
                Check(faces.Contains("?") && !faces.Contains(Hud.FeintMark),
                    $"seat {seat}'s cards show face-down markers and no Feint (they show {string.Join(",", faces)})");
                break;
            }
            case "end": _hud.EndButton.EmitSignal(BaseButton.SignalName.Pressed); break;
            case "hover":
            {
                var hex = Resolve(rest);
                _wait = Aim(hex, screen => Push(new InputEventMouseMotion { Position = screen, GlobalPosition = screen }));
                return;
            }
            case "click":
            {
                var hex = Resolve(rest);
                _lastClickHex = hex;
                _clicked = _turn.Selected;
                _wait = Aim(hex, screen =>
                {
                    Push(new InputEventMouseButton { Position = screen, GlobalPosition = screen, ButtonIndex = MouseButton.Left, Pressed = true });
                    Push(new InputEventMouseButton { Position = screen, GlobalPosition = screen, ButtonIndex = MouseButton.Left, Pressed = false });
                });
                return;
            }
            case "face":
            {
                // With a destination pinned by the last click: click the hex beside it in that direction (under its arrow).
                if (_lastClickHex is not Hex dest) throw new ArgumentException("face needs a pinned destination (click one first)");
                var spot = _board.FacingArrowSpot(dest, int.Parse(rest));
                _camera.Focus(spot, 7f);
                _wait = 16;
                GetTree().CreateTimer(0.05).Timeout += () =>
                {
                    var screen = _camera.Camera.UnprojectPosition(spot);
                    Push(new InputEventMouseButton { Position = screen, GlobalPosition = screen, ButtonIndex = MouseButton.Left, Pressed = true });
                    Push(new InputEventMouseButton { Position = screen, GlobalPosition = screen, ButtonIndex = MouseButton.Left, Pressed = false });
                };
                return;
            }
            case "turn":
            {
                // Click the selected figure's own arrow for that facing, as a player would.
                if (_turn.Selected is not int sel || !State.Figures.TryGetValue(sel, out var turner)) throw new ArgumentException("turn needs a selected figure");
                _clicked = sel;
                var spot = _board.FacingArrowSpot(turner.Hex, int.Parse(rest));
                _camera.Focus(spot, 7f);
                _wait = 16;
                GetTree().CreateTimer(0.05).Timeout += () =>
                {
                    var screen = _camera.Camera.UnprojectPosition(spot);
                    Push(new InputEventMouseButton { Position = screen, GlobalPosition = screen, ButtonIndex = MouseButton.Left, Pressed = true });
                    Push(new InputEventMouseButton { Position = screen, GlobalPosition = screen, ButtonIndex = MouseButton.Left, Pressed = false });
                };
                return;
            }
            case "expectarrows":
                Check(_board.FacingArrowCount == int.Parse(rest), $"{rest} facing arrows showing (saw {_board.FacingArrowCount})");
                break;
            case "expectmoved":
                Check(_clicked is int moved && State.Current?.Moved.Contains(moved) == true, "the figure last clicked or turned has moved or turned this activation");
                break;
            case "expectfacing":
            {
                int want = int.Parse(parts[2]);
                Check(State.Units.TryGetValue(parts[1], out var u) && State.LivingFigures(u).Any(f => f.Facing == want), $"{parts[1]} has a figure facing {want}");
                break;
            }
            case "esc":
                Push(new InputEventKey { Keycode = Key.Escape, PhysicalKeycode = Key.Escape, Pressed = true });
                Push(new InputEventKey { Keycode = Key.Escape, PhysicalKeycode = Key.Escape, Pressed = false });
                break;
            case "expectcolumnclear":
            {
                float right = _hud.Table.GetGlobalRect().End.X;
                float left = new Control[] { _hud.Dice, _hud.Move, _hud.Attack, _hud.Initiative }.Min(c => c.GetGlobalRect().Position.X);
                Check(right <= left, $"the card column (right edge {right:0}) stays left of the dice tray and panels (from {left:0})");
                break;
            }
            case "expectcardclear":
            {
                var rect = _hud.Card.CardRect;
                Check(_hud.Card.UnitId is not null && rect.Position.Y >= _hud.LogBottom && rect.End.Y <= _hud.Card.GetViewportRect().Size.Y,
                    $"the large card sits clear of the log and on screen (top {rect.Position.Y:0}, log bottom {_hud.LogBottom:0}, card bottom {rect.End.Y:0})");
                break;
            }
            case "expectcard":
            {
                string? want = rest == "none" ? null : UnitArg(rest);
                Check(_hud.Card.UnitId == want, $"large card shows {rest} (it shows {_hud.Card.UnitId ?? "none"})");
                break;
            }
            case "begindraft": Draft.PressTurnButton(confirm: false); break;
            case "draftpick": Draft.ClickCard(rest); break;
            case "draftpickany":
                if (Game.TurnDraft is { } pickable && pickable.Options(Game.LocalSeatIndex) is { Count: > 0 } options) Draft.ClickCard(options[0]);
                else Check(false, "no card to pick");
                break;
            case "draftpass": Draft.PressTurnButton(confirm: true); break;
            case "untildraftturn":
                _untilFrames = 60 * 60;
                _until = () => Game.TurnDraft is not { } d || d.Done || d.Turn == Game.LocalSeatIndex;
                return;
            case "expectdraftturn":
            {
                var d = Game.TurnDraft;
                string now = d is null || d.Done ? "done" : d.Turn == Game.LocalSeatIndex ? "you" : "computer";
                Check(now == rest, $"draft turn is {rest} (it's {now})");
                break;
            }
            case "expecttaken":
            {
                var who = parts[2];
                bool ok = Game.TurnDraft?.Taken.TryGetValue(parts[1], out int by) == true && (by == Game.LocalSeatIndex) == (who == "you");
                Check(ok, $"{parts[1]} taken by {who}");
                break;
            }
            case "expectpicks":
            {
                var d = Game.TurnDraft;
                int n = d is null ? 0 : d.Seats.Where(x => (x.Seat == Game.LocalSeatIndex) == (parts[1] == "you")).Sum(x => d.PicksOf(x.Seat).Length);
                Check(n >= int.Parse(parts[2]), $"{parts[1]} picked at least {parts[2]} (picked {n})");
                break;
            }
            case "expecttakenany":
            {
                // a card the other side took shows greyed with their name
                var d = Game.TurnDraft;
                var taken = d?.Taken.FirstOrDefault(kv => (kv.Value == Game.LocalSeatIndex) == (parts[1] == "you"));
                Check(taken is { Key: not null } t && Draft.ShowsTakenBy(t.Key) == (parts[1] != "you"),
                    $"a card taken by {parts[1]} shows as taken on the draft screen");
                break;
            }
            case "draftsearch":
            {
                // @computer searches for the first card the computer took
                string text = rest == "@computer" && Game.TurnDraft is { } d
                    ? d.Taken.Where(kv => kv.Value != Game.LocalSeatIndex).Select(kv => d.Cards[kv.Key].Name).FirstOrDefault() ?? "" : rest;
                Draft.SetQuery(new CardQuery { Text = text });
                break;
            }
            case "untilmatch":
                _untilFrames = 60 * 120;
                _until = () =>
                {
                    if (Game.CurrentScreen != Screen.Match || Game.LastArmies is not { } armies) return false;
                    var all = armies.Values.SelectMany(a => a.CardIds).ToList();
                    Check(all.Count > 0 && all.Count == all.Distinct().Count(),
                        $"match started; no card in two armies ({string.Join(" | ", armies.Values.Select(a => string.Join(",", a.CardIds)))})");
                    return true;
                };
                return;
            case "expectstatus":
                Check(_hud.StatusText.Contains(rest, StringComparison.OrdinalIgnoreCase), $"status has \"{rest}\" ({_hud.StatusText.ReplaceLineEndings(" ")})");
                break;
            case "restart":
                foreach (var b in _hud.Pause.FindChildren("*", nameof(Button), owned: false).OfType<Button>().Where(b => b.Text == "Restart match"))
                    b.EmitSignal(BaseButton.SignalName.Pressed);
                break;
            case "expectdice":
            {
                var kind = rest == "d20" ? DieKind.D20 : DieKind.D6;
                var (thrown, wrong) = DiceStage.Tally[kind];
                Check(thrown > 0 && wrong == 0, $"every {rest} thrown came to rest on its rolled face ({thrown} thrown, {wrong} wrong)");
                break;
            }
            case "expect": Check(Message.Contains(rest, StringComparison.OrdinalIgnoreCase), $"message has \"{rest}\""); break;
            case "expectaiming":
            {
                bool want = rest == "yes";
                Check(Lit(VisualCatalog.SpecialHighlight).Count > 0 == want, $"aiming is {rest}");
                break;
            }
            case "expectlit":
                Check(Lit(VisualCatalog.SpecialHighlight).Count == int.Parse(rest), $"{rest} hexes lit as special targets");
                break;
            case "expectused":
                Check(_clicked is int used && State.Current?.Specials.Contains(used) == true, "the clicked figure used its special this activation");
                break;
            case "expectpanel":
                Check(_hud.Move.Visible && _hud.Move.Text.Contains(rest, StringComparison.OrdinalIgnoreCase), $"move panel has \"{rest}\"");
                break;
            case "expectlitcarry":
                Check(Lit(VisualCatalog.CarryHighlight).Count == int.Parse(rest), $"{rest} hexes lit for carrying");
                break;
            case "expectat":
            {
                var at = Resolve(parts[2]);
                Check(State.Units.TryGetValue(parts[1], out var u) && State.LivingFigures(u).Any(f => f.Hex == at), $"{parts[1]} has a figure at {parts[2]}");
                break;
            }
            case "print":
                if (_turn.Selected is int shown && State.Figures.TryGetValue(shown, out var pf))
                    GD.Print($"match: selected {pf.UnitId} at {pf.Hex} facing {pf.Facing}, moved {State.Current?.Moved.Contains(shown) == true}");
                break;
            case "wait": _wait = int.Parse(parts[1]); return;
            case "screenshot":
                GetViewport().GetTexture().GetImage().SavePng(rest);
                GD.Print($"Saved screenshot to {rest}");
                break;
            case "quit":
                GD.Print($"match> {_passed} passed, {_failed} failed");
                GetTree().Quit(_failed == 0 ? 0 : 1);
                return;
            default: throw new ArgumentException("unknown command");
        }
        PrintState();
    }

    // ---------- reaching a turn where the special can be used ----------

    /// <summary>
    /// One frame of approach: true once the unit is acting with a good target for the special. Until then its orders
    /// walk it toward the enemy. A power with no target yet waits in place instead, and Rekindle, which needs a squad
    /// figure to have fallen, sends a squad of the human's forward to lose one.
    /// </summary>
    private bool ApproachStep(string unitId)
    {
        if (!_settled()) return false;
        var s = State;
        if (s.Phase == Phase.GameOver) throw new InvalidOperationException("the game ended first");
        if (!s.Units.ContainsKey(unitId) || !s.LivingFigures(s.Units[unitId]).Any()) throw new InvalidOperationException($"{unitId} is gone");
        var user = s.LivingFigures(s.Units[unitId]).First();
        if (string.IsNullOrEmpty(_aimName)) return ApproachTurn(s, unitId);
        var ability = SpecialAttacks.Of(s.CardOf(user)).First(a => a.Name == _aimName);
        string mover = unitId;
        if (ability.Id == Abilities.Raise && SpecialAttacks.RaiseFrom(s, user) is null)
            mover = s.Units.Values.Where(u => u.Owner == _human && u.Id != unitId && s.LivingFigures(u).Any()
                    && !s.Cards[u.CardId].Unique)
                .Select(u => u.Id).FirstOrDefault() ?? throw new InvalidOperationException("no squad to lose a figure");
        if (s.Phase == Phase.AssignOrders)
        {
            if (_markers.OrderTrayOpen)
            {
                _hud.Orders.Close();
                _markers.Draft = null;
                string feint = s.Units.Values.Where(u => u.Owner == _human && u.Id != mover && s.LivingFigures(u).Any())
                    .Select(u => u.Id).FirstOrDefault(mover);
                _submit(new AssignOrders(_human, Enumerable.Repeat(mover, Constants.OrdersPerRound).ToList(), feint));
            }
            return false;
        }
        if (!_turn.CanAct()) return false;
        if (s.Current!.UnitId != mover) { _submit(new EndActivation(_human)); return false; }
        if (mover == unitId)
        {
            if (BestTarget(s, user, ability) is not null) return true;
            if (SpecialAttacks.IsPower(ability)) { _submit(new EndActivation(_human)); return false; }
        }
        MarchOrEnd(s);
        return false;
    }

    /// <summary>Moves a figure of the acting unit closer to the nearest enemy, or ends the activation when none can.</summary>
    private void MarchOrEnd(GameState s)
    {
        int Nearest(Hex h) => s.Figures.Values.Where(e => s.AreEnemies(s.OwnerOf(e), _human)).Select(e => e.Hex.DistanceTo(h)).DefaultIfEmpty(0).Min();
        var move = LegalCommands.ForTurn(s).OfType<MoveFigure>()
            .Where(m => s.Figures[m.FigureId].Hex is var from && !m.UseLeap && Nearest(m.Destination) < Nearest(from))
            .OrderBy(m => Nearest(m.Destination)).ThenBy(m => m.FigureId).ThenBy(m => m.Destination.Q).ThenBy(m => m.Destination.R)
            .FirstOrDefault();
        _submit(move is not null ? move : new EndActivation(_human));
    }

    /// <summary>
    /// "untilfallen": plays whole rounds, every order on your first living unit, marching it at the enemy, until one of
    /// your units has fallen and the next order phase is open.
    /// </summary>
    private bool UntilFallenStep()
    {
        var s = State;
        if (s.Phase == Phase.GameOver) throw new InvalidOperationException("the game ended first");
        var living = s.Units.Values.Where(u => u.Owner == _human && s.LivingFigures(u).Any()).OrderBy(u => u.Id, StringComparer.Ordinal).ToList();
        if (s.Phase == Phase.AssignOrders)
        {
            if (!_markers.OrderTrayOpen) return false;
            if (living.Count < s.Units.Values.Count(u => u.Owner == _human)) return true;
            _hud.Orders.Close();
            _markers.Draft = null;
            _submit(new AssignOrders(_human, Enumerable.Repeat(living[0].Id, Constants.OrdersPerRound).ToList(), living[^1].Id));
            return false;
        }
        if (_turn.CanAct()) MarchOrEnd(s);
        return false;
    }

    /// <summary>"approach" with no special: true once the unit is acting, with its figures where they started.</summary>
    private bool ApproachTurn(GameState s, string unitId)
    {
        if (s.Phase == Phase.AssignOrders)
        {
            if (_markers.OrderTrayOpen)
            {
                _hud.Orders.Close();
                _markers.Draft = null;
                string feint = s.Units.Values.Where(u => u.Owner == _human && u.Id != unitId && s.LivingFigures(u).Any())
                    .Select(u => u.Id).FirstOrDefault(unitId);
                _submit(new AssignOrders(_human, Enumerable.Repeat(unitId, Constants.OrdersPerRound).ToList(), feint));
            }
            return false;
        }
        if (!_turn.CanAct()) return false;
        if (s.Current!.UnitId == unitId) return true;
        _submit(new EndActivation(_human));
        return false;
    }

    /// <summary>
    /// The target that catches the most enemies and no friend, or null. A power hurts nobody, so for one it is the
    /// lit hex farthest from the user (the easiest move to see).
    /// </summary>
    private Hex? BestTarget(GameState s, Figure fig, CardAbility ability)
    {
        if (SpecialAttacks.IsPower(ability))
            return SpecialAttacks.Targets(s, fig, ability).OrderByDescending(h => h.DistanceTo(fig.Hex))
                .ThenBy(h => h.Q).ThenBy(h => h.R).Select(h => (Hex?)h).FirstOrDefault();
        Hex? best = null;
        int most = 0;
        foreach (var t in SpecialAttacks.Targets(s, fig, ability))
        {
            var caught = SpecialAttacks.Victims(s, fig, ability, t);
            if (caught.Any(v => !s.AreEnemies(s.OwnerOf(v), _human))) continue;
            if (caught.Count > most) (best, most) = (t, caught.Count);
        }
        return best;
    }

    // ---------- input ----------

    private Hex Resolve(string token)
    {
        var s = State;
        if (token == "best")
        {
            var fig = s.Figures[_turn.Selected ?? throw new InvalidOperationException("nothing selected")];
            var ability = SpecialAttacks.Of(s.CardOf(fig)).First(a => a.Name == _aimName);
            return BestTarget(s, fig, ability) ?? throw new InvalidOperationException("no good target");
        }
        if (token == "farmove")
        {
            // The selected figure's legal destination farthest from where it stands.
            var mover = s.Figures[_turn.Selected ?? throw new InvalidOperationException("nothing selected")];
            return LegalCommands.ForTurn(s).OfType<MoveFigure>().Where(m => m.FigureId == mover.Id)
                .OrderByDescending(m => m.Destination.DistanceTo(mover.Hex)).ThenBy(m => m.Destination.Q).ThenBy(m => m.Destination.R)
                .Select(m => m.Destination).First();
        }
        if (token == "off")
        {
            var lit = _board.Highlights().Select(h => h.Hex).ToHashSet();
            var near = s.Figures[_turn.Selected ?? throw new InvalidOperationException("nothing selected")].Hex;
            return s.Board.Tiles.Keys.Where(h => !lit.Contains(h) && s.FigureAt(h) is null && s.Board.Tiles[h].Feature == Feature.None)
                .OrderBy(h => h.DistanceTo(near)).ThenBy(h => h.Q).ThenBy(h => h.R).First();
        }
        var p = token.Split(',');
        return Hex.FromOffsetOddR(int.Parse(p[0]), int.Parse(p[1]));
    }

    /// <summary>
    /// Centers the camera on the hex, then after the camera has moved sends input at a screen point that picks it: its top
    /// center, or failing that (a figure on a nearer hex in the way) another point on its top or up the figure standing on
    /// it. Returns the frames to wait.
    /// </summary>
    private int Aim(Hex hex, Action<Vector2> send)
    {
        _camera.Focus(_board.TopCenter(hex), 7f);
        GetTree().CreateTimer(0.05).Timeout += () =>
        {
            var top = _board.TopCenter(hex);
            var offsets = new List<Vector3> { new(0, 0.05f, 0) };
            foreach (float up in new[] { 0.05f, 0.4f, 0.8f })
                for (int i = 0; i < 6; i++)
                {
                    float a = Mathf.Pi / 3 * i;
                    offsets.Add(new Vector3(Mathf.Cos(a) * 0.35f, up, Mathf.Sin(a) * 0.35f));
                }
            var points = offsets.Select(o => _camera.Camera.UnprojectPosition(top + o)).ToList();
            var screen = points.FirstOrDefault(pt => PickedHex(pt) == hex, points[0]);
            var picked = PickedHex(screen);
            GD.Print($"match: hex {Show(hex)} is at screen {screen.X:0},{screen.Y:0}, which picks {(picked is Hex ph ? Show(ph) : "nothing")}");
            send(screen);
            GetTree().CreateTimer(0.05).Timeout += PrintState;
        };
        return 16;
    }

    private Hex? PickedHex(Vector2 screen)
    {
        var hit = _turn.Pick(screen);
        return hit is null ? null
            : FigureView.FigureOf(hit) is int id && State.Figures.TryGetValue(id, out var f) ? f.Hex : BoardView.HexOf(hit);
    }

    /// <summary>Playback waits for the player at initiative (Roll, then Begin) and before a defense roll: press those buttons.</summary>
    private void PressPlaybackButtons()
    {
        foreach (var b in Buttons(_hud.Initiative).Concat(Buttons(_hud.Dice)).Where(b => b.IsVisibleInTree() && !b.Disabled).ToList())
        {
            GD.Print($"match: pressing {b.Text}");
            b.EmitSignal(BaseButton.SignalName.Pressed);
        }
    }

    private void Push(InputEvent e) => GetViewport().PushInput(e);

    private static IEnumerable<Button> Buttons(Node root)
    {
        foreach (var child in root.GetChildren())
        {
            if (child is Button b) yield return b;
            foreach (var inner in Buttons(child)) yield return inner;
        }
    }

    // ---------- reporting ----------

    private string Message => _hud.MessageText;

    /// <summary>"slot unit" for drop and expectdrop: the slot and that unit's table card.</summary>
    private (int Slot, CardView Card) DropArgs(string args)
    {
        var parts = args.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        string id = UnitArg(parts[1]);
        return (int.Parse(parts[0]), _hud.Table.CardFor(id) ?? throw new InvalidOperationException($"no table card for {id}"));
    }

    /// <summary>
    /// A unit id, or "seat:*" for that seat's first unit (the computer drafts at random, so its ids aren't known), or
    /// "seat:fallen" for its first unit with no figure left.
    /// </summary>
    private string UnitArg(string arg)
    {
        var s = State;
        var units = s.Units.Values.OrderBy(u => u.Id, StringComparer.Ordinal);
        if (arg.EndsWith(":*") && int.TryParse(arg[..^2], out int seat))
            return units.Where(u => u.Owner.Index == seat).Select(u => u.Id).FirstOrDefault() ?? arg;
        if (arg.EndsWith(":fallen") && int.TryParse(arg[..^7], out seat))
            return units.Where(u => u.Owner.Index == seat && !s.LivingFigures(u).Any()).Select(u => u.Id).FirstOrDefault() ?? arg;
        return arg;
    }

    private List<Hex> Lit(Color color) => _board.Highlights().Where(h => h.Color == color).Select(h => h.Hex).ToList();

    private void Check(bool ok, string what)
    {
        if (ok) _passed++; else _failed++;
        GD.Print($"match: {(ok ? "PASS" : "FAIL")} {what}");
    }

    private static string Show(Hex h)
    {
        var (col, row) = h.ToOffsetOddR();
        return $"{col},{row}";
    }

    private void PrintState()
    {
        var s = State;
        var buttons = Buttons(_hud.Card).Where(b => b.IsVisibleInTree() && b.Text != "✕").Select(b => b.Text).ToList();
        string Count(Color c) => Lit(c).Count.ToString();
        GD.Print($"match: round {s.Round}, phase {s.Phase}, active {(s.Current?.UnitId ?? "-")}, can act {_turn.CanAct()}, " +
                 $"selected {(_turn.Selected?.ToString() ?? "-")}, specials [{string.Join(", ", buttons)}], " +
                 $"lit: targets {Count(VisualCatalog.SpecialHighlight)} area {Count(VisualCatalog.AttackHighlight)} " +
                 $"moves {Count(VisualCatalog.MoveHighlight)}, attack panel {_hud.Attack.IsOpen}");
        GD.Print($"match: message \"{Message}\"");
        GD.Print("match: wounds " + string.Join(", ", s.Figures.Values.OrderBy(f => f.Id)
            .Select(f => $"{f.UnitId}@{Show(f.Hex)}={f.Wounds}")));
    }
}
