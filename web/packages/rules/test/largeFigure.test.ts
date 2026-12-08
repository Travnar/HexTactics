// Ported from tests/Tactics.Rules.Tests/LargeFigureTests.cs (Game and Ready live in helpers/largeFigure.ts, WithTail in
// helpers/testGames.ts).
import { describe, expect, it } from 'vitest';
import { dragDownDestination } from '../src/abilities';
import { boardWith, tileAt } from '../src/board';
import { loadCards } from '../src/cardLoader';
import { canAttack, defenseModifiers } from '../src/combat';
import { moveFigure } from '../src/commands';
import { LAVA_WOUNDS } from '../src/constants';
import { draftFigures } from '../src/draft';
import { FormatException } from '../src/errors';
import type { GameEvent } from '../src/events';
import { figureAt, figureDistance, heightAt, heightOf, standsOn } from '../src/gameState';
import { DIRECTIONS, distance, fromOffsetOddR, hexEq, hexFromKey, hexKey, hexSub } from '../src/hex';
import { sightBetween } from '../src/lineOfSight';
import { shrinesHeld } from '../src/shrines';
import { landingFacings, preview, reachable, tailAfter, tailFor } from '../src/movement';
import { specialTargets, specialVictims } from '../src/specialAttacks';
import { ABILITY_IDS, cardAbility, settingsOf } from '../src/unitCard';
import { sortedById } from '../src/util';
import { P, faceToward, place } from './helpers/testGames';
import { doCmd } from './helpers/driver';
import { largeGame as game, largeReady as ready } from './helpers/largeFigure';

// 1 Halveth (large here), 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

describe('LargeFigureTests', () => {
  // ---------- data and setup ----------

  it('Loader_ReadsSize_AndRefusesWhatALargeFigureCantDo', () => {
    const card = (extra: string): string => `
      [{ "id": "a", "name": "A", "faction": "F", "kind": "Hero", "figureCount": 1, "life": 1, "move": 1, "range": 1,
         "attack": 1, "defense": 1, "climb": 1, "points": 1 ${extra} }]`;
    expect(loadCards(card('')).get('a')!.size).toBe(1);
    expect(loadCards(card(', "size": 2')).get('a')!.size).toBe(2);
    expect(() => loadCards(card(', "size": 3'))).toThrow(FormatException);
    expect(() => loadCards(card(', "size": 2, "abilities": [{ "id": "leap" }]'))).toThrow(FormatException);
  });

  it('Setup_PutsTheTailOnAFreeZoneHexBesideTheHead', () => {
    const s = game();
    const halveth = s.figures.get(1)!;
    expect(halveth.tail).not.toBeNull();
    expect(distance(halveth.hex, halveth.tail!)).toBe(1);
    expect(s.board.startZones[0]!.some((h) => hexEq(h, halveth.tail!))).toBe(true);
    expect(figureAt(s, halveth.tail!)).toEqual(halveth);
    expect(sortedById(s.figures).filter((f) => standsOn(f, halveth.tail!))).toHaveLength(1);
    expect(draftFigures(s.cards, ['warden_halveth', 'chainspeaker_orra', 'gaol_sentinels'])).toBe(2 + 1 + 3);
  });

  it('Setup_PutsItOnTwoHexesOfTheSameHeight', () => {
    // The start row climbs one level a hex, except (5,0) and (6,0), which are both at 5.
    const s = game((c, r) => (r !== 0 ? 0 : c === 6 ? 5 : c));
    const halveth = s.figures.get(1)!;
    expect(heightAt(s, halveth.tail!)).toBe(heightAt(s, halveth.hex));
  });

  it('Setup_PutsTheTailDirectlyBehindTheFacing', () => {
    const halveth = game().figures.get(1)!;
    expect(halveth.tail).toEqual(hexSub(halveth.hex, DIRECTIONS[halveth.facing]!));
  });

  // ---------- moving ----------

  it('ItOnlyStops_WithBothHexesAtTheSameHeight', () => {
    // Column 7 is one level up; Halveth climbs 1, so it can get onto it, but never stop half on it.
    const s = ready((c) => (c === 7 ? 1 : 0));
    const reach = reachable(s, 1, false);
    expect(reach.size).toBeGreaterThan(0);
    expect(reach.has(hexKey(H(6, 4)))).toBe(true);
    for (const [k, path] of reach) expect(heightAt(s, tailAfter(s, s.figures.get(1)!, path)!)).toBe(heightAt(s, hexFromKey(k)));
  });

  it('ItCanStillCrossUnevenGround', () => {
    // A one-hex-wide rise at column 6: crossing it leaves the figure straddling, but it ends level beyond.
    const s = ready((c) => (c === 6 ? 1 : 0));
    const reach = reachable(s, 1, false);
    expect(reach.has(hexKey(H(8, 4)))).toBe(true);
    expect(tailAfter(s, s.figures.get(1)!, reach.get(hexKey(H(8, 4)))!)).toEqual(H(7, 4));
    // It may stop on the rise only with its tail up there too.
    const onRise = reach.get(hexKey(H(6, 4)));
    if (onRise !== undefined) expect(heightAt(s, tailAfter(s, s.figures.get(1)!, onRise)!)).toBe(1);
  });

  it('Moving_TheTailFollowsOntoTheHexTheHeadLeft', () => {
    let s = ready();
    [s] = doCmd(s, moveFigure(P(0), 1, H(8, 4)));
    expect(s.figures.get(1)!.hex).toEqual(H(8, 4));
    expect(s.figures.get(1)!.tail).toEqual(H(7, 4));
    expect(tailAfter(ready(), ready().figures.get(1)!, reachable(ready(), 1, false).get(hexKey(H(8, 4)))!)).toEqual(H(7, 4));
  });

  it('Moving_OneStep_PutsTheTailWhereTheHeadWas', () => {
    let s = ready();
    [s] = doCmd(s, moveFigure(P(0), 1, H(6, 4)));
    expect([s.figures.get(1)!.hex, s.figures.get(1)!.tail]).toEqual([H(6, 4), H(5, 4)]);
  });

  it('TheHeadNeverStepsBackOntoItsTail', () => {
    const s = ready();
    const reach = reachable(s, 1, false);
    for (const path of reach.values()) expect(path[0]).not.toEqual(H(4, 4));
    expect(reach.has(hexKey(H(3, 4))), 'it can still turn round and end behind where its tail was').toBe(true);
  });

  it('ItCantEndWithEitherHexOnAnotherFigure', () => {
    // Orra stands at (7,4): the head can pass her, but no landing may leave the tail on her.
    const s = place(ready(), 2, 7, 4);
    const reach = reachable(s, 1, false);
    for (const k of reach.keys())
      for (const f of landingFacings(s, s.figures.get(1)!, hexFromKey(k))) expect(tailFor(hexFromKey(k), f)).not.toEqual(H(7, 4));
    expect(reach.has(hexKey(H(7, 4)))).toBe(false);
    for (const path of reach.values()) expect(tailAfter(s, s.figures.get(1)!, path)).not.toEqual(H(7, 4));
  });

  it('TheHeadPaysTheClimb', () => {
    // A wall two levels high at column 6; Halveth climbs 1.
    const s = ready((c) => (c === 6 ? 2 : 0));
    expect(reachable(s, 1, false).has(hexKey(H(6, 4)))).toBe(false);
  });

  it('LeavingAnEnemyBesideTheTail_DrawsADisengageStrike', () => {
    // Kesh at (3,4) is beside the tail only.
    let s = place(ready(), 6, 3, 4);
    expect(preview(s, 1, H(7, 4), false)!.strikers).toContain(6);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(7, 4)));
    expect(events.some((e) => e.type === 'DisengageStruck' && e.strikerId === 6)).toBe(true);
  });

  it('LavaUnderTheTail_Burns', () => {
    // (7,4) is lava: a move to (8,4) ends with the tail on it.
    let s = ready(undefined, (c, r) => (c === 7 && r === 4 ? 'Lava' : 'Ground'));
    const reach = reachable(s, 1, false);
    expect(tailAfter(s, s.figures.get(1)!, reach.get(hexKey(H(8, 4)))!)).toEqual(H(7, 4));
    expect(preview(s, 1, H(8, 4), false)!.endsOnLava).toBe(true);
    [s] = doCmd(s, moveFigure(P(0), 1, H(8, 4)));
    expect(s.figures.get(1)!.wounds).toBe(LAVA_WOUNDS);
  });

  it('AShrineUnderTheTail_IsHeld_AndACofferUnderItOpens', () => {
    let s = ready();
    s = {
      ...s,
      board: boardWith(boardWith(s.board, { ...tileAt(s.board, H(7, 4))!, shrine: 'Iron' }), { ...tileAt(s.board, H(8, 4))!, coffer: true }),
      coffers: new Map(s.coffers).set(hexKey(H(8, 4)), 'Salve'),
    };
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(8, 4)));
    expect(events.filter((e) => e.type === 'CofferOpened')).toHaveLength(1);
    expect(events.some((e) => e.type === 'ShrineClaimed' && hexEq(e.at, H(7, 4)))).toBe(true);
    expect(shrinesHeld(s, P(0), 'Iron')).toBe(1);
  });

  // ---------- being attacked, and attacking ----------

  it('AnEnemyBesideTheTail_CanStrikeIt', () => {
    const s = faceToward(place(ready(), 6, 3, 4), 6, H(4, 4));
    expect(figureDistance(s.figures.get(6)!, s.figures.get(1)!)).toBe(1);
    expect(canAttack(s, s.figures.get(6)!, s.figures.get(1)!)).toBe(true);
    expect(canAttack(s, s.figures.get(1)!, s.figures.get(6)!), 'but not back: its tail is its back').toBe(false);
  });

  it('ItsOwnTail_NeverHidesItsHead', () => {
    // A Skirmisher (range 4) at (1,4), in line behind the tail at (4,4): the shot to the head runs over the tail.
    const s = place(ready(), 8, 1, 4);
    expect(canAttack(s, s.figures.get(8)!, s.figures.get(1)!)).toBe(true);
  });

  it('ItBlocksSightForOthers_WithEitherHex', () => {
    // Orra at (6,4) behind Halveth; a Skirmisher at (2,4) can't see her past Halveth's tail and head.
    const s = place(place(ready(), 2, 7, 4), 8, 3, 4);
    expect(sightBetween(s, s.figures.get(8)!, s.figures.get(2)!)).toBe(false);
  });

  it('ItsHeightIsTheHigherOfItsHexes', () => {
    const s = place(ready((c, r) => (c === 4 && r === 4 ? 1 : 0)), 6, 6, 4);
    expect(heightOf(s, s.figures.get(1)!)).toBe(1);
    expect(defenseModifiers(s, s.figures.get(6)!, s.figures.get(1)!).some((m) => m.kind === 'HigherGround')).toBe(true);
  });

  it('AnAreaAttackCatchesItOnce_EvenWithBothHexesInside', () => {
    const s = ready();
    const burst = cardAbility(ABILITY_IDS.AreaAttack, 'Burst', settingsOf(['shape', 'burst'], ['dice', 2], ['range', 6], ['radius', 1]));
    const victims = specialVictims(s, s.figures.get(2)!, burst, H(5, 4));
    expect(victims.filter((v) => v.id === 1)).toHaveLength(1);
  });

  // ---------- what can't move it ----------

  it('DragDown_NeverPullsIt', () => {
    const s = place(ready(), 2, 9, 4); // Orra has Drag Down
    expect(dragDownDestination(s, s.figures.get(2)!, s.figures.get(1)!)).toBeNull();
  });

  it('Exchange_NeverSwapsWithIt', () => {
    const s = place(ready(), 2, 7, 4);
    const exchange = cardAbility(ABILITY_IDS.Exchange, 'Swap', settingsOf(['range', 4]));
    const targets = specialTargets(s, s.figures.get(2)!, exchange);
    expect(targets.some((h) => hexEq(h, H(5, 4)))).toBe(false);
    expect(targets.some((h) => hexEq(h, H(4, 4)))).toBe(false);
  });

  it('Blink_NeverLandsOnItsTail', () => {
    const s = place(ready(), 2, 7, 4);
    const blink = cardAbility(ABILITY_IDS.Blink, 'Blink', settingsOf(['range', 4]));
    expect(specialTargets(s, s.figures.get(2)!, blink).some((h) => hexEq(h, H(4, 4)))).toBe(false);
  });
});
