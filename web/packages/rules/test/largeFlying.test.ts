// Ported from tests/Tactics.Rules.Tests/LargeFlyingTests.cs
// A large figure that flies: its head flies hex by hex over anything, one move point a step, and its tail follows onto the
// hex the head left. Both hexes it lands on must be clear of figures and terrain pieces and level. Only enemies beside the
// hexes it takes off from, and beside neither hex it lands on, strike it.
import { describe, expect, it } from 'vitest';
import { flies } from '../src/abilities';
import { type Board, type Terrain, boardWith, tileAt } from '../src/board';
import { loadCards } from '../src/cardLoader';
import { moveFigure } from '../src/commands';
import type { GameEvent } from '../src/events';
import { createGame } from '../src/gameSetup';
import { type GameState, figureAt, heightAt } from '../src/gameState';
import { fromOffsetOddR, hexEq, hexFromKey, hexKey, neighbors } from '../src/hex';
import { preview, reachable, tailAfter, tailFor } from '../src/movement';
import { ABILITY_IDS, withAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, armies, cards, flat, only, place, slots, withTail } from './helpers/testGames';

// 1 Halveth (large and flying here, Move 4, Climb 0), 6 Kesh, 7 Vell; everyone else removed.
const H = fromOffsetOddR;

/** Halveth acting, head at (5,4) and tail at (4,4); Kesh and Vell well away unless a test moves them. */
function ready(opts: { heights?: (c: number, r: number) => number; terrain?: (c: number, r: number) => Terrain; board?: Board } = {}): GameState {
  const cs = new Map(cards());
  cs.set('warden_halveth', { ...withAbility(cs.get('warden_halveth')!, ABILITY_IDS.Flying), size: 2, climb: 0 });
  let s = createGame(opts.board ?? flat(14, 10, 2, opts.heights, opts.terrain), cs, armies(), slots('ironbound', 'unfettered'), 1n);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return withTail(place(place(only(s, 1, 6, 7), 6, 12, 8), 7, 13, 9), 1, H(5, 4), H(4, 4));
}

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('LargeFlyingTests', () => {
  it('Loader_LetsALargeFigureFly', () => {
    const card = loadCards(`
      [{ "id": "a", "name": "A", "faction": "F", "kind": "Hero", "figureCount": 1, "life": 1, "move": 1, "range": 1,
         "attack": 1, "defense": 1, "climb": 1, "points": 1, "size": 2, "abilities": [{ "id": "flying" }] }]`).get('a')!;
    expect(card.size).toBe(2);
    expect(flies(card)).toBe(true);
  });

  it('RealCard_Ruinmaw_IsLargeAndFlies', () => {
    expect(cards().get('ruinmaw')!.size).toBe(2);
    expect(flies(cards().get('ruinmaw')!)).toBe(true);
  });

  it('EveryStepCostsOne_OverAWall_AndItNeverFalls', () => {
    // Column 6 is a height-6 wall; a walker with Climb 0 couldn't cross it at all.
    let s = ready({ heights: (c) => (c === 6 ? 6 : 0) });
    const p = preview(s, 1, H(8, 4), false);
    expect(p).not.toBeNull();
    expect(p!.cost).toBe(3);
    expect(p!.fallDice).toBe(0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(8, 4)));
    expect(ofType(events, 'FigureFell')).toHaveLength(0);
    expect(s.figures.get(1)!.hex).toEqual(H(8, 4));
    expect(s.figures.get(1)!.tail).toEqual(H(7, 4));
  });

  it('ItLandsOnlyWhereBothHexesAreClearAndLevel', () => {
    // A tree at (7,4), Kesh at (7,5), and column 9 one level up; it flies over all of them.
    const base = flat(14, 10, 2, (c) => (c === 9 ? 1 : 0));
    const board = boardWith(base, { ...tileAt(base, H(7, 4))!, feature: 'Tree' });
    const s = place(ready({ board }), 6, 7, 5);
    const reach = reachable(s, 1, false);
    expect(reach.has(hexKey(H(8, 4)))).toBe(true); // past the tree, its tail on some clear hex
    expect(reach.has(hexKey(H(7, 4)))).toBe(false);
    expect(reach.has(hexKey(H(7, 5)))).toBe(false);
    for (const [key, path] of reach) {
      const tail = tailAfter(s, s.figures.get(1)!, path)!;
      expect(tileAt(s.board, tail)!.feature).toBe('None');
      expect(figureAt(s, tail) === null || figureAt(s, tail)!.id === 1).toBe(true);
      expect(heightAt(s, tail)).toBe(heightAt(s, hexFromKey(key)));
    }
  });

  it('WaterDoesNotEndTheFlight', () => {
    const s = ready({ terrain: (c) => (c === 6 ? 'Water' : 'Ground') });
    expect(reachable(s, 1, false).has(hexKey(H(8, 4)))).toBe(true);
  });

  it('StruckOnlyByEnemiesBesideWhereItTookOff', () => {
    // Kesh stands beside the tail; Vell stands beside the flight path, not beside either end of it.
    let s = place(place(ready(), 6, 3, 4), 7, 6, 5);
    const p = preview(s, 1, H(9, 4), false)!;
    expect(p.strikers).toEqual([6]);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(9, 4)));
    const strikes = ofType(events, 'DisengageStruck');
    expect(strikes).toHaveLength(1);
    expect(strikes[0]!.strikerId).toBe(6);
  });

  it('AnEnemyBesideWhereItLands_DoesNotStrike', () => {
    // Kesh stands beside the tail, and also beside the hex the tail lands on.
    const s = place(ready(), 6, 4, 5);
    const p = preview(s, 1, H(4, 6), false);
    expect(p).not.toBeNull();
    const landed = tailAfter(s, s.figures.get(1)!, p!.path)!;
    expect(neighbors(H(4, 5)).some((h) => hexEq(h, landed))).toBe(true);
    expect(p!.strikers).toHaveLength(0);
  });

  it('LandingWithAChosenFacing_DrawsNoPivotStrike', () => {
    // It flies to (9,4) facing back west, so its tail lands on (10,4), not on (8,4) where the flight's tail would be.
    // Kesh beside (8,4) would strike a walker as it pivoted away from him; a flier only answers to where it took off.
    let s = place(ready(), 6, 7, 4);
    const wests = [0, 1, 2, 3, 4, 5].filter((i) => hexEq(tailFor(H(9, 4), i), H(10, 4)));
    expect(wests).toHaveLength(1);
    const west = wests[0]!;
    const p = preview(s, 1, H(9, 4), false, west);
    expect(p).not.toBeNull();
    expect(p!.path[p!.path.length - 2]).toEqual(H(8, 4));
    expect(p!.strikers).toHaveLength(0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(9, 4), false, null, west));
    expect(ofType(events, 'DisengageStruck')).toHaveLength(0);
    expect(s.figures.get(1)!.tail).toEqual(H(10, 4));
    expect(s.figures.get(1)!.facing).toBe(west);
  });
});
