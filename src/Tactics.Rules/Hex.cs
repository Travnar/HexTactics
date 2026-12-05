namespace Tactics.Rules;

/// <summary>Axial hex coordinate for a pointy-top hex grid.</summary>
public readonly record struct Hex(int Q, int R)
{
    public int S => -Q - R;

    /// <summary>The six neighbor offsets, starting east and going counter-clockwise.</summary>
    public static IReadOnlyList<Hex> Directions { get; } = new[]
    {
        new Hex(1, 0), new Hex(1, -1), new Hex(0, -1),
        new Hex(-1, 0), new Hex(-1, 1), new Hex(0, 1),
    };

    public static Hex operator +(Hex a, Hex b) => new(a.Q + b.Q, a.R + b.R);

    public static Hex operator -(Hex a, Hex b) => new(a.Q - b.Q, a.R - b.R);

    public IEnumerable<Hex> Neighbors()
    {
        foreach (var d in Directions) yield return this + d;
    }

    public int DistanceTo(Hex other) =>
        (Math.Abs(Q - other.Q) + Math.Abs(R - other.R) + Math.Abs(S - other.S)) / 2;

    /// <summary>Hexes on the straight line from a to b, inclusive of both ends. Ties break deterministically.</summary>
    public static IReadOnlyList<Hex> Line(Hex a, Hex b)
    {
        int n = a.DistanceTo(b);
        var result = new List<Hex>(n + 1);
        if (n == 0) { result.Add(a); return result; }
        double aq = a.Q + 1e-6, ar = a.R + 2e-6, as_ = a.S - 3e-6;
        for (int i = 0; i <= n; i++)
        {
            double t = (double)i / n;
            result.Add(CubeRound(
                aq + (b.Q - aq) * t,
                ar + (b.R - ar) * t,
                as_ + (b.S - as_) * t));
        }
        return result;
    }

    private static Hex CubeRound(double fq, double fr, double fs)
    {
        double q = Math.Round(fq), r = Math.Round(fr), s = Math.Round(fs);
        double dq = Math.Abs(q - fq), dr = Math.Abs(r - fr), ds = Math.Abs(s - fs);
        if (dq > dr && dq > ds) q = -r - s;
        else if (dr > ds) r = -q - s;
        return new Hex((int)q, (int)r);
    }

    public static Hex FromOffsetOddR(int col, int row) => new(col - (row - (row & 1)) / 2, row);

    public (int col, int row) ToOffsetOddR() => (Q + (R - (R & 1)) / 2, R);

    public override string ToString() => $"({Q},{R})";
}
