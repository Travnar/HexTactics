using System.Globalization;
using Tactics.Ai;
using Tactics.Rules;

// Balance simulator: plays seeded 1v1 AI-vs-AI games on Chainridge and reports per-card and preset win rates.
// Usage: dotnet run --project tools/Balance -c Release -- --games N --seed S
// Output is plain text and deterministic for a given seed and data set.

int games = 400;
ulong seed = 1;
for (int a = 0; a < args.Length; a++)
{
    switch (args[a])
    {
        case "--games" when a + 1 < args.Length: games = int.Parse(args[++a], CultureInfo.InvariantCulture); break;
        case "--seed" when a + 1 < args.Length: seed = ulong.Parse(args[++a], CultureInfo.InvariantCulture); break;
        default:
            Console.Error.WriteLine("Usage: Balance --games N --seed S");
            return 1;
    }
}
if (games < 1) { Console.Error.WriteLine("--games must be at least 1."); return 1; }

string root = FindRepoRoot();
string Data(params string[] parts) => File.ReadAllText(Path.Combine(new[] { root, "data" }.Concat(parts).ToArray()));
var cards = CardLoader.FromJson(Data("cards.json"));
var presets = ArmyLoader.FromJson(Data("armies.json"));
var board = BoardLoader.FromJson(Data("maps", "ridge.json"));
int budget = Constants.ArmyPointBudget;
const int HeadToHeadPerSide = 100;

// Seed layout: drafted game i uses seed*1_000_000 + i + 1; preset game k uses seed*1_000_000 + 500_000 + k + 1.
ulong baseSeed = checked(seed * 1_000_000UL);

// --- (a) drafted games ---
var drafted = new DraftedGame[games];
Parallel.For(0, games, i =>
{
    ulong gameSeed = baseSeed + (ulong)i + 1;
    var armies = new Dictionary<string, Army>();
    var ids = new IReadOnlyList<string>[2];
    var slots = new PlayerSlot[2];
    for (int seat = 0; seat < 2; seat++)
    {
        // Seats alternate zones: in even games seat 0 starts in zone 0, in odd games in zone 1.
        int zone = (seat + i) % 2;
        ids[seat] = ArmyDrafter.Choose(cards, budget, board.StartZones[zone].Count, gameSeed * 2 + (ulong)seat);
        if (ids[seat].Count == 0) throw new InvalidOperationException($"Drafter found no valid army for game {i} seat {seat}.");
        armies[$"draft-{seat}"] = new Army($"draft-{seat}", $"Draft {seat}", ids[seat]);
        slots[seat] = new PlayerSlot(new PlayerId(seat), new TeamId(seat), $"draft-{seat}", zone);
    }
    drafted[i] = new DraftedGame(ids, Play(board, cards, armies, slots, gameSeed));
});

// --- (b) preset head-to-head ---
var presetGames = new int?[2 * HeadToHeadPerSide]; // winner as "ironbound seat" result: 1 ironbound, 0 unfettered, null draw
Parallel.For(0, presetGames.Length, k =>
{
    ulong gameSeed = baseSeed + 500_000UL + (ulong)k + 1;
    bool ironFirst = k < HeadToHeadPerSide;
    string a0 = ironFirst ? "ironbound" : "unfettered", a1 = ironFirst ? "unfettered" : "ironbound";
    var slots = new[]
    {
        new PlayerSlot(new PlayerId(0), new TeamId(0), a0, 0),
        new PlayerSlot(new PlayerId(1), new TeamId(1), a1, 1),
    };
    int? winnerSeat = Play(board, cards, presets, slots, gameSeed);
    presetGames[k] = winnerSeat is null ? null : (winnerSeat == 0) == ironFirst ? 1 : 0;
});

// --- report ---
var inv = CultureInfo.InvariantCulture;
string Pct(double score, int n) => n == 0 ? "   -  " : (100.0 * score / n).ToString("0.0", inv).PadLeft(5) + "%";

Console.WriteLine($"HexTactics balance: {games} drafted games, seed {seed}, budget {budget}, board {board.Name}");
Console.WriteLine("Win rate counts a win as 1, a draw as 1/2, a loss as 0, per army (each game has two armies).");
Console.WriteLine();
Console.WriteLine("Card                   Cost  Armies  WinIncl  WinExcl");
foreach (var card in cards.Values.OrderBy(c => c.Id, StringComparer.Ordinal))
{
    int inN = 0, outN = 0;
    double inScore = 0, outScore = 0;
    foreach (var g in drafted)
        for (int seat = 0; seat < 2; seat++)
        {
            double score = g.WinnerSeat is null ? 0.5 : g.WinnerSeat == seat ? 1 : 0;
            if (g.Ids[seat].Contains(card.Id)) { inN++; inScore += score; }
            else { outN++; outScore += score; }
        }
    Console.WriteLine($"{card.Id,-22} {card.Points,4}  {inN,6}  {Pct(inScore, inN),7}  {Pct(outScore, outN),7}");
}
int draftedDraws = drafted.Count(g => g.WinnerSeat is null);
int seat0Wins = drafted.Count(g => g.WinnerSeat == 0);
Console.WriteLine();
Console.WriteLine($"Drafted games: seat 0 wins {seat0Wins}, seat 1 wins {games - seat0Wins - draftedDraws}, draws {draftedDraws}");

int ironWins = presetGames.Count(r => r == 1), unfWins = presetGames.Count(r => r == 0), presetDraws = presetGames.Count(r => r is null);
Console.WriteLine();
Console.WriteLine($"Presets head-to-head ({HeadToHeadPerSide} games each seat order):");
Console.WriteLine($"  ironbound  {Draft.Cost(cards, presets["ironbound"].CardIds),4} pts  wins {ironWins,3}  win rate {Pct(ironWins + presetDraws / 2.0, presetGames.Length)}");
Console.WriteLine($"  unfettered {Draft.Cost(cards, presets["unfettered"].CardIds),4} pts  wins {unfWins,3}  win rate {Pct(unfWins + presetDraws / 2.0, presetGames.Length)}");
Console.WriteLine($"  draws {presetDraws}");
Console.WriteLine();
int allGames = games + presetGames.Length;
Console.WriteLine($"Draw rate: {Pct(draftedDraws + presetDraws, allGames)} ({draftedDraws + presetDraws} of {allGames} games)");
return 0;

static int? Play(Board board, IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyDictionary<string, Army> armies,
    IReadOnlyList<PlayerSlot> slots, ulong gameSeed)
{
    var start = GameSetup.Create(board, cards, armies, slots, gameSeed);
    var agents = slots.ToDictionary(s => s.Id, s => (IAgent)new GreedyAgent(gameSeed * 10 + (ulong)s.Id.Index));
    var final = MatchRunner.Run(start, agents).Final;
    if (final.WinningTeam is not { } team) return null;
    return slots.First(s => s.Team == team).Id.Index;
}

static string FindRepoRoot()
{
    foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
        for (var dir = new DirectoryInfo(start); dir != null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "HexTactics.sln"))) return dir.FullName;
    throw new DirectoryNotFoundException("Could not find HexTactics.sln above the working directory or the tool's folder.");
}

internal sealed record DraftedGame(IReadOnlyList<string>[] Ids, int? WinnerSeat);
