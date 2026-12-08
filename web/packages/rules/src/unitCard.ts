// Ported from src/Tactics.Rules/UnitCard.cs (UnitCard, CardAbility, AbilitySettings, Army, UnitKind) and the ability id
// constants of Abilities.cs and the special-attack predicates of SpecialAttacks.cs (the rest of those files comes with GameState).

export type UnitKind = 'Hero' | 'Squad';

/** Every ability id the rules know (the C# `Abilities` constants). */
export const ABILITY_IDS = {
  HoldFast: 'hold_fast',
  DragDown: 'drag_down',
  ShieldWall: 'shield_wall',
  Leap: 'leap',
  SlipAway: 'slip_away',
  Volley: 'volley',
  Flying: 'flying',
  GaolBell: 'gaol_bell',
  Spite: 'spite',
  Emberwalk: 'emberwalk',
  TwinShot: 'twin_shot',
  Mend: 'mend',
  Undermine: 'undermine',
  Watchful: 'watchful',
  AreaAttack: 'area_attack',
  OmenStrike: 'omen_strike',
  OmenWard: 'omen_ward',
  Exchange: 'exchange',
  Blink: 'blink',
  Raise: 'raise',
  Carry: 'carry',
} as const;

/** An ability's settings from card data: numbers and words by name, all held as text (C# `AbilitySettings`). */
export type AbilitySettings = { readonly values: ReadonlyMap<string, string> };

export const EMPTY_SETTINGS: AbilitySettings = { values: new Map() };

/** C# `AbilitySettings.Of`: numbers and words become their invariant text. */
export function settingsOf(...pairs: readonly (readonly [string, number | string | boolean])[]): AbilitySettings {
  const values = new Map<string, string>();
  for (const [k, v] of pairs) values.set(k, String(v));
  return { values };
}

export const settingsHas = (s: AbilitySettings, key: string): boolean => s.values.has(key);

/** C# `int.TryParse(..., NumberStyles.Integer, InvariantCulture)`: optional surrounding space and sign, int32 range. */
export function tryParseInt(text: string): number | null {
  if (!/^[ \t\n\v\f\r]*[+-]?[0-9]+[ \t\n\v\f\r]*$/.test(text)) return null;
  const n = Number(text.trim());
  return n >= -2147483648 && n <= 2147483647 ? n : null;
}

export function settingsInt(s: AbilitySettings, key: string, fallback: number): number {
  const v = s.values.get(key);
  if (v === undefined) return fallback;
  return tryParseInt(v) ?? fallback;
}

export function settingsText(s: AbilitySettings, key: string, fallback: string): string {
  return s.values.get(key) ?? fallback;
}

/** One ability on a card: the rule (`id`), the card's own name and text for it, and its settings. */
export type CardAbility = {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  readonly settings: AbilitySettings;
};

/** C# `CardAbility.Of`. */
export function makeAbility(id: string, name?: string | null, settings?: AbilitySettings | null): CardAbility {
  return { id, name: name ?? id, text: '', settings: settings ?? EMPTY_SETTINGS };
}

/**
 * A unit card. Squad figures each have `life` life (1 for squads). `size` is the hexes each figure stands on: 1, or 2
 * for a large figure on a long base. A `unique` card can be in an army once; a common one any number of times.
 */
export type UnitCard = {
  readonly id: string;
  readonly name: string;
  readonly faction: string;
  readonly kind: UnitKind;
  readonly figureCount: number;
  readonly life: number;
  readonly move: number;
  readonly range: number;
  readonly attack: number;
  readonly defense: number;
  readonly climb: number;
  readonly abilities: readonly CardAbility[];
  readonly visualId: string;
  readonly points: number;
  readonly unique: boolean;
  readonly kin: string;
  readonly calling: string;
  readonly size: number;
};

/** Start-zone hexes the unit's figures need. */
export const cardHexes = (card: UnitCard): number => card.figureCount * card.size;

export const cardHas = (card: UnitCard, abilityId: string): boolean => card.abilities.some((a) => a.id === abilityId);

/** The card's first ability with this id, or null. */
export const cardAbility = (card: UnitCard, abilityId: string): CardAbility | null =>
  card.abilities.find((a) => a.id === abilityId) ?? null;

/** A copy of the card whose only ability is `abilityId` (named after it unless a name is given). */
export const withAbility = (card: UnitCard, abilityId: string, name?: string | null, settings?: AbilitySettings | null): UnitCard => ({
  ...card,
  abilities: [{ id: abilityId, name: name ?? abilityId, text: '', settings: settings ?? EMPTY_SETTINGS }],
});

/** A copy of the card with `ability` added after its others. */
export const addAbility = (card: UnitCard, ability: CardAbility): UnitCard => ({
  ...card,
  abilities: [...card.abilities, ability],
});

/** A board-changing power, which moves or brings back figures rather than attacking them (C# `SpecialAttacks.IsPower`). */
export const isPower = (a: CardAbility): boolean =>
  a.id === ABILITY_IDS.Exchange || a.id === ABILITY_IDS.Blink || a.id === ABILITY_IDS.Raise;

/** C# `SpecialAttacks.IsSpecial`. */
export const isSpecial = (a: CardAbility): boolean =>
  a.id === ABILITY_IDS.AreaAttack || a.id === ABILITY_IDS.OmenStrike || isPower(a);

export type Army = { readonly id: string; readonly name: string; readonly cardIds: readonly string[] };
