namespace Tactics.Net.Tests;

internal static class TestData
{
    public static string Path(params string[] parts) =>
        System.IO.Path.Combine(new[] { AppContext.BaseDirectory, "data" }.Concat(parts).ToArray());

    public static string Read(params string[] parts) => File.ReadAllText(Path(parts));

    public static IReadOnlyDictionary<string, UnitCard> Cards => CardLoader.FromJson(Read("cards.json"));
    public static IReadOnlyDictionary<string, Army> Armies => ArmyLoader.FromJson(Read("armies.json"));
}
