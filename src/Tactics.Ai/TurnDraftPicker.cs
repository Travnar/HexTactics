using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>
/// The computer's pick in a turn draft. It sees only what any player sees: the cards still free, its own picks, its
/// points and start zone left. It never passes while a card still fits, and leans toward costlier cards so it spends
/// its points.
/// </summary>
public static class TurnDraftPicker
{
    /// <summary>A card id from <see cref="DraftSession.Options"/>, weighted by points; null only when none fits.</summary>
    public static string? Choose(DraftSession s, int seat, ulong seed)
    {
        var cards = s.Cards;
        var options = s.Options(seat);
        if (options.Count == 0) return null;
        var weights = options.Select(id => cards[id].Points * cards[id].Points).ToList();
        var (roll, _) = new Rng(seed).NextInt(weights.Sum());
        for (int i = 0; i < options.Count; i++)
        {
            if (roll < weights[i]) return options[i];
            roll -= weights[i];
        }
        return options[^1];
    }
}
