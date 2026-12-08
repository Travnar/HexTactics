// Ported from tests/Tactics.Rules.Tests/RulesFlowTests.cs
import { describe, expect, it } from 'vitest';
import { wounds as combatWounds } from '../src/combat';
import { assignOrders, attackFigure, endActivation, moveFigure } from '../src/commands';
import { blades, shields } from '../src/dice';
import { hexFromKey } from '../src/hex';
import { reachable } from '../src/movement';
import { MAX_ROUNDS } from '../src/constants';
import type { GameEvent } from '../src/events';
import { createGame } from '../src/gameSetup';
import { activePlayer, type GameState, type PlayerSlot } from '../src/gameState';
import { fromOffsetOddR, hexEq } from '../src/hex';
import { P, armies, cards, faceToward, flat, only, place, slots, twoPlayer } from './helpers/testGames';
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

  it('UnitWithTwoMarkers_ActivatesTwice_StateResets', () => {
    let s = flat2();
    [s] = allOrders(s, [HALVETH, HALVETH, ORRA], three(KESH));
    [s] = endUntilActive(s, P(0));
    const start = s.figures.get(1)!.hex;
    const dest1 = [...reachable(s, 1, false).keys()].map(hexFromKey).sort((a, b) => a.q - b.q || a.r - b.r)[0]!;
    [s] = doCmd(s, moveFigure(P(0), 1, dest1));
    [s] = doCmd(s, endActivation(P(0)));
    [s] = endUntilActive(s, P(0));
    expect(s.current!.unitId).toBe(U(0, HALVETH));
    expect(s.current!.moved.size).toBe(0);
    // C# takes the first key in dictionary order; the TS map keeps that order (see PORT-NOTES.md).
    const dest2 = [...reachable(s, 1, false).keys()].map(hexFromKey).find((h) => !hexEq(h, start))!;
    [s] = doCmd(s, moveFigure(P(0), 1, dest2));
    expect(s.figures.get(1)!.hex).toEqual(dest2);
  });

  function halvethTurnNextToKesh(seed = 1n, halvethWounds = 0): GameState {
    let s = flat2(seed);
    [s] = allOrders(s, three(HALVETH), three(KESH));
    [s] = endUntilActive(s, P(0));
    s = faceToward(faceToward(place(place(s, 1, 5, 5), 6, 6, 5), 1, H(6, 5)), 6, H(5, 5));
    return { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, wounds: halvethWounds }) };
  }

  const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
    events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

  it('Move_AfterAttack_Rejected', () => {
    let s = halvethTurnNextToKesh();
    [s] = doCmd(s, attackFigure(P(0), 1, 6));
    reject(s, moveFigure(P(0), 1, H(4, 5)));
    reject(s, attackFigure(P(0), 1, 6));
  });

  it('Squad_EachFigureMovesThenAttacksOnce', () => {
    let s = flat2();
    [s] = allOrders(s, three(SENTINELS), three(KESH));
    [s] = endUntilActive(s, P(0));
    s = place(place(place(place(s, 3, 5, 5), 4, 3, 3), 5, 2, 2), 6, 7, 5);
    [s] = doCmd(s, moveFigure(P(0), 3, H(6, 5)));
    reject(s, moveFigure(P(0), 3, H(5, 5)));
    [s] = doCmd(s, moveFigure(P(0), 4, H(3, 4)));
    [s] = doCmd(s, attackFigure(P(0), 3, 6));
    reject(s, attackFigure(P(0), 3, 6));
    reject(s, moveFigure(P(0), 5, H(2, 3)));
    reject(s, moveFigure(P(0), 1, H(2, 3))); // not part of the active unit
  });

  it('Disengage_AppliesWoundsWithoutDefense', () => {
    for (let seed = 1n; seed < 50n; seed++) {
      let s = halvethTurnNextToKesh(seed);
      let events: GameEvent[];
      [s, events] = doCmd(s, moveFigure(P(0), 1, H(3, 5)));
      const strikes = ofType(events, 'DisengageStruck');
      expect(strikes).toHaveLength(1);
      const strike = strikes[0]!;
      expect(strike.strikerId).toBe(6);
      expect(strike.moverId).toBe(1);
      expect(strike.faces).toHaveLength(1);
      expect(strike.wounds).toBe(blades(strike.faces));
      expect(s.figures.get(1)!.wounds).toBe(strike.wounds);
    }
  });

  it('DisengageKill_StopsMovementAndChecksVictory', () => {
    for (let seed = 1n; seed < 100n; seed++) {
      let s = only(halvethTurnNextToKesh(seed, 4), 1, 6);
      let events: GameEvent[];
      [s, events] = doCmd(s, moveFigure(P(0), 1, H(2, 5)));
      const strikes = ofType(events, 'DisengageStruck');
      expect(strikes).toHaveLength(1);
      if (strikes[0]!.wounds === 0) continue;
      expect(s.figures.has(1)).toBe(false);
      expect(events).toContainEqual({ type: 'FigureDestroyed', figureId: 1 });
      expect(ofType(events, 'FigureMoved').some((m) => m.path.some((h) => hexEq(h, H(4, 5))))).toBe(false);
      expect(events).toContainEqual({ type: 'PlayerEliminated', player: P(0) });
      expect(events).toContainEqual({ type: 'GameEnded', winningTeam: 1, isDraw: false });
      expect(s.phase).toBe('GameOver');
      return;
    }
    expect.fail('no seed produced a disengage wound');
  });

  it('Attack_ResolvesDiceAndWounds', () => {
    let s = halvethTurnNextToKesh(3n);
    let events: GameEvent[];
    [s, events] = doCmd(s, attackFigure(P(0), 1, 6));
    const resolved = ofType(events, 'AttackResolved');
    expect(resolved).toHaveLength(1);
    const a = resolved[0]!;
    expect(a.attackFaces).toHaveLength(3);
    expect(a.defenseFaces).toHaveLength(2);
    expect(a.wounds).toBe(combatWounds(blades(a.attackFaces), shields(a.defenseFaces)));
    expect(s.figures.get(6)!.wounds).toBe(a.wounds);
    if (a.wounds > 0) expect(events).toContainEqual({ type: 'FigureWounded', figureId: 6, wounds: a.wounds, remainingLife: 6 - a.wounds });
  });

  it('LastFigureDies_GameEndsWithWinner', () => {
    for (let seed = 1n; seed < 200n; seed++) {
      let s = only(halvethTurnNextToKesh(seed), 1, 6);
      s = { ...s, figures: new Map(s.figures).set(6, { ...s.figures.get(6)!, wounds: 5 }) };
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 1, 6));
      if (ofType(events, 'AttackResolved')[0]!.wounds === 0) continue;
      expect(events).toContainEqual({ type: 'FigureDestroyed', figureId: 6 });
      expect(events.at(-1)).toEqual({ type: 'GameEnded', winningTeam: 0, isDraw: false });
      expect(s.winningTeam).toBe(0);
      reject(s, endActivation(P(0)));
      return;
    }
    expect.fail('no kill found');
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

  it('SameSeedSameCommands_SameEvents', () => {
    // C# compares Driver.Json(events) + the Rng; here the events and Rng are serialised with JSON.stringify.
    const run = (): string => {
      let s = halvethTurnNextToKesh(11n);
      const ev: GameEvent[] = [];
      let e: GameEvent[];
      [s, e] = doCmd(s, attackFigure(P(0), 1, 6));
      ev.push(...e);
      [s, e] = doCmd(s, endActivation(P(0)));
      ev.push(...e);
      s = endAll(s, ev);
      return JSON.stringify([ev, s.rng], (_k, v: unknown) =>
        typeof v === 'bigint' ? v.toString() : v instanceof Map ? [...v.entries()] : v);
    };
    expect(run()).toBe(run());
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

  it('ThreePlayers_LastTeamStandingWins', () => {
    for (let seed = 1n; seed < 200n; seed++) {
      let s = createGame(flat(12, 10, 3), cards(), armies(), slots('ironbound', 'unfettered', 'unfettered'), seed);
      // leave Halveth (seat 0), one Kesh (seat 1, nearly dead); seat 2 already wiped
      const kesh1 = s.units.get(U(1, KESH))!.figureIds[0]!;
      s = place(place(only(s, 1, kesh1), 1, 5, 5), kesh1, 6, 5);
      s = { ...s, figures: new Map(s.figures).set(kesh1, { ...s.figures.get(kesh1)!, wounds: 5 }) };
      [s] = allOrders(s, three(HALVETH), three(KESH), null);
      [s] = endUntilActive(s, P(0));
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 1, kesh1));
      if (ofType(events, 'AttackResolved')[0]!.wounds === 0) continue;
      expect(events.at(-1)).toEqual({ type: 'GameEnded', winningTeam: 0, isDraw: false });
      return;
    }
    expect.fail('no kill found');
  });

  it('Teammates_AreNotEnemies', () => {
    const teams: PlayerSlot[] = [
      { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 }, { id: P(1), team: 1, armyId: 'unfettered', startZone: 1 },
      { id: P(2), team: 0, armyId: 'unfettered', startZone: 2 }, { id: P(3), team: 1, armyId: 'ironbound', startZone: 3 },
    ];
    let s = createGame(flat(12, 10, 4), cards(), armies(), teams, 2n);
    [s] = allOrders(s, three(HALVETH), three(KESH), three(KESH), three(HALVETH));
    [s] = endUntilActive(s, P(0));
    const ally = s.units.get(U(2, KESH))!.figureIds[0]!;
    s = place(place(s, 1, 5, 5), ally, 6, 5);
    reject(s, attackFigure(P(0), 1, ally));
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(7, 5))); // through the ally
    expect(ofType(events, 'DisengageStruck')).toEqual([]);
    expect(s.figures.get(1)!.hex).toEqual(H(7, 5));
  });

  it('[web] four-player initiative gives a valid turn order', () => {
    // Over many seeds: the turn order is a permutation of the seats, and every first roll is a d20 value.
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
