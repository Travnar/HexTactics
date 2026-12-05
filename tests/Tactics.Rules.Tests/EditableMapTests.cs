namespace Tactics.Rules.Tests;

public class EditableMapTests
{
    private static Hex H(int col, int row) => Hex.FromOffsetOddR(col, row);

    [Fact]
    public void New_IsFlatGroundWithNoZones()
    {
        var map = EditableMap.New(8, 6);
        Assert.Equal(48, map.Tiles.Count);
        Assert.All(map.Tiles.Values, t =>
        {
            Assert.Equal(0, t.Height);
            Assert.Equal(Terrain.Ground, t.Terrain);
            Assert.Equal(Feature.None, t.Feature);
        });
        Assert.True(map.Tiles.ContainsKey(H(0, 0)));
        Assert.True(map.Tiles.ContainsKey(H(7, 5)));
        Assert.False(map.Tiles.ContainsKey(H(8, 5)));
        Assert.Empty(map.ToBoard().StartZones);
        Assert.False(map.CanUndo);
    }

    [Theory]
    [InlineData(5, 10)]
    [InlineData(10, 25)]
    public void New_RejectsSizesOutsideTheRange(int width, int height)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => EditableMap.New(width, height));
    }

    [Fact]
    public void Edit_RaiseLowerClamp()
    {
        var map = EditableMap.New(6, 6);
        var h = H(2, 2);
        Assert.False(map.Lower(h)); // already 0
        Assert.Equal(0, map.Tiles[h].Height);
        for (int i = 0; i < BoardLoader.MaxHeight; i++) Assert.True(map.Raise(h));
        Assert.Equal(BoardLoader.MaxHeight, map.Tiles[h].Height);
        Assert.False(map.Raise(h)); // clamped at the top
        Assert.Equal(BoardLoader.MaxHeight, map.Tiles[h].Height);
        Assert.True(map.Lower(h));
        Assert.Equal(BoardLoader.MaxHeight - 1, map.Tiles[h].Height);
        Assert.False(map.Raise(H(40, 40))); // off the map
    }

    [Fact]
    public void Edit_UndoRestores()
    {
        var map = EditableMap.New(6, 6);
        var a = H(1, 1);
        var b = H(3, 4);
        map.Snapshot();
        map.Raise(a);
        map.Raise(a); // one stroke, two edits
        map.Snapshot();
        map.SetTerrain(b, Terrain.Lava);
        map.SetFeature(a, Feature.Tree);

        Assert.True(map.Undo());
        Assert.Equal(Terrain.Ground, map.Tiles[b].Terrain);
        Assert.Equal(Feature.None, map.Tiles[a].Feature);
        Assert.Equal(2, map.Tiles[a].Height);

        Assert.True(map.Undo());
        Assert.Equal(0, map.Tiles[a].Height);
        Assert.False(map.Undo());
        Assert.False(map.CanUndo);
    }

    [Fact]
    public void Undo_SkipsSnapshotsWithNoEditAfterThem()
    {
        var map = EditableMap.New(6, 6);
        map.Snapshot();
        map.Raise(H(0, 0));
        map.Snapshot(); // a stroke that changed nothing
        map.Lower(H(5, 5));
        Assert.True(map.Undo()); // undoes the raise, not the empty stroke
        Assert.Equal(0, map.Tiles[H(0, 0)].Height);
        Assert.False(map.CanUndo);
    }

    [Fact]
    public void Undo_KeepsAtMost50Steps()
    {
        var map = EditableMap.New(6, 6);
        for (int i = 0; i < 60; i++)
        {
            map.Snapshot();
            map.SetTerrain(H(0, 0), i % 2 == 0 ? Terrain.Rock : Terrain.Ground);
        }
        int undos = 0;
        while (map.Undo()) undos++;
        Assert.Equal(EditableMap.MaxUndo, undos);
    }

    [Fact]
    public void Revision_ChangesOnlyWhenTheMapChanges_AndUndoReturnsToIt()
    {
        var map = EditableMap.New(6, 6);
        int start = map.Revision;
        map.SetTerrain(H(0, 0), Terrain.Ground); // no change
        Assert.Equal(start, map.Revision);
        map.Snapshot();
        map.SetTerrain(H(0, 0), Terrain.Ice);
        Assert.NotEqual(start, map.Revision);
        map.Undo();
        Assert.Equal(start, map.Revision);
    }

    [Fact]
    public void Zones_SetMoveAndErase()
    {
        var map = EditableMap.New(6, 6);
        Assert.True(map.SetZone(H(0, 0), 0));
        Assert.True(map.SetZone(H(1, 0), 0));
        Assert.True(map.SetZone(H(5, 5), 1));
        Assert.False(map.SetZone(H(5, 5), 1)); // already there
        Assert.Equal(1, map.ZoneOf(H(5, 5)));

        Assert.True(map.SetZone(H(1, 0), 1)); // moves, so zones never overlap
        Assert.Equal(new[] { H(0, 0) }, map.ToBoard().StartZones[0]);
        Assert.Equal(new[] { H(5, 5), H(1, 0) }, map.ToBoard().StartZones[1]);

        Assert.True(map.SetZone(H(0, 0), null));
        Assert.Null(map.ZoneOf(H(0, 0)));
        Assert.False(map.SetZone(H(20, 20), 0)); // off the map
        Assert.Throws<ArgumentOutOfRangeException>(() => map.SetZone(H(0, 0), Constants.MaxPlayers));
    }

    [Fact]
    public void Zones_EmptyZonesInTheMiddleStay_TrailingOnesAreDropped()
    {
        var map = EditableMap.New(6, 6);
        map.SetZone(H(0, 0), 2);
        var zones = map.ToBoard().StartZones;
        Assert.Equal(3, zones.Count);
        Assert.Empty(zones[0]);
        Assert.Empty(zones[1]);
        map.SetZone(H(0, 0), null);
        Assert.Empty(map.ToBoard().StartZones);
    }

    [Fact]
    public void FeatureOnAZoneHex_IsKept_AndTheValidatorReportsIt()
    {
        var map = EditableMap.New(8, 6);
        for (int c = 0; c < 4; c++) { map.SetZone(H(c, 0), 0); map.SetZone(H(c, 5), 1); }
        Assert.Empty(MapValidator.Problems(map.ToBoard()));
        Assert.True(map.SetFeature(H(0, 0), Feature.Boulder));
        Assert.Equal(0, map.ZoneOf(H(0, 0)));
        Assert.Contains("Start zone 1 includes water, lava or a tree, boulder or mountain peak.", MapValidator.Problems(map.ToBoard()));
    }

    [Fact]
    public void AddAndRemoveHex()
    {
        var map = EditableMap.New(6, 6);
        var outside = H(6, 0);
        Assert.Contains(outside, map.EdgeHexes());
        Assert.True(map.AddHex(outside));
        Assert.False(map.AddHex(outside));
        Assert.Equal(new Tile(outside, 0, Terrain.Ground), map.Tiles[outside]);
        Assert.DoesNotContain(outside, map.EdgeHexes());

        map.SetZone(H(2, 2), 0);
        Assert.True(map.RemoveHex(H(2, 2)));
        Assert.False(map.Tiles.ContainsKey(H(2, 2)));
        Assert.Null(map.ZoneOf(H(2, 2))); // removing a hex clears its zone
        Assert.Empty(map.ToBoard().StartZones);
        Assert.Contains(H(2, 2), map.EdgeHexes()); // a hole can be filled again
        Assert.False(map.RemoveHex(H(2, 2)));
    }

    [Fact]
    public void EdgeHexes_OfAnEmptyMap_IsTheOrigin()
    {
        var map = EditableMap.New(6, 6);
        foreach (var h in map.Tiles.Keys.ToList()) map.RemoveHex(h);
        Assert.Equal(new[] { new Hex(0, 0) }, map.EdgeHexes());
    }

    [Fact]
    public void FromBoard_ToBoard_RoundTripsChainridge()
    {
        var ridge = TestGames.Ridge;
        var board = EditableMap.FromBoard(ridge).ToBoard();
        Assert.Equal(ridge.Name, board.Name);
        Assert.Equal(ridge.Tiles.Count, board.Tiles.Count);
        foreach (var (hex, tile) in ridge.Tiles) Assert.Equal(tile, board.Tiles[hex]);
        Assert.Equal(ridge.StartZones.Count, board.StartZones.Count);
        for (int i = 0; i < ridge.StartZones.Count; i++) Assert.Equal(ridge.StartZones[i], board.StartZones[i]);
    }

    [Fact]
    public void FromBoard_IsACopy()
    {
        var ridge = TestGames.Ridge;
        var hex = ridge.Tiles.Keys.First();
        var map = EditableMap.FromBoard(ridge);
        map.SetTerrain(hex, ridge.Tiles[hex].Terrain == Terrain.Lava ? Terrain.Ice : Terrain.Lava);
        Assert.NotEqual(ridge.Tiles[hex].Terrain, map.Tiles[hex].Terrain);
    }

    [Fact]
    public void Rebase_MatchesWhatTheWriterSaves_AndShiftsUndoToo()
    {
        var map = EditableMap.New(6, 6);
        map.Snapshot();
        map.AddHex(H(-1, -1)); // grows up and left, so the map no longer starts at (0,0)
        map.SetZone(H(-1, -1), 0);
        map.Raise(H(-1, -1));
        var before = map.ToBoard();
        var saved = BoardLoader.FromJson(BoardWriter.ToJson(before));

        var shift = map.Rebase();
        Assert.NotEqual(new Hex(0, 0), shift);
        var after = map.ToBoard();
        Assert.Equal(saved.Tiles.Count, after.Tiles.Count);
        foreach (var (hex, tile) in saved.Tiles) Assert.Equal(tile, after.Tiles[hex]);
        Assert.Equal(saved.StartZones[0], after.StartZones[0]);
        foreach (var (hex, tile) in before.Tiles) Assert.Equal(tile.Height, after.Tiles[hex + shift].Height);

        Assert.True(map.Undo()); // back to the plain 6x6, in the new coordinates
        Assert.Equal(36, map.Tiles.Count);
        Assert.True(map.Tiles.ContainsKey(H(0, 0) + shift));

        var normal = EditableMap.New(6, 6);
        Assert.Equal(new Hex(0, 0), normal.Rebase());
    }

    [Fact]
    public void SetShrine_SetsAndClears_AndSurvivesToBoard()
    {
        var map = EditableMap.New(8, 8);
        var hex = Hex.FromOffsetOddR(3, 3);
        Assert.True(map.SetShrine(hex, Shrine.Ember));
        Assert.False(map.SetShrine(hex, Shrine.Ember));
        Assert.Equal(Shrine.Ember, map.ToBoard().Tiles[hex].Shrine);
        Assert.True(map.SetTerrain(hex, Terrain.Rock));
        Assert.Equal(Shrine.Ember, map.Tiles[hex].Shrine); // painting terrain keeps the shrine
        Assert.True(map.SetShrine(hex, Shrine.None));
        Assert.Equal(Shrine.None, map.ToBoard().Tiles[hex].Shrine);
    }
}

