// Ported from src/Tactics.Ai/IAgent.cs.
import type { Command, GameState, PlayerId } from '@shackle/rules';

/** A player controller. It is only ever handed that player's view (`viewFor`), never the full state. */
export interface Agent {
  decide(view: GameState, me: PlayerId): Command;
}

/** Ported from the C# System.InvalidOperationException (an agent or the match runner asked to do the impossible). */
export class InvalidOperationException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidOperationException';
  }
}
