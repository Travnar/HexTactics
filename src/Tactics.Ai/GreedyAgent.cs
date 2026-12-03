using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>A greedy computer opponent. Its own RNG only adds jitter to order choices, separate from the game RNG.</summary>
public sealed class GreedyAgent(ulong seed) : IAgent
{
    private Rng _rng = new(seed);

    public Command Decide(GameState view, PlayerId me)
    {
        switch (view.Phase)
        {
            case Phase.AssignOrders:
                (var orders, _rng) = OrderPlanner.Plan(view, me, _rng);
                return orders;
            case Phase.Turns when view.Current is not null && view.ActivePlayer == me:
                return ActivationPlanner.Next(view, me);
            default:
                throw new InvalidOperationException("Agent asked to act when it has nothing to do.");
        }
    }
}
