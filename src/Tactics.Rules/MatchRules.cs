namespace Tactics.Rules;

/// <summary>How a match's armies are drafted.</summary>
public enum DraftStyle
{
    /// <summary>A hero once per army; a squad as many times as points and the start zone allow.</summary>
    Copies,
    /// <summary>Nothing repeats within an army; players draft on their own, at the same time.</summary>
    OnePerArmy,
    /// <summary>Each card goes to only one army in the whole match; players take turns picking (see <see cref="DraftSession"/>).</summary>
    OnePerMatch,
}

/// <summary>
/// The rules a match is played under, chosen before it starts: how many rounds it lasts, how many points each army
/// gets, and how the armies are drafted. <see cref="Default"/> is the game as it always played.
/// </summary>
public sealed record MatchRules(int Rounds, int ArmyPoints, DraftStyle DraftStyle)
{
    public const int MinRounds = 6, MaxRounds = 20, MinPoints = 150, MaxPoints = 600, PointStep = 50;

    public static MatchRules Default { get; } = new(Constants.MaxRounds, Constants.ArmyPointBudget, DraftStyle.Copies);

    /// <summary>Null when every value is allowed; otherwise why not.</summary>
    public string? Validate()
    {
        if (Rounds < MinRounds || Rounds > MaxRounds) return $"A match lasts {MinRounds} to {MaxRounds} rounds.";
        if (ArmyPoints < MinPoints || ArmyPoints > MaxPoints || ArmyPoints % PointStep != 0)
            return $"Armies get {MinPoints} to {MaxPoints} points, in steps of {PointStep}.";
        if (!Enum.IsDefined(DraftStyle)) return "Unknown draft style.";
        return null;
    }
}
