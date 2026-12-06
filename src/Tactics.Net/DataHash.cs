using System.Security.Cryptography;
using System.Text;

namespace Tactics.Net;

/// <summary>
/// A fingerprint of the card and army data, so two games with different cards can't play each other. Line endings are
/// ignored (a checkout may turn \n into \r\n), and each file's length is included so text can't move between them unseen.
/// </summary>
public static class DataHash
{
    public static string Of(string cardsJson, string armiesJson)
    {
        string a = cardsJson.Replace("\r\n", "\n"), b = armiesJson.Replace("\r\n", "\n");
        var bytes = Encoding.UTF8.GetBytes($"{a.Length}\n{a}\n{b.Length}\n{b}");
        return Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    }
}
