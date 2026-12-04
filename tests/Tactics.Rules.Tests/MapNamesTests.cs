namespace Tactics.Rules.Tests;

public class MapNamesTests
{
    private static readonly string[] BuiltIn = { "ridge", "emberfrost" };

    [Theory]
    [InlineData("My Map!", "my-map")]
    [InlineData("../evil", "evil")]
    [InlineData("../../evil", "evil")]
    [InlineData(@"..\evil", "evil")]
    [InlineData("/etc/passwd", "etc-passwd")]
    [InlineData(@"C:\x\y", "c-x-y")]
    [InlineData("a/b\\c:d", "a-b-c-d")]
    [InlineData("  Frost  Pass 2 ", "frost-pass-2")]
    public void Slug_SeparatorsAndDots_StayInOneFileName(string name, string expected)
    {
        string slug = MapNames.Slug(name, BuiltIn);
        Assert.Equal(expected, slug);
        Assert.Matches("^[a-z0-9]+(-[a-z0-9]+)*$", slug);
    }

    [Theory]
    [InlineData("Con", "con-1")]
    [InlineData("PRN", "prn-1")]
    [InlineData("aux", "aux-1")]
    [InlineData("Nul", "nul-1")]
    [InlineData("com1", "com1-1")]
    [InlineData("LPT9", "lpt9-1")]
    public void Slug_WindowsReservedName_GetsSuffix(string name, string expected) =>
        Assert.Equal(expected, MapNames.Slug(name, BuiltIn));

    [Fact]
    public void Slug_NotReservedLookalikes_Unchanged()
    {
        Assert.Equal("console", MapNames.Slug("Console", BuiltIn));
        Assert.Equal("com10", MapNames.Slug("com10", BuiltIn));
        Assert.Equal("com0", MapNames.Slug("com0", BuiltIn));
    }

    [Fact]
    public void Slug_LongName_CappedAt48()
    {
        string slug = MapNames.Slug(new string('a', 200), BuiltIn);
        Assert.Equal(MapNames.MaxSlugLength, 48);
        Assert.Equal(new string('a', 48), slug);
    }

    [Fact]
    public void Slug_CapNeverEndsOnDash()
    {
        // 47 letters, a space, then more: cutting at 48 would leave a trailing dash.
        string slug = MapNames.Slug(new string('b', 47) + " tail of the name", BuiltIn);
        Assert.Equal(new string('b', 47), slug);
    }

    [Fact]
    public void Slug_BuiltInId_GetsSuffix() => Assert.Equal("ridge-1", MapNames.Slug("ridge", BuiltIn));

    [Fact]
    public void Slug_BuiltInId_CaseInsensitive() => Assert.Equal("ridge-1", MapNames.Slug("RIDGE", new[] { "Ridge" }));

    [Fact]
    public void Slug_DisplayNameOfBuiltIn_IsFree() => Assert.Equal("chainridge", MapNames.Slug("Chainridge", BuiltIn));

    [Fact]
    public void Slug_SuffixedSlug_StaysWithinCap()
    {
        string slug = MapNames.Slug(new string('c', 200), new[] { new string('c', 48) });
        Assert.True(slug.Length <= MapNames.MaxSlugLength, slug);
        Assert.EndsWith("-1", slug);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("...")]
    [InlineData("/\\:")]
    [InlineData(null)]
    public void Slug_NothingLeft_Throws(string? name) =>
        Assert.Throws<ArgumentException>(() => MapNames.Slug(name!, BuiltIn));
}
