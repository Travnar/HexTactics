// Ported from tests/Tactics.Rules.Tests/CardLoaderTests.cs
import { describe, expect, it } from 'vitest';
import { FormatException } from '../src/errors';
import { knownAbilityIds } from '../src/abilityRegistry';
import { loadArmies, loadCards } from '../src/cardLoader';
import { ABILITY_IDS as A, cardAbility, cardHas, settingsInt, settingsOf, settingsText } from '../src/unitCard';
import { cards, armies } from './helpers/testGames';

const card = (abilities: string) => `[{ "id": "test_card", "name": "Test", "faction": "Ironbound", "kind": "Hero", "figureCount": 1,
  "life": 4, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
  "abilities": ${abilities}, "points": 50 }]`;

const thrown = (f: () => unknown): Error => {
  try {
    f();
  } catch (e) {
    return e as Error;
  }
  throw new Error('did not throw');
};

describe('CardLoaderTests', () => {
  it('ACard_CanHaveSeveralAbilities_InOrder', () => {
    const c = loadCards(card(`[{ "id": "flying", "name": "Wings", "text": "Flies." },
             { "id": "mend", "name": "Mend", "text": "Heals." }]`)).get('test_card')!;
    expect(c.abilities.map((a) => a.id)).toEqual(['flying', 'mend']);
    expect(cardAbility(c, A.Flying)!.name).toBe('Wings');
    expect(cardHas(c, A.Flying) && cardHas(c, A.Mend)).toBe(true); // C# Abilities.Flies(card)
    expect(cardHas(c, A.Spite)).toBe(false);
  });

  it('ACard_CanHaveNoAbilities', () => {
    expect(loadCards(card('[]')).get('test_card')!.abilities).toEqual([]);
    expect(loadCards(card('null')).get('test_card')!.abilities).toEqual([]);
  });

  it('AnAbilityWithNoName_IsNamedAfterItsId', () => {
    expect(loadCards(card('[{ "id": "leap" }]')).get('test_card')!.abilities[0]!.name).toBe('leap');
  });

  it('UnknownAbility_FailsNamingTheCardAndAbility', () => {
    const e = thrown(() => loadCards(card('[{ "id": "teleport" }]')));
    expect(e).toBeInstanceOf(FormatException);
    expect(e.message).toContain('test_card');
    expect(e.message).toContain('teleport');
  });

  it('ASettingTheAbilityDoesNotTake_Fails', () => {
    const e = thrown(() => loadCards(card('[{ "id": "mend", "settings": { "range": 2 } }]')));
    expect(e).toBeInstanceOf(FormatException);
    expect(e.message).toContain('range');
    expect(e.message).toContain('mend');
  });

  it('Settings_ReadAsNumbersAndWords', () => {
    const settings = settingsOf(['dice', 3], ['shape', 'line']);
    expect(settingsInt(settings, 'dice', 0)).toBe(3);
    expect(settingsInt(settings, 'length', 7)).toBe(7);
    expect(settingsText(settings, 'shape', '')).toBe('line');
  });

  it('EveryRealCardAbility_IsKnown', () => {
    for (const c of cards().values()) for (const a of c.abilities) expect(knownAbilityIds()).toContain(a.id);
  });

  it('SibylVash_IsWatchful', () => {
    const vash = cards().get('sibyl_vash')!;
    expect(cardHas(vash, A.Watchful)).toBe(true);
    expect(cardAbility(vash, A.Watchful)!.name).toBe('Eyes in the Rust');
    expect(cardHas(cards().get('kesh_brokenchain')!, A.Watchful)).toBe(false);
  });

  // ---- tests this port adds ----
  it('[web] unknown ability: exact message names the card, the ability and the known list', () => {
    expect(thrown(() => loadCards(card('[{ "id": "teleport" }]'))).message).toBe(
      "Card 'test_card' has an unknown ability 'teleport'. Known: area_attack, blink, carry, drag_down, emberwalk, exchange, " +
        'flying, gaol_bell, hold_fast, leap, mend, omen_strike, omen_ward, raise, shield_wall, slip_away, spite, twin_shot, ' +
        'undermine, volley, watchful.',
    );
  });

  it('[web] unknown setting: exact message, for an ability that takes none and one that takes some', () => {
    expect(thrown(() => loadCards(card('[{ "id": "mend", "settings": { "range": 2 } }]'))).message).toBe(
      "Card 'test_card', ability 'mend': unknown setting 'range'. It takes none.",
    );
    expect(thrown(() => loadCards(card('[{ "id": "blink", "settings": { "range": 2, "far": 1 } }]'))).message).toBe(
      "Card 'test_card', ability 'blink': unknown setting 'far'. It takes: range.",
    );
  });

  it('[web] missing setting: exact message', () => {
    expect(thrown(() => loadCards(card('[{ "id": "blink" }]'))).message).toBe(
      "Card 'test_card', ability 'blink': setting 'range' is required.",
    );
  });

  it('[web] setting values: out of range, wrong word, the together checks', () => {
    expect(thrown(() => loadCards(card('[{ "id": "blink", "settings": { "range": 13 } }]'))).message).toBe(
      "Card 'test_card', ability 'blink': setting 'range' must be a whole number from 1 to 12, not '13'.",
    );
    expect(thrown(() => loadCards(card('[{ "id": "area_attack", "settings": { "shape": "cone", "dice": 2 } }]'))).message).toBe(
      "Card 'test_card', ability 'area_attack': setting 'shape' must be one of line, burst, not 'cone'.",
    );
    expect(thrown(() => loadCards(card('[{ "id": "area_attack", "settings": { "shape": "line", "dice": 2 } }]'))).message).toBe(
      "Card 'test_card', ability 'area_attack': a line needs 'length'.",
    );
    expect(thrown(() => loadCards(card('[{ "id": "area_attack", "settings": { "shape": "burst", "dice": 2, "range": 3 } }]'))).message).toBe(
      "Card 'test_card', ability 'area_attack': a burst needs 'range' and 'radius'.",
    );
    expect(thrown(() => loadCards(card('[{ "id": "blink", "settings": { "range": null } }]'))).message).toBe(
      "Card 'test_card', ability 'blink': setting 'range' must be a number, word, true/false or a list of words.",
    );
  });

  it('[web] bad stats, bad size and a missing ability id', () => {
    expect(thrown(() => loadCards(card('[]').replace('"life": 4', '"life": 0'))).message).toBe("Card 'test_card' has invalid stats.");
    expect(thrown(() => loadCards(card('[]').replace('"points": 50', '"points": 0'))).message).toBe(
      "Card 'test_card' must cost at least 1 point.",
    );
    expect(thrown(() => loadCards(card('[]').replace('"points": 50', '"points": 50, "size": 3'))).message).toBe(
      "Card 'test_card' has size 3; a figure stands on 1 or 2 hexes.",
    );
    expect(thrown(() => loadCards(card('[{ "id": "leap" }]').replace('"points": 50', '"points": 50, "size": 2'))).message).toBe(
      "Card 'test_card': a large figure can't have 'leap'.",
    );
    expect(thrown(() => loadCards(card('[{ "name": "x" }]'))).message).toBe("Card 'test_card' has an ability with no id.");
  });

  it('[web] a carry ability must name cards that exist', () => {
    const j = card('[{ "id": "carry", "settings": { "maxFigures": 2, "cards": ["a", "nope"] } }]');
    expect(thrown(() => loadCards(j)).message).toBe("Card 'test_card', ability 'carry': no card 'a' to carry.");
  });

  it('[web] malformed JSON and bad shapes fail with a FormatException, not a TypeError', () => {
    expect(thrown(() => loadCards('[{'))).toBeInstanceOf(FormatException);
    expect(thrown(() => loadCards('{}'))).toBeInstanceOf(FormatException);
    expect(thrown(() => loadCards('null')).message).toBe('No cards.');
    expect(thrown(() => loadCards('[3]'))).toBeInstanceOf(FormatException);
    expect(thrown(() => loadCards(card('[]').replace('"life": 4', '"life": "x"')))).toBeInstanceOf(FormatException);
    expect(thrown(() => loadArmies('null')).message).toBe('No armies.');
    expect(thrown(() => loadArmies('[1]'))).toBeInstanceOf(FormatException);
  });

  it('[web] property names are case-insensitive and card order is the file order', () => {
    const c = loadCards(card('[]').replace('"figureCount"', '"FIGURECOUNT"')).get('test_card')!;
    expect(c.figureCount).toBe(1);
    expect(c.unique).toBe(true); // hero default
    expect(c.visualId).toBe('test_card');
    expect([...cards().keys()][0]).toBe('warden_halveth');
  });

  it('[web] the real armies load in file order', () => {
    expect([...armies().keys()]).toEqual(['ironbound', 'unfettered']);
    expect(armies().get('ironbound')!.cardIds).toEqual(['warden_halveth', 'chainspeaker_orra', 'gaol_sentinels']);
  });
});
