// Ported from src/Tactics.Rules/AbilityRegistry.cs. Every ability id the rules know, with the settings each one takes.
// Card loading checks each card ability against it.
import { OMEN_DIE_SIDES } from './constants';
import { FormatException } from './errors';
import { ABILITY_IDS as A, type AbilitySettings, type CardAbility, settingsHas, settingsText, tryParseInt } from './unitCard';

export type SettingKind = 'Number' | 'Word';

/** A setting an ability takes: its kind, whether a card must give it, and (for words) the allowed values. */
export type Setting = {
  readonly name: string;
  readonly kind: SettingKind;
  readonly required: boolean;
  readonly min: number;
  readonly max: number;
  readonly words: readonly string[] | null;
};

function setting(name: string, kind: SettingKind, o: { required?: boolean; min?: number; max?: number; words?: string[] } = {}): Setting {
  return { name, kind, required: o.required ?? false, min: o.min ?? 0, max: o.max ?? 99, words: o.words ?? null };
}

const num = (name: string, min: number, max: number, required = false): Setting =>
  setting(name, 'Number', { required, min, max });

// Insertion order is the C# dictionary's literal order.
const KNOWN = new Map<string, readonly Setting[]>([
  [A.HoldFast, []],
  [A.DragDown, []],
  [A.ShieldWall, []],
  [A.Leap, []],
  [A.SlipAway, []],
  [A.Volley, []],
  [A.Flying, []],
  [A.GaolBell, [setting('kin', 'Word'), setting('calling', 'Word')]],
  [A.Spite, []],
  [A.Emberwalk, []],
  [A.TwinShot, []],
  [A.Mend, []],
  [A.Undermine, []],
  [A.Watchful, []],
  [
    A.AreaAttack,
    [
      setting('shape', 'Word', { required: true, words: ['line', 'burst'] }),
      num('dice', 1, 10, true),
      num('length', 1, 8),
      num('range', 1, 12),
      num('radius', 0, 3),
    ],
  ],
  [A.OmenStrike, [num('range', 1, 12, true), num('needed', 2, OMEN_DIE_SIDES, true), num('wounds', 1, 10, true)]],
  [A.OmenWard, [num('needed', 2, OMEN_DIE_SIDES, true)]],
  [A.Exchange, [num('range', 1, 12, true)]],
  [A.Blink, [num('range', 1, 12, true)]],
  [A.Raise, []],
  [A.Carry, [num('maxFigures', 1, 4, true), setting('cards', 'Word', { required: true })]],
]);

/** Checks that need more than one setting at a time: a message for the first problem, or null. */
const TOGETHER = new Map<string, (s: AbilitySettings) => string | null>([
  [
    A.AreaAttack,
    (s) => {
      const shape = settingsText(s, 'shape', '');
      if (shape === 'line' && !settingsHas(s, 'length')) return "a line needs 'length'";
      if (shape === 'burst' && (!settingsHas(s, 'range') || !settingsHas(s, 'radius'))) return "a burst needs 'range' and 'radius'";
      return null;
    },
  ],
]);

/** Every known ability id, in registration order (C# `Ids`). */
export const knownAbilityIds = (): string[] => [...KNOWN.keys()];

export function settingsFor(abilityId: string): readonly Setting[] {
  const s = KNOWN.get(abilityId);
  if (s === undefined) throw new RangeError(`The given key '${abilityId}' was not present in the dictionary.`);
  return s;
}

/** Throws a `FormatException` naming the card and ability if the ability or its settings are wrong. */
export function checkAbility(cardId: string, ability: CardAbility): void {
  const settings = KNOWN.get(ability.id);
  if (settings === undefined)
    throw new FormatException(
      `Card '${cardId}' has an unknown ability '${ability.id}'. Known: ${[...KNOWN.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(', ')}.`,
    );
  for (const key of ability.settings.values.keys())
    if (settings.every((s) => s.name !== key))
      throw new FormatException(
        `Card '${cardId}', ability '${ability.id}': unknown setting '${key}'.` +
          (settings.length === 0 ? ' It takes none.' : ` It takes: ${settings.map((s) => s.name).join(', ')}.`),
      );
  for (const s of settings) {
    const value = ability.settings.values.get(s.name);
    if (value === undefined) {
      if (s.required) throw new FormatException(`Card '${cardId}', ability '${ability.id}': setting '${s.name}' is required.`);
      continue;
    }
    if (s.kind === 'Number') {
      const n = tryParseInt(value);
      if (n === null || n < s.min || n > s.max)
        throw new FormatException(
          `Card '${cardId}', ability '${ability.id}': setting '${s.name}' must be a whole number from ${s.min} to ${s.max}, not '${value}'.`,
        );
    } else if (s.words !== null && !s.words.includes(value))
      throw new FormatException(
        `Card '${cardId}', ability '${ability.id}': setting '${s.name}' must be one of ${s.words.join(', ')}, not '${value}'.`,
      );
  }
  const problem = TOGETHER.get(ability.id)?.(ability.settings) ?? null;
  if (problem !== null) throw new FormatException(`Card '${cardId}', ability '${ability.id}': ${problem}.`);
}
