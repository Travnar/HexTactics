// The computer opponent's work, shared by the Web Worker and the inline runner. It only ever sees what it is given:
// a seat's view, the draft session, or the card list.
import { GreedyAgent, chooseArmy, chooseDraftPick } from '@shackle/ai';
import {
  type Command, type DraftSession, type DraftStyle, type GameState, type PlayerId, type UnitCard,
} from '@shackle/rules';

/** One GreedyAgent per (game id, seat), seeded `seed * 10n + seat` as the match recorder does. */
export class AiCore {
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

  decide(gameId: number, view: GameState, seat: PlayerId): Command {
    const key = `${gameId}:${seat}`;
    let agent = this.agents.get(key);
    if (agent === undefined) {
      const seed = this.seeds.get(gameId);
      if (seed === undefined) throw new Error(`No game ${gameId} was started on the AI runner.`);
      agent = new GreedyAgent(seed * 10n + BigInt(seat));
      this.agents.set(key, agent);
    }
    return agent.decide(view, seat);
  }

  draftPick(session: DraftSession, seat: number, seed: bigint): string | null {
    return chooseDraftPick(session, seat, seed);
  }

  chooseArmy(
    cards: ReadonlyMap<string, UnitCard>, budget: number, zoneSize: number, seed: bigint, style: DraftStyle,
  ): readonly string[] {
    return chooseArmy(cards, budget, zoneSize, seed, style);
  }
}

/** A request to the AI worker. `id` matches the reply to its request. */
export type AiRequest =
  | { id: number; op: 'startGame'; gameId: number; seed: bigint }
  | { id: number; op: 'endGame'; gameId: number }
  | { id: number; op: 'decide'; gameId: number; view: GameState; seat: PlayerId }
  | { id: number; op: 'draftPick'; gameId: number; session: DraftSession; seat: number; seed: bigint }
  | {
    id: number; op: 'chooseArmy'; cards: ReadonlyMap<string, UnitCard>; budget: number; zoneSize: number; seed: bigint;
    style: DraftStyle;
  };

/** The AI worker's reply. Replies to `decide` and `draftPick` carry the game id they were asked for. */
export type AiReply =
  | { id: number; gameId: number | null; ok: true; value: unknown }
  | { id: number; gameId: number | null; ok: false; error: string };

/** Runs one request on a core (used inside the worker). */
export function handleAiRequest(core: AiCore, r: AiRequest): AiReply {
  const gameId = 'gameId' in r ? r.gameId : null;
  try {
    let value: unknown = null;
    switch (r.op) {
      case 'startGame': core.startGame(r.gameId, r.seed); break;
      case 'endGame': core.endGame(r.gameId); break;
      case 'decide': value = core.decide(r.gameId, r.view, r.seat); break;
      case 'draftPick': value = core.draftPick(r.session, r.seat, r.seed); break;
      case 'chooseArmy': value = core.chooseArmy(r.cards, r.budget, r.zoneSize, r.seed, r.style); break;
    }
    return { id: r.id, gameId, ok: true, value };
  } catch (e) {
    return { id: r.id, gameId, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
