using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>Plays a whole game between agents. Used for tests and balance checks.</summary>
public static class MatchRunner
{
    public static (GameState Final, int Commands) Run(GameState start, IReadOnlyDictionary<PlayerId, IAgent> agents, int maxCommands = 5000)
    {
        var s = start;
        int count = 0;
        while (s.Phase != Phase.GameOver)
        {
            PlayerId p = s.Phase == Phase.AssignOrders
                ? s.Players.Select(x => x.Id).First(id => !s.IsEliminated(id) && !s.Orders.ContainsKey(id))
                : s.ActivePlayer;
            var command = agents[p].Decide(PlayerView.For(s, p), p);
            var result = GameRules.Apply(s, command);
            if (!result.Ok) throw new InvalidOperationException($"Agent for player {p} issued an illegal command {command}: {result.Error}");
            s = result.State;
            if (++count > maxCommands) throw new InvalidOperationException($"Match exceeded {maxCommands} commands.");
        }
        return (s, count);
    }
}
