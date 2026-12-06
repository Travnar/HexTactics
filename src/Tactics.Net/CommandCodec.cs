using System.Text.Json.Nodes;
using Tactics.Rules;

namespace Tactics.Net;

/// <summary>
/// Commands as JSON, written field by field so the format stays stable whatever the records look like inside. A hex is
/// <c>[q, r]</c> and a player its seat number. Every command type must have a case here (a test checks).
/// </summary>
public static class CommandCodec
{
    private static readonly Dictionary<Type, string> Names = new()
    {
        [typeof(AssignOrders)] = "AssignOrders",
        [typeof(MoveFigure)] = "MoveFigure",
        [typeof(AttackFigure)] = "AttackFigure",
        [typeof(UseSpecialAttack)] = "UseSpecialAttack",
        [typeof(TurnFigure)] = "TurnFigure",
        [typeof(EndActivation)] = "EndActivation",
    };

    public static bool Supports(Type t) => Names.ContainsKey(t);

    public static JsonNode Write(Command c)
    {
        if (!Names.TryGetValue(c.GetType(), out var name)) throw new ArgumentException($"No codec for {c.GetType().Name}.");
        var o = new JsonObject { ["type"] = name, ["player"] = c.Player.Index };
        switch (c)
        {
            case AssignOrders a:
                o["units"] = new JsonArray(a.UnitIds.Select(u => (JsonNode)u).ToArray());
                if (a.Feint is not null) o["feint"] = a.Feint;
                break;
            case MoveFigure m:
                o["figure"] = m.FigureId;
                o["to"] = HexNode(m.Destination);
                o["leap"] = m.UseLeap;
                if (m.Carried is not null)
                    o["carried"] = new JsonArray(m.Carried.Select(cf => (JsonNode)new JsonObject
                        { ["figure"] = cf.FigureId, ["setDown"] = HexNode(cf.SetDown) }).ToArray());
                if (m.Facing is not null) o["facing"] = m.Facing;
                break;
            case AttackFigure a:
                o["attacker"] = a.AttackerId;
                o["target"] = a.TargetId;
                break;
            case UseSpecialAttack u:
                o["figure"] = u.FigureId;
                o["ability"] = u.AbilityId;
                o["target"] = HexNode(u.Target);
                break;
            case TurnFigure t:
                o["figure"] = t.FigureId;
                o["facing"] = t.Facing;
                break;
            case EndActivation:
                break;
        }
        return o;
    }

    /// <summary>Reads a command; throws <see cref="FormatException"/> on anything unknown or malformed.</summary>
    public static Command Read(JsonNode? node)
    {
        try
        {
            var o = node!.AsObject();
            var p = new PlayerId((int)o["player"]!);
            return (string?)o["type"] switch
            {
                "AssignOrders" => new AssignOrders(p, o["units"]!.AsArray().Select(u => (string)u!).ToList(), (string?)o["feint"]),
                "MoveFigure" => new MoveFigure(p, (int)o["figure"]!, ReadHex(o["to"]), (bool)o["leap"]!,
                    o["carried"]?.AsArray().Select(cf => new CarriedFigure((int)cf!["figure"]!, ReadHex(cf["setDown"]))).ToList(),
                    (int?)o["facing"]),
                "AttackFigure" => new AttackFigure(p, (int)o["attacker"]!, (int)o["target"]!),
                "UseSpecialAttack" => new UseSpecialAttack(p, (int)o["figure"]!, (string)o["ability"]!, ReadHex(o["target"])),
                "TurnFigure" => new TurnFigure(p, (int)o["figure"]!, (int)o["facing"]!),
                "EndActivation" => new EndActivation(p),
                var other => throw new FormatException($"Unknown command '{other}'."),
            };
        }
        catch (Exception e) when (e is not FormatException)
        {
            throw new FormatException("A command couldn't be read.", e);
        }
    }

    private static JsonArray HexNode(Hex h) => new(h.Q, h.R);

    private static Hex ReadHex(JsonNode? n)
    {
        var a = n!.AsArray();
        if (a.Count != 2) throw new FormatException("A hex is [q, r].");
        return new Hex((int)a[0]!, (int)a[1]!);
    }
}
