// Ported from tests/Tactics.Rules.Tests/SpecialAttackTests.cs
import { describe, expect, it } from 'vitest';
import type { Board } from '../src/board';
import { boardWith, tileAt } from '../src/board';
import { loadCards } from '../src/cardLoader';
import { wounds as woundsFrom } from '../src/combat';
import { type Command, assignOrders, attackFigure, endActivation, moveFigure, turnFigure, useSpecialAttack } from '../src/commands';
import { blades, shields } from '../src/dice';
import { FormatException } from '../src/errors';
import type { GameEvent } from '../src/events';
import { apply } from '../src/gameRules';
import { type GameState, cardOf } from '../src/gameState';
import { distance, fromOffsetOddR, hexEq } from '../src/hex';
import { legalCommandsForTurn } from '../src/legalCommands';
import { specialArea, specialTargets } from '../src/specialAttacks';
import { ABILITY_IDS as A, type CardAbility, makeAbility, cardAbility, cardHas, settingsInt, settingsOf, settingsText } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { P, cards, face, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra (2) is active and is given the special.
function ready(special: CardAbility, seed = 1n, board?: Board): GameState {
  let s = twoPlayer(seed, board ?? flat(14, 10));
  [s] = allOrders(s, three('chainspeaker_orra'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return { ...s, cards: new Map(s.cards).set('chainspeaker_orra', { ...s.cards.get('chainspeaker_orra')!, abilities: [special] }) };
}

const Line3 = makeAbility(A.AreaAttack, 'Chainfire', settingsOf(['shape', 'line'], ['length', 3], ['dice', 3]));
const Burst = makeAbility(A.AreaAttack, 'Firepot', settingsOf(['shape', 'burst'], ['range', 5], ['radius', 1], ['dice', 2]));
const Omen = makeAbility(A.OmenStrike, 'Hex of Rust', settingsOf(['range', 5], ['needed', 11], ['wounds', 2]));

const H = fromOffsetOddR;

/** The direction from Orra at (4,5) toward (5,5): east along row 5. */
const East = H(5, 5);

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

const placeAll = (s: GameState, ...spots: [number, number, number][]): GameState =>
  spots.reduce((acc, [id, c, r]) => place(acc, id, c, r), s);

describe('SpecialAttackTests', () => {
  // ---------- lines ----------

  it('Line_HitsEveryFigureAlongIt_FriendsToo_ButNotTheAttacker', () => {
    let s = placeAll(ready(Line3), [2, 4, 5], [6, 5, 5], [3, 6, 5], [7, 7, 5], [8, 8, 5]);
    let events: GameEvent[];
    [s, events] = doCmd(s, useSpecialAttack(P(0), 2, A.AreaAttack, East));
    const resolved = ofType(events, 'SpecialAttackResolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]!.area).toEqual([H(5, 5), H(6, 5), H(7, 5)]);
    expect(resolved[0]!.hits.map((h) => h.targetId).sort((a, b) => a - b)).toEqual([3, 6, 7]); // 8 is a fourth hex away
    expect(resolved[0]!.attackFaces).toHaveLength(3);
  });

  it('Line_StopsBeforeATallHex_AndBeforeATerrainPiece', () => {
    const tall = flat(14, 10, 2, (c, r) => (c === 6 && r === 5 ? 2 : 0));
    const s = place(ready(Line3, 1n, tall), 2, 4, 5);
    expect(specialArea(s, s.figures.get(2)!, Line3, East)).toEqual([H(5, 5)]);

    const base = flat(14, 10);
    const tree = boardWith(base, { ...tileAt(base, H(7, 5))!, feature: 'Tree' });
    const s2 = place(ready(Line3, 1n, tree), 2, 4, 5);
    expect(specialArea(s2, s2.figures.get(2)!, Line3, East)).toEqual([H(5, 5), H(6, 5)]);
  });

  it('Line_TargetsAreTheOpenNeighbors', () => {
    // on the west edge facing west: only the front directions that stay on the board
    const s = face(place(ready(Line3), 2, 0, 5), 2, 3);
    const targets = specialTargets(s, s.figures.get(2)!, Line3);
    for (const t of targets) expect(distance(t, H(0, 5))).toBe(1);
    expect(targets).toHaveLength(2);
  });

  it('EachTarget_RollsItsOwnDefense_AndTakesItsOwnWounds', () => {
    for (let seed = 1n; seed <= 20n; seed++) {
      let s = placeAll(ready(Line3, seed), [2, 4, 5], [6, 5, 5], [7, 6, 5]);
      let events: GameEvent[];
      [s, events] = doCmd(s, useSpecialAttack(P(0), 2, A.AreaAttack, East));
      const resolved = ofType(events, 'SpecialAttackResolved');
      expect(resolved).toHaveLength(1);
      for (const hit of resolved[0]!.hits) {
        expect(hit.defenseFaces).toHaveLength(cardOf(s, twoPlayer().figures.get(hit.targetId)!).defense);
        expect(hit.wounds).toBe(woundsFrom(blades(resolved[0]!.attackFaces), shields(hit.defenseFaces)));
      }
    }
  });

  it('ASpecialAttack_UsesTheFiguresAttack_AndTheReverse', () => {
    let s = placeAll(ready(Line3), [2, 4, 5], [6, 5, 5]);
    [s] = doCmd(s, useSpecialAttack(P(0), 2, A.AreaAttack, East));
    if (s.phase === 'GameOver') return;
    reject(s, attackFigure(P(0), 2, 6));
    reject(s, useSpecialAttack(P(0), 2, A.AreaAttack, East));
    reject(s, moveFigure(P(0), 2, H(4, 4)));

    let s2 = placeAll(ready(Line3), [2, 4, 5], [6, 5, 5]);
    [s2] = doCmd(s2, attackFigure(P(0), 2, 6));
    if (s2.phase === 'GameOver') return;
    reject(s2, useSpecialAttack(P(0), 2, A.AreaAttack, East));
  });

  it('NotATarget_OrNotItsAbility_IsRejected', () => {
    const s = place(ready(Line3), 2, 4, 5);
    reject(s, useSpecialAttack(P(0), 2, A.AreaAttack, H(9, 5)));
    reject(s, useSpecialAttack(P(0), 2, A.OmenStrike, East));
    reject(s, useSpecialAttack(P(1), 2, A.AreaAttack, East));
  });

  it('LegalCommands_ListEachSpecialTarget', () => {
    const s = face(place(ready(Line3), 2, 4, 5), 2, 0);
    const specials = legalCommandsForTurn(s).filter((c) => c.type === 'UseSpecialAttack');
    expect(specials).toHaveLength(3); // the three neighbors in front
    for (const c of specials) expect(apply(s, c).ok).toBe(true);
  });

  // ---------- bursts ----------

  it('Burst_HitsTheTargetHexAndItsNeighbors', () => {
    let s = placeAll(ready(Burst), [2, 2, 5], [6, 6, 5], [7, 7, 5], [8, 8, 5], [3, 6, 4]);
    let events: GameEvent[];
    [s, events] = doCmd(s, useSpecialAttack(P(0), 2, A.AreaAttack, H(6, 5)));
    const resolved = ofType(events, 'SpecialAttackResolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]!.area).toHaveLength(7);
    expect(resolved[0]!.hits.map((h) => h.targetId).sort((a, b) => a - b)).toEqual([3, 6, 7]);
    expect(resolved[0]!.attackFaces).toHaveLength(2);
  });

  it('Burst_NeedsRangeAndSight', () => {
    const s = placeAll(ready(Burst), [2, 1, 5], [6, 3, 5]); // Kesh stands between Orra and (5,5)
    const targets = specialTargets(s, s.figures.get(2)!, Burst);
    expect(targets.some((h) => hexEq(h, H(3, 5)))).toBe(true);
    expect(targets.some((h) => hexEq(h, H(5, 5)))).toBe(false); // behind Kesh
    expect(targets.some((h) => hexEq(h, H(7, 5)))).toBe(false); // 6 hexes away
  });

  // ---------- the omen die ----------

  it('OmenStrike_WoundsOnTheNeededRoll_WithNoDefense', () => {
    let hit = 0, missed = 0;
    for (let seed = 1n; seed <= 40n; seed++) {
      let s = placeAll(ready(Omen, seed), [2, 2, 5], [7, 6, 5]);
      const life = cardOf(s, s.figures.get(7)!).life;
      let events: GameEvent[];
      [s, events] = doCmd(s, useSpecialAttack(P(0), 2, A.OmenStrike, H(6, 5)));
      const omens = ofType(events, 'OmenRolled');
      expect(omens).toHaveLength(1);
      const omen = omens[0]!;
      expect([omen.figureId, omen.needed]).toEqual([2, 11]);
      expect(omen.success).toBe(omen.roll >= 11);
      if (omen.success) {
        expect(life - s.figures.get(7)!.wounds).toBe(life - 2);
        hit++;
      } else {
        expect(s.figures.get(7)!.wounds).toBe(0);
        missed++;
      }
    }
    expect(hit > 0 && missed > 0, `hit ${hit}, missed ${missed}`).toBe(true);
  });

  it('OmenStrike_TargetsOnlyEnemiesInRangeAndSight', () => {
    const s = placeAll(ready(Omen), [2, 2, 5], [7, 6, 5], [1, 3, 6], [8, 9, 5]);
    const targets = specialTargets(s, s.figures.get(2)!, Omen);
    expect(targets.some((h) => hexEq(h, H(6, 5)))).toBe(true);
    expect(targets.some((h) => hexEq(h, H(3, 6)))).toBe(false); // a friend
    expect(targets.some((h) => hexEq(h, H(9, 5)))).toBe(false); // too far
  });

  it('OmenWard_CanTurnAsideAnAttacksWounds', () => {
    let warded = 0, struck = 0;
    const ward = makeAbility(A.OmenWard, 'Turn the Blow', settingsOf(['needed', 11]));
    for (let seed = 1n; seed <= 60n; seed++) {
      let s = twoPlayer(seed, flat(14, 10));
      [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
      [s] = endUntilActive(s, P(0));
      s = { ...s, cards: new Map(s.cards).set('kesh_brokenchain', { ...s.cards.get('kesh_brokenchain')!, abilities: [ward] }) };
      s = place(place(only(s, 1, 6), 1, 4, 5), 6, 5, 5);
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 1, 6));
      const attacks = ofType(events, 'AttackResolved');
      expect(attacks).toHaveLength(1);
      const omens = ofType(events, 'OmenRolled');
      expect(omens.length).toBeLessThanOrEqual(1);
      if (attacks[0]!.wounds === 0) {
        expect(omens).toHaveLength(0);
        continue;
      }
      expect(omens).toHaveLength(1);
      if (omens[0]!.success) {
        expect(ofType(events, 'FigureWounded')).toHaveLength(0);
        warded++;
      } else {
        expect(ofType(events, 'FigureWounded')).toHaveLength(1);
        struck++;
      }
    }
    expect(warded > 0 && struck > 0, `warded ${warded}, struck ${struck}`).toBe(true);
  });

  // ---------- card data ----------

  it('RealCards_UseTheSpecialAttacks', () => {
    const cs = cards();
    expect(cardHas(cs.get('ruinmaw')!, A.Flying) && cardHas(cs.get('ruinmaw')!, A.AreaAttack)).toBe(true);
    expect(settingsText(cardAbility(cs.get('master_grell')!, A.AreaAttack)!.settings, 'shape', '')).toBe('burst');
    expect(settingsInt(cardAbility(cs.get('sibyl_vash')!, A.OmenStrike)!.settings, 'needed', 0)).toBe(13);
    expect(settingsInt(cardAbility(cs.get('linkward_guard')!, A.OmenWard)!.settings, 'needed', 0)).toBe(15);
  });

  it('AreaAttack_NeedsItsShapeAndDice', () => {
    const card = (settings: string): string => `
      [{ "id": "c", "name": "C", "faction": "Ironbound", "kind": "Hero", "figureCount": 1,
         "life": 4, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
         "abilities": [{ "id": "area_attack", "settings": ${settings} }], "points": 50 }]`;
    expect(() => loadCards(card('{ "shape": "line", "length": 3 }'))).toThrow(FormatException);
    expect(() => loadCards(card('{ "shape": "cone", "dice": 3 }'))).toThrow(FormatException);
    expect(() => loadCards(card('{ "shape": "line", "dice": 3 }'))).toThrow(FormatException);
    expect(() => loadCards(card('{ "shape": "burst", "dice": 2, "radius": 1 }'))).toThrow(FormatException);
    loadCards(card('{ "shape": "line", "length": 3, "dice": 3 }'));
    loadCards(card('{ "shape": "burst", "range": 4, "radius": 1, "dice": 2 }'));
  });
});

describe('[web] commands', () => {
  it('[web] no command is unported', () => {
    // One well-formed but illegal command of every type (the Record makes the compiler list them all), each refused with
    // an error only its own handler gives, so none can pass by falling through to 'Unknown command.'.
    const s = place(ready(Line3), 2, 4, 5);
    const commands: Record<Command['type'], readonly [Command, string]> = {
      AssignOrders: [assignOrders(P(0), ['0:chainspeaker_orra', '0:chainspeaker_orra', '0:chainspeaker_orra']),
        'Orders can only be assigned at the start of a round.'],
      MoveFigure: [moveFigure(P(0), 2, H(4, 4), false, [{ figureId: 3, setDown: H(4, 3) }]), "That figure can't carry others."],
      AttackFigure: [attackFigure(P(0), 2, 99), 'No such target.'],
      UseSpecialAttack: [useSpecialAttack(P(0), 2, A.AreaAttack, H(9, 5)), "That special attack can't be aimed there."],
      TurnFigure: [turnFigure(P(0), 2, s.figures.get(2)!.facing), 'It already faces that way.'],
      EndActivation: [endActivation(P(1)), 'It is not your turn.'],
    };
    for (const [c, error] of Object.values(commands)) {
      const r = apply(s, c);
      expect(r.ok, c.type).toBe(false);
      expect(r.error, c.type).toBe(error);
    }
  });
});
