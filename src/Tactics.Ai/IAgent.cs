using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>A player controller. It is only ever handed that player's <see cref="PlayerView"/>, never the full state.</summary>
public interface IAgent
{
    Command Decide(GameState view, PlayerId me);
}
