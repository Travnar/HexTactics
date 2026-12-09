import { GreedyAgent } from '@shackle/ai';
import { type Command, type GameEvent, type GameState, activePlayer, apply, isEliminated, viewFor } from '@shackle/rules';
import { describe, expect, it } from 'vitest';
import { P, twoPlayer } from '../../rules/test/helpers/testGames';
import { WireError, decode, encode } from '../src/index';

/** Plays a whole match with computer agents, keeping every state and event. */
function recordMatch(start: GameState): { states: GameState[]; events: GameEvent[] } {
  const agents = [new GreedyAgent(1n), new GreedyAgent(2n)];
  const states = [start];
  const events: GameEvent[] = [];
  let s = start;
  for (let n = 0; s.phase !== 'GameOver' && n < 5000; n++) {
    const p = s.phase === 'AssignOrders'
      ? s.players.map((x) => x.id).find((id) => !isEliminated(s, id) && !s.orders.has(id))!
      : activePlayer(s);
    const command: Command = agents[p]!.decide(viewFor(s, P(p)), P(p));
    const r = apply(s, command);
    if (!r.ok) throw new Error(r.error ?? 'rejected');
    s = r.state;
    states.push(s);
    events.push(...r.events);
  }
  return { states, events };
}

describe('wire', () => {
  it('encode/decode round-trips a full GameState', () => {
    const { states } = recordMatch(twoPlayer(3n));
    for (const s of [states[0]!, states[3]!, states[Math.floor(states.length / 2)]!, states[states.length - 1]!])
      expect(decode<GameState>(encode(s))).toEqual(s);
    const s = states[states.length - 1]!;
    expect(decode<GameState>(encode(s)).rng).toEqual(s.rng);
    expect(typeof decode<GameState>(encode(s)).rng.state).toBe('bigint');
  }, 600_000);

  it('round-trips every event of a recorded match', () => {
    const { events } = recordMatch(twoPlayer(5n));
    expect(events.length).toBeGreaterThan(10);
    expect(decode(encode(events))).toEqual(events);
  }, 600_000);

  it('round-trips Maps, Sets, bigints and keys that start with a dollar sign', () => {
    const v = {
      m: new Map<unknown, unknown>([[1, new Set([1, 2])], ['a', [10n, -5n]]]),
      $big: 'literal', $$x: 1, $map: [1], n: null, nested: { $set: 2 },
    };
    expect(decode(encode(v))).toEqual(v);
    expect(encode({ $x: 1 })).toBe('{"$$x":1}');
  });

  it('decode rejects malformed input with WireError', () => {
    for (const bad of ['{', '{"$big":"x"}', '{"$map":5}', '{"$set":1}', '{"$map":[[1]]}', '{"$what":1}'])
      expect(() => decode(bad), bad).toThrow(WireError);
  });
});
