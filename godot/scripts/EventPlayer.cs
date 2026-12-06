using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;
using Tactics.Game.UI;

namespace Tactics.Game;

/// <summary>
/// Plays rules events (and banner steps) back one at a time as animations, then raises <see cref="Drained"/>.
/// A step can wait on the player (Roll defense); <see cref="Drained"/> is raised only when the queue is empty and no step is open.
/// Figures hop along their path, melee attackers lunge and ranged ones shoot, the dice tray rolls, the hit figure shows
/// "-N" or "Blocked", and destroyed figures topple and sink, each with its sound (<see cref="SoundBank"/>). Every wait and tween is guarded by the generation counter,
/// so <see cref="Reset"/> stops all of it.
/// </summary>
public partial class EventPlayer : Node
{
    public event Action? Drained;

    public BoardView Board { get; set; } = null!;
    /// <summary>The rules board now, to rebuild a hex whose tile changed (a coffer opened).</summary>
    public Func<Board> RulesBoard { get; set; } = () => null!;
    /// <summary>Makes a fresh view for a figure raised from the fallen (the old one was toppled and hidden).</summary>
    public Func<FigureRaised, FigureView?> Respawn { get; set; } = _ => null;
    public Hud Hud { get; set; } = null!;
    public Func<int, FigureView?> FigureLookup { get; set; } = _ => null;
    /// <summary>Every figure on the board, for <see cref="Reset"/> to snap back.</summary>
    public Func<IEnumerable<FigureView>> AllFigures { get; set; } = Array.Empty<FigureView>;
    /// <summary>Where a figure stands in the game state (the top of its hex), or null once it is destroyed.</summary>
    public Func<int, Vector3?> FigureTop { get; set; } = _ => null;
    /// <summary>A figure as the settled rules have it, or null if it's gone (a large figure's view snaps onto both its hexes).</summary>
    public Func<int, Figure?> RulesFigure { get; set; } = _ => null;
    /// <summary>Where shots and floating text go (the figures' parent).</summary>
    public Node3D Effects { get; set; } = null!;
    public Func<int, string> FigureName { get; set; } = id => id.ToString();
    /// <summary>Whether a figure belongs to the human seat (its defense waits on the Roll defense button).</summary>
    public Func<int, bool> IsHumanFigure { get; set; } = _ => false;
    /// <summary>Whether a figure flies: its moves rise over the board instead of hopping hex to hex.</summary>
    public Func<int, bool> IsFlyer { get; set; } = _ => false;
    /// <summary>A player's display name, as the HUD words it ("You", "Player N (AI)").</summary>
    public Func<PlayerId, string> PlayerName { get; set; } = p => $"Player {p.Index + 1}";
    /// <summary>The banner text that opens a turn.</summary>
    public Func<TurnStarted, string> TurnBannerText { get; set; } = t => $"Player {t.Player.Index + 1} — Order {Hud.Numeral(t.OrderIndex)}";
    /// <summary>A human seat exists. When false (--autoplay), no step waits on the player.</summary>
    public bool Interactive { get; set; }
    /// <summary>Called for every rules event at the moment it starts playing (not when it is queued).</summary>
    public Action<GameEvent>? Observed { get; set; }

    private sealed record BannerStep(string Text);

    private readonly Queue<object> _queue = new();
    private int _generation;
    /// <summary>Playback tweens still running (made by <see cref="NewTween"/>).</summary>
    private readonly List<Tween> _tweens = new();
    /// <summary>Shots and floating text still on the board.</summary>
    private readonly List<Node> _effects = new();

    /// <summary>How far a melee lunge reaches toward its target, at most, in world units (inside the attacker's own hex).</summary>
    private const float LungeReach = 0.4f;
    /// <summary>How far a destroyed figure sinks once it has toppled: enough to put it below its hex's top.</summary>
    private const float SinkDepth = 0.7f;
    private const float ToppleDegrees = 80f;
    /// <summary>The last figure struck, and where its attacker stood: a destroyed figure falls away from that point.</summary>
    private (int FigureId, Vector3 From)? _lastHit;
    private static SphereMesh? _shotMesh;
    private static StandardMaterial3D? _shotMaterial;
    public bool Busy { get; private set; }

    public void Enqueue(IEnumerable<GameEvent> events)
    {
        foreach (var e in events) _queue.Enqueue(e);
        if (!Busy) Next();
    }

    /// <summary>Queues a banner, shown for <see cref="Pacing.Banner"/> in turn with the events.</summary>
    public void EnqueueBanner(string text)
    {
        _queue.Enqueue(new BannerStep(text));
        if (!Busy) Next();
    }

    /// <summary>
    /// Drops everything queued or playing. Callbacks from before the reset are ignored, running tweens are killed, shots
    /// and floating text are removed, and every figure is snapped to where the game state has it (or hidden and made
    /// unpickable if it is destroyed), so none is left mid-hop, mid-lunge or half-toppled.
    /// </summary>
    public void Reset()
    {
        _generation++;
        _queue.Clear();
        foreach (var tween in _tweens) tween.Kill();
        _tweens.Clear();
        foreach (var node in _effects)
            if (IsInstanceValid(node)) node.QueueFree();
        _effects.Clear();
        _lastHit = null;
        foreach (var fig in AllFigures())
        {
            if (!IsInstanceValid(fig)) continue;
            if (FigureTop(fig.FigureId) is { } top)
            {
                fig.Position = top;
                fig.Upright();
                if (RulesFigure(fig.FigureId) is { Tail: { } tail } large)
                {
                    fig.Head = large.Hex;
                    fig.Tail = tail;
                    fig.Align(Board.TopCenter(large.Hex), Board.TopCenter(tail));
                }
                else if (RulesFigure(fig.FigureId) is { } small) fig.SetFacing(BoardView.DirectionVector(small.Facing));
            }
            else
            {
                fig.BeginDestroyed();
                fig.Visible = false;
            }
        }
        Hud.Dice.Abort();
        Hud.Initiative.Abort();
        Hud.HideBanner();
        Busy = false;
    }

    private void Next()
    {
        if (_queue.Count == 0)
        {
            Busy = false;
            Drained?.Invoke();
            return;
        }
        Busy = true;
        var step = _queue.Dequeue();
        if (step is BannerStep b) ShowBanner(b.Text);
        else Play((GameEvent)step);
    }

    /// <summary>Wraps a continuation so it does nothing if <see cref="Reset"/> ran since it was made.</summary>
    private Action Guard(Action then)
    {
        int gen = _generation;
        return () => { if (gen == _generation) then(); };
    }

    // Waits and tweens stop while the game is paused, so playback picks up where it left off.
    private void After(float seconds, Action? then = null) =>
        GetTree().CreateTimer(seconds, processAlways: false).Timeout += Guard(then ?? Next);

    /// <summary>A tween that stops while the game is paused, is killed by <see cref="Reset"/>, and then runs <paramref name="finished"/>.</summary>
    private Tween NewTween(Action finished)
    {
        var tween = CreateTween().SetPauseMode(Tween.TweenPauseMode.Stop);
        _tweens.Add(tween);
        tween.Finished += Guard(() => { _tweens.Remove(tween); finished(); });
        return tween;
    }

    private void TrackEffect(Node node)
    {
        _effects.RemoveAll(n => !IsInstanceValid(n));
        _effects.Add(node);
    }

    private void ShowBanner(string text)
    {
        Hud.ShowBanner(text);
        After(Pacing.Banner, () => { Hud.HideBanner(); Next(); });
    }

    private void Play(GameEvent e)
    {
        Observed?.Invoke(e);
        switch (e)
        {
            case FigureMoved m when FigureLookup(m.FigureId) is { } fig && m.Path.Count > 0:
            {
                fig.Animate(FigureAnim.Walk);
                var tween = NewTween(() => { fig.Animate(FigureAnim.Idle); Next(); });
                var from = fig.Position;
                if (IsFlyer(m.FigureId))
                {
                    // Rise above everything on the way, glide hex to hex, then settle onto the last hex.
                    float cruise = m.Path.Select(h => Board.TopCenter(h).Y).Append(from.Y).Max() + Pacing.FlightClearance;
                    var up = new Vector3(from.X, cruise, from.Z);
                    tween.TweenProperty(fig, "position", up, Pacing.HopPerHex);
                    foreach (var h in m.Path)
                    {
                        var top = Board.TopCenter(h);
                        var b = new Vector3(top.X, cruise, top.Z);
                        tween.TweenCallback(Callable.From(() => fig.FaceToward(b, leanToCamera: false)));
                        tween.TweenProperty(fig, "position", b, Pacing.HopPerHex);
                    }
                    tween.TweenProperty(fig, "position", Board.TopCenter(m.Path[^1]), Pacing.HopPerHex);
                    tween.TweenCallback(Callable.From(() => SoundBank.Play(Sfx.Step)));
                    return;
                }
                if (fig.IsLarge)
                {
                    // A large figure slides like a snake: each hop takes its head to the next hex and its tail onto the
                    // hex the head left, so it turns as it goes.
                    foreach (var h in m.Path)
                    {
                        var tail = fig.Head;
                        var a = from;
                        var b = Board.FigureSpot(h, tail);
                        var headTop = Board.TopCenter(h);
                        var tailTop = Board.TopCenter(tail);
                        float arc = Pacing.HopHeight * 0.5f + Mathf.Abs(b.Y - a.Y);
                        tween.TweenCallback(Callable.From(() => fig.Align(headTop, tailTop)));
                        tween.TweenMethod(Callable.From<float>(t => fig.Position = Arc(a, b, arc, t)), 0f, 1f, Pacing.HopPerHex * Pacing.LargeHopFactor);
                        tween.TweenCallback(Callable.From(() => SoundBank.Play(Sfx.Step)));
                        fig.Head = h;
                        fig.Tail = tail;
                        from = b;
                    }
                    return;
                }
                // One hop per hex, turning to face each hop.
                foreach (var h in m.Path)
                {
                    var a = from;
                    var b = Board.TopCenter(h);
                    float arc = Pacing.HopHeight + Mathf.Abs(b.Y - a.Y);
                    tween.TweenCallback(Callable.From(() => fig.FaceToward(b, leanToCamera: false)));
                    tween.TweenMethod(Callable.From<float>(t => fig.Position = Arc(a, b, arc, t)), 0f, 1f, Pacing.HopPerHex);
                    tween.TweenCallback(Callable.From(() => SoundBank.Play(Sfx.Step))); // as it lands
                    from = b;
                }
                return;
            }
            case FigureTurned ft when FigureLookup(ft.FigureId) is { } turner:
            {
                if (ft.Tail is { } newTail)
                {
                    // A large figure pivots on its head: its tail swings round behind its facing.
                    if (turner.Tail == newTail) break;
                    var a = turner.Position;
                    var b = Board.FigureSpot(turner.Head, newTail);
                    var headTop = Board.TopCenter(turner.Head);
                    var oldTail = Board.TopCenter(turner.Tail ?? newTail);
                    var tailTop = Board.TopCenter(newTail);
                    turner.Tail = newTail;
                    var pivot = NewTween(Next);
                    pivot.TweenMethod(Callable.From<float>(t =>
                    {
                        turner.Align(headTop, oldTail.Lerp(tailTop, t));
                        turner.Position = a.Lerp(b, t);
                    }), 0f, 1f, Pacing.Turn * 1.5f);
                    return;
                }
                float from = turner.Model?.Rotation.Y ?? turner.FacingYaw, to = Mathf.Atan2(BoardView.DirectionVector(ft.Facing).X, BoardView.DirectionVector(ft.Facing).Z);
                if (Mathf.Abs(Mathf.AngleDifference(from, to)) < 0.01f) { turner.SetFacingYaw(to); break; }
                var turn = NewTween(Next);
                turn.TweenMethod(Callable.From<float>(t => turner.SetFacingYaw(Mathf.LerpAngle(from, to, t))), 0f, 1f, Pacing.Turn);
                return;
            }
            case ShrineClaimed c:
                Hud.Log($"[color=#{VisualCatalog.ShrineColor(c.Shrine).ToHtml(false)}]{FigureName(c.FigureId)} holds the {VisualCatalog.ShrineName(c.Shrine)}.[/color]");
                break;
            case CofferOpened co:
            {
                string what = VisualCatalog.CofferFaceName(co.Face);
                var color = co.Face switch
                {
                    CofferFace.Ember or CofferFace.Iron or CofferFace.Wind => VisualCatalog.ShrineColor(Coffers.ShrineOf(co.Face)),
                    CofferFace.Salve => VisualCatalog.MendColor,
                    CofferFace.Snare => VisualCatalog.SnareColor,
                    _ => VisualCatalog.CofferGlow,
                };
                Hud.Log($"[color=#{Ui.Hex(color)}]{Capitalize(FigureName(co.FigureId))} breaks open a sealed coffer: {what}.[/color]");
                SoundBank.Play(Sfx.Block);
                Board.Refresh(RulesBoard(), new[] { co.At });
                if (FigureLookup(co.FigureId) is { } opener)
                {
                    opener.Flash(color);
                    TrackEffect(FloatingText.Spawn(Effects, TextAbove(opener), Capitalize(what), color));
                }
                After(Pacing.Coffer);
                return;
            }
            case FiguresSwapped sw:
            {
                Hud.Log($"[color=#{Ui.Hex(VisualCatalog.PowerColor)}]{Capitalize(FigureName(sw.FigureId))} and {FigureName(sw.OtherId)} trade places.[/color]");
                var a = FigureLookup(sw.FigureId);
                var b = FigureLookup(sw.OtherId);
                if (a is null || b is null) break;
                a.Flash(VisualCatalog.PowerColor);
                b.Flash(VisualCatalog.PowerColor);
                var tween = NewTween(Next).SetParallel(true);
                tween.TweenProperty(a, "position", Board.TopCenter(sw.To), Pacing.Swap).SetTrans(Tween.TransitionType.Sine);
                tween.TweenProperty(b, "position", Board.TopCenter(sw.From), Pacing.Swap).SetTrans(Tween.TransitionType.Sine);
                return;
            }
            case FigureBlinked bl when FigureLookup(bl.FigureId) is { } blinker:
            {
                Hud.Log($"[color=#{Ui.Hex(VisualCatalog.PowerColor)}]{Capitalize(FigureName(bl.FigureId))} slips the chain and steps out elsewhere.[/color]");
                blinker.Flash(VisualCatalog.PowerColor);
                var full = blinker.Scale;
                var tween = NewTween(Next);
                tween.TweenProperty(blinker, "scale", full * 0.05f, Pacing.Blink).SetTrans(Tween.TransitionType.Quad).SetEase(Tween.EaseType.In);
                tween.TweenCallback(Callable.From(() => blinker.Position = Board.TopCenter(bl.To)));
                tween.TweenProperty(blinker, "scale", full, Pacing.Blink).SetTrans(Tween.TransitionType.Quad).SetEase(Tween.EaseType.Out);
                return;
            }
            case FigureCarried fc when FigureLookup(fc.FigureId) is { } rider:
            {
                Hud.Log($"{Capitalize(FigureName(fc.CarrierId))} carries {FigureName(fc.FigureId)} along.");
                var up = Vector3.Up * Pacing.CarryLift;
                var tween = NewTween(Next);
                tween.TweenProperty(rider, "position", Board.TopCenter(fc.From) + up, Pacing.Carry).SetTrans(Tween.TransitionType.Sine);
                tween.TweenProperty(rider, "position", Board.TopCenter(fc.To) + up, Pacing.Carry).SetTrans(Tween.TransitionType.Sine);
                tween.TweenProperty(rider, "position", Board.TopCenter(fc.To), Pacing.Carry).SetTrans(Tween.TransitionType.Sine);
                if (FigureLookup(fc.CarrierId) is { } carrier)
                    tween.TweenCallback(Callable.From(() => rider.SetFacingYaw(carrier.FacingYaw)));
                return;
            }
            case FigureRaised fr:
            {
                Hud.Log($"[color=#{Ui.Hex(VisualCatalog.MendColor)}]{Capitalize(FigureName(fr.RaiserId))} calls a fallen figure back: {FigureName(fr.FigureId)} stands again.[/color]");
                SoundBank.Play(Sfx.Block);
                if (Respawn(fr) is { } risen)
                {
                    risen.Flash(VisualCatalog.MendColor);
                    TrackEffect(FloatingText.Spawn(Effects, TextAbove(risen), "Risen", VisualCatalog.MendColor));
                }
                After(Pacing.Raise);
                return;
            }
            case FigureHealed fh:
            {
                Hud.Log($"[color=#{Ui.Hex(VisualCatalog.MendColor)}]{Capitalize(FigureName(fh.FigureId))} heals {fh.Healed} wound(s).[/color]");
                if (FigureLookup(fh.FigureId) is { } healed)
                    TrackEffect(FloatingText.Spawn(Effects, TextAbove(healed), $"+{fh.Healed}", VisualCatalog.MendColor));
                After(Pacing.WoundFlash);
                return;
            }
            case FigurePulled p when FigureLookup(p.FigureId) is { } fig:
            {
                Hud.Log($"{FigureName(p.FigureId)} is dragged down.");
                NewTween(Next).TweenProperty(fig, "position", Board.TopCenter(p.To), Pacing.Pull);
                return;
            }
            case AttackResolved a:
            {
                string title = $"{FigureName(a.AttackerId)} attacks {FigureName(a.TargetId)}";
                var target = FigureLookup(a.TargetId);
                // No defense dice at all (a 1-defense card on ice) is shown as no defense roll, with nothing to click.
                var defense = a.DefenseFaces.Count > 0 ? a.DefenseFaces : null;
                Strike(FigureLookup(a.AttackerId), target, alwaysMelee: false, () =>
                    Hud.Dice.Play(title, a.AttackFaces, defense, a.Wounds,
                        waitForDefenseClick: defense is not null && Interactive && IsHumanFigure(a.TargetId),
                        done: Guard(() =>
                        {
                            Hud.Log($"{title}: {a.Wounds} wound(s).");
                            ShowHit(target, a.Wounds);
                        })));
                return;
            }
            case SpecialAttackResolved sa:
                PlaySpecialAttack(sa);
                return;
            case OmenRolled o:
            {
                string verdict = o.Success ? "it holds" : "it fails";
                Hud.Log($"[color=#{Ui.Hex(VisualCatalog.OmenColor)}]{Capitalize(FigureName(o.FigureId))}'s {o.AbilityName}: the omen die shows {o.Roll} " +
                        $"(needs {o.Needed}), {verdict}.[/color]");
                if (FigureLookup(o.FigureId) is { } seer)
                {
                    seer.Flash(VisualCatalog.OmenColor);
                    TrackEffect(FloatingText.Spawn(Effects, TextAbove(seer), $"Omen {o.Roll}", o.Success ? VisualCatalog.OmenColor : VisualCatalog.BlockedColor));
                }
                Hud.Dice.PlayOmen($"{Capitalize(FigureName(o.FigureId))}: {o.AbilityName}", o.Roll, o.Needed, o.Success, done: Guard(Next));
                return;
            }
            case DisengageStruck d:
            {
                var mover = FigureLookup(d.MoverId);
                Strike(FigureLookup(d.StrikerId), mover, alwaysMelee: true, () =>
                    Hud.Dice.Play($"{FigureName(d.StrikerId)} strikes {FigureName(d.MoverId)} as it disengages", d.Faces, null, d.Wounds,
                        waitForDefenseClick: false,
                        done: Guard(() =>
                        {
                            Hud.Log($"Disengage strike by {FigureName(d.StrikerId)}: {d.Wounds} wound(s).");
                            ShowHit(mover, d.Wounds);
                        })));
                return;
            }
            case SpiteStruck sp:
            {
                var struck = FigureLookup(sp.AttackerId);
                Strike(FigureLookup(sp.DefenderId), struck, alwaysMelee: true, Guard(() =>
                {
                    Hud.Log($"{FigureName(sp.DefenderId)} strikes back in spite: {sp.Wounds} wound(s) to {FigureName(sp.AttackerId)}.");
                    ShowHit(struck, sp.Wounds);
                }));
                return;
            }
            case TerrainWounded t:
                ShowBurn(t);
                return;
            case FigureFell fall:
            {
                var faller = FigureLookup(fall.FigureId);
                Hud.Dice.Play($"{FigureName(fall.FigureId)} falls {fall.Levels} levels", fall.Faces, null, fall.Wounds,
                    waitForDefenseClick: false,
                    done: Guard(() =>
                    {
                        Hud.Log($"{FigureName(fall.FigureId)} lands hard after a {fall.Levels}-level drop: {fall.Wounds} wound(s).");
                        ShowHit(faller, fall.Wounds);
                    }));
                return;
            }
            case FigureWounded w:
                ShowWound(w);
                return;
            case FigureMended m:
            {
                Hud.Log($"[color=#{Ui.Hex(VisualCatalog.MendColor)}]{Capitalize(FigureName(m.HealerId))} mends {FigureName(m.FigureId)}: {m.Healed} wound(s) healed.[/color]");
                SoundBank.Play(Sfx.Block);
                if (FigureLookup(m.FigureId) is { } mended)
                {
                    mended.Flash(VisualCatalog.MendColor);
                    TrackEffect(FloatingText.Spawn(Effects, TextAbove(mended), $"+{m.Healed}", VisualCatalog.MendColor));
                }
                After(Pacing.WoundFlash);
                return;
            }
            case FigureDestroyed x when FigureLookup(x.FigureId) is { } fig:
            {
                Hud.Log($"[color=#ff7060]{FigureName(x.FigureId)} is destroyed.[/color]");
                Topple(fig);
                return;
            }
            case InitiativeRolled i:
                Hud.Log("Initiative: " + string.Join(", ", i.TurnOrder.ConvertAll(p => $"P{p.Index + 1} ({i.Rolls[p]})")));
                if (!Interactive) break;
                Hud.Initiative.Open(
                    i.Rolls.Keys.OrderBy(p => p.Index)
                        .Select(p => (PlayerName(p), VisualCatalog.PlayerColor(p.Index), i.Rolls[p]))
                        .ToList(),
                    i.TurnOrder.ConvertAll(PlayerName),
                    done: Guard(Next));
                return;
            case TurnStarted t:
                Hud.Log($"P{t.Player.Index + 1} reveals Order {Hud.Numeral(t.OrderIndex)}.");
                SoundBank.Play(Sfx.TurnStart);
                ShowBanner(TurnBannerText(t));
                return;
            case TurnSkipped t:
                Hud.Log($"P{t.Player.Index + 1}'s Order {Hud.Numeral(t.OrderIndex)} is skipped.");
                break;
            case PlayerEliminated pe:
                Hud.Log($"[b]Player {pe.Player.Index + 1} is eliminated.[/b]");
                break;
            case RoundEnded r:
                Hud.Log($"[b]Round {r.Round} ends.[/b]");
                break;
        }
        Next();
    }

    /// <summary>A point on a hop or shot from <paramref name="a"/> to <paramref name="b"/>, <paramref name="height"/> above the straight line at its middle.</summary>
    private static Vector3 Arc(Vector3 a, Vector3 b, float height, float t) =>
        a.Lerp(b, t) + Vector3.Up * (height * 4f * t * (1f - t));

    /// <summary>
    /// The attacker turns to face the target, then lunges at it (next to it, or <paramref name="alwaysMelee"/>) or shoots
    /// at it (farther away), then <paramref name="then"/> runs. Distance is between the hexes the two figures stand on now.
    /// </summary>
    private void Strike(FigureView? attacker, FigureView? target, bool alwaysMelee, Action then)
    {
        if (attacker is null || target is null || attacker == target) { then(); return; }
        _lastHit = (target.FigureId, attacker.Position);
        attacker.FaceToward(target.Position, leanToCamera: false);
        int distance = BoardView.HexAt(attacker.Position).DistanceTo(BoardView.HexAt(target.Position));
        void Done() { if (IsInstanceValid(attacker)) attacker.RestoreFacing(); then(); }
        if (alwaysMelee || distance <= 1) Lunge(attacker, target, Done);
        else Shoot(attacker, target, distance, Done);
    }

    private void Lunge(FigureView attacker, FigureView target, Action then)
    {
        var home = attacker.Position;
        var toward = target.Position - home;
        toward.Y = 0; // the base stays at its own height
        float reach = Mathf.Min(LungeReach, toward.Length() * 0.4f);
        var tip = toward.LengthSquared() > 0.0001f ? home + toward.Normalized() * reach : home;
        var tween = NewTween(then);
        tween.TweenProperty(attacker, "position", tip, Pacing.Lunge).SetTrans(Tween.TransitionType.Back).SetEase(Tween.EaseType.Out);
        tween.TweenProperty(attacker, "position", home, Pacing.Lunge).SetTrans(Tween.TransitionType.Quad).SetEase(Tween.EaseType.InOut);
    }

    /// <summary>A small bright orange shot arcs from the attacker's chest to the target's.</summary>
    private void Shoot(FigureView attacker, FigureView target, int distance, Action then)
    {
        _shotMesh ??= new SphereMesh { Radius = 0.14f, Height = 0.28f, RadialSegments = 12, Rings = 6 };
        _shotMaterial ??= new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.ShotColor,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, // full-bright whatever the light
        };
        var shot = new MeshInstance3D
        {
            Name = "Shot",
            Mesh = _shotMesh,
            MaterialOverride = _shotMaterial,
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
        };
        var start = attacker.Position + Vector3.Up * (attacker.Height * 0.7f);
        var end = target.Position + Vector3.Up * (target.Height * 0.55f);
        shot.Position = start;
        Effects.AddChild(shot);
        TrackEffect(shot);
        float arc = 0.3f + 0.15f * distance;
        var tween = NewTween(() => { shot.QueueFree(); then(); });
        tween.TweenMethod(Callable.From<float>(t => shot.Position = Arc(start, end, arc, t)), 0f, 1f, Pacing.Projectile);
    }

    /// <summary>
    /// After the dice. A miss shows "Blocked" over the target, then waits a moment; a hit goes straight on to the
    /// <see cref="FigureWounded"/> that always follows it, which shows the wounds actually dealt (see <see cref="ShowWound"/>).
    /// So every attack or strike floats exactly one text.
    /// </summary>
    private void ShowHit(FigureView? target, int wounds)
    {
        if (wounds > 0) { Next(); return; }
        SoundBank.Play(Sfx.Block);
        if (target is not null) TrackEffect(FloatingText.Spawn(Effects, TextAbove(target), "Blocked", VisualCatalog.BlockedColor));
        After(Pacing.WoundFlash);
    }

    /// <summary>The wounded figure flashes red and "-N" (the wounds dealt, capped at its remaining life) rises from it.</summary>
    private void ShowWound(FigureWounded w)
    {
        SoundBank.Play(Sfx.Hit);
        if (FigureLookup(w.FigureId) is { } fig)
        {
            fig.Flash(VisualCatalog.WoundColor);
            fig.Animate(FigureAnim.Hit);
            TrackEffect(FloatingText.Spawn(Effects, TextAbove(fig), $"-{w.Wounds}", VisualCatalog.WoundColor));
        }
        After(Pacing.WoundFlash);
    }

    /// <summary>
    /// A figure on lava flashes orange with a short hiss before the <see cref="FigureWounded"/> that always follows shows
    /// the wound. Only lava wounds by terrain today.
    /// </summary>
    private void ShowBurn(TerrainWounded t)
    {
        Hud.Log($"[color=#ff9a40]{Capitalize(FigureName(t.FigureId))} is burned by lava.[/color]");
        SoundBank.Play(Sfx.Hit);
        FigureLookup(t.FigureId)?.Flash(VisualCatalog.BurnColor);
        After(Pacing.Burn);
    }

    /// <summary>
    /// An area attack: the hit hexes light up, the attacker strikes toward the aimed hex, then the dice tray shows the one
    /// attack roll against each figure hit in turn (a human's figure waits for its defense click). The wounds follow as
    /// their own events.
    /// </summary>
    private void PlaySpecialAttack(SpecialAttackResolved sa)
    {
        Board.Highlight(sa.Area, VisualCatalog.AttackHighlight);
        Hud.Log($"{Capitalize(FigureName(sa.AttackerId))} uses {sa.AbilityName}: {sa.Hits.Count} figure(s) caught.");
        var attacker = FigureLookup(sa.AttackerId);
        attacker?.FaceToward(Board.TopCenter(sa.Target), leanToCamera: false);
        int i = 0;
        void NextHit()
        {
            if (i >= sa.Hits.Count)
            {
                Board.ClearHighlights();
                if (attacker is not null && IsInstanceValid(attacker)) attacker.RestoreFacing();
                After(Pacing.WoundFlash);
                return;
            }
            var hit = sa.Hits[i++];
            var target = FigureLookup(hit.TargetId);
            string title = $"{sa.AbilityName} hits {FigureName(hit.TargetId)}";
            var defense = hit.DefenseFaces.Count > 0 ? hit.DefenseFaces : null;
            Hud.Dice.Play(title, sa.AttackFaces, defense, hit.Wounds,
                waitForDefenseClick: defense is not null && Interactive && IsHumanFigure(hit.TargetId),
                done: Guard(() =>
                {
                    Hud.Log($"{title}: {hit.Wounds} wound(s).");
                    if (hit.Wounds == 0 && target is not null)
                        TrackEffect(FloatingText.Spawn(Effects, TextAbove(target), "Blocked", VisualCatalog.BlockedColor));
                    NextHit();
                }));
        }
        if (sa.Hits.Count == 0)
        {
            Hud.Dice.Play($"{FigureName(sa.AttackerId)}: {sa.AbilityName}", sa.AttackFaces, null, 0, waitForDefenseClick: false,
                done: Guard(() => { Board.ClearHighlights(); After(Pacing.WoundFlash); }));
            return;
        }
        NextHit();
    }

    private static string Capitalize(string s) => s.Length == 0 ? s : char.ToUpperInvariant(s[0]) + s[1..];

    private static Vector3 TextAbove(FigureView fig) => fig.Position + Vector3.Up * (fig.Height + 0.45f);

    /// <summary>A destroyed figure stops being pickable, topples about 80 degrees, sinks below its hex's top and is hidden.</summary>
    private void Topple(FigureView fig)
    {
        fig.BeginDestroyed();
        SoundBank.Play(Sfx.Destroy);
        // Turn to the one who struck it, so it falls backward, away from them.
        if (_lastHit is { } hit && hit.FigureId == fig.FigureId) fig.FaceToward(hit.From, leanToCamera: false);
        var tween = NewTween(() => { fig.Visible = false; Next(); });
        if (fig.Animated)
        {
            // The model falls by its own death animation, then sinks.
            fig.Animate(FigureAnim.Death);
            tween.TweenInterval(fig.DeathSeconds);
        }
        else if (fig.Model is { } model)
            tween.TweenProperty(model, "rotation:x", -Mathf.DegToRad(ToppleDegrees), Pacing.Topple)
                .SetTrans(Tween.TransitionType.Quad).SetEase(Tween.EaseType.In);
        tween.TweenProperty(fig, "position:y", fig.Position.Y - SinkDepth, Pacing.Topple)
            .SetTrans(Tween.TransitionType.Quad).SetEase(Tween.EaseType.In);
    }
}

internal static class ListExtensions
{
    public static List<TOut> ConvertAll<TIn, TOut>(this IReadOnlyList<TIn> list, Func<TIn, TOut> f)
    {
        var r = new List<TOut>(list.Count);
        foreach (var x in list) r.Add(f(x));
        return r;
    }
}
