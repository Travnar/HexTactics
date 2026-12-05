namespace Tactics.Rules;

/// <summary>
/// Facing geometry. A facing is an index into <see cref="Hex.Directions"/> (0 is east, then counter-clockwise). A figure
/// sees the half of the board in front of it: every hex whose direction is within 90° of its facing, the 90° line
/// itself included, so the faced neighbor and the two either side of it are in front and the other three are behind.
/// All of it is integer arithmetic, so the rules stay deterministic.
/// </summary>
public static class Facings
{
    /// <summary>
    /// The dot product of two axial offsets on a pointy-top grid, scaled by 4 to stay integer: its sign is the sign of the
    /// cosine of the angle between them.
    /// </summary>
    private static int Dot(Hex a, Hex b) => 3 * (2 * a.Q + a.R) * (2 * b.Q + b.R) + 9 * a.R * b.R;

    /// <summary>True when <paramref name="h"/> lies in the front half seen from <paramref name="eye"/> facing <paramref name="facing"/>.</summary>
    public static bool InFront(Hex eye, int facing, Hex h) => Dot(Hex.Directions[facing], h - eye) >= 0;

    /// <summary>The direction pointing most nearly from <paramref name="from"/> to <paramref name="to"/>; ties, and <c>from == to</c>, go to the lowest index.</summary>
    public static int Toward(Hex from, Hex to)
    {
        var v = to - from;
        int best = 0, bestDot = int.MinValue;
        for (int i = 0; i < 6; i++)
        {
            int d = Dot(Hex.Directions[i], v);
            if (d > bestDot) { best = i; bestDot = d; }
        }
        return best;
    }

    /// <summary>The direction from <paramref name="from"/> to <paramref name="to"/> when they are neighbors, else null.</summary>
    public static int? DirectionOf(Hex from, Hex to)
    {
        var v = to - from;
        for (int i = 0; i < 6; i++) if (Hex.Directions[i] == v) return i;
        return null;
    }

    public static int Clockwise(int facing) => (facing + 5) % 6;
    public static int CounterClockwise(int facing) => (facing + 1) % 6;
    public static int Opposite(int facing) => (facing + 3) % 6;
}
