namespace Tactics.Rules;

/// <summary>Tunable rule numbers (spec section 6). Unit stats live in data/cards.json.</summary>
public static class Constants
{
    public const int MaxRounds = 12;
    public const int OrdersPerRound = 3;
    public const int HeightBonusDice = 1;
    public const int DisengageDice = 1;
    public const int InitiativeDieSides = 20;
    public const int MinPlayers = 2;
    public const int MaxPlayers = 8;
    /// <summary>Points each player may spend drafting an army. Starting value; retuned by the balance tool.</summary>
    public const int ArmyPointBudget = 300;
}
