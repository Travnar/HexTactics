// Ported from tests/Tactics.Rules.Tests/DraftTests.cs
import { describe, expect, it } from 'vitest';
import { loadCards } from '../src/cardLoader';
import { draftCost, draftFigures, validateDraft } from '../src/draft';
import { FormatException } from '../src/errors';
import { ARMY_POINT_BUDGET } from '../src/constants';
import { armies, cards as realCards } from './helpers/testGames';

const cardJson = (id: string, kind: string, figures: number, points: number) =>
  `{ "id": "${id}", "name": "${id}", "faction": "Test", "kind": "${kind}", "figureCount": ${figures},
    "life": 1, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
    "abilityId": "none", "abilityText": "", "points": ${points} }`;

// hero_a 100 (1 fig), hero_b 50 (1 fig), squad_a 120 (3 figs), squad_b 30 (3 figs)
const cards = loadCards(
  '[' + [cardJson('hero_a', 'Hero', 1, 100), cardJson('hero_b', 'Hero', 1, 50), cardJson('squad_a', 'Squad', 3, 120), cardJson('squad_b', 'Squad', 3, 30)].join(',') + ']',
);

describe('DraftTests', () => {
  it('Cost_SumsPoints', () => {
    expect(draftCost(cards, ['hero_a', 'hero_b', 'squad_a'])).toBe(270);
    expect(draftCost(cards, [])).toBe(0);
    expect(draftFigures(cards, ['hero_a', 'squad_a', 'squad_b'])).toBe(7);
  });

  it('Validate_Empty_Rejected', () => {
    expect(validateDraft(cards, [], 300, 12)).toBe('Pick at least one unit.');
  });

  it('Validate_UnknownCard_Rejected', () => {
    const reason = validateDraft(cards, ['hero_a', 'nope'], 300, 12);
    expect(reason).not.toBeNull();
    expect(reason).toContain('nope');
  });

  it('Validate_Duplicate_Rejected', () => {
    const reason = validateDraft(cards, ['hero_a', 'hero_a'], 300, 12);
    expect(reason).not.toBeNull();
    expect(reason).toContain('hero_a');
  });

  it('Validate_ExactBudget_OkOnePointOver_Rejected', () => {
    const army = ['hero_a', 'hero_b', 'squad_a']; // 270
    expect(validateDraft(cards, army, 270, 12)).toBeNull();
    expect(validateDraft(cards, army, 269, 12)).toBe('Army costs 270, budget is 269.');
  });

  it('Validate_TooManyFigures_Rejected', () => {
    expect(validateDraft(cards, ['squad_a', 'squad_b'], 1000, 4)).toBe('Army has 6 figures; the start zone holds 4.');
    expect(validateDraft(cards, ['hero_a', 'squad_a'], 1000, 4)).toBeNull();
  });

  it('Loader_RejectsZeroPoints', () => {
    expect(() => loadCards('[' + cardJson('bad', 'Hero', 1, 0) + ']')).toThrow(FormatException);
  });

  it.each(['ironbound', 'unfettered'])('RealCards_PresetsAreValid(%s)', (armyId) => {
    expect(validateDraft(realCards(), armies().get(armyId)!.cardIds, ARMY_POINT_BUDGET, 12)).toBeNull();
  });

  it('OnePerArmy_RefusesRepeatedSquad', () => {
    expect(validateDraft(cards, ['squad_b', 'squad_b'], 300, 12, 'OnePerArmy')).toContain('only once');
  });

  it('OnePerArmy_AllowsDistinctCards', () => {
    expect(validateDraft(cards, ['hero_a', 'squad_b'], 300, 12, 'OnePerArmy')).toBeNull();
  });

  it('Copies_StillAllowsRepeatedSquad', () => {
    expect(validateDraft(cards, ['squad_b', 'squad_b'], 300, 12, 'Copies')).toBeNull();
  });

  it('OnePerMatch_RefusesRepeat', () => {
    expect(validateDraft(cards, ['squad_b', 'squad_b'], 300, 12, 'OnePerMatch')).toContain('only once');
  });

  it('[web] exact duplicate messages', () => {
    expect(validateDraft(cards, ['hero_a', 'hero_a'], 300, 12)).toBe('hero_a is unique: an army can have only one.');
    expect(validateDraft(cards, ['squad_b', 'squad_b'], 300, 12, 'OnePerMatch')).toBe('squad_b can be taken only once in this draft.');
    expect(validateDraft(cards, ['nope'], 300, 12)).toBe("Unknown card 'nope'.");
  });
});
