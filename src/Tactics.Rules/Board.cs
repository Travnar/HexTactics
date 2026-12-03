namespace Tactics.Rules;

public enum Terrain { Ground, Rock, Water }

public readonly record struct Tile(Hex Hex, int Height, Terrain Terrain);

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
}
