using System.Globalization;
using System.Text.Json;
using Replays;
using Tactics.Ai;
using Tactics.Rules;

// Replay recorder: plays seeded AI matches and turn drafts and writes every command with its events as JSON, so the
// TypeScript rules port can replay them and must reach identical events and final state.
// Usage: dotnet run --project tools/Replays -c Release -- --out web/packages/rules/test/replays [--compact]
// Output is deterministic: the same data set always gives byte-identical files.

// --print-rng: the first 10 values of new Rng(42).NextInt(6), chained, plus the raw SplitMix64 output for state 0 (checked
// by the TypeScript numbers test).
if (args.Contains("--print-rng"))
{
    ulong z = 0UL + 0x9E3779B97F4A7C15UL;
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBUL;
    Console.WriteLine($"raw0 0x{z ^ (z >> 31):X16}");
    var rng = new Rng(42);
    for (int i = 0; i < 10; i++)
    {
        (int v, rng) = rng.NextInt(6);
        Console.WriteLine(v);
    }
    return 0;
}

string? outDir = null;
bool compact = false;
for (int a = 0; a < args.Length; a++)
{
    switch (args[a])
    {
        case "--out" when a + 1 < args.Length: outDir = args[++a]; break;
        case "--compact": compact = true; break;
        default:
            Console.Error.WriteLine("Usage: Replays --out DIR [--compact]");
            return 1;
    }
}
if (outDir is null) { Console.Error.WriteLine("Usage: Replays --out DIR [--compact]"); return 1; }
Directory.CreateDirectory(outDir);
// Start from an empty folder so a changed configuration leaves no stale files behind.
foreach (var old in Directory.GetFiles(outDir, "*.json")) File.Delete(old);

string root = FindRepoRoot();
string Data(params string[] parts) => File.ReadAllText(Path.Combine(new[] { root, "data" }.Concat(parts).ToArray()));
var cards = CardLoader.FromJson(Data("cards.json"));
var presets = ArmyLoader.FromJson(Data("armies.json"));
var boards = new Dictionary<string, Board>
{
    ["ridge"] = BoardLoader.FromJson(Data("maps", "ridge.json")),
    ["emberfrost"] = BoardLoader.FromJson(Data("maps", "emberfrost.json")),
};

const ulong BaseSeed = 1_000_000UL;
const int SeedsPerConfig = 4;
int written = 0;

// --- 48 matches: map x players x draft style x 4 seeds ---
int g = 0;
foreach (var map in new[] { "ridge", "emberfrost" })
{
    int twoPlayerCount = 0;
    foreach (int players in new[] { 2, 3, 4 })
        foreach (var style in new[] { DraftStyle.Copies, DraftStyle.OnePerArmy })
            for (int k = 0; k < SeedsPerConfig; k++)
            {
                g++;
                ulong seed = BaseSeed + (ulong)g;
                var board = boards[map];
                // One game per map is cut to 6 rounds so the round limit ends it (3 players, Copies, first seed).
                int rounds = players == 3 && style == DraftStyle.Copies && k == 0 ? 6 : 12;
                // Every 4th 2-player match on a map uses the two preset armies.
                bool usePresets = players == 2 && twoPlayerCount++ % 4 == 3;
                // One 4-player game per map is 2v2 (Copies, second seed); the rest are free-for-all.
                bool teams = players == 4 && style == DraftStyle.Copies && k == 1;
                var rules = new MatchRules(rounds, Constants.ArmyPointBudget, style);
                string name = $"{map}-{players}p-{style.ToString().ToLowerInvariant()}-{g:D3}";
                Write(name, RecordMatch(name, map, board, players, rules, seed, g, usePresets, teams));
            }
}

// --- 6 turn drafts (OnePerMatch): 2, 3 and 4 seats, two seeds each, on ridge ---
int d = 0;
foreach (int seats in new[] { 2, 3, 4 })
    for (int k = 0; k < 2; k++)
    {
        d++;
        ulong seed = BaseSeed + 500UL + (ulong)d;
        string name = $"draft-{seats}p-{seed}";
        Write(name, RecordDraft(name, boards["ridge"], seats, seed));
    }

Console.WriteLine($"Wrote {written} replays to {outDir}");
return 0;

void Write(string name, string json)
{
    File.WriteAllText(Path.Combine(outDir, name + ".json"), json, new System.Text.UTF8Encoding(false));
    written++;
}

string RecordMatch(string name, string map, Board board, int players, MatchRules rules, ulong seed, int index, bool usePresets, bool teams)
{
    var armies = new SortedDictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
    var armyDefs = new Dictionary<string, Army>();
    var slots = new List<PlayerSlot>();
    for (int seat = 0; seat < players; seat++)
    {
        int zone = (seat + index) % players; // seats rotate zones from game to game
        string armyId;
        if (usePresets)
        {
            armyId = seat == 0 ? "ironbound" : "unfettered";
            if (index % 2 == 0) armyId = seat == 0 ? "unfettered" : "ironbound";
            armies[armyId] = presets[armyId].CardIds;
            armyDefs[armyId] = presets[armyId];
        }
        else
        {
            var ids = ArmyDrafter.Choose(cards, rules.ArmyPoints, board.StartZones[zone].Count, seed * 16 + (ulong)seat, rules.DraftStyle);
            if (ids.Count == 0) throw new InvalidOperationException($"Drafter found no valid army for {name} seat {seat}.");
            armyId = $"draft-{seat}";
            armies[armyId] = ids;
            armyDefs[armyId] = new Army(armyId, $"Draft {seat}", ids);
        }
        slots.Add(new PlayerSlot(new PlayerId(seat), new TeamId(teams ? seat % 2 : seat), armyId, zone));
    }

    var start = GameSetup.Create(board, cards, armyDefs, slots, seed, rules);
    var agents = slots.ToDictionary(s => s.Id, s => (IAgent)new GreedyAgent(seed * 10 + (ulong)s.Id.Index));
    var steps = new List<(Command Command, IReadOnlyList<GameEvent> Events)>();
    var s = start;
    while (s.Phase != Phase.GameOver)
    {
        PlayerId p = s.Phase == Phase.AssignOrders
            ? s.Players.Select(x => x.Id).First(id => !s.IsEliminated(id) && !s.Orders.ContainsKey(id))
            : s.ActivePlayer;
        var command = agents[p].Decide(PlayerView.For(s, p), p);
        var result = GameRules.Apply(s, command);
        if (!result.Ok) throw new InvalidOperationException($"{name}: illegal command {command}: {result.Error}");
        steps.Add((command, result.Events));
        s = result.State;
        if (steps.Count > 5000) throw new InvalidOperationException($"{name} exceeded 5000 commands.");
    }

    return ReplayJson.Build(w =>
    {
        w.WriteStartObject();
        w.WriteNumber("format", 1);
        w.WriteString("kind", "match");
        w.WriteString("name", name);
        w.WriteString("seed", seed.ToString(CultureInfo.InvariantCulture));
        w.WriteString("map", map);
        w.WritePropertyName("rules");
        WriteRules(w, rules);
        w.WritePropertyName("slots");
        w.WriteStartArray();
        foreach (var slot in slots)
        {
            w.WriteStartObject();
            w.WriteNumber("id", slot.Id.Index);
            w.WriteNumber("team", slot.Team.Index);
            w.WriteString("armyId", slot.ArmyId);
            w.WriteNumber("startZone", slot.StartZone);
            w.WriteEndObject();
        }
        w.WriteEndArray();
        w.WritePropertyName("armies");
        ReplayJson.WriteValue(w, armies);
        w.WritePropertyName("steps");
        w.WriteStartArray();
        foreach (var (command, events) in steps)
        {
            w.WriteStartObject();
            w.WritePropertyName("command");
            ReplayJson.WriteValue(w, command);
            w.WritePropertyName("events");
            ReplayJson.WriteValue(w, events);
            w.WriteEndObject();
        }
        w.WriteEndArray();
        w.WritePropertyName("final");
        w.WriteStartObject();
        w.WriteNumber("round", s.Round);
        w.WriteString("phase", s.Phase.ToString());
        w.WritePropertyName("winningTeam");
        ReplayJson.WriteValue(w, s.WinningTeam);
        w.WriteBoolean("isDraw", s.IsDraw);
        w.WriteString("rng", s.Rng.State.ToString(CultureInfo.InvariantCulture));
        w.WritePropertyName("figures");
        w.WriteStartArray();
        foreach (var f in s.Figures.Values.OrderBy(f => f.Id))
        {
            w.WriteStartObject();
            w.WriteNumber("id", f.Id);
            w.WriteString("unitId", f.UnitId);
            w.WritePropertyName("hex");
            ReplayJson.WriteValue(w, f.Hex);
            w.WritePropertyName("tail");
            ReplayJson.WriteValue(w, f.Tail);
            w.WriteNumber("wounds", f.Wounds);
            w.WriteNumber("facing", f.Facing);
            w.WriteEndObject();
        }
        w.WriteEndArray();
        w.WriteEndObject();
        w.WriteEndObject();
    }, !compact);
}

string RecordDraft(string name, Board board, int seatCount, ulong seed)
{
    var rules = new MatchRules(12, Constants.ArmyPointBudget, DraftStyle.OnePerMatch);
    var seats = Enumerable.Range(0, seatCount).Select(i => new DraftSeat(i, board.StartZones[i].Count)).ToList();
    var session = DraftSession.Start(cards, rules, seats, seed);
    var steps = new List<Command2>();
    int n = 0;
    while (!session.Done)
    {
        int seat = session.Turn!.Value;
        string? pick = TurnDraftPicker.Choose(session, seat, seed * 100 + (ulong)n++);
        var (next, error) = pick is null ? session.Pass(seat) : session.Pick(seat, pick);
        if (error is not null) throw new InvalidOperationException($"{name}: {error}");
        steps.Add(new Command2(seat, pick));
        session = next;
    }

    return ReplayJson.Build(w =>
    {
        w.WriteStartObject();
        w.WriteNumber("format", 1);
        w.WriteString("kind", "draft");
        w.WriteString("name", name);
        w.WriteString("seed", seed.ToString(CultureInfo.InvariantCulture));
        w.WritePropertyName("rules");
        WriteRules(w, rules);
        w.WritePropertyName("pool");
        ReplayJson.WriteValue(w, cards.Keys.OrderBy(k => k, StringComparer.Ordinal).ToList());
        w.WritePropertyName("seats");
        w.WriteStartArray();
        foreach (var seat in seats)
        {
            w.WriteStartObject();
            w.WriteNumber("seat", seat.Seat);
            w.WriteNumber("zoneSize", seat.ZoneSize);
            w.WriteEndObject();
        }
        w.WriteEndArray();
        w.WritePropertyName("steps");
        w.WriteStartArray();
        foreach (var st in steps)
        {
            w.WriteStartObject();
            w.WritePropertyName("command");
            w.WriteStartObject();
            w.WriteString("type", st.CardId is null ? "DraftPass" : "DraftPick");
            w.WriteNumber("seat", st.Seat);
            if (st.CardId is not null) w.WriteString("cardId", st.CardId);
            w.WriteEndObject();
            w.WriteEndObject();
        }
        w.WriteEndArray();
        w.WritePropertyName("final");
        w.WriteStartObject();
        w.WritePropertyName("order");
        ReplayJson.WriteValue(w, session.Order);
        w.WritePropertyName("picks");
        w.WriteStartObject();
        foreach (var seat in seats)
        {
            w.WritePropertyName(seat.Seat.ToString(CultureInfo.InvariantCulture));
            ReplayJson.WriteValue(w, session.PicksOf(seat.Seat));
        }
        w.WriteEndObject();
        // The full log, automatic passes included, for checking the port reproduces them.
        w.WritePropertyName("log");
        w.WriteStartArray();
        foreach (var act in session.Log)
        {
            w.WriteStartObject();
            w.WriteNumber("seat", act.Seat);
            w.WritePropertyName("cardId");
            ReplayJson.WriteValue(w, act.CardId);
            w.WriteEndObject();
        }
        w.WriteEndArray();
        w.WriteEndObject();
        w.WriteEndObject();
    }, !compact);
}

static void WriteRules(Utf8JsonWriter w, MatchRules rules)
{
    w.WriteStartObject();
    w.WriteNumber("rounds", rules.Rounds);
    w.WriteNumber("armyPoints", rules.ArmyPoints);
    w.WriteString("draftStyle", rules.DraftStyle.ToString());
    w.WriteEndObject();
}

static string FindRepoRoot()
{
    foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
        for (var dir = new DirectoryInfo(start); dir != null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "HexTactics.sln"))) return dir.FullName;
    throw new DirectoryNotFoundException("Could not find HexTactics.sln above the working directory or the tool's folder.");
}

internal sealed record Command2(int Seat, string? CardId);
