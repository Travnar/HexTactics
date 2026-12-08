// Ported from src/Tactics.Rules/CardLoader.cs (CardLoader and ArmyLoader). Loads cards and armies from JSON text.
// The input is parsed leniently like System.Text.Json with PropertyNameCaseInsensitive: property names match in any
// case, unknown properties are ignored, a missing number is 0. Maps keep the JSON order (as the C# Dictionary does).
import { checkAbility } from './abilityRegistry';
import { ArgumentException, FormatException } from './errors';
import {
  ABILITY_IDS as A,
  type Army,
  type CardAbility,
  type UnitCard,
  type UnitKind,
  cardAbility,
  settingsText,
} from './unitCard';

type Obj = Record<string, unknown>;

function badJson(what: string, detail: string): never {
  throw new FormatException(`${what} are not valid JSON: ${detail}`);
}

function parse(json: string, what: string): unknown {
  try {
    return JSON.parse(json);
  } catch (e) {
    return badJson(what, e instanceof Error ? e.message : String(e));
  }
}

/** The object's properties by lower-cased name (case-insensitive lookup). */
function lower(o: Obj): Map<string, unknown> {
  const m = new Map<string, unknown>();
  for (const [k, v] of Object.entries(o)) m.set(k.toLowerCase(), v);
  return m;
}

function asObject(v: unknown, what: string, where: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) badJson(what, `${where} is not an object.`);
  return v as Obj;
}

function str(m: Map<string, unknown>, key: string, what: string): string | null {
  const v = m.get(key.toLowerCase());
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') badJson(what, `The JSON value for "${key}" is not a string.`);
  return v;
}

function int(m: Map<string, unknown>, key: string, what: string): number {
  const v = m.get(key.toLowerCase());
  if (v === undefined) return 0;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < -2147483648 || v > 2147483647)
    badJson(what, `The JSON value for "${key}" is not a 32-bit integer.`);
  return v;
}

type AbilityDto = { id: string | null; name: string | null; text: string | null; settings: [string, unknown][] };

type CardDto = {
  id: string | null; name: string | null; faction: string | null; kind: UnitKind; figureCount: number;
  life: number; move: number; range: number; attack: number; defense: number; climb: number;
  abilities: AbilityDto[] | null; visualId: string | null; points: number;
  unique: boolean | null; kin: string | null; calling: string | null; size: number | null;
};

function readAbility(v: unknown): AbilityDto {
  const W = 'Cards';
  const m = lower(asObject(v, W, 'An ability'));
  const s = m.get('settings');
  if (s !== undefined && s !== null && (typeof s !== 'object' || Array.isArray(s))) badJson(W, 'The JSON value for "settings" is not an object.');
  return {
    id: str(m, 'id', W), name: str(m, 'name', W), text: str(m, 'text', W),
    settings: s === undefined || s === null ? [] : Object.entries(s as Obj),
  };
}

function readKind(v: unknown): UnitKind {
  if (v === undefined) return 'Hero'; // the enum's default (0)
  if (typeof v === 'number' && (v === 0 || v === 1)) return v === 0 ? 'Hero' : 'Squad';
  if (typeof v === 'string') {
    const k = v.toLowerCase();
    if (k === 'hero') return 'Hero';
    if (k === 'squad') return 'Squad';
  }
  return badJson('Cards', 'The JSON value for "kind" could not be converted to UnitKind.');
}

function readCard(v: unknown): CardDto {
  const W = 'Cards';
  const m = lower(asObject(v, W, 'A card'));
  const ab = m.get('abilities');
  if (ab !== undefined && ab !== null && !Array.isArray(ab)) badJson(W, 'The JSON value for "abilities" is not a list.');
  const u = m.get('unique');
  if (u !== undefined && u !== null && typeof u !== 'boolean') badJson(W, 'The JSON value for "unique" is not true or false.');
  const sz = m.get('size');
  if (sz !== undefined && sz !== null && (typeof sz !== 'number' || !Number.isInteger(sz) || sz < -2147483648 || sz > 2147483647))
    badJson(W, 'The JSON value for "size" is not a 32-bit integer.');
  return {
    id: str(m, 'id', W), name: str(m, 'name', W), faction: str(m, 'faction', W), kind: readKind(m.get('kind')),
    figureCount: int(m, 'figureCount', W), life: int(m, 'life', W), move: int(m, 'move', W), range: int(m, 'range', W),
    attack: int(m, 'attack', W), defense: int(m, 'defense', W), climb: int(m, 'climb', W),
    abilities: ab === undefined || ab === null ? null : (ab as unknown[]).map(readAbility),
    visualId: str(m, 'visualId', W), points: int(m, 'points', W),
    unique: (u ?? null) as boolean | null, kin: str(m, 'kin', W), calling: str(m, 'calling', W), size: (sz ?? null) as number | null,
  };
}

function toAbility(cardId: string, a: AbilityDto): CardAbility {
  if (a.id === null || a.id.trim() === '') throw new FormatException(`Card '${cardId}' has an ability with no id.`);
  const values = new Map<string, string>();
  for (const [key, value] of a.settings) {
    let text: string;
    if (typeof value === 'number') text = String(value);
    else if (typeof value === 'string') text = value;
    else if (typeof value === 'boolean') text = String(value);
    else if (Array.isArray(value) && value.every((e) => typeof e === 'string')) text = value.join(',');
    else
      throw new FormatException(
        `Card '${cardId}', ability '${a.id}': setting '${key}' must be a number, word, true/false or a list of words.`,
      );
    values.set(key, text);
  }
  return { id: a.id, name: a.name ?? a.id, text: a.text ?? '', settings: { values } };
}

/** The card ids a carry ability may take, from its comma-separated "cards" setting. */
function carryCards(carry: CardAbility): string[] {
  return settingsText(carry.settings, 'cards', '').split(',').map((s) => s.trim()).filter((s) => s !== '');
}

/** Loads the cards in `json` by id, in file order. Throws `FormatException` for bad data. */
export function loadCards(json: string): ReadonlyMap<string, UnitCard> {
  const root = parse(json, 'Cards');
  if (root === null) throw new FormatException('No cards.');
  if (!Array.isArray(root)) badJson('Cards', 'The JSON value could not be converted to a list.');
  const list = root.map(readCard);
  const result = new Map<string, UnitCard>();
  for (const d of list) {
    if (d.figureCount < 1 || d.life < 1 || d.move < 0 || d.range < 1) throw new FormatException(`Card '${d.id}' has invalid stats.`);
    if (d.points < 1) throw new FormatException(`Card '${d.id}' must cost at least 1 point.`);
    if (d.id === null) throw new ArgumentException("Value cannot be null. (Parameter 'key')");
    const abilities = (d.abilities ?? []).map((a) => toAbility(d.id as string, a));
    for (const a of abilities) checkAbility(d.id, a);
    const size = d.size ?? 1;
    if (size !== 1 && size !== 2) throw new FormatException(`Card '${d.id}' has size ${size}; a figure stands on 1 or 2 hexes.`);
    const unfit = abilities.find((a) => a.id === A.Leap || a.id === A.Carry || a.id === A.Blink || a.id === A.Exchange);
    if (size === 2 && unfit !== undefined) throw new FormatException(`Card '${d.id}': a large figure can't have '${unfit.id}'.`);
    if (result.has(d.id)) throw new ArgumentException(`An item with the same key has already been added. Key: ${d.id}`);
    result.set(d.id, {
      id: d.id, name: d.name ?? '', faction: d.faction ?? '', kind: d.kind, figureCount: d.figureCount, life: d.life,
      move: d.move, range: d.range, attack: d.attack, defense: d.defense, climb: d.climb, abilities,
      visualId: d.visualId ?? d.id, points: d.points, unique: d.unique ?? d.kind === 'Hero',
      kin: d.kin ?? '', calling: d.calling ?? '', size,
    });
  }
  for (const card of result.values()) {
    const carry = cardAbility(card, A.Carry);
    if (carry === null) continue;
    const missing = carryCards(carry).find((id) => !result.has(id));
    if (missing !== undefined) throw new FormatException(`Card '${card.id}', ability 'carry': no card '${missing}' to carry.`);
  }
  return result;
}

/** Loads the armies in `json` by id, in file order. */
export function loadArmies(json: string): ReadonlyMap<string, Army> {
  const W = 'Armies';
  const root = parse(json, W);
  if (root === null) throw new FormatException('No armies.');
  if (!Array.isArray(root)) badJson(W, 'The JSON value could not be converted to a list.');
  const result = new Map<string, Army>();
  for (const v of root) {
    const m = lower(asObject(v, W, 'An army'));
    const id = str(m, 'id', W);
    const name = str(m, 'name', W);
    const ids = m.get('cardids');
    if (ids !== undefined && ids !== null && (!Array.isArray(ids) || ids.some((e) => e !== null && typeof e !== 'string')))
      badJson(W, 'The JSON value for "cardIds" could not be converted to a list of strings.');
    if (id === null) throw new ArgumentException("Value cannot be null. (Parameter 'key')");
    if (result.has(id)) throw new ArgumentException(`An item with the same key has already been added. Key: ${id}`);
    result.set(id, { id, name: name ?? '', cardIds: (ids ?? []) as string[] });
  }
  return result;
}
