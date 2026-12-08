// Ported from src/Tactics.Ai/GreedyAgent.cs.
import { type Command, type GameState, type PlayerId, type Rng, activePlayer, isEliminated, rng } from '@shackle/rules';
import { type Agent, InvalidOperationException } from './agent';
import { nextActivationCommand } from './activationPlanner';
import { planOrders } from './orderPlanner';

/** A greedy computer opponent. Its own RNG only adds jitter to order choices, separate from the game RNG. */
export class GreedyAgent implements Agent {
  private rng: Rng;

  constructor(seed: bigint) {
    this.rng = rng(seed);
  }

  decide(view: GameState, me: PlayerId): Command {
    if (view.phase === 'AssignOrders' && !isEliminated(view, me)) {
      const [orders, next] = planOrders(view, me, this.rng);
      this.rng = next;
      return orders;
    }
    if (view.phase === 'Turns' && view.current !== null && activePlayer(view) === me) return nextActivationCommand(view, me);
    throw new InvalidOperationException('Agent asked to act when it has nothing to do.');
  }
}
