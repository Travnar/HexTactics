// Ported from tests/Tactics.Rules.Tests/MatchRulesTests.cs
// Deferred (needs apply, ported in Task 7): RoundLimit_EndsGameAfterSetRounds.
import { describe, expect, it } from 'vitest';
import { ArgumentException } from '../src/errors';
import { createGame } from '../src/gameSetup';
import { armies, cards, flat, slots, twoPlayer } from './helpers/testGames';
import { DEFAULT_MATCH_RULES, type MatchRules, validateMatchRules } from '../src/matchRules';

describe('MatchRulesTests', () => {
  it('Default_MatchesTodaysConstants', () => {
    expect(DEFAULT_MATCH_RULES).toEqual({ rounds: 12, armyPoints: 300, draftStyle: 'Copies' });
  });

  it.each([
    [5, 300],
    [21, 300],
    [12, 100],
    [12, 650],
    [12, 325],
  ])('Validate_RefusesOutOfRange(%i, %i)', (rounds, points) => {
    expect(validateMatchRules({ rounds, armyPoints: points, draftStyle: 'Copies' })).not.toBeNull();
  });

  it.each([
    [6, 150],
    [20, 600],
  ])('Validate_AcceptsTheEnds(%i, %i)', (rounds, points) => {
    expect(validateMatchRules({ rounds, armyPoints: points, draftStyle: 'OnePerMatch' })).toBeNull();
  });

  it('[web] messages are the C# ones, and an unknown draft style is refused', () => {
    expect(validateMatchRules({ rounds: 5, armyPoints: 300, draftStyle: 'Copies' })).toBe('A match lasts 6 to 20 rounds.');
    expect(validateMatchRules({ rounds: 12, armyPoints: 325, draftStyle: 'Copies' })).toBe('Armies get 150 to 600 points, in steps of 50.');
    expect(validateMatchRules({ rounds: 12, armyPoints: 300, draftStyle: 'Nope' } as unknown as MatchRules)).toBe('Unknown draft style.');
    expect(validateMatchRules(DEFAULT_MATCH_RULES)).toBeNull();
  });

  it('NoRulesGiven_UsesDefault', () => {
    expect(twoPlayer().rules).toEqual(DEFAULT_MATCH_RULES);
  });

  it('BadRules_Throw', () => {
    expect(() =>
      createGame(flat(14, 10), cards(), armies(), slots('ironbound', 'unfettered'), 1n, { rounds: 3, armyPoints: 300, draftStyle: 'Copies' }),
    ).toThrow(ArgumentException);
  });
});
