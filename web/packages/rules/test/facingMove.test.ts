// Ported from tests/Tactics.Rules.Tests/FacingMoveTests.cs
import { describe, expect, it } from 'vitest';
import type { Terrain } from '../src/board';
import { LAVA_WOUNDS } from '../src/constants';
import { moveFigure, useSpecialAttack } from '../src/commands';
import type { GameEvent } from '../src/events';
import { clockwise, directionOf, toward } from '../src/facings';
import { createGame } from '../src/gameSetup';
import { type GameState, figureAt, heightAt } from '../src/gameState';
import { distance, fromOffsetOddR, hex, hexEq, hexKey, neighbors, type Hex } from '../src/hex';
import { defaultFacing, landingFacings, preview, reachable, tailFor } from '../src/movement';
import { rng } from '../src/rng';
import { ABILITY_IDS } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { largeReady } from './helpers/largeFigure';
import { blinkPower, carryReady, exchangePower, powerReady, raisePower } from './helpers/specials';
import { P, armies, cards, faceToward, flat, place, slots } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

/** Halveth (one hex) acting at (5,4); everyone else well away. */
function small(): GameState {
  let s = createGame(flat(14, 10), cards(), armies(), slots('ironbound', 'unfettered'), 1n);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  const spots: [number, number, number][] = [[1, 5, 4], [2, 1, 1], [3, 11, 0], [4, 12, 0], [5, 13, 0], [6, 12, 8], [7, 13, 9], [8, 11, 9], [9, 10, 9], [10, 9, 9]];
  for (const [id, c, r] of spots) s = place(s, id, c, r);
  return { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, facing: 2 }) };
}

// A 180° landing: Old Tether walks east to (8,4) along row 4, its tail on W = (7,4), and turns to face west, its
// tail swinging round to E = (9,4). Tall columns round (8,4) and E leave no other way in, so the pivot can't be
// avoided by another route.
const Dest = H(8, 4), W = H(7, 4);
const E = tailFor(Dest, 3);

const walledPivot = (terrain?: (c: number, r: number) => Terrain): GameState =>
  largeReady((c, r) => {
    const h = H(c, r);
    const besideDest = distance(h, Dest) === 1 && !hexEq(h, W) && !hexEq(h, E);
    const besideE = distance(h, E) === 1 && !hexEq(h, Dest);
    return besideDest || besideE ? 5 : 0;
  }, terrain);

/** An enemy hex beside W and beside nothing the figure stands on after the pivot. */
const besideOnlyW = (s: GameState): Hex =>
  neighbors(W).filter((h) => s.board.tiles.has(hexKey(h)) && figureAt(s, h) === null && heightAt(s, h) === 0
    && distance(h, Dest) > 1 && distance(h, E) > 1)
    .sort((a, b) => a.q - b.q || a.r - b.r)[0]!;

describe('FacingMoveTests', () => {
  // ---------- one-hex figures ----------

  it('Move_WithNoFacing_FacesTheLastStep', () => {
    let s = small();
    expect(s.figures.get(1)!.facing).not.toBe(0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(7, 4)));
    expect(s.figures.get(1)!.facing).toBe(0);
    const moved = events.map((e) => e.type).lastIndexOf('FigureMoved');
    expect(events[moved + 1]).toEqual({ type: 'FigureTurned', figureId: 1, facing: 0, tail: null });
  });

  it('Move_WithAFacing_EndsFacingThatWay', () => {
    let s = small();
    [s] = doCmd(s, moveFigure(P(0), 1, H(7, 4), false, null, 4));
    expect(s.figures.get(1)!.facing).toBe(4);
  });

  it('Move_WithAnOutOfRangeFacing_IsRejected', () => {
    reject(small(), moveFigure(P(0), 1, H(7, 4), false, null, 6));
    reject(small(), moveFigure(P(0), 1, H(7, 4), false, null, -1));
  });

  // ---------- large figures ----------

  it('LargeFigure_PivotsSoItsTailIsBehindItsFacing', () => {
    let s = largeReady();
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(8, 4), false, null, 1));
    const f = s.figures.get(1)!;
    expect([f.hex, f.facing, f.tail]).toEqual([H(8, 4), 1, tailFor(H(8, 4), 1)]);
    expect(events).toContainEqual({ type: 'FigureTurned', figureId: 1, facing: 1, tail: tailFor(H(8, 4), 1) });
  });

  it('LargeFigure_RejectsAFacingWhoseTailHasNoRoom', () => {
    const s = place(largeReady(), 2, tailFor(H(8, 4), 3));
    expect(landingFacings(s, s.figures.get(1)!, H(8, 4))).not.toContain(3);
    expect(landingFacings(s, s.figures.get(1)!, H(8, 4))).toContain(1);
    reject(s, moveFigure(P(0), 1, H(8, 4), false, null, 3));
  });

  it('LargeFigure_DefaultFacingFallsBack_WhenTheLastStepTailIsBlocked', () => {
    // Orra stands on (7,4), the hex a straight walk east to (8,4) would leave the tail on.
    let s = place(largeReady(), 2, 7, 4);
    const path = reachable(s, 1, false).get(hexKey(H(8, 4)))!;
    expect(path[path.length - 2]).toEqual(H(7, 4));
    const last = directionOf(path[path.length - 2]!, H(8, 4))!;
    expect(defaultFacing(s, s.figures.get(1)!, path)).toBe(clockwise(last));
    [s] = doCmd(s, moveFigure(P(0), 1, H(8, 4)));
    const f = s.figures.get(1)!;
    expect(f.facing).toBe(clockwise(last));
    expect(f.tail).toEqual(tailFor(H(8, 4), f.facing));
    expect(s.figures.get(2)!.hex).toEqual(H(7, 4));
  });

  it('LargeFigure_PivotDrawsDisengage_FromEnemiesItLeaves', () => {
    let s = walledPivot();
    const path = reachable(s, 1, false, 3).get(hexKey(Dest))!;
    expect(path[path.length - 2]).toEqual(W);
    s = faceToward(place(s, 6, besideOnlyW(s)), 6, W);
    expect(preview(s, 1, Dest, false, 3)!.strikers).toContain(6);
    expect(preview(s, 1, Dest, false, 0)!.strikers).not.toContain(6);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, Dest, false, null, 3));
    expect(events.some((e) => e.type === 'DisengageStruck' && e.strikerId === 6)).toBe(true);
  });

  it('LargeFigure_TakesTheRouteThatAvoidsThePivotStrike', () => {
    // Kesh at axial (4,4). Two routes of cost 4 reach (8,4); the one whose last step leaves the tail where facing 1
    // wants it needs no pivot, so Kesh never strikes.
    let s = place(largeReady(), 6, hex(4, 4));
    const p = preview(s, 1, H(8, 4), false, 1)!;
    expect(p.path[p.path.length - 2]).toEqual(tailFor(H(8, 4), 1));
    expect(p.strikers).toEqual([]);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(8, 4), false, null, 1));
    expect(events.some((e) => e.type === 'DisengageStruck')).toBe(false);
    expect(s.figures.get(1)!.tail).toEqual(tailFor(H(8, 4), 1));
  });

  it('LargeFigure_KilledDuringPivot_StopsWithoutTurning', () => {
    let killed = 0;
    for (let seed = 1n; seed <= 40n; seed++) {
      let s = walledPivot((c, r) => (hexEq(H(c, r), E) ? 'Lava' : 'Ground'));
      s = faceToward(place(s, 6, besideOnlyW(s)), 6, W);
      const life = s.cards.get('warden_halveth')!.life;
      s = { ...s, rng: rng(seed), figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, wounds: life - 1 }) };
      let events: GameEvent[];
      [s, events] = doCmd(s, moveFigure(P(0), 1, Dest, false, null, 3));
      if (!events.some((e) => e.type === 'DisengageStruck' && e.strikerId === 6 && e.wounds > 0)) continue;
      expect(s.figures.has(1)).toBe(false);
      killed++;
      expect(events.some((e) => e.type === 'FigureTurned' || e.type === 'TerrainWounded')).toBe(false);
    }
    expect(killed, 'some seed should land the strike').toBeGreaterThan(0);
  });

  it('LargeFigure_LavaUnderThePivotedTail_Burns', () => {
    const lavaTail = tailFor(H(8, 4), 1);
    let s = largeReady(undefined, (c, r) => (hexEq(H(c, r), lavaTail) ? 'Lava' : 'Ground'));
    expect(preview(s, 1, H(8, 4), false, 1)!.endsOnLava).toBe(true);
    expect(preview(s, 1, H(8, 4), false)!.endsOnLava).toBe(false);
    [s] = doCmd(s, moveFigure(P(0), 1, H(8, 4), false, null, 1));
    expect(s.figures.get(1)!.wounds).toBe(LAVA_WOUNDS);
  });

  it('Carried_FiguresTakeTheCarriersFacing', () => {
    let s = carryReady();
    [s] = doCmd(s, moveFigure(P(1), 6, H(8, 4), false, [{ figureId: 8, setDown: H(7, 3) }], 2));
    expect(s.figures.get(6)!.facing).toBe(2);
    expect(s.figures.get(8)!.facing).toBe(2);
  });

  it('Raise_FacesTheRisenFigureAwayFromTheCaster', () => {
    let s = faceToward(powerReady(raisePower), 1, H(4, 4));
    const figures = new Map(s.figures);
    figures.delete(4);
    s = { ...s, figures };
    [s] = doCmd(s, useSpecialAttack(P(0), 1, ABILITY_IDS.Raise, H(4, 4)));
    expect(s.figures.get(4)!.facing).toBe(toward(H(5, 4), H(4, 4)));
    expect(s.figures.get(4)!.facing).toBe(3);
  });

  it('Blink_AndExchange_KeepFacings', () => {
    let s = powerReady(blinkPower);
    s = { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, facing: 1 }) };
    [s] = doCmd(s, useSpecialAttack(P(0), 1, ABILITY_IDS.Blink, H(8, 4)));
    expect(s.figures.get(1)!.facing).toBe(1);

    s = powerReady(exchangePower);
    s = { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, facing: 5 }).set(4, { ...s.figures.get(4)!, facing: 4 }) };
    [s] = doCmd(s, useSpecialAttack(P(0), 1, ABILITY_IDS.Exchange, H(6, 6)));
    expect([s.figures.get(1)!.facing, s.figures.get(4)!.facing]).toEqual([5, 4]);
  });
});
