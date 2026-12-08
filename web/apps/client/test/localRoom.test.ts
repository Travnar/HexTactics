import { describe, expect, it } from 'vitest';
import { GreedyAgent } from '@shackle/ai';
import { type ServerMessage, seatToAct } from '@shackle/protocol';
import {
  type Command, type DraftSession, type DraftStyle, type GameState, type PlayerId, type UnitCard,
  DEFAULT_MATCH_RULES, apply, attackFigure, isEliminated, viewFor,
} from '@shackle/rules';
import { loadGameData, mapById } from '../src/data';
import { type AiRunner, InlineAiRunner } from '../src/room/aiRunner';
import { LocalRoom, type LocalMatchSetup } from '../src/room/localRoom';

type MatchMessage = Extract<ServerMessage, { kind: 'match' }>;

const data = loadGameData();

function setup(over: Partial<LocalMatchSetup> = {}): LocalMatchSetup {
  return {
    board: mapById('ridge').board,
    cards: data.cards,
    humanArmy: null,
    opponents: 1,
    rules: DEFAULT_MATCH_RULES,
    seed: 1n,
    mapId: 'ridge',
    ...over,
  };
}

const FAST = { minThinkMs: 0, draftPickMs: 0 };

/** Resolves when `done` holds for a message, or rejects after `ms`. */
function waitFor(
  room: LocalRoom, done: (m: ServerMessage) => boolean, ms = 60_000,
): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error('timed out')); }, ms);
    const off = room.onMessage((m) => {
      if (done(m)) { clearTimeout(timer); off(); resolve(m); }
    });
  });
}

const isGameOver = (m: ServerMessage): boolean => m.kind === 'match' && m.view.phase === 'GameOver';

/**
 * A client that records every message, acks each `match` message once it has "played" it, and, when given a seat and
 * an agent, plays that seat from its own view only.
 */
function client(room: LocalRoom, human: { seat: PlayerId; agent: GreedyAgent } | null = null) {
  const messages: ServerMessage[] = [];
  /** For each human decision, the index (among match messages) of the message it answered. */
  const decidedOn: number[] = [];
  let matchCount = 0;
  const off = room.onMessage((m) => {
    messages.push(m);
    if (m.kind !== 'match') return;
    const index = matchCount++;
    queueMicrotask(() => {
      if (m.gameId !== room.gameId) return;
      room.send({ kind: 'playbackDone', gameId: m.gameId });
      if (human !== null && seatToAct(m.view) === human.seat) {
        decidedOn.push(index);
        room.send({ kind: 'command', gameId: m.gameId, command: human.agent.decide(m.view, human.seat) });
      }
    });
  });
  return { messages, off, decidedOn };
}

const matches = (ms: readonly ServerMessage[]): MatchMessage[] => ms.filter((m): m is MatchMessage => m.kind === 'match');

describe('LocalRoom', () => {
  it('plays an all-computer match to Game over', async () => {
    const room = new LocalRoom(setup({ seed: 1n }), new InlineAiRunner(), FAST);
    const c = client(room);
    await waitFor(room, isGameOver);
    const ms = matches(c.messages);
    expect(ms.length).toBeGreaterThan(10);
    expect(ms.at(-1)!.view.phase).toBe('GameOver');
    expect(ms[0]!.events).toEqual([]);
    room.close();
  }, 120_000);

  it('sends the human only their own view', async () => {
    const room = new LocalRoom(
      setup({ humanArmy: data.armies.get('ironbound')!.cardIds, seed: 3n }), new InlineAiRunner(), FAST,
    );
    expect(room.humanSeat).toBe(0);
    // Each message beside what seat 0 may see of the real state at that moment (compared after the game).
    const pairs: { seat: PlayerId; sent: GameState; allowed: GameState }[] = [];
    const offCheck = room.onMessage((m) => {
      if (m.kind === 'match') pairs.push({ seat: m.seat, sent: m.view, allowed: viewFor(room.debugState()!, 0) });
    });
    client(room, { seat: 0, agent: new GreedyAgent(99n) });
    await waitFor(room, isGameOver);
    offCheck();
    expect(pairs.length).toBeGreaterThan(10);
    for (const p of pairs) {
      expect(p.seat).toBe(0);
      expect(p.sent).toEqual(p.allowed);
    }
    room.close();
  }, 120_000);

  it('refuses an illegal command with the rules reason', async () => {
    const room = new LocalRoom(
      setup({ humanArmy: data.armies.get('ironbound')!.cardIds, seed: 4n }), new InlineAiRunner(), FAST,
    );
    const first = (await waitFor(room, (m) => m.kind === 'match')) as MatchMessage;
    const seen: ServerMessage[] = [];
    room.onMessage((m) => seen.push(m));
    seen.length = 0; // drop the catch-up snapshot
    const state = room.debugState()!;
    const enemy = [...state.figures.values()].find((f) => state.units.get(f.unitId)!.owner === 1)!;
    const command = attackFigure(0, 1, enemy.id); // orders are still being assigned: no one may attack
    const expected = apply(state, command);
    expect(expected.ok).toBe(false);
    room.send({ kind: 'command', gameId: first.gameId, command });
    expect(seen).toEqual([{ kind: 'refused', gameId: first.gameId, error: expected.error }]);
    expect(room.debugState()).toBe(state);
    room.close();
  });

  it('drops a stale AI answer after restart', async () => {
    const inline = new InlineAiRunner();
    const asked: { gameId: number; seat: PlayerId; resolve: (c: Command) => void }[] = [];
    const runner: AiRunner = {
      startGame: (g, s) => inline.startGame(g, s),
      endGame: (g) => inline.endGame(g),
      decide: (gameId, _view, seat) => new Promise<Command>((resolve) => { asked.push({ gameId, seat, resolve }); }),
      draftPick: (g: number, s: DraftSession, seat: number, seed: bigint) => inline.draftPick(g, s, seat, seed),
      chooseArmy: (c: ReadonlyMap<string, UnitCard>, b: number, z: number, seed: bigint, style: DraftStyle) =>
        inline.chooseArmy(c, b, z, seed, style),
      dispose: () => inline.dispose(),
    };
    const room = new LocalRoom(setup({ seed: 1n }), runner, FAST);
    const c = client(room);
    await waitFor(room, (m) => m.kind === 'thinking' && m.seat !== null);
    await new Promise((r) => setTimeout(r, 10));
    expect(asked).toHaveLength(1);
    const oldGame = asked[0]!.gameId;

    room.restart(2n);
    expect(room.gameId).not.toBe(oldGame);
    await new Promise((r) => setTimeout(r, 20));
    const after = room.debugState()!;
    const matchesBefore = matches(c.messages).length;
    // The new game's seat asks too, and is never answered.
    expect(asked.map((a) => a.gameId)).toEqual([oldGame, room.gameId]);

    // The old answer is a command that would be legal in the new game: only the game id keeps it out.
    const seat = seatToAct(after)!;
    const stale = new GreedyAgent(7n).decide(viewFor(after, seat), seat);
    expect(apply(after, stale).ok).toBe(true);
    asked[0]!.resolve(stale);
    await new Promise((r) => setTimeout(r, 20));

    expect(room.debugState()).toBe(after);
    expect(matches(c.messages)).toHaveLength(matchesBefore);
    room.close();
  });

  it('keeps playing after the human is eliminated', async () => {
    // The human fields a single cheap squad against two computers with full armies; the computers wipe it out.
    const cheapest = [...data.cards.values()]
      .filter((card) => !card.unique)
      .sort((a, b) => a.points - b.points || (a.id < b.id ? -1 : 1))[0]!;
    const room = new LocalRoom(
      setup({ humanArmy: [cheapest.id], opponents: 2, seed: 11n }), new InlineAiRunner(), FAST,
    );
    const c = client(room, { seat: 0, agent: new GreedyAgent(5n) });
    await waitFor(room, isGameOver);
    const ms = matches(c.messages);
    expect(ms.at(-1)!.view.phase).toBe('GameOver');
    expect(ms[0]!.view.players).toHaveLength(3);
    const out = ms.findIndex((m) => isEliminated(m.view, 0));
    expect(out).toBeGreaterThan(0); // the human was eliminated...
    expect(ms[out]!.view.phase).not.toBe('GameOver'); // ...before the game ended
    // From then on no message waits on the human, and the human is never asked for anything.
    for (const m of ms.slice(out)) expect(seatToAct(m.view)).not.toBe(0);
    expect(c.decidedOn.length).toBeGreaterThan(0);
    expect(c.decidedOn.every((i) => i < out)).toBe(true);
    room.close();
  }, 120_000);
  it('waits for playbackDone before a computer seat moves', async () => {
    const room = new LocalRoom(setup({ seed: 5n }), new InlineAiRunner(), FAST);
    const seen: ServerMessage[] = [];
    room.onMessage((m) => seen.push(m));
    await new Promise((r) => setTimeout(r, 30));
    expect(matches(seen)).toHaveLength(1); // the start, not yet shown
    expect(seen.some((m) => m.kind === 'thinking')).toBe(false);
    room.send({ kind: 'playbackDone', gameId: room.gameId });
    await new Promise((r) => setTimeout(r, 30));
    expect(matches(seen)).toHaveLength(2); // one move, then it waits again
    room.close();
  });

  it('keeps working after the client unsubscribes and resubscribes', async () => {
    const room = new LocalRoom(setup({ seed: 6n }), new InlineAiRunner(), FAST);
    const first = client(room);
    await waitFor(room, (m) => m.kind === 'match' && m.events.length > 0);
    first.off();
    await new Promise((r) => setTimeout(r, 30));
    const paused = room.debugState();
    expect(room.debugState()).toBe(paused); // nothing happens unseen
    const again = client(room);
    await waitFor(room, isGameOver);
    const ms = matches(again.messages);
    expect(ms[0]!.events).toEqual([]); // caught up with a snapshot first
    expect(ms[0]!.view).toEqual(viewFor(paused!, 0));
    expect(ms.at(-1)!.view.phase).toBe('GameOver');
    room.close();
  }, 120_000);

  it('runs the turn draft under one per match, then the match', async () => {
    const room = new LocalRoom(
      setup({ seed: 8n, rules: { ...DEFAULT_MATCH_RULES, draftStyle: 'OnePerMatch' } }), new InlineAiRunner(), FAST,
    );
    const c = client(room);
    await waitFor(room, (m) => m.kind === 'match');
    const drafts = c.messages.filter((m) => m.kind === 'draft');
    expect(drafts.length).toBeGreaterThan(2);
    const state = room.debugState()!;
    const owned = [0, 1].map((p) => [...state.units.values()].filter((u) => u.owner === p).map((u) => u.cardId));
    expect(owned[0]!.length).toBeGreaterThan(0);
    expect(owned[0]!.some((id) => owned[1]!.includes(id))).toBe(false); // each card in one army only
    room.close();
  });

  it('a view survives structured clone (the worker needs no codec)', () => {
    const room = new LocalRoom(setup({ humanArmy: data.armies.get('ironbound')!.cardIds }), new InlineAiRunner(), FAST);
    return waitFor(room, (m) => m.kind === 'match').then((m) => {
      const view = (m as MatchMessage).view;
      expect(structuredClone(view)).toEqual(view);
      room.close();
    });
  });
  it('reports a computer seat failure as an error, not a refusal', async () => {
    class FailingRunner extends InlineAiRunner {
      override decide(): Promise<Command> { return Promise.reject(new Error('the agent broke')); }
    }
    const room = new LocalRoom(setup({ seed: 1n }), new FailingRunner(), FAST);
    const c = client(room);
    const m = await waitFor(room, (x) => x.kind === 'error' || x.kind === 'refused');
    expect(m).toEqual({ kind: 'error', gameId: room.gameId, message: 'the agent broke' });
    expect(c.messages.some((x) => x.kind === 'refused')).toBe(false);
    room.close();
  });
});
