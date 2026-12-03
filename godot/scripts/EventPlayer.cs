using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;
using Tactics.Game.UI;

namespace Tactics.Game;

/// <summary>
/// Plays rules events (and banner steps) back one at a time as simple animations, then raises <see cref="Drained"/>.
/// A step can wait on the player (Roll defense); <see cref="Drained"/> is raised only when the queue is empty and no step is open.
/// </summary>
public partial class EventPlayer : Node
{
    public event Action? Drained;

    public BoardView Board { get; set; } = null!;
    public Hud Hud { get; set; } = null!;
    public Func<int, FigureView?> FigureLookup { get; set; } = _ => null;
    public Func<int, string> FigureName { get; set; } = id => id.ToString();
    /// <summary>Whether a figure belongs to the human seat (its defense waits on the Roll defense button).</summary>
    public Func<int, bool> IsHumanFigure { get; set; } = _ => false;
    /// <summary>A player's display name, as the HUD words it ("You", "Player N (AI)").</summary>
    public Func<PlayerId, string> PlayerName { get; set; } = p => $"Player {p.Index + 1}";
    /// <summary>The banner text that opens a turn.</summary>
    public Func<TurnStarted, string> TurnBannerText { get; set; } = t => $"Player {t.Player.Index + 1} — Order {Hud.Numeral(t.OrderIndex)}";
    /// <summary>A human seat exists. When false (--autoplay), no step waits on the player.</summary>
    public bool Interactive { get; set; }
    /// <summary>Called for every rules event at the moment it starts playing (not when it is queued).</summary>
    public Action<GameEvent>? Observed { get; set; }
    public float Speed { get; set; } = 1f;

    private sealed record BannerStep(string Text);

    private readonly Queue<object> _queue = new();
    private int _generation;
    private Tween? _tween;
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

    /// <summary>Drops everything queued or playing. Callbacks from before the reset are ignored.</summary>
    public void Reset()
    {
        _generation++;
        _queue.Clear();
        _tween?.Kill();
        _tween = null;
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

    private void After(float seconds, Action? then = null) =>
        GetTree().CreateTimer(seconds / Speed).Timeout += Guard(then ?? Next);

    private Tween NewTween(Action finished)
    {
        _tween = CreateTween();
        _tween.Finished += Guard(() => { _tween = null; finished(); });
        return _tween;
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
            case FigureMoved m when FigureLookup(m.FigureId) is { } fig:
            {
                var tween = NewTween(Next);
                foreach (var h in m.Path) tween.TweenProperty(fig, "position", Board.TopCenter(h), Pacing.MoveStep / Speed);
                return;
            }
            case FigurePulled p when FigureLookup(p.FigureId) is { } fig:
            {
                Hud.Log($"{FigureName(p.FigureId)} is dragged down.");
                NewTween(Next).TweenProperty(fig, "position", Board.TopCenter(p.To), 0.3f / Speed);
                return;
            }
            case AttackResolved a:
            {
                string title = $"{FigureName(a.AttackerId)} attacks {FigureName(a.TargetId)}";
                Hud.Dice.Speed = Speed;
                Hud.Dice.Play(title, a.AttackFaces, a.DefenseFaces, a.Wounds,
                    waitForDefenseClick: Interactive && IsHumanFigure(a.TargetId),
                    done: Guard(() =>
                    {
                        Hud.Log($"{title}: {a.Wounds} wound(s).");
                        Next();
                    }));
                return;
            }
            case DisengageStruck d:
                Hud.Dice.Speed = Speed;
                Hud.Dice.Play($"{FigureName(d.StrikerId)} strikes {FigureName(d.MoverId)} as it disengages", d.Faces, null, d.Wounds,
                    waitForDefenseClick: false,
                    done: Guard(() =>
                    {
                        Hud.Log($"Disengage strike by {FigureName(d.StrikerId)}: {d.Wounds} wound(s).");
                        Next();
                    }));
                return;
            case FigureWounded w:
                FigureLookup(w.FigureId)?.Flash(new Color(1, 0.2f, 0.2f));
                After(0.2f);
                return;
            case FigureDestroyed x when FigureLookup(x.FigureId) is { } fig:
            {
                Hud.Log($"[color=#ff7060]{FigureName(x.FigureId)} is destroyed.[/color]");
                NewTween(() => { fig.Visible = false; Next(); })
                    .TweenProperty(fig, "scale", new Vector3(0.01f, 0.01f, 0.01f), 0.3f / Speed);
                return;
            }
            case InitiativeRolled i:
                Hud.Log("Initiative: " + string.Join(", ", i.TurnOrder.ConvertAll(p => $"P{p.Index + 1} ({i.Rolls[p]})")));
                if (!Interactive) break;
                Hud.Initiative.Speed = Speed;
                Hud.Initiative.Open(
                    i.Rolls.Keys.OrderBy(p => p.Index)
                        .Select(p => (PlayerName(p), VisualCatalog.PlayerColor(p.Index), i.Rolls[p]))
                        .ToList(),
                    i.TurnOrder.ConvertAll(PlayerName),
                    done: Guard(Next));
                return;
            case TurnStarted t:
                Hud.Log($"P{t.Player.Index + 1} reveals Order {Hud.Numeral(t.OrderIndex)}.");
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
