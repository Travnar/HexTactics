namespace Tactics.Rules;

public static class Movement
{
    /// <summary>The figure's move points this turn: its card's Move plus one per Wind shrine its team holds.</summary>
    public static int MovePoints(GameState s, Figure f) => s.CardOf(f).Move + Shrines.Bonus(s, s.OwnerOf(f), Shrine.Wind);

    public static int StepCost(int fromHeight, int toHeight) => 1 + Math.Max(0, toHeight - fromHeight);

    /// <summary>
    /// Fall dice for one step: one per level dropped beyond <see cref="Constants.SafeDrop"/>, at most
    /// <see cref="Constants.MaxFallDice"/>; 0 for a gentle drop or a climb.
    /// </summary>
    public static int FallDice(int fromHeight, int toHeight) =>
        Math.Clamp(fromHeight - toHeight - Constants.SafeDrop, 0, Constants.MaxFallDice);

    /// <summary>Whether the hex is lava: a figure that ends a move there, or is pulled there, is wounded.</summary>
    public static bool IsLava(GameState s, Hex h) => s.Board.TryGetTile(h, out var t) && t.Terrain == Terrain.Lava;

    /// <summary>Whether the figure would be burned for ending on (or being pulled onto) the hex: lava, unless it has Emberwalk.</summary>
    public static bool Burns(GameState s, Figure f, Hex h) => IsLava(s, h) && !Abilities.WalksOnEmbers(s.CardOf(f));

    /// <summary>
    /// Whether a figure may take one step (ignoring move points). A leap step ignores the Climb limit.
    /// A hex holding a feature can never be entered.
    /// </summary>
    public static bool CanStep(GameState s, Figure f, Hex from, Hex to, bool leapStep)
    {
        if (from.DistanceTo(to) != 1) return false;
        if (!s.Board.TryGetTile(to, out var tile)) return false;
        if (tile.Feature != Feature.None) return false; // trees, boulders and mountain peaks fill their hex
        var occupant = s.FigureAt(to);
        if (occupant is not null && occupant.Id != f.Id && s.AreEnemies(s.OwnerOf(occupant), s.OwnerOf(f))) return false;
        int gain = tile.Height - s.HeightAt(from);
        return leapStep || gain <= s.CardOf(f).Climb;
    }

    /// <summary>
    /// Every hex the figure can end its move on, mapped to the best path there (excluding the start hex).
    /// "Best" means fewest risk dice (disengage strikes plus fall dice), then fewest move points, then no Leap, with ties
    /// broken by lower (Q, R).
    /// With <paramref name="useLeap"/>, at most one step on the path may ignore climb cost and the Climb limit.
    /// </summary>
    public static IReadOnlyDictionary<Hex, IReadOnlyList<Hex>> Reachable(GameState s, int figureId, bool useLeap, int? facing = null)
    {
        var f = s.Figures[figureId];
        if (f.IsLarge) return ReachableLarge(s, f, facing);
        var card = s.CardOf(f);
        int budget = MovePoints(s, f);
        bool countStrikes = !Abilities.IgnoresDisengage(card);
        bool flies = Abilities.Flies(card);

        // Labels are (hex, leap used, move points spent); each keeps the fewest strikes found and its predecessor.
        // Steps always cost at least 1, so processing labels in order of points spent is exact.
        var start = new Node(f.Hex, false, 0);
        var strikes = new Dictionary<Node, int> { [start] = 0 };
        var prev = new Dictionary<Node, Node>();
        var byCost = new List<Node>[budget + 1];
        for (int i = 0; i <= budget; i++) byCost[i] = new List<Node>();
        byCost[0].Add(start);

        for (int c = 0; c <= budget; c++)
        {
            foreach (var node in byCost[c].OrderBy(n => n.Hex.Q).ThenBy(n => n.Hex.R).ThenBy(n => n.LeapUsed))
            {
                // Entering water ends movement, unless flying.
                if (node != start && !flies && s.Board.Tiles[node.Hex].Terrain == Terrain.Water) continue;
                int fromH = s.HeightAt(node.Hex);
                foreach (var dir in Hex.Directions)
                {
                    var to = node.Hex + dir;
                    if (!s.Board.TryGetTile(to, out var tile)) continue;
                    if (flies)
                    {
                        // flight: every step costs 1 over anything; take-off strikes depend only on the destination
                        Relax(new Node(to, false, c + 1), node, 0);
                        continue;
                    }
                    int stepStrikes = (countStrikes ? Disengage.StrikersForStep(s, f, node.Hex, to).Count : 0)
                        + FallDice(fromH, tile.Height);
                    if (CanStep(s, f, node.Hex, to, leapStep: false))
                        Relax(new Node(to, node.LeapUsed, c + StepCost(fromH, tile.Height)), node, stepStrikes);
                    if (useLeap && !node.LeapUsed && CanStep(s, f, node.Hex, to, leapStep: true))
                        Relax(new Node(to, true, c + 1), node, stepStrikes);
                }
            }
        }

        void Relax(Node next, Node from, int stepStrikes)
        {
            if (next.Cost > budget) return;
            int total = strikes[from] + stepStrikes;
            if (strikes.TryGetValue(next, out var old)) { if (old <= total) return; }
            else byCost[next.Cost].Add(next);
            strikes[next] = total;
            prev[next] = from;
        }

        var best = new Dictionary<Hex, Node>();
        foreach (var (node, n) in strikes)
        {
            if (node.Hex == f.Hex) continue;
            var occupant = s.FigureAt(node.Hex);
            if (occupant is not null && occupant.Id != f.Id) continue; // can pass, not end
            if (flies && s.Board.Tiles[node.Hex].Feature != Feature.None) continue; // flew over it, can't land on it
            if (!best.TryGetValue(node.Hex, out var b) || Better(node, n, b, strikes[b])) best[node.Hex] = node;
        }

        var result = new Dictionary<Hex, IReadOnlyList<Hex>>();
        foreach (var (hex, node) in best)
        {
            var path = new List<Hex>();
            for (var n = node; n != start; n = prev[n]) path.Add(n.Hex);
            path.Reverse();
            result[hex] = path;
        }
        return result;
    }

    /// <summary>
    /// <see cref="Reachable"/> for a large figure, which moves like a snake: each step takes its head to a hex beside it
    /// (never back onto its tail) and its tail onto the hex the head left. The head's step pays the climb and the Climb
    /// limit; both hexes it ends on must be free of other figures and the same height. Keys are where the head ends; the tail ends on the
    /// path's second-to-last hex (see <see cref="TailAfter"/>), and it then pivots on its head to its facing. It never
    /// leaps. One that flies takes every step for 1 move point over anything (height, water, figures, terrain pieces),
    /// never falls, and may not land with its head on a terrain piece; only enemies beside the hexes it takes off from,
    /// and beside neither hex it lands on, strike it. With a landing <paramref name="facing"/>, each destination's route
    /// counts the strikes its landing pivot to that facing draws too, and on a tie prefers a route that needs no pivot.
    /// </summary>
    private static IReadOnlyDictionary<Hex, IReadOnlyList<Hex>> ReachableLarge(GameState s, Figure f, int? facing)
    {
        int budget = MovePoints(s, f);
        bool countStrikes = !Abilities.IgnoresDisengage(s.CardOf(f));
        bool flies = Abilities.Flies(s.CardOf(f));
        var start = new Snake(f.Hex, f.Tail!.Value, 0);
        var strikes = new Dictionary<Snake, int> { [start] = 0 };
        var prev = new Dictionary<Snake, Snake>();
        var byCost = new List<Snake>[budget + 1];
        for (int i = 0; i <= budget; i++) byCost[i] = new List<Snake>();
        byCost[0].Add(start);
        for (int c = 0; c <= budget; c++)
            foreach (var node in byCost[c].OrderBy(n => n.Head.Q).ThenBy(n => n.Head.R).ThenBy(n => n.Tail.Q).ThenBy(n => n.Tail.R))
            {
                if (node != start && !flies && s.Board.Tiles[node.Head].Terrain == Terrain.Water) continue; // water ends the move
                int fromH = s.HeightAt(node.Head);
                foreach (var dir in Hex.Directions)
                {
                    var to = node.Head + dir;
                    if (to == node.Tail || !s.Board.TryGetTile(to, out var tile)) continue;
                    if (!flies && !CanStep(s, f, node.Head, to, leapStep: false)) continue;
                    var next = new Snake(to, node.Head, c + (flies ? 1 : StepCost(fromH, tile.Height)));
                    if (next.Cost > budget) continue;
                    // A flier's strikes depend only on where it lands, and are counted there.
                    int step = flies ? 0
                        : (countStrikes ? Disengage.Strikers(s, f, [node.Head, node.Tail], [to, node.Head]).Count : 0)
                          + FallDice(fromH, tile.Height);
                    int total = strikes[node] + step;
                    if (strikes.TryGetValue(next, out var old)) { if (old <= total) continue; }
                    else byCost[next.Cost].Add(next);
                    strikes[next] = total;
                    prev[next] = node;
                }
            }

        bool Free(Hex h) => s.FigureAt(h) is not { } o || o.Id == f.Id;
        var landable = new Dictionary<Hex, bool>();
        var best = new Dictionary<Hex, (Snake Node, int Strikes, bool Pivots)>();
        foreach (var (node, walk) in strikes)
        {
            if (node.Head == f.Hex || !Free(node.Head)) continue;
            if (flies && s.Board.Tiles[node.Head].Feature != Feature.None) continue; // flew over it, can't land on it
            if (!landable.TryGetValue(node.Head, out bool ok)) landable[node.Head] = ok = LandingFacings(s, f, node.Head).Count > 0;
            if (!ok) continue;
            int n = walk;
            bool pivots = false;
            if (flies)
            {
                // A flier lands facing its way, so only its take-off and landing hexes matter.
                var landTail = TailFor(node.Head, facing ?? DefaultFacing(s, f, node.Tail, node.Head));
                n = countStrikes ? Disengage.TakeOffStrikers(s, f, node.Head, landTail).Count : 0;
            }
            else if (facing is { } fc && TailFor(node.Head, fc) is var endTail && endTail != node.Tail)
            {
                pivots = true;
                if (countStrikes) n += Disengage.Strikers(s, f, [node.Head, node.Tail], [node.Head, endTail]).Count;
            }
            // Fewest strikes, then no pivot, then cheapest; equal candidates keep the first in a fixed (Q, R) order.
            if (!best.TryGetValue(node.Head, out var b) || n < b.Strikes
                || n == b.Strikes && (pivots, node.Cost, node.Tail.Q, node.Tail.R).CompareTo((b.Pivots, b.Node.Cost, b.Node.Tail.Q, b.Node.Tail.R)) < 0)
                best[node.Head] = (node, n, pivots);
        }
        var result = new Dictionary<Hex, IReadOnlyList<Hex>>();
        foreach (var (hex, (node, _, _)) in best)
        {
            var path = new List<Hex>();
            for (var n = node; n != start; n = prev[n]) path.Add(n.Head);
            path.Reverse();
            result[hex] = path;
        }
        return result;
    }

    /// <summary>The hex directly behind <paramref name="head"/> facing <paramref name="facing"/>: where a large figure's tail goes.</summary>
    public static Hex TailFor(Hex head, int facing) => head - Hex.Directions[facing];

    /// <summary>
    /// The facings the figure may land with at <paramref name="destination"/>, ascending: all six for a figure on one hex;
    /// for a large figure, those whose tail hex is on the board, holds no terrain piece or other figure, and is the same
    /// height as the head.
    /// </summary>
    public static IReadOnlyList<int> LandingFacings(GameState s, Figure f, Hex destination)
    {
        if (!f.IsLarge) return [0, 1, 2, 3, 4, 5];
        var result = new List<int>(6);
        for (int i = 0; i < 6; i++)
        {
            var t = TailFor(destination, i);
            if (s.Board.TryGetTile(t, out var tile) && tile.Feature == Feature.None
                && (s.FigureAt(t) is not { } o || o.Id == f.Id) && Level(s, destination, t))
                result.Add(i);
        }
        return result;
    }

    /// <summary>
    /// The facing a move along <paramref name="path"/> lands with when none is chosen: the way of its last step (or, for
    /// a leap or flight that ends on a hex that isn't beside the last one, the way toward it). A large figure that can't
    /// land that way takes the nearest facing it can, clockwise first.
    /// </summary>
    public static int DefaultFacing(GameState s, Figure f, IReadOnlyList<Hex> path) =>
        DefaultFacing(s, f, path.Count >= 2 ? path[^2] : f.Hex, path[^1]);

    /// <summary><see cref="DefaultFacing(GameState, Figure, IReadOnlyList{Hex})"/> for a move whose last step goes from <paramref name="from"/> to <paramref name="dest"/>.</summary>
    private static int DefaultFacing(GameState s, Figure f, Hex from, Hex dest)
    {
        int facing = Facings.DirectionOf(from, dest) ?? Facings.Toward(from, dest);
        if (!f.IsLarge) return facing;
        var ok = LandingFacings(s, f, dest);
        if (ok.Contains(facing) || ok.Count == 0) return facing;
        for (int k = 1; k <= 3; k++)
        {
            if (ok.Contains((facing + 6 - k) % 6)) return (facing + 6 - k) % 6;
            if (ok.Contains((facing + k) % 6)) return (facing + k) % 6;
        }
        return facing;
    }

    /// <summary>Where a large figure's tail ends after walking <paramref name="path"/> with its default facing; null for a one-hex figure.</summary>
    public static Hex? TailAfter(GameState s, Figure f, IReadOnlyList<Hex> path) =>
        f.IsLarge ? TailFor(path[^1], DefaultFacing(s, f, path)) : null;

    /// <summary>Where a large figure's tail ends after moving along <paramref name="path"/> and turning to <paramref name="facing"/> (or its default); null for a one-hex figure.</summary>
    public static Hex? LandedTail(GameState s, Figure f, IReadOnlyList<Hex> path, int? facing) =>
        f.IsLarge ? TailFor(path[^1], facing ?? DefaultFacing(s, f, path)) : null;

    /// <summary>The hex a large figure's tail stands on after walking <paramref name="path"/>, before it pivots to its facing.</summary>
    internal static Hex WalkedTail(Figure f, IReadOnlyList<Hex> path) => path.Count >= 2 ? path[^2] : f.Hex;

    private readonly record struct Snake(Hex Head, Hex Tail, int Cost);

    /// <summary>
    /// A large figure only stands where its two hexes are the same height: it may straddle a rise while it moves, but
    /// it never stops (or starts the game) half on one level and half on another.
    /// </summary>
    public static bool Level(GameState s, Hex head, Hex tail) => s.HeightAt(head) == s.HeightAt(tail);

    /// <summary>
    /// What moving the figure to <paramref name="destination"/> would do, without doing it: the path the rules walk,
    /// its move cost, and the disengage strikers in roll order (one entry per strike). Null if the hex can't be reached.
    /// </summary>
    public static MovePreview? Preview(GameState s, int figureId, Hex destination, bool useLeap, int? facing = null)
    {
        if (!Reachable(s, figureId, useLeap, facing).TryGetValue(destination, out var path)) return null;
        var f = s.Figures[figureId];
        if (facing is { } chosen && !LandingFacings(s, f, destination).Contains(chosen)) return null;
        var card = s.CardOf(f);
        if (Abilities.Flies(card))
            return new MovePreview(figureId, destination, false, path, path.Count,
                Abilities.IgnoresDisengage(card) ? Array.Empty<int>() : Disengage.TakeOffStrikers(s, f, destination, LandedTail(s, f, path, facing)),
                Burns(s, f, destination) || LandedTail(s, f, path, facing) is { } flownTail && Burns(s, f, flownTail));
        bool ignores = Abilities.IgnoresDisengage(card);
        int cost = 0, steepest = 0, fallDice = 0;
        var strikers = new List<int>();
        var at = f.Hex;
        Hex? tail = f.Tail;
        foreach (var step in path)
        {
            int stepCost = StepCost(s.HeightAt(at), s.HeightAt(step));
            cost += stepCost;
            steepest = Math.Max(steepest, stepCost - 1);
            if (!ignores) strikers.AddRange(Disengage.Strikers(s, f, Footprint(at, tail), Footprint(step, tail is null ? null : at)));
            fallDice += FallDice(s.HeightAt(at), s.HeightAt(step));
            if (tail is not null) tail = at;
            at = step;
        }
        if (useLeap) cost -= steepest; // the one leap step ignores climb cost; it is always the steepest
        Hex? endTail = f.IsLarge ? TailFor(destination, facing ?? DefaultFacing(s, f, path)) : null;
        if (endTail is { } et && tail is { } walked && et != walked && !ignores)
            strikers.AddRange(Disengage.Strikers(s, f, Footprint(destination, walked), Footprint(destination, et)));
        bool lava = Burns(s, f, destination) || endTail is { } t2 && Burns(s, f, t2);
        return new MovePreview(figureId, destination, useLeap, path, cost, strikers, lava, fallDice);
    }

    /// <summary>A head hex and an optional tail, as a footprint.</summary>
    internal static IReadOnlyList<Hex> Footprint(Hex head, Hex? tail) => tail is { } t ? [head, t] : [head];

    private static bool Better(Node a, int aStrikes, Node b, int bStrikes)
    {
        if (aStrikes != bStrikes) return aStrikes < bStrikes;
        if (a.Cost != b.Cost) return a.Cost < b.Cost;
        return !a.LeapUsed && b.LeapUsed;
    }

    private readonly record struct Node(Hex Hex, bool LeapUsed, int Cost);
}

/// <summary>
/// The outcome of a move before it is committed (see <see cref="Movement.Preview"/>). <see cref="EndsOnLava"/> means
/// the figure takes <see cref="Constants.LavaWounds"/> on arrival, if it survives any disengage strikes.
/// <see cref="FallDice"/> is the total fall dice rolled for hard landings along the path.
/// </summary>
public sealed record MovePreview(int FigureId, Hex Destination, bool UseLeap, IReadOnlyList<Hex> Path, int Cost, IReadOnlyList<int> Strikers, bool EndsOnLava, int FallDice = 0);

public static class Disengage
{
    /// <summary>
    /// A flying figure's strikers: enemies beside where it takes off that it doesn't land beside, ascending. Nothing it
    /// flies past on the way strikes it. A large flier takes off from both its hexes and lands on <paramref name="destination"/>
    /// and <paramref name="landingTail"/>.
    /// </summary>
    public static IReadOnlyList<int> TakeOffStrikers(GameState s, Figure mover, Hex destination, Hex? landingTail = null) =>
        Strikers(s, mover, mover.Footprint, Movement.Footprint(destination, landingTail));

    /// <summary>Ids of enemy figures adjacent to <paramref name="from"/> but not to <paramref name="to"/>, ascending.</summary>
    public static IReadOnlyList<int> StrikersForStep(GameState s, Figure mover, Hex from, Hex to) => Strikers(s, mover, [from], [to]);

    /// <summary>
    /// Ids of enemy figures beside some hex of <paramref name="from"/> (where the mover stood) that they see, and beside none
    /// of <paramref name="to"/> (where it stands after the step), ascending. A large enemy counts from either of its hexes.
    /// </summary>
    public static IReadOnlyList<int> Strikers(GameState s, Figure mover, IReadOnlyList<Hex> from, IReadOnlyList<Hex> to)
    {
        var owner = s.OwnerOf(mover);
        return s.Figures.Values
            .Where(e => e.Id != mover.Id && s.AreEnemies(s.OwnerOf(e), owner))
            .Where(e => from.Any(h => e.DistanceTo(h) == 1 && Facings.SeesHex(s, e, h)) && to.All(h => e.DistanceTo(h) != 1))
            .Select(e => e.Id)
            .OrderBy(id => id)
            .ToList();
    }
}
