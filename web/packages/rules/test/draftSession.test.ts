// Ported from tests/Tactics.Rules.Tests/DraftSessionTests.cs
// Deferred: none (TurnDraftPicker, the AI picker, is not used by these tests).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadCards } from '../src/cardLoader';
import { ArgumentException } from '../src/errors';
import {
  type DraftSeat, type DraftSession, draftApply, draftDone, draftOptions, draftPass, draftPick, draftTurn, hasPassed,
  picksOf, pointsLeft, replayDraft, startDraft, whyCannotStartDraft, zoneLeft,
} from '../src/draftSession';
import type { MatchRules } from '../src/matchRules';
import { cards as realCards } from './helpers/testGames';

const cardJson = (id: string, kind: string, figures: number, points: number) =>
  `{ "id": "${id}", "name": "${id}", "faction": "Test", "kind": "${kind}", "figureCount": ${figures},
    "life": 1, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
    "abilityId": "none", "abilityText": "", "points": ${points} }`;

/** Twelve 1-figure heroes at 20 points (c01..c12), two squads of 3 at 40, and a 250-point hero. */
const cards = loadCards(
  '[' +
    [
      ...Array.from({ length: 12 }, (_, i) => cardJson(`c${String(i + 1).padStart(2, '0')}`, 'Hero', 1, 20)),
      cardJson('squad_a', 'Squad', 3, 40),
      cardJson('squad_b', 'Squad', 3, 40),
      cardJson('big', 'Hero', 1, 250),
    ].join(',') +
    ']',
);

const rules: MatchRules = { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' };
const seatsOf = (...zones: number[]): DraftSeat[] => zones.map((z, i) => ({ seat: i, zoneSize: z }));
const ok = (r: { session: DraftSession; error: string | null }): DraftSession => {
  expect(r.error).toBeNull();
  return r.session;
};
const firstC = (s: DraftSession, seat: number) => draftOptions(s, seat).find((id) => id.startsWith('c'))!;
const turn = (s: DraftSession) => draftTurn(s)!;

describe('DraftSessionTests', () => {
  it('Start_OrderIsSeededShuffle', () => {
    const seats = seatsOf(12, 12, 12, 12);
    expect(startDraft(cards, rules, seats, 5n).order).toEqual(startDraft(cards, rules, seats, 5n).order);
    const orders = new Set(Array.from({ length: 20 }, (_, i) => startDraft(cards, rules, seats, BigInt(i + 1)).order.join(',')));
    expect(orders.size).toBeGreaterThan(1);
    expect([...startDraft(cards, rules, seats, 5n).order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
  });

  it('Turns_GoBackAndForth', () => {
    let s = startDraft(cards, rules, seatsOf(12, 12, 12), 3n);
    const o = s.order;
    const turns: number[] = [];
    for (let i = 0; i < 6; i++) {
      const seat = turn(s);
      turns.push(seat);
      s = ok(draftPick(s, seat, firstC(s, seat)));
    }
    expect(turns).toEqual([o[0], o[1], o[2], o[2], o[1], o[0]]);
  });

  it('Pick_TakesCardFromEveryone', () => {
    let s = startDraft(cards, rules, seatsOf(12, 12), 1n);
    const a = turn(s), b = s.order[1]!;
    s = ok(draftPick(s, a, 'c05'));
    expect(s.taken.get('c05')).toBe(a);
    expect(picksOf(s, a)).toEqual(['c05']);
    expect(draftOptions(s, b)).not.toContain('c05');
    expect(draftOptions(s, a)).not.toContain('c05');
    expect(draftPick(s, b, 'c05').error).toBe('c05 is already taken.');
  });

  it('OutOfTurn_Refused', () => {
    const s = startDraft(cards, rules, seatsOf(12, 12), 1n);
    expect(draftPick(s, s.order[1]!, 'c01').error).toBe("It isn't your pick.");
    expect(draftPass(s, s.order[1]!).error).toBe("It isn't your pick.");
  });

  it('PickThatDoesNotFit_Refused', () => {
    let s = startDraft(cards, rules, seatsOf(12, 2), 1n);
    const small = 1;
    while (draftTurn(s) !== small) s = ok(draftPick(s, turn(s), firstC(s, turn(s))));
    expect(draftPick(s, small, 'squad_a').error).toBe("squad_a doesn't fit your points or start zone.");
    expect(draftPick(s, small, 'nope').error).toBe('Unknown card.');
  });

  it('PassWithNothing_Refused', () => {
    const s = startDraft(cards, rules, seatsOf(12, 12), 1n);
    expect(draftPass(s, turn(s)).error).toBe('Pick at least one unit before you pass.');
  });

  it('Pass_EndsThatSeatsTurns', () => {
    let s = startDraft(cards, rules, seatsOf(12, 12, 12), 2n);
    const first = turn(s);
    s = ok(draftPick(s, first, 'c01'));
    while (draftTurn(s) !== first) s = ok(draftPick(s, turn(s), firstC(s, turn(s))));
    s = ok(draftPass(s, first));
    expect(hasPassed(s, first)).toBe(true);
    for (let i = 0; i < 6 && !draftDone(s); i++) {
      expect(draftTurn(s)).not.toBe(first);
      const seat = turn(s);
      const options = draftOptions(s, seat);
      s = options.length > 0 ? ok(draftPick(s, seat, options[0]!)) : ok(draftPass(s, seat));
    }
  });

  it('FullSeat_AutoPasses_OthersContinue', () => {
    let s = startDraft(cards, rules, seatsOf(1, 12), 4n);
    const small = 0, other = 1;
    while (draftTurn(s) !== small) s = ok(draftPick(s, other, firstC(s, other)));
    s = ok(draftPick(s, small, 'c12'));
    expect(hasPassed(s, small)).toBe(true);
    expect(s.log).toContainEqual({ seat: small, cardId: null });
    expect(draftTurn(s)).toBe(other);
    s = ok(draftPick(s, other, draftOptions(s, other)[0]!));
    expect(draftTurn(s)).toBe(other);
  });

  it('Options_UseEachSeatsOwnZone', () => {
    let s = startDraft(cards, rules, seatsOf(4, 12), 6n);
    // give the small seat 1 figure and the big seat 1 figure, then compare who can still take a squad of 3
    s = ok(draftPick(s, turn(s), 'c01'));
    s = ok(draftPick(s, turn(s), 'c02'));
    expect(zoneLeft(s, 0)).toBe(3);
    expect(zoneLeft(s, 1)).toBe(11);
    s = draftTurn(s) === 0 ? ok(draftPick(s, 0, 'c03')) : s;
    expect(draftOptions(s, 0).includes('squad_a')).toBe(zoneLeft(s, 0) >= 3);
    expect(draftOptions(s, 1)).toContain('squad_a');
    expect(draftOptions(s, 0)).not.toEqual(draftOptions(s, 1));
  });

  it('Done_WhenEveryonePassed', () => {
    let s = startDraft(cards, rules, seatsOf(12, 12), 1n);
    s = ok(draftPick(s, turn(s), 'c01'));
    s = ok(draftPick(s, turn(s), 'c02'));
    s = ok(draftPass(s, turn(s)));
    s = ok(draftPass(s, turn(s)));
    expect(draftDone(s)).toBe(true);
    expect(draftTurn(s)).toBeNull();
    expect(draftPick(s, 0, 'c03').error).toBe('The draft is over.');
  });

  it('PointsLeft_CountsPicks', () => {
    let s = startDraft(cards, rules, seatsOf(12, 12), 1n);
    const seat = turn(s);
    s = ok(draftPick(s, seat, 'big'));
    expect(pointsLeft(s, seat)).toBe(50);
    expect(draftOptions(s, seat).some((id) => cards.get(id)!.points > 50)).toBe(false);
  });

  it('Replay_MatchesLive', () => {
    const seats = seatsOf(6, 12, 9);
    let s = startDraft(cards, rules, seats, 9n);
    for (let i = 0; !draftDone(s) && i < 100; i++) {
      const seat = turn(s);
      const options = draftOptions(s, seat);
      s = options.length > 0 && i < 12 ? ok(draftPick(s, seat, options[options.length - 1]!)) : ok(draftPass(s, seat));
    }
    expect(draftDone(s)).toBe(true);
    const replay = replayDraft(cards, rules, seats, 9n, s.log);
    for (const seat of seats) expect(picksOf(replay, seat.seat)).toEqual(picksOf(s, seat.seat));
    expect(draftDone(replay)).toBe(true);
    expect(() => replayDraft(cards, rules, seats, 9n, [{ seat: 99, cardId: 'c01' }])).toThrow(ArgumentException);
  });

  it('WhyCannotStart_TinyBudget', () => {
    const pricey = new Map([...cards].filter(([k]) => k === 'big'));
    const tiny: MatchRules = { rounds: 12, armyPoints: 150, draftStyle: 'OnePerMatch' };
    expect(whyCannotStartDraft(pricey, tiny, seatsOf(12, 12))).not.toBeNull();
    expect(() => startDraft(pricey, tiny, seatsOf(12, 12), 1n)).toThrow(ArgumentException);
    expect(whyCannotStartDraft(cards, rules, seatsOf(12))).not.toBeNull();
    expect(whyCannotStartDraft(cards, rules, seatsOf(12, 12))).toBeNull();
  });

  // ---- tests this port adds ----
  it('[web] a refused command returns the same session', () => {
    const s = startDraft(cards, rules, seatsOf(12, 12), 1n);
    const r = draftApply(s, { type: 'DraftPass', seat: turn(s) });
    expect(r.error).not.toBeNull();
    expect(r.session).toBe(s);
  });

  it('[web] draft-2p replay: same seeded order, same picks and log', () => {
    const file = JSON.parse(
      readFileSync(join(import.meta.dirname, 'replays', 'draft-2p-1000501.json'), 'utf8'),
    ) as {
      seed: string; rules: { rounds: number; armyPoints: number; draftStyle: MatchRules['draftStyle'] };
      seats: { seat: number; zoneSize: number }[]; pool: string[];
      steps: { command: { type: 'DraftPick' | 'DraftPass'; seat: number; cardId?: string } }[];
      final: { order: number[]; picks: Record<string, string[]>; log: { seat: number; cardId: string | null }[] };
    };
    const all = realCards();
    const pool = new Map(file.pool.map((id) => [id, all.get(id)!] as const));
    const r: MatchRules = { rounds: file.rules.rounds, armyPoints: file.rules.armyPoints, draftStyle: file.rules.draftStyle };
    let s = startDraft(pool, r, file.seats, BigInt(file.seed));
    expect(s.order).toEqual(file.final.order);
    for (const step of file.steps) {
      const c = step.command;
      s = ok(draftApply(s, c.type === 'DraftPick' ? { type: 'DraftPick', seat: c.seat, cardId: c.cardId! } : { type: 'DraftPass', seat: c.seat }));
    }
    expect(s.order).toEqual(file.final.order);
    expect(s.log).toEqual(file.final.log);
    for (const [seat, ids] of Object.entries(file.final.picks)) expect(picksOf(s, Number(seat))).toEqual(ids);
  });
});
