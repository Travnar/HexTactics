// Ported from tests/Tactics.Ai.Tests/TurnDraftPickerTests.cs
import {
  type DraftSeat,
  type DraftSession,
  type MatchRules,
  draftCost,
  draftDone,
  draftOptions,
  draftPass,
  draftPick,
  draftTurn,
  picksOf,
  startDraft,
  validateDraft,
} from '@shackle/rules';
import { describe, expect, it } from 'vitest';
import { cards as loadCards } from '../../rules/test/helpers/testGames';
import { chooseDraftPick } from '../src/index';

const cards = loadCards();

function run(start: DraftSession, seed: bigint): [DraftSession, number] {
  let s = start;
  let actions = 0;
  while (!draftDone(s) && actions < 200) {
    const seat = draftTurn(s)!;
    const card = chooseDraftPick(s, seat, seed + BigInt(actions));
    const r = card === null ? draftPass(s, seat) : draftPick(s, seat, card);
    expect(r.error).toBeNull();
    s = r.session;
    actions++;
  }
  return [s, actions];
}

const seatsOf = (n: number): DraftSeat[] => Array.from({ length: n }, (_, i) => ({ seat: i, zoneSize: 12 }));

describe('TurnDraftPickerTests', () => {
  it.each([[2, 150], [3, 300], [4, 600], [2, 600]])('ComputerOnlyDraft_Finishes', (players, points) => {
    const rules: MatchRules = { rounds: 12, armyPoints: points, draftStyle: 'OnePerMatch' };
    const seats = seatsOf(players);
    for (let seed = 1n; seed <= 5n; seed++) {
      const [s, actions] = run(startDraft(cards, rules, seats, seed), seed);
      expect(draftDone(s), `not done after ${actions} actions`).toBe(true);
      const all: string[] = [];
      for (const seat of seats) {
        const picks = picksOf(s, seat.seat);
        expect(validateDraft(cards, picks, points, 12, 'OnePerMatch')).toBeNull();
        all.push(...picks);
      }
      expect(all.length).toBe(new Set(all).size);
    }
  });

  it('Choose_IsDeterministic', () => {
    const s = startDraft(cards, { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' }, seatsOf(2), 3n);
    const seat = draftTurn(s)!;
    expect(chooseDraftPick(s, seat, 42n)).toBe(chooseDraftPick(s, seat, 42n));
    expect(draftOptions(s, seat)).toContain(chooseDraftPick(s, seat, 42n));
  });

  it('Computer_SpendsMostOfItsPoints', () => {
    const rules: MatchRules = { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' };
    const [s] = run(startDraft(cards, rules, seatsOf(2), 8n), 8n);
    for (const seat of [0, 1]) expect(draftCost(cards, picksOf(s, seat))).toBeGreaterThanOrEqual(200);
  });
});
