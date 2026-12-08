// Ported from tests/Tactics.Rules.Tests/CarryTests.cs (Ready and Haul live in helpers/specials.ts).
// Carry: a carrier that moves takes up to "maxFigures" adjacent friendly figures of the listed cards with it and sets each
// down beside its destination. Carried figures take no disengage strikes and keep their own move.
import { describe, expect, it } from 'vitest';
import { checkAbility } from '../src/abilityRegistry';
import { boardWith, tileAt } from '../src/board';
import { loadCards } from '../src/cardLoader';
import { carryCards, carryEligible, setDownHexes } from '../src/carrying';
import { type MoveFigure, moveFigure } from '../src/commands';
import { FormatException } from '../src/errors';
import type { GameEvent } from '../src/events';
import { createGame } from '../src/gameSetup';
import type { GameState } from '../src/gameState';
import { type Hex, fromOffsetOddR, hexEq } from '../src/hex';
import { ABILITY_IDS, EMPTY_SETTINGS, cardAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { carryReady as ready, haul } from './helpers/specials';
import { P, armies, cards, flat, place, slots } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

const move = (to: Hex, ...carried: [number, Hex][]): MoveFigure =>
  moveFigure(P(1), 6, to, false, carried.map(([figureId, setDown]) => ({ figureId, setDown })));

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

const withTile = (s: GameState, h: Hex, change: object): GameState => ({ ...s, board: boardWith(s.board, { ...tileAt(s.board, h)!, ...change }) });

describe('CarryTests', () => {
  it('Registry_AndLoader_KnowCarry', () => {
    checkAbility('x', haul());
    expect(() => checkAbility('x', { id: ABILITY_IDS.Carry, name: 'Haul', text: '', settings: EMPTY_SETTINGS })).toThrow(FormatException);
    const json = `
      [{ "id": "a", "name": "A", "faction": "F", "kind": "Hero", "figureCount": 1, "life": 1, "move": 1, "range": 1,
         "attack": 1, "defense": 1, "climb": 1, "points": 1,
         "abilities": [{ "id": "carry", "settings": { "maxFigures": 2, "cards": ["%"] } }] }]`;
    const cs = loadCards(json.replace('%', 'a'));
    expect(carryCards(cardAbility(cs.get('a')!, ABILITY_IDS.Carry)!)).toEqual(['a']);
    let missing: unknown;
    try {
      loadCards(json.replace('%', 'nobody'));
    } catch (e) {
      missing = e;
    }
    expect(missing).toBeInstanceOf(FormatException);
    expect((missing as Error).message).toContain('nobody');
  });

  it('Eligible_IsOwnListedFiguresBesideTheCarrier', () => {
    const s = ready();
    expect(carryEligible(s, s.figures.get(6)!).map((f) => f.id)).toEqual([8, 9]);
  });

  it('Carry_SetsEachFigureDownBesideTheDestination_AndKeepsTheirOwnMove', () => {
    let s = ready();
    let events: GameEvent[];
    [s, events] = doCmd(s, move(H(8, 4), [8, H(7, 3)], [9, H(9, 4)]));
    expect(s.figures.get(6)!.hex).toEqual(H(8, 4));
    expect(s.figures.get(8)!.hex).toEqual(H(7, 3));
    expect(s.figures.get(9)!.hex).toEqual(H(9, 4));
    const carried = ofType(events, 'FigureCarried');
    expect(carried.map((c) => [c.figureId, c.from, c.to])).toEqual([[8, H(4, 4), H(7, 3)], [9, H(6, 4), H(9, 4)]]);
    for (const c of carried) expect(c.carrierId).toBe(6);
    expect(s.current!.moved.has(8)).toBe(false);
    expect(s.current!.moved.has(9)).toBe(false);
  });

  it('Carry_OfNobody_IsAPlainMove', () => {
    let s = ready();
    let events: GameEvent[];
    [s, events] = doCmd(s, move(H(8, 4)));
    expect(ofType(events, 'FigureCarried')).toHaveLength(0);
    expect(s.figures.get(8)!.hex).toEqual(H(4, 4));
  });

  it('CarriedFigures_TakeNoDisengageStrikes', () => {
    let s = place(ready(), 1, 3, 4); // Halveth beside Skirmisher 8, not beside Kesh
    let events: GameEvent[];
    [s, events] = doCmd(s, move(H(8, 4), [8, H(7, 3)]));
    expect(ofType(events, 'DisengageStruck')).toHaveLength(0);
    expect(s.figures.get(8)!.hex).toEqual(H(7, 3));
  });

  it('BadCarries_AreRejected', () => {
    const s = ready();
    reject(s, move(H(8, 4), [7, H(7, 3)])); // Vell is not a listed card
    reject(s, move(H(8, 4), [10, H(7, 3)])); // not beside the carrier
    reject(s, move(H(8, 4), [8, H(7, 3)], [9, H(7, 3)])); // two on one hex
    reject(s, move(H(8, 4), [8, H(7, 3)], [8, H(9, 4)])); // the same figure twice
    reject(s, move(H(8, 4), [8, H(10, 4)])); // not beside the destination
    reject(s, move(H(8, 4), [8, H(8, 4)])); // the destination itself
    reject(place(s, 2, 7, 3), move(H(8, 4), [8, H(7, 3)])); // someone stands there
    reject(s, moveFigure(P(1), 8, H(4, 5))); // a skirmisher isn't active (sanity)
  });

  it('AtMostMaxFigures', () => {
    const s = ready(undefined, 1n, haul(1));
    reject(s, move(H(8, 4), [8, H(7, 3)], [9, H(9, 4)]));
    doCmd(s, move(H(8, 4), [8, H(7, 3)]));
  });

  it('SetDown_MustBeWithinTheCarriedFiguresClimb', () => {
    // (7,3) stands 3 levels up; a Skirmisher climbs 1.
    const s = ready((c, r) => (c === 7 && r === 3 ? 3 : 0));
    reject(s, move(H(8, 4), [8, H(7, 3)]));
    const hexes = setDownHexes(s, s.figures.get(6)!, H(8, 4), s.figures.get(8)!, new Set([8]), []);
    expect(hexes.some((h) => hexEq(h, H(7, 3)))).toBe(false);
  });

  it('SetDown_NeverOnWaterOrLava', () => {
    const s = withTile(withTile(ready(), H(7, 3), { terrain: 'Water' }), H(9, 4), { terrain: 'Lava' });
    reject(s, move(H(8, 4), [8, H(7, 3)]));
    reject(s, move(H(8, 4), [8, H(9, 4)]));
  });

  it('SetDown_OntoACarriedFiguresOwnHex_IsFine', () => {
    // Kesh steps to (5,5); Skirmisher 9 at (6,4) is beside it there, so it may be set down where it already stands.
    let s = ready();
    [s] = doCmd(s, move(H(5, 5), [9, H(6, 4)], [8, H(5, 4)]));
    expect(s.figures.get(9)!.hex).toEqual(H(6, 4));
    expect(s.figures.get(8)!.hex).toEqual(H(5, 4)); // Kesh's old hex
  });

  it('SetDown_OntoAShrine_ClaimsIt', () => {
    let s = withTile(ready(), H(7, 3), { shrine: 'Iron' });
    let events: GameEvent[];
    [s, events] = doCmd(s, move(H(8, 4), [8, H(7, 3)]));
    expect(ofType(events, 'ShrineClaimed').some((c) => c.figureId === 8)).toBe(true);
  });

  it('ACarrierStruckDown_LeavesItsLoadWhereItStood', () => {
    // Halveth stands beside Kesh, who has one life left; on some seeds the disengage strike destroys him.
    let checkedDeaths = 0;
    for (let seed = 1n; seed <= 40n; seed++) {
      let s = place(ready(undefined, seed), 1, 4, 5);
      s = { ...s, figures: new Map(s.figures).set(6, { ...s.figures.get(6)!, wounds: cards().get('kesh_brokenchain')!.life - 1 }) };
      let events: GameEvent[];
      [s, events] = doCmd(s, move(H(8, 4), [8, H(7, 3)]));
      if (s.figures.has(6)) continue;
      checkedDeaths++;
      expect(s.figures.get(8)!.hex).toEqual(H(4, 4));
      expect(ofType(events, 'FigureCarried')).toHaveLength(0);
    }
    expect(checkedDeaths).toBeGreaterThan(0);
  });

  it('ACarrierWithoutTheAbility_CarriesNobody', () => {
    let s = createGame(flat(14, 10), new Map(cards()), armies(), slots('ironbound', 'unfettered'), 1n);
    [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(1));
    for (const [id, c, r] of [[6, 5, 4], [7, 5, 3], [8, 4, 4], [9, 6, 4], [1, 1, 8], [2, 2, 8]] as const) s = place(s, id, c, r);
    reject(s, move(H(8, 4), [8, H(7, 3)]));
  });
});
