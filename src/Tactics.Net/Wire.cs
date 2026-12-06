using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tactics.Rules;

namespace Tactics.Net;

/// <summary>
/// Messages as bytes: UTF-8 JSON objects whose <c>"type"</c> names the message. <see cref="Decode"/> throws
/// <see cref="FormatException"/> on anything it doesn't know, so a bad packet can never become a half-read message.
/// Seeds and hashes are 64-bit, beyond what JSON numbers keep exactly, so they travel as strings.
/// </summary>
public static class Wire
{
    public static byte[] Encode(Message m) => Encoding.UTF8.GetBytes(Write(m).ToJsonString());

    public static Message Decode(byte[] bytes)
    {
        JsonObject o;
        try { o = JsonNode.Parse(bytes)?.AsObject() ?? throw new FormatException("An empty message."); }
        catch (Exception e) when (e is JsonException or InvalidOperationException) { throw new FormatException("A message wasn't JSON.", e); }
        try { return Read(o); }
        catch (Exception e) when (e is not FormatException) { throw new FormatException("A message couldn't be read.", e); }
    }

    private static JsonObject Write(Message m)
    {
        var o = new JsonObject { ["type"] = m.GetType().Name };
        switch (m)
        {
            case Hello h:
                o["protocol"] = h.ProtocolVersion;
                o["gameVersion"] = h.GameVersion;
                o["dataHash"] = h.DataHash;
                o["name"] = h.Name;
                break;
            case Refused r: o["reason"] = r.Reason; break;
            case Rejected r: o["reason"] = r.Reason; break;
            case Notice n: o["text"] = n.Text; break;
            case MatchStart s:
                o["start"] = WriteStart(s.Start);
                o["yourSeat"] = s.YourSeat;
                break;
            case Propose p: o["command"] = CommandCodec.Write(p.Command); break;
            case Applied a:
                o["seq"] = a.Seq;
                o["command"] = CommandCodec.Write(a.Command);
                o["hash"] = a.Hash.ToString();
                break;
            case CatchUp c:
                o["start"] = WriteStart(c.Start);
                o["log"] = new JsonArray(c.Log.Select(CommandCodec.Write).ToArray());
                o["yourSeat"] = c.YourSeat;
                break;
            case ResyncRequest or BackToLobby or Leave:
                break;
            default:
                throw new ArgumentException($"No wire format for {m.GetType().Name}.");
        }
        return o;
    }

    private static Message Read(JsonObject o) => (string?)o["type"] switch
    {
        nameof(Hello) => new Hello((int)o["protocol"]!, (string)o["gameVersion"]!, (string)o["dataHash"]!, (string)o["name"]!),
        nameof(Refused) => new Refused((string)o["reason"]!),
        nameof(Rejected) => new Rejected((string)o["reason"]!),
        nameof(Notice) => new Notice((string)o["text"]!),
        nameof(MatchStart) => new MatchStart(ReadStart(o["start"]!.AsObject()), (int)o["yourSeat"]!),
        nameof(Propose) => new Propose(CommandCodec.Read(o["command"])),
        nameof(Applied) => new Applied((int)o["seq"]!, CommandCodec.Read(o["command"]), ulong.Parse((string)o["hash"]!)),
        nameof(CatchUp) => new CatchUp(ReadStart(o["start"]!.AsObject()),
            o["log"]!.AsArray().Select(CommandCodec.Read).ToList(), (int)o["yourSeat"]!),
        nameof(ResyncRequest) => new ResyncRequest(),
        nameof(BackToLobby) => new BackToLobby(),
        nameof(Leave) => new Leave(),
        var other => throw new FormatException($"Unknown message '{other}'."),
    };

    private static JsonObject WriteStart(StartInfo s) => new()
    {
        ["seed"] = s.Seed.ToString(),
        ["board"] = s.BoardJson,
        ["seats"] = new JsonArray(s.Seats.Select(x => (JsonNode)new JsonObject
        {
            ["seat"] = x.Seat, ["team"] = x.Team, ["zone"] = x.StartZone, ["name"] = x.Name, ["computer"] = x.Computer,
        }).ToArray()),
        ["armies"] = new JsonArray(s.Armies.Values.OrderBy(a => a.Id, StringComparer.Ordinal).Select(a => (JsonNode)new JsonObject
        {
            ["id"] = a.Id, ["name"] = a.Name, ["cards"] = new JsonArray(a.CardIds.Select(c => (JsonNode)c).ToArray()),
        }).ToArray()),
    };

    private static StartInfo ReadStart(JsonObject o) => new(
        ulong.Parse((string)o["seed"]!),
        (string)o["board"]!,
        o["seats"]!.AsArray().Select(x => new SeatInfo((int)x!["seat"]!, (int)x["team"]!, (int)x["zone"]!, (string)x["name"]!, (bool)x["computer"]!)).ToList(),
        o["armies"]!.AsArray().Select(a => new Army((string)a!["id"]!, (string)a["name"]!, a["cards"]!.AsArray().Select(c => (string)c!).ToList()))
            .ToDictionary(a => a.Id));
}
