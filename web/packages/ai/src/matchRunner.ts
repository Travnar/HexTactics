// Ported from src/Tactics.Ai/MatchRunner.cs.
import { type GameState, type PlayerId, activePlayer, apply, isEliminated, viewFor } from '@shackle/rules';
import { type Agent, InvalidOperationException } from './agent';

/** Plays a whole game between agents. Used for tests and balance checks (C# `MatchRunner.Run`). */
export function runMatch(
  start: GameState, agents: ReadonlyMap<PlayerId, Agent>, maxCommands = 5000,
): { final: GameState; commands: number } {
  let s = start;
  let count = 0;
  while (s.phase !== 'GameOver') {
    let p: PlayerId;
    if (s.phase === 'AssignOrders') {
      const waiting = s.players.map((x) => x.id).find((id) => !isEliminated(s, id) && !s.orders.has(id));
      if (waiting === undefined) throw new InvalidOperationException('Sequence contains no matching element');
      p = waiting;
    } else p = activePlayer(s);
    const agent = agents.get(p);
    if (agent === undefined) throw new InvalidOperationException(`No agent for player ${p}.`); // C# KeyNotFoundException
    const command = agent.decide(viewFor(s, p), p);
    const result = apply(s, command);
    if (!result.ok) throw new InvalidOperationException(`Agent for player ${p} issued an illegal command ${JSON.stringify(command)}: ${result.error}`);
    s = result.state;
    if (++count > maxCommands) throw new InvalidOperationException(`Match exceeded ${maxCommands} commands.`);
  }
  return { final: s, commands: count };
}
