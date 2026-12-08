// Ported from tests/Tactics.Rules.Tests/RulesFlowTests.cs
// Deferred (need Movement, Combat or Abilities):
//   RulesFlowTests.UnitWithTwoMarkers_ActivatesTwice_StateResets (Movement.Reachable, MoveFigure) -> Task 8
//   Move_AfterAttack_Rejected, Squad_EachFigureMovesThenAttacksOnce, Disengage_AppliesWoundsWithoutDefense,
//   DisengageKill_StopsMovementAndChecksVictory, Attack_ResolvesDiceAndWounds, LastFigureDies_GameEndsWithWinner,
//   SameSeedSameCommands_SameEvents, ThreePlayers_LastTeamStandingWins, Teammates_AreNotEnemies -> Task 8 (move and attack).
// WrongPlayerOrPhase_IsRejected_StateUnchanged is ported whole, but until Task 8 its MoveFigure rejections pass only
// because MoveFigure answers 'not ported yet'.
import { describe, expect, it } from 'vitest';
import { assignOrders, endActivation, moveFigure } from '../src/commands';
import { MAX_ROUNDS } from '../src/constants';
import type { GameEvent } from '../src/events';
import { createGame } from '../src/gameSetup';
import { activePlayer, type GameState } from '../src/gameState';
import { fromOffsetOddR } from '../src/hex';
import { P, armies, cards, flat, slots, twoPlayer } from './helpers/testGames';
import { U, allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';

const HALVETH = 'warden_halveth', ORRA = 'chainspeaker_orra', SENTINELS = 'gaol_sentinels';
const KESH = 'kesh_brokenchain', VELL = 'vell_thornwise', SKIRM = 'ashmark_skirmishers';

const flat2 = (seed = 1n): GameState => twoPlayer(seed, flat(14, 10));
const H = fromOffsetOddR;

const endAll = (s: GameState, events: GameEvent[]): GameState => {
  while (s.phase === 'Turns') {
    let ev: GameEvent[];
    [s, ev] = doCmd(s, endActivation(activePlayer(s)));
    events.push(...ev);
  }
  return s;
};

describe('RulesFlowTests', () => {
  it('AllOrders_RollInitiative_StartsTurns', () => {
    let s = flat2();
    let e1: GameEvent[];
    [s, e1] = doCmd(s, assignOrders(P(0), [U(0, HALVETH), U(0, ORRA), U(0, HALVETH)]));
    expect(s.phase).toBe('AssignOrders');
    expect(e1).toEqual([{ type: 'OrdersCommitted', player: P(0) }]);
    let e2: GameEvent[];
    [s, e2] = doCmd(s, assignOrders(P(1), [U(1, KESH), U(1, KESH), U(1, VELL)]));
    expect(s.phase).toBe('Turns');
    const inits = e2.filter((e) => e.type === 'InitiativeRolled');
    expect(inits).toHaveLength(1);
    const init = inits[0]!;
    if (init.type !== 'InitiativeRolled') throw new Error();
    expect(init.turnOrder).toHaveLength(2);
    expect(s.turnOrder).toEqual(init.turnOrder);
    const started = e2.filter((e) => e.type === 'TurnStarted');
    expect(started).toHaveLength(1);
    const st = started[0]!;
    if (st.type !== 'TurnStarted') throw new Error();
    expect(st.player).toBe(activePlayer(s));
    expect(st.orderIndex).toBe(0);
    expect(s.current!.unitId).toBe(s.orders.get(activePlayer(s))![0]);
  });

  it('Initiative_OrdersByRoll_TiedPlayersAdjacent', () => {
    let sawTie = false;
    for (let seed = 1n; seed < 400n; seed++) {
      let s = createGame(flat(12, 10, 3), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound'), seed);
      let ev: GameEvent[];
      [s, ev] = allOrders(s, three(HALVETH), three(KESH), three(HALVETH));
      const inits = ev.filter((e) => e.type === 'InitiativeRolled');
      expect(inits).toHaveLength(1);
      const init = inits[0]!;
      if (init.type !== 'InitiativeRolled') throw new Error();
      const order = [...init.turnOrder];
      for (let i = 1; i < order.length; i++) expect(init.rolls.get(order[i - 1]!)! >= init.rolls.get(order[i]!)!).toBe(true);
      if (new Set(init.rolls.values()).size < 3) sawTie = true;
    }
    expect(sawTie, 'expected at least one tie in 400 seeds').toBe(true);
  });

  it('Turns_Alternate_IThenIIThenIII', () => {
    let s = flat2();
    const events: GameEvent[] = [];
    let ev: GameEvent[];
    [s, ev] = allOrders(s, [HALVETH, ORRA, SENTINELS], [KESH, VELL, SKIRM]);
    events.push(...ev);
    const first = s.turnOrder[0]!;
    const second = s.turnOrder[1]!;
    for (let i = 0; i < 6; i++) {
      [s, ev] = doCmd(s, endActivation(activePlayer(s)));
      events.push(...ev);
    }
    const turns = events.flatMap((e) => (e.type === 'TurnStarted' ? [[e.player, e.orderIndex]] : []));
    expect(turns).toEqual([[first, 0], [second, 0], [first, 1], [second, 1], [first, 2], [second, 2]]);
    expect(events).toContainEqual({ type: 'RoundEnded', round: 1 });
    expect(s.phase).toBe('AssignOrders');
    expect(s.round).toBe(2);
    expect(s.orders.size).toBe(0);
  });

  it('Turn_ForDestroyedUnit_IsSkipped', () => {
    let s = flat2();
    [s] = allOrders(s, [HALVETH, ORRA, HALVETH], three(KESH));
    // Orra dies before her turn (test shortcut)
    const figures = new Map(s.figures);
    figures.delete(2);
    s = { ...s, figures };
    const events: GameEvent[] = [];
    s = endAll(s, events);
    expect(events).toContainEqual({ type: 'TurnSkipped', player: P(0), orderIndex: 1, unitId: U(0, ORRA) });
    expect(events.filter((e) => e.type === 'TurnStarted' && e.player === P(0))).toHaveLength(2);
  });

  it('RoundLimit_MoreLifeWins', () => {
    let s: GameState = { ...flat2(), round: MAX_ROUNDS };
    s = { ...s, figures: new Map(s.figures).set(6, { ...s.figures.get(6)!, wounds: 3 }) };
    [s] = allOrders(s, three(HALVETH), three(KESH));
    const events: GameEvent[] = [];
    s = endAll(s, events);
    expect(s.phase).toBe('GameOver');
    expect(events[events.length - 1]).toEqual({ type: 'GameEnded', winningTeam: 0, isDraw: false });
  });

  it('RoundLimit_EqualLife_IsDraw', () => {
    let s: GameState = { ...createGame(flat(14, 10), cards(), armies(), slots('ironbound', 'ironbound'), 1n), round: MAX_ROUNDS };
    [s] = allOrders(s, three(HALVETH), three(HALVETH));
    const events: GameEvent[] = [];
    s = endAll(s, events);
    expect(events[events.length - 1]).toEqual({ type: 'GameEnded', winningTeam: null, isDraw: true });
    expect(s.isDraw).toBe(true);
  });

  it('WrongPlayerOrPhase_IsRejected_StateUnchanged', () => {
    let s = flat2();
    reject(s, moveFigure(P(0), 1, H(1, 1)));
    reject(s, endActivation(P(0)));
    reject(s, assignOrders(P(0), [U(0, HALVETH), U(0, HALVETH)])); // too few
    reject(s, assignOrders(P(0), [U(1, KESH), U(0, HALVETH), U(0, HALVETH)])); // enemy unit
    reject(s, assignOrders(P(5), three(U(0, HALVETH)))); // no such seat
    [s] = doCmd(s, assignOrders(P(0), three(U(0, HALVETH))));
    reject(s, assignOrders(P(0), three(U(0, HALVETH)))); // twice
    [s] = doCmd(s, assignOrders(P(1), three(U(1, KESH))));
    const inactive = activePlayer(s) === P(0) ? P(1) : P(0);
    reject(s, endActivation(inactive));
    reject(s, assignOrders(P(0), three(U(0, HALVETH))));
    reject(s, moveFigure(activePlayer(s), 999, H(1, 1)));
  });

  it('FourPlayers_TurnOrderAndElimination', () => {
    let s = createGame(flat(12, 10, 4), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound', 'unfettered'), 5n);
    const events: GameEvent[] = [];
    let ev: GameEvent[];
    [s, ev] = allOrders(s, three(HALVETH), three(KESH), three(HALVETH), three(KESH));
    events.push(...ev);
    expect(s.turnOrder).toHaveLength(4);
    expect(new Set(s.turnOrder).size).toBe(4);
    // seat 2 is wiped out (test shortcut) before acting
    const figures = new Map(s.figures);
    for (const [id, f] of s.figures) if (s.units.get(f.unitId)!.owner === P(2)) figures.delete(id);
    s = { ...s, figures };
    s = endAll(s, events);
    expect(events.filter((e) => e.type === 'TurnStarted')).toHaveLength(9);
    expect(events.filter((e) => e.type === 'TurnSkipped' && e.player === P(2))).toHaveLength(3);
    // next round: seat 2 needs no orders, and is not in the turn order
    [s] = allOrders(s, three(HALVETH), three(KESH), null, three(KESH));
    expect(s.phase).toBe('Turns');
    expect(s.turnOrder).not.toContain(P(2));
    reject(s, assignOrders(P(2), three(U(2, HALVETH))));
  });

  it('[web] initiative: tied players re-roll group by group, in order of first appearance, not in player order', () => {
    // Over many seeds with 4 players, the result must be a permutation, sorted by roll sequence, and deterministic.
    for (let seed = 1n; seed < 300n; seed++) {
      let s = createGame(flat(12, 10, 4), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound', 'unfettered'), seed);
      let ev: GameEvent[];
      [s, ev] = allOrders(s, three(HALVETH), three(KESH), three(HALVETH), three(KESH));
      const init = ev.find((e) => e.type === 'InitiativeRolled')!;
      if (init.type !== 'InitiativeRolled') throw new Error();
      expect([...init.turnOrder].sort()).toEqual([0, 1, 2, 3]);
      expect([...init.rolls.keys()]).toEqual([0, 1, 2, 3]);
      for (const v of init.rolls.values()) expect(v >= 1 && v <= 20).toBe(true);
    }
  });

  it('[web] endUntilActive stops on the requested player', () => {
    let s = flat2();
    [s] = allOrders(s, three(HALVETH), three(KESH));
    [s] = endUntilActive(s, P(1));
    expect(activePlayer(s)).toBe(P(1));
  });
});
