using System.Collections.Immutable;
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

    /// <summary>
    /// A message from bytes. A lobby holding a turn draft is rebuilt by replaying it, which needs the
    /// <paramref name="cards"/>; without them such a lobby is refused.
    /// </summary>
    public static Message Decode(byte[] bytes, IReadOnlyDictionary<string, UnitCard>? cards = null)
    {
        JsonObject o;
        try { o = JsonNode.Parse(bytes)?.AsObject() ?? throw new FormatException("An empty message."); }
        catch (Exception e) when (e is JsonException or InvalidOperationException) { throw new FormatException("A message wasn't JSON.", e); }
        try { return Read(o, cards); }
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
                o["password"] = h.Password;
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
            case LobbyChanged l:
                o["lobby"] = WriteLobby(l.Lobby.Lobby);
                o["yourSeat"] = l.YourSeat;
                break;
            case TakeSeat t: o["seat"] = t.Seat; break;
            case SetArmy a: o["cards"] = Strings(a.CardIds); break;
            case SetReady r: o["ready"] = r.Ready; break;
            case DraftPick p: o["card"] = p.CardId; break;
            case DraftPass: break;
            default:
                throw new ArgumentException($"No wire format for {m.GetType().Name}.");
        }
        return o;
    }

    private static Message Read(JsonObject o, IReadOnlyDictionary<string, UnitCard>? cards) => (string?)o["type"] switch
    {
        nameof(Hello) => new Hello((int)o["protocol"]!, (string)o["gameVersion"]!, (string)o["dataHash"]!, (string)o["name"]!,
            (string?)o["password"] ?? ""), // an older game sends none, and is then refused for its version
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
        nameof(LobbyChanged) => new LobbyChanged(new LobbyView(ReadLobby(o["lobby"]!.AsObject(), cards)), (int)o["yourSeat"]!),
        nameof(TakeSeat) => new TakeSeat((int)o["seat"]!),
        nameof(SetArmy) => new SetArmy(ReadStrings(o["cards"])),
        nameof(SetReady) => new SetReady((bool)o["ready"]!),
        nameof(DraftPick) => new DraftPick((string)o["card"]!),
        nameof(DraftPass) => new DraftPass(),
        var other => throw new FormatException($"Unknown message '{other}'."),
    };

    private static JsonArray Strings(IEnumerable<string> items) => new(items.Select(x => (JsonNode)x).ToArray());

    private static List<string> ReadStrings(JsonNode? n) => n!.AsArray().Select(x => (string)x!).ToList();

    private static JsonObject WriteLobby(Lobby l) => new()
    {
        ["mapId"] = l.MapId,
        ["mapName"] = l.MapName,
        ["board"] = l.BoardJson,
        ["zones"] = new JsonArray(l.ZoneSizes.Select(z => (JsonNode)z).ToArray()),
        ["armiesShown"] = l.ArmiesShown,
        ["rules"] = WriteRules(l.Rules),
        ["turnDraft"] = l.TurnDraft is { } d ? new JsonObject
        {
            ["seed"] = d.Seed.ToString(),
            ["seats"] = new JsonArray(d.Seats.Select(s => (JsonNode)new JsonObject { ["seat"] = s.Seat, ["zone"] = s.ZoneSize }).ToArray()),
            ["log"] = new JsonArray(d.Log.Select(a => (JsonNode)new JsonObject { ["seat"] = a.Seat, ["card"] = a.CardId }).ToArray()),
        } : null,
        ["seats"] = new JsonArray(l.Seats.Select(s => (JsonNode)new JsonObject
        {
            ["index"] = s.Index, ["kind"] = s.Kind.ToString(), ["name"] = s.Name, ["peer"] = s.Peer, ["team"] = s.Team,
            ["army"] = Strings(s.Army.IsDefault ? [] : s.Army), ["ready"] = s.Ready, ["away"] = s.Away,
        }).ToArray()),
    };

    private static Lobby ReadLobby(JsonObject o, IReadOnlyDictionary<string, UnitCard>? cards)
    {
        var lobby = ReadLobbyCore(o);
        if (o["turnDraft"] is not JsonObject d) return lobby;
        if (cards is null) throw new FormatException("A lobby with a turn draft needs the cards to read.");
        var seats = d["seats"]!.AsArray().Select(x => new DraftSeat((int)x!["seat"]!, (int)x["zone"]!)).ToList();
        var log = d["log"]!.AsArray().Select(x => new DraftAction((int)x!["seat"]!, (string?)x["card"])).ToList();
        try { return lobby with { TurnDraft = DraftSession.Replay(cards, lobby.Rules, seats, ulong.Parse((string)d["seed"]!), log) }; }
        catch (ArgumentException e) { throw new FormatException("A turn draft didn't replay.", e); }
    }

    private static Lobby ReadLobbyCore(JsonObject o) => new(
        (string)o["mapId"]!, (string)o["mapName"]!, (string)o["board"]!,
        o["zones"]!.AsArray().Select(z => (int)z!).ToImmutableArray(),
        (bool)o["armiesShown"]!,
        o["seats"]!.AsArray().Select(x => new Seat((int)x!["index"]!, Enum.Parse<SeatKind>((string)x["kind"]!), (string?)x["name"],
            (int?)x["peer"], (int)x["team"]!, ReadStrings(x["army"]).ToImmutableArray(), (bool)x["ready"]!, (bool)x["away"]!)).ToImmutableArray())
    { Rules = ReadRules(o["rules"]!.AsObject()) };

    private static JsonObject WriteRules(MatchRules r) => new()
    {
        ["rounds"] = r.Rounds, ["points"] = r.ArmyPoints, ["draftStyle"] = r.DraftStyle.ToString(),
    };

    /// <summary>Rules from the wire, refused (as a bad packet) if out of range.</summary>
    private static MatchRules ReadRules(JsonObject o)
    {
        var r = new MatchRules((int)o["rounds"]!, (int)o["points"]!, Enum.Parse<DraftStyle>((string)o["draftStyle"]!));
        string? bad = Enum.IsDefined(r.DraftStyle) ? r.Validate() : "unknown draft style";
        return bad is null ? r : throw new FormatException($"Bad match rules: {bad}");
    }

    private static JsonObject WriteStart(StartInfo s) => new()
    {
        ["seed"] = s.Seed.ToString(),
        ["board"] = s.BoardJson,
        ["rules"] = WriteRules(s.Rules),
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
            .ToDictionary(a => a.Id))
    { Rules = ReadRules(o["rules"]!.AsObject()) };
}
