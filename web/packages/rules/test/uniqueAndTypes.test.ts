// Ported from tests/Tactics.Rules.Tests/UniqueAndTypesTests.cs
import { describe, expect, it } from 'vitest';
import { bellFor } from '../src/abilities';
import { defenseModifiers } from '../src/combat';
import { assignOrders } from '../src/commands';
import { loadCards } from '../src/cardLoader';
import { validateDraft } from '../src/draft';
import { createGame, unitId } from '../src/gameSetup';
import { livingFigures } from '../src/gameState';
import { ABILITY_IDS, type Army, cardAbility } from '../src/unitCard';
import { P, cards, flat, place, slots, twoPlayer } from './helpers/testGames';
import { doCmd } from './helpers/driver';

const BUDGET = 1000, ZONE = 30;

describe('UniqueAndTypesTests', () => {
  it('HeroesAreUnique_SquadsCommon_ByDefault', () => {
    for (const card of cards().values()) expect(card.unique).toBe(card.kind === 'Hero');
  });

  it('EveryRealCard_HasAKinAndACalling', () => {
    for (const card of cards().values()) expect(card.kin.length > 0 && card.calling.length > 0, card.id).toBe(true);
    const h = cards().get('warden_halveth')!;
    expect([h.kin, h.calling]).toEqual(['Human', 'Warden']);
  });

  it('ACommonCard_CanBeDraftedAgain_AUniqueOneCannot', () => {
    const c = cards();
    expect(validateDraft(c, ['gaol_sentinels', 'gaol_sentinels', 'gaol_sentinels'], BUDGET, ZONE)).toBeNull();
    expect(validateDraft(c, ['warden_halveth', 'warden_halveth'], BUDGET, ZONE)).toContain('unique');
  });

  it('TheUniqueSetting_OverridesTheDefault', () => {
    const json = `[{ "id": "lone_squad", "name": "Lone Squad", "faction": "Ironbound", "kind": "Squad", "figureCount": 2, "unique": true,
       "kin": "Human", "calling": "Warden", "life": 1, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1, "points": 40 }]`;
    const card = loadCards(json).get('lone_squad')!;
    expect(card.unique).toBe(true);
    expect(validateDraft(new Map([['lone_squad', card]]), ['lone_squad', 'lone_squad'], BUDGET, ZONE)).not.toBeNull();
  });

  it('RepeatedCards_BecomeSeparateUnits_WithTheirOwnIds', () => {
    const a: Army = { id: 'a', name: 'A', cardIds: ['gaol_sentinels', 'gaol_sentinels', 'warden_halveth'] };
    const b: Army = { id: 'b', name: 'B', cardIds: ['kesh_brokenchain'] };
    const s = createGame(flat(14, 10), cards(), new Map([['a', a], ['b', b]]), slots('a', 'b'), 1n);
    expect(s.units.has('0:gaol_sentinels')).toBe(true);
    expect(s.units.has('0:gaol_sentinels#2')).toBe(true);
    expect(unitId(P(0), 'gaol_sentinels', 2)).toBe('0:gaol_sentinels#2');
    expect(livingFigures(s, P(0)).length).toBe(7);
    const first = s.units.get('0:gaol_sentinels')!.figureIds;
    const second = s.units.get('0:gaol_sentinels#2')!.figureIds;
    expect(first.filter((id) => second.includes(id))).toEqual([]);

    // each copy takes its own order markers
    doCmd(s, assignOrders(P(0), ['0:gaol_sentinels', '0:gaol_sentinels#2', '0:warden_halveth']));
  });

  it('ATypedBell_RingsOnlyForItsKin', () => {
    // Orra gets Ilke's Ember Hymn (Ashborn only). Her teammates: Halveth (Human) and a Sentinel (Human); Kesh is the foe.
    let s = twoPlayer(1n, flat(14, 10));
    const hymn = cardAbility(cards().get('ilke_ashmother')!, ABILITY_IDS.GaolBell)!;
    s = { ...s, cards: new Map(s.cards).set('chainspeaker_orra', { ...s.cards.get('chainspeaker_orra')!, abilities: [hymn] }) };
    s = place(place(place(s, 2, 3, 5), 1, 4, 5), 6, 5, 5);
    expect(bellFor(s, s.figures.get(1)!)).toBeNull();

    // Make Halveth Ashborn: now the hymn reaches him.
    s = { ...s, cards: new Map(s.cards).set('warden_halveth', { ...s.cards.get('warden_halveth')!, kin: 'Ashborn' }) };
    expect(bellFor(s, s.figures.get(1)!)!.id).toBe(2);
    expect(defenseModifiers(s, s.figures.get(6)!, s.figures.get(1)!).some((m) => m.abilityName === 'Ember Hymn')).toBe(true);
  });
});
