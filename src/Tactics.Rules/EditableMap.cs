namespace Tactics.Rules;

/// <summary>
/// A map being built: a mutable working copy of a <see cref="Board"/>'s tiles, start zones and name, for the map builder.
/// Every edit returns whether it changed anything, and bumps <see cref="Revision"/> if it did. A hex is in at most one
/// zone: setting its zone moves it. <see cref="Snapshot"/> saves the map before a brush stroke and <see cref="Undo"/>
/// goes back to it, up to <see cref="MaxUndo"/> strokes; a stroke that changed nothing is skipped by Undo.
/// Nothing here checks that the map is playable: that is <see cref="MapValidator"/>'s job, run on <see cref="ToBoard"/>.
/// </summary>
public sealed class EditableMap
{
    public const int MaxUndo = 50;
    /// <summary>The smallest width and height <see cref="New"/> makes; the largest is <see cref="MapValidator.MaxSize"/>.</summary>
    public const int MinNewSize = 6;

    private Dictionary<Hex, Tile> _tiles;
    private List<List<Hex>> _zones;
    private readonly LinkedList<State> _undo = new();
    private int _nextRevision;

    private sealed record State(Dictionary<Hex, Tile> Tiles, List<List<Hex>> Zones, int Revision);

    private EditableMap(string name, Dictionary<Hex, Tile> tiles, List<List<Hex>> zones)
    {
        Name = name;
        _tiles = tiles;
        _zones = zones;
    }

    public string Name { get; set; }

    public IReadOnlyDictionary<Hex, Tile> Tiles => _tiles;

    /// <summary>A number that changes with every edit and returns to an earlier value on Undo, for "unsaved changes" checks.</summary>
    public int Revision { get; private set; }

    public bool CanUndo => _undo.Any(s => s.Revision != Revision);

    /// <summary>A <paramref name="width"/> × <paramref name="height"/> map of flat ground (height 0) with no start zones.</summary>
    /// <exception cref="ArgumentOutOfRangeException">A size outside <see cref="MinNewSize"/> to <see cref="MapValidator.MaxSize"/>.</exception>
    public static EditableMap New(int width, int height, string name = "New map")
    {
        if (width < MinNewSize || width > MapValidator.MaxSize)
            throw new ArgumentOutOfRangeException(nameof(width), $"Width must be {MinNewSize} to {MapValidator.MaxSize}.");
        if (height < MinNewSize || height > MapValidator.MaxSize)
            throw new ArgumentOutOfRangeException(nameof(height), $"Height must be {MinNewSize} to {MapValidator.MaxSize}.");
        var tiles = new Dictionary<Hex, Tile>();
        for (int row = 0; row < height; row++)
        for (int col = 0; col < width; col++)
        {
            var hex = Hex.FromOffsetOddR(col, row);
            tiles[hex] = new Tile(hex, 0, Terrain.Ground);
        }
        return new EditableMap(name, tiles, new List<List<Hex>>());
    }

    /// <summary>A working copy of <paramref name="board"/> (zones keep their order, without repeats).</summary>
    public static EditableMap FromBoard(Board board) =>
        new(board.Name, new Dictionary<Hex, Tile>(board.Tiles), board.StartZones.Select(z => z.Distinct().ToList()).ToList());

    /// <summary>The map as a board, without trailing empty zones (an empty zone before a used one stays, for the validator to report).</summary>
    public Board ToBoard()
    {
        int count = _zones.FindLastIndex(z => z.Count > 0) + 1;
        var zones = _zones.Take(count).Select(z => (IReadOnlyList<Hex>)z.ToList()).ToList();
        return new Board(Name, new Dictionary<Hex, Tile>(_tiles), zones);
    }

    /// <summary>The zone (0-based) holding <paramref name="hex"/>, or null.</summary>
    public int? ZoneOf(Hex hex)
    {
        for (int i = 0; i < _zones.Count; i++)
            if (_zones[i].Contains(hex)) return i;
        return null;
    }

    public bool Raise(Hex hex) => Update(hex, t => t with { Height = Math.Min(t.Height + 1, BoardLoader.MaxHeight) });

    public bool Lower(Hex hex) => Update(hex, t => t with { Height = Math.Max(t.Height - 1, 0) });

    public bool SetTerrain(Hex hex, Terrain terrain) => Update(hex, t => t with { Terrain = terrain });

    /// <summary>Sets a hex's feature, even on a start zone hex (the validator then reports the zone).</summary>
    public bool SetFeature(Hex hex, Feature feature) => Update(hex, t => t with { Feature = feature });

    /// <summary>Sets a hex's shrine (or clears it with <see cref="Shrine.None"/>); the validator reports one on bad ground.</summary>
    public bool SetShrine(Hex hex, Shrine shrine) => Update(hex, t => t with { Shrine = shrine, Coffer = shrine == Shrine.None && t.Coffer });

    /// <summary>Puts a sealed coffer on a hex (taking any shrine off it), or takes one away; the validator reports one on bad ground.</summary>
    public bool SetCoffer(Hex hex, bool coffer) => Update(hex, t => t with { Coffer = coffer, Shrine = coffer ? Shrine.None : t.Shrine });

    /// <summary>Adds a hex of flat ground (height 0) where there is none.</summary>
    public bool AddHex(Hex hex)
    {
        if (_tiles.ContainsKey(hex)) return false;
        _tiles[hex] = new Tile(hex, 0, Terrain.Ground);
        Changed();
        return true;
    }

    /// <summary>Removes a hex, and takes it out of its start zone.</summary>
    public bool RemoveHex(Hex hex)
    {
        if (!_tiles.Remove(hex)) return false;
        foreach (var zone in _zones) zone.Remove(hex);
        Changed();
        return true;
    }

    /// <summary>Puts a hex in start zone <paramref name="zone"/> (0-based), moving it out of any other, or with null in none.</summary>
    /// <exception cref="ArgumentOutOfRangeException">A zone below 0 or past <see cref="Constants.MaxPlayers"/>.</exception>
    public bool SetZone(Hex hex, int? zone)
    {
        if (zone is int z && (z < 0 || z >= Constants.MaxPlayers))
            throw new ArgumentOutOfRangeException(nameof(zone), $"Zones are 0 to {Constants.MaxPlayers - 1}.");
        if (!_tiles.ContainsKey(hex) || ZoneOf(hex) == zone) return false;
        foreach (var list in _zones) list.Remove(hex);
        if (zone is int index)
        {
            while (_zones.Count <= index) _zones.Add(new List<Hex>());
            _zones[index].Add(hex);
        }
        Changed();
        return true;
    }

    /// <summary>The hexes off the map next to it, where a hex can be added (holes included); the origin if the map is empty.</summary>
    public IReadOnlyList<Hex> EdgeHexes()
    {
        if (_tiles.Count == 0) return new[] { new Hex(0, 0) };
        var edge = new HashSet<Hex>();
        foreach (var h in _tiles.Keys)
        foreach (var n in h.Neighbors())
            if (!_tiles.ContainsKey(n)) edge.Add(n);
        return edge.ToList();
    }

    /// <summary>Saves the map as it is now, before a brush stroke. A second snapshot with no edit in between is not kept twice.</summary>
    public void Snapshot()
    {
        if (_undo.Last is { } last && last.Value.Revision == Revision) return;
        _undo.AddLast(new State(new Dictionary<Hex, Tile>(_tiles), _zones.Select(z => z.ToList()).ToList(), Revision));
        while (_undo.Count > MaxUndo) _undo.RemoveFirst();
    }

    /// <summary>Goes back to the last snapshot that differs from the map now. False if there is none.</summary>
    public bool Undo()
    {
        while (_undo.Last is { } last)
        {
            _undo.RemoveLast();
            if (last.Value.Revision == Revision) continue; // nothing was edited after this snapshot
            _tiles = last.Value.Tiles;
            _zones = last.Value.Zones;
            Revision = last.Value.Revision;
            return true;
        }
        return false;
    }

    /// <summary>
    /// Moves the map (and its undo history) so it starts at offset (0,0), as <see cref="BoardWriter"/> writes it, and
    /// returns the axial shift applied, so the map saved and the working copy keep the same coordinates. Not an edit.
    /// </summary>
    public Hex Rebase()
    {
        if (_tiles.Count == 0) return new Hex(0, 0);
        var offsets = _tiles.Keys.Select(h => h.ToOffsetOddR()).ToList();
        int minCol = offsets.Min(o => o.col), minRow = offsets.Min(o => o.row);
        minRow -= minRow & 1; // as the writer does: an even row shift is a pure translation
        var shift = new Hex(-minCol + minRow / 2, -minRow);
        if (shift == new Hex(0, 0)) return shift;
        (_tiles, _zones) = Shift(_tiles, _zones, shift);
        foreach (var node in EnumerateNodes())
        {
            var (tiles, zones) = Shift(node.Value.Tiles, node.Value.Zones, shift);
            node.Value = node.Value with { Tiles = tiles, Zones = zones };
        }
        return shift;
    }

    private IEnumerable<LinkedListNode<State>> EnumerateNodes()
    {
        for (var node = _undo.First; node != null; node = node.Next) yield return node;
    }

    private static (Dictionary<Hex, Tile>, List<List<Hex>>) Shift(Dictionary<Hex, Tile> tiles, List<List<Hex>> zones, Hex d) =>
        (tiles.Values.ToDictionary(t => t.Hex + d, t => t with { Hex = t.Hex + d }),
         zones.Select(z => z.Select(h => h + d).ToList()).ToList());

    private bool Update(Hex hex, Func<Tile, Tile> edit)
    {
        if (!_tiles.TryGetValue(hex, out var tile)) return false;
        var next = edit(tile);
        if (next == tile) return false;
        _tiles[hex] = next;
        Changed();
        return true;
    }

    private void Changed() => Revision = ++_nextRevision;
}
