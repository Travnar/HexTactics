namespace Tactics.Rules;

/// <summary>Tunable rule numbers (spec section 6). Unit stats live in data/cards.json.</summary>
public static class Constants
{
    public const int MaxRounds = 12;
    public const int OrdersPerRound = 3;
    public const int HeightBonusDice = 1;
    /// <summary>Attack dice an attack gains when its target doesn't see the attacker (see <see cref="Facings.IsBehind"/>).</summary>
    public const int BehindBonusDice = 1;
    public const int DisengageDice = 1;
    /// <summary>Wounds a figure takes when it ends a move on lava or is pulled onto it.</summary>
    public const int LavaWounds = 1;
    /// <summary>How many levels a figure can drop in one step and land safely. Each level beyond this rolls a fall die.</summary>
    public const int SafeDrop = 2;
    /// <summary>The most fall dice one hard landing rolls.</summary>
    public const int MaxFallDice = 3;
    /// <summary>Defense dice a figure standing on ice loses.</summary>
    public const int IceDefensePenalty = 1;
    /// <summary>What each held shrine gives its team: an attack die (Ember), a defense die (Iron) or a move point (Wind).</summary>
    public const int ShrineBonus = 1;
    /// <summary>Wounds a coffer's salve heals on the figure that opens it.</summary>
    public const int CofferSalve = 2;
    /// <summary>Wounds a coffer's snare deals, with no defense roll.</summary>
    public const int CofferSnare = 1;
    /// <summary>Defense dice the Gaol Bell gives each friendly figure within <see cref="AuraRange"/> of a bellwarden (never more, however many ring).</summary>
    public const int AuraBonus = 1;
    /// <summary>How far, in hexes, a bellwarden's Gaol Bell carries.</summary>
    public const int AuraRange = 2;
    /// <summary>Wounds Spite deals a melee attacker whose hits were outnumbered by the defender's blocks.</summary>
    public const int SpiteWounds = 1;
    /// <summary>Wounds Mend heals from one friend beside the healer, at the end of a turn it made no attack in.</summary>
    public const int MendHeal = 1;
    /// <summary>Sides of the omen die, the 20-sided die that omen abilities roll against a needed number.</summary>
    public const int OmenDieSides = 20;
    public const int InitiativeDieSides = 20;
    public const int MinPlayers = 2;
    public const int MaxPlayers = 8;
    /// <summary>Points each player may spend drafting an army. Calibrated with tools/Balance (docs/balance/2026-12-04-calibration.md).</summary>
    public const int ArmyPointBudget = 300;
}
