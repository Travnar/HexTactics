namespace Tactics.Rules;

public enum Terrain { Ground, Rock, Water, Lava, Ice }

/// <summary>A piece standing on a hex and filling it: a tree, a boulder or a mountain peak.</summary>
public enum Feature { None, Tree, Boulder, Mountain }

/// <summary>
/// A shrine set into a hex. The team with a figure standing on it holds it, and each shrine held gives every figure of
/// that team <see cref="Constants.ShrineBonus"/>: Ember an attack die, Iron a defense die, Wind a move point.
/// </summary>
public enum Shrine { None, Ember, Iron, Wind }

/// <summary>
/// What a sealed coffer holds (see <see cref="Coffers"/>): a shrine stone (the hex becomes that shrine), a salve (heals the
/// figure that opens it) or a snare (wounds it). <see cref="Unknown"/> is how every unopened coffer looks to the players.
/// </summary>
public enum CofferFace { Unknown, Ember, Iron, Wind, Salve, Snare }

/// <summary>One hex. <see cref="Coffer"/> marks a sealed coffer (never on a shrine); its face is dealt per game.</summary>
public readonly record struct Tile(Hex Hex, int Height, Terrain Terrain, Feature Feature = Feature.None, Shrine Shrine = Shrine.None,
    bool Coffer = false);

/// <summary>A player seat, 0-based. Any count from 2 to <see cref="Constants.MaxPlayers"/>.</summary>
public readonly record struct PlayerId(int Index)
{
    public override string ToString() => Index.ToString();
}

public readonly record struct TeamId(int Index);

public sealed class Board
{
    public Board(string name, IReadOnlyDictionary<Hex, Tile> tiles, IReadOnlyList<IReadOnlyList<Hex>> startZones)
    {
        Name = name;
        Tiles = tiles;
        StartZones = startZones;
    }

    public string Name { get; }
    public IReadOnlyDictionary<Hex, Tile> Tiles { get; }

    /// <summary>Start zones by zone number.</summary>
    public IReadOnlyList<IReadOnlyList<Hex>> StartZones { get; }

    public bool TryGetTile(Hex hex, out Tile tile) => Tiles.TryGetValue(hex, out tile);

    /// <summary>A copy of the board with one tile replaced.</summary>
    public Board With(Tile tile) => new(Name, new Dictionary<Hex, Tile>(Tiles) { [tile.Hex] = tile }, StartZones);
}
