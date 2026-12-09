// The computer seats' work on the server, as the client's AiCore (apps/client/src/room/aiCore.ts) does it offline: one
// GreedyAgent per (game id, seat), seeded `seed * 10n + seat`, and the drafters. It only ever sees what it is given: a
// seat's view, the draft session, or the card list. The server doesn't import client code, so this is its own copy.
import { GreedyAgent, chooseArmy, chooseDraftPick } from '@shackle/ai';
import type { Command, DraftSession, DraftStyle, GameState, PlayerId, UnitCard } from '@shackle/rules';

export class ServerAi {
  private readonly seeds = new Map<number, bigint>();
  private readonly agents = new Map<string, GreedyAgent>();

  /** Registers a game's seed. Agents for the game are made on first use. */
  startGame(gameId: number, seed: bigint): void {
    this.seeds.set(gameId, seed);
  }

  /** Forgets a game and its agents. */
  endGame(gameId: number): void {
    this.seeds.delete(gameId);
    for (const key of [...this.agents.keys()]) if (key.startsWith(`${gameId}:`)) this.agents.delete(key);
  }

  /** The seat's command, decided only from its view. Throws what the agent throws. */
  decide(gameId: number, view: GameState, seat: PlayerId): Command {
    const key = `${gameId}:${seat}`;
    let agent = this.agents.get(key);
    if (agent === undefined) {
      const seed = this.seeds.get(gameId);
      if (seed === undefined) throw new Error(`No game ${gameId} was started on the server's AI.`);
      agent = new GreedyAgent(seed * 10n + BigInt(seat));
      this.agents.set(key, agent);
    }
    return agent.decide(view, seat);
  }

  /** A turn-draft pick, or null to pass. */
  draftPick(session: DraftSession, seat: number, seed: bigint): string | null {
    return chooseDraftPick(session, seat, seed);
  }

  /** An army under the budget that fits a start zone of `zoneSize`. */
  chooseArmy(
    cards: ReadonlyMap<string, UnitCard>, budget: number, zoneSize: number, seed: bigint, style: DraftStyle,
  ): readonly string[] {
    return chooseArmy(cards, budget, zoneSize, seed, style);
  }
}
