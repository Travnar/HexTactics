// Ported from tests/Tactics.Ai.Tests/DrafterTests.cs
import { ARMY_POINT_BUDGET, type UnitCard, cardHexes, draftCost, validateDraft } from '@shackle/rules';
import { describe, expect, it } from 'vitest';
import { cards as loadCards } from '../../rules/test/helpers/testGames';
import { chooseArmy } from '../src/index';

const ZONE = 12;
const ordinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Best valid cost by brute force over every subset of distinct cards, independent of the drafter. A depth-first walk that
 * stops extending a subset once it is over budget or zone (the same subsets validateDraft accepts, without testing all 2^n).
 */
function bestCost(cards: ReadonlyMap<string, UnitCard>, budget: number, zone: number): number {
  const list = [...cards.keys()].sort(ordinal).map((id) => cards.get(id)!);
  let best = 0;
  const walk = (from: number, cost: number, figures: number): void => {
    best = Math.max(best, cost);
    for (let i = from; i < list.length; i++) {
      const c = list[i]!;
      if (cost + c.points <= budget && figures + cardHexes(c) <= zone) walk(i + 1, cost + c.points, figures + cardHexes(c));
    }
  };
  walk(0, 0, 0);
  return best;
}

describe('DrafterTests', () => {
  it('Drafter_ResultIsValid', () => {
    const cards = loadCards();
    for (let seed = 1n; seed <= 50n; seed++) {
      const army = chooseArmy(cards, ARMY_POINT_BUDGET, ZONE, seed);
      expect(validateDraft(cards, army, ARMY_POINT_BUDGET, ZONE)).toBeNull();
      expect(army).toEqual([...army].sort(ordinal));
    }
  });

  it('Drafter_SameSeed_SameArmy', () => {
    const cards = loadCards();
    for (let seed = 1n; seed <= 10n; seed++)
      expect(chooseArmy(cards, ARMY_POINT_BUDGET, ZONE, seed)).toEqual(chooseArmy(cards, ARMY_POINT_BUDGET, ZONE, seed));
  });

  it('Drafter_Varies_AcrossSeeds', () => {
    const cards = loadCards();
    const distinct = new Set(Array.from({ length: 50 }, (_, i) => chooseArmy(cards, ARMY_POINT_BUDGET, ZONE, BigInt(i + 1)).join(','))).size;
    expect(distinct, `only ${distinct} distinct armies`).toBeGreaterThanOrEqual(2);
  });

  it('Drafter_BudgetTooSmall_ReturnsEmpty', () => {
    const cards = loadCards();
    const cheapest = Math.min(...[...cards.values()].map((c) => c.points));
    expect(chooseArmy(cards, cheapest - 1, ZONE, 1n)).toEqual([]);
    expect(chooseArmy(cards, ARMY_POINT_BUDGET, 0, 1n)).toEqual([]);
  });

  it('Drafter_SpendsMostOfBudget', () => {
    const cards = loadCards();
    const best = bestCost(cards, ARMY_POINT_BUDGET, ZONE);
    for (let seed = 1n; seed <= 50n; seed++) {
      const cost = draftCost(cards, chooseArmy(cards, ARMY_POINT_BUDGET, ZONE, seed));
      expect(cost * 100 >= best * 85, `seed ${seed}: cost ${cost}, best ${best}`).toBe(true);
    }
  });

  it('Drafter_HandlesManyCards', () => {
    const baseCard = [...loadCards().values()].find((c) => c.unique)!;
    const many = new Map<string, UnitCard>();
    for (let i = 0; i < 40; i++) {
      const id = `c${String(i).padStart(2, '0')}`;
      many.set(id, { ...baseCard, id, points: 40 + i });
    }
    const army = chooseArmy(many, ARMY_POINT_BUDGET, ZONE, 1n);
    expect(validateDraft(many, army, ARMY_POINT_BUDGET, ZONE)).toBeNull();
    expect(draftCost(many, army)).toBeGreaterThanOrEqual(Math.trunc((ARMY_POINT_BUDGET * 85) / 100));
  });

  it('Drafter_TakesCommonCardsAgain_ButUniqueOnce', () => {
    const cards = loadCards();
    let repeated = false;
    for (let seed = 1n; seed <= 80n; seed++) {
      const army = chooseArmy(cards, ARMY_POINT_BUDGET, ZONE, seed);
      const counts = new Map<string, number>();
      for (const id of army) counts.set(id, (counts.get(id) ?? 0) + 1);
      for (const [id, n] of counts)
        if (n > 1) {
          expect(cards.get(id)!.unique).toBe(false);
          repeated = true;
        }
    }
    expect(repeated, 'never took a common card twice').toBe(true);
  });

  it('OnePerArmy_NeverRepeats', () => {
    const cards = loadCards();
    for (let seed = 1n; seed <= 50n; seed++) {
      const army = chooseArmy(cards, 600, ZONE, seed, 'OnePerArmy');
      expect(army.length).toBe(new Set(army).size);
      expect(validateDraft(cards, army, 600, ZONE, 'OnePerArmy')).toBeNull();
    }
  });

  it.each([[150], [300], [600]])('Choose_RespectsAnyBudget', (budget) => {
    const cards = loadCards();
    const army = chooseArmy(cards, budget, ZONE, 7n);
    expect(army.length).toBeGreaterThan(0);
    expect(draftCost(cards, army)).toBeLessThanOrEqual(budget);
  });
});
