namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class TerrainTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private const int W = 14, Rows = 10;

    /// <summary>
    /// A 14x10 map built through <see cref="BoardLoader.FromJson"/>: flat ground at height 0, with the given
    /// per-hex terrain letters, feature letters and heights. Zones are the full top and bottom rows.
    /// </summary>
    private static Board Map(
        Func<int, int, char>? terrain = null,
        Func<int, int, char>? features = null,
        Func<int, int, int>? heights = null)
    {
        string Grid(Func<int, int, char> at) =>
            "[" + string.Join(",", Enumerable.Range(0, Rows).Select(r =>
                "\"" + new string(Enumerable.Range(0, W).Select(c => at(c, r)).ToArray()) + "\"")) + "]";
        string Zone(int row) => "[" + string.Join(",", Enumerable.Range(0, W).Select(c => $"[{c},{row}]")) + "]";
        var json = $$"""
            {
              "name": "Terrain test",
              "heights": {{Grid((c, r) => (char)('0' + (heights?.Invoke(c, r) ?? 0)))}},
              "terrain": {{Grid((c, r) => terrain?.Invoke(c, r) ?? 'G')}},
              "features": {{Grid((c, r) => features?.Invoke(c, r) ?? '.')}},
              "startZones": [{{Zone(0)}}, {{Zone(Rows - 1)}}]
            }
            """;
        return BoardLoader.FromJson(json);
    }

    private static Func<int, int, char> At(char letter, params (int c, int r)[] hexes) =>
        (c, r) => hexes.Contains((c, r)) ? letter : (letter is 'T' or 'B' or 'M' ? '.' : 'G');

    private static GameState Game(Board board, ulong seed = 1) => TwoPlayer(seed, board);

    private static GameState ActiveTurn(GameState s, PlayerId p, string unit0, string unit1)
    {
        AllOrders(ref s, Three(unit0), Three(unit1));
        EndUntilActive(ref s, p);
        return s;
    }

    // ---------- features block movement ----------

    [Theory]
    [InlineData('T')]
    [InlineData('B')]
    [InlineData('M')]
    public void Feature_BlocksMovementThrough(char feature)
    {
        // a wall of the feature down column 4: nothing past it can be reached
        var board = Map(features: (c, r) => c == 4 ? feature : '.');
        var s = Game(board).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var f = s.Figures[1];
        Assert.False(Movement.CanStep(s, f, H(3, 5), H(4, 5), leapStep: false));
        Assert.False(Movement.CanStep(s, f, H(3, 5), H(4, 5), leapStep: true));
        var reach = Movement.Reachable(s, 1, useLeap: false);
        Assert.NotEmpty(reach);
        Assert.All(reach.Keys, h => Assert.True(h.ToOffsetOddR().col < 4, $"{h} is past the wall"));
        Assert.All(reach.Values, path => Assert.DoesNotContain(path, h => board.Tiles[h].Feature != Feature.None));

        // Leap ignores climbing, not features: Kesh can't leap the wall either
        var leaper = Game(board).Only(1, 6).Place(6, 2, 5).Place(1, 13, 0);
        var leapReach = Movement.Reachable(leaper, 6, useLeap: true);
        Assert.NotEmpty(leapReach);
        Assert.All(leapReach.Keys, h => Assert.True(h.ToOffsetOddR().col < 4, $"{h} is past the wall"));

        // without the wall, the same hexes past column 4 are in reach
        var open = Game(Map()).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        Assert.Contains(H(5, 5), Movement.Reachable(open, 1, useLeap: false).Keys);
    }

    [Fact]
    public void Feature_HexNotReachable()
    {
        foreach (var feature in new[] { 'T', 'B', 'M' })
        {
            var board = Map(features: At(feature, (4, 5)));
            var s = Game(board).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
            Assert.DoesNotContain(H(4, 5), Movement.Reachable(s, 1, useLeap: false).Keys);
            Assert.Contains(H(5, 5), Movement.Reachable(s, 1, useLeap: false).Keys); // around it is fine
            Assert.Null(Movement.Preview(s, 1, H(4, 5), useLeap: false));
            // a leaper can't go there either
            var k = Game(board).Only(1, 6).Place(6, 2, 5).Place(1, 13, 0);
            Assert.DoesNotContain(H(4, 5), Movement.Reachable(k, 6, useLeap: true).Keys);
        }
    }

    // ---------- line of sight ----------

    [Fact]
    public void Feature_BlocksLineOfSight()
    {
        foreach (var feature in new[] { 'T', 'B', 'M' })
        {
            var s = Game(Map(features: At(feature, (4, 5)))).Only(1, 8).Place(8, 2, 5).Place(1, 6, 5);
            Assert.False(LineOfSight.Has(s, H(2, 5), H(6, 5)));
            Assert.False(Combat.CanAttack(s, s.Figures[8], s.Figures[1]));
        }
        var open = Game(Map()).Only(1, 8).Place(8, 2, 5).Place(1, 6, 5);
        Assert.True(LineOfSight.Has(open, H(2, 5), H(6, 5)));
        Assert.True(Combat.CanAttack(open, open.Figures[8], open.Figures[1]));
    }

    [Fact]
    public void Height6Column_BlocksLineOfSight()
    {
        // both endpoints stand at height 5; a height-6 column between them blocks, a height-5 one doesn't
        int Heights(int c, int r, int middle) => r == 5 && (c == 2 || c == 6) ? 5 : (r == 5 && c == 4 ? middle : 0);
        var s = Game(Map(heights: (c, r) => Heights(c, r, 6))).Only(1, 8).Place(8, 2, 5).Place(1, 6, 5);
        Assert.False(LineOfSight.Has(s, H(2, 5), H(6, 5)));
        Assert.False(Combat.CanAttack(s, s.Figures[8], s.Figures[1]));
        var lower = Game(Map(heights: (c, r) => Heights(c, r, 5))).Only(1, 8).Place(8, 2, 5).Place(1, 6, 5);
        Assert.True(LineOfSight.Has(lower, H(2, 5), H(6, 5)));
    }

    // ---------- ice ----------

    [Fact]
    public void Ice_DefenderLosesOneDie()
    {
        var s = Game(Map(terrain: At('I', (5, 5)))).Only(1, 6).Place(1, 5, 5).Place(6, 6, 5);
        var mods = Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]);
        Assert.Equal(new[] { new DiceModifier(ModifierKind.Base, 4), new DiceModifier(ModifierKind.Terrain, -1) }, mods);
        Assert.Equal(3, Combat.DefenseDice(s, s.Figures[6], s.Figures[1]));
        Assert.Equal(mods.Sum(m => m.Dice), Combat.DefenseDice(s, s.Figures[6], s.Figures[1]));
    }

    [Fact]
    public void Ice_DefenseNeverBelowZero()
    {
        // a 1-defense skirmisher on ice, attacked by Halveth, rolls no defense dice
        var s = Game(Map(terrain: At('I', (5, 5)))).Only(1, 8, 9).Place(8, 5, 5).Place(1, 6, 5).Place(9, 13, 9);
        Assert.Equal(0, Combat.DefenseModifiers(s, s.Figures[1], s.Figures[8]).Sum(m => m.Dice));
        Assert.Equal(0, Combat.DefenseDice(s, s.Figures[1], s.Figures[8]));

        // a 0-defense card on ice sums to -1 but still rolls 0
        var zero = s with { Cards = s.Cards.SetItem("ashmark_skirmishers", s.Cards["ashmark_skirmishers"] with { Defense = 0 }) };
        Assert.Equal(-1, Combat.DefenseModifiers(zero, zero.Figures[1], zero.Figures[8]).Sum(m => m.Dice));
        Assert.Equal(0, Combat.DefenseDice(zero, zero.Figures[1], zero.Figures[8]));

        // the attack resolves through the rules with an empty defense roll
        var g = ActiveTurn(Game(Map(terrain: At('I', (5, 5)))), P(0), "warden_halveth", "kesh_brokenchain")
            .Only(1, 8, 9).Place(8, 5, 5).Place(1, 6, 5).Place(9, 13, 9).FaceToward(1, H(5, 5)).FaceToward(8, H(6, 5));
        var events = Do(ref g, new AttackFigure(P(0), 1, 8));
        Assert.Empty(events.OfType<AttackResolved>().Single().DefenseFaces);
    }

    [Fact]
    public void Ice_AttackerOnIce_NoEffect()
    {
        var ice = Game(Map(terrain: At('I', (6, 5)))).Only(1, 6).Place(1, 5, 5).Place(6, 6, 5);
        var ground = Game(Map()).Only(1, 6).Place(1, 5, 5).Place(6, 6, 5);
        Assert.Equal(Combat.AttackModifiers(ground, ground.Figures[6], ground.Figures[1]), Combat.AttackModifiers(ice, ice.Figures[6], ice.Figures[1]));
        Assert.Equal(Combat.DefenseModifiers(ground, ground.Figures[6], ground.Figures[1]), Combat.DefenseModifiers(ice, ice.Figures[6], ice.Figures[1]));
        Assert.DoesNotContain(Combat.DefenseModifiers(ice, ice.Figures[6], ice.Figures[1]), m => m.Kind == ModifierKind.Terrain);
    }

    // ---------- falling ----------

    /// <summary>Halveth alone (vs. a far-off Kesh), standing on a column of <paramref name="startHeight"/> in flat ground.</summary>
    private static GameState OnColumn(int startHeight, ulong seed = 1, string unit = "warden_halveth", int figure = 1) =>
        ActiveTurn(Game(Map(heights: (c, r) => (c, r) == (2, 5) ? startHeight : 0), seed), P(0), unit, "kesh_brokenchain")
            .Only(figure, 6).Place(figure, 2, 5).Place(6, 13, 0);

    [Theory]
    [InlineData(3, 1)]
    [InlineData(4, 2)]
    [InlineData(5, 3)]
    [InlineData(6, 3)] // capped
    public void Fall_PastSafeDrop_RollsOneDiePerExtraLevel(int height, int dice)
    {
        Assert.Equal(dice, Movement.FallDice(height, 0));
        var s = OnColumn(height);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(3, 5), false));
        var fell = Assert.Single(events.OfType<FigureFell>());
        Assert.Equal(1, fell.FigureId);
        Assert.Equal(H(3, 5), fell.At);
        Assert.Equal(height, fell.Levels);
        Assert.Equal(dice, fell.Faces.Count);
        Assert.Equal(Dice.Blades(fell.Faces), fell.Wounds);
        Assert.Equal(fell.Wounds, s.Figures[1].Wounds);
        Assert.Equal(H(3, 5), s.Figures[1].Hex);
        Assert.IsType<FigureMoved>(events[0]); // the figure reaches the hex before it lands hard
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    public void Fall_WithinSafeDrop_NoRoll(int height)
    {
        Assert.Equal(0, Movement.FallDice(height, 0));
        var s = OnColumn(height);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(3, 5), false));
        Assert.Empty(events.OfType<FigureFell>());
        Assert.Equal(0, s.Figures[1].Wounds);
    }

    [Fact]
    public void Fall_GoingUp_NeverFalls() => Assert.Equal(0, Movement.FallDice(0, 6));

    [Fact]
    public void Fall_KillsFigure_MoveStopsThere()
    {
        bool sawKill = false, sawSurvive = false;
        for (ulong seed = 1; seed < 200 && !(sawKill && sawSurvive); seed++)
        {
            // a 1-life sentinel jumps off a height-6 column and keeps going to (5,5)
            var s = OnColumn(6, seed, "gaol_sentinels", 3);
            var events = Do(ref s, new MoveFigure(P(0), 3, H(5, 5), false));
            var fell = events.OfType<FigureFell>().Single();
            if (fell.Wounds > 0)
            {
                sawKill = true;
                Assert.False(s.Figures.ContainsKey(3));
                Assert.IsType<FigureMoved>(Assert.Single(events, e => e is FigureMoved));
                Assert.Contains(events, e => e is FigureDestroyed);
            }
            else
            {
                sawSurvive = true;
                Assert.Equal(H(5, 5), s.Figures[3].Hex);
                Assert.Equal(2, events.OfType<FigureMoved>().Count()); // before and after the landing
            }
        }
        Assert.True(sawKill && sawSurvive, "expected seeds with both a deadly and a safe landing");
    }

    [Fact]
    public void Fall_Preview_CountsFallDice()
    {
        var s = OnColumn(6);
        Assert.Equal(3, Movement.Preview(s, 1, H(3, 5), useLeap: false)!.FallDice);
        Assert.Equal(0, Movement.Preview(OnColumn(2), 1, H(3, 5), useLeap: false)!.FallDice);
    }

    [Fact]
    public void Fall_PathPrefersTheGentlerDescent()
    {
        // From a height-4 column, any destination two steps away can be reached through a height-2 ledge
        // (two safe drops) instead of a straight jump (2 fall dice); the move takes the ledge.
        var start = H(2, 5);
        var dest = start.Neighbors().SelectMany(n => n.Neighbors()).First(h => h.DistanceTo(start) == 2
            && h.Neighbors().Count(n => n.DistanceTo(start) == 1) == 2);
        var ledge = dest.Neighbors().Where(n => n.DistanceTo(start) == 1).OrderBy(n => n.Q).ThenBy(n => n.R).Last();
        var board = Map(heights: (c, r) => Hex.FromOffsetOddR(c, r) == start ? 4 : Hex.FromOffsetOddR(c, r) == ledge ? 2 : 0);
        var s = ActiveTurn(Game(board), P(0), "warden_halveth", "kesh_brokenchain").Only(1, 6).Place(1, start).Place(6, 13, 0);
        var preview = Movement.Preview(s, 1, dest, useLeap: false)!;
        Assert.Equal(new[] { ledge, dest }, preview.Path);
        Assert.Equal(0, preview.FallDice);
    }

    // ---------- lava ----------

    [Fact]
    public void Lava_EndMoveOnLava_OneWound()
    {
        var s = ActiveTurn(Game(Map(terrain: At('L', (4, 5)))), P(0), "warden_halveth", "kesh_brokenchain")
            .Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(4, 5), false));
        Assert.Equal(new[] { typeof(FigureMoved), typeof(FigureTurned), typeof(TerrainWounded), typeof(FigureWounded) }, events.Select(e => e.GetType()));
        Assert.Equal(new TerrainWounded(1, Terrain.Lava), events[2]);
        Assert.Equal(new FigureWounded(1, Constants.LavaWounds, 5 - Constants.LavaWounds), events[3]);
        Assert.Equal(1, s.Figures[1].Wounds);
        Assert.Equal(H(4, 5), s.Figures[1].Hex);
    }

    [Fact]
    public void Lava_PassThrough_NoWound()
    {
        // a lava river down column 3: the move to (4,5) has to cross it
        var board = Map(terrain: (c, r) => c == 3 ? 'L' : 'G');
        var s = ActiveTurn(Game(board), P(0), "warden_halveth", "kesh_brokenchain")
            .Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(4, 5), false));
        var moved = Assert.Single(events.OfType<FigureMoved>());
        Assert.Contains(moved.Path, h => board.Tiles[h].Terrain == Terrain.Lava);
        Assert.Empty(events.OfType<TerrainWounded>());
        Assert.Empty(events.OfType<FigureWounded>());
        Assert.Equal(0, s.Figures[1].Wounds);
    }

    [Fact]
    public void Lava_KillsLastFigure_EndsGame()
    {
        var s = ActiveTurn(Game(Map(terrain: At('L', (4, 5)))), P(0), "gaol_sentinels", "kesh_brokenchain")
            .Only(3, 6).Place(3, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 3, H(4, 5), false));
        Assert.Equal(
            new GameEvent[]
            {
                new FigureMoved(3, events.OfType<FigureMoved>().Single().Path),
                new FigureTurned(3, events.OfType<FigureTurned>().Single().Facing, null),
                new TerrainWounded(3, Terrain.Lava),
                new FigureWounded(3, 1, 0),
                new FigureDestroyed(3),
                new PlayerEliminated(P(0)),
                new GameEnded(new TeamId(1), false),
            },
            events);
        Assert.Equal(Phase.GameOver, s.Phase);
        Assert.Equal(new TeamId(1), s.WinningTeam);
        Assert.False(s.Figures.ContainsKey(3));
        Reject(s, new EndActivation(P(0)));
    }

    [Fact]
    public void Lava_MoverKilledByStrike_NoLavaEvent()
    {
        bool sawKill = false, sawSurvive = false;
        for (ulong seed = 1; seed < 200 && !(sawKill && sawSurvive); seed++)
        {
            // a 1-life sentinel next to Kesh steps away onto lava: Kesh's disengage strike resolves first
            var s = ActiveTurn(Game(Map(terrain: At('L', (3, 5))), seed), P(0), "gaol_sentinels", "kesh_brokenchain")
                .Only(3, 4, 6).Place(3, 5, 5).Place(6, 6, 5).Place(4, 0, 0).FaceToward(6, H(5, 5));
            var events = Do(ref s, new MoveFigure(P(0), 3, H(3, 5), false));
            var strike = events.OfType<DisengageStruck>().Single();
            if (strike.Wounds > 0)
            {
                sawKill = true;
                Assert.False(s.Figures.ContainsKey(3));
                Assert.Empty(events.OfType<TerrainWounded>());
                Assert.Single(events.OfType<FigureDestroyed>());
                Assert.IsType<FigureDestroyed>(events[^1]);
            }
            else
            {
                sawSurvive = true;
                Assert.Equal(new TerrainWounded(3, Terrain.Lava), events[^3]);
                Assert.Equal(new FigureWounded(3, 1, 0), events[^2]);
                Assert.Equal(new FigureDestroyed(3), events[^1]);
            }
        }
        Assert.True(sawKill && sawSurvive, "expected seeds with both a killing and a missed strike");
    }

    [Fact]
    public void Pull_OntoLava_WoundsOnce()
    {
        bool sawLethal = false, sawSurvive = false;
        for (ulong seed = 1; seed < 400 && !(sawLethal && sawSurvive); seed++)
        {
            // Orra pulls Kesh from (6,5) to (5,5), which is lava
            var s = ActiveTurn(Game(Map(terrain: At('L', (5, 5))), seed), P(0), "chainspeaker_orra", "kesh_brokenchain")
                .Only(2, 6, 7).Place(2, 2, 5).Place(6, 6, 5).Place(7, 13, 9);
            bool lethal = seed % 2 == 0;
            if (lethal) s = s with { Figures = s.Figures.SetItem(6, s.Figures[6] with { Wounds = 4 }) }; // 2 life left
            var events = Do(ref s, new AttackFigure(P(0), 2, 6));
            if (events.OfType<AttackResolved>().Single().Wounds != 1) continue;

            var tail = events.SkipWhile(e => e is not FigurePulled).ToList();
            Assert.Equal(new FigurePulled(6, H(6, 5), H(5, 5)), tail[0]);
            Assert.Equal(new TerrainWounded(6, Terrain.Lava), tail[1]);
            Assert.Single(events.OfType<TerrainWounded>());
            if (lethal)
            {
                sawLethal = true;
                Assert.Equal(new GameEvent[] { tail[0], tail[1], new FigureWounded(6, 1, 0), new FigureDestroyed(6) }, tail);
                Assert.Single(events.OfType<FigureDestroyed>());
                Assert.False(s.Figures.ContainsKey(6));
                Assert.NotEqual(Phase.GameOver, s.Phase); // Vell still stands
            }
            else
            {
                sawSurvive = true;
                Assert.Equal(new GameEvent[] { tail[0], tail[1], new FigureWounded(6, 1, 4) }, tail);
                Assert.Equal(2, s.Figures[6].Wounds);
                Assert.Equal(H(5, 5), s.Figures[6].Hex);
            }
        }
        Assert.True(sawLethal && sawSurvive, "expected 1-wound attacks for both cases");
    }

    [Fact]
    public void DragDown_SkipsFeatureHexes()
    {
        // Orra at (3,1), Kesh at (6,5): (5,5) and (6,4) are both one step closer; (5,5) wins the tie on open ground.
        // The line of sight runs through (6,4), not (5,5), so a tree on (5,5) doesn't stop the attack.
        var open = Game(Map()).Only(2, 6, 7).Place(2, 3, 1).Place(6, 6, 5).Place(7, 13, 9);
        Assert.Equal(H(5, 5), Abilities.DragDownDestination(open, open.Figures[2], open.Figures[6]));

        var board = Map(features: At('T', (5, 5)));
        var s = Game(board).Only(2, 6, 7).Place(2, 3, 1).Place(6, 6, 5).Place(7, 13, 9);
        Assert.True(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
        Assert.Equal(H(6, 4), Abilities.DragDownDestination(s, s.Figures[2], s.Figures[6])); // the next open hex

        // with the other closer hex occupied as well, there is nowhere to pull to
        var blocked = s.Place(7, 6, 4);
        Assert.Null(Abilities.DragDownDestination(blocked, blocked.Figures[2], blocked.Figures[6]));

        // a real wounding attack pulls Kesh to (6,4), never into the tree
        for (ulong seed = 1; seed < 200; seed++)
        {
            var g = ActiveTurn(Game(board, seed), P(0), "chainspeaker_orra", "kesh_brokenchain")
                .Only(2, 6, 7).Place(2, 3, 1).Place(6, 6, 5).Place(7, 13, 9);
            var events = Do(ref g, new AttackFigure(P(0), 2, 6));
            if (events.OfType<AttackResolved>().Single().Wounds == 0) continue;
            Assert.Equal(new FigurePulled(6, H(6, 5), H(6, 4)), events.OfType<FigurePulled>().Single());
            Assert.Equal(H(6, 4), g.Figures[6].Hex);
            Assert.All(g.Figures.Values, f => Assert.Equal(Feature.None, board.Tiles[f.Hex].Feature));
            return;
        }
        Assert.Fail("no wounding attack found");
    }

    // ---------- move preview ----------

    [Fact]
    public void Preview_EndsOnLava_Flag()
    {
        var s = Game(Map(terrain: (c, r) => (c, r) is (4, 5) or (3, 5) ? 'L' : 'G')).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        Assert.True(Movement.Preview(s, 1, H(4, 5), useLeap: false)!.EndsOnLava);
        Assert.False(Movement.Preview(s, 1, H(5, 5), useLeap: false)!.EndsOnLava);

        // with Leap too
        var k = Game(Map(terrain: At('L', (4, 5)))).Only(1, 6).Place(6, 2, 5).Place(1, 13, 0);
        Assert.True(Movement.Preview(k, 6, H(4, 5), useLeap: true)!.EndsOnLava);
        Assert.False(Movement.Preview(k, 6, H(5, 5), useLeap: true)!.EndsOnLava);
    }
}
