// Ported from src/Tactics.Rules/CardSearch.cs. Searching, filtering and sorting unit cards for the draft screen.
import { ABILITY_IDS, type UnitCard, type UnitKind, cardHas, isSpecial } from './unitCard';

/** How the draft's card list is ordered. Ties always go by name, then id. */
export type CardSort = 'Cost' | 'Name' | 'Faction' | 'Life';

/**
 * What the draft screen asks for: text to find, and filters. Within a group (factions, kinds) any listed value will do;
 * across groups every set filter must hold. An empty group means any.
 */
export type CardQuery = {
  readonly text: string;
  readonly factions: ReadonlySet<string>;
  readonly kinds: ReadonlySet<UnitKind>;
  /** Only cards with range above 1. */
  readonly ranged: boolean;
  /** Only cards with a special attack. */
  readonly special: boolean;
  /** Only cards that fly. */
  readonly flying: boolean;
  /** Only cards costing at most this many points. */
  readonly maxCost: number | null;
  readonly sort: CardSort;
};

export const DEFAULT_CARD_QUERY: CardQuery = {
  text: '', factions: new Set(), kinds: new Set(), ranged: false, special: false, flying: false, maxCost: null, sort: 'Cost',
};

// OrdinalIgnoreCase: compare the upper-cased UTF-16 code units.
const cmpIgnoreCase = (a: string, b: string): number => {
  const x = a.toUpperCase(), y = b.toUpperCase();
  return x < y ? -1 : x > y ? 1 : 0;
};
const cmpOrdinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Whether the trimmed `text` (case ignored) is part of the card's name, faction, kin, calling, or an ability's name or
 * text. Empty text matches every card.
 */
export function matches(card: UnitCard, text: string): boolean {
  const t = text.trim().toUpperCase();
  if (t.length === 0) return true;
  const hasText = (s: string): boolean => s.toUpperCase().includes(t);
  return hasText(card.name) || hasText(card.faction) || hasText(card.kin) || hasText(card.calling)
    || card.abilities.some((a) => hasText(a.name) || hasText(a.text));
}

/** Filters and sorts the cards (in the map's order, which is the stable-sort input order, as in C#). */
export function findCards(cards: ReadonlyMap<string, UnitCard>, query: Partial<CardQuery>): UnitCard[] {
  // An explicit `undefined` falls back to the default (a plain spread would let it override one).
  const q: CardQuery = {
    text: query.text ?? DEFAULT_CARD_QUERY.text,
    factions: query.factions ?? DEFAULT_CARD_QUERY.factions,
    kinds: query.kinds ?? DEFAULT_CARD_QUERY.kinds,
    ranged: query.ranged ?? DEFAULT_CARD_QUERY.ranged,
    special: query.special ?? DEFAULT_CARD_QUERY.special,
    flying: query.flying ?? DEFAULT_CARD_QUERY.flying,
    maxCost: query.maxCost === undefined ? DEFAULT_CARD_QUERY.maxCost : query.maxCost,
    sort: query.sort ?? DEFAULT_CARD_QUERY.sort,
  };
  const found = [...cards.values()].filter(
    (c) =>
      matches(c, q.text)
      && (q.factions.size === 0 || q.factions.has(c.faction))
      && (q.kinds.size === 0 || q.kinds.has(c.kind))
      && (!q.ranged || c.range > 1)
      && (!q.special || c.abilities.some(isSpecial))
      && (!q.flying || cardHas(c, ABILITY_IDS.Flying))
      && (q.maxCost === null || c.points <= q.maxCost),
  );
  const primary = (a: UnitCard, b: UnitCard): number => {
    switch (q.sort) {
      case 'Name': return 0;
      case 'Faction': return cmpIgnoreCase(a.faction, b.faction) || a.points - b.points;
      case 'Life': return b.life * b.figureCount - a.life * a.figureCount;
      default: return a.points - b.points;
    }
  };
  return found.sort((a, b) => primary(a, b) || cmpIgnoreCase(a.name, b.name) || cmpOrdinal(a.id, b.id));
}
