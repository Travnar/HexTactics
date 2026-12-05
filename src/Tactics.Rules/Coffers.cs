using System.Collections.Immutable;

namespace Tactics.Rules;

/// <summary>
/// Sealed coffers: our hidden power-up hexes. Each coffer on the map is dealt a face at setup, which no player sees
/// (<see cref="PlayerView"/>). The first figure to arrive on one, by a move or a pull, breaks it open: a shrine stone turns
/// the hex into that shrine for good, a salve heals the figure <see cref="Constants.CofferSalve"/> wounds, and a snare deals
/// it <see cref="Constants.CofferSnare"/> with no defense roll. Passing over a coffer does nothing.
/// </summary>
public static class Coffers
{
    /// <summary>The faces a game deals from, in turn, after shuffling: every kind at least once on a board with six or more.</summary>
    private static readonly CofferFace[] Bag =
        { CofferFace.Ember, CofferFace.Iron, CofferFace.Wind, CofferFace.Salve, CofferFace.Salve, CofferFace.Snare };

    /// <summary>
    /// Deals every coffer on the board a face. It draws from its own stream derived from <paramref name="seed"/>, so a map's
    /// coffers never change the game's dice. Faces come from shuffled copies of the bag, one after another.
    /// </summary>
    public static ImmutableDictionary<Hex, CofferFace> Deal(Board board, ulong seed)
    {
        var hexes = board.Tiles.Values.Where(t => t.Coffer).Select(t => t.Hex).OrderBy(h => h.R).ThenBy(h => h.Q).ToList();
        var rng = new Rng(seed ^ 0xC0FFE5C0FFE5UL);
        var faces = new List<CofferFace>();
        while (faces.Count < hexes.Count)
        {
            var bag = Bag.ToList();
            for (int i = bag.Count - 1; i > 0; i--)
            {
                (int j, rng) = rng.NextInt(i + 1);
                (bag[i], bag[j]) = (bag[j], bag[i]);
            }
            faces.AddRange(bag);
        }
        return hexes.Select((h, i) => (h, faces[i])).ToImmutableDictionary(x => x.h, x => x.Item2);
    }

    /// <summary>The shrine a coffer's stone becomes, or <see cref="Shrine.None"/> for a salve, a snare or an unknown face.</summary>
    public static Shrine ShrineOf(CofferFace face) => face switch
    {
        CofferFace.Ember => Shrine.Ember,
        CofferFace.Iron => Shrine.Iron,
        CofferFace.Wind => Shrine.Wind,
        _ => Shrine.None,
    };

    /// <summary>After a figure arrives on a hex by a move or a pull: if it is alive on an unopened coffer, it breaks it open.</summary>
    internal static GameState OpenIfOnCoffer(GameState s, int figureId, List<GameEvent> events)
    {
        if (!s.Figures.TryGetValue(figureId, out var mover)) return s;
        foreach (var hex in mover.Footprint) s = OpenAt(s, figureId, hex, events); // a large figure can open two
        return s;
    }

    private static GameState OpenAt(GameState s, int figureId, Hex hex, List<GameEvent> events)
    {
        if (s.Phase == Phase.GameOver || !s.Figures.TryGetValue(figureId, out var f) || !s.Coffers.TryGetValue(hex, out var face)) return s;
        var tile = s.Board.Tiles[hex];
        var shrine = ShrineOf(face);
        s = s with { Coffers = s.Coffers.Remove(hex), Board = s.Board.With(tile with { Coffer = false, Shrine = shrine }) };
        events.Add(new CofferOpened(figureId, hex, face));
        switch (face)
        {
            case CofferFace.Salve when f.Wounds > 0:
            {
                int healed = Math.Min(Constants.CofferSalve, f.Wounds);
                var after = f with { Wounds = f.Wounds - healed };
                events.Add(new FigureHealed(figureId, healed, s.CardOf(f).Life - after.Wounds));
                return s with { Figures = s.Figures.SetItem(figureId, after) };
            }
            case CofferFace.Snare:
                return GameRules.ApplyWounds(s, figureId, Constants.CofferSnare, events);
            default:
                return s;
        }
    }
}
