using Tactics.Rules;

namespace Tactics.Net;

/// <summary>
/// A 64-bit fingerprint (FNV-1a) of everything in a match that can change as it is played, read in a fixed order so two
/// computers with the same match always get the same number. The host sends it with each command; a client whose own
/// differs has fallen out of step.
/// </summary>
public static class StateHash
{
    public static ulong Of(GameState s)
    {
        var h = new Fnv();
        h.Add(s.Round);
        h.Add(s.Rules.Rounds);
        h.Add(s.Rules.ArmyPoints);
        h.Add((int)s.Rules.DraftStyle);
        h.Add((int)s.Phase);
        h.Add(s.TurnIndex);
        h.Add(s.TurnOrder.Length);
        foreach (var p in s.TurnOrder) h.Add(p.Index);
        h.Add(s.Rng.State);
        h.Add(s.Figures.Count);
        foreach (var f in s.Figures.Values.OrderBy(f => f.Id))
        {
            h.Add(f.Id);
            h.Add(f.Hex);
            h.Add(f.Tail is { } t ? 1 : 0);
            if (f.Tail is { } tail) h.Add(tail);
            h.Add(f.Facing);
            h.Add(f.Wounds);
        }
        foreach (var (p, orders) in s.Orders.OrderBy(kv => kv.Key.Index))
        {
            h.Add(p.Index);
            foreach (var o in orders) h.Add(o);
        }
        foreach (var (p, n) in s.RevealedCount.OrderBy(kv => kv.Key.Index)) { h.Add(p.Index); h.Add(n); }
        foreach (var (p, u) in s.Feints.OrderBy(kv => kv.Key.Index)) { h.Add(p.Index); h.Add(u); }
        foreach (var (hex, face) in s.Coffers.OrderBy(kv => kv.Key.Q).ThenBy(kv => kv.Key.R)) { h.Add(hex); h.Add((int)face); }
        if (s.Current is { } c)
        {
            h.Add(c.UnitId);
            foreach (var set in new[] { c.Moved, c.Attacked, c.AttackedTargets, c.Specials })
            {
                h.Add(set.Count);
                foreach (var id in set.Order()) h.Add(id);
            }
            foreach (var (a, t) in c.Shots) { h.Add(a); h.Add(t); }
        }
        else h.Add(-1);
        h.Add(s.WinningTeam?.Index ?? -1);
        h.Add(s.IsDraw ? 1 : 0);
        return h.Value;
    }

    private sealed class Fnv
    {
        public ulong Value { get; private set; } = 0xcbf29ce484222325UL;

        private void Byte(byte b) => Value = (Value ^ b) * 0x100000001b3UL;

        public void Add(ulong v) { for (int i = 0; i < 8; i++) Byte((byte)(v >> (8 * i))); }
        public void Add(int v) => Add((ulong)(uint)v);
        public void Add(Hex x) { Add(x.Q); Add(x.R); }

        public void Add(string text)
        {
            Add(text.Length);
            foreach (char ch in text) Add(ch);
        }
    }
}
