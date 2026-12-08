// Ported from tests/Tactics.Rules.Tests/ViewTests.cs (ViewTests, AllyViewTests, ViewRoundTwoTests).
// Deferred to Task 7 (they need `apply` to succeed, or LegalCommands): ViewTests.View_HidesEveryOtherPlayersUnrevealedOrders,
// View_KeepsOwnOrders, View_HidesSubmittedOrdersDuringAssignment, View_ScrubsRng, Legal_AllApplyOk, Legal_IncludesAttacksAndLeap,
// Legal_AlwaysIncludesEndActivation, Legal_EmptyOutsideTurns; AllyViewTests.Ally_SeesTeammatesOrdersAndFeint,
// Enemy_StillSeesHiddenOrders, TwoPlayerView_Unchanged; ViewRoundTwoTests.View_HidesNewOrdersInRoundTwo.
// The [web] tests below cover viewFor and faceDown now, on states whose orders are set directly.
import { describe, expect, it } from 'vitest';
import { createGame } from '../src/gameSetup';
import type { GameState, PlayerSlot } from '../src/gameState';
import { HIDDEN, faceDown, viewFor } from '../src/playerView';
import { rng } from '../src/rng';
import { P, armies, cards, flat, slots, twoPlayer } from './helpers/testGames';
import { reject } from './helpers/driver';
import { endActivation } from '../src/commands';

const threeInTurns = (): GameState => {
  const s = createGame(flat(12, 10, 3), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound'), 4n);
  return {
    ...s,
    phase: 'Turns',
    orders: new Map([
      [0, ['0:warden_halveth', '0:chainspeaker_orra', '0:gaol_sentinels']],
      [1, ['1:kesh_brokenchain', '1:vell_thornwise', '1:ashmark_skirmishers']],
      [2, ['2:gaol_sentinels', '2:warden_halveth', '2:chainspeaker_orra']],
    ]),
    revealedCount: new Map([[0, 1], [1, 1], [2, 1]]),
    feints: new Map([[0, '0:gaol_sentinels'], [1, '1:vell_thornwise'], [2, '2:warden_halveth']]),
  };
};

/** Seats 0 and 1 on team 0, seat 2 on team 1. */
const twoVsOne = (): GameState => {
  const sl: PlayerSlot[] = [
    { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 },
    { id: P(1), team: 0, armyId: 'unfettered', startZone: 1 },
    { id: P(2), team: 1, armyId: 'ironbound', startZone: 2 },
  ];
  const s = createGame(flat(12, 10, 3), cards(), armies(), sl, 4n);
  return { ...threeInTurns(), players: s.players };
};

describe('ViewTests', () => {
  it('[web] View_HidesEveryOtherPlayersUnrevealedOrders', () => {
    const s = threeInTurns();
    const v = viewFor(s, P(1));
    for (const p of [0, 2]) {
      const revealed = s.revealedCount.get(p)!;
      for (let k = 0; k < 3; k++) expect(v.orders.get(p)![k]).toBe(k < revealed ? s.orders.get(p)![k] : '');
    }
    expect([...v.orders.get(0)!, ...v.orders.get(2)!]).toContain('');
  });

  it('[web] View_KeepsOwnOrders', () => {
    const s = threeInTurns();
    expect(viewFor(s, P(1)).orders.get(1)).toEqual(s.orders.get(1));
  });

  it('[web] View_HidesSubmittedOrdersDuringAssignment', () => {
    let s = twoPlayer();
    s = { ...s, orders: new Map([[0, ['0:warden_halveth', '0:warden_halveth', '0:warden_halveth']]]) };
    for (const o of viewFor(s, P(1)).orders.get(0)!) expect(o).toBe(HIDDEN);
  });

  it('[web] View_ScrubsRng_AndBlanksCoffers_AndKeepsTheOriginal', () => {
    const s = { ...threeInTurns(), rng: rng(12345n) };
    const v = viewFor(s, P(0));
    expect(v.rng).toEqual(rng(0n));
    expect(s.rng).toEqual(rng(12345n));
    expect(s.orders.get(1)![1]).toBe('1:vell_thornwise'); // the source state is not mutated
    const withCoffers: GameState = { ...s, coffers: new Map([['1,1', 'Ember'], ['2,3', 'Snare']]) };
    expect([...viewFor(withCoffers, P(0)).coffers]).toEqual([['1,1', 'Unknown'], ['2,3', 'Unknown']]);
    expect(withCoffers.coffers.get('1,1')).toBe('Ember');
  });

  it('[web] Ally_SeesTeammatesOrdersAndFeint', () => {
    const s = twoVsOne();
    const v = viewFor(s, P(0));
    expect(v.orders.get(1)).toEqual(s.orders.get(1));
    expect(v.feints.get(1)).toBe(s.feints.get(1));
    expect(v.feints.get(0)).toBe(s.feints.get(0));
  });

  it('[web] Enemy_StillSeesHiddenOrders', () => {
    const s = twoVsOne();
    const v = viewFor(s, P(0));
    const revealed = s.revealedCount.get(2) ?? 0;
    for (let k = revealed; k < 3; k++) expect(v.orders.get(2)![k]).toBe(HIDDEN);
    expect(v.feints.has(2)).toBe(false);
    const enemyView = viewFor(s, P(2));
    expect(enemyView.feints.has(0)).toBe(false);
    expect(enemyView.feints.has(1)).toBe(false);
  });

  it('[web] faceDown lists the unrevealed orders and the Feint, sorted by unit id', () => {
    const s = threeInTurns();
    expect(faceDown(s, P(0))).toEqual(['0:chainspeaker_orra', '0:gaol_sentinels', '0:gaol_sentinels']);
    expect(faceDown({ ...s, phase: 'AssignOrders' }, P(0))).toEqual([]);
    expect(faceDown({ ...s, orders: new Map() }, P(0))).toEqual([]);
  });

  it('[web] the stub apply rejects every command and returns the same state', () => {
    reject(twoPlayer(), endActivation(P(0)));
  });
});
