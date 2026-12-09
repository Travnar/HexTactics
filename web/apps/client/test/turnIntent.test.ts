import { describe, expect, it } from 'vitest';
import { oddsAgainst } from '@shackle/ai';
import {
  type Command, type GameState, type Hex, DIRECTIONS, apply, attackDice, cardOf, carryEligible, defenseDice, distance, hexAdd, hexKey,
  landingFacings, legalCommandsForTurn, preview, reachable, sightBetween, specialAttacksOf, specialTargets, viewFor,
} from '@shackle/rules';
import { allOrders, endUntilActive, three } from '../../../packages/rules/test/helpers/driver';
import { largeReady } from '../../../packages/rules/test/helpers/largeFigure';
import { blinkPower, carryReady, powerReady } from '../../../packages/rules/test/helpers/specials';
import { P, faceToward, flat, place, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { type Selection, NO_SELECTION, confirmCommand, facingCommand, legalFor, turnIntent, withLeap } from '../src/match/turnIntent';

/** Seat 0 acting with Warden Halveth (figure 1) on a flat board. */
function halvethActing(): GameState {
  let s = twoPlayer(1n, flat(14, 10));
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return s;
}

/** Halveth at (5,4) facing Kesh (6) at (6,4); Orra (2, a friend) at (4,4); Vell (7) far off. */
function duel(): GameState {
  let s = halvethActing();
  s = place(s, 1, 5, 4);
  s = place(s, 6, 6, 4);
  s = place(s, 2, 4, 4);
  s = place(s, 7, 12, 8);
  return faceToward(s, 1, s.figures.get(6)!.hex);
}

const keys = (hs: readonly Hex[]): string[] => hs.map(hexKey).sort();
const figure = (figureId: number): Selection => ({ kind: 'figure', figureId });
const legal = (v: GameState): Command[] => legalCommandsForTurn(v);
const ok = (v: GameState, c: Command | null): boolean => c !== null && apply(v, c).ok;

describe('turnIntent', () => {
  it('outlines the figures that can act when none is selected', () => {
    const v = viewFor(halvethActing(), 0);
    const i = turnIntent(v, 0, NO_SELECTION, v.figures.get(1)!.hex);
    expect(i.highlights.ready).toEqual([1]);
    expect(i.next).toEqual(figure(1));
    expect(i.click).toBeNull();
  });

  it('highlights only reachable hexes for the selected figure', () => {
    const v = viewFor(halvethActing(), 0);
    const i = turnIntent(v, 0, figure(1), null);
    expect(keys(i.highlights.reachable)).toEqual([...reachable(v, 1, false).keys()].sort());
    const dests = legal(v).flatMap((c) => (c.type === 'MoveFigure' && c.figureId === 1 ? [hexKey(c.destination)] : []));
    expect(keys(i.highlights.reachable)).toEqual([...new Set(dests)].sort());
    // Hovering a reachable hex shows the rules' path and pins it on click; a hex out of reach does nothing.
    const dest = i.highlights.reachable[0]!;
    const hover = turnIntent(v, 0, figure(1), dest);
    expect(hover.highlights.path).toEqual(preview(v, 1, dest, false)!.path);
    expect(hover.next).toMatchObject({ kind: 'move', figureId: 1, destination: dest });
    const far = turnIntent(v, 0, figure(1), { q: 40, r: 40 });
    expect(far.click).toBeNull();
    expect(far.next).toBeNull();
    expect(far.highlights.path).toEqual([]);
  });

  it('moves on a second click on the pinned destination', () => {
    const v = viewFor(halvethActing(), 0);
    const dest = turnIntent(v, 0, figure(1), null).highlights.reachable[0]!;
    const pinned = turnIntent(v, 0, figure(1), dest).next!;
    const i = turnIntent(v, 0, pinned, dest);
    expect(i.click).toMatchObject({ type: 'MoveFigure', figureId: 1, destination: dest, facing: null });
    expect(ok(v, i.click)).toBe(true);
    expect(confirmCommand(v, 0, pinned)).toEqual(i.click);
  });

  it('offers a facing choice when the landing allows several', () => {
    const v = viewFor(halvethActing(), 0);
    const dest = turnIntent(v, 0, figure(1), null).highlights.reachable[0]!;
    const pinned = turnIntent(v, 0, figure(1), dest).next!;
    const i = turnIntent(v, 0, pinned, dest);
    expect(i.highlights.facings).toEqual([0, 1, 2, 3, 4, 5]);
    expect(i.highlights.facingAt).toEqual(dest);
    // A click on the hex beside the destination under arrow 2 lands facing that way.
    const beside = turnIntent(v, 0, pinned, hexAdd(dest, DIRECTIONS[2]!));
    expect(beside.click).toMatchObject({ type: 'MoveFigure', destination: dest, facing: 2 });
    expect(ok(v, beside.click)).toBe(true);
    expect(beside.highlights.facing).toBe(2);
    expect(facingCommand(v, 0, pinned, 4)).toMatchObject({ type: 'MoveFigure', facing: 4 });
  });

  it('offers a large figure only the facings the rules let it land with', () => {
    const v = viewFor(largeReady(), 0);
    const f = v.figures.get(1)!;
    const dests = turnIntent(v, 0, figure(1), null).highlights.reachable;
    const dest = dests.find((d) => { const n = landingFacings(v, f, d).length; return n > 1 && n < 6; })
      ?? dests.find((d) => landingFacings(v, f, d).length > 1)!;
    const pinned = turnIntent(v, 0, figure(1), dest).next!;
    const i = turnIntent(v, 0, pinned, dest);
    expect(i.highlights.facings).toEqual(landingFacings(v, f, dest));
    for (let facing = 0; facing < 6; facing++) {
      const c = facingCommand(v, 0, pinned, facing);
      if (landingFacings(v, f, dest).includes(facing)) expect(ok(v, c)).toBe(true);
      else expect(c).toBeNull();
    }
  });

  it('turns in place only to the facings the rules allow', () => {
    const v = viewFor(halvethActing(), 0);
    const f = v.figures.get(1)!;
    const i = turnIntent(v, 0, figure(1), null);
    const turns = legal(v).flatMap((c) => (c.type === 'TurnFigure' && c.figureId === 1 ? [c.facing] : []));
    expect(i.highlights.facings).toEqual([...turns, f.facing].sort());
    expect(i.highlights.facingAt).toEqual(f.hex);
    expect(facingCommand(v, 0, figure(1), f.facing)).toBeNull();
    const other = turns[0]!;
    expect(legal(v)).toContainEqual(facingCommand(v, 0, figure(1), other));
  });

  it('targets only figures the rules let it attack', () => {
    const v = viewFor(duel(), 0);
    const i = turnIntent(v, 0, figure(1), null);
    const expected = legal(v).flatMap((c) => (c.type === 'AttackFigure' && c.attackerId === 1 ? [c.targetId] : []));
    expect(i.highlights.targets).toEqual(expected);
    expect(i.highlights.targets).toContain(6);
    expect(i.highlights.targets).not.toContain(2);
    expect(i.highlights.targets).not.toContain(7);
    // A click on the target opens the attack preview; one on the friend or the far enemy attacks nobody.
    const onKesh = turnIntent(v, 0, figure(1), v.figures.get(6)!.hex);
    expect(onKesh.next).toEqual({ kind: 'attack', figureId: 1, targetId: 6 });
    expect(onKesh.highlights.los).toEqual([v.figures.get(1)!.hex, v.figures.get(6)!.hex]);
    for (const id of [2, 7]) {
      const j = turnIntent(v, 0, figure(1), v.figures.get(id)!.hex);
      expect(j.click).toBeNull();
      expect(j.next).toBeNull();
      expect(j.odds).toBeNull();
      expect(j.inspect).toBe(id);
    }
    // The preview is modal: a board click sends nothing; Roll (confirm) sends the rules' attack.
    const preview_ = turnIntent(v, 0, { kind: 'attack', figureId: 1, targetId: 6 }, v.figures.get(6)!.hex);
    expect(preview_.click).toBeNull();
    expect(legal(v)).toContainEqual(confirmCommand(v, 0, { kind: 'attack', figureId: 1, targetId: 6 }));
  });

  it('odds match the combat-dice query', () => {
    const v = viewFor(duel(), 0);
    const a = v.figures.get(1)!;
    const t = v.figures.get(6)!;
    const i = turnIntent(v, 0, { kind: 'attack', figureId: 1, targetId: 6 }, null);
    const ad = attackDice(v, a, t);
    const dd = defenseDice(v, a, t);
    const odds = oddsAgainst(ad, dd, cardOf(v, t).life - t.wounds);
    expect(i.odds).toMatchObject({ attackDice: ad, defenseDice: dd, expectedWounds: odds.expected, killChance: odds.kill });
    const sum = (side: string): number => i.odds!.modifiers.filter((m) => m.side === side).reduce((n, m) => n + m.dice, 0);
    expect(sum('attack')).toBe(ad);
    expect(Math.max(0, sum('defense'))).toBe(dd);
    // Hovering the target with the attacker selected shows the same odds.
    expect(turnIntent(v, 0, figure(1), t.hex).odds).toEqual(i.odds);
  });

  it('aims a special power only at the rules\u2019 target hexes', () => {
    const v = viewFor(powerReady(blinkPower), 0);
    const f = v.figures.get(1)!;
    const ability = specialAttacksOf(cardOf(v, f)).find((a) => a.id === blinkPower.id)!;
    expect(turnIntent(v, 0, figure(1), null).specials.map((s) => s.id)).toContain(ability.id);
    const aim: Selection = { kind: 'aim', figureId: 1, abilityId: ability.id, pinned: null };
    const targets = specialTargets(v, f, ability);
    const i = turnIntent(v, 0, aim, null);
    expect(keys(i.highlights.specialTargets)).toEqual(keys(targets));
    const at = targets[0]!;
    const first = turnIntent(v, 0, aim, at);
    expect(first.click).toBeNull();
    expect(first.next).toEqual({ ...aim, pinned: at });
    const second = turnIntent(v, 0, first.next!, at);
    expect(second.click).toEqual({ type: 'UseSpecialAttack', player: 0, figureId: 1, abilityId: ability.id, target: at });
    expect(ok(v, second.click)).toBe(true);
    // A click off the targets cancels the aim.
    expect(turnIntent(v, 0, aim, { q: 40, r: 40 }).next).toEqual(figure(1));
  });

  it('carries the figures the rules allow and sets them down where they may go', () => {
    const v = viewFor(carryReady(), 1);
    const kesh = v.figures.get(6)!;
    const dest = turnIntent(v, 1, figure(6), null).highlights.reachable
      .find((d) => distance(d, kesh.hex) >= 2)!;
    let sel = turnIntent(v, 1, figure(6), dest).next!;
    const i = turnIntent(v, 1, sel, null);
    expect(keys(i.highlights.carry)).toEqual(keys(carryEligible(v, kesh).map((f) => f.hex)));
    // Pick up skirmisher 8, then set it down on the first lit hex.
    sel = turnIntent(v, 1, sel, v.figures.get(8)!.hex).next!;
    expect(sel).toMatchObject({ kind: 'move', loading: 8 });
    const lit = turnIntent(v, 1, sel, null).highlights.setDown;
    expect(lit.length).toBeGreaterThan(0);
    sel = turnIntent(v, 1, sel, lit[0]!).next!;
    expect(sel).toMatchObject({ kind: 'move', loading: null, load: [{ figureId: 8, setDown: lit[0] }] });
    const go = turnIntent(v, 1, sel, dest).click;
    expect(go).toMatchObject({ type: 'MoveFigure', figureId: 6, carried: [{ figureId: 8, setDown: lit[0] }] });
    expect(ok(v, go)).toBe(true);
  });

  it('shows the line of sight to an enemy it cannot attack, red when the rules say it is blocked', () => {
    // Vell (7) two hexes behind Orra (2): out of reach, and Orra stands in the line.
    let s = duel();
    s = place(s, 7, 5, 7);
    s = place(s, 2, 5, 6);
    const v = viewFor(s, 0);
    const h1 = v.figures.get(1)!, h7 = v.figures.get(7)!;
    const onVell = turnIntent(v, 0, figure(1), h7.hex);
    expect(onVell.highlights.targets).not.toContain(7);
    expect(onVell.highlights.los).toEqual([h1.hex, h7.hex]);
    expect(onVell.highlights.losClear).toBe(sightBetween(v, h1, h7));
    expect(onVell.highlights.losClear).toBe(false);
    // A legal target's line is clear; a friend gets no line at all.
    const onKesh = turnIntent(v, 0, figure(1), v.figures.get(6)!.hex);
    expect(onKesh.highlights.losClear).toBe(true);
    expect(turnIntent(v, 0, figure(1), v.figures.get(2)!.hex).highlights.los).toBeNull();
  });

  it('works out the legal commands once per view, not on every hover', () => {
    const v = viewFor(halvethActing(), 0);
    expect(legalFor(v, 0)).toBe(legalFor(v, 0));
    expect(legalFor(v, 1)).toEqual([]);
  });

  it('offers nothing when it is not your activation', () => {
    const v = viewFor(halvethActing(), 1);
    const i = turnIntent(v, 1, figure(1), v.figures.get(1)!.hex);
    expect(i.click).toBeNull();
    expect(i.next).toBeNull();
    expect(i.highlights.reachable).toEqual([]);
  });

  describe('Leap (Kesh, figure 6, seat 1)', () => {
    /** Kesh acting at (5,5) with Halveth (1) at `halveth`, the Sentinel (3) out of the way, on `heights`. */
    function keshActing(heights: (c: number, r: number) => number, halveth: [number, number]): GameState {
      let s = twoPlayer(1n, flat(14, 10, 2, heights));
      [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
      [s] = endUntilActive(s, P(1));
      s = place(place(place(place(place(s, 6, 5, 5), 1, ...halveth), 3, 0, 0), 2, 13, 0), 4, 12, 1);
      return place(s, 5, 11, 0);
    }
    /** A wall four levels high east of Kesh: the hex on it only a leap reaches. */
    const tall = (): GameState => keshActing((c, r) => (c >= 6 && r === 5 ? 4 : 0), [4, 5]);
    /** A low wall north to south beside Kesh, Halveth off to the north-west: some leaps go clear of his strike. */
    const low = (): GameState => keshActing((c, r) => (c === 6 && r >= 3 && r <= 7 ? 1 : 0), [4, 3]);
    const kesh = figure(6);
    const routes = (v: GameState) => [...new Set(legal(v).flatMap((c) => (c.type === 'MoveFigure' && c.figureId === 6 ? [hexKey(c.destination)] : [])))]
      .map((k) => {
        const h = legal(v).find((c) => c.type === 'MoveFigure' && hexKey(c.destination) === k)!;
        const dest = (h as { destination: Hex }).destination;
        return { dest, plain: preview(v, 6, dest, false), leap: preview(v, 6, dest, true) };
      });

    it('a hex only a leap reaches leaps, with no toggle', () => {
      const v = viewFor(tall(), 1);
      const only = routes(v).find((r) => r.plain === null && r.leap !== null);
      expect(only).toBeDefined();
      const i = turnIntent(v, 1, kesh, only!.dest);
      expect(i.move).toMatchObject({ leapOnly: true, leapChoice: false, useLeap: true });
      expect(i.highlights.path).toEqual(only!.leap!.path);
      expect(i.next).toMatchObject({ kind: 'move', useLeap: true });
      expect(withLeap(v, 1, i.next!, false)).toBeNull();
      expect(ok(v, confirmCommand(v, 1, i.next!))).toBe(true);
    });

    it('with both routes, Leap starts on only if it dodges strikes, and the toggle flips the route', () => {
      const v = viewFor(low(), 1);
      const both = routes(v).filter((r) => r.plain !== null && r.leap !== null
        && JSON.stringify(r.plain.path) !== JSON.stringify(r.leap.path));
      expect(both.length).toBeGreaterThan(0);
      for (const r of both) {
        const i = turnIntent(v, 1, kesh, r.dest);
        const leapFirst = r.leap!.strikers.length < r.plain!.strikers.length;
        expect(i.move).toMatchObject({ leapChoice: true, leapOnly: false, useLeap: leapFirst });
        expect(i.highlights.path).toEqual((leapFirst ? r.leap! : r.plain!).path);
        const pinned = i.next!;
        const flipped = withLeap(v, 1, pinned, !leapFirst)!;
        expect(flipped).toMatchObject({ kind: 'move', useLeap: !leapFirst });
        expect(turnIntent(v, 1, flipped, null).highlights.path).toEqual((leapFirst ? r.plain! : r.leap!).path);
        expect(confirmCommand(v, 1, flipped)).toMatchObject({ type: 'MoveFigure', useLeap: !leapFirst });
        expect(ok(v, confirmCommand(v, 1, flipped))).toBe(true);
      }
      // the striker rule is tried both ways on this board
      expect(both.some((r) => r.leap!.strikers.length < r.plain!.strikers.length)).toBe(true);
      expect(both.some((r) => r.leap!.strikers.length >= r.plain!.strikers.length)).toBe(true);
    });
  });
});
