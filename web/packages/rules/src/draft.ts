// Ported from src/Tactics.Rules/Draft.cs (the Draft class). Pure queries for drafting an army under a point budget.
import type { DraftStyle } from './matchRules';
import { type UnitCard, cardHexes } from './unitCard';

/** Total points of the given cards. Every id must be a known card. */
export function draftCost(cards: ReadonlyMap<string, UnitCard>, cardIds: readonly string[]): number {
  let sum = 0;
  for (const id of cardIds) sum += (cards.get(id) as UnitCard).points;
  return sum;
}

/** Start-zone hexes the given cards need: one per figure, two for a large one. Every id must be a known card. */
export function draftFigures(cards: ReadonlyMap<string, UnitCard>, cardIds: readonly string[]): number {
  let sum = 0;
  for (const id of cardIds) sum += cardHexes(cards.get(id) as UnitCard);
  return sum;
}

/** Null when the army is legal; otherwise the first reason it is not. */
export function validateDraft(
  cards: ReadonlyMap<string, UnitCard>,
  cardIds: readonly string[],
  budget: number,
  zoneSize: number,
  style: DraftStyle = 'Copies',
): string | null {
  if (cardIds.length === 0) return 'Pick at least one unit.';
  for (const id of cardIds) if (!cards.has(id)) return `Unknown card '${id}'.`;
  const seen = new Set<string>();
  for (const id of cardIds) {
    if (seen.has(id)) {
      const card = cards.get(id) as UnitCard;
      if (style !== 'Copies') return `${card.name} can be taken only once in this draft.`;
      if (card.unique) return `${card.name} is unique: an army can have only one.`;
    }
    seen.add(id);
  }
  const cost = draftCost(cards, cardIds);
  if (cost > budget) return `Army costs ${cost}, budget is ${budget}.`;
  const figures = draftFigures(cards, cardIds);
  if (figures > zoneSize) return `Army has ${figures} figures; the start zone holds ${zoneSize}.`;
  return null;
}
