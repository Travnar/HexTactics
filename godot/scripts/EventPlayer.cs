using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;
using Tactics.Game.UI;

namespace Tactics.Game;

/// <summary>Plays rules events back one at a time as simple animations, then raises <see cref="Drained"/>.</summary>
public partial class EventPlayer : Node
{
    public event Action? Drained;

    public BoardView Board { get; set; } = null!;
    public Hud Hud { get; set; } = null!;
    public Func<int, FigureView?> FigureLookup { get; set; } = _ => null;
    public Func<int, string> FigureName { get; set; } = id => id.ToString();
    public float Speed { get; set; } = 1f;

    private readonly Queue<GameEvent> _queue = new();
    public bool Busy { get; private set; }

    public void Enqueue(IEnumerable<GameEvent> events)
    {
        foreach (var e in events) _queue.Enqueue(e);
        if (!Busy) Next();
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
        Play(_queue.Dequeue());
    }

    private void After(float seconds) => GetTree().CreateTimer(seconds / Speed).Timeout += Next;

    private void Play(GameEvent e)
    {
        switch (e)
        {
            case FigureMoved m when FigureLookup(m.FigureId) is { } fig:
            {
                var tween = CreateTween();
                foreach (var h in m.Path) tween.TweenProperty(fig, "position", Board.TopCenter(h), 0.15f / Speed);
                tween.Finished += Next;
                return;
            }
            case FigurePulled p when FigureLookup(p.FigureId) is { } fig:
            {
                Hud.Log($"{FigureName(p.FigureId)} is dragged down.");
                var tween = CreateTween();
                tween.TweenProperty(fig, "position", Board.TopCenter(p.To), 0.3f / Speed);
                tween.Finished += Next;
                return;
            }
            case AttackResolved a:
                Hud.Dice.ShowAttack($"{FigureName(a.AttackerId)} attacks {FigureName(a.TargetId)}", a.AttackFaces, a.DefenseFaces, a.Wounds);
                Hud.Log($"{FigureName(a.AttackerId)} attacks {FigureName(a.TargetId)}: {a.Wounds} wound(s).");
                After(1.0f);
                return;
            case DisengageStruck d:
                Hud.Dice.ShowAttack($"{FigureName(d.StrikerId)} strikes {FigureName(d.MoverId)} as it disengages", d.Faces, null, d.Wounds);
                Hud.Log($"Disengage strike by {FigureName(d.StrikerId)}: {d.Wounds} wound(s).");
                After(0.8f);
                return;
            case FigureWounded w:
                FigureLookup(w.FigureId)?.Flash(new Color(1, 0.2f, 0.2f));
                After(0.2f);
                return;
            case FigureDestroyed x when FigureLookup(x.FigureId) is { } fig:
            {
                Hud.Log($"[color=#ff7060]{FigureName(x.FigureId)} is destroyed.[/color]");
                var tween = CreateTween();
                tween.TweenProperty(fig, "scale", new Vector3(0.01f, 0.01f, 0.01f), 0.3f / Speed);
                tween.Finished += () => { fig.Visible = false; Next(); };
                return;
            }
            case InitiativeRolled i:
                Hud.Log("Initiative: " + string.Join(", ", i.TurnOrder.ConvertAll(p => $"P{p.Index + 1} ({i.Rolls[p]})")));
                break;
            case TurnStarted t:
                Hud.Log($"P{t.Player.Index + 1} reveals Order {Hud.Numeral(t.OrderIndex)}.");
                break;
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
