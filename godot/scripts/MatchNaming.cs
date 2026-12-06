using System;
using System.Linq;
using System.Text;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// How players, units and figures are named in the log, on panels, on the turn strip and in turn banners. The local
/// seat is "You" unless the computer plays every seat (--autoplay). Online the other seats go by their players' names
/// (see <see cref="Online"/>); offline they are "Player N (AI)".
/// </summary>
public sealed class MatchNaming
{
    private readonly Func<GameState> _state;
    private readonly Func<PlayerId> _seat;
    private PlayerId _human => _seat();
    private readonly bool _autoplay;

    public MatchNaming(Func<GameState> state, Func<PlayerId> human, bool autoplay)
    {
        _state = state;
        _seat = human;
        _autoplay = autoplay;
    }

    private GameState State => _state();

    /// <summary>Online: a seat's player name, whether the computer plays it from the start, and whether its player dropped out; null offline.</summary>
    public Func<PlayerId, (string Name, bool Computer, bool Away)?> Online { get; set; } = _ => null;

    public bool IsYou(PlayerId p) => p == _human && !_autoplay;

    /// <summary>A figure's name in the log and on panels: its unit's name, with "your" on yours.</summary>
    public string FigureName(int id)
    {
        foreach (var u in State.Units.Values)
            if (u.FigureIds.Contains(id))
                return IsYou(u.Owner) ? $"your {Hud.UnitCardName(State, u)}" : UnitName(u.Id);
        return $"#{id}";
    }

    /// <summary>
    /// A unit's card name, with its owner in front ("Your Kesh Brokenchain", "P2 Kesh Brokenchain") when more than one
    /// player fields that card, so "Kesh strikes Kesh" can't happen. Plain otherwise.
    /// </summary>
    public string UnitName(string unitId)
    {
        if (!State.Units.TryGetValue(unitId, out var unit)) return unitId;
        string name = Hud.UnitCardName(State, unit);
        if (State.Units.Values.Where(u => u.CardId == unit.CardId).Select(u => u.Owner).Distinct().Count() < 2) return name;
        return IsYou(unit.Owner) ? $"Your {name}" : $"{PlayerTag(unit.Owner)} {name}";
    }

    /// <summary>A unit's card name alone, for lines that already say whose it is (the status line, turn banners).</summary>
    public string CardName(string unitId) => State.Units.TryGetValue(unitId, out var unit) ? Hud.UnitCardName(State, unit) : unitId;

    public string PlayerName(PlayerId p)
    {
        if (IsYou(p)) return "You";
        if (Online(p) is not { } seat) return $"Player {p.Index + 1} (AI)";
        // The lobby names every computer seat "Computer"; in a match they go by seat.
        return seat.Computer ? $"Computer {p.Index + 1}" : seat.Away ? $"{seat.Name} (computer playing)" : seat.Name;
    }

    /// <summary>The short player name on the turn strip and in front of shared unit names: "You", "P2", or online the player's name.</summary>
    public string PlayerTag(PlayerId p) => IsYou(p) ? "You" : Online(p) is { } seat ? Short(seat.Computer ? $"Computer {p.Index + 1}" : seat.Name) : $"P{p.Index + 1}";

    private static string Short(string name) => name.Length <= 10 ? name : name[..9] + "…";

    public string WhoseTurn(PlayerId p) => IsYou(p) ? "Your turn" : $"{PlayerName(p)}'s turn";

    public string TurnBannerText(TurnStarted t)
    {
        string who = IsYou(t.Player) ? "Your turn" : PlayerName(t.Player);
        return $"{who} — Order {Hud.Numeral(t.OrderIndex)}: {CardName(t.UnitId)}";
    }

    /// <summary>The result screen's title: "Draw", "Victory" or "Defeat" (or "Team N wins" under --autoplay).</summary>
    public string ResultTitle()
    {
        if (State.IsDraw) return "Draw";
        if (_autoplay) return $"Team {State.WinningTeam!.Value.Index + 1} wins";
        return State.WinningTeam == State.TeamOf(_human) ? "Victory" : "Defeat";
    }

    /// <summary>The result screen's detail: the round the match ended in and each player's remaining life.</summary>
    public string ResultDetail(int round)
    {
        var detail = new StringBuilder($"Ended in round {round} of {Constants.MaxRounds}.\n");
        foreach (var slot in State.Players)
            detail.Append($"[color=#{Ui.Hex(VisualCatalog.PlayerColor(slot.Id.Index))}]■[/color] {PlayerName(slot.Id)}: life {State.RemainingLife(slot.Id)}\n");
        return detail.ToString().TrimEnd();
    }
}
