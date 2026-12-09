// Ported from tests/Tactics.Rules.Tests/ViewTests.cs (ViewTests, AllyViewTests, ViewRoundTwoTests).
// The [web] tests below check things no C# test does: the coffer blanking, that viewFor does not mutate its source, and
// faceDown on states whose orders are set directly.
import { describe, expect, it } from 'vitest';
import { assignOrders, attackFigure, endActivation, type MoveFigure } from '../src/commands';
import { apply } from '../src/gameRules';
import { fromOffsetOddR, hexEq } from '../src/hex';
import { createGame } from '../src/gameSetup';
import { activePlayer, type GameState, type PlayerSlot } from '../src/gameState';
import { legalCommandsForTurn } from '../src/legalCommands';
import { HIDDEN, faceDown, observerView, viewFor } from '../src/playerView';
import { rng } from '../src/rng';
import { P, armies, cards, faceToward, flat, place, slots, twoPlayer } from './helpers/testGames';
import { U, allOrders, doCmd, endUntilActive, three } from './helpers/driver';

const setOrders = (s: GameState): GameState => ({
  ...s,
  phase: 'Turns',
  orders: new Map([
    [0, ['0:warden_halveth', '0:chainspeaker_orra', '0:gaol_sentinels']],
    [1, ['1:kesh_brokenchain', '1:vell_thornwise', '1:ashmark_skirmishers']],
    [2, ['2:gaol_sentinels', '2:warden_halveth', '2:chainspeaker_orra']],
  ]),
  revealedCount: new Map([[0, 1], [1, 1], [2, 1]]),
  feints: new Map([[0, '0:gaol_sentinels'], [1, '1:vell_thornwise'], [2, '2:warden_halveth']]),
});

const threeInTurnsDirect = (): GameState =>
  setOrders(createGame(flat(12, 10, 3), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound'), 4n));

const threeInTurns = (): GameState => {
  const s = createGame(flat(12, 10, 3), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound'), 4n);
  return allOrders(s,
    ['warden_halveth', 'chainspeaker_orra', 'gaol_sentinels'],
    ['kesh_brokenchain', 'vell_thornwise', 'ashmark_skirmishers'],
    ['gaol_sentinels', 'warden_halveth', 'chainspeaker_orra'])[0];
};

describe('ViewTests', () => {
  it('View_HidesEveryOtherPlayersUnrevealedOrders', () => {
    const s = threeInTurns();
    const v = viewFor(s, P(1));
    for (const p of [P(0), P(2)]) {
      const revealed = s.revealedCount.get(p)!;
      for (let k = 0; k < 3; k++) expect(v.orders.get(p)![k]).toBe(k < revealed ? s.orders.get(p)![k] : '');
    }
    expect([...v.orders.get(P(0))!, ...v.orders.get(P(2))!]).toContain('');
  });

  it('View_KeepsOwnOrders', () => {
    const s = threeInTurns();
    expect(viewFor(s, P(1)).orders.get(P(1))).toEqual(s.orders.get(P(1)));
  });

  it('View_HidesSubmittedOrdersDuringAssignment', () => {
    let s = twoPlayer();
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth'))));
    for (const o of viewFor(s, P(1)).orders.get(P(0))!) expect(o).toBe('');
  });

  it('View_ScrubsRng', () => {
    expect(viewFor(threeInTurns(), P(0)).rng).toEqual(rng(0n));
  });

  it('Legal_AllApplyOk', () => {
    const s = threeInTurns();
    // make the active unit's figures able to both move and attack
    const active = activePlayer(s);
    const legal = legalCommandsForTurn(s);
    expect(legal.some((c) => c.type === 'MoveFigure')).toBe(true);
    for (const c of legal) {
      const r = apply(s, c);
      expect(r.ok, `${JSON.stringify(c)}: ${r.error}`).toBe(true);
    }
    for (const c of legal) expect(c.player).toBe(active);
  });

  it('Legal_IncludesAttacksAndLeap', () => {
    let s = twoPlayer(1n, flat(14, 10, 2, (c, r) => (c === 6 && r === 5 ? 4 : 0)));
    [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(1));
    s = faceToward(place(place(s, 6, 5, 5), 1, 4, 5), 6, fromOffsetOddR(4, 5));
    const legal = legalCommandsForTurn(s);
    expect(legal).toContainEqual(attackFigure(P(1), 6, 1));
    const moves = legal.filter((c): c is MoveFigure => c.type === 'MoveFigure');
    expect(moves.some((m) => m.useLeap && hexEq(m.destination, fromOffsetOddR(6, 5)))).toBe(true);
    expect(moves.some((m) => !m.useLeap && hexEq(m.destination, fromOffsetOddR(6, 5)))).toBe(false);
    for (const c of legal) expect(apply(s, c).ok, JSON.stringify(c)).toBe(true);
  });

  it('Legal_AlwaysIncludesEndActivation', () => {
    const s = threeInTurns();
    expect(legalCommandsForTurn(s)).toContainEqual(endActivation(activePlayer(s)));
  });

  it('Legal_EmptyOutsideTurns', () => {
    expect(legalCommandsForTurn(twoPlayer())).toEqual([]);
  });

  it('[web] View_ScrubsRng_AndBlanksCoffers_AndKeepsTheOriginal', () => {
    const s = { ...threeInTurnsDirect(), rng: rng(12345n) };
    const v = viewFor(s, P(0));
    expect(v.rng).toEqual(rng(0n));
    expect(s.rng).toEqual(rng(12345n));
    expect(s.orders.get(1)![1]).toBe('1:vell_thornwise'); // the source state is not mutated
    const withCoffers: GameState = { ...s, coffers: new Map([['1,1', 'Ember'], ['2,3', 'Snare']]) };
    expect([...viewFor(withCoffers, P(0)).coffers]).toEqual([['1,1', 'Unknown'], ['2,3', 'Unknown']]);
    expect(withCoffers.coffers.get('1,1')).toBe('Ember');
  });

  it('[web] faceDown lists the unrevealed orders and the Feint, sorted by unit id', () => {
    const s = threeInTurnsDirect();
    expect(faceDown(s, P(0))).toEqual(['0:chainspeaker_orra', '0:gaol_sentinels', '0:gaol_sentinels']);
    expect(faceDown({ ...s, phase: 'AssignOrders' }, P(0))).toEqual([]);
    expect(faceDown({ ...s, orders: new Map() }, P(0))).toEqual([]);
  });
});

describe('AllyViewTests', () => {
  /** Seats 0 and 1 on team 0, seat 2 on team 1; every seat has placed its orders and a Feint; turns have begun. */
  const twoVsOne = (): GameState => {
    const sl: PlayerSlot[] = [
      { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 },
      { id: P(1), team: 0, armyId: 'unfettered', startZone: 1 },
      { id: P(2), team: 1, armyId: 'ironbound', startZone: 2 },
    ];
    let s = createGame(flat(12, 10, 3), cards(), armies(), sl, 4n);
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth')), U(0, 'chainspeaker_orra')));
    [s] = doCmd(s, assignOrders(P(1), three(U(1, 'kesh_brokenchain')), U(1, 'vell_thornwise')));
    [s] = doCmd(s, assignOrders(P(2), three(U(2, 'gaol_sentinels')), U(2, 'warden_halveth')));
    return s;
  };

  it('Ally_SeesTeammatesOrdersAndFeint', () => {
    const s = twoVsOne();
    const v = viewFor(s, P(0));
    expect(v.orders.get(P(1))).toEqual(s.orders.get(P(1)));
    expect(v.feints.get(P(1))).toBe(s.feints.get(P(1)));
    expect(v.feints.get(P(0))).toBe(s.feints.get(P(0)));
  });

  it('Enemy_StillSeesHiddenOrders', () => {
    const s = twoVsOne();
    const v = viewFor(s, P(0));
    const revealed = s.revealedCount.get(P(2)) ?? 0;
    for (let k = revealed; k < 3; k++) expect(v.orders.get(P(2))![k]).toBe(HIDDEN);
    expect(v.feints.has(P(2))).toBe(false);
    const enemyView = viewFor(s, P(2));
    expect(enemyView.feints.has(P(0))).toBe(false);
    expect(enemyView.feints.has(P(1))).toBe(false);
  });

  it('TwoPlayerView_Unchanged', () => {
    let s = twoPlayer();
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth'))));
    for (const o of viewFor(s, P(1)).orders.get(P(0))!) expect(o).toBe(HIDDEN);
  });
});

describe('ViewRoundTwoTests', () => {
  it('View_HidesNewOrdersInRoundTwo', () => {
    let s = twoPlayer();
    [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
    while (s.phase === 'Turns') [s] = doCmd(s, endActivation(activePlayer(s)));
    expect(s.round).toBe(2);
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'chainspeaker_orra'))));
    for (const o of viewFor(s, P(1)).orders.get(P(0))!) expect(o).toBe('');
  });
});

describe('[web] observerView', () => {
  it('[web] hides every unrevealed order, every Feint and every coffer face, and keeps revealed orders', () => {
    const s: GameState = { ...threeInTurnsDirect(), coffers: new Map([['1,1', 'Ember']]) };
    const v = observerView(s);
    for (const p of [P(0), P(1), P(2)]) {
      const revealed = s.revealedCount.get(p)!;
      expect(v.orders.get(p)).toEqual(s.orders.get(p)!.map((id, k) => (k < revealed ? id : HIDDEN)));
    }
    expect(v.feints.size).toBe(0);
    expect([...v.coffers]).toEqual([['1,1', 'Unknown']]);
    expect(v.rng).toEqual(rng(0n));
    // The source is untouched.
    expect(s.feints.size).toBe(3);
    expect(s.coffers.get('1,1')).toBe('Ember');
  });
});
