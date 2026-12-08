// Ported from tests/Tactics.Rules.Tests/FeintTests.cs
import { describe, expect, it } from 'vitest';
import { assignOrders, endActivation } from '../src/commands';
import type { GameEvent } from '../src/events';
import { activePlayer } from '../src/gameState';
import { faceDown, viewFor } from '../src/playerView';
import { P, only, twoPlayer } from './helpers/testGames';
import { U, doCmd, reject, three } from './helpers/driver';

describe('FeintTests', () => {
  it('Feint_IsKeptWithTheOrders', () => {
    let s = twoPlayer();
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth')), U(0, 'gaol_sentinels')));
    expect(s.feints.get(P(0))).toBe(U(0, 'gaol_sentinels'));
  });

  it('Feint_IsOptional', () => {
    let s = twoPlayer();
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth'))));
    expect(s.feints.has(P(0))).toBe(false);
  });

  it('Feint_MustSitOnYourOwnStandingUnit', () => {
    const s = twoPlayer();
    reject(s, assignOrders(P(0), three(U(0, 'warden_halveth')), U(1, 'kesh_brokenchain')));
    reject(s, assignOrders(P(0), three(U(0, 'warden_halveth')), '0:nobody'));
    const gone = only(s, ...s.units.get(U(0, 'warden_halveth'))!.figureIds, ...s.units.get(U(1, 'kesh_brokenchain'))!.figureIds);
    reject(gone, assignOrders(P(0), three(U(0, 'warden_halveth')), U(0, 'gaol_sentinels')));
  });

  it('Feint_NeverStartsATurn_AndIsGoneNextRound', () => {
    let s = twoPlayer();
    const events: GameEvent[] = [];
    let ev: GameEvent[];
    [s, ev] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth')), U(0, 'gaol_sentinels')));
    events.push(...ev);
    [s, ev] = doCmd(s, assignOrders(P(1), three(U(1, 'kesh_brokenchain')), U(1, 'vell_thornwise')));
    events.push(...ev);
    while (s.phase === 'Turns') {
      [s, ev] = doCmd(s, endActivation(activePlayer(s)));
      events.push(...ev);
    }
    const started = events.flatMap((e) => (e.type === 'TurnStarted' ? [e.unitId] : []));
    expect(started).toHaveLength(6);
    expect(started).not.toContain(U(0, 'gaol_sentinels'));
    expect(started).not.toContain(U(1, 'vell_thornwise'));
    expect(s.phase).toBe('AssignOrders');
    expect(s.feints.size).toBe(0);
  });

  it('View_HidesOtherPlayersFeints_ButKeepsYourOwn', () => {
    let s = twoPlayer();
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth')), U(0, 'gaol_sentinels')));
    [s] = doCmd(s, assignOrders(P(1), three(U(1, 'kesh_brokenchain')), U(1, 'vell_thornwise')));
    const v = viewFor(s, P(0));
    expect(v.feints.get(P(0))).toBe(U(0, 'gaol_sentinels'));
    expect(v.feints.has(P(1))).toBe(false);
  });

  it('FaceDown_ListsEveryUnrevealedMarker_FeintIncluded_InNoTellingOrder', () => {
    let s = twoPlayer();
    [s] = doCmd(s, assignOrders(P(0), [U(0, 'warden_halveth'), U(0, 'gaol_sentinels'), U(0, 'warden_halveth')], U(0, 'chainspeaker_orra')));
    [s] = doCmd(s, assignOrders(P(1), three(U(1, 'kesh_brokenchain')), U(1, 'vell_thornwise')));
    const down = faceDown(s, P(0));
    const revealed = s.revealedCount.get(P(0))!;
    // C# string.Ordinal ordering is by UTF-16 code unit, as JS's default sort is.
    const expected = [...s.orders.get(P(0))!.slice(revealed), U(0, 'chainspeaker_orra')].sort();
    expect(down).toEqual(expected);
  });

  it('FaceDown_IsEmptyWhileOrdersAreBeingChosen', () => {
    let s = twoPlayer();
    [s] = doCmd(s, assignOrders(P(0), three(U(0, 'warden_halveth')), U(0, 'gaol_sentinels')));
    expect(faceDown(s, P(0))).toEqual([]);
  });
});
